import { describe, it, expect } from 'vitest';
import { createMemoryPrisma } from '../support/memoryPrisma.js';
import { createApp } from '../../server/app.js';
import {
  createUserBackupSnapshot,
  getUserBackupById,
  listUserBackups,
  restoreUserBackupSnapshot,
  runDailyBackupSweep,
} from '../../server/services/backupService.js';
import { detectSuddenDataDrop } from '../../src/sync/syncManager';

describe('Cloud Backups, Pre-Mass-Delete Shield & Epoch Seed Guard', () => {
  it('creates daily snapshots, skips unchanged content hashes, and restores missing tasks additively with a pre_restore safety snapshot', async () => {
    const prisma: any = createMemoryPrisma();
    const userA = await prisma.user.create({ data: { id: 'user-a', email: 'a@test.local', password: 'x' } });
    const userB = await prisma.user.create({ data: { id: 'user-b', email: 'b@test.local', password: 'x' } });

    const now = new Date().toISOString();
    await prisma.list.create({
      data: { id: `${userA.id}:prop_sitos_anuales`, userId: userA.id, payload: { id: 'prop_sitos_anuales', name: 'Propósitos Anuales', updated_at: now } },
    });
    for (let i = 1; i <= 6; i++) {
      await prisma.task.create({
        data: {
          id: `${userA.id}:t${i}`,
          userId: userA.id,
          payload: { id: `t${i}`, title: `Propósito ${i}`, categoryId: 'prop_sitos_anuales', status: 'pending', updated_at: now, version: 1 },
        },
      });
    }

    // 1. Daily sweep creates 1 snapshot for userA (userB is empty so skipped)
    const sweep1 = await runDailyBackupSweep(prisma, 2);
    expect(sweep1.usersChecked).toBe(2);
    expect(sweep1.snapshotsCreated).toBe(1);

    // 2. Second sweep with identical data does not duplicate snapshot
    const sweep2 = await runDailyBackupSweep(prisma, 2);
    expect(sweep2.snapshotsCreated).toBe(0);

    const backupsA = await listUserBackups(prisma, userA.id);
    expect(backupsA).toHaveLength(1);
    expect(backupsA[0].taskCount).toBe(6);
    expect(backupsA[0].listCount).toBe(1);

    // 3. Cross-user isolation: userB cannot see or read userA's backup
    expect(await listUserBackups(prisma, userB.id)).toHaveLength(0);
    expect(await getUserBackupById(prisma, userB.id, backupsA[0].id)).toBeNull();

    // 4. Simulate accidental hard-delete of 4 tasks + edit of t1 (must NOT be overwritten by additive restore)
    for (let i = 3; i <= 6; i++) {
      await prisma.task.delete({ where: { id: `${userA.id}:t${i}` } });
    }
    await prisma.task.update({
      where: { id: `${userA.id}:t1` },
      data: { payload: { id: 't1', title: 'Propósito 1 editado hoy', categoryId: 'prop_sitos_anuales', status: 'pending', updated_at: now, version: 2 } },
    });

    // 5. Additive restore brings back t3..t6, keeps edited t1 intact, and creates a pre_restore safety snapshot
    const restored = await restoreUserBackupSnapshot(prisma, userA.id, backupsA[0].id, 'additive');
    expect(restored.restoredTasks).toBe(4);
    expect(restored.preRestoreBackupId).toBeTruthy();

    const activeTasksAfter = await prisma.task.findMany({ where: { userId: userA.id, deletedAt: null } });
    expect(activeTasksAfter).toHaveLength(6);
    const t1After = activeTasksAfter.find((r: any) => r.id === `${userA.id}:t1`);
    expect(t1After.payload.title).toBe('Propósito 1 editado hoy');

    const backupsAfter = await listUserBackups(prisma, userA.id);
    expect(backupsAfter.some((b) => b.reason === 'pre_restore')).toBe(true);
  });

  it('prunes old regular snapshots beyond retention limit while keeping guard snapshots separately', async () => {
    const prisma: any = createMemoryPrisma();
    const user = await prisma.user.create({ data: { id: 'user-prune', email: 'p@test.local', password: 'x' } });
    await prisma.task.create({
      data: { id: `${user.id}:t1`, userId: user.id, payload: { id: 't1', title: 'Base', categoryId: 'inbox', updated_at: new Date().toISOString() } },
    });

    for (let i = 0; i < 16; i++) {
      await createUserBackupSnapshot(prisma, user.id, 'manual', { summary: `Manual ${i}` });
    }
    for (let i = 0; i < 3; i++) {
      await createUserBackupSnapshot(prisma, user.id, 'pre_mass_delete', { summary: `Guard ${i}` });
    }

    const list = await listUserBackups(prisma, user.id);
    const regularCount = list.filter((b) => b.reason === 'manual' || b.reason === 'daily').length;
    const guardCount = list.filter((b) => b.reason === 'pre_mass_delete').length;
    expect(regularCount).toBe(14);
    expect(guardCount).toBe(3);
  });

  it('detectSuddenDataDrop ignores 1970-01-01 guest epoch starter lists while still blocking real synced drops', () => {
    const epoch = new Date(0).toISOString();
    const epochLists: any[] = [
      { id: 'compras', name: 'Compras', updated_at: epoch, _is_dirty: false },
      { id: 'personal', name: 'Personal', updated_at: epoch, _is_dirty: false },
      { id: 'trabajo', name: 'Trabajo', updated_at: epoch, _is_dirty: false },
      { id: 'limpieza', name: 'Limpieza', updated_at: epoch, _is_dirty: false },
      { id: 'care', name: 'Bienestar', updated_at: epoch, _is_dirty: false },
    ];
    expect(
      detectSuddenDataDrop({
        localTasks: {},
        localLists: epochLists,
        localSections: [],
        activeListIds: ['compras', 'personal'],
      })
    ).toBeNull();

    const realDate = '2026-12-01T10:00:00.000Z';
    const realLists: any[] = epochLists.map((l) => ({ ...l, updated_at: realDate }));
    const drop = detectSuddenDataDrop({
      localTasks: {},
      localLists: realLists,
      localSections: [],
      activeListIds: ['compras', 'personal'],
    });
    expect(drop?.scope).toBe('lists');
    expect(drop?.droppedCount).toBe(3);
  });

  it('HTTP /api/sync/push pre_mass_delete shield automatically snapshots before mass delete and /api/backups/:id/restore recovers all tasks', async () => {
    const prisma: any = createMemoryPrisma();
    const app = createApp({ prisma, pushSender: null });
    const server = await new Promise<any>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
      const reg = await fetch(`${base}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: `shield_${Date.now()}@example.com`, password: 'Password123!' }),
      });
      expect(reg.status).toBe(200);
      const { token } = await reg.json();
      const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };

      const t0 = new Date(Date.now() - 10_000).toISOString();
      const seedTasks = Array.from({ length: 6 }, (_, i) => ({
        id: `shield_t_${i}`,
        title: `Importante ${i}`,
        categoryId: 'prop_sitos_anuales',
        status: 'pending',
        updated_at: t0,
        version: 1,
      }));
      const push1 = await fetch(`${base}/api/sync/push`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ tasks: seedTasks }),
      });
      expect(push1.status).toBe(200);

      // Push deleting 5 active tasks triggers automatic pre_mass_delete snapshot before DB write
      const t1 = new Date().toISOString();
      const deletes = seedTasks.slice(0, 5).map((t) => ({
        ...t,
        deleted_at: t1,
        updated_at: t1,
        version: 2,
      }));
      const push2 = await fetch(`${base}/api/sync/push`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ tasks: deletes }),
      });
      expect(push2.status).toBe(200);

      const listRes = await fetch(`${base}/api/backups`, { headers });
      expect(listRes.status).toBe(200);
      const { backups } = await listRes.json();
      const guard = backups.find((b: any) => b.reason === 'pre_mass_delete');
      expect(guard).toBeTruthy();
      expect(guard.taskCount).toBe(6);

      const restoreRes = await fetch(`${base}/api/backups/${guard.id}/restore`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ mode: 'additive' }),
      });
      expect(restoreRes.status).toBe(200);
      const restored = await restoreRes.json();
      expect(restored.restoredTasks).toBe(5);
      expect(restored.preRestoreBackupId).toBeTruthy();

      const pullRes = await fetch(`${base}/api/sync/pull?lastToken=0`, { headers });
      const pulled = await pullRes.json();
      expect(pulled.activeTaskIds).toHaveLength(6);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
