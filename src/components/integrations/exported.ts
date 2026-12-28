import type { TaskItem } from '../../models/Task';

export interface Exported {
  tasks: TaskItem[];
  listName: string;
  /** Cómo se dice lo que se lleva: «Compra» o «todos tus recordatorios». */
  scope: string;
}

export const fileName = (listName: string) => listName.toLowerCase().replace(/\s+/g, '_');
export const NOT_SAVED = 'No se pudieron guardar. Revisa el espacio del dispositivo e inténtalo de nuevo.';
