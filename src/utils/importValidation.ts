import { z } from 'zod';
import type { CustomCycle, CustomExercise, CustomList, ListSection, TaskItem } from '../models/Task';

export interface ValidatedImport {
  tasks: TaskItem[];
  cycles: CustomCycle[];
  lists: CustomList[];
  listSections: ListSection[];
  customExercises?: CustomExercise[];
}

// Import is an untrusted boundary. Validate the entire batch before any store write,
// and strip unknown fields rather than copying arbitrary objects into persisted state.
const id = z.string().min(1).max(200).refine(value => !['__proto__', 'constructor', 'prototype'].includes(value));
const optional = <T extends z.ZodType>(schema: T) => z.preprocess(value => (value === null || value === '') ? undefined : value, schema.optional());
const text = optional(z.string());
const reference = z.preprocess(value => (value === null || value === undefined || value === '') ? undefined : value, id.optional());
const numericValue = (schema: z.ZodNumber) => z.preprocess(value => {
  if (value === null || value === '') return undefined;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return undefined;
    const parsed = Number(trimmed);
    if (Number.isFinite(parsed)) return parsed;
  }
  return value;
}, schema);
const number = optional(numericValue(z.number().finite()));
const nonnegative = optional(numericValue(z.number().finite().nonnegative()));
const flag = optional(z.boolean());
const date = z.preprocess(value => {
  if (value === null || value === undefined || value === '') return undefined;
  if (typeof value === 'number' && Number.isFinite(value)) {
    return new Date(value).toISOString();
  }
  if (value instanceof Date && !isNaN(value.getTime())) {
    return value.toISOString();
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return undefined;
    const time = new Date(trimmed).getTime();
    if (Number.isFinite(time)) return trimmed;
  }
  return value;
}, z.string().refine(value => value.length > 0 && Number.isFinite(new Date(value).getTime()), 'Fecha inválida').optional());
const timestamp = date;
const historyArray = z.preprocess(value => {
  if (value === null || value === undefined || value === '') return undefined;
  if (!Array.isArray(value)) return value;
  return value
    .map(item => {
      if (typeof item === 'number' && Number.isFinite(item) && item >= 0) return item;
      if (typeof item === 'string') {
        const num = Number(item);
        if (Number.isFinite(num) && num >= 0) return num;
        const dt = new Date(item).getTime();
        if (Number.isFinite(dt) && dt >= 0) return dt;
      }
      return null;
    })
    .filter((item): item is number => item !== null);
}, optional(z.array(z.number().finite().nonnegative())));
const syncFields = {
  created_at: timestamp, updated_at: timestamp, deleted_at: timestamp,
  version: optional(z.number().int().nonnegative()), _is_dirty: flag,
};
const alertTime = z.preprocess(value => {
  if (value === null || value === undefined || value === '') return undefined;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    const singleHourMatch = /^(\d):([0-5]\d)$/.exec(trimmed);
    if (singleHourMatch) return `0${singleHourMatch[1]}:${singleHourMatch[2]}`;
    return trimmed;
  }
  return value;
}, optional(z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/)));

const alertSchema = z.object({
  id: z.preprocess(value => (value === null || value === undefined || value === '') ? crypto.randomUUID() : value, id),
  type: z.enum(['at_time', 'before']),
  time: alertTime,
  offsetMinutes: nonnegative, label: text,
}).refine(alert => alert.type === 'at_time' ? !!alert.time : alert.offsetMinutes !== undefined, 'Alerta incompleta');
const taskTitle = z.preprocess(val => {
  if (val === undefined || val === null || val === '') return '(Sin título)';
  if (typeof val === 'string' && val.trim() === '') return '(Sin título)';
  return val;
}, z.string().trim().min(1, 'El título no puede estar vacío'));

