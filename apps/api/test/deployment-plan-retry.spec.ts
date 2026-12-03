import "reflect-metadata";
import assert from "node:assert/strict";
import { test } from "node:test";
import { AgentInstallStatus, DeploymentMode, PatchTestResult, PlanStatus, TaskStatus } from "@prisma/client";
import { DeploymentPlansService } from "../src/modules/deployment-plans/deployment-plans.service";

const deviceId = "11111111-1111-4111-8111-111111111111";
const patchId = "22222222-2222-4222-8222-222222222222";
const updateId = "33333333-3333-4333-8333-333333333333";
const cancelledPlan = () => ({
  id: "plan-1", mode: DeploymentMode.WINDOWS_INSTALL, status: PlanStatus.FAILED, reviewedById: "manager-1",
  tasks: [{
    id: "task-1", deviceId, patchId, windowsUpdateId: updateId, status: TaskStatus.FAILED,
    installRequest: { id: "request-1", status: AgentInstallStatus.CANCELLED },
  }],
});
const freshScan = () => [{ deviceId, lastScanResult: {
  protocolVersion: 1, scanId: "scan-current", outcome: "SUCCESS", completedAt: new Date().toISOString(),
  updates: [{ updateId, title: "Still available Windows update" }],
} }];
const readyPatch = () => ({
  code: "CVE-READY", patchStatus: "APPROVED", managerDecision: "APPROVED",
  managerReviewedAt: new Date(), managerReviewedById: "manager-1",
  securityDecision: "DEPLOY", securityNote: "Assessed", securityReviewedAt: new Date(), securityReviewedById: "security-1",
  testResult: PatchTestResult.PASSED, testEnvironment: "Windows VM", testNote: "Passed", testedAt: new Date(), testedById: "security-1",
});

test("Helpdesk retry requeues the same cancelled request using a fresh scan", async () => {
  let write: any;
  const service = new DeploymentPlansService({
    deploymentPlan: {
      findUnique: async () => cancelledPlan(),
      update: async (args: unknown) => { write = args; return { id: "plan-1" }; },
    },
    agentStatus: { findMany: async () => freshScan() },
    deploymentTask: { findMany: async () => [{ patch: readyPatch() }] },
  } as never);

  const result = await service.retrySafeInstall("plan-1", "helpdesk-1");
  assert.deepEqual(result, { planId: "plan-1", status: PlanStatus.DEPLOYING, simulation: false, retry: true });
  assert.equal(write.where.id, "plan-1");
  assert.equal(write.where.status, PlanStatus.FAILED);
  assert.ok(write.where.tasks);
  const task = write.data.tasks.update[0];
  assert.equal(task.where.id, "task-1");
  assert.equal(task.data.status, TaskStatus.PENDING);
  assert.equal(task.data.windowsScanId, "scan-current");
  assert.equal(task.data.installRequest.create, undefined);
  assert.deepEqual(task.data.installRequest.update.where, { status: AgentInstallStatus.CANCELLED });
  const request = task.data.installRequest.update.data;
  assert.equal(request.status, AgentInstallStatus.QUEUED);
  assert.equal(request.requestedBy.connect.id, "helpdesk-1");
  assert.equal(request.updateId, updateId);
  assert.equal(request.scanId, "scan-current");
  assert.equal(request.lastEventId, undefined);
  assert.ok(request.expiresAt > new Date());
});

test("Helpdesk can retry an acknowledgement failure before any installation started", async () => {
  let write: any;
  const plan = cancelledPlan();
  plan.tasks[0].installRequest = {
    id: "request-1", status: AgentInstallStatus.FAILED, errorCode: "ACCEPTANCE_ACK_FAILED",
  } as typeof plan.tasks[0]["installRequest"];
  const service = new DeploymentPlansService({
    deploymentPlan: {
      findUnique: async () => plan,
      update: async (args: unknown) => { write = args; return { id: "plan-1" }; },
    },
    agentStatus: { findMany: async () => freshScan() },
    deploymentTask: { findMany: async () => [{ patch: readyPatch() }] },
  } as never);
  await service.retrySafeInstall("plan-1", "helpdesk-1");
  assert.deepEqual(write.data.tasks.update[0].data.installRequest.update.where, {
    status: AgentInstallStatus.FAILED, errorCode: "ACCEPTANCE_ACK_FAILED",
  });
  assert.equal(write.data.tasks.update[0].data.installRequest.update.data.status, AgentInstallStatus.QUEUED);
});

test("retry rejects declined, unreviewed, non-real and active plans without writes", async () => {
  const cases = [
    { status: PlanStatus.APPROVED },
    { reviewedById: null },
    { mode: DeploymentMode.SIMULATION },
    { tasks: [{ ...cancelledPlan().tasks[0], installRequest: { status: AgentInstallStatus.DECLINED } }] },
    { tasks: [{ ...cancelledPlan().tasks[0], installRequest: { status: AgentInstallStatus.INSTALLED } }] },
    { tasks: [{ ...cancelledPlan().tasks[0], installRequest: { status: AgentInstallStatus.FAILED, errorCode: "INSTALL_RESULT_UNKNOWN" } }] },
  ];
  for (const change of cases) {
    let writes = 0;
    const service = new DeploymentPlansService({ deploymentPlan: {
      findUnique: async () => ({ ...cancelledPlan(), ...change }),
      update: async () => { writes++; },
    } } as never);
    await assert.rejects(service.retrySafeInstall("plan-1", "helpdesk-1"), /previously approved plan with safe pre-download failures/);
    assert.equal(writes, 0);
  }
});

test("retry rejects an unavailable scanned update before changing the plan", async () => {
  let writes = 0;
  const service = new DeploymentPlansService({
    deploymentPlan: {
      findUnique: async () => cancelledPlan(),
      update: async () => { writes++; },
    },
    agentStatus: { findMany: async () => [{ deviceId, lastScanResult: {
      protocolVersion: 1, scanId: "scan-new", outcome: "SUCCESS", completedAt: new Date().toISOString(), updates: [],
    } }] },
    deploymentTask: { findMany: async () => [{ patch: readyPatch() }] },
  } as never);
  await assert.rejects(service.retrySafeInstall("plan-1", "helpdesk-1"), /missing from a recent successful device scan/);
  assert.equal(writes, 0);
});

test("retry stops when a previously approved Patch loses its passing test", async () => {
  let writes = 0;
  const service = new DeploymentPlansService({
    deploymentPlan: {
      findUnique: async () => cancelledPlan(),
      update: async () => { writes++; },
    },
    deploymentTask: { findMany: async () => [{ patch: { ...readyPatch(), testResult: PatchTestResult.FAILED } }] },
  } as never);
  await assert.rejects(service.retrySafeInstall("plan-1", "helpdesk-1"), /passed VM\/staging test/);
  assert.equal(writes, 0);
});
