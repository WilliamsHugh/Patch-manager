export const AGENT_TOKEN_PATTERN = /^pma_[A-Za-z0-9_-]{43}$/;
export const ENROLLMENT_CODE_PATTERN = /^pme_[A-Za-z0-9_-]{43}$/;

export interface AgentEnrollmentSubmission {
  installationId: string;
  hostname: string;
  manufacturer?: string;
  model?: string;
  serialNumber?: string;
  ipAddress?: string;
  operatingSystem: string;
  agentVersion: string;
}

export type AgentEnrollmentState =
  | { status: "PENDING" | "REJECTED" | "INACTIVE" }
  | { status: "APPROVED"; deviceId: string };

export interface AgentEnrollmentBatchInfo {
  id: string;
  name: string;
  createdAt: string;
  expiresAt: string;
}

export interface CreatedAgentEnrollmentBatch extends AgentEnrollmentBatchInfo {
  code: string;
}

export interface PendingAgentEnrollment extends Omit<AgentEnrollmentSubmission, "manufacturer" | "model" | "serialNumber" | "ipAddress"> {
  manufacturer: string | null;
  model: string | null;
  serialNumber: string | null;
  ipAddress: string | null;
  batch: { id: string; name: string };
  lastReceivedAt: string;
  submissionCount: number;
  hostnameMatch: { id: string; hostname: string } | "AMBIGUOUS" | null;
}

export interface AgentEnrollmentQueue {
  requests: PendingAgentEnrollment[];
  pendingCount: number;
  pendingSubmissionCount: number;
  pageSize: number;
}

export function parseEnrollmentApiUrl(value: string, allowLanHttp = false): string | null {
  try {
    const url = new URL(value.trim());
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    const privateIpv4 = /^(?:10\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[01])\.\d+|192\.168\.\d+)\.\d+$/.test(url.hostname);
    const path = url.pathname.replace(/\/$/, "");
    if ((url.protocol !== "https:" && !(url.protocol === "http:" && (loopback || (allowLanHttp && privateIpv4)))) ||
        url.username || url.password || url.search || url.hash || !path.endsWith("/api")) {
      return null;
    }
    return `${url.origin}${path}`;
  } catch {
    return null;
  }
}

export function serializeEnrollmentConfig(apiUrl: string, code: string, allowLanHttp = false): string {
  const config = `AGENT_API_URL=${JSON.stringify(apiUrl)}\r\nAGENT_ENROLLMENT_CODE=${code}\r\n`;
  return allowLanHttp ? `${config}AGENT_ALLOW_LAN_HTTP=1\r\n` : config;
}
