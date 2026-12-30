import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '../../src/store/useAppStore';
import { detectSuddenDataDrop, syncManager, SYNC_INTERVAL_MS, validatePullPayload } from '../../src/sync/syncManager';
import { resolveTaskMovePatch, encodeVirtualDropTarget } from '../../src/utils/taskMove';
import { validateJsonImport } from '../../src/utils/importValidation';
import { isPersistedRecordSafe, sanitizePersistedCollections } from '../../src/utils/persistedStateValidation';
import { planCompraTaskNormalization } from '../../src/hooks/useDataHygiene';
import { createApp } from '../../server/app.js';
import { createMemoryPrisma } from '../support/memoryPrisma.js';

const jsonResponse = (payload: unknown, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  headers: { get: () => null },
  json: async () => payload,
}) as unknown as Response;

describe('taskMove & sync integrity', () => {
  beforeEach(() => {
    vi.stubGlobal('window', {
      location: { origin: 'http://localhost' },
      dispatchEvent: vi.fn(),
    });
    const storageMap = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => storageMap.get(k) ?? null,
      setItem: (k: string, v: string) => { storageMap.set(k, v); },
      removeItem: (k: string) => { storageMap.delete(k); },
    });
    useAppStore.setState({
      token: null,
      userId: null,
      initialSyncState: 'idle',
      syncFatalError: null,
      tasks: {},
      lists: [],
      listSections: [],
      tombstones: { lists: [], cycles: [], tasks: [] },
      _preferences_dirty: false,
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('auto-updates cycle_id, strips legacy [D]/[S] prefixes, propagates to subtasks, and avoids bounce-back in getTasksByList', () => {
    const store = useAppStore.getState();
    store.addList({ id: 'rutina', name: 'Rutina', color: '#007aff', listType: 'routines' });
    store.addList({ id: 'proyectos', name: 'Proyectos', color: '#34c759' });
    store.addList({ id: 'carpeta_x', name: 'Carpeta', color: '#8e8e93', isFolder: true });
    store.addListSection({ id: 'sec_d', listId: 'rutina', name: 'Diarias', order: 0 });
    store.addListSection({ id: 'sec_s', listId: 'rutina', name: 'Semanales', order: 1 });
    store.addListSection({ id: 'sec_m', listId: 'rutina', name: 'Mensuales', order: 2 });
    store.addListSection({ id: 'sec_a', listId: 'rutina', name: 'Anuales', order: 3 });

    store.addTask({
      id: 't1',
      title: '[D] Revisar filtros',
      categoryId: 'rutina',
      sectionId: 'sec_d',
      cycle_id: 'cycle_day',
      status: 'pending',
    });
    store.addTask({
      id: 'sub1',
      title: '[D] Subfiltro',
      categoryId: 'rutina',
      sectionId: 'sec_d',
      cycle_id: 'cycle_day',
      parentId: 't1',
      status: 'pending',
    });

    // Move to Semanales
    useAppStore.getState().moveTaskToDestination('t1', { sectionId: 'sec_s' });
    let state = useAppStore.getState();
    expect(state.tasks.t1.sectionId).toBe('sec_s');
    expect(state.tasks.t1.cycle_id).toBe('cycle_week');
    expect(state.tasks.t1.title).toBe('Revisar filtros');
    expect(state.tasks.sub1.sectionId).toBe('sec_s');
    expect(state.tasks.sub1.cycle_id).toBe('cycle_week');
    expect(state.getTasksByList('rutina').cycle_cycle_week?.map((t) => t.id)).toContain('t1');

    // Move to Mensuales via virtual drop target
    useAppStore.getState().moveTaskToDestination('t1', {
      sectionId: encodeVirtualDropTarget({ kind: 'cycle', listId: 'rutina', period: 'month' }),
    });
    state = useAppStore.getState();
    expect(state.tasks.t1.sectionId).toBe('sec_m');
    expect(state.tasks.t1.cycle_id).toBe('cycle_month');

    // Move to Sin sección -> clears cycle_id and stays in no_section
    useAppStore.getState().moveTaskToDestination('t1', { listId: 'rutina', sectionId: null });
    state = useAppStore.getState();
    expect(state.tasks.t1.sectionId).toBeUndefined();
    expect(state.tasks.t1.cycle_id).toBeUndefined();
    expect(state.getTasksByList('rutina').no_section?.map((t) => t.id)).toContain('t1');

    // Move to non-routine list
    useAppStore.getState().moveTaskToDestination('t1', { listId: 'proyectos', sectionId: null });
    state = useAppStore.getState();
    expect(state.tasks.t1.categoryId).toBe('proyectos');

    // Folder rejection
    const { patch } = resolveTaskMovePatch(
      state.tasks.t1,
      { listId: 'carpeta_x', sectionId: null },
      { lists: state.lists, listSections: state.listSections, cycles: state.cycles }
    );
    expect(patch.categoryId).toBe('proyectos');
  });

  it('allows Limpieza tasks to change both room AND frequency on move', () => {
    const store = useAppStore.getState();
    store.addList({ id: 'limpieza', name: 'Limpieza', color: '#32ade6', listType: 'routines' });
    store.addListSection({ id: 'sec_limpieza_diaria', listId: 'limpieza', name: 'Diarias', order: 0 });
    store.addListSection({ id: 'sec_limpieza_mensual', listId: 'limpieza', name: 'Mensuales', order: 1 });
    store.addListSection({ id: 'sec_limp_diaria_cocina', listId: 'limpieza', parentId: 'sec_limpieza_diaria', name: 'Cocina', order: 0 });
    store.addListSection({ id: 'sec_limp_mensual_bano', listId: 'limpieza', parentId: 'sec_limpieza_mensual', name: 'Baño', order: 0 });
    store.addTask({
      id: 'l_task',
      title: 'Limpiar extractor',
      categoryId: 'limpieza',
      sectionId: 'sec_limp_diaria_cocina',
      cycle_id: 'cycle_day',
      status: 'pending',
    });

    useAppStore.getState().moveTaskToDestination('l_task', { sectionId: 'sec_limp_mensual_bano' });
    const moved = useAppStore.getState().tasks.l_task;
    expect(moved.sectionId).toBe('sec_limp_mensual_bano');
    expect(moved.cycle_id).toBe('cycle_month');
  });

  it('sets blocking syncFatalError when initial cloud pull fails with HTTP 500', async () => {
    useAppStore.getState().setToken('real-jwt-token', 'user-1');
    (syncManager as any).isOnline = true;
    (syncManager as any).isSyncing = false;
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ error: 'Server down' }, 500)));

    await syncManager.syncNow(true);
    const state = useAppStore.getState();
    expect(state.initialSyncState).toBe('error');
    expect(state.syncFatalError).not.toBeNull();
    expect(state.syncFatalError?.kind).toBe('initial_pull_failed');
  });

  it('rejects incomplete/contradictory server snapshot and preserves all existing local lists without advancing serverTime', async () => {
    const existingLists = [
      { id: 'compras', name: 'Compras', color: '#ff9500', _is_dirty: false, updated_at: '2026-10-01T10:00:00.000Z' },
      { id: 'quehaceres', name: 'Quehaceres', color: '#ff9500', _is_dirty: false, updated_at: '2026-10-01T10:00:00.000Z' },
      { id: 'trabajo', name: 'Trabajo', color: '#0a84ff', _is_dirty: false, updated_at: '2026-10-01T10:00:00.000Z' },
      { id: 'viajes', name: 'Viajes', color: '#34c759', _is_dirty: false, updated_at: '2026-10-01T10:00:00.000Z' },
      { id: 'salud', name: 'Salud', color: '#ff2d55', _is_dirty: false, updated_at: '2026-10-01T10:00:00.000Z' },
    ];
    useAppStore.setState({
      token: 'real-jwt-token',
      userId: 'user-1',
      initialSyncState: 'ready',
      lists: existingLists as any,
      tasks: {
        t1: { id: 't1', user_id: 'user-1', title: 'Task 1', categoryId: 'trabajo', status: 'pending', type: 'task', created_at: '2026-10-01T10:00:00.000Z', updated_at: '2026-10-01T10:00:00.000Z', version: 1, _is_dirty: false } as any,
      },
    });
    localStorage.setItem('sync_token_user-1', '1000');
    (syncManager as any).isOnline = true;
    (syncManager as any).isSyncing = false;

    // Server claims 5 lists in snapshot.counts, but activeListIds only has 2 (and lists array is empty)
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({
      tasks: [],
      lists: [],
      listSections: [],
      cycles: [],
      activeTaskIds: ['t1'],
      activeListIds: ['compras', 'quehaceres'],
      activeSectionIds: [],
      serverTime: 999999,
      snapshot: { isFull: true, counts: { tasks: 1, lists: 5, listSections: 0 } },
    })));

    await syncManager.syncNow();
    const state = useAppStore.getState();
    expect(state.lists.map((l) => l.id)).toEqual(['compras', 'quehaceres', 'trabajo', 'viajes', 'salud']);
    expect(state.syncFatalError?.kind).toBe('incomplete_payload');
    expect(localStorage.getItem('sync_token_user-1')).toBe('1000');
  });

  it('validatePullPayload catches corrupted collections and contradictory active arrays', () => {
    expect(() => validatePullPayload({ lists: 'not-an-array' }, true)).toThrow();
    expect(() => validatePullPayload({
      lists: [{ id: 'l1', name: 'Work' }],
      activeListIds: [],
    }, true)).toThrow();
  });

  it('listSchema tolerates null color and persisted repair preserves lists with unknown sortMode/listType without quarantining', () => {
    const parsed = validateJsonImport({
      lists: [{ id: 'legacy_1', name: 'Legacy', color: null }],
    });
    expect(parsed.lists).toHaveLength(1);
    expect(parsed.lists[0].color).toBe('#007aff');

    const repaired = sanitizePersistedCollections({
      lists: [{ id: 'legacy_2', name: 'Futura', color: '#0a84ff', sortMode: 'future_mode', listType: 'future_type' }],
    });
    expect(repaired.quarantined).toBe(0);
    expect(repaired.state.lists).toEqual([{ id: 'legacy_2', name: 'Futura', color: '#0a84ff' }]);
  });

  it('blocks global and per-list sudden task drop (e.g. Bienestar 20 -> 5) even when server marks snapshot.isFull = true', async () => {
    const careTasks: Record<string, any> = {};
    for (let i = 1; i <= 20; i++) {
      careTasks[`c_${i}`] = {
        id: `c_${i}`,
        user_id: 'user-1',
        title: `Bienestar tarea ${i}`,
        categoryId: 'care',
        sectionId: 'sec_care_diarias',
        status: 'pending',
        type: 'task',
        created_at: '2026-10-01T10:00:00.000Z',
        updated_at: '2026-10-01T10:00:00.000Z',
        version: 1,
        _is_dirty: false,
      };
    }

    // Global drop (no other lists: 20 -> 5 = 25% <= 50%)
    const globalDropCheck = detectSuddenDataDrop({
      localTasks: careTasks,
      localLists: [{ id: 'care', name: 'Bienestar', color: '#af52de', _is_dirty: false } as any],
      localSections: [],
      activeListIds: ['care'],
      activeTaskIds: ['c_1', 'c_2', 'c_3', 'c_4', 'c_5'],
    });
    expect(globalDropCheck?.scope).toBe('tasks');

    // Per-list drop while global survives (compra keeps 40/40, overall 45/60 = 75% > 50%, care drops 20 -> 5 = 25%)
    const compraTasks: Record<string, any> = {};
    for (let i = 1; i <= 40; i++) {
      compraTasks[`p_${i}`] = {
        id: `p_${i}`,
        user_id: 'user-1',
        title: `Compra item ${i}`,
        categoryId: 'compra',
        sectionId: 'sec_compra_wish_list',
        status: 'pending',
        type: 'task',
        created_at: '2026-10-01T10:00:00.000Z',
        updated_at: '2026-10-01T10:00:00.000Z',
        version: 1,
        _is_dirty: false,
      };
    }
    const allTasks = { ...careTasks, ...compraTasks };
    const survivingCompraIds = Object.keys(compraTasks);
    const listDropCheck = detectSuddenDataDrop({
      localTasks: allTasks,
      localLists: [
        { id: 'care', name: 'Bienestar', color: '#af52de', _is_dirty: false } as any,
        { id: 'compra', name: 'Compra', color: '#34c759', _is_dirty: false } as any,
      ],
      localSections: [],
      activeListIds: ['care', 'compra'],
      activeTaskIds: ['c_1', 'c_2', 'c_3', 'c_4', 'c_5', ...survivingCompraIds],
    });
    expect(listDropCheck?.scope).toBe('list_tasks');
    expect(listDropCheck?.listId).toBe('care');

    useAppStore.setState({
      token: 'real-jwt-token',
      userId: 'user-1',
      initialSyncState: 'ready',
      lists: [
        { id: 'care', name: 'Bienestar', color: '#af52de', _is_dirty: false, updated_at: '2026-10-01T10:00:00.000Z' } as any,
        { id: 'compra', name: 'Compra', color: '#34c759', _is_dirty: false, updated_at: '2026-10-01T10:00:00.000Z' } as any,
      ],
      tasks: allTasks,
    });
    (syncManager as any).isOnline = true;
    (syncManager as any).isSyncing = false;

    const survivingCare5 = Object.values(careTasks).slice(0, 5);
    const survivingAll = [...survivingCare5, ...Object.values(compraTasks)];
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({
      tasks: survivingAll,
      lists: [
        { id: 'care', name: 'Bienestar', color: '#af52de', updated_at: '2026-10-01T10:00:00.000Z' },
        { id: 'compra', name: 'Compra', color: '#34c759', updated_at: '2026-10-01T10:00:00.000Z' },
      ],
      listSections: [],
      cycles: [],
      activeTaskIds: survivingAll.map((t: any) => t.id),
      activeListIds: ['care', 'compra'],
      activeSectionIds: [],
      serverTime: 222222,
      snapshot: { isFull: true, counts: { tasks: survivingAll.length, lists: 2, listSections: 0 }, listTaskCounts: { care: 5, compra: 40 } },
    })));

    await syncManager.syncNow(true);
    const state = useAppStore.getState();
    expect(Object.keys(state.tasks)).toHaveLength(60);
    expect(state.syncFatalError?.kind).toBe('sudden_data_drop');
    expect(state.syncFatalError?.detail).toMatch(/Bienestar/i);
  });

  it('validatePullPayload rejects full pull when snapshot.listTaskCounts disagrees with incoming tasks', () => {
    expect(() => validatePullPayload({
      tasks: [{ id: 'c1', categoryId: 'care', title: 'Una' }],
      lists: [{ id: 'care', name: 'Bienestar' }],
      listSections: [],
      activeTaskIds: ['c1'],
      activeListIds: ['care'],
      activeSectionIds: [],
      snapshot: { isFull: true, counts: { tasks: 1, lists: 1, listSections: 0 }, listTaskCounts: { care: 15 } },
    }, true)).toThrow();
  });

  it('persisted record validation accepts legacy tasks with null type/status, single-digit alert hour, and string numeric duration', () => {
    expect(isPersistedRecordSafe('tasks', 'legacy_care_1', {
      id: 'legacy_care_1',
      title: 'Limpiar rostro',
      type: null,
      status: null,
      duration: '15',
      alerts: [{ id: 'a1', type: 'at_time', time: '9:00' }],
      weightLogs: [{ set: '1', weightKg: '22.5', reps: '10' }],
    })).toBe(true);
  });

  it('planCompraTaskNormalization does not re-dirty compra tasks already in their canonical section', () => {
    const cleanWishTask: any = {
      id: 'c_wish_1',
      title: 'Zapatillas',
      categoryId: 'compra',
      sectionId: 'sec_compra_wish_list',
      status: 'pending',
      _is_dirty: false,
      updated_at: '2026-10-01T10:00:00.000Z',
    };
    expect(planCompraTaskNormalization(cleanWishTask, 'compra')).toBeNull();

    const legacyMensual: any = {
      id: 'c_m_1',
      title: 'Spotify',
      categoryId: 'compra',
      sectionId: 'compra_mensual',
      status: 'pending',
    };
    const patched = planCompraTaskNormalization(legacyMensual, 'compra', '2026-12-05T20:00:00.000Z');
    expect(patched?.sectionId).toBe('sec_compra_mensuales');
    expect(patched?.cycle_id).toBe('cycle_month');
  });

  it('server sync routes survive missing CustomExercise table (P2021) and reject stale _hard_delete via LWW', async () => {
    vi.unstubAllGlobals();
    process.env.JWT_SECRET = 'test-secret-with-enough-length';
    process.env.BCRYPT_COST = '4';
    const memoryPrisma: any = createMemoryPrisma();
    const p2021Error = Object.assign(new Error('The table `public.CustomExercise` does not exist in the current database.'), { code: 'P2021' });
    memoryPrisma.customExercise.findMany = async () => { throw p2021Error; };

    let server: any;
    await new Promise<void>((resolve) => {
      server = createApp({ prisma: memoryPrisma }).listen(0, () => resolve());
    });
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
      const regRes = await fetch(`${base}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: `sync_p2021_${Date.now()}@example.com`, password: 'Password123!' }),
      });
      const { token } = await regRes.json();

      // Push initial task + customExercises (should not 500 despite P2021)
      const push1 = await fetch(`${base}/api/sync/push`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          tasks: [{ id: 'care_t1', title: 'Sérum facial', categoryId: 'care', version: 3, updated_at: '2026-12-05T12:00:00.000Z' }],
          customExercises: [{ id: 'ce_1', name: 'Remo en T', muscleGroup: 'espalda', version: 1 }],
        }),
      });
      expect(push1.status).toBe(200);

      // Pull must succeed despite P2021 on customExercise and return listTaskCounts
      const pull1Res = await fetch(`${base}/api/sync/pull?lastToken=0`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(pull1Res.status).toBe(200);
      const pull1 = await pull1Res.json();
      expect(pull1.customExercises).toEqual([]);
      expect(pull1.snapshot?.listTaskCounts?.care).toBe(1);

      // Incremental pull: no listTaskCounts (y en servidor, sin payload de
      // activas) para no quemar el egress de Neon en cada sondeo.
      const pullIncRes = await fetch(`${base}/api/sync/pull?lastToken=${Date.now()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(pullIncRes.status).toBe(200);
      const pullInc = await pullIncRes.json();
      expect(pullInc.snapshot?.isFull).toBe(false);
      expect(pullInc.snapshot?.listTaskCounts).toBeUndefined();
      expect(pullInc.activeTaskIds).toContain('care_t1');
      expect(SYNC_INTERVAL_MS).toBe(60 * 1000);

      // Stale _hard_delete must be rejected by LWW and return existing task in stale
      const staleDeleteRes = await fetch(`${base}/api/sync/push`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          tasks: [{ id: 'care_t1', title: 'Sérum facial', categoryId: 'care', version: 1, updated_at: '2026-12-05T10:00:00.000Z', _hard_delete: true }],
        }),
      });
      expect(staleDeleteRes.status).toBe(200);
      const staleDeleteBody = await staleDeleteRes.json();
      expect(staleDeleteBody.stale?.tasks).toHaveLength(1);
      expect(staleDeleteBody.stale.tasks[0].id).toBe('care_t1');

      const pull2 = await (await fetch(`${base}/api/sync/pull?lastToken=0`, {
        headers: { Authorization: `Bearer ${token}` },
      })).json();
      expect(pull2.activeTaskIds).toContain('care_t1');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
