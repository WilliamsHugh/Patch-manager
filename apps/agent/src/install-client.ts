import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { AgentInstallStatus, type AgentInstallWork } from "@patch-management/shared";

type InstallEvent = { eventId: string; status: AgentInstallStatus; errorCode?: string; errorSummary?: string };
type PendingReport = { requestId: string; event: InstallEvent };
type InstallResult = Pick<InstallEvent, "status" | "errorCode" | "errorSummary">;
type Transport = (url: string, body: unknown) => Promise<unknown>;
type Consent = (work: AgentInstallWork) => Promise<InstallResult | "ACCEPT">;
type Installer = (updateId: string, onInstalling: () => Promise<void>) => Promise<InstallResult>;

const consentScript = path.join(__dirname, "install-consent.ps1");
const consentLauncherScript = path.join(__dirname, "launch-install-consent.ps1");
const installScript = path.join(__dirname, "windows-update-install.ps1");
const updateIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// The API's install transactions can wait 10 seconds and run for 30 seconds.
// A shorter client deadline can orphan a committed claim before its response arrives.
const installApiTimeoutMs = 60_000;
let busy = false;

export async function pollInstallRequests(apiUrl: string, deviceId: string, token: string, rescan: () => Promise<void>) {
  if (busy || process.env.AGENT_ENABLE_REAL_INSTALL !== "1") return;
  busy = true;
  const debug = process.env.AGENT_INSTALL_DEBUG === "1";
  const post: Transport = async (url, body) => {
    const operation = url.endsWith("/claim") ? "claim" : "event";
    const startedAt = Date.now();
    if (debug) console.log(`[agent] install ${operation} request started`);
    try {
      const response = await fetch(url, {
        method: "POST", headers: { "Content-Type": "application/json", "x-agent-token": token },
        body: JSON.stringify(body), signal: AbortSignal.timeout(installApiTimeoutMs),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const result: unknown = await response.json();
      if (debug) console.log(`[agent] install ${operation} request completed in ${Date.now() - startedAt}ms`);
      return result;
    } catch (error) {
      throw new Error(`install ${operation} request failed after ${Date.now() - startedAt}ms: ${transportFailure(error)}`);
    }
  };
  try {
    await processInstallOnce(apiUrl, deviceId, post, promptForConsent, installWindowsUpdate, rescan);
  } catch (error) {
    console.error("[agent] install poll error:", summarize(error));
  } finally {
    busy = false;
  }
}

/** One poll is exported with injected effects so Linux fixtures cannot invoke Windows Update. */
export async function processInstallOnce(
  apiUrl: string, deviceId: string, post: Transport, consent: Consent,
  install: Installer, rescan: () => Promise<void>, stateDir = installStateDir(),
) {
  await mkdir(stateDir, { recursive: true, mode: 0o700 });
  const spool = path.join(stateDir, "install-result.json");
  // A terminal result is recorded before delivery. Never claim another request until it is acknowledged.
  const pending = await readPending(spool);
  if (pending) {
    await post(eventUrl(apiUrl, deviceId, pending.requestId), pending.event);
    await unlink(spool);
  }
  // Verify local result storage before claiming work or asking for consent.
  const probe = path.join(stateDir, `.write-${randomUUID()}`);
  await writeFile(probe, "", { mode: 0o600 });
  await unlink(probe);
  if (process.platform !== "win32" && consent === promptForConsent) return;

  const claimed = await post(`${apiUrl}/agent/${deviceId}/install-requests/claim`, {});
  const work = parseWork(claimed, deviceId);
  if (!work) {
    if (process.env.AGENT_INSTALL_DEBUG === "1") console.log("[agent] install claim returned no work");
    return;
  }
  if (claimed && typeof claimed === "object" && "recovered" in claimed && claimed.recovered === true) {
    console.log(`[agent] install request ${work.id} recovered after an earlier claim response was lost`);
  }
  console.log(`[agent] install request ${work.id} claimed; waiting for local approval`);
  const report = async (event: InstallEvent) => post(eventUrl(apiUrl, deviceId, work.id), event);
  const terminal = async (result: InstallResult) => {
    const event: InstallEvent = { eventId: randomUUID(), ...result };
    const tmp = `${spool}.${event.eventId}.tmp`;
    await writeFile(tmp, JSON.stringify({ requestId: work.id, event }), { mode: 0o600 });
    await rename(tmp, spool);
    await report(event);
    await unlink(spool);
  };

  let decision: InstallResult | "ACCEPT";
  try {
    decision = await consent(work);
  } catch (error) {
    decision = { status: AgentInstallStatus.FAILED, errorCode: "PROMPT_ERROR", errorSummary: summarize(error) };
  }
  console.log(`[agent] install request ${work.id} local decision: ${decision === "ACCEPT" ? "ACCEPTED" : decision.status}`);
  if (decision !== "ACCEPT") {
    await terminal(decision);
    return;
  }
  if (new Date(work.expiresAt).getTime() <= Date.now()) {
    await terminal({ status: AgentInstallStatus.TIMED_OUT, errorCode: "REQUEST_EXPIRED" });
    return;
  }
  // The server must acknowledge acceptance before any download begins.
  try {
    await report({ eventId: randomUUID(), status: AgentInstallStatus.DOWNLOADING });
    console.log(`[agent] install request ${work.id} status: DOWNLOADING`);
  } catch (error) {
    await terminal({ status: AgentInstallStatus.FAILED, errorCode: "ACCEPTANCE_ACK_FAILED", errorSummary: summarize(error) });
    return;
  }
  let attempted = false;
  let result: InstallResult;
  try {
    attempted = true;
    result = await install(work.updateId, async () => {
      try {
        await report({ eventId: randomUUID(), status: AgentInstallStatus.INSTALLING });
        console.log(`[agent] install request ${work.id} status: INSTALLING`);
      } catch (error) { console.error("[agent] install progress report error:", summarize(error)); }
    });
  } catch (error) {
    result = { status: AgentInstallStatus.FAILED, errorCode: "INSTALL_RESULT_UNKNOWN", errorSummary: summarize(error) };
  }
  try {
    await terminal(result);
    console.log(`[agent] install request ${work.id} result sent: ${result.status}`);
  }
  finally {
    if (attempted) await rescan().catch((error: unknown) => console.error("[agent] post-install scan error:", summarize(error)));
  }
}

function eventUrl(apiUrl: string, deviceId: string, requestId: string) {
  return `${apiUrl}/agent/${deviceId}/install-requests/${requestId}/events`;
}

function parseWork(value: unknown, deviceId: string): AgentInstallWork | null {
  if (!value || typeof value !== "object" || !("work" in value)) throw new Error("Invalid install claim response");
  const work = value.work;
  if (work === null) return null;
  if (!work || typeof work !== "object") throw new Error("Invalid install request");
  const item = work as Record<string, unknown>;
  if (typeof item.id !== "string" || typeof item.taskId !== "string" || item.deviceId !== deviceId ||
      typeof item.updateId !== "string" || !updateIdPattern.test(item.updateId) ||
      typeof item.hostname !== "string" || item.hostname.length > 100 ||
      typeof item.title !== "string" || item.title.length > 300 ||
      typeof item.planName !== "string" || item.planName.length > 200 ||
      typeof item.expiresAt !== "string" || !Number.isFinite(Date.parse(item.expiresAt))) {
    throw new Error("Invalid install request fields");
  }
  return item as unknown as AgentInstallWork;
}

async function readPending(spool: string): Promise<PendingReport | null> {
  let data: string;
  try { data = await readFile(spool, "utf8"); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return null; throw error; }
  const parsed = JSON.parse(data) as PendingReport;
  if (typeof parsed.requestId !== "string" || typeof parsed.event?.eventId !== "string") throw new Error("Invalid pending install report; manual recovery required");
  return parsed;
}

function installStateDir() {
  return process.env.AGENT_STATE_DIR?.trim() || path.join(process.env.LOCALAPPDATA || os.homedir(), "PatchManagementAgent");
}

export async function promptForConsent(work: AgentInstallWork): Promise<InstallResult | "ACCEPT"> {
  if (process.platform !== "win32") return { status: AgentInstallStatus.FAILED, errorCode: "WINDOWS_REQUIRED" };
  const decisionPath = path.join(os.tmpdir(), `patchflow-decision-${randomUUID()}.txt`);
  const env = windowsChildEnv({
    PATCH_INSTALL_PLAN: printable(work.planName), PATCH_INSTALL_DEVICE: `${printable(work.hostname)} (${work.deviceId})`,
    PATCH_INSTALL_TITLE: printable(work.title), PATCH_INSTALL_UPDATE_ID: work.updateId, PATCH_DECISION_PATH: decisionPath,
  });
  try {
    console.log(`[agent] install request ${work.id} opening local consent window`);
    const result = await runPowerShell(consentScript, env, 130_000, true, (line) => {
      if (/^PATCH_CONSENT:(?:SCRIPT_MISSING|LAUNCHING|WINDOW_STARTED|PROMPT_EXIT_[0-9]+|PROMPT_TIMEOUT|LAUNCH_FAILED)$/.test(line)) {
        console.log(`[agent] install request ${work.id} ${line}`);
      }
    });
    if (result.timedOut) return { status: AgentInstallStatus.TIMED_OUT, errorCode: "CONSENT_TIMEOUT" };
    const answer = (await readFile(decisionPath, "utf8").catch(() => "MISSING")).replace(/^\uFEFF/, "").trim();
    const label = ["ACCEPT", "DECLINED", "CANCELLED", "PROMPT_ERROR", "MISSING"].includes(answer) ? answer : "INVALID";
    console.log(`[agent] install request ${work.id} consent result: ${label}`);
    if (answer === "ACCEPT") return "ACCEPT";
    if (answer === "DECLINED") return { status: AgentInstallStatus.DECLINED };
    if (answer === "PROMPT_ERROR" || answer === "MISSING" || label === "INVALID") return { status: AgentInstallStatus.FAILED, errorCode: "PROMPT_ERROR" };
    return { status: AgentInstallStatus.CANCELLED };
  } catch (error) {
    console.error(`[agent] install request ${work.id} consent window error: ${summarize(error)}`);
    if (error instanceof Error && error.message === "PowerShell exited with code 125") {
      return { status: AgentInstallStatus.FAILED, errorCode: "PROMPT_ERROR" };
    }
    if (error instanceof Error && error.message.startsWith("PowerShell exited with code")) {
      return { status: AgentInstallStatus.CANCELLED, errorCode: "PROMPT_CLOSED" };
    }
    return { status: AgentInstallStatus.FAILED, errorCode: "PROMPT_ERROR", errorSummary: summarize(error) };
  } finally {
    await unlink(decisionPath).catch(() => undefined);
  }
}

export async function installWindowsUpdate(updateId: string, onInstalling: () => Promise<void>): Promise<InstallResult> {
  if (process.platform !== "win32") return { status: AgentInstallStatus.FAILED, errorCode: "WINDOWS_REQUIRED" };
  if (!updateIdPattern.test(updateId)) return { status: AgentInstallStatus.FAILED, errorCode: "INVALID_UPDATE_ID" };
  let phase: Promise<void> = Promise.resolve();
  const output = await runPowerShell(installScript, windowsChildEnv({ PATCH_INSTALL_UPDATE_ID: updateId }), 45 * 60_000, false,
    (line) => { if (line === "PHASE:INSTALLING") phase = phase.then(onInstalling); });
  await phase;
  if (output.timedOut) return { status: AgentInstallStatus.FAILED, errorCode: "INSTALL_TIMEOUT_RESULT_UNKNOWN" };
  const finalLine = output.lines.filter((line) => line.startsWith("{")).at(-1);
  if (!finalLine) return { status: AgentInstallStatus.FAILED, errorCode: "WINDOWS_UPDATE_NO_RESULT" };
  const parsed = JSON.parse(finalLine) as InstallResult;
  if (![AgentInstallStatus.FAILED, AgentInstallStatus.INSTALLED, AgentInstallStatus.RESTART_REQUIRED].includes(parsed.status)) {
    return { status: AgentInstallStatus.FAILED, errorCode: "WINDOWS_UPDATE_BAD_RESULT" };
  }
  return {
    status: parsed.status,
    ...(typeof parsed.errorCode === "string" ? { errorCode: parsed.errorCode.slice(0, 64) } : {}),
    ...(typeof parsed.errorSummary === "string" ? { errorSummary: parsed.errorSummary.slice(0, 500) } : {}),
  };
}

async function runPowerShell(
  script: string, env: NodeJS.ProcessEnv, timeoutMs: number, separateConsole: boolean,
  onLine?: (line: string) => void,
): Promise<{ lines: string[]; timedOut: boolean }> {
  return new Promise((resolve, reject) => {
    const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", separateConsole ? consentLauncherScript : script], {
      shell: false,
      env: separateConsole ? { ...env, PATCH_CONSENT_SCRIPT: script } : env,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    const lines: string[] = [];
    let bytes = 0;
    let timedOut = false;
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve({ lines: [...lines, output.trim()].filter(Boolean), timedOut });
    };
    const timer = setTimeout(() => { timedOut = true; child.kill(); }, timeoutMs);
    child.stdout?.on("data", (chunk: Buffer) => {
      bytes += chunk.length;
      if (bytes > 64 * 1024) { child.kill(); finish(new Error("Windows Update output limit exceeded")); return; }
      output += chunk.toString("utf8");
      const parts = output.split(/\r?\n/);
      output = parts.pop() ?? "";
      for (const line of parts) {
        const cleaned = line.trim();
        if (cleaned) { lines.push(cleaned); onLine?.(cleaned); }
      }
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      bytes += chunk.length;
      if (bytes > 64 * 1024) { child.kill(); finish(new Error("Windows Update output limit exceeded")); }
    });
    child.on("error", (error) => finish(error));
    child.on("close", (code) => {
      if (separateConsole && code === 124) { timedOut = true; finish(); return; }
      if (code !== 0 && !timedOut) finish(new Error(`PowerShell exited with code ${code}`));
      else finish();
    });
  });
}

function summarize(error: unknown) {
  return error instanceof Error ? error.message.slice(0, 400) : "Unexpected agent install error";
}

function transportFailure(error: unknown) {
  const name = error instanceof Error ? error.name : "Error";
  const cause = error instanceof Error ? error.cause : undefined;
  const code = cause && typeof cause === "object" && "code" in cause ? cause.code : undefined;
  const safeCode = typeof code === "string" && /^[A-Z0-9_]{1,40}$/.test(code) ? ` (${code})` : "";
  return `${name}: ${summarize(error)}${safeCode}`;
}

function printable(value: string) {
  return value.replace(/[\x00-\x1f\x7f]/g, " ");
}

function windowsChildEnv(extra: NodeJS.ProcessEnv) {
  const env = { ...process.env, ...extra };
  delete env.AGENT_API_TOKEN;
  delete env.AGENT_ENROLLMENT_CODE;
  return env;
}
