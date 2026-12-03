import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { AgentInstallStatus, DeploymentMode, Patch, PatchTestResult, PlanStatus, Prisma, TaskStatus } from "@prisma/client";
import { AgentScanOutcome, type AgentScanResult } from "@patch-management/shared";
import { PrismaService } from "../../prisma/prisma.service";
import { CreateDeploymentPlanDto, WindowsUpdateMappingDto } from "./dto/create-deployment-plan.dto";
import { ReviewDeploymentPlanDto } from "./dto/review-deployment-plan.dto";
import { UpdateDeploymentPlanDto } from "./dto/update-deployment-plan.dto";

const planInclude = {
  createdBy: { select: { id: true, name: true, email: true, role: true } },
  reviewedBy: { select: { id: true, name: true, email: true, role: true } },
  devices: { include: { device: true } },
  tasks: { include: { device: true, patch: { include: { software: true } }, installRequest: true } },
} satisfies Prisma.DeploymentPlanInclude;

const editableStatuses: PlanStatus[] = [PlanStatus.DRAFT, PlanStatus.CHANGES_REQUESTED];
const MAX_SCAN_AGE_MS = 24 * 60 * 60 * 1000;
const PLAN_TRANSACTION_OPTIONS = { maxWait: 10_000, timeout: 30_000 };
const taskKey = (deviceId: string, patchId: string) => `${deviceId}:${patchId}`;
type TaskUpdate = { windowsUpdateId: string; windowsUpdateTitle: string; windowsScanId: string };
const approvedPatchWhere = {
  patchStatus: "APPROVED",
  managerDecision: "APPROVED",
  managerReviewedAt: { not: null },
  managerReviewedById: { not: null },
  securityDecision: "DEPLOY",
  securityNote: { not: null },
  securityReviewedAt: { not: null },
  securityReviewedById: { not: null },
  testResult: PatchTestResult.PASSED,
  testEnvironment: { not: null },
  testNote: { not: null },
  testedAt: { not: null },
  testedById: { not: null },
} satisfies Prisma.PatchWhereInput;
const approvedPlanPatchesWhere = {
  tasks: { some: {}, every: { patch: { is: approvedPatchWhere } } },
} satisfies Prisma.DeploymentPlanWhereInput;

@Injectable()
export class DeploymentPlansService {
  constructor(private prisma: PrismaService) {}

  findAll() {
    return this.prisma.deploymentPlan.findMany({
      include: planInclude,
      orderBy: { createdAt: "desc" },
    });
  }

  async findOne(id: string) {
    const plan = await this.prisma.deploymentPlan.findUnique({
      where: { id },
      include: planInclude,
    });
    if (!plan) throw new NotFoundException("Deployment plan not found");
    return plan;
  }

  async create(dto: CreateDeploymentPlanDto, userId: string) {
    const deviceIds = [...new Set(dto.deviceIds)];
    const patchIds = [...new Set(dto.patchIds)];
    const failSet = new Set(dto.forceFailureTaskIds ?? []);
    await this.assertDevicesAndPatchesExist(deviceIds, patchIds);
    const mode = dto.mode ?? DeploymentMode.SIMULATION;
    const updates = await this.resolveWindowsUpdates(mode, deviceIds, patchIds, dto.windowsUpdateMappings, failSet);

    return this.prisma.deploymentPlan.create({
      data: {
        name: dto.name.trim(),
        description: dto.description?.trim() || null,
        scheduledAt: dto.scheduledAt ? new Date(dto.scheduledAt) : null,
        status: PlanStatus.DRAFT,
        mode,
        createdById: userId,
        devices: { create: deviceIds.map((deviceId) => ({ deviceId })) },
        tasks: {
          create: deviceIds.flatMap((deviceId) =>
            patchIds.map((patchId) => ({
              deviceId,
              patchId,
              forceFailure: this.shouldForceFailure(failSet, deviceId, patchId),
              ...(updates.get(taskKey(deviceId, patchId)) ?? {}),
            })),
          ),
        },
      },
      include: planInclude,
    });
  }

