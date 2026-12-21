import type { CustomCycle, CustomList, ListSection, TaskItem } from '../models/Task';
import { isTaskCompleted } from '../store/useAppStore';
import { isCompletedInCurrentPeriod } from './TaskService';
import { getEffectiveCycleId } from '../utils/sectionRoutine';
import { isGymTask } from '../utils/specialLists';
import { isVitalHabitTask } from '../utils/vitalHabits';

/**
 * Respuestas del asistente a «¿por cuál empiezo?» y «¿qué tengo hoy?», calculadas con los datos
 * reales: lo de hoy agrupado por lista (no 88 viñetas seguidas) y tres sugerencias con su porqué.
 */

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();

/** «¿Por cuál empiezo?», «¿qué hago ahora?», «¿qué me toca?», «¿qué priorizo?»… */
export function asksWhereToStart(text: string): boolean {
  const t = norm(text);
  return /\b(por\s+(cual|donde|que)\s+(empiezo|empiezo hoy|arranco|tiro|comienzo|sigo)|que\s+(hago|hacemos)\s+(ahora|primero|hoy|antes)|que\s+me\s+toca|que\s+(priorizo|deberia\s+hacer)|por\s+donde\s+(empiezo|tiro|sigo)|recomiendame\s+(algo|una|que)|que\s+hago\b\??$)/.test(t);
}

/** «¿Qué tengo hoy?», «¿qué me queda para hoy?», «¿qué hay pendiente?»… */
export function asksForToday(text: string): boolean {
  const t = norm(text);
  return /\b(que|cuales|cuantas?|cuantos)\b/.test(t)
    && /\b(tengo|hay|queda|quedan|me\s+falta|pendientes?|tareas?|recordatorios?)\b/.test(t)
    && /\b(hoy|ahora|pendientes?)\b/.test(t);
}

/** Una pregunta (no una orden): «¿…?», o empieza por qué/cuál/cómo/cuándo/dónde/cuánto. */
export function isPlainQuestion(text: string): boolean {
  const raw = text.trim();
  const t = norm(raw);
  if (/^(recuerdame|apunta|anade|añade|crea|pon|mete|borra|elimina|marca|completa|cambia|mueve)\b/.test(t)) return false;
  return /\?\s*$/.test(raw) || /^¿/.test(raw) || /^(que|cual|cuales|como|cuando|donde|cuanto|cuantos|cuantas|por\s*que|quien)\b/.test(t);
}

export interface TodayItem { task: TaskItem; listId: string; listName: string; minutes: number; overdue: boolean; urgent: boolean }

function isPendingToday(t: TaskItem, now: Date, cycles: CustomCycle[], sections: ListSection[], lists: CustomList[]): boolean {
  if (t.deleted_at || t.isRest || t.parentId || t.categoryId === 'primeros_pasos') return false;
  if (isTaskCompleted(t, now)) return false;
  const cycleId = getEffectiveCycleId(t, sections, lists);
  if (cycleId) {
    if (isGymTask(t, lists) || isVitalHabitTask(t)) return false; // tienen su propia sesión y tarjeta
    if (isCompletedInCurrentPeriod(t, cycles, sections, lists, now)) return false;
    return cycleId === 'cycle_day' || Boolean(t.dueDate && new Date(t.dueDate) <= endOfDay(now));
  }
  if (!t.dueDate) return false;
  return new Date(t.dueDate) <= endOfDay(now);
}

const endOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

export function collectToday(tasks: TaskItem[], lists: CustomList[], sections: ListSection[], cycles: CustomCycle[], now = new Date()): TodayItem[] {
  return tasks.filter(t => isPendingToday(t, now, cycles, sections, lists)).map(t => {
    const list = lists.find(l => l.id === t.categoryId);
    return {
      task: t,
      listId: t.categoryId || 'inbox',
      listName: list?.name || (t.categoryId === 'inbox' || !t.categoryId ? 'Bandeja de entrada' : t.categoryId),
      minutes: Number(t.duration) || 0,
      overdue: Boolean(t.dueDate && new Date(t.dueDate) < startOfDay(now)),
      urgent: t.priority === 'high' || Boolean(t.flagged),
    };
  });
}

