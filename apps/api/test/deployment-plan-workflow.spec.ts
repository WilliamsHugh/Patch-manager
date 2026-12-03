import "reflect-metadata";
import assert from "node:assert/strict";
import { test } from "node:test";
import { BadRequestException, NotFoundException } from "@nestjs/common";
import { DeploymentMode, PatchTestResult, PlanStatus, Prisma, TaskStatus } from "@prisma/client";
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { DeploymentPlansService } from "../src/modules/deployment-plans/deployment-plans.service";
import { CreateDeploymentPlanDto } from "../src/modules/deployment-plans/dto/create-deployment-plan.dto";
import { UpdateDeploymentPlanDto } from "../src/modules/deployment-plans/dto/update-deployment-plan.dto";

function plan(status: PlanStatus, createdById = "admin-1") {
  return { id: "plan-1", status, createdById };
}

function approvedPatch(overrides: Record<string, unknown> = {}) {
  return {
    id: "patch-1", code: "CVE-2026-2115", patchStatus: "APPROVED", managerDecision: "APPROVED",
    managerReviewedAt: new Date(), managerReviewedById: "manager-1",
    securityDecision: "DEPLOY", securityNote: "Critical issue on older Chrome builds",
    securityReviewedAt: new Date(), securityReviewedById: "security-1",
    testResult: PatchTestResult.PASSED, testEnvironment: "Windows 11 staging VM",
    testNote: "Target version and smoke test passed", testedAt: new Date(), testedById: "security-1",
    ...overrides,
  };
}

test("only the creator can submit an editable proposal", async () => {
  const updates: unknown[] = [];
  const prisma = {
    deploymentPlan: {
      findUnique: async () => plan(PlanStatus.DRAFT),
      update: async (args: unknown) => { updates.push(args); return { id: "plan-1", status: PlanStatus.PENDING_APPROVAL }; },
    },
    deploymentTask: { findMany: async () => [{ patch: approvedPatch() }] },
  };
  const service = new DeploymentPlansService(prisma as never);
  const submitted = await service.submit("plan-1", "admin-1");
  assert.equal(submitted.status, PlanStatus.PENDING_APPROVAL);
  assert.equal((updates[0] as { data: { status: PlanStatus } }).data.status, PlanStatus.PENDING_APPROVAL);
  assert.ok((updates[0] as { where: { tasks: unknown } }).where.tasks);
  await assert.rejects(service.submit("plan-1", "admin-2"), /only submit plans you created/i);
});

test("submitting a Windows plan updates scan mappings and status atomically", async () => {
  const updateId = "11111111-1111-4111-8111-111111111111";
  let write: { where: { status: { in: PlanStatus[] } }; data: { tasks: { update: Array<{ where: { id: string }; data: { windowsUpdateId: string; windowsScanId: string } }> } } } | undefined;
  const prisma = {
    deploymentPlan: {
      findUnique: async () => ({
        ...plan(PlanStatus.DRAFT), mode: DeploymentMode.WINDOWS_INSTALL,
        tasks: [{ id: "task-1", deviceId: "device-1", patchId: "patch-1", windowsUpdateId: updateId }],
      }),
      update: async (args: typeof write) => {
        write = args;
        return { id: "plan-1", status: PlanStatus.PENDING_APPROVAL };
      },
    },
    agentStatus: {
      findMany: async () => [{ deviceId: "device-1", lastScanResult: {
        protocolVersion: 1, outcome: "SUCCESS", scanId: "scan-1", completedAt: new Date().toISOString(),
        updates: [{ updateId, title: "Security update" }],
      } }],
    },
    deploymentTask: { findMany: async () => [{ patch: approvedPatch() }] },
    $transaction: () => { throw new Error("Submission must not open an interactive transaction"); },
  };
  const service = new DeploymentPlansService(prisma as never);
  const submitted = await service.submit("plan-1", "admin-1");
  assert.equal(submitted.status, PlanStatus.PENDING_APPROVAL);
  assert.deepEqual(write?.where.status.in, [PlanStatus.DRAFT, PlanStatus.CHANGES_REQUESTED]);
  assert.ok((write?.where as { tasks?: unknown })?.tasks);
  assert.deepEqual(write?.data.tasks.update, [{
    where: { id: "task-1" },
    data: { windowsUpdateId: updateId, windowsUpdateTitle: "Security update", windowsScanId: "scan-1" },
  }]);
});

