import type { CustomCycle, CustomList, ListSection, TaskItem } from '../models/Task';
import { isTaskCompleted } from '../store/useAppStore';
import { isCompletedInCurrentPeriod } from '../services/TaskService';
import { getRoutinePeriod } from './routineAnalytics';
import { getEffectiveCycleId } from './sectionRoutine';

export type EmergencyMotivationStage = 0 | 1 | 2 | 3 | 4 | 5;

export interface EmergencyPromptState {
  monthKey: string;
  dismissedStage: number;
  lastPromptDate?: string;
}

export interface EmergencyEvaluation {
  stage: EmergencyMotivationStage;
  shouldShowPopup: boolean;
  monthKey: string;
  daysLeftInMonth: number;
  daysIntoMonth: number;
  daysSinceLastActivity: number | null;
  title: string;
  message: string;
  ctaLabel: string;
  monthlyTasks: TaskItem[];
  pendingMonthly: TaskItem[];
  completedMonthly: TaskItem[];
  essentialTasks: TaskItem[];
  pendingEssentials: TaskItem[];
  completedEssentials: TaskItem[];
}

export function getMonthKey(date: Date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

export function getEffectiveEvaluationNow(): Date {
  if (typeof window !== 'undefined' && (window as any).__E2E_NOW__) {
    const parsed = new Date((window as any).__E2E_NOW__);
    if (!isNaN(parsed.getTime())) return parsed;
  }
  return new Date();
}

export function getMonthlyTasksForList(
  tasks: TaskItem[],
  listId: string,
  listSections: ListSection[] = [],
  lists: CustomList[] = []
): TaskItem[] {
  return tasks.filter((t) => {
    if (t.deleted_at || t.isRest) return false;
    const catId = t.categoryId || (t as any).category_id || 'inbox';
    if (catId !== listId) return false;
    return getEffectiveCycleId(t, listSections, lists) === 'cycle_month';
  });
}

const ESSENTIAL_CLEANING_PATTERNS = [
  /lavadora|colada|ropa/i,
  /s[aá]bana|cama/i,
  /ba[ñn]o|inodoro|ducha|lavabo/i,
  /cocina|nevera|basura|fregar|suelo|aspirar/i,
];

/**
 * Devuelve las tareas mínimas imprescindibles del mes (si el usuario marcó `isEssential`,
 * usa exactamente esas; si no, selecciona hasta 4 esenciales representativas).
 */
export function getEssentialTasksForList(monthlyTasks: TaskItem[], limit = 4): TaskItem[] {
  if (monthlyTasks.length === 0) return [];
  const explicitlyMarked = monthlyTasks.filter((t) => t.isEssential === true);
  if (explicitlyMarked.length > 0) return explicitlyMarked;

  const picked: TaskItem[] = [];
  const pickedIds = new Set<string>();

  for (const pattern of ESSENTIAL_CLEANING_PATTERNS) {
    if (picked.length >= limit) break;
    const match = monthlyTasks.find((t) => !pickedIds.has(t.id) && pattern.test(t.title || ''));
    if (match) {
      picked.push(match);
      pickedIds.add(match.id);
    }
  }

  if (picked.length < limit) {
    const rest = [...monthlyTasks]
      .filter((t) => !pickedIds.has(t.id))
      .sort((a, b) => {
        const prioWeight = (p?: string) => (p === 'high' ? 3 : p === 'medium' ? 2 : p === 'low' ? 1 : 0);
        return prioWeight(b.priority) - prioWeight(a.priority) || (a.order ?? 0) - (b.order ?? 0);
      });
    for (const item of rest) {
      if (picked.length >= limit) break;
      picked.push(item);
      pickedIds.add(item.id);
    }
  }

  return picked;
}

export function readEmergencyPromptState(listId: string, monthKey: string): EmergencyPromptState {
  try {
    const raw = localStorage.getItem(`emergency_prompt_state_${listId}`);
    if (!raw) return { monthKey, dismissedStage: 0 };
    const parsed = JSON.parse(raw) as EmergencyPromptState;
    if (parsed.monthKey !== monthKey) return { monthKey, dismissedStage: 0 };
    return {
      monthKey,
      dismissedStage: Number(parsed.dismissedStage) || 0,
      lastPromptDate: parsed.lastPromptDate,
    };
  } catch {
    return { monthKey, dismissedStage: 0 };
  }
}

export function saveEmergencyPromptState(listId: string, state: EmergencyPromptState): void {
  try {
    localStorage.setItem(`emergency_prompt_state_${listId}`, JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
}

export function evaluateEmergencyMotivation(params: {
  listId: string;
  listName: string;
  tasks: TaskItem[];
  listSections?: ListSection[];
  lists?: CustomList[];
  cycles?: CustomCycle[];
  now?: Date;
  promptState?: EmergencyPromptState;
  emergencyActive?: boolean;
}): EmergencyEvaluation {
  const {
    listId,
    listName,
    tasks,
    listSections = [],
    lists = [],
    cycles = [],
    now = getEffectiveEvaluationNow(),
    emergencyActive = false,
  } = params;
  const monthKey = getMonthKey(now);
  const promptState = params.promptState || { monthKey, dismissedStage: 0 };

  const { start, end } = getRoutinePeriod('month', now);
  const endInclusiveDay = new Date(end.getTime() - 1);
  const daysLeftInMonth = Math.max(0, endInclusiveDay.getDate() - now.getDate());
  const daysIntoMonth = Math.max(1, now.getDate() - start.getDate() + 1);

  const monthlyTasks = getMonthlyTasksForList(tasks, listId, listSections, lists);
  const isDone = (t: TaskItem) =>
    isTaskCompleted(t, now) || isCompletedInCurrentPeriod(t, cycles, listSections, lists, now);

  const completedMonthly = monthlyTasks.filter(isDone);
  const pendingMonthly = monthlyTasks.filter((t) => !isDone(t));
  const essentialTasks = getEssentialTasksForList(monthlyTasks);
  const completedEssentials = essentialTasks.filter(isDone);
  const pendingEssentials = essentialTasks.filter((t) => !isDone(t));

  let latestCompletionMs = 0;
  for (const t of monthlyTasks) {
    if (t.completed_at) {
      const ms = new Date(t.completed_at).getTime();
      if (Number.isFinite(ms)) latestCompletionMs = Math.max(latestCompletionMs, ms);
    }
    for (const stamp of t.completionHistory || []) {
      const ms = typeof stamp === 'number' ? stamp : new Date(stamp).getTime();
      if (Number.isFinite(ms) && ms <= now.getTime()) latestCompletionMs = Math.max(latestCompletionMs, ms);
    }
  }
  // «Lo hice, pero no lo apunté»: el silencio anterior no es abandono.
  const untrackedUntil = lists.find((l) => l.id === listId)?.untrackedUntil;
  if (untrackedUntil && untrackedUntil <= now.getTime()) latestCompletionMs = Math.max(latestCompletionMs, untrackedUntil);
  const daysSinceLastActivity = latestCompletionMs > 0
    ? Math.max(0, Math.floor((now.getTime() - latestCompletionMs) / 86_400_000))
    : daysIntoMonth;

  const base = {
    monthKey,
    daysLeftInMonth,
    daysIntoMonth,
    daysSinceLastActivity,
    monthlyTasks,
    pendingMonthly,
    completedMonthly,
    essentialTasks,
    pendingEssentials,
    completedEssentials,
  };

  if (emergencyActive) {
    if (essentialTasks.length > 0 && pendingEssentials.length === 0) {
      return {
        ...base,
        stage: 5,
        shouldShowPopup: false,
        title: `¡Mes salvado en ${listName}!`,
        message: 'Has completado tus imprescindibles del mes. Misión cumplida sin frustración.',
        ctaLabel: 'Salir del Plan de Emergencia',
      };
    }
    return {
      ...base,
      stage: 4,
      shouldShowPopup: false,
      title: `Plan de Emergencia activo (${completedEssentials.length}/${essentialTasks.length})`,
      message: 'Hemos dejado solo tus mínimos imprescindibles para salvar el mes sin agobios.',
      ctaLabel: 'Configurar imprescindibles',
    };
  }

  const skippedThisMonth = Boolean(untrackedUntil && getMonthKey(new Date(untrackedUntil)) === monthKey);
  if (monthlyTasks.length === 0 || pendingMonthly.length === 0 || skippedThisMonth) {
    return {
      ...base,
      stage: 0,
      shouldShowPopup: false,
      title: '',
      message: '',
      ctaLabel: '',
    };
  }

  let stage: EmergencyMotivationStage = 0;
  let title = '';
  let message = '';
  let ctaLabel = 'Activar Plan de Emergencia';

  if (daysLeftInMonth <= 1 || (daysLeftInMonth <= 3 && promptState.dismissedStage >= 2)) {
    stage = 3;
    title = 'Queda 1 día del mes… ¡podemos salvarlo!';
    message = `No te apetece, ¿verdad? No lo estás haciendo, ¿verdad? Te queda ${daysLeftInMonth === 0 ? 'hoy' : 'un día'}, ¿no lo quieres hacer? Activa el Plan de Emergencia y haz solo estas ${essentialTasks.length} imprescindibles para salvar el mes.`;
  } else if (daysLeftInMonth <= 4 || promptState.dismissedStage === 1) {
    stage = 2;
    title = `Quedan ${daysLeftInMonth} días en ${listName}`;
    message = `No te apetece, ¿verdad? No lo estás haciendo, ¿verdad? Aún estás a tiempo de quedarte con lo mínimo imprescindible y quitártelo de encima hoy.`;
  } else if ((daysSinceLastActivity !== null && daysSinceLastActivity >= 7 && daysIntoMonth >= 10) || daysLeftInMonth <= 9) {
    stage = 1;
    title = `Llevas ${daysSinceLastActivity} días sin mover ${listName}`;
    message = `Tienes ${pendingMonthly.length} tareas mensuales pendientes. Si este mes no da la energía para todo, puedes pasar directamente al Plan de Emergencia.`;
  }

  const todayStr = now.toDateString();
  const shouldShowPopup =
    stage >= 1 &&
    stage <= 3 &&
    promptState.dismissedStage < stage &&
    promptState.lastPromptDate !== todayStr;

  return {
    ...base,
    stage,
    shouldShowPopup,
    title,
    message,
    ctaLabel,
  };
}