const priority = z.preprocess(val => {
  if (val === 0 || val === '0') return 'none';
  if (val === 1 || val === '1') return 'low';
  if (val === 2 || val === '2') return 'medium';
  if (val === 3 || val === '3') return 'high';
  if (val === null || val === undefined || val === '') return undefined;
  return val;
}, optional(z.enum(['none', 'low', 'medium', 'high'])));

const taskSchema = z.object({
  id: id.optional(), user_id: text,
  title: taskTitle,
  type: z.preprocess(v => (v === null || v === undefined || v === '') ? undefined : v, z.enum(['task', 'log']).default('task')),
  status: z.preprocess(v => (v === null || v === undefined || v === '') ? undefined : v, z.enum(['pending', 'in_progress', 'completed']).default('pending')),
  description: text, notes: text, categoryId: reference, listId: reference,
  parentId: reference, sectionId: reference, cycle_id: reference, order: number,
  blockedBy: z.preprocess(val => Array.isArray(val) ? val.filter(item => typeof item === 'string' && item.length > 0) : val, optional(z.array(id))),
  dueDate: timestamp, completed_at: timestamp,
  alerts: optional(z.array(alertSchema)),
  completedAlerts: z.preprocess(val => Array.isArray(val) ? val.filter(item => typeof item === 'string' && item.length > 0) : val, optional(z.array(id))),
  completionHistory: historyArray,
  skipHistory: historyArray,
  goalOutcome: optional(z.enum(['done', 'progress', 'missed', 'skipped'])),
  goalLog: optional(z.array(z.object({ id: z.string(), at: z.number().finite(), text: z.string() }))),
  consecutiveSkipCount: optional(z.number().int().nonnegative()),
  priority,
  flagged: flag, tags: optional(z.array(z.string())), url: text, image: text, timeOfDay: optional(z.enum(['morning', 'afternoon', 'night'])),
  duration: nonnegative, disableDuration: flag, isParallel: flag, parallelDuration: nonnegative,
  targetCount: optional(z.number().int().nonnegative()), currentCount: optional(z.number().int().nonnegative()), restDuration: optional(z.number().int().nonnegative()), isRest: flag,
  weightLogs: optional(z.array(z.object({
    set: numericValue(z.number().finite()),
    weightKg: numericValue(z.number().finite()),
    reps: number,
    notes: text,
    date: text,
  }))),
  muscleGroup: optional(z.enum(['multiarticular', 'espalda', 'pecho', 'pierna', 'hombro', 'biceps', 'triceps', 'core'])),
  activeSubstitution: z.preprocess(val => (val === null ? null : val), z.object({
    originalTitle: z.string(),
    substitutedTitle: z.string(),
    substitutedExerciseId: text,
    muscleGroup: z.enum(['multiarticular', 'espalda', 'pecho', 'pierna', 'hombro', 'biceps', 'triceps', 'core']),
    substitutedAt: timestamp.or(z.string()),
    reason: text,
  }).nullable().optional()),
  exerciseExecutionLogs: optional(z.array(z.object({
    id: z.string(),
    date: z.string(),
    plannedExercise: z.string(),
    performedExercise: z.string(),
    performedExerciseId: text,
    muscleGroup: z.enum(['multiarticular', 'espalda', 'pecho', 'pierna', 'hombro', 'biceps', 'triceps', 'core']),
    wasSubstituted: z.boolean(),
    setsCompleted: z.number().finite().nonnegative(),
    volumeKg: nonnegative,
  }))),
  isEssential: flag,
  isDetailed: flag, price: nonnegative, quantity: nonnegative, brand: text,
  location: optional(z.object({
    lat: z.number().finite().min(-90).max(90), lng: z.number().finite().min(-180).max(180),
    radius: z.number().finite().nonnegative(), address: z.string(),
  })),
  locationName: text, people: optional(z.array(z.string())),
  expirationType: optional(z.enum(['card', 'subscription', 'other'])), issuerMask: text,
  calendarSync: flag, autoRollover: flag, subscriptionPeriod: optional(z.enum(['monthly', 'yearly'])), managementUrl: text, vibe: text,
  executionHistory: historyArray,
  suggestedDuration: nonnegative, postponeCount: nonnegative,
  mediaType: optional(z.enum(['series', 'movie', 'book', 'music', 'podcast', 'other'])),
  mediaStatus: optional(z.enum(['want_to_watch', 'in_progress', 'completed', 'dropped', 'favorite'])),
  mediaRating: optional(z.number().min(0).max(5)), mediaPlatform: text, mediaSeasonEpisode: text,
  mediaNotes: text, mediaRecommendedBy: text, googleCalendarUrl: text, gmailQuery: text, gmailThreadId: text, notionPageUrl: text,
  ...syncFields,
});
const cycleSchema = z.object({
  id, name: z.string().trim().min(1), daysValue: z.number().finite().positive(),
  isPinned: z.boolean().default(false), icon: z.string().default('sparkles'),
  color: text, recurrence_rule: text, ...syncFields,
});
const listSchema = z.object({
  id, name: z.string().trim().min(1),
  color: z.preprocess(val => (typeof val === 'string' && val.trim() ? val : '#007aff'), z.string()),
  parentId: reference, icon: text,
  isFinancial: flag, showCompleted: flag, showRestPeriods: flag, activeGymDaySectionId: text, activeGymDaySetAt: number, activeRoutineSplit: text,
  guidedBreaks: flag, breakSeconds: number, isPinned: flag, isFolder: flag,
  listType: optional(z.enum(['shopping', 'gym', 'routines', 'simple', 'events', 'goals', 'caducidades', 'que_he_hecho', 'library'])),
  autoEstimateDuration: flag,
  smartFilter: optional(z.object({
    tags: optional(z.array(z.string())), listIds: optional(z.array(z.string())),
    date: optional(z.enum(['overdue', 'today', 'week', 'any', 'none'])), priority: optional(z.enum(['high', 'any'])),
    flagged: flag, match: optional(z.enum(['all', 'any'])),
  })),
  layout: optional(z.enum(['list', 'columns'])), groupBy: optional(z.enum(['sections', 'aisles'])),
  monthlyBudget: nonnegative, defaultAlertDays: nonnegative, defaultToday: flag, defaultRestSeconds: nonnegative, weeklyGoalDays: nonnegative,
  specialType: optional(z.enum(['caducidades', 'que_he_hecho'])),
  isShared: flag, order: number,
  gymViewMode: optional(z.enum(['days', 'muscle_groups'])),
  emergencyModeActive: flag,
  emergencyModeMonth: text,
  untrackedUntil: number,
  sortMode: optional(z.enum(['manual', 'dueDate', 'priority', 'title', 'title_desc', 'createdAt', 'routine'])),
  ...syncFields,
});
const sectionSchema = z.object({ id, listId: id, name: z.string().trim().min(1), parentId: reference, order: number, ...syncFields });
const customExerciseSchema = z.object({
  id,
  user_id: text,
  name: z.string().trim().min(1),
  muscleGroup: z.enum(['multiarticular', 'espalda', 'pecho', 'pierna', 'hombro', 'biceps', 'triceps', 'core']),
  isCompound: flag,
  equipment: text,
  notes: text,
  defaultSets: optional(z.number().int().positive()),
  defaultRestSec: optional(z.number().int().nonnegative()),
  ...syncFields,
});

