import type { AlertDef, CustomList, SmartFilter, TaskItem } from '../models/Task';
import { isGymList } from './specialLists';

const DAY_MIN = 1440;

export function alertDaysLabel(days: number): string {
  if (days === 0) return 'El mismo día';
  if (days === 7) return 'Una semana antes';
  if (days === 30) return 'Un mes antes';
  return days === 1 ? 'El día antes' : `${days} días antes`;
}

/** Aplica a un recordatorio nuevo lo que su lista tenga por defecto. Lo que ya trae escrito siempre gana. */
export function withListDefaults(task: Partial<TaskItem>, lists: CustomList[]): Partial<TaskItem> {
  // Las subtareas siguen a su tarea, y lo que llega con fecha de otro momento (copias, siembras) no es nuevo.
  if (!task.categoryId || task.parentId || (task.updated_at && new Date(task.updated_at).getTime() === 0)) return task;
  const list = lists.find((l) => l.id === task.categoryId);
  if (!list) return task;
  const next = { ...task };
  if (list.defaultToday && !next.dueDate && !next.cycle_id) next.dueDate = new Date().toISOString();
  if (list.defaultAlertDays !== undefined && next.dueDate && !next.alerts?.length) {
    const alert: AlertDef = {
      id: crypto.randomUUID(), type: 'before', offsetMinutes: list.defaultAlertDays * DAY_MIN, label: alertDaysLabel(list.defaultAlertDays),
    };
    next.alerts = [alert];
  }
  if (list.defaultRestSeconds && !next.isRest && next.restDuration === undefined && isGymList(list.id, list)) {
    next.restDuration = list.defaultRestSeconds;
  }
  return next;
}

// ── Etiquetas ────────────────────────────────────────────────────────────────

/** «#Casa» y «casa» son la misma etiqueta. */
export const normalizeTag = (tag: string): string => tag.trim().replace(/^#+/, '').toLowerCase();

export function parseTags(text: string): string[] {
  return Array.from(new Set(text.split(/[\s,]+/).map(normalizeTag).filter(Boolean)));
}

/** Etiquetas en uso, de la más a la menos usada. */
export function collectTags(tasks: Record<string, TaskItem>): { tag: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const task of Object.values(tasks)) {
    if (task.deleted_at || !task.tags?.length) continue;
    for (const tag of task.tags) counts.set(tag, (counts.get(tag) ?? 0) + (task.status === 'completed' ? 0 : 1));
  }
  return Array.from(counts, ([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'es'));
}

// ── Listas inteligentes propias ──────────────────────────────────────────────

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

export function matchesSmartFilter(task: TaskItem, filter: SmartFilter, now: Date = new Date()): boolean {
  const checks: boolean[] = [];
  if (filter.tags?.length) checks.push(filter.tags.some((tag) => task.tags?.includes(tag)));
  if (filter.listIds?.length) checks.push(filter.listIds.includes(task.categoryId || 'inbox'));
  if (filter.priority) checks.push(filter.priority === 'high' ? task.priority === 'high' : Boolean(task.priority && task.priority !== 'none'));
  if (filter.flagged) checks.push(Boolean(task.flagged));
  if (filter.date) {
    const due = task.dueDate ? startOfDay(new Date(task.dueDate)) : NaN;
    const today = startOfDay(now);
    const weekEnd = startOfDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7));
    checks.push(
      filter.date === 'none' ? Number.isNaN(due)
        : filter.date === 'any' ? !Number.isNaN(due)
          : filter.date === 'today' ? due === today
            : filter.date === 'overdue' ? due < today
              : due >= today && due < weekEnd,
    );
  }
  if (!checks.length) return false; // sin condiciones no reúne nada, en vez de reunirlo todo
  return filter.match === 'any' ? checks.some(Boolean) : checks.every(Boolean);
}

// ── Compra ───────────────────────────────────────────────────────────────────

/** Lo gastado este mes: precio × cantidad de cada vez que se marcó como comprado. */
export function spentThisMonth(tasks: TaskItem[], now: Date = new Date()): number {
  const from = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const to = new Date(now.getFullYear(), now.getMonth() + 1, 1).getTime();
  let total = 0;
  for (const task of tasks) {
    const price = Number(task.price) || 0;
    if (!price || task.deleted_at) continue;
    const times = new Set(task.completionHistory ?? []);
    if (!times.size && task.status === 'completed' && task.completed_at) times.add(new Date(task.completed_at).getTime());
    for (const at of times) if (at >= from && at < to) total += price * (task.quantity || 1);
  }
  return total;
}

/** Lo que se escribe estando en una etiqueta o en una lista inteligente debe quedarse a la vista en ella. */
export function smartViewDefaults(view: string, lists: CustomList[]): Partial<TaskItem> | null {
  if (view.startsWith('smart_tag_')) return { tags: [view.slice('smart_tag_'.length)] };
  const filter = lists.find((l) => l.smartFilter && view === `list_${l.id}`)?.smartFilter;
  if (!filter) return null;
  return {
    ...(filter.listIds?.[0] && filter.listIds[0] !== 'inbox' ? { categoryId: filter.listIds[0] } : {}),
    ...(filter.tags ? { tags: [filter.tags[0]] } : {}),
    ...(filter.date === 'today' || filter.date === 'week' || filter.date === 'any' ? { dueDate: new Date().toISOString() } : {}),
    ...(filter.priority ? { priority: 'high' as const } : {}),
    ...(filter.flagged ? { flagged: true } : {}),
  };
}

/** «Llamar a Ana #trabajo» → «Llamar a Ana». */
export const withoutTags = (title: string): string => title.replace(/(^|\s)#(?!\d+(?:\s|$))[\p{L}\p{N}_-]+/gu, '$1').replace(/\s{2,}/g, ' ').trim();

/** Días de esta semana (lunes a domingo) en los que se marcó algún ejercicio. */
export function trainedDays(tasks: TaskItem[], now: Date = new Date()): boolean[] {
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
  const days = Array.from({ length: 7 }, (_, i) => new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i).toDateString());
  const done = new Set(tasks.flatMap((t) => (t.deleted_at || t.isRest ? [] : (t.completionHistory ?? []).map((at) => new Date(at).toDateString()))));
  return days.map((day) => done.has(day));
}
