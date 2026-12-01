export const AGENT_TOKEN_PATTERN = /^pma_[A-Za-z0-9_-]{43}$/;
export const ENROLLMENT_CODE_PATTERN = /^pme_[A-Za-z0-9_-]{43}$/;

export interface AgentEnrollmentSubmission {
  installationId: string;
  hostname: string;
  manufacturer?: string;
  model?: string;
  serialNumber?: string;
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

export interface PendingAgentEnrollment extends Omit<AgentEnrollmentSubmission, "manufacturer" | "model" | "serialNumber"> {
  manufacturer: string | null;
  model: string | null;
  serialNumber: string | null;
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

export function parseEnrollmentApiUrl(value: string): string | null {
  try {
    const url = new URL(value.trim());
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    const path = url.pathname.replace(/\/$/, "");
    if ((url.protocol !== "https:" && !(url.protocol === "http:" && loopback)) ||
        url.username || url.password || url.search || url.hash || !path.endsWith("/api")) {
      return null;
    }
    return `${url.origin}${path}`;
  } catch {
    return null;
  }
}