  async update(id: string, dto: UpdateDeploymentPlanDto, actorId: string) {
    const plan = await this.prisma.deploymentPlan.findUnique({
      where: { id },
      include: {
        devices: true,
        tasks: { select: { id: true, deviceId: true, patchId: true, forceFailure: true, windowsUpdateId: true } },
      },
    });
    if (!plan) throw new NotFoundException("Deployment plan not found");
    if (plan.createdById !== actorId) throw new BadRequestException("You can only edit plans you created");
    if (!editableStatuses.includes(plan.status)) {
      throw new BadRequestException("Only plans with DRAFT or CHANGES_REQUESTED status can be edited");
    }

    const deviceIds = dto.deviceIds ? [...new Set(dto.deviceIds)] : plan.devices.map((device) => device.deviceId);
    const patchIds = dto.patchIds ? [...new Set(dto.patchIds)] : [...new Set(plan.tasks.map((task) => task.patchId))];
    const hasFailOverride = dto.forceFailureTaskIds !== undefined;
    const failSet = new Set(dto.forceFailureTaskIds ?? []);
    const mode = dto.mode ?? plan.mode ?? DeploymentMode.SIMULATION;
    const rebuildTasks = Boolean(dto.deviceIds || dto.patchIds || dto.mode !== undefined || dto.windowsUpdateMappings);
    const existingFailPairs = new Set(
      plan.tasks.filter((task) => task.forceFailure).map((task) => `${task.deviceId}:${task.patchId}`),
    );
    await this.assertDevicesAndPatchesExist(deviceIds, patchIds);
    const existingMappings = plan.tasks.every((task) => task.windowsUpdateId)
      ? plan.tasks.map((task) => ({ deviceId: task.deviceId, patchId: task.patchId, updateId: task.windowsUpdateId! }))
      : undefined;
    const updates = rebuildTasks
      ? await this.resolveWindowsUpdates(mode, deviceIds, patchIds, dto.windowsUpdateMappings ?? (mode === DeploymentMode.WINDOWS_INSTALL ? existingMappings : undefined), failSet)
      : new Map<string, TaskUpdate>();
    if (!rebuildTasks && mode === DeploymentMode.WINDOWS_INSTALL && hasFailOverride) {
      throw new BadRequestException("Real Windows installation cannot use simulated failures");
    }

    return this.prisma.$transaction(async (tx) => {
      const claimed = await tx.deploymentPlan.updateMany({
        where: { id, createdById: actorId, status: { in: editableStatuses } },
        data: { updatedAt: new Date() },
      });
      if (!claimed.count) throw new ConflictException("Plan changed before editing");
      if (rebuildTasks) {
        await tx.deploymentTask.deleteMany({ where: { planId: id } });
        await tx.deploymentPlanDevice.deleteMany({ where: { planId: id } });
      } else if (hasFailOverride) {
        for (const task of plan.tasks) {
          await tx.deploymentTask.update({
            where: { id: task.id },
            data: { forceFailure: this.shouldForceFailure(failSet, task.deviceId, task.patchId) },
          });
        }
      }

      return tx.deploymentPlan.update({
        where: { id },
        data: {
          name: dto.name?.trim(),
          description: dto.description === undefined ? undefined : dto.description.trim() || null,
          scheduledAt: dto.scheduledAt === undefined ? undefined : new Date(dto.scheduledAt),
          mode,
          ...(rebuildTasks
            ? {
                devices: { create: deviceIds.map((deviceId) => ({ deviceId })) },
                tasks: {
                  create: deviceIds.flatMap((deviceId) =>
                    patchIds.map((patchId) => ({
                      deviceId,
                      patchId,
                      forceFailure: mode === DeploymentMode.WINDOWS_INSTALL ? false : hasFailOverride
                        ? this.shouldForceFailure(failSet, deviceId, patchId)
                        : existingFailPairs.has(`${deviceId}:${patchId}`),
                      ...(updates.get(taskKey(deviceId, patchId)) ?? {}),
                    })),
                  ),
                },
              }
            : {}),
        },
        include: planInclude,
      });
    }, PLAN_TRANSACTION_OPTIONS);
  }

  async remove(id: string, actorId: string) {
    const plan = await this.prisma.deploymentPlan.findUnique({ where: { id } });
    if (!plan) throw new NotFoundException("Deployment plan not found");
    if (plan.createdById !== actorId) throw new BadRequestException("You can only delete plans you created");
    if (plan.status !== PlanStatus.DRAFT) {
      throw new BadRequestException("Only plans with DRAFT status can be deleted");
    }

    await this.prisma.deploymentPlan.delete({ where: { id } });
    return { deleted: true };
  }

