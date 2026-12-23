import type { ListSection, TaskItem } from '../../models/Task';

export interface BoardColumn {
  id: string;
  name: string;
  holds: (task: TaskItem) => boolean;
  /** Lo que cambia en un recordatorio al entrar en la columna. */
  patch: Partial<TaskItem>;
}

/** Una columna por sección y, si hace falta, otra para lo que no tiene. */
export function sectionColumns(sections: ListSection[], tasks: TaskItem[]): BoardColumn[] {
  const known = new Set(sections.map((s) => s.id));
  const isLoose = (t: TaskItem) => !t.sectionId || !known.has(t.sectionId);
  const loose: BoardColumn = { id: 'none', name: 'Sin sección', holds: isLoose, patch: { sectionId: undefined } };
  return [
    ...(!sections.length || tasks.some((t) => !t.parentId && isLoose(t)) ? [loose] : []),
    ...sections.map((s): BoardColumn => ({ id: s.id, name: s.name, holds: (t) => t.sectionId === s.id, patch: { sectionId: s.id } })),
  ];
}

/** Series, películas y libros: por cómo los llevas, no por lo que son. */
export const LIBRARY_COLUMNS: BoardColumn[] = [
  { id: 'want', name: 'Pendiente', holds: (t) => !t.mediaStatus || t.mediaStatus === 'want_to_watch', patch: { mediaStatus: 'want_to_watch' } },
  { id: 'watching', name: 'A medias', holds: (t) => t.mediaStatus === 'in_progress', patch: { mediaStatus: 'in_progress' } },
  { id: 'seen', name: 'Visto y leído', holds: (t) => Boolean(t.mediaStatus && ['completed', 'favorite', 'dropped'].includes(t.mediaStatus)), patch: { mediaStatus: 'completed' } },
];
