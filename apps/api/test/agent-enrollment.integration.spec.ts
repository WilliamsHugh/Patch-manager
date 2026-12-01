import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { test } from "node:test";
import { PrismaClient, Role } from "@prisma/client";
import type { AgentEnrollmentQueue, CreatedAgentEnrollmentBatch } from "@patch-management/shared";

const base = process.env.ENROLLMENT_TEST_API_URL;
const database = process.env.ENROLLMENT_TEST_DATABASE_URL;

test("Windows enrollment HTTP workflow on a disposable database", {
  skip: !base || !database ? "Set ENROLLMENT_TEST_API_URL and ENROLLMENT_TEST_DATABASE_URL to use the local test database" : false,
}, async (t) => {
  assert.ok(base && database);
  assert.equal(new URL(base).hostname, "127.0.0.1");
  const databaseUrl = new URL(database);
  assert.equal(databaseUrl.hostname, "127.0.0.1");
  assert.equal(databaseUrl.pathname, "/enrollment_test");
  const prisma = new PrismaClient({ datasources: { db: { url: database } } });
  t.after(() => prisma.$disconnect());
  const root = "/agent/enrollment";
  const unique = randomUUID().slice(0, 8);

  function send(path: string, method = "GET", headers: Record<string, string> = {}, body?: unknown) {
    return fetch(`${base}${path}`, {
      method,
      headers: { ...headers, ...(body !== undefined ? { "content-type": "application/json" } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
  }

  async function login(email: string) {
    const response = await send("/auth/login", "POST", {}, { email, password: "password123" });
    assert.equal(response.status, 200);
    const { accessToken } = await response.json() as { accessToken: string };
    return { authorization: `Bearer ${accessToken}` };
  }

  const admin = await login("admin@example.com");

  function installation(hostname: string, ipAddress?: string) {
    return {
      token: `pma_${randomBytes(32).toString("base64url")}`,
      body: {
        installationId: randomUUID(), hostname, manufacturer: "Lenovo", model: "ThinkCentre M75q",
        serialNumber: "fixture-serial", operatingSystem: "Windows 11 Pro", agentVersion: "agent-test", ipAddress,
      },
    };
  }

  type Installation = ReturnType<typeof installation>;
  const machine = (agent: Installation) => ({ "x-agent-token": agent.token });
  const requestPath = (agent: Installation) => `${root}/requests/${agent.body.installationId}`;
  const submit = (agent: Installation, code?: string) => send(`${root}/requests`, "POST", {
    ...machine(agent), ...(code ? { "x-enrollment-code": code } : {}),
  }, agent.body);

  async function batch(name: string) {
    const response = await send(`${root}/batches`, "POST", admin, { name });
    assert.equal(response.status, 201);
    assert.equal(response.headers.get("cache-control"), "no-store");
    return response.json() as Promise<CreatedAgentEnrollmentBatch>;
  }

  await t.test("admin-only routes reject anonymous callers and the other four roles", async () => {
    const targets = [
      [`${root}/batches`, "GET"], [`${root}/batches`, "POST"], [`${root}/requests`, "GET"],
      [`${root}/requests/${randomUUID()}/approve`, "POST"], [`${root}/requests/${randomUUID()}/reject`, "POST"],
    ] as const;
    for (const [path, method] of targets) assert.equal((await send(path, method)).status, 401);
    for (const email of ["manager@example.com", "helpdesk@example.com", "security@example.com", "user@example.com"]) {
      const headers = await login(email);
      for (const [path, method] of targets) assert.equal((await send(path, method, headers)).status, 403);
    }
  });

  await t.test("parallel submissions, expiry, and repeat approval preserve one installation and credential", async () => {
    const rollout = await batch(`Retry ${unique}`);
    const agent = installation(`ENROLL-NEW-${unique}`, "10.0.2.15");
    assert.equal((await send(`${root}/requests`, "POST", { ...machine(agent), "x-enrollment-code": rollout.code }, {
      ...agent.body, hostname: "  ",
    })).status, 400);
    assert.equal((await submit(agent)).status, 401);
    const retries = await Promise.all(Array.from({ length: 3 }, () => submit(agent, rollout.code)));
    for (const response of retries) {
      assert.equal(response.status, 201);
      assert.deepEqual(await response.json(), { status: "PENDING" });
    }
    assert.equal((await send(requestPath(agent), "GET", machine(installation("other")))).status, 401);
    assert.deepEqual(await (await send(requestPath(agent), "GET", machine(agent))).json(), { status: "PENDING" });
    assert.equal((await send(`/agent/${agent.body.installationId}/heartbeat`, "POST", machine(agent), { version: "test" })).status, 401);
    assert.equal(await prisma.device.count({ where: { hostname: agent.body.hostname.toLowerCase() } }), 0);
    const queue = await (await send(`${root}/requests?batchId=${rollout.id}`, "GET", admin)).json() as AgentEnrollmentQueue;
    assert.equal(queue.pendingCount, 1);
    assert.equal(queue.pendingSubmissionCount, 3);
    assert.equal(queue.requests[0]?.model, agent.body.model);
    assert.equal(queue.requests[0]?.serialNumber, agent.body.serialNumber);
    assert.equal(queue.requests[0]?.ipAddress, agent.body.ipAddress);
    assert.equal(queue.requests[0]?.hostnameMatch, null);
    assert.equal("tokenHash" in queue.requests[0]!, false);
    const listed = await (await send(`${root}/batches`, "GET", admin)).json() as Array<Record<string, unknown>>;
    assert.ok(listed.some((entry) => entry.id === rollout.id && !("code" in entry) && !("codeHash" in entry)));

    await prisma.agentEnrollmentBatch.update({ where: { id: rollout.id }, data: { expiresAt: new Date(0) } });
    assert.equal((await submit(installation(`EXPIRED-${unique}`), rollout.code)).status, 401);
    assert.deepEqual(await (await submit(agent)).json(), { status: "PENDING" });

    const approved = await Promise.all([
      send(`${requestPath(agent)}/approve`, "POST", admin, {}),
      send(`${requestPath(agent)}/approve`, "POST", admin, {}),
    ]);
    for (const response of approved) assert.equal(response.status, 201);
    const [first, second] = await Promise.all(approved.map((response) => response.json() as Promise<{ deviceId: string }>));
    assert.equal(first!.deviceId, second!.deviceId);
    const deviceId = first!.deviceId;
    assert.notEqual(deviceId, agent.body.installationId);
    assert.equal((await prisma.device.findUniqueOrThrow({ where: { id: deviceId } })).ipAddress, agent.body.ipAddress);
    assert.deepEqual(await (await submit(agent)).json(), { status: "APPROVED", deviceId });
    assert.equal(await prisma.agentCredential.count({ where: { deviceId, revokedAt: null } }), 1);
    assert.equal((await send(`/agent/${deviceId}/heartbeat`, "POST", machine(agent), { version: "test" })).status, 201);
    assert.equal((await send(`/agent/${randomUUID()}/heartbeat`, "POST", machine(agent), { version: "test" })).status, 401);
    const now = new Date().toISOString();
    assert.equal((await send(`/agent/${deviceId}/scan`, "POST", machine(agent), {
      protocolVersion: 1, scanId: randomUUID(), version: "test",
      os: { name: "win32", version: "10.0.22631", architecture: "x64" },
      startedAt: now, completedAt: now, outcome: "NO_UPDATES", updates: [],
    })).status, 201);
    assert.equal((await send(`/agent/devices/${deviceId}/credentials`, "POST", admin)).status, 201);
    assert.equal((await send(`/agent/${deviceId}/heartbeat`, "POST", machine(agent), { version: "test" })).status, 401);
    assert.deepEqual(await (await send(requestPath(agent), "GET", machine(agent))).json(), { status: "INACTIVE" });
  });

  await t.test("a hostname match needs an explicit link and preserves existing inventory", async () => {
    const owner = await prisma.user.findFirstOrThrow({ where: { role: Role.USER } });
    const existing = await prisma.device.create({
      data: {
        hostname: `ENROLL-LINK_${unique}`, operatingSystem: "Existing OS", department: "Accounting",
        ownerId: owner.id, ipAddress: "192.168.50.20",
      },
    });
    const old = await (await send(`/agent/devices/${existing.id}/credentials`, "POST", admin)).json() as { token: string };
    const rollout = await batch(`Link ${unique}`);
    const agent = installation(existing.hostname.toLowerCase(), "10.0.2.15");
    assert.equal((await submit(agent, rollout.code)).status, 201);
    const queue = await (await send(`${root}/requests?batchId=${rollout.id}`, "GET", admin)).json() as AgentEnrollmentQueue;
    assert.deepEqual(queue.requests[0]?.hostnameMatch, { id: existing.id, hostname: existing.hostname });
    assert.equal((await send(`${requestPath(agent)}/approve`, "POST", admin, {})).status, 409);
    assert.equal((await send(`${requestPath(agent)}/approve`, "POST", admin, { existingDeviceId: randomUUID() })).status, 409);
    assert.equal((await send(`${requestPath(agent)}/approve`, "POST", admin, { existingDeviceId: existing.id })).status, 201);
    assert.deepEqual(await (await send(requestPath(agent), "GET", machine(agent))).json(), { status: "APPROVED", deviceId: existing.id });
    const inventory = await prisma.device.findUniqueOrThrow({ where: { id: existing.id } });
    assert.equal(inventory.ownerId, owner.id);
    assert.equal(inventory.department, existing.department);
    assert.equal(inventory.operatingSystem, existing.operatingSystem);
    assert.equal(inventory.ipAddress, existing.ipAddress);
    assert.equal((await send(`/agent/${existing.id}/heartbeat`, "POST", { "x-agent-token": old.token }, { version: "test" })).status, 401);
    assert.equal((await send(`/agent/${existing.id}/heartbeat`, "POST", machine(agent), { version: "test" })).status, 201);
  });

  await t.test("validates IPv4 and fills a blank inventory IP for an already approved installation", async () => {
    const rollout = await batch(`IPv4 ${unique}`);
    const agent = installation(`ENROLL-IP-${unique}`);
    assert.equal((await submit({ ...agent, body: { ...agent.body, ipAddress: "2001:db8::1" } }, rollout.code)).status, 400);
    assert.equal((await submit(agent, rollout.code)).status, 201);
    const approval = await send(`${requestPath(agent)}/approve`, "POST", admin, {});
    assert.equal(approval.status, 201);
    const { deviceId } = await approval.json() as { deviceId: string };
    const getIp = async () => (await prisma.device.findUniqueOrThrow({ where: { id: deviceId } })).ipAddress;
    assert.equal(await getIp(), null);
    const report = { ...agent, body: { ...agent.body, ipAddress: "10.0.2.15" } };
    assert.equal((await submit({ ...report, token: installation("other").token }, rollout.code)).status, 401);
    assert.equal(await getIp(), null);
    assert.equal((await submit(report)).status, 201);
    assert.equal(await getIp(), "10.0.2.15");
  });

  await t.test("approve and reject racing on one request commit one decision", async () => {
    const rollout = await batch(`Decision ${unique}`);
    const agent = installation(`ENROLL-RACE-${unique}`);
    assert.equal((await submit(agent, rollout.code)).status, 201);
    const [approval, rejection] = await Promise.all([
      send(`${requestPath(agent)}/approve`, "POST", admin, {}),
      send(`${requestPath(agent)}/reject`, "POST", admin),
    ]);
    assert.deepEqual([approval.status, rejection.status].sort(), [201, 409]);
    const state = await (await send(requestPath(agent), "GET", machine(agent))).json();
    assert.equal(state.status, approval.ok ? "APPROVED" : "REJECTED");
    if (rejection.ok) assert.equal(await prisma.device.count({ where: { hostname: agent.body.hostname.toLowerCase() } }), 0);
  });
});
