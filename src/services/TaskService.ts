import type { CustomCycle, CustomList, TaskItem, ZenSession } from '../models/Task';
import { getISOWeekKey, getLocalDateKey, isSameLocalDay, isSystemPreferenceList, toValidDate } from '../utils/dateUtils';

/**
 * Determina si una tarea recurrente ya fue completada dentro de su periodo actual
 * o si una tarea única ya está completada.
 */
export function isCompletedInCurrentPeriod(task: Partial<TaskItem>, cycles: CustomCycle[]): boolean {
  const isDone =
    task.status === 'completed' ||
    Boolean(task.completed_at) ||
    Boolean((task as { completed?: boolean }).completed);

  if (isDone && !task.cycle_id) return true;
  if (task.cycle_id && isDone && task.completionHistory && task.completionHistory.length === 0) {
    return false;
  }
  if (!task.cycle_id || !task.completionHistory || task.completionHistory.length === 0) return false;

  const cycle = cycles.find((c) => c.id === task.cycle_id && !c.deleted_at);
  if (!cycle) return false;

  const lastCompletion = task.completionHistory[task.completionHistory.length - 1];
  const now = new Date();
  const lastDate = new Date(lastCompletion);
  if (Number.isNaN(lastDate.getTime())) return false;

  switch (cycle.daysValue) {
    case 1:
      return isSameLocalDay(lastDate, now);
    case 7:
      return getISOWeekKey(lastDate) === getISOWeekKey(now);
    case 30:
      return lastDate.getMonth() === now.getMonth() && lastDate.getFullYear() === now.getFullYear();
    case 365:
      return lastDate.getFullYear() === now.getFullYear();
    default: {
      const cycleMs = cycle.daysValue * 24 * 60 * 60 * 1000;
      return Date.now() - lastCompletion < cycleMs;
    }
  }
}

/**
 * Detecta ciclos de dependencia usando DFS.
 * Retorna `true` si añadir `blockedByTaskId` como dependencia de
 * `targetTaskId` crearía un ciclo (deadlock).
 */
export function wouldCreateDependencyCycle(
  targetTaskId: string,
  blockedByTaskId: string,
  tasks: Record<string, TaskItem>
): boolean {
  const visited = new Set<string>();

  function dfs(currentId: string): boolean {
    if (currentId === targetTaskId) return true;
    if (visited.has(currentId)) return false;
    visited.add(currentId);

    const current = tasks[currentId];
    if (!current?.blockedBy) return false;

    return current.blockedBy.some((depId) => dfs(depId));
  }

  return dfs(blockedByTaskId);
}

export interface DayActivityPoint {
  dateKey: string;
  label: string;
  count: number;
  isToday: boolean;
}

export interface HeatmapPoint {
  dateKey: string;
  label: string;
  count: number;
  level: 0 | 1 | 2 | 3 | 4;
}

export interface ListBreakdownPoint {
  id: string;
  name: string;
  color: string;
  total: number;
  completed: number;
  pending: number;
  rate: number;
}

export interface AnalyticsMetrics {
  currentStreak: number;
  bestStreak: number;
  completionRate: number;
  totalCompleted: number;
  totalPending: number;
  totalHistoricalCompletions: number;
  completedThisWeek: number;
  last7Days: DayActivityPoint[];
  heatmap84Days: HeatmapPoint[];
  listBreakdown: ListBreakdownPoint[];
  totalZenMinutes: number;
  zenSessionCount: number;
  financialSummary: {
    pendingCost: number;
    completedCost: number;
    totalCost: number;
  };
}

const WEEKDAY_LABELS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

