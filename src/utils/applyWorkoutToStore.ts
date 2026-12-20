import { useAppStore } from '../store/useAppStore';
import { isTaskActuallyCompletedInCurrentPeriod } from '../services/TaskService';
import { applyWorkoutLog, type WorkoutLog, type WorkoutLogResult, type WorkoutStore } from './workoutLog';

/** Aplica un entreno contado a la IA sobre el store real de la app. */
export function applyWorkoutToStore(log: WorkoutLog): WorkoutLogResult[] {
  const read = (): WorkoutStore => {
    const s = useAppStore.getState();
    return {
      tasks: s.tasks,
      lists: s.lists,
      listSections: s.listSections,
      toggleTask: s.toggleTask,
      updateTask: s.updateTask,
      addTask: s.addTask,
      isDoneInPeriod: (task, date) => isTaskActuallyCompletedInCurrentPeriod(task, s.cycles, s.listSections, s.lists, date),
    };
  };
  return applyWorkoutLog(log, read);
}
