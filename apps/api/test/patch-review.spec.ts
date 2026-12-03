import "reflect-metadata";
import assert from "node:assert/strict";
import { test } from "node:test";
import { PatchSeverity, PatchTestResult, Role } from "@prisma/client";
import { Reflector } from "@nestjs/core";
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { RolesGuard } from "../src/common/guards/roles.guard";
import { PatchesController } from "../src/modules/patches/patches.controller";
import { RecordPatchTestDto } from "../src/modules/patches/dto/record-patch-test.dto";
import { SecurityReviewDto } from "../src/modules/patches/dto/security-review.dto";
import { PatchesService } from "../src/modules/patches/patches.service";

test("only Security Analyst assesses and records tests; only Manager decides", () => {
  const guard = new RolesGuard(new Reflector());
  const permitted = (name: "securityReview" | "recordTest" | "managerDecision", role: Role) => guard.canActivate({
    getHandler: () => PatchesController.prototype[name], getClass: () => PatchesController,
    switchToHttp: () => ({ getRequest: () => ({ user: { role } }) }),
  } as never);
  for (const action of ["securityReview", "recordTest"] as const) {
    assert.equal(permitted(action, Role.SECURITY_ANALYST), true);
    assert.equal(permitted(action, Role.ADMIN), false);
    assert.equal(permitted(action, Role.MANAGER), false);
    assert.equal(permitted(action, Role.IT_HELPDESK), false);
  }
  assert.equal(permitted("managerDecision", Role.MANAGER), true);
  assert.equal(permitted("managerDecision", Role.SECURITY_ANALYST), false);
});

test("review DTOs require assessed severity and a pass/fail result", async () => {
  const review = plainToInstance(SecurityReviewDto, {
    severity: "UNKNOWN", securityNote: "Investigated affected build", securityDecision: "DEPLOY",
  });
  assert.ok((await validate(review)).length > 0);
  const testRecord = plainToInstance(RecordPatchTestDto, {
    result: PatchTestResult.NOT_TESTED, environment: "VM", testNote: "Brief",
  });
  assert.ok((await validate(testRecord)).length > 0);
});

test("approval waits for assessment and a passed manual test; failed tests can be repeated", async () => {
  const state: Record<string, unknown> = {
    id: "patch-1", code: "CVE-2026-2115", patchStatus: "PENDING_REVIEW",
    severity: PatchSeverity.MEDIUM, testResult: PatchTestResult.NOT_TESTED,
  };
  const prisma = { patch: {
    updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
      for (const [key, expected] of Object.entries(where)) {
        if (typeof expected === "object" && expected !== null && "not" in expected) {
          if (state[key] === (expected as { not: unknown }).not) return { count: 0 };
        } else if (state[key] !== expected) return { count: 0 };
      }
      Object.assign(state, data);
      return { count: 1 };
    },
    findUnique: async () => ({ ...state }),
  } };
  const service = new PatchesService(prisma as never);
  await assert.rejects(service.managerDecision("patch-1", { managerDecision: "APPROVED" }, "manager-1"), /passed VM\/staging test/);

  const assessed = await service.securityReview("patch-1", {
    severity: PatchSeverity.CRITICAL, securityNote: "  Affected Chrome builds permit code execution.  ", securityDecision: "DEPLOY",
  }, "security-1");
  assert.equal(assessed.patchStatus, "UNDER_REVIEW");
  assert.equal(assessed.severity, PatchSeverity.CRITICAL);
  assert.equal(assessed.securityNote, "Affected Chrome builds permit code execution.");
  await assert.rejects(service.managerDecision("patch-1", { managerDecision: "APPROVED" }, "manager-1"), /passed VM\/staging test/);
  await assert.rejects(service.recordTest("patch-1", {
    result: PatchTestResult.PASSED, environment: "  ", testNote: "Installed on staging VM",
  }, "security-1"), /environment/);

  const failed = await service.recordTest("patch-1", {
    result: PatchTestResult.FAILED, environment: "Windows 11 staging VM", testNote: "Installer returned an error code",
  }, "security-1");
  assert.equal(failed.testResult, PatchTestResult.FAILED);
  await assert.rejects(service.managerDecision("patch-1", { managerDecision: "APPROVED" }, "manager-1"), /passed VM\/staging test/);

  const passed = await service.recordTest("patch-1", {
    result: PatchTestResult.PASSED, environment: "Windows 11 staging VM", testNote: "Target version and smoke test passed",
  }, "security-2");
  assert.equal(passed.testedById, "security-2");
  state.securityNote = null;
  await assert.rejects(service.managerDecision("patch-1", { managerDecision: "APPROVED" }, "manager-1"), /written security assessment/);
  state.securityNote = "Affected Chrome builds permit code execution.";
  assert.equal((await service.managerDecision("patch-1", { managerDecision: "APPROVED" }, "manager-1")).patchStatus, "APPROVED");
  await assert.rejects(service.recordTest("patch-1", {
    result: PatchTestResult.PASSED, environment: "Windows 11 staging VM", testNote: "Target version and smoke test passed",
  }, "security-1"), /awaiting a Manager decision/);
});

test("Manager can reject an assessed Patch without a passing test", async () => {
  const service = new PatchesService({ patch: {
    updateMany: async () => ({ count: 1 }),
    findUnique: async () => ({ id: "patch-1", patchStatus: "REJECTED" }),
  } } as never);
  assert.equal((await service.managerDecision("patch-1", { managerDecision: "REJECTED" }, "manager-1")).patchStatus, "REJECTED");
});

test("Admin catalog edits clear the previous review and manual test", async () => {
  let saved: Record<string, unknown> = {};
  const service = new PatchesService({ patch: {
    findUnique: async () => ({ id: "patch-1", code: "CVE-2026-2115", softwareId: "software-1" }),
    update: async ({ data }: { data: Record<string, unknown> }) => { saved = data; return data; },
  } } as never);
  await service.update("patch-1", { title: "Corrected title" });
  assert.equal(saved.patchStatus, "PENDING_REVIEW");
  assert.equal(saved.testResult, PatchTestResult.NOT_TESTED);
  assert.equal(saved.testNote, null);
  assert.equal(saved.testedById, null);
  assert.equal(saved.managerDecision, null);
});
