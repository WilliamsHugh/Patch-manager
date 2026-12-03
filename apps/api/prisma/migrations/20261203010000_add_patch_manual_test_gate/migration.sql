CREATE TYPE "PatchTestResult" AS ENUM ('NOT_TESTED', 'PASSED', 'FAILED');

ALTER TABLE "Patch"
  ADD COLUMN "testResult" "PatchTestResult" NOT NULL DEFAULT 'NOT_TESTED',
  ADD COLUMN "testEnvironment" TEXT,
  ADD COLUMN "testNote" TEXT,
  ADD COLUMN "testedAt" TIMESTAMP(3),
  ADD COLUMN "testedById" TEXT;

ALTER TABLE "Patch"
  ADD CONSTRAINT "Patch_testedById_fkey"
  FOREIGN KEY ("testedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
