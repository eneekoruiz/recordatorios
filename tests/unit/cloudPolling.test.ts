import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '../../src/store/useAppStore';
import { POLL_SECONDS, syncManager } from '../../src/sync/syncManager';

const at = '2026-12-01T10:00:00.000Z';
const task = (id: string, extra = {}) => ({ id, title: `Tarea ${id}`, categoryId: 'casa', status: 'pending', type: 'task', version: 1, created_at: at, updated_at: at, ...extra });
const list = { id: 'casa', name: 'Casa', color: '#ff9500', updated_at: at };

/** Un servidor mínimo: guarda lo que le llega y cambia la marca con cada escritura. */
let cloud: { tasks: any[]; mark: string; down: boolean; next?: number };
let asked: { method: string; path: string; query: Record<string, string>; body?: any }[];
const answer = (body: unknown, status = 200) => Response.json(body, { status });
const pulls = () => asked.filter(({ path }) => path === '/api/sync/pull').map(({ query }) => query);
const pushes = () => asked.filter(({ path }) => path === '/api/sync/push').map(({ body }) => body);
const server = async (input: string, init: any = {}) => {
  const url = new URL(input, 'http://localhost');
  if (url.pathname === '/api/sync/live-ticket') return new Response(null, { status: 204 });
  asked.push({ method: init.method || 'GET', path: url.pathname, query: Object.fromEntries(url.searchParams), body: init.body && JSON.parse(init.body) });
  if (cloud.down) return answer({ error: 'La nube no responde ahora mismo.', code: 'db_down' }, 503);
  if (url.pathname === '/api/sync/push') {
    for (const sent of JSON.parse(init.body).tasks || []) cloud.tasks = [...cloud.tasks.filter((t) => t.id !== sent.id), sent];
    cloud.mark = `m${asked.length}`;
    return answer({ success: true });
  }
  if (url.searchParams.get('mark') === cloud.mark) return answer({ unchanged: true, mark: cloud.mark });
  const isFull = url.searchParams.get('lastToken') === '0';
  const active = cloud.tasks.filter((t) => !t.deleted_at);
  return answer({
    tasks: isFull ? active : cloud.tasks, lists: isFull ? [list] : [], listSections: [], cycles: [], customExercises: [],
    ...(isFull && { activeTaskIds: active.map((t) => t.id), activeListIds: ['casa'], activeSectionIds: [] }),
    serverTime: 1000 + asked.length, mark: cloud.mark, ...(cloud.next && { next: cloud.next }), snapshot: { isFull },
  });
};

const seconds = (n: number) => vi.advanceTimersByTimeAsync(n * 1000);
/** Lo que queda al cerrar la app y volver a abrirla: lo guardado, y nada de lo que solo estaba en memoria. */
const reopen = () => {
  syncManager.stop();
  asked = [];
  useAppStore.setState({ initialSyncState: 'idle' });
  syncManager.start();
};
let page: EventTarget & { visibilityState: string };

