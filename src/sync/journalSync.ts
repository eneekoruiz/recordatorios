// Peso y ánimo en todos los dispositivos (y a mano de Helen) a través del diario del servidor.
// Lo de siempre sigue en localStorage y manda sin conexión: aquí solo se sube lo que ha cambiado, se baja lo de los
// demás y, entrada a entrada, gana lo más reciente.
import {
  BODY_DELETED_KEY, BODY_METRICS_EVENT, BODY_STORAGE_KEY, METRIC_FIELDS, loadBodyMetrics, loadDeletedBodyMetrics, storeBodyMetrics,
  type BodyMetricEntry,
} from '../components/body/bodyData';
import { MOODS, MOOD_HISTORY_KEY, loadMoods, storeMoods } from '../components/mood/moodHistory';
import { MOOD_STORAGE_KEY, type MoodEntry } from '../components/mood/moodStorage';
import { useAppStore } from '../store/useAppStore';
import { chunk } from './merge';
import { apiUrl, isOfflineToken } from './syncManager';

export interface JournalEntry {
  id: string;
  kind: string;
  at: string;
  text?: string;
  data?: any;
  updatedAt: string;
  deleted?: boolean;
}

/**
 * `sent`: qué versión (`updatedAt`) de cada entrada tiene ya el servidor. `since`: hasta dónde se ha bajado, y `mark`,
 * qué marca tenía la cuenta entonces: mientras sea la misma, en el diario tampoco hay nada nuevo.
 */
interface JournalState {
  owner: string | null;
  since: number;
  mark: string | null;
  sent: Record<string, string>;
}

const STATE_KEY = 'recordatorios_journal_sync';
const ACCOUNT_KEYS = [BODY_STORAGE_KEY, BODY_DELETED_KEY, MOOD_STORAGE_KEY, MOOD_HISTORY_KEY, STATE_KEY];
const PUSH_SIZE = 200;
const PULL_SIZE = 500;

const time = (value: unknown) => Date.parse(String(value ?? '')) || 0;
const isDay = (date: unknown): date is string => typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) && time(`${date}T12:00:00`) > 0;
// A mediodía: el mismo día en cualquier zona horaria cercana.
const noon = (date: string) => new Date(`${date}T12:00:00`).toISOString();
const isMeasure = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;

function readState(): JournalState {
  const saved = JSON.parse(localStorage.getItem(STATE_KEY) || '{}');
  return { owner: saved?.owner ?? null, since: Number(saved?.since) || 0, mark: saved?.mark ?? null, sent: saved?.sent ?? {} };
}
const writeState = (state: JournalState) => localStorage.setItem(STATE_KEY, JSON.stringify(state));

/**
 * Los datos de este dispositivo son de quien los sincronizó. Si entra otra cuenta, los de la anterior se apartan
 * enteros (y vuelven con ella): ni se pierden ni acaban en la cuenta nueva.
 */
function stateFor(userId: string): JournalState {
  const state = readState();
  if (state.owner === userId) return state;
  if (state.owner) {
    for (const key of ACCOUNT_KEYS) {
      const mine = localStorage.getItem(key);
      const theirs = localStorage.getItem(`${key}:${userId}`);
      if (mine !== null) localStorage.setItem(`${key}:${state.owner}`, mine);
      if (theirs === null) localStorage.removeItem(key);
      else localStorage.setItem(key, theirs);
      localStorage.removeItem(`${key}:${userId}`);
    }
    quietly(() => {
      storeBodyMetrics(loadBodyMetrics(), loadDeletedBodyMetrics());
      storeMoods({});
    });
  }
  const own = { ...readState(), owner: userId };
  writeState(own);
  return own;
}

/** Lo que hay en el dispositivo, tal como viaja al servidor. */
export function localEntries(): JournalEntry[] {
  const body = loadBodyMetrics().filter((m) => m?.id && isDay(m.date)).map((m) => {
    const measures = METRIC_FIELDS.filter((f) => isMeasure(m[f.key])).map((f) => `${f.label} ${String(m[f.key]).replace('.', ',')} ${f.unit}`);
    const notes = m.notes?.slice(0, 2000);
    return { id: m.id, kind: 'body', at: noon(m.date), text: [...measures, notes].filter(Boolean).join(' · '), data: { ...m, notes }, updatedAt: m.createdAt };
  });
  const mood = Object.values(loadMoods()).filter((m) => isDay(m.date)).map((m) => {
    const note = m.note?.slice(0, 2000);
    return { id: `mood-${m.date}`, kind: 'mood', at: noon(m.date), text: [`Ánimo: ${m.label}`, ...(m.factors || []), note].filter(Boolean).join(' · '), data: { ...m, note }, updatedAt: m.loggedAt };
  });
  const deleted = Object.entries(loadDeletedBodyMetrics()).filter(([, m]) => isDay(m?.date))
    .map(([id, m]) => ({ id, kind: 'body', at: noon(m.date), updatedAt: m.at, deleted: true }));
  return [...body, ...mood, ...deleted].filter((entry) => time(entry.updatedAt) > 0);
}

