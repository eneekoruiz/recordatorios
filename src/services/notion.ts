import type { TaskItem } from '../models/Task';
import { apiUrl } from '../sync/syncManager';
import { dueTime } from '../utils/dueTime';

export interface NotionTable { source: string; name: string; url: string }

/** Lo que dice una fila de la tabla. */
export interface NotionRow {
  title: string;
  done: boolean;
  date: string | null;
  priority: string | null;
  list: string;
  notes: string;
  link: string;
}
interface FoundRow extends NotionRow { page: string; byHand: boolean; editedAt: string }

/** El servidor admite pocas filas por petición; así también se ve cómo avanza. */
const BATCH = 10;
const PRIORITY = { high: 'Alta', medium: 'Media', low: 'Baja', none: null };
const pad = (n: number) => String(n).padStart(2, '0');

/** «2026-12-28», o con la hora y el huso de aquí si el recordatorio tiene hora. */
export function notionDate(task: Partial<TaskItem>): string | null {
  const date = task.dueDate ? new Date(task.dueDate) : null;
  if (!date || Number.isNaN(date.getTime())) return null;
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  const time = dueTime(task);
  if (!time) return day;
  const [hours, minutes] = time.split(':').map(Number);
  const offset = -new Date(date.getFullYear(), date.getMonth(), date.getDate(), hours, minutes).getTimezoneOffset();
  const size = Math.abs(offset);
  return `${day}T${pad(hours)}:${pad(minutes)}:00${offset < 0 ? '-' : '+'}${pad(Math.floor(size / 60))}:${pad(size % 60)}`;
}

export function notionRow(task: TaskItem, list: string, done: boolean, origin = window.location.origin): NotionRow {
  return {
    title: task.title.trim().slice(0, 2000),
    done,
    date: notionDate(task),
    priority: PRIORITY[task.priority ?? 'none'],
    list: list.replace(/,/g, ' ').slice(0, 100),
    notes: (task.description ?? '').slice(0, 2000),
    link: `${origin}/?task=${encodeURIComponent(task.id)}`,
  };
}

/** El recordatorio que hay detrás de una fila, según su enlace. */
export function taskIdOf(link: string): string | null {
  try { return new URL(link).searchParams.get('task'); } catch { return null; }
}

/** Con hora se compara el instante, porque Notion la devuelve escrita de otra forma. */
const moment = (date: string | null) => (date?.includes('T') ? new Date(date).getTime() : date);
const same = (a: NotionRow, b: NotionRow) =>
  a.title === b.title && a.done === b.done && a.priority === b.priority && a.list === b.list && a.notes === b.notes && a.link === b.link && moment(a.date) === moment(b.date);

async function ask<T>(path: string, body: object, token: string | null, signal: AbortSignal): Promise<T> {
  let response: Response;
  try {
    response = await fetch(apiUrl(`/api/notion/${path}`), {
      method: 'POST', signal, body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new Error('No se pudo contactar con Notion. Revisa tu conexión.');
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error || 'No se pudo contactar con Notion. Inténtalo dentro de un momento.');
  return data as T;
}

/** Comprueba la clave y deja preparada la tabla (la crea si el enlace es de una página). */
export const connectNotion = (key: string, link: string, token: string | null, signal: AbortSignal) =>
  ask<NotionTable>('connect', { key, link }, token, signal);

export interface NotionSync {
  key: string;
  source: string;
  token: string | null;
  signal: AbortSignal;
  /** Lo que hay que llevar, por identificador. Se lee después de marcar lo que venga marcado de Notion. */
  read: () => Map<string, NotionRow>;
  /** Los que aquí ya no existen: su fila sobra. */
  deleted: () => Iterable<string>;
  onTicked: (id: string, when: Date) => void;
  onProgress: (sent: number, total: number) => void;
}

/** Pone la tabla al día: solo manda lo que ha cambiado y trae lo que se ha marcado allí a mano. */
export async function syncWithNotion({ key, source, token, signal, read, deleted, onTicked, onProgress }: NotionSync) {
  const { rows } = await ask<{ rows: FoundRow[] }>('rows', { key, source }, token, signal);
  const rowOf = new Map<string, FoundRow>();
  for (const row of rows) {
    const id = taskIdOf(row.link);
    if (id) rowOf.set(id, row);
  }

  const ticked = new Set<string>();
  for (const [id, { done }] of read()) {
    const row = rowOf.get(id);
    if (done || !row?.done || !row.byHand) continue;
    ticked.add(id);
    onTicked(id, new Date(row.editedAt));
  }

  // Lo marcado a mano se reescribe aunque no cambie: así la próxima vez no parece recién marcado.
  const put = [...read()].flatMap(([id, row]) => {
    const found = rowOf.get(id);
    return row.title && (!found || ticked.has(id) || !same(row, found)) ? [{ ...row, page: found?.page }] : [];
  });
  const remove = [...deleted()].flatMap((id) => rowOf.get(id)?.page ?? []);
  const work = [...put.map((row) => ({ put: [row], remove: [] as string[] })), ...remove.map((page) => ({ put: [], remove: [page] }))];
  for (let sent = 0; sent < work.length; sent += BATCH) {
    onProgress(sent, work.length);
    const batch = work.slice(sent, sent + BATCH);
    await ask('send', { key, source, put: batch.flatMap((one) => one.put), remove: batch.flatMap((one) => one.remove) }, token, signal);
  }
  return { sent: work.length, ticked: ticked.size };
}