  async submit(id: string, actorId: string) {
    const plan = await this.prisma.deploymentPlan.findUnique({ where: { id }, include: { tasks: true } });
    if (!plan) throw new NotFoundException("Deployment plan not found");
    if (plan.createdById !== actorId) throw new BadRequestException("You can only submit plans you created");
    if (!editableStatuses.includes(plan.status)) throw new BadRequestException("Only draft or changed plans can be submitted");
    await this.assertPlanPatchesReady(id);
    let updates: Map<string, TaskUpdate> | null = null;
    if (plan.mode === DeploymentMode.WINDOWS_INSTALL) {
      const tasks = plan.tasks;
      updates = await this.resolveWindowsUpdates(
        plan.mode,
        [...new Set(tasks.map((task) => task.deviceId))],
        [...new Set(tasks.map((task) => task.patchId))],
        tasks.map((task) => ({ deviceId: task.deviceId, patchId: task.patchId, updateId: task.windowsUpdateId ?? "" })),
        new Set(),
      );
    }
    try {
      return await this.prisma.deploymentPlan.update({
        where: { id, createdById: actorId, status: { in: editableStatuses }, ...approvedPlanPatchesWhere },
        data: {
          status: PlanStatus.PENDING_APPROVAL, reviewNote: null, reviewedAt: null, reviewedById: null,
          ...(updates ? { tasks: { update: plan.tasks.map((task) => ({
            where: { id: task.id }, data: updates.get(taskKey(task.deviceId, task.patchId))!,
          })) } } : {}),
        },
        include: planInclude,
      });
    } catch (error) {
      this.rethrowStalePlan(error);
      throw error;
    }
  }

  async review(id: string, dto: ReviewDeploymentPlanDto, reviewerId: string) {
    const plan = await this.prisma.deploymentPlan.findUnique({ where: { id } });
    if (!plan) throw new NotFoundException("Deployment plan not found");
    if (plan.status !== PlanStatus.PENDING_APPROVAL) throw new BadRequestException("Only submitted plans can be reviewed");
    if ((dto.status === PlanStatus.REJECTED || dto.status === PlanStatus.CHANGES_REQUESTED) && !dto.reviewNote?.trim()) {
      throw new BadRequestException("A review reason is required when rejecting or requesting changes");
    }

    if (dto.status === PlanStatus.APPROVED) await this.assertPlanPatchesReady(id);
    try {
      return await this.prisma.deploymentPlan.update({
        where: { id, status: PlanStatus.PENDING_APPROVAL,
          ...(dto.status === PlanStatus.APPROVED ? approvedPlanPatchesWhere : {}) },
        data: { status: dto.status, reviewNote: dto.reviewNote?.trim() || null, reviewedAt: new Date(), reviewedById: reviewerId },
        include: planInclude,
      });
    } catch (error) {
      this.rethrowStalePlan(error);
      throw error;
    }
  }

