import { randomBytes, randomUUID } from "node:crypto";
import { link, mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { AGENT_TOKEN_PATTERN, type AgentEnrollmentSubmission } from "@patch-management/shared";

type InstallationIdentity = { apiUrl: string; installationId: string; token: string };
type EnrollmentOptions = {
  apiUrl: string;
  code?: string;
  requireExistingIdentity?: boolean;
  stateDirectory: string;
  metadata: Omit<AgentEnrollmentSubmission, "installationId">;
};
type Wait = (milliseconds: number) => Promise<void>;
const UUID_V4 = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i;

export async function enrollAgent(options: EnrollmentOptions, request = fetch, wait: Wait = delay) {
  const { apiUrl, code, stateDirectory, metadata, requireExistingIdentity } = options;
  const identity = await loadInstallationIdentity(stateDirectory, apiUrl, requireExistingIdentity);
  const url = `${apiUrl}/agent/enrollment/requests`;
  const headers = { "x-agent-token": identity.token };
  let state = await requestEnrollment(url, {
    method: "POST",
    headers: { ...headers, "content-type": "application/json", ...(code ? { "x-enrollment-code": code } : {}) },
    body: JSON.stringify({ ...metadata, installationId: identity.installationId }),
  }, request, wait);

  if (state.status === "PENDING") console.log(`[agent] waiting for enrollment approval (${identity.installationId})`);
  while (state.status === "PENDING") {
    await wait(15_000);
    state = await requestEnrollment(`${url}/${identity.installationId}`, { headers }, request, wait);
  }
  if (state.status === "APPROVED" && typeof state.deviceId === "string" && UUID_V4.test(state.deviceId)) {
    return { deviceId: state.deviceId, token: identity.token };
  }
  if (state.status === "REJECTED") throw new Error("Enrollment was rejected. Contact the administrator before re-enrolling.");
  if (state.status === "INACTIVE") throw new Error("This agent credential is no longer active. Contact the administrator.");
  throw new Error("The enrollment API returned an invalid approval result.");
}

async function requestEnrollment(url: string, options: RequestInit, request: typeof fetch, wait: Wait) {
  let backoffMs = 2_000;
  for (;;) {
    const response = await request(url, {
      ...options,
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    }).catch(() => null);

    if (response?.ok) {
      const body: unknown = await response.json().catch(() => null);
      if (!body || typeof body !== "object" || !("status" in body)) {
        throw new Error("The enrollment API returned an invalid response.");
      }
      return body as { status: unknown; deviceId?: unknown };
    }
    if (response && response.status < 500 && response.status !== 429) {
      await response.body?.cancel().catch(() => undefined);
      if (response.status === 401) {
        throw new Error("Enrollment was not authorized. Check the batch configuration and expiry with the administrator.");
      }
      throw new Error(`Enrollment failed (HTTP ${response.status}). Check the agent configuration or contact the administrator.`);
    }
    await response?.body?.cancel().catch(() => undefined);
    console.warn("[agent] enrollment API unavailable. Check the server address, network, and certificate. Retrying.");
    await wait(backoffMs);
    backoffMs = Math.min(backoffMs * 2, 60_000);
  }
}

export async function loadInstallationIdentity(directory: string, apiUrl: string, requireExisting = false): Promise<InstallationIdentity> {
  const file = join(directory, "enrollment.json");
  const existing = await readIdentity(file, apiUrl);
  if (existing) return existing;
  if (requireExisting) {
    throw new Error(`The saved enrollment identity is missing from ${directory}. Check AGENT_STATE_DIR and the Windows account used for setup; no new identity was created.`);
  }

  await mkdir(directory, { recursive: true, mode: 0o700 });
  const identity = { apiUrl, installationId: randomUUID(), token: `pma_${randomBytes(32).toString("base64url")}` };
  const temporaryFile = join(directory, `enrollment-${identity.installationId}.tmp`);
  await writeFile(temporaryFile, JSON.stringify(identity), { flag: "wx", mode: 0o600 });
  try {
    // Publish the complete file once even when two processes start in the same Windows profile.
    await link(temporaryFile, file);
    return identity;
  } catch (error) {
    if (hasErrorCode(error, "EEXIST")) {
      const winner = await readIdentity(file, apiUrl);
      if (winner) return winner;
    }
    throw error;
  } finally {
    await unlink(temporaryFile).catch(() => undefined);
  }
}

async function readIdentity(file: string, apiUrl: string): Promise<InstallationIdentity | null> {
  const content = await readFile(file, "utf8").catch((error: unknown) => {
    if (hasErrorCode(error, "ENOENT")) return null;
    throw error;
  });
  if (content === null) return null;

  let identity: Partial<InstallationIdentity> | null;
  try {
    identity = JSON.parse(content);
  } catch {
    throw new Error("The saved enrollment identity is unreadable. Contact the administrator before resetting it.");
  }
  if (!identity || typeof identity.installationId !== "string" || !UUID_V4.test(identity.installationId) ||
      typeof identity.token !== "string" || !AGENT_TOKEN_PATTERN.test(identity.token)) {
    throw new Error("The saved enrollment identity is invalid. Contact the administrator before resetting it.");
  }
  if (identity.apiUrl !== apiUrl) {
    throw new Error("The saved enrollment identity belongs to a different API URL. Check AGENT_API_URL or choose a separate AGENT_STATE_DIR.");
  }
  return { apiUrl, installationId: identity.installationId, token: identity.token };
}

function hasErrorCode(error: unknown, code: string) {
  return error instanceof Error && "code" in error && error.code === code;
}