/** Mezcla lo que llega con lo de aquí: por `id` y quedándose con lo más reciente. Lo que no se entiende se ignora. */
export function mergeEntries(incoming: JournalEntry[], sent: Record<string, string>): void {
  const body = new Map(loadBodyMetrics().map((m) => [m.id, m]));
  const deleted = loadDeletedBodyMetrics();
  const moods = loadMoods();
  const moodChanges: Record<string, MoodEntry | null> = {};
  let bodyChanged = false;

  for (const entry of incoming) {
    const { id, kind, updatedAt } = entry;
    const data = entry.data || {};
    if (kind === 'body') {
      const mine = body.get(id)?.createdAt ?? deleted[id]?.at;
      if (mine && time(mine) >= time(updatedAt)) continue;
      if (!entry.deleted && !(isDay(data.date) && METRIC_FIELDS.some((f) => isMeasure(data[f.key])))) continue;
      if (entry.deleted) body.delete(id);
      else body.set(id, { ...data, id, createdAt: updatedAt } as BodyMetricEntry);
      delete deleted[id];
      bodyChanged = true;
    } else if (kind === 'mood') {
      const date = id.replace(/^mood-/, '');
      const score = Math.round(Number(data.score));
      const mine = moods[date];
      if (!isDay(date) || (mine && time(mine.loggedAt) >= time(updatedAt))) continue;
      if (!entry.deleted && !(score >= 1 && score <= 5)) continue;
      moodChanges[date] = entry.deleted ? null : {
        date,
        score,
        label: typeof data.label === 'string' && data.label ? data.label : MOODS.find((m) => m.score === score)!.label,
        factors: Array.isArray(data.factors) ? data.factors.filter((f: unknown) => typeof f === 'string') : [],
        loggedAt: updatedAt,
        energy: data.energy >= 1 && data.energy <= 5 ? Math.round(data.energy) : mine?.energy,
        note: typeof data.note === 'string' ? data.note : mine?.note,
      };
    } else {
      continue;
    }
    sent[id] = updatedAt;
  }
  quietly(() => {
    if (bodyChanged) storeBodyMetrics([...body.values()].sort((a, b) => b.date.localeCompare(a.date)), deleted);
    if (Object.keys(moodChanges).length > 0) storeMoods(moodChanges);
  });
}

// Lo que escribe la propia sincronización avisa a las pantallas, pero no pide sincronizar otra vez.
let writing = false;
function quietly(write: () => void) {
  writing = true;
  try {
    write();
  } finally {
    writing = false;
  }
}

async function run() {
  const { token, userId, sessionGeneration, syncCursor } = useAppStore.getState();
  if (!token || !userId || isOfflineToken(token)) return;
  const state = stateFor(userId);
  if (!navigator.onLine) return;

  const request = async (path: string, init?: RequestInit) => {
    const response = await fetch(apiUrl(path), {
      ...init,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new Error(`Journal failed (${response.status})`);
    const answer = await response.json();
    const now = useAppStore.getState();
    if (now.userId !== userId || now.sessionGeneration !== sessionGeneration) throw new Error('Respuesta de una sesión anterior');
    return answer;
  };

  const pending = localEntries().filter((entry) => state.sent[entry.id] !== entry.updatedAt);
  for (const entries of chunk(pending, PUSH_SIZE)) {
    const { stale } = await request('/api/journal', { method: 'POST', body: JSON.stringify({ entries }) });
    for (const entry of entries) state.sent[entry.id] = entry.updatedAt;
    mergeEntries(stale || [], state.sent);
    writeState(state);
  }

  const mark = syncCursor?.userId === userId ? syncCursor.mark : null;
  if (mark && mark === state.mark) return;
  for (let more = true; more;) {
    const { entries, serverTime } = await request(`/api/journal?kind=body,mood&since=${state.since}&limit=${PULL_SIZE}`);
    mergeEntries(entries, state.sent);
    more = entries.length === PULL_SIZE && serverTime !== state.since;
    state.since = serverTime;
    writeState(state);
  }
  writeState({ ...state, mark });
}

let running: Promise<void> | null = null;
let again = false;

/** Sube y baja el peso y el ánimo. Si falla (sin red, sin almacenamiento…) no pasa nada: se intenta la próxima vez. */
export function syncJournal(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = run().catch(() => undefined).then(() => {
    running = null;
    if (!again) return;
    again = false;
    return syncJournal();
  });
  return running;
}

/** Sincroniza ahora, cada vez que se apunta o se borra algo y detrás de cada sincronización. Devuelve cómo dejar de hacerlo. */
export function startJournalSync(): () => void {
  const onChange = () => { if (!writing) void syncJournal(); };
  const events = ['mood-entry-saved', BODY_METRICS_EVENT, 'online'];
  for (const event of events) window.addEventListener(event, onChange);
  const stopWatching = useAppStore.subscribe((now, before) => { if (now.lastSyncedAt !== before.lastSyncedAt) void syncJournal(); });
  void syncJournal();
  return () => {
    stopWatching();
    for (const event of events) window.removeEventListener(event, onChange);
  };
}
