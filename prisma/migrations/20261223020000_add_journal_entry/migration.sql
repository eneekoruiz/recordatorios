-- Diario: lo que va con fecha y no es una tarea (peso, ánimo, lo hablado con Helen).
-- Escrita para que también funcione en una base donde el servidor ya creó la tabla
-- al arrancar (server/services/schemaRepair.ts).

-- CreateTable
CREATE TABLE IF NOT EXISTS "JournalEntry" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,
    "text" TEXT NOT NULL DEFAULT '',
    "search" TEXT NOT NULL DEFAULT '',
    "data" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "savedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "JournalEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "JournalEntry_userId_kind_at_idx" ON "JournalEntry"("userId", "kind", "at");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "JournalEntry_userId_at_idx" ON "JournalEntry"("userId", "at");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "JournalEntry_userId_savedAt_idx" ON "JournalEntry"("userId", "savedAt");

-- AddForeignKey
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'JournalEntry_userId_fkey') THEN
    ALTER TABLE "JournalEntry" ADD CONSTRAINT "JournalEntry_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
