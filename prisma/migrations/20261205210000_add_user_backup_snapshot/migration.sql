-- Cloud backups (daily, before a mass delete, manual and before a restore).
-- The model shipped on 5 Dec without its migration. Written so it also runs on
-- a database where the table was already created (for example with db push).

-- CreateTable
CREATE TABLE IF NOT EXISTS "UserBackupSnapshot" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "summary" TEXT,
    "contentHash" TEXT NOT NULL,
    "taskCount" INTEGER NOT NULL,
    "listCount" INTEGER NOT NULL,
    "sectionCount" INTEGER NOT NULL,
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserBackupSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "UserBackupSnapshot_userId_createdAt_idx" ON "UserBackupSnapshot"("userId", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "UserBackupSnapshot_userId_reason_createdAt_idx" ON "UserBackupSnapshot"("userId", "reason", "createdAt");

-- AddForeignKey
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'UserBackupSnapshot_userId_fkey') THEN
    ALTER TABLE "UserBackupSnapshot" ADD CONSTRAINT "UserBackupSnapshot_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
