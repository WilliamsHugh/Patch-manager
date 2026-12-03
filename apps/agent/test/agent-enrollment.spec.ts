import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { Socket } from "node:net";
import os from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { parseEnrollmentApiUrl, serializeEnrollmentConfig, AGENT_TOKEN_PATTERN } from "@patch-management/shared";
import { enrollAgent, loadInstallationIdentity } from "../src/agent-enrollment.js";
import { resolveEnrollmentIpv4 } from "../src/enrollment-network.js";
import { parseWindowsMachineMetadata } from "../src/windows-machine-metadata.js";

const apiUrl = "https://patch.office.example/api";
const metadata = { hostname: "OFFICE-21", operatingSystem: "Windows 11 Pro", agentVersion: "test-agent", ipAddress: "10.0.2.15" };

test("reports the socket's local IPv4 instead of the API address and skips loopback", async () => {
  for (const [source, expected] of [["10.0.2.15", "10.0.2.15"], ["127.0.0.1", undefined]] as const) {
    const socket = new Socket();
    Object.defineProperty(socket, "localAddress", { value: source });
    const address = await resolveEnrollmentIpv4("http://10.0.2.2:4000/api", (options) => {
      assert.deepEqual(options, { host: "10.0.2.2", port: 4000, family: 4 });
      queueMicrotask(() => socket.emit("connect"));
      return socket;
    });
    assert.equal(address, expected);
    assert.equal(socket.destroyed, true);
  }
});