test("deploying an approved Windows plan creates device-bound requests with the plan update", async () => {
  const updateId = "11111111-1111-4111-8111-111111111111";
  let write: unknown;
  const prisma = {
    deploymentPlan: {
      findUnique: async () => ({
        ...plan(PlanStatus.APPROVED), mode: DeploymentMode.WINDOWS_INSTALL,
        tasks: [{ id: "task-1", deviceId: "device-1", patchId: "patch-1", windowsUpdateId: updateId }],
      }),
      update: async (args: unknown) => { write = args; return { id: "plan-1" }; },
    },
    agentStatus: {
      findMany: async () => [{ deviceId: "device-1", lastScanResult: {
        protocolVersion: 1, outcome: "SUCCESS", scanId: "scan-1", completedAt: new Date().toISOString(),
        updates: [{ updateId, title: "Security update" }],
      } }],
    },
    deploymentTask: { findMany: async () => [{ patch: approvedPatch() }] },
    $transaction: () => { throw new Error("Deployment must not open an interactive transaction"); },
  };
  const service = new DeploymentPlansService(prisma as never);
  const deployed = await service.deploy("plan-1", "helpdesk-1");
  assert.deepEqual(deployed, { planId: "plan-1", status: PlanStatus.DEPLOYING, simulation: false });
  const payload = write as {
    where: { id: string; status: PlanStatus };
    data: { tasks: { update: Array<{ where: { id: string }; data: { installRequest: { create: {
      device: { connect: { id: string } }; requestedBy: { connect: { id: string } }; updateId: string; scanId: string;
    } } } }> } };
  };
  assert.equal(payload.where.id, "plan-1");
  assert.equal(payload.where.status, PlanStatus.APPROVED);
  assert.ok((payload.where as { tasks?: unknown }).tasks);
  assert.equal(payload.data.tasks.update[0].where.id, "task-1");
  assert.equal(payload.data.tasks.update[0].data.installRequest.create.device.connect.id, "device-1");
  assert.equal(payload.data.tasks.update[0].data.installRequest.create.requestedBy.connect.id, "helpdesk-1");
  assert.equal(payload.data.tasks.update[0].data.installRequest.create.updateId, updateId);
  assert.equal(payload.data.tasks.update[0].data.installRequest.create.scanId, "scan-1");
});

test("manager review requires a pending proposal and a reason for rejection", async () => {
  const writes: Array<{ where: { id: string; status: PlanStatus }; data: { reviewedById: string; status: PlanStatus } }> = [];
  const prisma = {
    deploymentPlan: {
      findUnique: async () => plan(PlanStatus.PENDING_APPROVAL),
      update: async (args: (typeof writes)[number]) => {
        writes.push(args);
        return { id: "plan-1", status: args.data.status };
      },
    },
    deploymentTask: { findMany: async () => [{ patch: approvedPatch() }] },
    $transaction: () => { throw new Error("Manager review must not open an interactive transaction"); },
  };
  const service = new DeploymentPlansService(prisma as never);
  await assert.rejects(service.review("plan-1", { status: PlanStatus.REJECTED } as never, "manager-1"), /review reason is required/i);
  const approved = await service.review("plan-1", { status: PlanStatus.APPROVED } as never, "manager-1");
  assert.equal(approved.status, PlanStatus.APPROVED);
  assert.equal(writes[0].where.id, "plan-1");
  assert.equal(writes[0].where.status, PlanStatus.PENDING_APPROVAL);
  assert.ok((writes[0].where as { tasks?: unknown }).tasks);
  assert.equal(writes[0].data.reviewedById, "manager-1");
});

