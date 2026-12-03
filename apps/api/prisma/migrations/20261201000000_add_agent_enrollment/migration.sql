CREATE TYPE "AgentEnrollmentStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

CREATE TABLE "AgentEnrollmentBatch" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AgentEnrollmentBatch_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AgentEnrollmentRequest" (
    "installationId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "tokenHint" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "status" "AgentEnrollmentStatus" NOT NULL DEFAULT 'PENDING',
    "hostname" TEXT NOT NULL,
    "manufacturer" TEXT,
    "model" TEXT,
    "serialNumber" TEXT,
    "operatingSystem" TEXT NOT NULL,
    "agentVersion" TEXT NOT NULL,
    "firstReceivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastReceivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "submissionCount" INTEGER NOT NULL DEFAULT 1,
    "decidedAt" TIMESTAMP(3),
    "deviceId" TEXT,
    CONSTRAINT "AgentEnrollmentRequest_pkey" PRIMARY KEY ("installationId")
);

CREATE UNIQUE INDEX "AgentEnrollmentBatch_codeHash_key" ON "AgentEnrollmentBatch"("codeHash");
CREATE INDEX "AgentEnrollmentBatch_createdAt_idx" ON "AgentEnrollmentBatch"("createdAt");
CREATE UNIQUE INDEX "AgentEnrollmentRequest_tokenHash_key" ON "AgentEnrollmentRequest"("tokenHash");
CREATE INDEX "AgentEnrollmentRequest_pending_idx" ON "AgentEnrollmentRequest"("status", "firstReceivedAt", "installationId");
CREATE INDEX "AgentEnrollmentRequest_batch_pending_idx" ON "AgentEnrollmentRequest"("batchId", "status", "firstReceivedAt", "installationId");
CREATE INDEX "AgentEnrollmentRequest_deviceId_idx" ON "AgentEnrollmentRequest"("deviceId");

ALTER TABLE "AgentEnrollmentRequest" ADD CONSTRAINT "AgentEnrollmentRequest_batchId_fkey"
    FOREIGN KEY ("batchId") REFERENCES "AgentEnrollmentBatch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AgentEnrollmentRequest" ADD CONSTRAINT "AgentEnrollmentRequest_deviceId_fkey"
    FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE SET NULL ON UPDATE CASCADE;
