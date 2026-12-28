import type { CustomList, ListSection, TaskItem, TaskWeightLog } from '../models/Task';
import { isGymTask } from './specialLists';
import { normalizeExerciseName, exerciseMatchScore, EXERCISE_MATCH_THRESHOLD } from '../../shared/exerciseMatch.js';

/**
 * Registro de un entreno contado en lenguaje natural («he hecho sentadilla en jaca con 40, 60 y
 * 65 kg, luego press horizontal con 40, 45 y 50…»). La IA lo convierte en `WorkoutLog` y esta
 * utilidad lo aplica: cada serie se apunta en el ejercicio de la rutina que corresponda, aunque
 * sea de otro día (un entreno mezclado es normal), y lo que no está en ninguna rutina se guarda
 * como ejercicio suelto ya hecho, para que quede en el historial sin sumar pendientes.
 */

export interface WorkoutSet {
  weightKg?: number;
  reps?: number;
}

export interface WorkoutEntry {
  /** Nombre del ejercicio tal como lo entendió la IA. */
  exercise: string;
  /** Ejercicio de la rutina que encaja, si la IA lo identificó. */
  taskId?: string;
  sets: WorkoutSet[];
  notes?: string;
  selected?: boolean;
}

export interface WorkoutLog {
  /** Día del entreno (ISO). Por defecto, hoy. */
  date?: string;
  entries: WorkoutEntry[];
}

export interface WorkoutLogResult {
  exercise: string;
  taskId: string;
  title: string;
  sets: number;
  created: boolean;
}

export const DONE_LIST_ID = 'que_he_hecho';

export { normalizeExerciseName, exerciseMatchScore };

const lastLogTime = (t: TaskItem) =>
  Math.max(0, ...(t.weightLogs || []).map(l => (l.date ? new Date(l.date).getTime() : 0)));

/** Ejercicios de gimnasio (sin descansos ni borrados), uno por título: si un mismo ejercicio está
 *  en varios días, gana el que se usó más recientemente. */
export function gymExercises(tasks: Record<string, TaskItem> | TaskItem[], lists: CustomList[]): TaskItem[] {
  const arr = Array.isArray(tasks) ? tasks : Object.values(tasks);
  const byTitle = new Map<string, TaskItem>();
  for (const t of arr) {
    if (!t || t.deleted_at || t.isRest || !isGymTask(t, lists)) continue;
    const k = normalizeExerciseName(t.title);
    const prev = byTitle.get(k);
    if (!prev || lastLogTime(t) > lastLogTime(prev)) byTitle.set(k, t);
  }
  return [...byTitle.values()];
}

export function findGymTask(
  entry: Pick<WorkoutEntry, 'exercise' | 'taskId'>,
  tasks: Record<string, TaskItem>,
  lists: CustomList[]
): TaskItem | undefined {
  const direct = entry.taskId ? tasks[entry.taskId] : undefined;
  if (direct && !direct.deleted_at && isGymTask(direct, lists)) return direct;
  let best: TaskItem | undefined;
  let bestScore = 0;
  for (const t of gymExercises(tasks, lists)) {
    const s = exerciseMatchScore(entry.exercise, t.title);
    if (s > bestScore) { best = t; bestScore = s; }
  }
  return bestScore >= EXERCISE_MATCH_THRESHOLD ? best : undefined;
}

export interface WorkoutStore {
  tasks: Record<string, TaskItem>;
  lists: CustomList[];
  listSections: ListSection[];
  toggleTask: (id: string, forceReverse?: boolean, customTimestamp?: number | Date, bypassBlockers?: boolean) => void;
  updateTask: (id: string, updates: Partial<TaskItem>) => void;
  addTask: (task: Partial<TaskItem>) => void;
  isDoneInPeriod: (task: TaskItem, date: Date) => boolean;
}

const sameDay = (iso: string | undefined, d: Date) => Boolean(iso) && new Date(iso!).toDateString() === d.toDateString();

const cleanSets = (sets: WorkoutSet[] | undefined): WorkoutSet[] =>
  (sets || []).map(s => ({
    weightKg: typeof s?.weightKg === 'number' && Number.isFinite(s.weightKg) && s.weightKg >= 0 ? Math.round(s.weightKg * 10) / 10 : undefined,
    reps: typeof s?.reps === 'number' && Number.isFinite(s.reps) && s.reps > 0 ? Math.round(s.reps) : undefined,
  }));

/**
 * Aplica el entreno. `getStore` se vuelve a leer en cada paso porque cada acción del store cambia
 * las tareas (contadores, historial…).
 */
