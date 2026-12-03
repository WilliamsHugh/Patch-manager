import "reflect-metadata";
import assert from "node:assert/strict";
import { test } from "node:test";
import { DeploymentMode, PlanStatus, TaskStatus } from "@prisma/client";
import { DeploymentPlansService } from "../src/modules/deployment-plans/deployment-plans.service";

test("an approved simulation remains readable but cannot dispatch an agent request", async () => {
  let writes = 0;
  const prisma = {
    deploymentPlan: {
      findUnique: async () => ({ id: "plan-1", status: PlanStatus.APPROVED, mode: DeploymentMode.SIMULATION, tasks: [{ id: "task-1" }] }),
      update: async () => { writes += 1; },
    },
    deploymentTask: {
      findMany: async () => [{ id: "task-1", status: TaskStatus.PENDING }],
    },
  };
  const service = new DeploymentPlansService(prisma as never);
  await assert.rejects(service.deploy("plan-1", "helpdesk-1"), /Only approved Windows install plans/);
  assert.equal(writes, 0);
  const snapshot = await service.findTasks("plan-1");
  assert.equal(snapshot.simulation, true);
  assert.equal(snapshot.tasks[0].status, TaskStatus.PENDING);
});

test("a draft cannot be dispatched", async () => {
  const service = new DeploymentPlansService({ deploymentPlan: {
    findUnique: async () => ({ id: "plan-1", status: PlanStatus.DRAFT, mode: DeploymentMode.WINDOWS_INSTALL, tasks: [] }),
  } } as never);
  await assert.rejects(service.deploy("plan-1", "helpdesk-1"), /Only approved plans/);
});
