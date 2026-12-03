import { ConflictException, NotFoundException } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { createHash, randomBytes } from "node:crypto";

export function hashAgentSecret(secret: string) {
  return createHash("sha256").update(secret).digest("hex");
}

export function createAgentToken() {
  return `pma_${randomBytes(32).toString("base64url")}`;
}

export async function replaceAgentCredential(
  tx: Prisma.TransactionClient,
  deviceId: string,
  credential: { tokenHash: string; tokenHint: string },
  expectedHostname?: string,
) {
  // Manual rotation and enrollment both lock the device before revoking its current credentials.
  const [device] = await tx.$queryRaw<{ hostname: string }[]>`
    SELECT "hostname" FROM "Device" WHERE "id" = ${deviceId} FOR UPDATE
  `;
  if (!device) throw new NotFoundException("Device not found");
  if (expectedHostname && device.hostname.toLowerCase() !== expectedHostname.toLowerCase()) {
    throw new ConflictException("The inventory hostname changed. Refresh the enrollment queue.");
  }
  await tx.agentCredential.updateMany({
    where: { deviceId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  await tx.agentCredential.create({ data: { deviceId, ...credential } });
}
