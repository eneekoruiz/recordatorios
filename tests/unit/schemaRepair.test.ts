import { describe, it, expect } from 'vitest';
import { LATE_TABLES, repairLateTables } from '../../server/services/schemaRepair';

function fakePrisma(present: string[]) {
  const executed: string[] = [];
  return {
    executed,
    $queryRawUnsafe: async () =>
      Object.keys(LATE_TABLES).map((name) => ({ name, reg: present.includes(name) ? `"${name}"` : null })),
    $executeRawUnsafe: async (sql: string) => {
      executed.push(sql);
      return 0;
    },
  };
}

describe('late tables created at startup', () => {
  it('does nothing when both tables exist', async () => {
    const prisma = fakePrisma(['CustomExercise', 'UserBackupSnapshot']);
    expect(await repairLateTables(prisma as any)).toEqual([]);
    expect(prisma.executed).toHaveLength(0);
  });

  it('creates only the missing table, with idempotent statements', async () => {
    const prisma = fakePrisma(['CustomExercise']);
    expect(await repairLateTables(prisma as any)).toEqual(['UserBackupSnapshot']);
    expect(prisma.executed).toEqual(LATE_TABLES.UserBackupSnapshot);
    for (const sql of prisma.executed) {
      expect(sql).toMatch(/IF NOT EXISTS/);
    }
  });
});