beforeEach(async () => {
  vi.useFakeTimers({ now: new Date('2026-12-10T10:00:00Z') });
  const stored = new Map<string, string>();
  page = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  vi.stubGlobal('window', Object.assign(new EventTarget(), { location: { origin: 'http://localhost', hostname: 'localhost' } }));
  vi.stubGlobal('document', page);
  vi.stubGlobal('navigator', { onLine: true });
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => { stored.set(key, value); },
    removeItem: (key: string) => { stored.delete(key); },
  });
  vi.stubGlobal('fetch', vi.fn(server));
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  cloud = { tasks: [task('a'), task('b')], mark: 'm0', down: false };
  asked = [];
  useAppStore.setState({
    token: 'sesion-real', userId: 'ana', initialSyncState: 'idle', syncStatus: 'idle', syncFatalError: null, syncCursor: null, _preferences_dirty: false,
    tasks: {}, lists: [], listSections: [], tombstones: { lists: [], cycles: [], tasks: [] },
  });
});
afterEach(() => {
  syncManager.stop();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('cuánto pregunta la app a la nube', () => {
  it('los intervalos no bajan del suelo que agotó Neon el 2026-12-30', () => {
    // Bajarlo todo cada 5 s agotó el mes de Neon. Preguntar cada 20 s tras un cambio solo es
    // seguro porque «sin novedades» se contesta sin tocar la base de datos (cloudUsage.test.js:
    // cero consultas); en reposo el suelo sigue siendo un minuto, y en pausa, cinco.
    expect(POLL_SECONDS.idle).toBeGreaterThanOrEqual(60);
    expect(POLL_SECONDS.paused).toBeGreaterThanOrEqual(300);
    expect(POLL_SECONDS.active).toBeGreaterThanOrEqual(20);
    expect(POLL_SECONDS.active).toBeLessThan(POLL_SECONDS.idle);
  });

  it('al volver a abrirse no lo baja todo otra vez', async () => {
    syncManager.start();
    await seconds(0);
    expect(pulls()[0].lastToken).toBe('0');
    expect(Object.keys(useAppStore.getState().tasks)).toEqual(['a', 'b']);
    reopen();
    await seconds(0);
    expect(pulls()).toHaveLength(1);
    expect(pulls()[0].lastToken).not.toBe('0');
  });

  it('dice hasta dónde lo tiene, y sin novedades deja los datos como están', async () => {
    syncManager.start();
    await seconds(0);
    const before = useAppStore.getState();
    reopen();
    await seconds(0);
    expect(pulls()).toEqual([{ lastToken: String(before.syncCursor!.since), docs: '0', mark: 'm0' }]);
    const after = useAppStore.getState();
    expect(after.tasks).toBe(before.tasks);
    expect(after).toMatchObject({ syncStatus: 'synced', initialSyncState: 'ready' });
  });

  it('pregunta una vez por minuto, más a menudo tras un cambio, y nada si no se está mirando', async () => {
    syncManager.start();
    await seconds(0);
    asked = [];
    await seconds(600);
    expect(asked).toHaveLength(10);

    cloud.tasks[0] = task('a', { title: 'Cambiada en otro sitio', version: 2 });
    cloud.mark = 'otra';
    await seconds(60);
    expect(useAppStore.getState().tasks.a.title).toBe('Cambiada en otro sitio');
    asked = [];
    await seconds(60);
    expect(asked).toHaveLength(3);
    await seconds(600);

    page.visibilityState = 'hidden';
    asked = [];
    await seconds(3600);
    expect(asked).toHaveLength(0);
    page.visibilityState = 'visible';
    page.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('focus'));
    await seconds(1);
    expect(asked).toHaveLength(1);
  });

  it('si en otro sitio se borra casi todo de golpe, pregunta antes de borrarlo aquí', async () => {
    cloud.tasks = Array.from({ length: 12 }, (_, i) => task(`t${i}`));
    syncManager.start();
    await seconds(0);
    cloud.tasks = cloud.tasks.map((t, i) => (i < 10 ? { ...t, version: 2, updated_at: '2026-12-10T10:00:00.000Z', deleted_at: '2026-12-10T10:00:00.000Z' } : t));
    cloud.mark = 'borrado';
    await seconds(60);
    expect(useAppStore.getState().syncFatalError?.kind).toBe('sudden_data_drop');
    expect(Object.keys(useAppStore.getState().tasks)).toHaveLength(12);
    asked = [];
    await seconds(240);
    expect(asked).toEqual([]);

    await syncManager.acceptServerSnapshot();
    expect(Object.values(useAppStore.getState().tasks).filter((t) => !t.deleted_at)).toHaveLength(2);
  });

  it('hace caso al servidor si pide esperar más', async () => {
    cloud.next = 300;
    syncManager.start();
    await seconds(0);
    asked = [];
    await seconds(299);
    expect(asked).toHaveLength(0);
    await seconds(2);
    expect(asked).toHaveLength(1);
  });

  it('lo baja entero una vez al día, y mira de verdad la base de datos solo si se pide a mano', async () => {
    syncManager.start();
    await seconds(0);
    await syncManager.syncNow(true);
    expect(pulls().at(-1)).toEqual({ lastToken: '0', docs: '0', fresh: '1' });
    vi.setSystemTime(Date.now() + 25 * 3600_000);
    await syncManager.syncNow();
    expect(pulls().at(-1)).toEqual({ lastToken: '0', docs: '0' });
    await syncManager.syncNow();
    expect(pulls().at(-1)!.lastToken).not.toBe('0');
  });

  it('en otra cuenta empieza de cero', async () => {
    syncManager.start();
    await seconds(0);
    syncManager.stop();
    useAppStore.getState().setToken('otra-sesion', 'luis');
    expect(useAppStore.getState().syncCursor).toBeNull();
  });
});

describe('con la nube parada', () => {
  it('sigue con lo que hay, espera sin insistir y al volver lo sube todo', async () => {
    syncManager.start();
    await seconds(0);
    cloud.down = true;
    reopen();
    await seconds(0);
    expect(useAppStore.getState()).toMatchObject({ syncStatus: 'paused', syncFatalError: null });
    expect(Object.keys(useAppStore.getState().tasks)).toEqual(['a', 'b']);

    asked = [];
    useAppStore.getState().addTask({ id: 'nueva', title: 'Apuntada sin nube', categoryId: 'casa' } as any);
    await seconds(290);
    expect(asked).toEqual([]);
    cloud.down = false;
    await seconds(15);
    expect(pushes()[0].tasks.map((t: any) => t.title)).toEqual(['Apuntada sin nube']);
    expect(useAppStore.getState().syncStatus).toBe('synced');
    expect(useAppStore.getState().tasks.nueva._is_dirty).toBe(false);
  });

  it('en un dispositivo que nunca se ha bajado nada, lo explica', async () => {
    cloud.down = true;
    syncManager.start();
    await seconds(0);
    expect(useAppStore.getState().syncFatalError).toMatchObject({ kind: 'initial_pull_failed', message: expect.stringContaining('La nube está parada') });
  });

  it('una cuenta sin tareas, ya bajada antes, tampoco se queda bloqueada', async () => {
    cloud.tasks = [];
    syncManager.start();
    await seconds(0);
    expect(useAppStore.getState().syncStatus).toBe('synced');
    cloud.down = true;
    reopen();
    await seconds(0);
    expect(useAppStore.getState()).toMatchObject({ syncStatus: 'paused', syncFatalError: null });
  });
});

describe('lo guardado en el dispositivo', () => {
  const load = (saved: object) => useAppStore.persist.getOptions().merge!(saved, useAppStore.getState());

  it('al volver a abrir, recuerda hasta dónde se bajó y los ajustes que faltan por subir', () => {
    const syncCursor = { userId: 'ana', since: 5, mark: 'm', fullAt: 1 };
    expect(load({ userId: 'ana', syncCursor, _preferences_dirty: true, lists: [list], tasks: {} })).toMatchObject({ syncCursor, _preferences_dirty: true });
    expect(load({ userId: 'ana', lists: [list], tasks: {} }).syncCursor).toBeNull();
  });

  it('si hubo que apartar algo dañado, lo vuelve a bajar todo', () => {
    const persistenceRecovery = { accountUserId: 'ana' };
    expect(load({ userId: 'ana', syncCursor: { userId: 'ana', since: 5, mark: 'm', fullAt: 1 }, persistenceRecovery, lists: [list], tasks: {} }).syncCursor).toBeNull();
  });
});
