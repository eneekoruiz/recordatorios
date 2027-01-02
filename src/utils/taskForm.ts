import type { AlertDef, TaskItem, TaskWeightLog } from '../models/Task';
import { dueTime, withTime } from './dueTime';
import { validDateOrNull } from './inputGuards';
import { withoutTags } from './listOptions';
import { parseNaturalLanguage } from './nlp';
import { isCaducidadesList, isLifeLibraryList } from './specialLists';
import { isTaskDurationDisabled } from './taskDuration';

export type Priority = NonNullable<TaskItem['priority']>;

/** Lo que se edita en la hoja de un recordatorio. Las cadenas vacías son «sin poner». */
export interface TaskForm {
  title: string;
  /** Escrito en esta apertura: solo entonces se interpreta («mañana a las 10»). */
  titleEdited: boolean;
  /** Lo último que se leyó del título, para quitarlo si se borra del texto. */
  read: { dueDate?: Date; priority?: Priority; cycleId?: string; price?: number };
  notes: string;
  type: 'task' | 'log';
  categoryId: string;
  sectionId?: string;
  cycleId?: string;
  recurrencePattern?: import('../../shared/recurrence').RecurrencePattern;
  dueDate?: Date;
  calendarSync: boolean;
  alerts: AlertDef[];
  timeOfDay?: TaskItem['timeOfDay'];
  priority: Priority;
  flagged: boolean;
  tags: string[];
  people: string[];
  vibe?: string;
  url: string;
  image: string;
  blockedBy: string[];
  locationName: string;
  location?: TaskItem['location'];
  /** Minutos; 0 = no cuenta en la rutina; sin valor = la que calcule la app. */
  duration?: number;
  isParallel: boolean;
  parallelDuration?: number;
  targetCount?: number;
  restDuration?: number;
  weightLogs?: TaskWeightLog[];
  price?: number;
  quantity: number;
  brand: string;
  expirationType?: TaskItem['expirationType'];
  issuerMask: string;
  autoRollover: boolean;
  subscriptionPeriod: 'monthly' | 'yearly';
  managementUrl: string;
  mediaType?: TaskItem['mediaType'];
  mediaStatus?: TaskItem['mediaStatus'];
  mediaRating?: number;
  mediaPlatform: string;
  mediaSeasonEpisode: string;
  mediaNotes: string;
  mediaRecommendedBy: string;
}

const FROM_TITLE = 'alert_title_';
export const alertAt = (time: string): AlertDef => ({ id: `alert_${crypto.randomUUID()}`, type: 'at_time', time });
export const alertBefore = (offsetMinutes: number, label: string): AlertDef => ({ id: `alert_${crypto.randomUUID()}`, type: 'before', offsetMinutes, label });
export const clockTimes = (alerts: AlertDef[]) => alerts.filter((a) => a.type === 'at_time' && a.time);

export function blankForm({ listId = 'inbox', sectionId, focus, now = new Date() }: { listId?: string; sectionId?: string; focus?: string; now?: Date } = {}): TaskForm {
  const expires = isCaducidadesList(listId);
  const library = isLifeLibraryList(listId);
  return {
    title: '', titleEdited: false, read: {}, notes: '', type: 'task',
    categoryId: listId, sectionId,
    dueDate: expires || focus === 'date' ? withTime(now) : undefined,
    calendarSync: false, alerts: [], priority: 'none', flagged: false, tags: [], people: [], url: '', image: '', blockedBy: [],
    locationName: '', isParallel: false, quantity: 1, brand: '',
    expirationType: expires ? (sectionId?.includes('suscrip') ? 'subscription' : 'card') : undefined,
    issuerMask: '', autoRollover: true, subscriptionPeriod: 'monthly', managementUrl: '',
    mediaType: library ? 'movie' : undefined, mediaStatus: library ? 'want_to_watch' : undefined,
    mediaPlatform: '', mediaSeasonEpisode: '', mediaNotes: '', mediaRecommendedBy: '',
  };
}

export function formFromTask(task: TaskItem): TaskForm {
  const base = blankForm({ listId: task.categoryId, sectionId: task.sectionId });
  const at = dueTime(task);
  const alerts = [...(task.alerts ?? [])];
  // Una fecha con hora y sin aviso no sonaba: al editarla, la hora aparece y avisa.
  if (at && !clockTimes(alerts).length) alerts.push(alertAt(at));
  return {
    ...base,
    title: task.title ?? '', notes: task.description ?? '', type: task.type ?? 'task',
    cycleId: task.cycle_id || undefined, recurrencePattern: task.recurrencePattern, dueDate: validDateOrNull(task.dueDate) ?? undefined, calendarSync: Boolean(task.calendarSync), alerts, timeOfDay: task.timeOfDay,
    priority: task.priority ?? 'none', flagged: Boolean(task.flagged), tags: task.tags ?? [], people: task.people ?? [], vibe: task.vibe,
    url: task.url ?? '', image: task.image ?? '', blockedBy: task.blockedBy ?? [],
    locationName: task.locationName ?? '', location: task.location,
    duration: isTaskDurationDisabled(task) ? 0 : task.duration, isParallel: Boolean(task.isParallel), parallelDuration: task.parallelDuration,
    targetCount: task.targetCount, restDuration: task.restDuration,
    price: task.price, quantity: task.quantity ?? 1, brand: task.brand ?? '',
    expirationType: task.expirationType ?? base.expirationType, issuerMask: task.issuerMask ?? '',
    autoRollover: task.autoRollover ?? true, subscriptionPeriod: task.subscriptionPeriod ?? 'monthly', managementUrl: task.managementUrl ?? '',
    mediaType: task.mediaType, mediaStatus: task.mediaStatus, mediaRating: task.mediaRating || undefined,
    mediaPlatform: task.mediaPlatform ?? '', mediaSeasonEpisode: task.mediaSeasonEpisode ?? '', mediaNotes: task.mediaNotes ?? '', mediaRecommendedBy: task.mediaRecommendedBy ?? '',
  };
}

