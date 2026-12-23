import type { TaskItem } from '../models/Task';
import { useAppStore } from '../store/useAppStore';

/** Copia una lista entera: opciones, secciones y recordatorios (sin historial, todo por hacer). Devuelve la id nueva. */
export function duplicateList(listId: string): string | null {
  const state = useAppStore.getState();
  const source = state.lists.find((l) => l.id === listId);
  if (!source) return null;
  const now = new Date().toISOString();
  const id = `lista-${crypto.randomUUID().slice(0, 8)}`;
  const names = new Set(state.lists.filter((l) => !l.deleted_at).map((l) => l.name));
  let name = `${source.name} (copia)`;
  for (let n = 2; names.has(name); n++) name = `${source.name} (copia ${n})`;
  state.addList({ ...source, id, name, isPinned: false, order: state.lists.length, updated_at: now });

  const sections = state.listSections.filter((s) => s.listId === listId && !s.deleted_at);
  const sectionId = new Map(sections.map((s) => [s.id, `sec_${crypto.randomUUID()}`]));
  for (const s of sections) {
    state.addListSection({ ...s, id: sectionId.get(s.id)!, listId: id, parentId: s.parentId && sectionId.get(s.parentId), updated_at: now });
  }

  const tasks = Object.values(state.tasks).filter((t) => t.categoryId === listId && !t.deleted_at);
  const taskId = new Map(tasks.map((t) => [t.id, crypto.randomUUID()]));
  if (tasks.length) {
    state.addTasksBatch(tasks.map((t): Partial<TaskItem> => ({
      ...t,
      id: taskId.get(t.id),
      categoryId: id,
      parentId: t.parentId ? taskId.get(t.parentId) : undefined,
      sectionId: t.sectionId ? sectionId.get(t.sectionId) : undefined,
      status: 'pending',
      currentCount: t.currentCount === undefined ? undefined : 0,
      completionHistory: undefined, skipHistory: undefined, completed_at: undefined, completedBy: undefined,
      created_at: now, updated_at: now,
    })));
  }
  return id;
}
