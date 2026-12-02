CREATE TYPE "DeploymentMode" AS ENUM ('SIMULATION', 'WINDOWS_INSTALL');
CREATE TYPE "AgentInstallStatus" AS ENUM ('QUEUED', 'AWAITING_USER', 'DECLINED', 'CANCELLED', 'TIMED_OUT', 'DOWNLOADING', 'INSTALLING', 'INSTALLED', 'RESTART_REQUIRED', 'FAILED');

ALTER TABLE "DeploymentPlan" ADD COLUMN "mode" "DeploymentMode" NOT NULL DEFAULT 'SIMULATION';
ALTER TABLE "DeploymentTask" ADD COLUMN "windowsScanId" TEXT,
  ADD COLUMN "windowsUpdateId" TEXT,
  ADD COLUMN "windowsUpdateTitle" TEXT;

CREATE TABLE "AgentInstallRequest" (
  "id" TEXT NOT NULL,
  "taskId" TEXT NOT NULL,
  "deviceId" TEXT NOT NULL,
  "requestedById" TEXT NOT NULL,
  "updateId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "scanId" TEXT NOT NULL,
  "status" "AgentInstallStatus" NOT NULL DEFAULT 'QUEUED',
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "claimedAt" TIMESTAMP(3),
  "completedAt" TIMESTAMP(3),
  "rebootRequired" BOOLEAN,
  "errorCode" TEXT,
  "errorSummary" TEXT,
  "lastEventId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AgentInstallRequest_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AgentInstallRequest_taskId_key" ON "AgentInstallRequest"("taskId");
CREATE INDEX "AgentInstallRequest_deviceId_status_createdAt_idx" ON "AgentInstallRequest"("deviceId", "status", "createdAt");

ALTER TABLE "AgentInstallRequest" ADD CONSTRAINT "AgentInstallRequest_taskId_fkey"
  FOREIGN KEY ("taskId") REFERENCES "DeploymentTask"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AgentInstallRequest" ADD CONSTRAINT "AgentInstallRequest_deviceId_fkey"
  FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AgentInstallRequest" ADD CONSTRAINT "AgentInstallRequest_requestedById_fkey"
  FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
