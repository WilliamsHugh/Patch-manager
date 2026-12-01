import { DeviceStatus } from "@prisma/client";

export const HEARTBEAT_TIMEOUT_MS = 5 * 60 * 1000;

type Heartbeat = {
  isConnected: boolean;
  lastHeartbeatAt: Date | null;
} | null;

export function deviceConnectionStatus(agent: Heartbeat, now = Date.now()): DeviceStatus {
  if (!agent?.isConnected || !agent.lastHeartbeatAt) return DeviceStatus.OFFLINE;
  const age = now - agent.lastHeartbeatAt.getTime();
  return age >= 0 && age <= HEARTBEAT_TIMEOUT_MS ? DeviceStatus.ONLINE : DeviceStatus.OFFLINE;
}

export function withConnectionStatus<T extends { agentStatus: Heartbeat }>(device: T) {
  return { ...device, status: deviceConnectionStatus(device.agentStatus) };
}
