import os from "node:os";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { parseEnrollmentApiUrl } from "@patch-management/shared";
import { readManualAgentConnection } from "./agent-configuration.js";
import { enrollAgent } from "./agent-enrollment.js";
import { resolveEnrollmentIpv4 } from "./enrollment-network.js";
import { collectWindowsMachineMetadata } from "./windows-machine-metadata.js";
import { scanWindowsUpdates } from "./windows-update-scanner.js";
import { pollInstallRequests } from "./install-client.js";

const version = process.env.AGENT_VERSION ?? "agent-1.0.0";
const heartbeatIntervalMs = readInterval(process.env.AGENT_HEARTBEAT_INTERVAL_MS, 60_000);
const scanIntervalMs = readInterval(process.env.AGENT_SCAN_INTERVAL_MS, 5 * 60_000);
const installPollIntervalMs = readInterval(process.env.AGENT_INSTALL_POLL_INTERVAL_MS, 30_000);

type Connection = { apiUrl: string; deviceId: string; token: string };

async function connectAgent(): Promise<Connection> {
  const configuredUrl = process.env.AGENT_API_URL ?? "http://localhost:4000/api";
  const manual = readManualAgentConnection(process.env);
  if (manual) return { apiUrl: configuredUrl.replace(/\/$/, ""), ...manual };
  if (process.platform !== "win32") throw new Error("Automatic agent enrollment is supported on Windows.");

  const apiUrl = parseEnrollmentApiUrl(configuredUrl, process.env.AGENT_ALLOW_LAN_HTTP === "1");
  if (!apiUrl) {
    throw new Error("Use an HTTPS API address ending in /api. For LAN testing, a private IPv4 HTTP address requires AGENT_ALLOW_LAN_HTTP=1.");
  }
  const appData = process.env.LOCALAPPDATA ?? join(os.homedir(), "AppData", "Local");
  const stateDirectory = process.env.AGENT_STATE_DIR || join(appData, "PatchManagementAgent");
  const [metadata, ipAddress] = await Promise.all([
    collectWindowsMachineMetadata(),
    resolveEnrollmentIpv4(apiUrl),
  ]);
  const device = await enrollAgent({
    apiUrl,
    stateDirectory,
    code: process.env.AGENT_ENROLLMENT_CODE,
    requireExistingIdentity: process.env.AGENT_REQUIRE_EXISTING_IDENTITY === "1",
    metadata: { ...metadata, ipAddress, agentVersion: version },
  });
  return { apiUrl, ...device };
}

async function postAgentEvent(connection: Connection, event: "heartbeat" | "scan", body: Record<string, unknown>) {
  let lastError: unknown;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const response = await fetch(`${connection.apiUrl}/agent/${encodeURIComponent(connection.deviceId)}/${event}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-agent-token": connection.token },
        body: JSON.stringify(body),
        redirect: "error",
        signal: AbortSignal.timeout(15_000),
      });
      await response.body?.cancel().catch(() => undefined);
      if (!response.ok) throw new Error(`${event} failed (HTTP ${response.status})`);
      return;
    } catch (error) {
      lastError = error;
      if (attempt < 3) await delay(attempt * 1_000);
    }
  }
  throw lastError;
}

async function sendHeartbeat(connection: Connection) {
  try {
    await postAgentEvent(connection, "heartbeat", { version });
    console.log(`[agent] heartbeat sent: ${new Date().toISOString()}`);
  } catch (error) {
    console.error("[agent] heartbeat error:", error instanceof Error ? error.message : error);
  }
}

let scanInProgress = false;
async function sendScan(connection: Connection) {
  if (scanInProgress) return;
  scanInProgress = true;
  const startedAt = new Date().toISOString();
  try {
    const result = await scanWindowsUpdates();
    const completedAt = new Date().toISOString();
    await postAgentEvent(connection, "scan", {
      protocolVersion: 1,
      scanId: randomUUID(),
      version,
      os: { name: os.platform(), version: os.release(), architecture: os.arch() },
      startedAt,
      completedAt,
      ...result,
    });
    console.log(`[agent] scan sent: ${result.outcome} at ${completedAt}`);
  } catch (error) {
    console.error("[agent] scan delivery error:", error instanceof Error ? error.message : error);
  } finally {
    scanInProgress = false;
  }
}

async function main() {
  const connection = await connectAgent();
  await Promise.all([sendHeartbeat(connection), sendScan(connection)]);
  if (process.env.AGENT_ENABLE_REAL_INSTALL === "1") {
    void pollInstallRequests(connection.apiUrl, connection.deviceId, connection.token, () => sendScan(connection));
    setInterval(() => void pollInstallRequests(connection.apiUrl, connection.deviceId, connection.token, () => sendScan(connection)), installPollIntervalMs);
  }
  setInterval(() => void sendHeartbeat(connection), heartbeatIntervalMs);
  setInterval(() => void sendScan(connection), scanIntervalMs);
  console.log(`[agent] running for ${connection.deviceId}; heartbeat=${heartbeatIntervalMs}ms, scan=${scanIntervalMs}ms, real-install=${process.env.AGENT_ENABLE_REAL_INSTALL === "1" ? "enabled" : "disabled"}`);
}

function readInterval(value: string | undefined, fallback: number) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function delay(milliseconds: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, milliseconds));
}

void main().catch((error: unknown) => {
  console.error("[agent]", error instanceof Error ? error.message : "Agent could not start.");
  process.exitCode = 1;
});
