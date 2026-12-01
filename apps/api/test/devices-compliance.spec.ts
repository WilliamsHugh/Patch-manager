import "reflect-metadata";
import assert from "node:assert/strict";
import { test } from "node:test";
import { DevicesService } from "../src/modules/devices/devices.service";
import { deviceConnectionStatus } from "../src/modules/devices/device-connection-status";

function createPrismaMock(device: unknown) {
  return {
    device: {
      findUnique: async () => device,
    },
  };
}

const outdatedDevice = {
  id: "device-1",
  hostname: "ACC-PC-012",
  installedSoftware: [
    {
      id: "installation-1",
      version: "127.0.0",
      software: {
        id: "software-1",
        name: "Google Chrome",
        vendor: "Google",
        currentVersion: "128.0.6613",
        patches: [
          {
            id: "patch-1",
            code: "CVE-2026-2115",
            title: "Chrome security update",
            severity: "CRITICAL",
            releasedAt: new Date("2026-08-20"),
            requiresRestart: false,
          },
        ],
      },
    },
  ],
};

const upToDateDevice = {
  id: "device-2",
  hostname: "DEV-WS-028",
  installedSoftware: [
    {
      id: "installation-2",
      version: "128.0.6613",
      software: {
        id: "software-1",
        name: "Google Chrome",
        vendor: "Google",
        currentVersion: "128.0.6613",
        patches: [
          {
            id: "patch-1",
            code: "CVE-2026-2115",
            title: "Chrome security update",
            severity: "CRITICAL",
            releasedAt: new Date("2026-08-20"),
            requiresRestart: false,
          },
        ],
      },
    },
  ],
};

test("returns missing patches for an outdated device", async () => {
  const service = new DevicesService(
    createPrismaMock(outdatedDevice) as never,
  );

  const result = await service.findCompliance("device-1");

  assert.equal(result.deviceId, "device-1");
  assert.equal(result.hostname, "ACC-PC-012");
  assert.equal(result.totalMissing, 1);
  assert.equal(result.missingPatches.length, 1);
  assert.equal(result.missingPatches[0].patchCode, "CVE-2026-2115");
  assert.equal(result.missingPatches[0].softwareName, "Google Chrome");
  assert.equal(result.missingPatches[0].installedVersion, "127.0.0");
  assert.equal(result.missingPatches[0].currentVersion, "128.0.6613");
});

test("returns no missing patches for an up-to-date device", async () => {
  const service = new DevicesService(
    createPrismaMock(upToDateDevice) as never,
  );

  const result = await service.findCompliance("device-2");

  assert.equal(result.deviceId, "device-2");
  assert.equal(result.hostname, "DEV-WS-028");
  assert.equal(result.totalMissing, 0);
  assert.deepEqual(result.missingPatches, []);
});

test("throws when the device does not exist", async () => {
  const service = new DevicesService(
    createPrismaMock(null) as never,
  );

  await assert.rejects(
    service.findCompliance("unknown-device"),
    /Device not found/,
  );
});

test("device connection follows heartbeat freshness, not a stored or assigned status", async () => {
  const now = Date.now();
  assert.equal(deviceConnectionStatus(null, now), "OFFLINE");
  assert.equal(deviceConnectionStatus({ isConnected: true, lastHeartbeatAt: new Date(now - 60_000) }, now), "ONLINE");
  assert.equal(deviceConnectionStatus({ isConnected: true, lastHeartbeatAt: new Date(now - 6 * 60_000) }, now), "OFFLINE");

  const devices = [
    { id: "unassigned", status: "ONLINE", ownerId: null, agentStatus: null },
    { id: "assigned", status: "OFFLINE", ownerId: "user-1", agentStatus: { isConnected: true, lastHeartbeatAt: new Date(now - 60_000) } },
  ];
  const service = new DevicesService({
    device: {
      findMany: async ({ where }: { where?: { ownerId?: string } }) =>
        where?.ownerId ? devices.filter((device) => device.ownerId === where.ownerId) : devices,
    },
  } as never);

  const all = await service.findAll();
  assert.deepEqual(all.map((device) => device.status), ["OFFLINE", "ONLINE"]);
  const mine = await service.findMine("user-1");
  assert.deepEqual(mine.map((device) => device.id), ["assigned"]);
});

test("a device can be unassigned without changing its connection status", async () => {
  let updateData: Record<string, unknown> | undefined;
  const service = new DevicesService({
    device: {
      update: async ({ data }: { data: Record<string, unknown> }) => {
        updateData = data;
        return { id: "device-1", ownerId: null, status: "ONLINE", agentStatus: null };
      },
    },
  } as never);
  const device = await service.update("device-1", { ownerId: null });
  assert.deepEqual(updateData?.owner, { disconnect: true });
  assert.equal(device.status, "OFFLINE");
});
