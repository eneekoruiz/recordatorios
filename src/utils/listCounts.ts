import type { CustomCycle, CustomList, ListSection, TaskItem } from '../models/Task';
import { isTaskCompleted } from '../store/useAppStore';
import { isCompletedInCurrentPeriod } from '../services/TaskService';
import { withoutUnusedRoutines } from './gymExercises';
import { matchesSmartFilter } from './listOptions';
import { formatRelativeDay, parseTaskPrice } from './format';
import { goalOutcomeOf, goalYearOf } from './goals';
import { isCaducidadesList, isGymList, isQueHeHechoList } from './specialLists';
import { getTrainingDayPlan } from './trainingDays';

interface CountInput {
  tasks: Record<string, TaskItem>;
  lists: CustomList[];
  cycles: CustomCycle[];
  listSections: ListSection[];
  now: Date;
}

const dayOf = (value: string | Date) => new Date(value).toDateString();
const startOfDay = (value: string | Date) => new Date(value).setHours(0, 0, 0, 0);

/**
 * Lo que enseña la pantalla de listas: cuántas quedan en cada una, qué toca hoy y la frase que acompaña
 * a las listas que tienen algo propio que decir. Las tareas se recorren una vez, no una por lista.
 */
export function buildListCounts({ tasks, lists, cycles, listSections, now }: CountInput) {
  const all = Object.values(tasks || {}).filter((t) => !t.deleted_at);
  const isDone = (t: TaskItem) => isTaskCompleted(t) || isCompletedInCurrentPeriod(t, cycles, listSections, lists, now);
  const active: TaskItem[] = [];
  const done: TaskItem[] = [];
  for (const task of all) (isDone(task) ? done : active).push(task);

  const today = now.toDateString();
  const dueToday = active.filter((t) => t.dueDate && dayOf(t.dueDate) === today);
  const listOf = (t: TaskItem): string | undefined => t.categoryId || (t as { category_id?: string }).category_id;

  const pendingByList = new Map<string, number>();
  for (const task of active) {
    const id = listOf(task) || 'inbox';
    pendingByList.set(id, (pendingByList.get(id) ?? 0) + 1);
  }
  const childrenOf = new Map<string, string[]>();
  for (const list of lists) if (list.parentId) childrenOf.set(list.parentId, [...(childrenOf.get(list.parentId) ?? []), list.id]);
  const family = (id: string, seen = new Set<string>()): Set<string> => {
    if (!seen.has(id)) { seen.add(id); childrenOf.get(id)?.forEach((child) => family(child, seen)); }
    return seen;
  };

  /** Gimnasio por días: la sesión de hoy, como en su cabecera, no la suma de todas las rutinas. */
  const gymDay = (list: CustomList) => {
    const plan = getTrainingDayPlan(list.id, listSections, all);
    if (!plan) return null;
    const parentOf = new Map(listSections.filter((s) => s.parentId).map((s) => [s.id, s.parentId as string]));
    const rootOf = (id?: string) => { let cur = id; for (let i = 0; cur && parentOf.has(cur) && i < 10; i++) cur = parentOf.get(cur); return cur; };
    const roots = new Set([plan.currentId, ...plan.sharedSectionIds]);
    const left = active.filter((t) => listOf(t) === list.id && !t.parentId && !t.isRest && roots.has(rootOf(t.sectionId) || '')).length;
    const name = listSections.find((s) => s.id === plan.currentId)?.name ?? '';
    return { left, name: name.replace(/^\s*d[ií]a\s*\d+\s*[:·—-]?\s*/i, '') || name, trained: plan.status[plan.currentId] === 'done_today' };
  };

  const count = (viewId: string): number => {
    switch (viewId) {
      case 'smart_primeros_pasos': return pendingByList.get('primeros_pasos') ?? 0;
      case 'smart_today': return dueToday.length;
      case 'smart_scheduled': return active.filter((t) => t.dueDate && new Date(t.dueDate) > now).length;
      case 'smart_all': return withoutUnusedRoutines(active, lists, listSections).filter((t) => t.categoryId !== 'primeros_pasos').length;
      case 'smart_flagged': return active.filter((t) => Boolean(t.flagged || (t.priority && t.priority !== 'none'))).length;
      case 'smart_completed': return done.length;
      case 'smart_overdue': return active.filter((t) => t.dueDate && startOfDay(t.dueDate) < startOfDay(now)).length;
      // Ni el calendario ni el entrenamiento son una lista de cosas por hacer.
      case 'smart_training': case 'smart_calendar': return 0;
    }
    const id = viewId.replace(/^(list|folder)_/, '');
    if (id === 'inbox') return pendingByList.get('inbox') ?? 0;
    const list = lists.find((l) => l.id === id);
    if (list?.smartFilter) return active.filter((t) => matchesSmartFilter(t, list.smartFilter!, now)).length;
    if (isQueHeHechoList(id, list)) return all.filter((t) => t.categoryId === 'que_he_hecho' || t.categoryId === id).length;
    if (list && isGymList(id, list)) {
      const session = gymDay(list);
      if (session) return session.left;
    }
    const ids = family(id);
    if (list?.showCompleted) return all.filter((t) => ids.has(listOf(t) ?? '')).length;
    let total = 0;
    for (const each of ids) if (each !== 'primeros_pasos') total += pendingByList.get(each) ?? 0;
    return total;
  };

  /** Una frase propia, solo si dice algo que el número no dice: qué se entrena hoy, qué caduca, cuánto suma la compra. */
  const hint = (list: CustomList): { text: string; tone?: 'warn' } | null => {
    const mine = active.filter((t) => listOf(t) === list.id);
    if (isGymList(list.id, list)) {
      const session = gymDay(list);
      if (!session?.name) return null;
      return { text: session.trained && !session.left ? 'Entrenado hoy' : `Hoy, ${session.name.replace(/\p{L}{2,}/gu, (word) => word.toLowerCase())}` };
    }
    if (isCaducidadesList(list.id, list)) {
      const next = mine.filter((t) => t.dueDate).sort((a, b) => +new Date(a.dueDate!) - +new Date(b.dueDate!))[0];
      if (!next) return null;
      const days = Math.round((startOfDay(next.dueDate!) - startOfDay(now)) / 86400000);
      if (days > 14) return null;
      return { text: days < 0 ? `${next.title}, caducado` : `${next.title}, ${formatRelativeDay(new Date(next.dueDate!), now).toLowerCase()}`, tone: days <= 3 ? 'warn' : undefined };
    }
    if (list.listType === 'shopping' || list.id === 'compras') {
      const total = mine.reduce((sum, t) => sum + parseTaskPrice(t.price) * (t.quantity || 1), 0);
      return total > 0 ? { text: `Unos ${Math.round(total)} €` } : null;
    }
    if (list.listType === 'goals') {
      // Con años en secciones, cuenta el que corre.
      const year = now.getFullYear();
      const everything = all.filter((t) => listOf(t) === list.id && !t.parentId);
      const thisYear = everything.filter((t) => goalYearOf(t, listSections) === year);
      const goals = thisYear.length ? thisYear : everything;
      const reached = goals.filter((t) => goalOutcomeOf(t) === 'done').length;
      return reached ? { text: `${reached} de ${goals.length} cumplidos` } : null;
    }
    return null;
  };

  return { count, hint, dueToday, active };
}

export type ListCounts = ReturnType<typeof buildListCounts>;
