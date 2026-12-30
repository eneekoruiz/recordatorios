import crypto from 'node:crypto';
import { MAX_JOURNAL_BATCH, saveJournalEntries, toClientEntry } from '../routes/journal.js';
import { isMissingTableError, scopedId, toClientPayload } from '../syncUtils.js';

const SETTINGS_LIST_PREFIX = 'user_preferences_';
const MAX_REGULAR_SNAPSHOTS = 14; // daily + manual
const MAX_GUARD_SNAPSHOTS = 10;   // pre_mass_delete + pre_restore + pre_cleanup
// Del diario se copia lo que él apunta a mano; lo hablado con Helen son miles de frases y no cabe en cada copia.
const JOURNAL_KINDS = ['body', 'mood'];

export type BackupReason = 'daily' | 'manual' | 'pre_mass_delete' | 'pre_restore' | 'pre_cleanup';

export interface BackupSnapshotMetadata {
  id: string;
  reason: string;
  summary: string | null;
  taskCount: number;
  listCount: number;
  sectionCount: number;
  createdAt: string;
}

export interface BackupSnapshotPayload {
  version: number;
  exportedAt: string;
  userId: string;
  reason: BackupReason;
  tasks: any[];
  lists: any[];
  listSections: any[];
  cycles: any[];
  customExercises: any[];
  journal: any[];
}

export function isBackupTableMissingError(err: unknown): boolean {
  const code = (err as any)?.code;
  const msg = String((err as any)?.message || '');
  return (
    code === 'P2021' ||
    code === 'P2022' ||
    /UserBackupSnapshot|CustomExercise/i.test(msg)
  );
}

function stableHash(value: unknown): string {
  return crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function isSettingsList(item: any): boolean {
  return typeof item?.id === 'string' && item.id.startsWith(SETTINGS_LIST_PREFIX);
}

async function readActiveUserState(prisma: any, userId: string): Promise<Omit<BackupSnapshotPayload, 'version' | 'exportedAt' | 'userId' | 'reason'>> {
  const safeCustomEx = async () => {
    if (!prisma.customExercise) return [];
    try {
      return await prisma.customExercise.findMany({ where: { userId, deletedAt: null } });
    } catch (err) {
      if (isBackupTableMissingError(err)) return [];
      throw err;
    }
  };

  const [taskRows, listRows, sectionRows, cycleRows, exerciseRows, journalRows] = await Promise.all([
    prisma.task.findMany({ where: { userId, deletedAt: null } }),
    prisma.list.findMany({ where: { userId, deletedAt: null } }),
    prisma.listSection.findMany({ where: { userId, deletedAt: null } }),
    prisma.cycle.findMany({ where: { userId, deletedAt: null } }),
    safeCustomEx(),
    prisma.journalEntry.findMany({ where: { userId, deletedAt: null, kind: { in: JOURNAL_KINDS } } }).catch((err: unknown) => {
      if (isMissingTableError(err)) return [];
      throw err;
    }),
  ]);

  const tasks = taskRows.map((r: any) => toClientPayload(userId, r));
  const lists = listRows.map((r: any) => toClientPayload(userId, r)).filter((l: any) => !isSettingsList(l));
  const listSections = sectionRows.map((r: any) => toClientPayload(userId, r));
  const cycles = cycleRows.map((r: any) => toClientPayload(userId, r));
  const customExercises = exerciseRows.map((r: any) => toClientPayload(userId, r));
  const journal = journalRows.map((r: any) => toClientEntry(userId, r));

  return { tasks, lists, listSections, cycles, customExercises, journal };
}

async function pruneOldSnapshots(prisma: any, userId: string) {
  if (!prisma.userBackupSnapshot) return;
  const all: Array<{ id: string; reason: string; createdAt: Date | string }> =
    await prisma.userBackupSnapshot.findMany({
      where: { userId },
      select: { id: true, reason: true, createdAt: true },
    });

  all.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  const regular = all.filter((s) => s.reason === 'daily' || s.reason === 'manual');
  const guard = all.filter((s) => s.reason !== 'daily' && s.reason !== 'manual');

  const toDelete = [
    ...regular.slice(MAX_REGULAR_SNAPSHOTS).map((s) => s.id),
    ...guard.slice(MAX_GUARD_SNAPSHOTS).map((s) => s.id),
  ];

  if (toDelete.length > 0) {
    await prisma.userBackupSnapshot.deleteMany({
      where: { userId, id: { in: toDelete } },
    });
  }
}

export async function createUserBackupSnapshot(
  prisma: any,
  userId: string,
  reason: BackupReason,
  options: { summary?: string; skipIfUnchanged?: boolean } = {}
): Promise<{ created: boolean; snapshot: BackupSnapshotMetadata | null }> {
  if (!prisma?.userBackupSnapshot) return { created: false, snapshot: null };

  try {
    const state = await readActiveUserState(prisma, userId);

    // No guardar copias diarias vacías de cuentas recién creadas sin contenido.
    if (reason === 'daily' && state.tasks.length === 0 && state.lists.length === 0) {
      return { created: false, snapshot: null };
    }

    const digestInput = {
      tasks: [...state.tasks].sort((a, b) => String(a.id).localeCompare(String(b.id))),
      lists: [...state.lists].sort((a, b) => String(a.id).localeCompare(String(b.id))),
      listSections: [...state.listSections].sort((a, b) => String(a.id).localeCompare(String(b.id))),
      cycles: [...state.cycles].sort((a, b) => String(a.id).localeCompare(String(b.id))),
      customExercises: [...state.customExercises].sort((a, b) => String(a.id).localeCompare(String(b.id))),
      journal: [...state.journal].sort((a, b) => String(a.id).localeCompare(String(b.id))),
    };
    const contentHash = stableHash(digestInput);

    if (options.skipIfUnchanged) {
      const existing: Array<{ id: string; contentHash: string; createdAt: Date | string }> =
        await prisma.userBackupSnapshot.findMany({
          where: { userId },
          select: { id: true, contentHash: true, createdAt: true },
        });
      existing.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      if (existing[0] && existing[0].contentHash === contentHash) {
        return { created: false, snapshot: null };
      }
    }

    const exportedAt = new Date().toISOString();
    const payload: BackupSnapshotPayload = {
      version: 1,
      exportedAt,
      userId,
      reason,
      ...state,
    };

    const row = await prisma.userBackupSnapshot.create({
      data: {
        userId,
        reason,
        summary: options.summary ? String(options.summary).slice(0, 200) : null,
        contentHash,
        taskCount: state.tasks.length,
        listCount: state.lists.length,
        sectionCount: state.listSections.length,
        payload,
      },
      // Sin esto vuelve la copia entera que se acaba de mandar.
      select: { id: true, reason: true, summary: true, taskCount: true, listCount: true, sectionCount: true, createdAt: true },
    });

    await pruneOldSnapshots(prisma, userId);

    return {
      created: true,
      snapshot: {
        id: row.id,
        reason: row.reason,
        summary: row.summary ?? null,
        taskCount: row.taskCount,
        listCount: row.listCount,
        sectionCount: row.sectionCount,
        createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt),
      },
    };
  } catch (err) {
    if (isBackupTableMissingError(err)) return { created: false, snapshot: null };
    throw err;
  }
}

