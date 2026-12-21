import type { TaskItem } from '../models/Task';
import { getStartOfWeek, getStartOfNextWeek } from '../services/TaskService';

export interface WeeklyActivityOptions {
  referenceDate?: Date;
  /** 'cleaning' ("Limpio hoy"), 'generic' ("Hecho hoy"), o undefined para solo número de días */
  kind?: 'cleaning' | 'generic';
  /** Hasta cuándo no se apuntó (lista.untrackedUntil): un último registro anterior no dice nada. */
  untrackedUntil?: number;
}

export interface WeeklyActivitySummary {
  /** Número de días distintos de la semana actual con al menos una tarea completada (0..7) */
  daysActiveThisWeek: number;
  /** Total de completados registrados esta semana */
  totalCompletionsThisWeek: number;
  /** Días transcurridos desde el último completado (0 = hoy, 1 = ayer, etc.) */
  daysSinceLastCompletion?: number;
  /** Etiqueta descriptiva del último completado ("Limpio hoy", "Limpio hace 3 d", etc.) */
  cleanlinessLabel?: string;
  /** Etiqueta formateada corta, ej: "3/7d · Limpio hoy" o "3/7d" */
  badgeLabel: string;
}

/**
 * Calcula los días distintos de la semana actual en los que se ha completado alguna tarea
 * de la colección (o la tarea misma), así como los días transcurridos desde la última realización.
 */
export function calculateWeeklyActivityDays(
  tasks: TaskItem | TaskItem[] | undefined | null,
  referenceDateOrOptions: Date | WeeklyActivityOptions = new Date()
): WeeklyActivitySummary {
  const options: WeeklyActivityOptions =
    referenceDateOrOptions instanceof Date
      ? { referenceDate: referenceDateOrOptions }
      : (referenceDateOrOptions || {});

  const referenceDate = options.referenceDate || new Date();

  if (!tasks) {
    return { daysActiveThisWeek: 0, totalCompletionsThisWeek: 0, badgeLabel: '' };
  }

  const taskArray = Array.isArray(tasks) ? tasks : [tasks];
  const weekStart = getStartOfWeek(referenceDate);
  const weekEnd = getStartOfNextWeek(referenceDate);
  const startMs = weekStart.getTime();
  const endMs = weekEnd.getTime();
  const refMs = referenceDate.getTime();

  const distinctDays = new Set<string>();
  let totalCompletions = 0;
  let latestCompletionMs: number | null = null;

  for (const task of taskArray) {
    if (!task || task.deleted_at) continue;

    const timestamps: number[] = [];
    if (task.completed_at) {
      const ms = typeof task.completed_at === 'number' ? task.completed_at : new Date(task.completed_at).getTime();
      if (!Number.isNaN(ms)) timestamps.push(ms);
    }
    if (Array.isArray(task.completionHistory)) {
      for (const h of task.completionHistory) {
        const ms = typeof h === 'number' ? h : new Date(h).getTime();
        if (!Number.isNaN(ms)) timestamps.push(ms);
      }
    }

    for (const ts of timestamps) {
      // Registrar último completado antes o en la fecha de referencia
      if (ts <= refMs) {
        if (latestCompletionMs === null || ts > latestCompletionMs) {
          latestCompletionMs = ts;
        }
      }

      if (ts >= startMs && ts < endMs) {
        totalCompletions++;
        const d = new Date(ts);
        const dayKey = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
        distinctDays.add(dayKey);
      }
    }
  }

  const daysActive = distinctDays.size;

  let daysSinceLastCompletion: number | undefined;
  let cleanlinessLabel: string | undefined;

  // Si lo último apuntado es de antes de «no lo apunté», no se sabe cuándo se hizo: sin etiqueta.
  if (latestCompletionMs !== null && options.untrackedUntil && latestCompletionMs < options.untrackedUntil) {
    latestCompletionMs = null;
  }

  if (latestCompletionMs !== null) {
    const refDate = new Date(referenceDate);
    const lastDate = new Date(latestCompletionMs);
    const refMidnight = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate()).getTime();
    const lastMidnight = new Date(lastDate.getFullYear(), lastDate.getMonth(), lastDate.getDate()).getTime();
    daysSinceLastCompletion = Math.max(0, Math.floor((refMidnight - lastMidnight) / (24 * 60 * 60 * 1000)));

    if (options.kind === 'cleaning') {
      if (daysSinceLastCompletion === 0) cleanlinessLabel = 'Limpio hoy';
      else if (daysSinceLastCompletion === 1) cleanlinessLabel = 'Limpio ayer';
      else cleanlinessLabel = `Limpio hace ${daysSinceLastCompletion} d`;
    } else if (options.kind === 'generic') {
      if (daysSinceLastCompletion === 0) cleanlinessLabel = 'Hecho hoy';
      else if (daysSinceLastCompletion === 1) cleanlinessLabel = 'Hecho ayer';
      else cleanlinessLabel = `Hecho hace ${daysSinceLastCompletion} d`;
    }
  }

  let badgeLabel = '';
  if (options.kind && cleanlinessLabel) {
    if (daysActive > 0) {
      badgeLabel = `${daysActive}/7d · ${cleanlinessLabel}`;
    } else {
      badgeLabel = cleanlinessLabel;
    }
  } else {
    badgeLabel = daysActive > 0 ? `${daysActive}/7d` : '';
  }

  return {
    daysActiveThisWeek: daysActive,
    totalCompletionsThisWeek: totalCompletions,
    daysSinceLastCompletion,
    cleanlinessLabel,
    badgeLabel
  };
}
