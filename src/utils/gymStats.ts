import type { CustomExercise, CustomList, GymMuscleGroup, TaskItem } from '../models/Task';
import { classifyGymMuscleGroup } from '../domain/listModules/gimnasioModule';
import { isGymTask } from './specialLists';

export interface GymExerciseStatItem {
  exerciseName: string;
  muscleGroup: GymMuscleGroup;
  executions: number;
  setsCompleted: number;
  volumeKg: number;
  substitutedFromCount: number;
  lastDate: string;
}

export interface GymMuscleStatItem {
  muscleGroup: GymMuscleGroup;
  executions: number;
  setsCompleted: number;
  volumeKg: number;
}

export interface GymSubstitutionRecord {
  id: string;
  date: string;
  plannedExercise: string;
  performedExercise: string;
  muscleGroup: GymMuscleGroup;
}

export interface GymExecutionStatsSummary {
  totalExecutions: number;
  totalSubstitutions: number;
  totalSets: number;
  totalVolumeKg: number;
  byExercise: GymExerciseStatItem[];
  byMuscleGroup: GymMuscleStatItem[];
  recentSubstitutions: GymSubstitutionRecord[];
}

/**
 * Calcula estadísticas reales del entrenamiento en Gimnasio usando los registros
 * de ejecución efectiva (`exerciseExecutionLogs`) para contabilizar el ejercicio
 * que realmente terminó haciendo el usuario cuando hubo sustitución.
 */
export function calculateGymExecutionStats(
  tasks: TaskItem[],
  lists: CustomList[] = [],
  customExercises: CustomExercise[] = []
): GymExecutionStatsSummary {
  const byExerciseMap = new Map<string, GymExerciseStatItem>();
  const byMuscleMap = new Map<GymMuscleGroup, GymMuscleStatItem>();
  const substitutions: GymSubstitutionRecord[] = [];

  let totalExecutions = 0;
  let totalSubstitutions = 0;
  let totalSets = 0;
  let totalVolumeKg = 0;

  const recordExecution = (opts: {
    exerciseName: string;
    muscleGroup: GymMuscleGroup;
    setsCompleted: number;
    volumeKg: number;
    wasSubstituted: boolean;
    date: string;
  }) => {
    totalExecutions += 1;
    totalSets += opts.setsCompleted;
    totalVolumeKg += opts.volumeKg;
    if (opts.wasSubstituted) totalSubstitutions += 1;

    const exKey = opts.exerciseName.trim().toLowerCase();
    const existing = byExerciseMap.get(exKey);
    if (existing) {
      existing.executions += 1;
      existing.setsCompleted += opts.setsCompleted;
      existing.volumeKg = Math.round((existing.volumeKg + opts.volumeKg) * 10) / 10;
      if (opts.wasSubstituted) existing.substitutedFromCount += 1;
      if (new Date(opts.date).getTime() > new Date(existing.lastDate).getTime()) {
        existing.lastDate = opts.date;
      }
    } else {
      byExerciseMap.set(exKey, {
        exerciseName: opts.exerciseName.trim(),
        muscleGroup: opts.muscleGroup,
        executions: 1,
        setsCompleted: opts.setsCompleted,
        volumeKg: Math.round(opts.volumeKg * 10) / 10,
        substitutedFromCount: opts.wasSubstituted ? 1 : 0,
        lastDate: opts.date,
      });
    }

    const mgExisting = byMuscleMap.get(opts.muscleGroup);
    if (mgExisting) {
      mgExisting.executions += 1;
      mgExisting.setsCompleted += opts.setsCompleted;
      mgExisting.volumeKg = Math.round((mgExisting.volumeKg + opts.volumeKg) * 10) / 10;
    } else {
      byMuscleMap.set(opts.muscleGroup, {
        muscleGroup: opts.muscleGroup,
        executions: 1,
        setsCompleted: opts.setsCompleted,
        volumeKg: Math.round(opts.volumeKg * 10) / 10,
      });
    }
  };

  for (const task of tasks) {
    if (task.deleted_at || task.isRest || !isGymTask(task, lists)) continue;

    const logs = task.exerciseExecutionLogs || [];
    if (logs.length > 0) {
      for (const log of logs) {
        const performedName = log.performedExercise || task.activeSubstitution?.substitutedTitle || task.title;
        const muscleGroup = log.muscleGroup || classifyGymMuscleGroup(performedName, customExercises, task.muscleGroup);
        recordExecution({
          exerciseName: performedName,
          muscleGroup,
          setsCompleted: Math.max(1, Number(log.setsCompleted) || 1),
          volumeKg: Math.max(0, Number(log.volumeKg) || 0),
          wasSubstituted: Boolean(log.wasSubstituted),
          date: log.date,
        });
        if (log.wasSubstituted) {
          substitutions.push({
            id: log.id,
            date: log.date,
            plannedExercise: log.plannedExercise,
            performedExercise: performedName,
            muscleGroup,
          });
        }
      }
      continue;
    }

    // Fallback para tareas heredadas completadas sin exerciseExecutionLogs
    const history = task.completionHistory || [];
    if (history.length > 0) {
      const performedName = task.activeSubstitution?.substitutedTitle || task.title;
      const muscleGroup = task.activeSubstitution?.muscleGroup || classifyGymMuscleGroup(performedName, customExercises, task.muscleGroup);
      for (const stamp of history) {
        recordExecution({
          exerciseName: performedName,
          muscleGroup,
          setsCompleted: Math.max(1, Number(task.targetCount) || 1),
          volumeKg: 0,
          wasSubstituted: Boolean(task.activeSubstitution),
          date: new Date(stamp).toISOString(),
        });
      }
    }
  }

  return {
    totalExecutions,
    totalSubstitutions,
    totalSets,
    totalVolumeKg: Math.round(totalVolumeKg * 10) / 10,
    byExercise: Array.from(byExerciseMap.values()).sort((a, b) => b.executions - a.executions || b.volumeKg - a.volumeKg),
    byMuscleGroup: Array.from(byMuscleMap.values()).sort((a, b) => b.executions - a.executions),
    recentSubstitutions: substitutions.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()).slice(0, 8),
  };
}
