import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { AgentInstallStatus } from "@patch-management/shared";
import { processInstallOnce } from "../src/install-client";

const deviceId = "11111111-1111-4111-8111-111111111111";
const work = {
  id: "22222222-2222-4222-8222-222222222222",
  taskId: "33333333-3333-4333-8333-333333333333",
  deviceId,
  hostname: "WIN-TEST-01",
  updateId: "44444444-4444-4444-8444-444444444444",
  title: "Selected Windows security update",
  planName: "Approved plan",
  expiresAt: new Date(Date.now() + 60_000).toISOString(),
};

for (const choice of [AgentInstallStatus.DECLINED, AgentInstallStatus.CANCELLED, AgentInstallStatus.TIMED_OUT]) {
  test(`${choice} local consent never reaches the Windows Update adapter`, async () => {
    const stateDir = await mkdtemp(path.join(os.tmpdir(), "patchflow-decline-"));
    const events: string[] = [];
    try {
      await processInstallOnce("http://test/api", deviceId,
        async (url, body) => {
          if (url.endsWith("/claim")) return { work };
          events.push((body as { status: string }).status);
          return {};
        },
        async () => ({ status: choice }),
        async () => { assert.fail("Installer must not run without acceptance"); },
        async () => { assert.fail("No post-install scan is needed without acceptance"); },
        stateDir);
      assert.deepEqual(events, [choice]);
    } finally { await rm(stateDir, { recursive: true, force: true }); }
  });
}

test("acceptance reports progress, persists failed delivery, and retries without reinstalling", async () => {
  const stateDir = await mkdtemp(path.join(os.tmpdir(), "patchflow-accept-"));
  const events: string[] = [];
  let installCalls = 0;
  let scanCalls = 0;
  let failFinal = true;
  const post = async (url: string, body: unknown) => {
    if (url.endsWith("/claim")) return { work: failFinal ? work : null };
    const status = (body as { status: string }).status;
    events.push(status);
    if (status === AgentInstallStatus.RESTART_REQUIRED && failFinal) throw new Error("Network interruption");
    return {};
  };
  const install = async (_updateId: string, onInstalling: () => Promise<void>) => {
    installCalls++;
    await onInstalling();
    return { status: AgentInstallStatus.RESTART_REQUIRED };
  };
  try {
    await assert.rejects(processInstallOnce("http://test/api", deviceId, post, async () => "ACCEPT", install, async () => { scanCalls++; }, stateDir), /Network interruption/);
    const pending = JSON.parse(await readFile(path.join(stateDir, "install-result.json"), "utf8"));
    assert.equal(pending.requestId, work.id);
    assert.equal(pending.event.status, AgentInstallStatus.RESTART_REQUIRED);
    failFinal = false;
    await processInstallOnce("http://test/api", deviceId, post, async () => { assert.fail("Consent must not repeat"); }, install, async () => { scanCalls++; }, stateDir);
    assert.deepEqual(events, ["DOWNLOADING", "INSTALLING", "RESTART_REQUIRED", "RESTART_REQUIRED"]);
    assert.equal(installCalls, 1);
    assert.equal(scanCalls, 1);
  } finally { await rm(stateDir, { recursive: true, force: true }); }
});

test("malformed or cross-device work is rejected before consent", async () => {
  const stateDir = await mkdtemp(path.join(os.tmpdir(), "patchflow-invalid-"));
  try {
    await assert.rejects(processInstallOnce("http://test/api", deviceId,
      async () => ({ work: { ...work, deviceId: "other-device" } }),
      async () => { assert.fail("Consent must not be shown for another device"); },
      async () => { assert.fail("Installer must not run"); },
      async () => {}, stateDir), /Invalid install request fields/);
  } finally { await rm(stateDir, { recursive: true, force: true }); }
});

test("a lost acceptance acknowledgement blocks download and spools a terminal failure", async () => {
  const stateDir = await mkdtemp(path.join(os.tmpdir(), "patchflow-ack-"));
  try {
    await assert.rejects(processInstallOnce("http://test/api", deviceId,
      async (url) => {
        if (url.endsWith("/claim")) return { work };
        throw new Error("Network unavailable");
      },
      async () => "ACCEPT",
      async () => { assert.fail("Installer must wait for an acknowledged acceptance"); },
      async () => {}, stateDir), /Network unavailable/);
    const pending = JSON.parse(await readFile(path.join(stateDir, "install-result.json"), "utf8"));
    assert.equal(pending.event.errorCode, "ACCEPTANCE_ACK_FAILED");
  } finally { await rm(stateDir, { recursive: true, force: true }); }
});