const fmtMin = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`);

/** Hasta 3 por dónde empezar: lo vencido o urgente, luego algo rápido para coger ritmo, luego lo que más pesa. */
export function pickStarters(items: TodayItem[], max = 3): { item: TodayItem; why: string }[] {
  const chosen: { item: TodayItem; why: string }[] = [];
  const take = (item: TodayItem | undefined, why: string) => {
    if (item && chosen.length < max && !chosen.some(c => c.item.task.id === item.task.id)) chosen.push({ item, why });
  };
  const byAge = (a: TodayItem, b: TodayItem) => new Date(a.task.dueDate || 0).getTime() - new Date(b.task.dueDate || 0).getTime();
  items.filter(i => i.overdue).sort(byAge).slice(0, 2).forEach(i => take(i, 'lleva días esperando'));
  items.filter(i => i.urgent).slice(0, 2).forEach(i => take(i, 'la marcaste como urgente'));
  take(items.filter(i => i.minutes > 0 && i.minutes <= 10).sort((a, b) => a.minutes - b.minutes)[0], 'es rápida y te pone en marcha');
  take([...items].sort((a, b) => b.minutes - a.minutes)[0], 'es la que más tiempo pide: mejor con energía');
  items.forEach(i => take(i, 'te queda para hoy'));
  return chosen;
}

/** Resumen por listas: «**Limpieza** · 12 · 1 h 20 min» y sus primeras tareas. */
export function groupByList(items: TodayItem[]): { listName: string; items: TodayItem[]; minutes: number }[] {
  const groups = new Map<string, { listName: string; items: TodayItem[]; minutes: number }>();
  for (const i of items) {
    const g = groups.get(i.listId) || { listName: i.listName, items: [], minutes: 0 };
    g.items.push(i);
    g.minutes += i.minutes;
    groups.set(i.listId, g);
  }
  return [...groups.values()].sort((a, b) => b.items.length - a.items.length);
}

export function answerWhereToStart(items: TodayItem[]): { reply: string; suggestedReplies: string[] } {
  if (!items.length) {
    return { reply: 'Hoy no tienes nada pendiente. Si te apetece adelantar algo, dime qué y lo apuntamos.', suggestedReplies: [] };
  }
  const starters = pickStarters(items);
  const lines = starters.map((s, n) => `${n + 1}. **${s.item.task.title}** (${s.item.listName}${s.item.minutes ? ` · ${fmtMin(s.item.minutes)}` : ''}): ${s.why}.`);
  const total = items.reduce((m, i) => m + i.minutes, 0);
  const rest = items.length - starters.length;
  return {
    reply: `Yo empezaría así:\n\n${lines.join('\n')}${rest > 0 ? `\n\nDespués te quedan ${rest} más${total ? ` (unas ${fmtMin(total)} en total)` : ''}. Pregúntame «¿qué tengo hoy?» y te las enseño por listas.` : ''}`,
    suggestedReplies: [`Empezar con «${starters[0].item.task.title}»`, '¿Qué tengo hoy?'],
  };
}

export function answerToday(items: TodayItem[]): { reply: string; suggestedReplies: string[] } {
  if (!items.length) return { reply: 'Hoy lo tienes todo hecho. 🎉', suggestedReplies: [] };
  const groups = groupByList(items);
  const total = items.reduce((m, i) => m + i.minutes, 0);
  const overdue = items.filter(i => i.overdue).length;
  const head = `Hoy te quedan **${items.length}**${total ? `, unas ${fmtMin(total)}` : ''}${overdue ? ` (${overdue} con retraso)` : ''}, repartidas en ${groups.length} ${groups.length === 1 ? 'lista' : 'listas'}:`;
  const body = groups.slice(0, 6).map(g => {
    const top = g.items.slice(0, 3).map(i => i.task.title).join(', ');
    const more = g.items.length > 3 ? ` y ${g.items.length - 3} más` : '';
    return `- **${g.listName}** · ${g.items.length}${g.minutes ? ` · ${fmtMin(g.minutes)}` : ''}\n  ${top}${more}`;
  }).join('\n');
  const otherLists = groups.length > 6 ? `\n- y ${groups.length - 6} listas más` : '';
  return {
    reply: `${head}\n\n${body}${otherLists}`,
    suggestedReplies: ['¿Por cuál empiezo?', ...groups.slice(0, 2).map(g => `¿Qué tengo en ${g.listName}?`)],
  };
}

/** Contexto para el modelo: lo de hoy ya agrupado, para que no recite una lista plana. */
export function todayDigestForPrompt(items: TodayItem[]): string {
  if (!items.length) return '(Nada pendiente hoy)';
  return groupByList(items).map(g => `- ${g.listName}: ${g.items.length} pendientes${g.minutes ? ` (~${g.minutes} min)` : ''}${g.items.some(i => i.overdue) ? ', alguna con retraso' : ''}. Ej.: ${g.items.slice(0, 4).map(i => `"${i.task.title}"`).join(', ')}`).join('\n');
}
