import "reflect-metadata";
import assert from "node:assert/strict";
import { test } from "node:test";
import { DeploymentMode, PatchTestResult, PlanStatus } from "@prisma/client";
import { DeploymentPlansService } from "../src/modules/deployment-plans/deployment-plans.service";

const deviceId = "11111111-1111-4111-8111-111111111111";
const patchId = "22222222-2222-4222-8222-222222222222";
const updateId = "33333333-3333-4333-8333-333333333333";
const scan = (ageMs = 0) => ({
  protocolVersion: 1, scanId: "scan-1", outcome: "SUCCESS",
  completedAt: new Date(Date.now() - ageMs).toISOString(),
  updates: [{ updateId, title: "Scanned security update" }],
});
const readyPatch = () => ({
  code: "CVE-READY", patchStatus: "APPROVED", managerDecision: "APPROVED",
  managerReviewedAt: new Date(), managerReviewedById: "manager-1",
  securityDecision: "DEPLOY", securityNote: "Assessed", securityReviewedAt: new Date(), securityReviewedById: "security-1",
  testResult: PatchTestResult.PASSED, testEnvironment: "Windows VM", testNote: "Passed", testedAt: new Date(), testedById: "security-1",
});

test("real plan binds each task to the exact fresh scanned update", async () => {
  let created: any;
  const prisma = {
    device: { findMany: async () => [{ id: deviceId }] },
    patch: { findMany: async () => [{ id: patchId }] },
    agentStatus: { findMany: async () => [{ deviceId, lastScanResult: scan() }] },
    deploymentPlan: { create: async (args: unknown) => { created = args; return { id: "plan-1" }; } },
  };
  const service = new DeploymentPlansService(prisma as never);
  await service.create({ name: "Install update", mode: DeploymentMode.WINDOWS_INSTALL, deviceIds: [deviceId], patchIds: [patchId], windowsUpdateMappings: [{ deviceId, patchId, updateId }] }, "admin-1");
  assert.equal(created.data.mode, DeploymentMode.WINDOWS_INSTALL);
  assert.equal(created.data.tasks.create[0].windowsUpdateId, updateId);
  assert.equal(created.data.tasks.create[0].windowsUpdateTitle, "Scanned security update");
  assert.equal(created.data.tasks.create[0].windowsScanId, "scan-1");
  assert.equal(created.data.tasks.create[0].forceFailure, false);
});

test("real plan rejects missing, stale and duplicate mappings", async () => {
  let result = scan(25 * 60 * 60_000);
  const otherPatchId = "44444444-4444-4444-8444-444444444444";
  const prisma = {
    device: { findMany: async () => [{ id: deviceId }] },
    patch: { findMany: async ({ where }: { where: { id: { in: string[] } } }) => where.id.in.map((id) => ({ id })) },
    agentStatus: { findMany: async () => [{ deviceId, lastScanResult: result }] },
  };
  const service = new DeploymentPlansService(prisma as never);
  const base = { name: "Install update", mode: DeploymentMode.WINDOWS_INSTALL, deviceIds: [deviceId], patchIds: [patchId] };
  await assert.rejects(service.create(base, "admin-1"), /Map every device/);
  await assert.rejects(service.create({ ...base, windowsUpdateMappings: [{ deviceId, patchId, updateId }] }, "admin-1"), /recent successful/);
  result = scan();
  await assert.rejects(service.create({ ...base, windowsUpdateMappings: [{ deviceId, patchId, updateId: "different" }] }, "admin-1"), /recent successful/);
  await assert.rejects(service.create({ ...base, patchIds: [patchId, otherPatchId], windowsUpdateMappings: [
    { deviceId, patchId, updateId }, { deviceId, patchId: otherPatchId, updateId },
  ] }, "admin-1"), /same Windows update/);
  await assert.rejects(service.create({ ...base, windowsUpdateMappings: [{ deviceId, patchId, updateId }], forceFailureTaskIds: [patchId] }, "admin-1"), /simulated failures/);
});

test("dispatch creates one expiring agent request only for approved real plan", async () => {
  const tasks = [{ id: "task-1", deviceId, patchId, windowsUpdateId: updateId }];
  const writes: any[] = [];
  let approved = true;
  const prisma = {
    deploymentPlan: {
      findUnique: async () => ({ id: "plan-1", mode: DeploymentMode.WINDOWS_INSTALL, status: approved ? PlanStatus.APPROVED : PlanStatus.DRAFT, tasks }),
      update: async (args: unknown) => { writes.push(args); return { id: "plan-1" }; },
    },
    agentStatus: { findMany: async () => [{ deviceId, lastScanResult: scan() }] },
    deploymentTask: { findMany: async () => [{ patch: readyPatch() }] },
  };
  const service = new DeploymentPlansService(prisma as never);
  const dispatched = await service.deploy("plan-1", "helpdesk-1");
  assert.equal(dispatched.simulation, false);
  assert.equal(writes.length, 1);
  const request = writes[0].data.tasks.update[0].data.installRequest.create;
  assert.equal(request.device.connect.id, deviceId);
  assert.equal(request.requestedBy.connect.id, "helpdesk-1");
  assert.equal(request.updateId, updateId);
  assert.ok(request.expiresAt > new Date());
  approved = false;
  await assert.rejects(service.deploy("plan-1", "helpdesk-1"), /Only approved plans/);
  assert.equal(writes.length, 1);
});