export function computeAnalyticsMetrics(
  tasks: TaskItem[],
  cycles: CustomCycle[],
  lists: CustomList[],
  zenSessions: ZenSession[] = [],
  referenceDate?: Date
): AnalyticsMetrics {
  const now = referenceDate ? new Date(referenceDate.getTime()) : new Date();
  const activeTasks = tasks.filter((t) => !t.deleted_at);

  const isCurrentlyCompleted = (t: TaskItem): boolean =>
    t.status === 'completed' || Boolean(t.completed_at) || isCompletedInCurrentPeriod(t, cycles);

  const completedTasks = activeTasks.filter(isCurrentlyCompleted);
  const pendingTasks = activeTasks.filter((t) => !isCurrentlyCompleted(t));
  const totalTasks = completedTasks.length + pendingTasks.length;
  const completionRate = totalTasks === 0 ? 0 : Math.round((completedTasks.length / totalTasks) * 100);

  // Build real completion counts by local calendar day
  const completionsByDay = new Map<string, number>();
  let totalHistoricalCompletions = 0;

  const addCompletionTimestamp = (ts: number | string | undefined) => {
    if (!ts) return;
    const key = getLocalDateKey(ts);
    if (!key) return;
    completionsByDay.set(key, (completionsByDay.get(key) || 0) + 1);
    totalHistoricalCompletions += 1;
  };

  for (const t of activeTasks) {
    if (Array.isArray(t.completionHistory) && t.completionHistory.length > 0) {
      for (const ts of t.completionHistory) {
        addCompletionTimestamp(ts);
      }
    } else if (t.status === 'completed' || t.completed_at) {
      addCompletionTimestamp(t.completed_at || t.updated_at);
    }
  }

  // Real current streak (starting from today, or yesterday if today has 0 completions yet)
  const todayNoon = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0, 0);
  const todayKey = getLocalDateKey(todayNoon);
  const yesterdayNoon = new Date(todayNoon.getTime());
  yesterdayNoon.setDate(yesterdayNoon.getDate() - 1);
  const yesterdayKey = getLocalDateKey(yesterdayNoon);

  let currentStreak = 0;
  let cursor: Date | null = null;
  if ((completionsByDay.get(todayKey) || 0) > 0) {
    cursor = new Date(todayNoon.getTime());
  } else if ((completionsByDay.get(yesterdayKey) || 0) > 0) {
    cursor = new Date(yesterdayNoon.getTime());
  }

  if (cursor) {
    for (let i = 0; i < 3650; i++) {
      const key = getLocalDateKey(cursor);
      if ((completionsByDay.get(key) || 0) > 0) {
        currentStreak += 1;
        cursor.setDate(cursor.getDate() - 1);
      } else {
        break;
      }
    }
  }

  // Real best streak across all active days
  const sortedActiveDays = Array.from(completionsByDay.entries())
    .filter(([, count]) => count > 0)
    .map(([key]) => key)
    .sort();

  let bestStreak = 0;
  let running = 0;
  let prevTime: number | null = null;

  for (const key of sortedActiveDays) {
    const [y, m, d] = key.split('-').map(Number);
    const dayTime = new Date(y, m - 1, d, 12, 0, 0, 0).getTime();
    if (prevTime !== null && Math.round((dayTime - prevTime) / 86400000) === 1) {
      running += 1;
    } else {
      running = 1;
    }
    if (running > bestStreak) bestStreak = running;
    prevTime = dayTime;
  }

  // Current ISO week completions
  const currentWeekKey = getISOWeekKey(now);
  let completedThisWeek = 0;
  for (const [key, count] of completionsByDay.entries()) {
    const [y, m, d] = key.split('-').map(Number);
    const parsed = toValidDate(new Date(y, m - 1, d, 12, 0, 0, 0));
    if (parsed && getISOWeekKey(parsed) === currentWeekKey) {
      completedThisWeek += count;
    }
  }

  // Last 7 days ending today
  const last7Days: DayActivityPoint[] = [];
  for (let offset = 6; offset >= 0; offset--) {
    const d = new Date(todayNoon.getTime());
    d.setDate(d.getDate() - offset);
    const dateKey = getLocalDateKey(d);
    last7Days.push({
      dateKey,
      label: offset === 0 ? 'Hoy' : WEEKDAY_LABELS[d.getDay()],
      count: completionsByDay.get(dateKey) || 0,
      isToday: offset === 0,
    });
  }

  // 84-day (12-week) habit heatmap ending today
  const raw84: { dateKey: string; label: string; count: number }[] = [];
  let maxDayCount = 0;
  for (let offset = 83; offset >= 0; offset--) {
    const d = new Date(todayNoon.getTime());
    d.setDate(d.getDate() - offset);
    const dateKey = getLocalDateKey(d);
    const count = completionsByDay.get(dateKey) || 0;
    if (count > maxDayCount) maxDayCount = count;
    raw84.push({
      dateKey,
      label: d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }),
      count,
    });
  }

  const heatmap84Days: HeatmapPoint[] = raw84.map((pt) => {
    let level: 0 | 1 | 2 | 3 | 4 = 0;
    if (pt.count > 0) {
      if (maxDayCount <= 4) {
        level = Math.min(4, pt.count) as 1 | 2 | 3 | 4;
      } else {
        const ratio = pt.count / maxDayCount;
        level = ratio >= 0.75 ? 4 : ratio >= 0.5 ? 3 : ratio >= 0.25 ? 2 : 1;
      }
    }
    return { ...pt, level };
  });

  // List breakdown
  const visibleLists = lists.filter((l) => !l.deleted_at && !isSystemPreferenceList(l.id) && !l.isFolder);
  const validListIds = new Set(visibleLists.map((l) => l.id));
  const listCounts = new Map<string, { completed: number; pending: number }>();

  for (const t of activeTasks) {
    const rawCat = t.categoryId || (t as { category_id?: string }).category_id;
    const catId = rawCat && validListIds.has(rawCat) ? rawCat : 'inbox';
    const current = listCounts.get(catId) || { completed: 0, pending: 0 };
    if (isCurrentlyCompleted(t)) current.completed += 1;
    else current.pending += 1;
    listCounts.set(catId, current);
  }

  const listBreakdown: ListBreakdownPoint[] = [];
  const inboxStat = listCounts.get('inbox');
  if (inboxStat && inboxStat.completed + inboxStat.pending > 0) {
    const total = inboxStat.completed + inboxStat.pending;
    listBreakdown.push({
      id: 'inbox',
      name: 'Bandeja de entrada',
      color: '#0A84FF',
      total,
      completed: inboxStat.completed,
      pending: inboxStat.pending,
      rate: Math.round((inboxStat.completed / total) * 100),
    });
  }

  for (const list of visibleLists) {
    const stat = listCounts.get(list.id);
    if (!stat) continue;
    const total = stat.completed + stat.pending;
    if (total === 0) continue;
    listBreakdown.push({
      id: list.id,
      name: list.name,
      color: list.color || '#0A84FF',
      total,
      completed: stat.completed,
      pending: stat.pending,
      rate: Math.round((stat.completed / total) * 100),
    });
  }

  listBreakdown.sort((a, b) => b.total - a.total);

  // Zen focus summary
  const focusSessions = zenSessions.filter((s) => s.mode === 'focus');
  const totalZenMinutes = Math.round(
    focusSessions.reduce((acc, s) => acc + (s.durationSeconds || 0), 0) / 60
  );

  // Financial summary
  let pendingCost = 0;
  let completedCost = 0;
  for (const t of activeTasks) {
    if (t.isDetailed && typeof t.price === 'number' && Number.isFinite(t.price)) {
      const subtotal = t.price * (t.quantity || 1);
      if (isCurrentlyCompleted(t)) completedCost += subtotal;
      else pendingCost += subtotal;
    }
  }

  return {
    currentStreak,
    bestStreak,
    completionRate,
    totalCompleted: completedTasks.length,
    totalPending: pendingTasks.length,
    totalHistoricalCompletions,
    completedThisWeek,
    last7Days,
    heatmap84Days,
    listBreakdown: listBreakdown.slice(0, 6),
    totalZenMinutes,
    zenSessionCount: focusSessions.length,
    financialSummary: {
      pendingCost,
      completedCost,
      totalCost: pendingCost + completedCost,
    },
  };
}
