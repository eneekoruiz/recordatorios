/**
 * Three tables shipped after the production database was last migrated:
 * CustomExercise, UserBackupSnapshot and JournalEntry. Until `prisma migrate
 * deploy` runs there, custom exercises, cloud backups and the journal fail
 * with "table does not exist".
 *
 * At startup the server checks that they all exist and, if one is missing,
 * creates it with the same SQL as its migration. Every statement is idempotent
 * (IF NOT EXISTS / a guarded constraint), so running `migrate deploy` later is
 * still safe. When nothing is missing this costs one cheap catalog query.
 */

type RawClient = {
  $queryRawUnsafe: <T = unknown>(query: string) => Promise<T>;
  $executeRawUnsafe: (query: string) => Promise<unknown>;
};

export const LATE_TABLES: Record<string, string[]> = {
  CustomExercise: [
    `CREATE TABLE IF NOT EXISTS "CustomExercise" (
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
    )`,
    `CREATE INDEX IF NOT EXISTS "CustomExercise_userId_muscleGroup_idx" ON "CustomExercise"("userId", "muscleGroup")`,
    `CREATE INDEX IF NOT EXISTS "CustomExercise_userId_updatedAt_idx" ON "CustomExercise"("userId", "updatedAt")`,
    `CREATE INDEX IF NOT EXISTS "CustomExercise_userId_deletedAt_idx" ON "CustomExercise"("userId", "deletedAt")`,
    `DO $$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CustomExercise_userId_fkey') THEN
        ALTER TABLE "CustomExercise" ADD CONSTRAINT "CustomExercise_userId_fkey"
          FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
      END IF;
    END $$`,
  ],
  UserBackupSnapshot: [
    `CREATE TABLE IF NOT EXISTS "UserBackupSnapshot" (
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
    )`,
    `CREATE INDEX IF NOT EXISTS "UserBackupSnapshot_userId_createdAt_idx" ON "UserBackupSnapshot"("userId", "createdAt")`,
    `CREATE INDEX IF NOT EXISTS "UserBackupSnapshot_userId_reason_createdAt_idx" ON "UserBackupSnapshot"("userId", "reason", "createdAt")`,
    `DO $$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'UserBackupSnapshot_userId_fkey') THEN
        ALTER TABLE "UserBackupSnapshot" ADD CONSTRAINT "UserBackupSnapshot_userId_fkey"
          FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
      END IF;
    END $$`,
  ],
  JournalEntry: [
    `CREATE TABLE IF NOT EXISTS "JournalEntry" (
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
    )`,
    `CREATE INDEX IF NOT EXISTS "JournalEntry_userId_kind_at_idx" ON "JournalEntry"("userId", "kind", "at")`,
    `CREATE INDEX IF NOT EXISTS "JournalEntry_userId_at_idx" ON "JournalEntry"("userId", "at")`,
    `CREATE INDEX IF NOT EXISTS "JournalEntry_userId_savedAt_idx" ON "JournalEntry"("userId", "savedAt")`,
    `DO $$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'JournalEntry_userId_fkey') THEN
        ALTER TABLE "JournalEntry" ADD CONSTRAINT "JournalEntry_userId_fkey"
          FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
      END IF;
    END $$`,
  ],
};

/** Names of the late tables that are missing from the database. */
export async function findMissingTables(prisma: RawClient): Promise<string[]> {
  const names = Object.keys(LATE_TABLES);
  const rows = await prisma.$queryRawUnsafe<Array<{ name: string; reg: string | null }>>(
    `SELECT n.name, to_regclass(format('%I', n.name))::text AS reg
       FROM unnest(ARRAY[${names.map((name) => `'${name}'`).join(', ')}]) AS n(name)`,
  );
  return rows.filter((row) => !row.reg).map((row) => row.name);
}

/** Creates whatever late table is missing. Returns the tables it created. */
export async function repairLateTables(prisma: RawClient): Promise<string[]> {
  const missing = await findMissingTables(prisma);
  for (const table of missing) {
    for (const statement of LATE_TABLES[table]) {
      await prisma.$executeRawUnsafe(statement);
    }
  }
  return missing;
}

let pending: Promise<string[]> | null = null;

/** Runs the repair once per process; a failure is logged and retried on the next start. */
export function ensureLateTables(prisma: RawClient): Promise<string[]> {
  if (!pending) {
    pending = repairLateTables(prisma)
      .then((created) => {
        if (created.length > 0) console.log(`🛠️ Tablas creadas al arrancar: ${created.join(', ')}`);
        return created;
      })
      .catch((err) => {
        console.error('⚠️ No se pudieron comprobar las tablas nuevas:', err?.message || err);
        pending = null;
        return [];
      });
  }
  return pending;
}