export async function listUserBackups(prisma: any, userId: string): Promise<BackupSnapshotMetadata[]> {
  if (!prisma?.userBackupSnapshot) return [];
  try {
    const rows: Array<any> = await prisma.userBackupSnapshot.findMany({
      where: { userId },
      select: {
        id: true,
        reason: true,
        summary: true,
        taskCount: true,
        listCount: true,
        sectionCount: true,
        createdAt: true,
      },
    });
    rows.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return rows.map((r) => ({
      id: r.id,
      reason: r.reason,
      summary: r.summary ?? null,
      taskCount: r.taskCount,
      listCount: r.listCount,
      sectionCount: r.sectionCount,
      createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt),
    }));
  } catch (err) {
    if (isBackupTableMissingError(err)) return [];
    throw err;
  }
}

export async function getUserBackupById(prisma: any, userId: string, snapshotId: string) {
  if (!prisma?.userBackupSnapshot) return null;
  try {
    const row = await prisma.userBackupSnapshot.findFirst({
      where: { id: snapshotId, userId },
    });
    if (!row) return null;
    return {
      id: row.id,
      reason: row.reason,
      summary: row.summary ?? null,
      taskCount: row.taskCount,
      listCount: row.listCount,
      sectionCount: row.sectionCount,
      createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt),
      payload: row.payload as BackupSnapshotPayload,
    };
  } catch (err) {
    if (isBackupTableMissingError(err)) return null;
    throw err;
  }
}

