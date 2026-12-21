import type { GoalOutcome, ListSection, TaskItem } from '../models/Task';
import { useAppStore } from '../store/useAppStore';

/** Valoración de un propósito: la elegida o, si solo se marcó como hecho, «cumplido». */
export function goalOutcomeOf(task: Pick<TaskItem, 'goalOutcome' | 'status'>): GoalOutcome | undefined {
  // La casilla manda: marcado es «cumplido»; desmarcado, nunca lo es (aunque se hubiera valorado así).
  if (task.status === 'completed') return 'done';
  return task.goalOutcome && task.goalOutcome !== 'done' ? task.goalOutcome : undefined;
}

const YEAR = /\b(20\d{2})\b/;

/** Año de un propósito: el de su sección («2026», «Propósitos 2026»…). */
export function goalYearOf(task: Pick<TaskItem, 'sectionId'>, sections: ListSection[]): number | undefined {
  const sec = sections.find(s => s.id === task.sectionId);
  const match = sec?.name?.match(YEAR) || task.sectionId?.match(YEAR);
  return match ? Number(match[1]) : undefined;
}

/** Sección de ese año en la lista; si no existe, la crea arriba del todo (lo más reciente primero). */
export function ensureGoalYearSection(listId: string, year: number): string {
  const st = useAppStore.getState();
  const own = st.listSections.filter(s => s.listId === listId && !s.deleted_at && !s.parentId);
  const existing = own.find(s => (s.name || '').trim() === String(year)) || own.find(s => YEAR.exec(s.name || '')?.[1] === String(year));
  if (existing) return existing.id;
  const id = listId === 'prop_sitos_anuales' ? `sec_prop_${year}` : `sec_${listId}_${year}`;
  const minOrder = own.reduce((m, s) => Math.min(m, s.order ?? 0), 0);
  st.addListSection({ id, listId, name: String(year), order: minOrder - 1 });
  return id;
}
