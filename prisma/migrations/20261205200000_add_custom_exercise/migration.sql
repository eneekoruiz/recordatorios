-- CreateTable
CREATE TABLE IF NOT EXISTS "CustomExercise" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "muscleGroup" TEXT NOT NULL,
    "isCompound" BOOLEAN NOT NULL DEFAULT false,
    "equipment" TEXT,
    "notes" TEXT,
    "defaultSets" INTEGER,
    "defaultRestSec" INTEGER,
    "payload" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "CustomExercise_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "CustomExercise_userId_muscleGroup_idx" ON "CustomExercise"("userId", "muscleGroup");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "CustomExercise_userId_updatedAt_idx" ON "CustomExercise"("userId", "updatedAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "CustomExercise_userId_deletedAt_idx" ON "CustomExercise"("userId", "deletedAt");

-- AddForeignKey
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'CustomExercise_userId_fkey'
  ) THEN
    ALTER TABLE "CustomExercise"
      ADD CONSTRAINT "CustomExercise_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
