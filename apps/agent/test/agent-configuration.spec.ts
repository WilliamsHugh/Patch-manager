import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { readManualAgentConnection } from "../src/agent-configuration.js";

test("an enrollment code without manual credentials uses automatic enrollment", () => {
  assert.equal(readManualAgentConnection({ AGENT_ENROLLMENT_CODE: "pme_example" }), null);
});

test("valid manual device credentials are accepted", () => {
  const deviceId = randomUUID();
  const token = `pma_${"A".repeat(43)}`;
  assert.deepEqual(readManualAgentConnection({ AGENT_DEVICE_ID: deviceId, AGENT_API_TOKEN: token }), { deviceId, token });
});

test("stale manual fields do not silently override a batch enrollment code", () => {
  assert.throws(
    () => readManualAgentConnection({ AGENT_ENROLLMENT_CODE: "pme_example", AGENT_DEVICE_ID: randomUUID(), AGENT_API_TOKEN: `pma_${"A".repeat(43)}` }),
    /cannot be combined/,
  );
});

test("invalid manual identity fails before heartbeat without logging a secret", () => {
  assert.throws(
    () => readManualAgentConnection({ AGENT_DEVICE_ID: "a".repeat(64), AGENT_API_TOKEN: `pma_${"A".repeat(43)}` }),
    /device UUID/,
  );
  assert.throws(
    () => readManualAgentConnection({ AGENT_DEVICE_ID: randomUUID(), AGENT_API_TOKEN: "old-or-hashed-token" }),
    /one-time pma_ credential/,
  );
  assert.throws(() => readManualAgentConnection({ AGENT_DEVICE_ID: randomUUID() }), /requires both/);
});
