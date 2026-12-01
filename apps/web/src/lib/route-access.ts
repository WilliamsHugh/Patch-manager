import { Role } from "@patch-management/shared";

const allRoles = [Role.ADMIN, Role.MANAGER, Role.IT_HELPDESK, Role.SECURITY_ANALYST, Role.USER];
const staffRoles = [Role.ADMIN, Role.MANAGER, Role.IT_HELPDESK, Role.SECURITY_ANALYST];

// This map controls navigation and page rendering. API guards remain authoritative.
export const dashboardRouteRoles: Record<string, readonly Role[]> = {
  "/dashboard": allRoles,
  "/users": [Role.ADMIN],
  "/software": allRoles,
  "/patches": allRoles,
  "/security-inventory": staffRoles,
  "/devices": allRoles,
  "/deployment-plans": staffRoles,
  "/tickets": [Role.ADMIN, Role.MANAGER, Role.IT_HELPDESK, Role.USER],
  "/notifications": allRoles,
  "/reports": staffRoles,
  "/policies": [Role.ADMIN, Role.MANAGER, Role.IT_HELPDESK],
  "/audit-logs": [Role.ADMIN, Role.SECURITY_ANALYST],
  "/profile": allRoles,
};

export function canAccessDashboardRoute(pathname: string, role: Role): boolean {
  const route = Object.keys(dashboardRouteRoles).find(
    (path) => pathname === path || pathname.startsWith(`${path}/`),
  );
  return route !== undefined && dashboardRouteRoles[route].includes(role);
}