test("manager review returns a conflict when the plan changes after it was read", async () => {
  const prisma = {
    deploymentPlan: {
      findUnique: async () => plan(PlanStatus.PENDING_APPROVAL),
      update: async () => { throw new Prisma.PrismaClientKnownRequestError("Record no longer matches", { code: "P2025", clientVersion: "6.19.3" }); },
    },
    deploymentTask: { findMany: async () => [{ patch: approvedPatch() }] },
  };
  const service = new DeploymentPlansService(prisma as never);
  await assert.rejects(
    service.review("plan-1", { status: PlanStatus.APPROVED } as never, "manager-1"),
    /Plan or Patch review changed/i,
  );
});

test("unreviewed or failed Patches block Admin submission, Manager approval and Helpdesk dispatch", async () => {
  let status = PlanStatus.DRAFT;
  let patch = approvedPatch({ testResult: PatchTestResult.NOT_TESTED, testNote: null, testedAt: null, testedById: null });
  let writes = 0;
  const prisma = {
    deploymentPlan: {
      findUnique: async () => ({ ...plan(status), mode: DeploymentMode.WINDOWS_INSTALL, tasks: [{ id: "task-1" }] }),
      update: async () => { writes++; return { id: "plan-1" }; },
    },
    deploymentTask: { findMany: async () => [{ patch }] },
  };
  const service = new DeploymentPlansService(prisma as never);
  await assert.rejects(service.submit("plan-1", "admin-1"), /CVE-2026-2115.*passed VM\/staging test/);
  status = PlanStatus.PENDING_APPROVAL;
  await assert.rejects(service.review("plan-1", { status: PlanStatus.APPROVED } as never, "manager-1"), /passed VM\/staging test/);
  patch = approvedPatch({ testResult: PatchTestResult.FAILED });
  await assert.rejects(service.review("plan-1", { status: PlanStatus.APPROVED } as never, "manager-1"), /passed VM\/staging test/);
  status = PlanStatus.APPROVED;
  await assert.rejects(service.deploy("plan-1", "helpdesk-1"), /passed VM\/staging test/);
  patch = approvedPatch({ patchStatus: "PENDING_REVIEW", testResult: PatchTestResult.NOT_TESTED });
  await assert.rejects(service.deploy("plan-1", "helpdesk-1"), /passed VM\/staging test/);
  assert.equal(writes, 0);
});

test("CreateDeploymentPlanDto and UpdateDeploymentPlanDto validate forceFailureTaskIds", async () => {
  const dev1 = "11111111-1111-4111-8111-111111111111";
  const patch1 = "22222222-2222-4222-8222-222222222222";

  const validCreate = plainToInstance(CreateDeploymentPlanDto, {
    name: "Simulation plan",
    deviceIds: [dev1],
    patchIds: [patch1],
    forceFailureTaskIds: [`${dev1}:${patch1}`, patch1, dev1],
  });
  assert.equal((await validate(validCreate)).length, 0);

  const invalidCreate = plainToInstance(CreateDeploymentPlanDto, {
    name: "Simulation plan",
    deviceIds: [dev1],
    patchIds: [patch1],
    forceFailureTaskIds: [123],
  });
  assert.ok((await validate(invalidCreate)).length > 0);

  const validUpdate = plainToInstance(UpdateDeploymentPlanDto, {
    forceFailureTaskIds: [`${dev1}:${patch1}`],
  });
  assert.equal((await validate(validUpdate)).length, 0);
});

