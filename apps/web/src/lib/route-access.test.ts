import assert from "node:assert/strict";
import test from "node:test";
import { Role } from "@patch-management/shared";
import { canAccessDashboardRoute, dashboardRouteRoles } from "./route-access";

test("every dashboard route has the same access result for its listed roles", () => {
  for (const [path, allowedRoles] of Object.entries(dashboardRouteRoles)) {
    for (const role of Object.values(Role)) {
      assert.equal(canAccessDashboardRoute(path, role), allowedRoles.includes(role), `${role} ${path}`);
    }
  }
});

test("a user cannot open staff pages through a direct URL", () => {
  for (const path of ["/users", "/security-inventory", "/deployment-plans", "/reports", "/policies", "/audit-logs"]) {
    assert.equal(canAccessDashboardRoute(path, Role.USER), false, path);
  }
  assert.equal(canAccessDashboardRoute("/devices/example-id", Role.USER), true);
  assert.equal(canAccessDashboardRoute("/users-extra", Role.ADMIN), false);
});