export function applyWorkoutLog(log: WorkoutLog, getStore: () => WorkoutStore): WorkoutLogResult[] {
  const when = log.date && !Number.isNaN(new Date(log.date).getTime()) ? new Date(log.date) : new Date();
  const results: WorkoutLogResult[] = [];

  for (const entry of log.entries || []) {
    if (entry.selected === false || !entry.exercise?.trim()) continue;
    const sets = cleanSets(entry.sets);
    const store = getStore();
    const task = findGymTask(entry, store.tasks, store.lists);

    if (!task) {
      // No está en ninguna rutina: se apunta como hecho en «Qué he hecho» (diario de lo hecho), con
      // sus series, en vez de crear un ejercicio de rutina que volvería cada semana como pendiente.
      const id = `done_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
      const name = entry.exercise.trim().replace(/^./, c => c.toUpperCase());
      const logs: TaskWeightLog[] = sets
        .map((st, i) => ({ st, i }))
        .filter(({ st }) => st.weightKg !== undefined || st.reps !== undefined)
        .map(({ st, i }) => ({ set: i + 1, weightKg: st.weightKg ?? 0, ...(st.reps ? { reps: st.reps } : {}), date: when.toISOString() }));
      store.addTask({
        id,
        title: `Gimnasio · ${name}`,
        categoryId: DONE_LIST_ID,
        status: 'completed',
        completed_at: when.toISOString(),
        completionHistory: [when.getTime()],
        weightLogs: logs,
        description: [describeSets(sets), entry.notes].filter(Boolean).join(' · '),
      });
      results.push({ exercise: entry.exercise, taskId: id, title: name, sets: sets.length, created: true });
      continue;
    }

    const id = task.id;
    const todaysSets = (task.weightLogs || []).filter(l => sameDay(l.date, when)).map(l => l.set);
    let nextSet = todaysSets.length ? Math.max(...todaysSets) + 1 : 1;
    const newLogs: TaskWeightLog[] = [];

    const rounds = Math.max(1, sets.length);
    for (let i = 0; i < rounds; i++) {
      const fresh = getStore();
      const current = fresh.tasks[id];
      // Rutina: cada serie avanza el contador de series del periodo, como al marcarla en la sesión.
      if (current && !fresh.isDoneInPeriod(current, when)) fresh.toggleTask(id, false, when, true);
      const s = sets[i];
      if (s && (s.weightKg !== undefined || s.reps !== undefined)) {
        newLogs.push({ set: nextSet, weightKg: s.weightKg ?? 0, ...(s.reps ? { reps: s.reps } : {}), date: when.toISOString() });
      }
      nextSet++;
    }

    const after = getStore().tasks[id];
    const updates: Partial<TaskItem> = {};
    if (newLogs.length) updates.weightLogs = [...(after?.weightLogs || []), ...newLogs];
    if (entry.notes) {
      const prev = after?.description || '';
      const stamp = `${when.toLocaleDateString('es-ES')}: ${entry.notes}`;
      if (!prev.includes(stamp)) updates.description = prev ? `${prev}\n${stamp}` : stamp;
    }
    if (Object.keys(updates).length) getStore().updateTask(id, updates);

    results.push({ exercise: entry.exercise, taskId: id, title: task.title, sets: sets.length, created: false });
  }
  return results;
}

/** Resumen legible de un entreno: «Sentadilla en jaca: 40 · 60 · 65 kg». */
export function describeSets(sets: WorkoutSet[]): string {
  const clean = cleanSets(sets);
  if (clean.length === 0) return 'sin series apuntadas';
  const allSameReps = clean.every(s => s.reps === clean[0].reps);
  // Todas iguales: «3 × 8 con 60 kg», como se dice.
  if (clean.length > 1 && allSameReps && clean[0].reps && clean.every(s => s.weightKg === clean[0].weightKg)) {
    return `${clean.length} × ${clean[0].reps}${clean[0].weightKg !== undefined ? ` con ${String(clean[0].weightKg).replace('.', ',')} kg` : ''}`;
  }
  const kg = clean.map(s => (s.weightKg !== undefined ? String(s.weightKg).replace('.', ',') : '?')).join(' · ');
  const hasKg = clean.some(s => s.weightKg !== undefined);
  const reps = clean.some(s => s.reps)
    ? allSameReps ? ` × ${clean[0].reps} reps` : ` (${clean.map(s => s.reps ?? '?').join('/')} reps)`
    : '';
  return `${clean.length} ${clean.length === 1 ? 'serie' : 'series'}${hasKg ? `: ${kg} kg` : ''}${reps}`;
}