export async function restoreUserBackupSnapshot(
  prisma: any,
  userId: string,
  snapshotId: string,
  mode: 'additive' | 'replace' = 'additive'
): Promise<{
  restoredTasks: number;
  restoredLists: number;
  restoredSections: number;
  restoredCycles: number;
  restoredJournal: number;
  preRestoreBackupId: string | null;
}> {
  const target = await getUserBackupById(prisma, userId, snapshotId);
  if (!target || !target.payload) {
    const err: any = new Error('Copia de seguridad no encontrada');
    err.status = 404;
    throw err;
  }

  // Congelar el estado actual antes de restaurar para que la operación sea 100% reversible.
  const pre = await createUserBackupSnapshot(prisma, userId, 'pre_restore', {
    summary: `Estado previo antes de restaurar copia del ${target.createdAt.slice(0, 16)} (${mode})`,
  });

  const nowIso = new Date().toISOString();
  const snap = target.payload;

  const restoreCollection = async (delegate: any, items: any[]) => {
    if (!Array.isArray(items) || items.length === 0) return 0;
    const existingRows = await delegate.findMany({
      where: { userId },
      select: { id: true, deletedAt: true, payload: true },
    });
    const activeClientIds = new Set<string>();
    const existingByClientId = new Map<string, any>();
    for (const row of existingRows) {
      const cid = row.id.startsWith(`${userId}:`) ? row.id.slice(userId.length + 1) : row.id;
      existingByClientId.set(cid, row);
      if (!row.deletedAt) activeClientIds.add(cid);
    }

    const ops: any[] = [];
    for (const rawItem of items) {
      if (!rawItem || typeof rawItem.id !== 'string' || !rawItem.id) continue;
      if (mode === 'additive' && activeClientIds.has(rawItem.id)) continue;

      const existing = existingByClientId.get(rawItem.id);
      const prevVersion = Number(existing?.payload?.version || rawItem.version || 0);
      const restoredPayload = {
        ...rawItem,
        deleted_at: null,
        _hard_delete: undefined,
        _is_dirty: false,
        updated_at: nowIso,
        version: prevVersion + 1,
      };
      delete restoredPayload._hard_delete;

      if (existing) {
        ops.push(
          delegate.update({
            where: { id: existing.id },
            data: { payload: restoredPayload, deletedAt: null },
          })
        );
      } else {
        const dbId = scopedId(userId, rawItem.id);
        ops.push(
          delegate.upsert({
            where: { id: dbId },
            update: { payload: restoredPayload, deletedAt: null },
            create: { id: dbId, userId, payload: restoredPayload, deletedAt: null },
          })
        );
      }
    }

    const CHUNK = 50;
    for (let i = 0; i < ops.length; i += CHUNK) {
      await prisma.$transaction(ops.slice(i, i + CHUNK));
    }
    return ops.length;
  };

  const restoredLists = await restoreCollection(prisma.list, (snap.lists || []).filter((l) => !isSettingsList(l)));
  const restoredCycles = await restoreCollection(prisma.cycle, snap.cycles || []);
  const restoredSections = await restoreCollection(prisma.listSection, snap.listSections || []);
  const restoredTasks = await restoreCollection(prisma.task, snap.tasks || []);

  // Peso y ánimo (las copias de antes no lo llevan). Con la fecha de ahora, ganan a la marca de borrado; sumando,
  // el día que ya tiene su medida o su ánimo se queda como está.
  let restoredJournal = 0;
  if (snap.journal?.length) {
    const dayOf = (entry: any) => `${entry.kind}:${entry.data?.date ?? entry.id}`;
    const activeRows = await prisma.journalEntry.findMany({ where: { userId, deletedAt: null, kind: { in: JOURNAL_KINDS } } });
    const activeDays = new Set(activeRows.map((row: any) => dayOf(toClientEntry(userId, row))));
    const entries = snap.journal
      .filter((entry) => mode === 'replace' || !activeDays.has(dayOf(entry)))
      .map((entry) => ({ ...entry, at: new Date(entry.at), updatedAt: new Date(nowIso), deleted: false }));
    for (let i = 0; i < entries.length; i += MAX_JOURNAL_BATCH) {
      restoredJournal += (await saveJournalEntries(prisma, userId, entries.slice(i, i + MAX_JOURNAL_BATCH))).saved;
    }
  }

  return {
    restoredTasks,
    restoredLists,
    restoredSections,
    restoredCycles,
    restoredJournal,
    preRestoreBackupId: pre.snapshot?.id ?? null,
  };
}

export async function runDailyBackupSweep(prisma: any, concurrency = 4): Promise<{ usersChecked: number; snapshotsCreated: number }> {
  if (!prisma?.userBackupSnapshot || !prisma?.user) {
    return { usersChecked: 0, snapshotsCreated: 0 };
  }
  const users: Array<{ id: string }> = await prisma.user.findMany({ select: { id: true } });
  let snapshotsCreated = 0;
  const queue = [...users];

  await Promise.all(
    Array.from({ length: Math.min(concurrency, Math.max(1, queue.length)) }, async () => {
      for (let u = queue.shift(); u; u = queue.shift()) {
        try {
          const res = await createUserBackupSnapshot(prisma, u.id, 'daily', {
            summary: 'Copia automática diaria',
            skipIfUnchanged: true,
          });
          if (res.created) snapshotsCreated += 1;
        } catch (err) {
          console.error(`Daily backup error for user ${u.id}:`, err);
        }
      }
    })
  );

  return { usersChecked: users.length, snapshotsCreated };
}