  async deploy(id: string, actorId: string) {
    const plan = await this.prisma.deploymentPlan.findUnique({
      where: { id },
      include: { tasks: true },
    });
    if (!plan) throw new NotFoundException("Deployment plan not found");
    if (plan.status !== PlanStatus.APPROVED) throw new BadRequestException("Only approved plans can be deployed");
    if (!plan.tasks.length) throw new BadRequestException("A deployment plan needs at least one task");
    if (plan.mode !== DeploymentMode.WINDOWS_INSTALL) {
      throw new BadRequestException("Only approved Windows install plans can be dispatched to agents");
    }
    await this.assertPlanPatchesReady(id);
    const updates = await this.resolveWindowsUpdates(
      plan.mode,
      [...new Set(plan.tasks.map((task) => task.deviceId))],
      [...new Set(plan.tasks.map((task) => task.patchId))],
      plan.tasks.map((task) => ({ deviceId: task.deviceId, patchId: task.patchId, updateId: task.windowsUpdateId ?? "" })),
      new Set(),
    );
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    try {
      await this.prisma.deploymentPlan.update({
        where: { id, status: PlanStatus.APPROVED, ...approvedPlanPatchesWhere },
        data: {
          status: PlanStatus.DEPLOYING,
          tasks: { update: plan.tasks.map((task) => {
            const update = updates.get(taskKey(task.deviceId, task.patchId))!;
            return {
              where: { id: task.id },
              data: {
                status: TaskStatus.PENDING, errorCode: null, errorLog: null, startedAt: null, completedAt: null,
                installRequest: { create: {
                  device: { connect: { id: task.deviceId } },
                  requestedBy: { connect: { id: actorId } },
                  updateId: update.windowsUpdateId, title: update.windowsUpdateTitle,
                  scanId: update.windowsScanId, expiresAt,
                } },
              },
            };
          }) },
        },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && (error.code === "P2025" || error.code === "P2002")) {
        throw new ConflictException("Deployment already started");
      }
      throw error;
    }
    return { planId: id, status: PlanStatus.DEPLOYING, simulation: false };
  }

  async retrySafeInstall(id: string, actorId: string) {
    const plan = await this.prisma.deploymentPlan.findUnique({
      where: { id },
      include: { tasks: { include: { installRequest: true } } },
    });
    if (!plan) throw new NotFoundException("Deployment plan not found");
    if (plan.mode !== DeploymentMode.WINDOWS_INSTALL || plan.status !== PlanStatus.FAILED ||
        !plan.reviewedById || !plan.tasks.length ||
        plan.tasks.some((task) => task.status !== TaskStatus.FAILED || !task.installRequest || !(
          task.installRequest.status === AgentInstallStatus.CANCELLED ||
          (task.installRequest.status === AgentInstallStatus.FAILED && task.installRequest.errorCode === "ACCEPTANCE_ACK_FAILED")
        ))) {
      throw new BadRequestException("Only a previously approved plan with safe pre-download failures can be retried");
    }
    await this.assertPlanPatchesReady(id);

    const updates = await this.resolveWindowsUpdates(
      plan.mode,
      [...new Set(plan.tasks.map((task) => task.deviceId))],
      [...new Set(plan.tasks.map((task) => task.patchId))],
      plan.tasks.map((task) => ({ deviceId: task.deviceId, patchId: task.patchId, updateId: task.windowsUpdateId ?? "" })),
      new Set(),
    );
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    try {
      await this.prisma.deploymentPlan.update({
        where: { id, status: PlanStatus.FAILED, ...approvedPlanPatchesWhere },
        data: {
          status: PlanStatus.DEPLOYING,
          tasks: { update: plan.tasks.map((task) => {
            const update = updates.get(taskKey(task.deviceId, task.patchId))!;
            const request = task.installRequest!;
            return {
              where: { id: task.id },
              data: {
                status: TaskStatus.PENDING, errorCode: null, errorLog: null, startedAt: null, completedAt: null,
                windowsUpdateTitle: update.windowsUpdateTitle, windowsScanId: update.windowsScanId,
                installRequest: { update: {
                  where: {
                    status: request.status,
                    ...(request.status === AgentInstallStatus.FAILED ? { errorCode: "ACCEPTANCE_ACK_FAILED" } : {}),
                  },
                  data: {
                    status: AgentInstallStatus.QUEUED, claimedAt: null, completedAt: null,
                    errorCode: null, errorSummary: null, rebootRequired: null,
                    updateId: update.windowsUpdateId, title: update.windowsUpdateTitle, scanId: update.windowsScanId,
                    expiresAt, requestedBy: { connect: { id: actorId } },
                  },
                } },
              },
            };
          }) },
        },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && (error.code === "P2025" || error.code === "P2002")) {
        throw new ConflictException("Install request was already retried or changed");
      }
      throw error;
    }
    return { planId: id, status: PlanStatus.DEPLOYING, simulation: false, retry: true };
  }

  async findTasks(id: string) {
    const plan = await this.prisma.deploymentPlan.findUnique({ where: { id }, select: { id: true, status: true, mode: true } });
    if (!plan) throw new NotFoundException("Deployment plan not found");
    const tasks = await this.prisma.deploymentTask.findMany({ where: { planId: id }, include: { device: { select: { id: true, hostname: true } }, patch: { select: { id: true, code: true, title: true } }, installRequest: true }, orderBy: { createdAt: "asc" } });
    return { planId: id, status: plan.status, simulation: plan.mode !== DeploymentMode.WINDOWS_INSTALL, tasks };
  }

  private shouldForceFailure(failSet: Set<string>, deviceId: string, patchId: string) {
    return failSet.has(`${deviceId}:${patchId}`) || failSet.has(patchId) || failSet.has(deviceId);
  }

  private async assertPlanPatchesReady(id: string) {
    const tasks = await this.prisma.deploymentTask.findMany({
      where: { planId: id },
      include: { patch: true },
    });
    if (!tasks.length) throw new BadRequestException("Add a Patch to the plan before submitting or approving it.");
    const blocked = tasks.find(({ patch }) => !this.isPatchReady(patch));
    if (blocked) throw new BadRequestException(
      `Patch ${blocked.patch.code} needs an approved security assessment and passed VM/staging test. Complete its review before continuing.`,
    );
  }

  private isPatchReady(patch: Patch) {
    return patch.patchStatus === "APPROVED" && patch.managerDecision === "APPROVED" &&
      !!patch.managerReviewedAt && !!patch.managerReviewedById &&
      patch.securityDecision === "DEPLOY" && !!patch.securityReviewedAt && !!patch.securityReviewedById &&
      !!patch.securityNote?.trim() && patch.testResult === PatchTestResult.PASSED &&
      !!patch.testEnvironment?.trim() && !!patch.testNote?.trim() && !!patch.testedAt && !!patch.testedById;
  }

  private rethrowStalePlan(error: unknown): void {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
      throw new ConflictException("Plan or Patch review changed. Refresh the plan and retry.");
    }
  }

  private async resolveWindowsUpdates(
    mode: DeploymentMode,
    deviceIds: string[],
    patchIds: string[],
    mappings: WindowsUpdateMappingDto[] | undefined,
    failSet: Set<string>,
  ): Promise<Map<string, TaskUpdate>> {
    if (mode === DeploymentMode.SIMULATION) {
      if (mappings?.length) throw new BadRequestException("Simulated plans cannot include Windows update mappings");
      return new Map();
    }
    if (failSet.size) throw new BadRequestException("Real Windows installation cannot use simulated failures");
    if (!mappings || mappings.length !== deviceIds.length * patchIds.length) {
      throw new BadRequestException("Map every device and catalog patch to one scanned Windows update");
    }

    const pairs = new Set(deviceIds.flatMap((deviceId) => patchIds.map((patchId) => taskKey(deviceId, patchId))));
    const statuses = await this.prisma.agentStatus.findMany({
      where: { deviceId: { in: deviceIds } }, select: { deviceId: true, lastScanResult: true },
    });
    const scans = new Map(statuses.map((status) => [status.deviceId, parseFreshScan(status.lastScanResult)]));
    const updates = new Map<string, TaskUpdate>();
    const updateIdsByDevice = new Set<string>();
    for (const mapping of mappings) {
      const key = taskKey(mapping.deviceId, mapping.patchId);
      if (!pairs.has(key) || updates.has(key)) throw new BadRequestException("Windows update mappings must match each selected task once");
      const scan = scans.get(mapping.deviceId);
      const update = scan?.updates.find((item) => item.updateId === mapping.updateId);
      if (!scan || !update) throw new BadRequestException("A selected Windows update is missing from a recent successful device scan");
      const updateKey = `${mapping.deviceId}:${mapping.updateId}`;
      if (updateIdsByDevice.has(updateKey)) throw new BadRequestException("The same Windows update cannot be mapped twice on one device");
      updateIdsByDevice.add(updateKey);
      updates.set(key, { windowsUpdateId: update.updateId, windowsUpdateTitle: update.title, windowsScanId: scan.scanId });
    }
    return updates;
  }

  private async assertDevicesAndPatchesExist(deviceIds: string[], patchIds: string[]) {
    const [devices, patches] = await Promise.all([
      this.prisma.device.findMany({ where: { id: { in: deviceIds } }, select: { id: true } }),
      this.prisma.patch.findMany({ where: { id: { in: patchIds } }, select: { id: true } }),
    ]);

    const foundDeviceIds = new Set(devices.map((device) => device.id));
    const foundPatchIds = new Set(patches.map((patch) => patch.id));
    const missingDeviceIds = deviceIds.filter((deviceId) => !foundDeviceIds.has(deviceId));
    const missingPatchIds = patchIds.filter((patchId) => !foundPatchIds.has(patchId));

    if (missingDeviceIds.length) {
      throw new NotFoundException(`Devices not found: ${missingDeviceIds.join(", ")}`);
    }
    if (missingPatchIds.length) {
      throw new NotFoundException(`Patches not found: ${missingPatchIds.join(", ")}`);
    }
  }
}

function parseFreshScan(value: Prisma.JsonValue | null): AgentScanResult | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const scan = value as unknown as Partial<AgentScanResult>;
  const completed = Date.parse(scan.completedAt ?? "");
  if (scan.protocolVersion !== 1 || scan.outcome !== AgentScanOutcome.SUCCESS || typeof scan.scanId !== "string" ||
      !Array.isArray(scan.updates) || !Number.isFinite(completed) || completed > Date.now() + 5 * 60_000 ||
      Date.now() - completed > MAX_SCAN_AGE_MS) return null;
  if (!scan.updates.every((item) => item && typeof item === "object" &&
      typeof item.updateId === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(item.updateId) &&
      typeof item.title === "string" && item.title.length > 0 && item.title.length <= 300)) return null;
  return scan as AgentScanResult;
}