async function stateDirectory(t: TestContext) {
  const directory = await mkdtemp(join(os.tmpdir(), "patch-management-agent-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

test("concurrent starts and restarts keep one identity scoped to its API", async (t) => {
  const directory = await stateDirectory(t);
  const results = await Promise.all(Array.from({ length: 8 }, () => loadInstallationIdentity(directory, apiUrl)));
  assert.equal(new Set(results.map(({ installationId }) => installationId)).size, 1);
  assert.match(results[0]!.token, AGENT_TOKEN_PATTERN);
  assert.deepEqual(await loadInstallationIdentity(directory, apiUrl), results[0]);
  await assert.rejects(loadInstallationIdentity(directory, "https://another.office.example/api"), /different API URL/);
});

test("reuse mode never creates a replacement identity when the saved state is missing", async (t) => {
  const directory = await stateDirectory(t);
  await assert.rejects(loadInstallationIdentity(directory, apiUrl, true), /no new identity was created/);
  let called = false;
  await assert.rejects(enrollAgent({ apiUrl, stateDirectory: directory, requireExistingIdentity: true, metadata }, async () => {
    called = true;
    return Response.json({ status: "PENDING" });
  }), /saved enrollment identity is missing/);
  assert.equal(called, false);
  const identity = await loadInstallationIdentity(directory, apiUrl);
  assert.deepEqual(await loadInstallationIdentity(directory, apiUrl, true), identity);
});

test("retries submission, polls with the same proof, and starts authenticated only after approval", async (t) => {
  const directory = await stateDirectory(t);
  const deviceId = randomUUID();
  const code = `pme_${"A".repeat(43)}`;
  const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
  const waits: number[] = [];
  const request: typeof fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    if (calls.length === 1) return new Response(null, { status: 503 });
    return Response.json(calls.length === 4 ? { status: "APPROVED", deviceId } : { status: "PENDING" });
  };
  const connection = await enrollAgent({
    apiUrl, stateDirectory: directory, code, metadata,
  }, request, async (milliseconds) => { waits.push(milliseconds); });
  const identity = await loadInstallationIdentity(directory, apiUrl);
  assert.deepEqual(connection, { deviceId, token: identity.token });
  assert.deepEqual(waits, [2000, 15000, 15000]);
  assert.deepEqual(calls.map(({ init }) => init?.method ?? "GET"), ["POST", "POST", "GET", "GET"]);
  assert.equal(calls[0]?.init?.body, calls[1]?.init?.body);
  assert.deepEqual(JSON.parse(String(calls[0]?.init?.body)), { ...metadata, installationId: identity.installationId });
  assert.equal(new Headers(calls[0]?.init?.headers).get("x-enrollment-code"), code);
  for (const call of calls.slice(2)) {
    assert.match(call.url, new RegExp(`${identity.installationId}$`));
    assert.equal(new Headers(call.init?.headers).get("x-enrollment-code"), null);
    assert.equal(new Headers(call.init?.headers).get("x-agent-token"), identity.token);
    assert.equal(call.init?.redirect, "error");
  }

  const restarted = await enrollAgent({
    apiUrl, stateDirectory: directory, metadata,
  }, async (_url, init) => {
    assert.equal(new Headers(init?.headers).get("x-agent-token"), identity.token);
    assert.equal(new Headers(init?.headers).get("x-enrollment-code"), null);
    return Response.json({ status: "APPROVED", deviceId });
  });
  assert.deepEqual(restarted, connection);
});

test("rejects enrollment denial, expiry, and revoked credentials without starting the agent", async (t) => {
  const directory = await stateDirectory(t);
  const options = { apiUrl, stateDirectory: directory, metadata };
  await assert.rejects(enrollAgent(options, async () => Response.json({ status: "REJECTED" })), /rejected/);
  await assert.rejects(enrollAgent(options, async () => Response.json({ status: "INACTIVE" })), /no longer active/);
  await assert.rejects(enrollAgent(options, async () => new Response(null, { status: 401 })), /Check the batch configuration and expiry/);
});

test("reads Windows hardware fields and drops a placeholder serial number", () => {
  assert.deepEqual(parseWindowsMachineMetadata(JSON.stringify({
    manufacturer: " Lenovo ", model: "ThinkCentre M75q", serialNumber: "To Be Filled By O.E.M.", operatingSystem: "Windows 11 Pro",
  })), { manufacturer: "Lenovo", model: "ThinkCentre M75q", serialNumber: undefined, operatingSystem: "Windows 11 Pro" });
  assert.equal(parseWindowsMachineMetadata('{"serialNumber":"PF-123"}').serialNumber, "PF-123");
  assert.equal(parseWindowsMachineMetadata("{}").model, undefined);
});

test("accepts HTTPS and loopback HTTP by default and requires opt-in for private IPv4 HTTP", () => {
  assert.equal(parseEnrollmentApiUrl(`${apiUrl}/`), apiUrl);
  assert.equal(parseEnrollmentApiUrl("http://127.0.0.1:4000/api"), "http://127.0.0.1:4000/api");
  for (const rejected of ["http://192.168.1.15/api", "https://user:pass@host/api", "https://host/api?q=x", "https://host/web"]) {
    assert.equal(parseEnrollmentApiUrl(rejected), null);
  }
  for (const accepted of ["http://10.0.0.1:4000/api", "http://172.16.0.1/api", "http://172.31.0.1/api", "http://192.168.1.15/api"]) {
    assert.equal(parseEnrollmentApiUrl(accepted, true), accepted);
  }
  for (const rejected of ["http://172.15.0.1/api", "http://172.32.0.1/api", "http://8.8.8.8/api", "http://192.168.1.15.example.org/api", "http://192.168.1.15/api?q=x"]) {
    assert.equal(parseEnrollmentApiUrl(rejected, true), null);
  }
});

test("serializes the LAN HTTP opt-in for downloaded and packaged configuration", () => {
  const lanUrl = "http://192.168.1.15:4000/api";
  assert.match(serializeEnrollmentConfig(lanUrl, "batch-code", true), /AGENT_ALLOW_LAN_HTTP=1\r\n$/);
  assert.doesNotMatch(serializeEnrollmentConfig(apiUrl, "batch-code"), /AGENT_ALLOW_LAN_HTTP/);
});
