import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { AgentInstallStatus, DeploymentMode, PlanStatus, Prisma, TaskStatus } from "@prisma/client";
import { PrismaService } from "../../prisma/prisma.service";
import { AgentInstallEventDto } from "./dto/agent-install-event.dto";

const inProgress = [AgentInstallStatus.AWAITING_USER, AgentInstallStatus.DOWNLOADING, AgentInstallStatus.INSTALLING];
const INSTALL_TRANSACTION_OPTIONS = { maxWait: 10_000, timeout: 30_000 };
// The Windows consent process is bounded by 130 seconds. Re-deliver a claim only
// after that window and a network margin, when no download has been acknowledged.
const CLAIM_RECOVERY_MS = 3 * 60_000;
const terminal: AgentInstallStatus[] = [
  AgentInstallStatus.DECLINED, AgentInstallStatus.CANCELLED, AgentInstallStatus.TIMED_OUT,
  AgentInstallStatus.INSTALLED, AgentInstallStatus.RESTART_REQUIRED, AgentInstallStatus.FAILED,
];
const transitions: Partial<Record<AgentInstallStatus, AgentInstallStatus[]>> = {
  [AgentInstallStatus.AWAITING_USER]: [
    AgentInstallStatus.DECLINED, AgentInstallStatus.CANCELLED, AgentInstallStatus.TIMED_OUT,
    AgentInstallStatus.DOWNLOADING, AgentInstallStatus.FAILED,
  ],
  [AgentInstallStatus.DOWNLOADING]: [AgentInstallStatus.INSTALLING, AgentInstallStatus.FAILED, AgentInstallStatus.INSTALLED, AgentInstallStatus.RESTART_REQUIRED],
  [AgentInstallStatus.INSTALLING]: [
    AgentInstallStatus.INSTALLED, AgentInstallStatus.RESTART_REQUIRED, AgentInstallStatus.FAILED,
  ],
};

@Injectable()
export class AgentInstallService {
  constructor(private readonly prisma: PrismaService) {}

