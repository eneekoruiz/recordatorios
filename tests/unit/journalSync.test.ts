import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deleteBodyMetric, loadBodyMetrics, saveBodyMetric } from '../../src/components/body/bodyData';
import { loadMoodHistory, saveMoodRecord } from '../../src/components/mood/moodHistory';
import { loadMoodEntries } from '../../src/components/mood/moodStorage';
import { useAppStore } from '../../src/store/useAppStore';
import { mergeEntries, startJournalSync, syncJournal, type JournalEntry } from '../../src/sync/journalSync';

const memoryStorage = () => {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, String(value)); },
    removeItem: (key: string) => { values.delete(key); },
  };
};
const at = (time: string) => `2026-12-23T${time}:00.000Z`;
const weight = (id: string, kg: number, updatedAt: string, date = '2026-12-23'): JournalEntry =>
  ({ id, kind: 'body', at: `${date}T12:00:00.000Z`, data: { id, date, weight: kg, createdAt: updatedAt }, updatedAt });
const mood = (score: number, updatedAt: string, extra = {}): JournalEntry =>
  ({ id: 'mood-2026-12-23', kind: 'mood', at: at('12:00'), data: { date: '2026-12-23', score, label: 'De Helen', factors: ['Sueño'], ...extra }, updatedAt });

// Un servidor mínimo: guarda por cuenta, gana lo más reciente y reparte por orden de llegada.
let accounts: Record<string, Map<string, JournalEntry & { saved: number }>>;
let clock = 0;
let online = true;
const calls: string[] = [];
const server = async (url: string, init: any = {}) => {
  if (!online) throw new TypeError('Failed to fetch');
  const { pathname, searchParams } = new URL(url, 'http://localhost');
  const account = accounts[init.headers.Authorization.slice('Bearer '.length)] ??= new Map();
  calls.push(`${init.method || 'GET'} ${pathname}`);
  if (init.method === 'POST') {
    const stale: JournalEntry[] = [];
    for (const entry of JSON.parse(init.body).entries as JournalEntry[]) {
      const known = account.get(entry.id);
      if (known && known.updatedAt > entry.updatedAt) stale.push(known);
      else account.set(entry.id, { ...entry, deleted: Boolean(entry.deleted), saved: ++clock });
    }
    return Response.json({ saved: 0, stale });
  }
  const since = Number(searchParams.get('since'));
  return Response.json({ entries: [...account.values()].filter((entry) => entry.saved > since), serverTime: clock });
};
const signIn = (userId: string) => useAppStore.setState({ token: userId, userId, sessionGeneration: useAppStore.getState().sessionGeneration + 1 });

let events: EventTarget;
beforeEach(() => {
  accounts = {};
  clock = 0;
  online = true;
  calls.length = 0;
  events = new EventTarget();
  vi.stubGlobal('window', Object.assign(events, { location: { hostname: 'localhost' } }));
  vi.stubGlobal('localStorage', memoryStorage());
  vi.stubGlobal('navigator', { onLine: true });
  vi.stubGlobal('fetch', vi.fn(server));
  signIn('ana');
});
afterEach(() => vi.unstubAllGlobals());

describe('mezcla de peso y ánimo', () => {
  it('se queda por id con lo más reciente y conserva lo que solo está aquí', () => {
    const [mine] = saveBodyMetric({ date: '2026-12-20', weight: 75 });
    mergeEntries([weight('helen', 74.3, at('09:00'))], {});
    mergeEntries([weight('helen', 74.1, at('10:00'))], {});
    mergeEntries([weight('helen', 80, at('08:00')), { ...weight(mine.id, 0, '2020-01-01T00:00:00.000Z'), deleted: true }], {});
    expect(loadBodyMetrics().map((m) => [m.id, m.weight])).toEqual([['helen', 74.1], [mine.id, 75]]);
  });

  it('dos medidas del mismo día con distinto id no se pisan', () => {
    saveBodyMetric({ date: '2026-12-23', weight: 75 });
    mergeEntries([{ ...weight('cintura', 0, at('09:00')), data: { date: '2026-12-23', waist: 82 } }], {});
    expect(loadBodyMetrics()).toHaveLength(2);
  });

  it('lo borrado en otro sitio desaparece, salvo que aquí se haya cambiado después', () => {
    mergeEntries([weight('a', 74, at('09:00')), weight('b', 75, at('11:00'), '2026-12-22')], {});
    mergeEntries([{ ...weight('a', 0, at('10:00')), deleted: true }, { ...weight('b', 0, at('10:00')), deleted: true }], {});
    expect(loadBodyMetrics().map((m) => m.id)).toEqual(['b']);
  });

  it('ignora lo que no se entiende', () => {
    mergeEntries([
      { ...weight('sin-fecha', 74, at('09:00')), data: { weight: 74 } }, { ...weight('sin-datos', 0, at('09:00')) }, mood(9, at('09:00')),
      { ...mood(3, at('09:00')), id: 'mood-hoy' }, { ...mood(3, at('09:00')), kind: 'talk' },
    ], {});
    expect(loadBodyMetrics()).toEqual([]);
    expect(loadMoodEntries()).toEqual({});
  });

  it('el ánimo llega al calendario y al registro diario sin perder la energía ni la nota de aquí', () => {
    saveMoodRecord({ date: '2026-12-23', mood: 'good', energy: 5, note: 'buen día', timestamp: Date.parse(at('08:00')) });
    const seen: string[] = [];
    for (const name of ['mood-entry-saved', 'mood-history-changed']) events.addEventListener(name, () => seen.push(name));
    mergeEntries([mood(1, at('09:00'))], {});
    expect(loadMoodEntries()['2026-12-23']).toMatchObject({ score: 1, label: 'De Helen', loggedAt: at('09:00') });
    expect(loadMoodHistory()['2026-12-23']).toEqual({ date: '2026-12-23', mood: 'low', energy: 5, note: 'buen día', tags: ['Sueño'], timestamp: Date.parse(at('09:00')) });
    expect(seen).toEqual(['mood-entry-saved', 'mood-history-changed']);
    mergeEntries([mood(5, at('07:00'))], {});
    expect(loadMoodHistory()['2026-12-23'].mood).toBe('low');
  });
});

