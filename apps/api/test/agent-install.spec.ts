import "reflect-metadata";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { AgentInstallStatus, PlanStatus, TaskStatus } from "@prisma/client";
import { AgentInstallService } from "../src/modules/agent/agent-install.service";

function assertExtendedTransactionWindow(options: { maxWait: number; timeout: number }) {
  assert.ok(options.maxWait >= 10_000);
  assert.ok(options.timeout >= 30_000);
}

test("agent claims one queued request for its device and cannot claim while busy", async () => {
  let busy = false;
  let claimed = 0;
  const request = {
    id: "request-1", taskId: "task-1", deviceId: "device-1", updateId: "update-1",
    title: "Update", expiresAt: new Date(Date.now() + 60_000), task: { plan: { name: "Approved plan" }, device: { hostname: "WIN-TEST-01" } },
  };
  const tx = {
    $queryRaw: async () => [{ id: "device-1" }],
    agentInstallRequest: {
      findMany: async () => [],
      findFirst: async (args: { where: { status: unknown } }) =>
        typeof args.where.status === "object" ? (busy ? { id: request.id } : null) : request,
      update: async () => { claimed++; return request; },
    },
  };
  const service = new AgentInstallService({ $transaction: async (fn: (client: unknown) => Promise<unknown>, options: { maxWait: number; timeout: number }) => {
    assertExtendedTransactionWindow(options);
    return fn(tx);
  } } as never);
  const first = await service.claim("device-1");
  assert.equal(first.work?.updateId, "update-1");
  assert.equal(claimed, 1);
  busy = true;
  const second = await service.claim("device-1");
  assert.equal(second.work, null);
  assert.equal(claimed, 1);
});

test("a lost claim response can be recovered after consent expires, but active installation cannot", async () => {
  const request = {
    id: "request-1", taskId: "task-1", deviceId: "device-1", updateId: "update-1", title: "Update",
    status: AgentInstallStatus.AWAITING_USER, claimedAt: new Date(Date.now() - 4 * 60_000),
    expiresAt: new Date(Date.now() + 60_000),
    task: { plan: { name: "Approved plan" }, device: { hostname: "WIN-TEST-01" } },
  };
  let recoveryCount = 0;
  const tx = {
    $queryRaw: async () => [{ id: "device-1" }],
    agentInstallRequest: {
      findMany: async () => [],
      findFirst: async ({ where }: { where: { id?: string; task?: { plan: { mode: string; status: string } } } }) => {
        if (where.id) {
          assert.equal(where.id, request.id);
          assert.equal(where.task?.plan.status, PlanStatus.DEPLOYING);
          assert.equal(where.task?.plan.mode, "WINDOWS_INSTALL");
        }
        return request;
      },
      updateMany: async ({ data }: { data: { claimedAt: Date } }) => {
        recoveryCount++;
        request.claimedAt = data.claimedAt;
        return { count: 1 };
      },
    },
  };
  const service = new AgentInstallService({ $transaction: async (fn: (client: unknown) => Promise<unknown>) => fn(tx) } as never);
  const recovered = await service.claim("device-1");
  assert.equal(recovered.recovered, true);
  assert.equal(recovered.work?.id, request.id);
  assert.equal(recoveryCount, 1);
  assert.equal((await service.claim("device-1")).work, null);
  request.status = AgentInstallStatus.DOWNLOADING;
  request.claimedAt = new Date(Date.now() - 4 * 60_000);
  assert.equal((await service.claim("device-1")).work, null);
  assert.equal(recoveryCount, 1);
});

