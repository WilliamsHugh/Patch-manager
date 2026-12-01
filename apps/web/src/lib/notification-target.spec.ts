import assert from "node:assert/strict";
import test from "node:test";
import { Role } from "@patch-management/shared";
import { resolveNotificationTarget } from "./notification-target";

test("resolves resource links that the recipient can access", () => {
  assert.equal(resolveNotificationTarget("/devices?deviceId=device-1", Role.USER), "/devices?deviceId=device-1");
  assert.equal(resolveNotificationTarget("/tickets?ticketId=ticket-1", Role.USER), "/tickets?ticketId=ticket-1");
  assert.equal(resolveNotificationTarget("/deployment-plans?planId=plan-1", Role.MANAGER), "/deployment-plans?planId=plan-1");
  assert.equal(resolveNotificationTarget("/patches?patchId=patch-1", Role.SECURITY_ANALYST), "/patches?patchId=patch-1");
});

test("rejects forbidden and unsafe notification destinations", () => {
  assert.equal(resolveNotificationTarget("/deployment-plans?planId=plan-1", Role.USER), null);
  assert.equal(resolveNotificationTarget("https://evil.example/patches?patchId=1", Role.ADMIN), null);
  assert.equal(resolveNotificationTarget("//evil.example/patches?patchId=1", Role.ADMIN), null);
  assert.equal(resolveNotificationTarget("/patches?patchId=1&next=/users", Role.ADMIN), null);
  assert.equal(resolveNotificationTarget("/patches?patchId=1#section", Role.ADMIN), null);
  assert.equal(resolveNotificationTarget(null, Role.ADMIN), null);
});