describe('sincronización con el diario', () => {
  it('sube lo que ya había en el dispositivo, baja lo de los demás y no repite envíos', async () => {
    saveBodyMetric({ date: '2026-12-20', weight: 75.5, notes: 'en ayunas' });
    saveMoodRecord({ date: '2026-12-20', mood: 'calm', energy: 4, note: 'tranquilo', timestamp: Date.parse('2026-12-20T09:00:00.000Z') });
    accounts.ana = new Map([['helen', { ...weight('helen', 74.3, at('09:00')), saved: ++clock }]]);
    await syncJournal();
    const sent = [...accounts.ana.values()];
    expect(sent.find((entry) => entry.data?.weight === 75.5)).toMatchObject({ kind: 'body', text: 'Peso 75,5 kg · en ayunas' });
    expect(accounts.ana.get('mood-2026-12-20')).toMatchObject({ kind: 'mood', data: { score: 3, energy: 4, note: 'tranquilo' } });
    expect(loadBodyMetrics().map((m) => m.weight)).toEqual([74.3, 75.5]);

    calls.length = 0;
    await syncJournal();
    expect(calls).toEqual(['GET /api/journal']);
  });

  it('un peso borrado, o cambiado por otro el mismo día, también se borra en los demás', async () => {
    const [first] = saveBodyMetric({ date: '2026-12-20', weight: 75 });
    const [second] = saveBodyMetric({ date: '2026-12-21', weight: 76 });
    await syncJournal();
    deleteBodyMetric(first.id);
    saveBodyMetric({ date: '2026-12-21', weight: 74 });
    await syncJournal();
    expect([first.id, second.id].map((id) => accounts.ana.get(id)?.deleted)).toEqual([true, true]);
    expect(loadBodyMetrics().map((m) => m.weight)).toEqual([74]);
  });

  it('sin conexión todo sigue igual y se sube al volver', async () => {
    online = false;
    saveBodyMetric({ date: '2026-12-20', weight: 75 });
    await syncJournal();
    expect(loadBodyMetrics()).toHaveLength(1);
    online = true;
    await syncJournal();
    expect(accounts.ana.size).toBe(1);
  });

  it('se entera al guardar, y lo que ella misma escribe no la vuelve a llamar', async () => {
    accounts.ana = new Map([['helen', { ...weight('helen', 74.3, at('09:00')), saved: ++clock }]]);
    const stop = startJournalSync();
    await syncJournal();
    calls.length = 0;
    saveBodyMetric({ date: '2026-12-20', weight: 75 });
    await syncJournal();
    stop();
    expect(calls.filter((call) => call.startsWith('POST'))).toHaveLength(1);
    expect(accounts.ana.size).toBe(2);
    saveBodyMetric({ date: '2026-12-19', weight: 75 });
    expect(accounts.ana.size).toBe(2);
  });

  it('mientras la cuenta no traiga novedades no pregunta, pero lo pendiente se sube', async () => {
    const cursor = (mark: string) => ({ userId: 'ana', since: 1, mark, fullAt: 1 });
    useAppStore.setState({ syncCursor: cursor('m1') });
    await syncJournal();
    calls.length = 0;
    await syncJournal();
    expect(calls).toEqual([]);
    saveBodyMetric({ date: '2026-12-23', weight: 74 });
    await syncJournal();
    expect(calls).toEqual(['POST /api/journal']);
    calls.length = 0;
    const stop = startJournalSync();
    await syncJournal();
    useAppStore.setState({ syncCursor: cursor('m2'), lastSyncedAt: 2 });
    await syncJournal();
    stop();
    expect(calls).toEqual(['GET /api/journal']);
  });

  it('si entra otra cuenta, no ve ni sube lo de la anterior, que vuelve con ella', async () => {
    saveBodyMetric({ date: '2026-12-20', weight: 75 });
    await syncJournal();
    signIn('luis');
    await syncJournal();
    expect(loadBodyMetrics()).toEqual([]);
    saveBodyMetric({ date: '2026-12-21', weight: 90 });
    await syncJournal();
    expect([...accounts.luis.values()].map((entry) => entry.data.weight)).toEqual([90]);
    signIn('ana');
    await syncJournal();
    expect(loadBodyMetrics().map((m) => m.weight)).toEqual([75]);
    expect(accounts.ana.size).toBe(1);
  });

  it('sin cuenta no llama a nadie', async () => {
    useAppStore.setState({ token: 'local_offline_token', userId: 'local_guest_1' });
    saveBodyMetric({ date: '2026-12-20', weight: 75 });
    await syncJournal();
    expect(calls).toEqual([]);
  });
});