test("agent reports only for its device and follows ordered, idempotent states", async () => {
  const request = {
    id: "request-1", taskId: "task-1", deviceId: "device-1", status: AgentInstallStatus.AWAITING_USER,
    lastEventId: null as string | null, expiresAt: new Date(Date.now() + 60_000), task: { planId: "plan-1" },
  };
  const taskStates: TaskStatus[] = [];
  const planStates: PlanStatus[] = [];
  const tx = {
    $queryRaw: async () => [{ id: request.id }],
    agentInstallRequest: {
      findUniqueOrThrow: async () => ({ ...request }),
      update: async ({ data }: { data: { status: AgentInstallStatus; lastEventId: string } }) => { request.status = data.status; request.lastEventId = data.lastEventId; return request; },
      count: async () => 0,
    },
    deploymentTask: { update: async ({ data }: { data: { status: TaskStatus } }) => { taskStates.push(data.status); return {}; } },
    auditLog: { create: async () => ({}) },
    deploymentPlan: { update: async ({ data }: { data: { status: PlanStatus } }) => { planStates.push(data.status); return {}; } },
  };
  const service = new AgentInstallService({ $transaction: async (fn: (client: unknown) => Promise<unknown>, options: { maxWait: number; timeout: number }) => {
    assertExtendedTransactionWindow(options);
    return fn(tx);
  } } as never);
  const eventId = randomUUID();
  await assert.rejects(service.report("other-device", request.id, { eventId, status: AgentInstallStatus.DOWNLOADING }), /not found/i);
  await assert.rejects(service.report("device-1", request.id, { eventId, status: AgentInstallStatus.INSTALLED }), /state changed/i);
  await service.report("device-1", request.id, { eventId, status: AgentInstallStatus.DOWNLOADING });
  const duplicate = await service.report("device-1", request.id, { eventId, status: AgentInstallStatus.DOWNLOADING });
  assert.equal(duplicate.duplicate, true);
  await service.report("device-1", request.id, { eventId: randomUUID(), status: AgentInstallStatus.INSTALLING });
  await service.report("device-1", request.id, { eventId: randomUUID(), status: AgentInstallStatus.RESTART_REQUIRED });
  assert.deepEqual(taskStates, [TaskStatus.DOWNLOADING, TaskStatus.INSTALLING, TaskStatus.WAITING_RESTART]);
  assert.deepEqual(planStates, [PlanStatus.COMPLETED]);
  await assert.rejects(service.report("device-1", request.id, { eventId: randomUUID(), status: AgentInstallStatus.FAILED }), /state changed/i);
});

for (const status of [AgentInstallStatus.QUEUED, AgentInstallStatus.AWAITING_USER]) {
  test(`an expired ${status} request is marked failed and is never dispatched`, async () => {
    const taskStates: TaskStatus[] = [];
    const planStates: PlanStatus[] = [];
    const tx = {
      $queryRaw: async () => [{ id: "device-1" }],
      agentInstallRequest: {
        findMany: async ({ where }: { where: { status: { in: AgentInstallStatus[] } } }) => {
          assert.ok(where.status.in.includes(status));
          return [{ id: "request-expired", taskId: "task-expired", task: { planId: "plan-1" } }];
        },
        updateMany: async ({ where }: { where: { status: { in: AgentInstallStatus[] } } }) => {
          assert.ok(where.status.in.includes(status));
          return { count: 1 };
        },
        count: async ({ where }: { where: { status: { notIn: AgentInstallStatus[] } } }) =>
          where.status.notIn.includes(AgentInstallStatus.FAILED) ? 0 : 1,
        findFirst: async () => null,
      },
      deploymentTask: { update: async ({ data }: { data: { status: TaskStatus } }) => { taskStates.push(data.status); return {}; } },
      deploymentPlan: { update: async ({ data }: { data: { status: PlanStatus } }) => { planStates.push(data.status); return {}; } },
      auditLog: { create: async () => ({}) },
    };
    const service = new AgentInstallService({ $transaction: async (fn: (client: unknown) => Promise<unknown>) => fn(tx) } as never);
    assert.equal((await service.claim("device-1")).work, null);
    assert.deepEqual(taskStates, [TaskStatus.FAILED]);
    assert.deepEqual(planStates, [PlanStatus.FAILED]);
  });
}
