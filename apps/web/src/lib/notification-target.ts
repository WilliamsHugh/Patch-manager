import { Role } from "@patch-management/shared";
import { canAccessDashboardRoute } from "./route-access";

const targetParameters: Record<string, string> = {
  "/deployment-plans": "planId",
  "/devices": "deviceId",
  "/patches": "patchId",
  "/tickets": "ticketId",
};

export function resolveNotificationTarget(targetPath: string | null | undefined, role: Role | null): string | null {
  if (!targetPath?.startsWith("/") || targetPath.startsWith("//") || !role) return null;
  try {
    const url = new URL(targetPath, "https://patchflow.invalid");
    const parameter = targetParameters[url.pathname];
    if (url.origin !== "https://patchflow.invalid" || url.hash || !parameter || url.searchParams.size !== 1) return null;
    const id = url.searchParams.get(parameter);
    if (!id || !/^[A-Za-z0-9_-]+$/.test(id) || !canAccessDashboardRoute(url.pathname, role)) return null;
    return `${url.pathname}?${parameter}=${encodeURIComponent(id)}`;
  } catch {
    return null;
  }
}
