import { AGENT_TOKEN_PATTERN } from "@patch-management/shared";

const DEVICE_UUID_PATTERN = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

export function readManualAgentConnection(env: NodeJS.ProcessEnv): { deviceId: string; token: string } | null {
  const deviceId = env.AGENT_DEVICE_ID?.trim();
  const token = env.AGENT_API_TOKEN?.trim();
  const enrollmentCode = env.AGENT_ENROLLMENT_CODE?.trim();

  if (enrollmentCode && (deviceId || token)) {
    throw new Error("Enrollment and manual credentials cannot be combined. Remove AGENT_DEVICE_ID and AGENT_API_TOKEN to use the downloaded batch configuration.");
  }
  if (!deviceId && !token) return null;
  if (!deviceId || !token) {
    throw new Error("Manual setup requires both AGENT_DEVICE_ID and AGENT_API_TOKEN.");
  }
  if (!DEVICE_UUID_PATTERN.test(deviceId)) {
    throw new Error("AGENT_DEVICE_ID must be the device UUID from Device inventory, not a token hash or installation ID.");
  }
  if (!AGENT_TOKEN_PATTERN.test(token)) {
    throw new Error("AGENT_API_TOKEN must be the one-time pma_ credential issued for that device.");
  }
  return { deviceId, token };
}