const schemas = {
  tasks: taskSchema,
  lists: listSchema,
  cycles: cycleSchema,
  listSections: sectionSchema,
  customExercises: customExerciseSchema,
} as const;
/** Campos sin los que un registro guardado no se puede reparar (sin ellos sí se aparta). */
const essential: Record<keyof typeof schemas, string[]> = {
  tasks: ['id', 'title'],
  lists: ['id', 'name'],
  cycles: ['id', 'name', 'daysValue'],
  listSections: ['id', 'listId', 'name'],
  customExercises: ['id', 'name', 'muscleGroup'],
};

/**
 * Reparación de un registro guardado: si un campo opcional no es válido (p. ej. un valor nuevo de un menú
 * que esta versión aún no conoce), se quita ese campo en vez de apartar el registro entero.
 * Devuelve el registro (igual o sin los campos inválidos) o null si no tiene arreglo.
 */
export function repairPersistedRecord(kind: keyof typeof schemas, value: Record<string, unknown>): Record<string, unknown> | null {
  let current: Record<string, unknown> = value;
  for (let attempt = 0; attempt < 12; attempt++) {
    const result = (schemas[kind] as z.ZodType).safeParse(current);
    if (result.success) return current;
    const keys = [...new Set(result.error.issues.map(issue => String(issue.path[0] ?? '')))];
    if (keys.some(key => !key || essential[kind].includes(key))) return null;
    current = { ...current };
    keys.forEach(key => { delete current[key]; });
  }
  return null;
}