  async claim(deviceId: string) {
    return this.prisma.$transaction(async (tx) => {
      // One active local consent/install operation per device, even if two agent processes poll.
      const [device] = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "Device" WHERE "id" = ${deviceId} FOR UPDATE`;
      if (!device) throw new NotFoundException("Device not found");
      const expired = await tx.agentInstallRequest.findMany({
        where: { deviceId, status: { in: [AgentInstallStatus.QUEUED, AgentInstallStatus.AWAITING_USER] }, expiresAt: { lte: new Date() } },
        select: { id: true, taskId: true, task: { select: { planId: true } } },
      });
      for (const item of expired) {
        const updated = await tx.agentInstallRequest.updateMany({
          where: { id: item.id, status: { in: [AgentInstallStatus.QUEUED, AgentInstallStatus.AWAITING_USER] } },
          data: { status: AgentInstallStatus.TIMED_OUT, completedAt: new Date(), errorCode: "REQUEST_EXPIRED" },
        });
        if (!updated.count) continue;
        await tx.deploymentTask.update({ where: { id: item.taskId }, data: { status: TaskStatus.FAILED, errorCode: "REQUEST_EXPIRED", completedAt: new Date() } });
        await tx.auditLog.create({ data: { action: "AGENT_INSTALL_REQUEST_EXPIRED", entityType: "AgentInstallRequest", entityId: item.id,
          metadata: { actor: "SYSTEM", deviceId, taskId: item.taskId } } });
        await finishPlanIfTerminal(tx, item.task.planId);
      }
      const busy = await tx.agentInstallRequest.findFirst({
        where: { deviceId, status: { in: inProgress } },
        select: { id: true, status: true, claimedAt: true, expiresAt: true },
      });
      if (busy) {
        const recoveryCutoff = new Date(Date.now() - CLAIM_RECOVERY_MS);
        if (busy.status !== AgentInstallStatus.AWAITING_USER || !busy.claimedAt ||
            busy.claimedAt > recoveryCutoff || busy.expiresAt <= new Date()) return { work: null };
        const request = await tx.agentInstallRequest.findFirst({
          where: { id: busy.id, deviceId, task: { plan: { mode: DeploymentMode.WINDOWS_INSTALL, status: PlanStatus.DEPLOYING } } },
          include: { task: { include: { plan: { select: { name: true } }, device: { select: { hostname: true } } } } },
        });
        if (!request) return { work: null };
        const recovered = await tx.agentInstallRequest.updateMany({
          where: { id: request.id, status: AgentInstallStatus.AWAITING_USER, claimedAt: { lte: recoveryCutoff } },
          data: { claimedAt: new Date() },
        });
        if (!recovered.count) return { work: null };
        return { work: installWork(request), recovered: true };
      }
      const request = await tx.agentInstallRequest.findFirst({
        where: {
          deviceId, status: AgentInstallStatus.QUEUED, expiresAt: { gt: new Date() },
          task: { plan: { mode: DeploymentMode.WINDOWS_INSTALL, status: PlanStatus.DEPLOYING } },
        },
        include: { task: { include: { plan: { select: { name: true } }, device: { select: { hostname: true } } } } },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      });
      if (!request) return { work: null };
      await tx.agentInstallRequest.update({ where: { id: request.id }, data: { status: AgentInstallStatus.AWAITING_USER, claimedAt: new Date() } });
      return { work: installWork(request), recovered: false };
    }, INSTALL_TRANSACTION_OPTIONS);
  }

  async report(deviceId: string, requestId: string, dto: AgentInstallEventDto) {
    if (!AgentInstallEventDto.isReportable(dto.status)) throw new ConflictException("This install state cannot be reported by an agent");
    return this.prisma.$transaction(async (tx) => {
      const [locked] = await tx.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "AgentInstallRequest" WHERE "id" = ${requestId} FOR UPDATE
      `;
      if (!locked) throw new NotFoundException("Install request not found");
      const request = await tx.agentInstallRequest.findUniqueOrThrow({
        where: { id: requestId }, include: { task: { select: { planId: true } } },
      });
      if (request.deviceId !== deviceId) throw new NotFoundException("Install request not found");
      if (request.lastEventId === dto.eventId) return { id: request.id, status: request.status, duplicate: true };
      if (!transitions[request.status]?.includes(dto.status)) throw new ConflictException("Install request state changed; refresh before reporting another event");
      if (request.status === AgentInstallStatus.AWAITING_USER && dto.status === AgentInstallStatus.DOWNLOADING &&
          request.expiresAt <= new Date()) throw new ConflictException("Install request expired before user consent");

      const done = terminal.includes(dto.status);
      const now = new Date();
      await tx.agentInstallRequest.update({
        where: { id: requestId },
        data: {
          status: dto.status, lastEventId: dto.eventId,
          completedAt: done ? now : null,
          rebootRequired: dto.status === AgentInstallStatus.RESTART_REQUIRED ? true : dto.status === AgentInstallStatus.INSTALLED ? false : null,
          errorCode: dto.errorCode ?? (done && dto.status !== AgentInstallStatus.INSTALLED && dto.status !== AgentInstallStatus.RESTART_REQUIRED ? dto.status : null),
          errorSummary: dto.errorSummary?.trim() || null,
        },
      });
      await tx.deploymentTask.update({
        where: { id: request.taskId },
        data: {
          status: taskStatus(dto.status),
          ...(dto.status === AgentInstallStatus.DOWNLOADING ? { startedAt: now } : {}),
          ...(done ? { completedAt: now } : {}),
          errorCode: done && dto.status !== AgentInstallStatus.INSTALLED && dto.status !== AgentInstallStatus.RESTART_REQUIRED
            ? dto.errorCode ?? dto.status : null,
          errorLog: dto.errorSummary?.trim() || null,
        },
      });
      await tx.auditLog.create({
        data: {
          action: "AGENT_INSTALL_STATUS_REPORTED",
          entityType: "AgentInstallRequest",
          entityId: request.id,
          metadata: { actor: "AGENT", deviceId, taskId: request.taskId, status: dto.status, eventId: dto.eventId },
        },
      });
      if (done) {
        await finishPlanIfTerminal(tx, request.task.planId);
      }
      return { id: request.id, status: dto.status, duplicate: false };
    }, INSTALL_TRANSACTION_OPTIONS);
  }
}

function installWork(request: {
  id: string; taskId: string; deviceId: string; updateId: string; title: string; expiresAt: Date;
  task: { plan: { name: string }; device: { hostname: string } };
}) {
  return {
    id: request.id, taskId: request.taskId, deviceId: request.deviceId,
    hostname: request.task.device.hostname, updateId: request.updateId, title: request.title,
    planName: request.task.plan.name, expiresAt: request.expiresAt.toISOString(),
  };
}

async function finishPlanIfTerminal(tx: Prisma.TransactionClient, planId: string) {
  const remaining = await tx.agentInstallRequest.count({ where: { task: { planId }, status: { notIn: terminal } } });
  if (remaining) return;
  const failed = await tx.agentInstallRequest.count({
    where: { task: { planId }, status: { notIn: [AgentInstallStatus.INSTALLED, AgentInstallStatus.RESTART_REQUIRED] } },
  });
  await tx.deploymentPlan.update({ where: { id: planId }, data: { status: failed ? PlanStatus.FAILED : PlanStatus.COMPLETED } });
}

function taskStatus(status: AgentInstallStatus): TaskStatus {
  if (status === AgentInstallStatus.DOWNLOADING) return TaskStatus.DOWNLOADING;
  if (status === AgentInstallStatus.INSTALLING) return TaskStatus.INSTALLING;
  if (status === AgentInstallStatus.INSTALLED) return TaskStatus.SUCCESS;
  if (status === AgentInstallStatus.RESTART_REQUIRED) return TaskStatus.WAITING_RESTART;
  return TaskStatus.FAILED;
}
