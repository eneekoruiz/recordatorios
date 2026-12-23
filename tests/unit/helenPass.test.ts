import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '../../src/store/useAppStore';
import { enterWithPass, resolveTarget } from '../../src/sync/helenPass';
import { ensureStorage, readFragment } from '../../src/utils/embed';

describe('lo que manda Helen en la dirección', () => {
  it('lee el pase y el destino del fragmento', () => {
    expect(readFragment('#pase=aaa.bbb-c_c.ddd&ir=lista%3Ac%3A1')).toEqual({ code: 'aaa.bbb-c_c.ddd', target: 'lista:c:1' });
    expect(readFragment('#ir=hoy')).toEqual({ code: null, target: 'hoy' });
    expect(readFragment('')).toEqual({ code: null, target: null });
  });

  it('con el almacenamiento bloqueado, pone uno en memoria; si funciona, no lo toca', () => {
    const blocked = {};
    Object.defineProperty(blocked, 'localStorage', { configurable: true, get() { throw new Error('SecurityError'); } });
    ensureStorage(blocked, 'localStorage');
    const { localStorage } = blocked as { localStorage: Storage };
    localStorage.setItem('a', '1');
    expect([localStorage.getItem('a'), localStorage.getItem('b'), localStorage.length]).toEqual(['1', null, 1]);

    const real = { getItem: () => null };
    const working = { localStorage: real };
    ensureStorage(working, 'localStorage');
    expect(working.localStorage).toBe(real);
  });
});

describe('destino', () => {
  const data: any = {
    lists: [{ id: 'care', name: 'Bienestar' }, { id: 'gym', name: 'Mi gimnasio' }, { id: 'c:1', name: 'Viaje' }, { id: 'vieja', name: 'Vieja', deleted_at: '2026-01-01' }],
    tasks: { t1: { id: 't1', categoryId: 'c:1' }, t2: { id: 't2', categoryId: 'no-esta' }, t3: { id: 't3', categoryId: 'care', deleted_at: '2026-01-01' } },
  };
  const go = (target: string) => resolveTarget(target, data);

  it('lleva a cada sitio', () => {
    expect(['hoy', 'calendario', 'peso', 'gimnasio', 'animo', 'habitos', 'lista:c:1', 'lista:inbox'].map((target) => go(target)?.view))
      .toEqual(['smart_today', 'smart_calendar', 'smart_body', 'list_gym', 'list_care', 'list_care', 'list_c:1', 'list_inbox']);
    expect(go('tarea:t1')).toEqual({ view: 'list_c:1', taskId: 't1' });
    expect(go('tarea:t2')).toEqual({ view: 'smart_today', taskId: 't2' });
  });

  it('si no existe, no lleva a ningún sitio', () => {
    for (const target of ['', 'nada', 'lista:', 'lista:vieja', 'lista:x', 'tarea:t3', 'tarea:constructor', 'tarea']) expect(go(target)).toBeNull();
    expect(resolveTarget('gimnasio', { lists: [], tasks: {} })).toBeNull();
  });
});

describe('entrar con el pase', () => {
  const answer = (status: number, body: unknown) => vi.fn(async () => Response.json(body as any, { status }));
  const session = { token: 'token-de-ana', user: { id: 'ana', email: 'ana@example.com' } };
  const list: any = { id: 'mia', name: 'Mía', updated_at: '2026-12-01T00:00:00.000Z', _is_dirty: true };
  const start = (state: any) => useAppStore.setState({ token: null, userId: null, lists: [], tasks: {}, listSections: [], ...state });
  const now = () => { const { token, userId, lists } = useAppStore.getState(); return { token, userId, lists: lists.map((l) => l.id) }; };

  beforeEach(() => {
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => values.set(k, v), removeItem: (k: string) => values.delete(k) });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    start({});
  });

  it('sin sesión, entra', async () => {
    start({});
    vi.stubGlobal('fetch', answer(200, session));
    await enterWithPass('pase');
    expect(now()).toMatchObject({ token: 'token-de-ana', userId: 'ana' });
    expect(localStorage.getItem('userEmail')).toBe('ana@example.com');
  });

  it('con la sesión de la misma cuenta, conserva lo que falta por subir', async () => {
    start({ token: 'token-viejo', userId: 'ana', lists: [list] });
    vi.stubGlobal('fetch', answer(200, session));
    await enterWithPass('pase');
    expect(now()).toEqual({ token: 'token-de-ana', userId: 'ana', lists: ['mia'] });
  });

  it('caducado o sin red, queda lo que hubiera', async () => {
    for (const fetch of [answer(401, { error: 'caducado' }), vi.fn(async () => { throw new TypeError('Failed to fetch'); })]) {
      vi.stubGlobal('fetch', fetch);
      start({ token: 'token-viejo', userId: 'ana', lists: [list] });
      await enterWithPass('pase');
      expect(now()).toEqual({ token: 'token-viejo', userId: 'ana', lists: ['mia'] });
      start({});
      await enterWithPass('pase');
      expect(now().token).toBeNull();
    }
  });

  it('fuera de un marco, el enlace de otro no le cambia la cuenta a nadie', async () => {
    vi.stubGlobal('fetch', answer(200, session));
    for (const state of [{ token: 'token-de-luis', userId: 'luis' }, { token: 'local_offline_token', userId: 'local_guest_1' }]) {
      start({ ...state, lists: [list] });
      await enterWithPass('pase');
      expect(now()).toEqual({ ...state, lists: ['mia'] });
    }
  });
});