function collection<T>(value: unknown, schema: z.ZodType<T>, label: string): T[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new Error(`${label}: se esperaba una lista de elementos.`);
  const seen = new Set<string>();
  return value.map((item, index) => {
    const result = schema.safeParse(item);
    if (!result.success) {
      const issue = result.error.issues[0];
      throw new Error(`${label}, elemento ${index + 1}: campo ${issue.path.join('.') || 'elemento'} inválido. Revisa el archivo antes de importar.`);
    }
    const itemId = (result.data as { id?: string }).id;
    if (itemId && seen.has(itemId)) throw new Error(`${label}: hay identificadores duplicados.`);
    if (itemId) seen.add(itemId);
    return result.data;
  });
}

export function validateJsonImport(input: unknown): ValidatedImport {
  if (!input || typeof input !== 'object') throw new Error('La copia JSON debe contener tareas o una copia de seguridad.');
  const backup = Array.isArray(input) ? { tasks: input } : input as Record<string, unknown>;
  if (!['tasks', 'cycles', 'lists', 'listSections', 'customExercises'].some(key => Object.hasOwn(backup, key))) {
    throw new Error('El JSON no contiene tareas, listas ni frecuencias reconocibles.');
  }
  let rawTasks = backup.tasks;
  if (rawTasks && typeof rawTasks === 'object' && !Array.isArray(rawTasks)) {
    rawTasks = Object.entries(rawTasks).map(([key, value]) => {
      if (!id.safeParse(key).success || !value || typeof value !== 'object' || Array.isArray(value)) {
        throw new Error('Tareas: identificador o elemento inválido.');
      }
      const task = value as Record<string, unknown>;
      if (task.id !== undefined && task.id !== key) throw new Error('Tareas: el identificador no coincide con la clave de la copia.');
      return { ...task, id: key };
    });
  }
  const now = new Date().toISOString();
  const tasks = collection(rawTasks, taskSchema, 'Tareas').map(task => ({
    ...task, id: task.id || crypto.randomUUID(), user_id: '',
    categoryId: task.categoryId || task.listId || 'inbox',
    description: task.description ?? task.notes,
    created_at: task.created_at || now, updated_at: task.updated_at || now, version: task.version ?? 1,
    _is_dirty: true,
  })) as TaskItem[];
  return {
    tasks,
    cycles: collection(backup.cycles, cycleSchema, 'Frecuencias') as CustomCycle[],
    lists: collection(backup.lists, listSchema, 'Listas') as CustomList[],
    listSections: collection(backup.listSections, sectionSchema, 'Secciones') as ListSection[],
    ...(Array.isArray(backup.customExercises)
      ? { customExercises: collection(backup.customExercises, customExerciseSchema, 'Ejercicios personalizados') as CustomExercise[] }
      : {}),
  };
}