test("create() writes task flags without opening an interactive transaction", async () => {
  const createdPayloads: unknown[] = [];
  const prisma = {
    device: {
      findMany: async ({ where }: { where: { id: { in: string[] } } }) =>
        where.id.in.map((id) => ({ id })),
    },
    patch: {
      findMany: async ({ where }: { where: { id: { in: string[] } } }) =>
        where.id.in.map((id) => ({ id })),
    },
    deploymentPlan: {
      create: async (args: unknown) => {
        createdPayloads.push(args);
        return { id: "plan-1", status: PlanStatus.DRAFT };
      },
    },
    $transaction: () => { throw new Error("Plan creation must not open an interactive transaction"); },
  };

  const service = new DeploymentPlansService(prisma as never);
  await service.create(
    {
      name: "Failure Matrix Plan",
      deviceIds: ["dev-1", "dev-2", "dev-3"],
      patchIds: ["patch-1", "patch-2"],
      forceFailureTaskIds: ["dev-1:patch-1", "patch-2", "dev-3"],
    },
    "admin-1",
  );

  const payload = createdPayloads[0] as {
    data: { tasks: { create: Array<{ deviceId: string; patchId: string; forceFailure: boolean }> } };
  };
  assert.deepEqual(payload.data.tasks.create, [
    { deviceId: "dev-1", patchId: "patch-1", forceFailure: true },
    { deviceId: "dev-1", patchId: "patch-2", forceFailure: true },
    { deviceId: "dev-2", patchId: "patch-1", forceFailure: false },
    { deviceId: "dev-2", patchId: "patch-2", forceFailure: true },
    { deviceId: "dev-3", patchId: "patch-1", forceFailure: true },
    { deviceId: "dev-3", patchId: "patch-2", forceFailure: true },
  ]);

  await service.create(
    {
      name: "Default No-Failure Plan",
      deviceIds: ["dev-1"],
      patchIds: ["patch-1"],
    },
    "admin-1",
  );
  const defaultPayload = createdPayloads[1] as {
    data: { tasks: { create: Array<{ deviceId: string; patchId: string; forceFailure: boolean }> } };
  };
  assert.deepEqual(defaultPayload.data.tasks.create, [
    { deviceId: "dev-1", patchId: "patch-1", forceFailure: false },
  ]);
});
test("update() applies forceFailureTaskIds on task recreation and direct flag updates", async () => {
  const updatedPayloads: unknown[] = [];
  const taskUpdates: unknown[] = [];

  const prisma = {
    deploymentPlan: {
      findUnique: async () => ({
        id: "plan-1",
        status: PlanStatus.DRAFT,
        createdById: "admin-1",
        devices: [{ deviceId: "dev-1" }],
        tasks: [
          { id: "task-1", deviceId: "dev-1", patchId: "patch-1", forceFailure: true },
          { id: "task-2", deviceId: "dev-1", patchId: "patch-2", forceFailure: false },
        ],
      }),
    },
    device: {
      findMany: async ({ where }: { where: { id: { in: string[] } } }) =>
        where.id.in.map((id) => ({ id })),
    },
    patch: {
      findMany: async ({ where }: { where: { id: { in: string[] } } }) =>
        where.id.in.map((id) => ({ id })),
    },
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>) =>
      fn({
        deploymentTask: {
          deleteMany: async () => ({ count: 2 }),
          update: async (args: unknown) => {
            taskUpdates.push(args);
            return args;
          },
        },
        deploymentPlanDevice: {
          deleteMany: async () => ({ count: 1 }),
        },
        deploymentPlan: {
          updateMany: async () => ({ count: 1 }),
          update: async (args: unknown) => {
            updatedPayloads.push(args);
            return { id: "plan-1", status: PlanStatus.DRAFT };
          },
        },
      }),
  };

  const service = new DeploymentPlansService(prisma as never);

  // Recreating tasks with explicit forceFailureTaskIds overrides previous flags
  await service.update(
    "plan-1",
    { deviceIds: ["dev-1", "dev-2"], patchIds: ["patch-1"], forceFailureTaskIds: ["dev-2:patch-1"] },
    "admin-1",
  );
  const recreated = updatedPayloads[0] as {
    data: { tasks: { create: Array<{ deviceId: string; patchId: string; forceFailure: boolean }> } };
  };
  assert.deepEqual(recreated.data.tasks.create, [
    { deviceId: "dev-1", patchId: "patch-1", forceFailure: false },
    { deviceId: "dev-2", patchId: "patch-1", forceFailure: true },
  ]);

  // Passing forceFailureTaskIds alone updates existing tasks in-place
  await service.update("plan-1", { forceFailureTaskIds: ["patch-2"] }, "admin-1");
  assert.deepEqual(taskUpdates, [
    { where: { id: "task-1" }, data: { forceFailure: false } },
    { where: { id: "task-2" }, data: { forceFailure: true } },
  ]);
});

