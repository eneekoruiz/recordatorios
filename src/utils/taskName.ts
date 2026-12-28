import type { TaskItem } from '../models/Task';
import { stripPeriodicityPrefix } from './sectionRoutine';

/** Cómo se llama hoy: el ejercicio por el que se ha cambiado, si lo hay, y sin el «Cada día:» de delante. */
export const taskName = (task: Pick<TaskItem, 'title' | 'activeSubstitution'>) =>
  stripPeriodicityPrefix(task.activeSubstitution?.substitutedTitle || task.title) || task.title;