/**
 * Al escribir el título, la fecha, la hora, la repetición, la prioridad y el precio que se entienden pasan a sus
 * filas; si esa parte se borra del texto, también se va de la fila (salvo que se haya cambiado a mano).
 */
export function withTitle(form: TaskForm, title: string): TaskForm {
  const nlp = parseNaturalLanguage(title);
  const read: TaskForm['read'] = {
    dueDate: nlp.suggestedDueDate,
    priority: nlp.suggestedPriority && nlp.suggestedPriority !== 'none' ? nlp.suggestedPriority : undefined,
    cycleId: nlp.suggestedCycleId,
    price: nlp.suggestedPrice || undefined,
  };
  const pick = <T,>(fresh: T | undefined, before: T | undefined, current: T): T | undefined => fresh ?? (current === before && before !== undefined ? undefined : current);
  const kept = form.alerts.filter((a) => !a.id.startsWith(FROM_TITLE));
  const fresh = nlp.times.filter((time) => !kept.some((a) => a.time === time)).map((time): AlertDef => ({ id: `${FROM_TITLE}${time}`, type: 'at_time', time }));
  return {
    ...form,
    title,
    titleEdited: true,
    read,
    dueDate: pick(read.dueDate, form.read.dueDate, form.dueDate),
    priority: pick(read.priority, form.read.priority, form.priority) ?? 'none',
    cycleId: pick(read.cycleId, form.read.cycleId, form.cycleId),
    price: pick(read.price, form.read.price, form.price),
    alerts: [...kept, ...fresh],
  };
}

/** Los datos listos para guardar; lo que queda sin poner va como undefined para que también se borre. */
export function taskFromForm(form: TaskForm, before?: TaskItem): Partial<TaskItem> {
  const text = (value: string) => value.trim() || undefined;
  const nlp = form.titleEdited ? parseNaturalLanguage(form.title) : null;
  const typed = form.title.trim();
  const title = nlp ? withoutTags(nlp.cleanTitle || typed) || typed : typed;
  const tags = [...new Set([...form.tags, ...(nlp?.tags ?? [])])];
  const counted = form.targetCount && form.targetCount > 1 ? Math.round(form.targetCount) : undefined;
  const price = form.price && form.price > 0 ? form.price : undefined;
  const times = clockTimes(form.alerts).map((a) => a.time!).sort();
  return {
    title: title.charAt(0).toUpperCase() + title.slice(1),
    description: text(form.notes),
    type: form.type,
    categoryId: form.categoryId,
    sectionId: form.sectionId,
    cycle_id: form.cycleId, recurrencePattern: form.recurrencePattern,
    dueDate: form.dueDate ? withTime(form.dueDate, times[0]).toISOString() : undefined,
    calendarSync: (form.dueDate && form.calendarSync) || undefined,
    alerts: form.alerts,
    timeOfDay: form.timeOfDay,
    priority: form.priority === 'none' ? undefined : form.priority,
    flagged: form.flagged || undefined,
    tags: tags.length ? tags : undefined,
    people: form.people.length ? form.people : undefined,
    vibe: form.vibe,
    url: text(form.url),
    image: text(form.image),
    blockedBy: form.blockedBy.length ? form.blockedBy : undefined,
    locationName: text(form.locationName),
    location: form.location,
    duration: form.duration,
    disableDuration: undefined, // legado: «no cuenta» se guarda solo como duration = 0
    isParallel: form.isParallel || undefined,
    parallelDuration: form.isParallel ? form.parallelDuration : undefined,
    targetCount: counted,
    currentCount: counted ? before?.currentCount ?? 0 : undefined,
    restDuration: counted ? form.restDuration ?? 90 : undefined,
    ...(form.weightLogs ? { weightLogs: form.weightLogs } : null),
    price,
    isDetailed: Boolean(price) || Boolean(before?.isDetailed),
    quantity: form.quantity,
    brand: text(form.brand),
    expirationType: form.expirationType ?? (isCaducidadesList(form.categoryId) ? (form.sectionId?.includes('suscrip') ? 'subscription' : 'card') : undefined),
    issuerMask: text(form.issuerMask),
    autoRollover: form.expirationType === 'subscription' ? form.autoRollover : undefined,
    subscriptionPeriod: form.expirationType === 'subscription' ? form.subscriptionPeriod : undefined,
    managementUrl: text(form.managementUrl),
    mediaType: form.mediaType,
    mediaStatus: form.mediaStatus,
    mediaRating: form.mediaRating,
    mediaPlatform: text(form.mediaPlatform),
    mediaSeasonEpisode: text(form.mediaSeasonEpisode),
    mediaNotes: text(form.mediaNotes),
    mediaRecommendedBy: text(form.mediaRecommendedBy),
  };
}
