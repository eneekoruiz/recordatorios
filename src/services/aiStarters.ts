/**
 * Lo que se le pide a un asistente para no empezar de cero: planificar la semana con lo que hay,
 * la compra de siempre sacada de lo que ya se ha comprado, y un par de listas que todo el mundo repite.
 * Todo se calcula aquí, con los datos de la app: funciona sin conexión y no se inventa nada.
 */
import type { CustomList, ListSection, TaskItem } from '../models/Task';
import { isTaskCompleted } from '../store/useAppStore';
import { formatEuro, formatRelativeDay, plural } from '../utils/format';
import { getEffectiveCycleId } from '../utils/sectionRoutine';
import { getListType, isLimpiezaList, isShoppingList } from '../utils/specialLists';
import type { ProposedBatch, ProposedTaskUpdate } from './AIService';

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const HELP = /^(?:ayudame\s+(?:con|a)|hazme|preparame|dame|necesito|lista\s+(?:para|de)|que\s+(?:me\s+)?(?:llevo|meto|necesito))\b/;

// ── La semana ───────────────────────────────────────────────────────────────────────────────

export function asksForWeekPlan(text: string): boolean {
  return /^(?:(?:puedes|quiero|ayudame\s+a|vamos\s+a)\s+)?(?:planifica|organiza|ordena|prepara|reparte|planea|cuadra)(?:r|me|rme)?\s+(?:mi|la|esta|toda\s+la)\s+semana$|^(?:como\s+(?:me\s+)?organizo|plan\s+(?:de|para))\s+(?:mi|la|esta)\s+semana$/.test(fold(text).replace(/[¿?!¡.]/g, '').trim());
}

/** Los próximos siete días y un sitio, en los más libres, para lo atrasado y lo que no tiene fecha. */
export function planWeek(tasks: TaskItem[], lists: CustomList[], sections: ListSection[], now = new Date()): ProposedBatch {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12);
  const days = Array.from({ length: 7 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i, 12));
  const plain = tasks.filter((t) => {
    if (t.deleted_at || t.isRest || t.parentId || isTaskCompleted(t, now) || getEffectiveCycleId(t, sections, lists)) return false;
    const list = lists.find((l) => l.id === t.categoryId);
    return ['simple', 'events', 'routines'].includes(getListType(list, t.categoryId)) || !list;
  });
  const dayOf = (t: TaskItem) => days.findIndex((d) => t.dueDate && new Date(t.dueDate).toDateString() === d.toDateString());
  const byDay = days.map((_, i) => plain.filter((t) => dayOf(t) === i));
  const late = plain.filter((t) => t.dueDate && new Date(t.dueDate) < new Date(now.getFullYear(), now.getMonth(), now.getDate()))
    .sort((a, b) => a.dueDate!.localeCompare(b.dueDate!));
  const undated = plain.filter((t) => !t.dueDate).sort((a, b) => Number(b.priority === 'high') - Number(a.priority === 'high') || a.created_at.localeCompare(b.created_at));

  // Lo atrasado, cuanto antes; lo demás, a los días con menos cosas. Nunca más de tres propuestas al día.
  const load = byDay.map((items) => items.length);
  const taskUpdates: ProposedTaskUpdate[] = [...late, ...undated].slice(0, 6).map((t) => {
    const free = load.map((n, i) => ({ n, i })).filter(({ i }) => i > 0 || now.getHours() < 16);
    const { i } = late.includes(t) ? free.find(({ n }) => n < 3) ?? free[0] : free.reduce((best, d) => (d.n < best.n ? d : best));
    load[i] += 1;
    return { taskId: t.id, originalTitle: t.title, dueDate: days[i].toISOString(), selected: true };
  });

  const week = byDay.flatMap((items, i) => (items.length === 0 ? [] : [
    `- **${formatRelativeDay(days[i], now)}** · ${items.length}\n  ${items.slice(0, 3).map((t) => t.title).join(', ')}${items.length > 3 ? ` y ${items.length - 3} más` : ''}`,
  ]));
  const summary = week.length > 0 ? `Esta semana tienes esto con fecha:\n\n${week.join('\n')}` : 'No tienes nada con fecha en los próximos siete días.';
  if (taskUpdates.length === 0) return { reply: `${summary}\n\nNo hay nada atrasado ni sin fecha que colocar.`, tasks: [], suggestedReplies: ['¿Por cuál empiezo?'] };
  const loose = [late.length > 0 && `${plural(late.length, 'cosa atrasada', 'cosas atrasadas')}`, undated.length > 0 && `${undated.length} sin fecha`].filter(Boolean).join(' y ');
  return {
    reply: `${summary}\n\nTienes ${loose}. ${taskUpdates.length === 1 ? 'La pondría aquí' : late.length + undated.length > 6 ? 'Empezaría por colocar estas' : 'Las repartiría así'}, en los días más libres:`,
    tasks: [], taskUpdates, suggestedReplies: ['¿Por cuál empiezo?'],
  };
}

// ── Lo que hay en una lista ─────────────────────────────────────────────────────────────────

/** «¿Qué tengo en Casa?», «qué falta por comprar», «dime la lista de la compra». */
export function answerList(text: string, tasks: TaskItem[], lists: CustomList[]): ProposedBatch | null {
  const said = fold(text).replace(/[¿?!¡.,]/g, '').trim();
  const shopping = /^(?:que\s+(?:me\s+)?(?:tengo|falta|hay|queda)\s+(?:que|por)\s+comprar|que\s+(?:me\s+)?(?:tengo|hay|falta|queda)\s+en\s+la\s+compra|(?:dime|dame|ensename|hazme|ver|abre)\s+(?:la\s+)?(?:lista\s+de\s+(?:la\s+)?)?compras?)$/.test(said);
  const name = said.match(/^(?:que|cuanto|cuanta|cuantas|cuantos)\s+(?:cosas\s+)?(?:me\s+)?(?:tengo|hay|queda|quedan|falta|faltan)\s+(?:pendiente\s+)?en\s+(?:la\s+)?(?:lista\s+)?(?:de\s+(?:la\s+)?)?(.+)$/)?.[1]
    ?? said.match(/^(?:dime|dame|ensename|ver)\s+(?:la\s+)?lista\s+(?:de\s+(?:la\s+)?)?(.+)$/)?.[1];
  const list = shopping ? lists.find((l) => isShoppingList(l.id, l))
    : name ? lists.find((l) => fold(l.name) === name) ?? lists.find((l) => fold(l.name).includes(name)) : undefined;
  if (!list) return null;
  const pending = tasks.filter((t) => t.categoryId === list.id && !t.deleted_at && !t.parentId && !t.isRest && !isTaskCompleted(t));
  const more = isShoppingList(list.id, list) ? ['Hazme la compra de siempre'] : [];
  if (pending.length === 0) return { reply: `En **${list.name}** no queda nada.`, tasks: [], suggestedReplies: more };
  const total = pending.reduce((sum, t) => sum + (Number(t.price) || 0) * (t.quantity || 1), 0);
  return {
    reply: `En **${list.name}** ${pending.length === 1 ? 'te queda 1' : `te quedan ${pending.length}`}${total > 0 ? `, unos ${formatEuro(total)}` : ''}:\n\n${pending.slice(0, 12).map((t) => `- ${t.title}${(t.quantity || 1) > 1 ? ` ×${t.quantity}` : ''}${t.price ? `, ${formatEuro(Number(t.price) * (t.quantity || 1))}` : ''}`).join('\n')}${pending.length > 12 ? `\n\nY ${pending.length - 12} más.` : ''}`,
    tasks: [], suggestedReplies: more,
  };
}

// ── La compra de siempre ────────────────────────────────────────────────────────────────────

export function asksForUsualShopping(text: string): boolean {
  return /^(?:(?:hazme|preparame|ponme|apunta|anade|dame|quiero)\s+)?(?:la\s+)?(?:lista\s+(?:de|para)\s+(?:la\s+)?)?compra\s+(?:de\s+siempre|habitual|semanal|de\s+la\s+semana|de\s+todas\s+las\s+semanas)(?:\s+con\s+precios)?$/.test(fold(text).replace(/[¿?!¡.]/g, '').trim());
}

const BASICS = ['Leche', 'Huevos', 'Pan', 'Fruta', 'Verdura', 'Yogures', 'Arroz', 'Pollo'];

/** Lo que más veces se ha comprado, con su último precio; sin historial, lo básico. */
export function usualShopping(tasks: TaskItem[], lists: CustomList[]): ProposedBatch | null {
  const list = lists.find((l) => isShoppingList(l.id, l));
  if (!list) return null;
  const inList = tasks.filter((t) => t.categoryId === list.id && !t.deleted_at && !t.parentId);
  const pending = new Set(inList.filter((t) => t.status !== 'completed').map((t) => fold(t.title)));
  const bought = new Map<string, { title: string; times: number; last: string; price?: number }>();
  for (const t of inList.filter((task) => task.status === 'completed' || (task.completionHistory?.length ?? 0) > 0)) {
    const key = fold(t.title);
    const seen = bought.get(key) ?? { title: t.title, times: 0, last: '' };
    const last = t.completed_at ?? t.created_at ?? '';
    bought.set(key, { title: t.title, times: seen.times + Math.max(1, t.completionHistory?.length ?? 0), last: last > seen.last ? last : seen.last, price: last >= seen.last ? t.price ?? seen.price : seen.price });
  }
  const usual = [...bought.entries()].filter(([key]) => !pending.has(key)).map(([, item]) => item)
    .sort((a, b) => b.times - a.times || b.last.localeCompare(a.last)).slice(0, 12);
  const known = usual.length >= 3;
  const items = known ? usual : BASICS.filter((title) => !pending.has(fold(title))).map((title) => ({ title, price: undefined }));
  if (items.length === 0) return { reply: `Ya lo tienes todo en ${list.name}.`, tasks: [] };
  return {
    reply: known ? 'Esto es lo que más compras. ¿Qué te hace falta?' : 'Aún no sé qué sueles comprar, así que empiezo por lo básico. Quita lo que no quieras:',
    tasks: items.map((item, i) => ({ id: `ai_task_${Date.now()}_${i}`, title: item.title, price: item.price, listId: list.id, listName: list.name, selected: true })),
    suggestedReplies: ['En otra lista'], review: true,
  };
}

// ── Listas que todo el mundo repite ─────────────────────────────────────────────────────────

const PLACES: [RegExp, string[]][] = [
  [/playa|piscina|costa|mar\b/, ['Bañador', 'Crema solar', 'Toalla y chanclas']],
  [/nieve|esqui|montana|monte|frio/, ['Abrigo y guantes', 'Botas', 'Ropa térmica']],
  [/avion|extranjero|fuera/, ['Pasaporte', 'Adaptador de enchufe', 'Líquidos de menos de 100 ml']],
];
const CHECKLISTS: { about: RegExp; title: string; items: (text: string) => string[] }[] = [
  {
    about: /\bmaleta\b|\bequipaje\b|\bque\s+(?:me\s+)?(?:llevo|meto)\b.*\b(?:viaje|playa|monte|montana|nieve|escapada|finde|fin de semana)\b/, title: 'Hacer la maleta',
    items: (text) => ['DNI y tarjetas', 'Billetes y reservas', 'Cargador', 'Neceser', 'Medicinas', 'Ropa interior y calcetines', 'Una muda por día', 'Pijama', ...PLACES.flatMap(([place, extra]) => (place.test(text) ? extra : []))],
  },
  {
    about: /\blimpieza\s+(?:a\s+fondo|profunda|general)\b|\blimpiar\b.*\ba\s+fondo\b/, title: 'Limpieza a fondo',
    items: () => ['Horno y campana', 'Nevera por dentro', 'Juntas del baño', 'Cristales y persianas', 'Detrás de los muebles', 'Colchón y almohadas', 'Rodapiés y enchufes'],
  },
  {
    about: /\bmudanza\b|\bmudarme\b/, title: 'Mudanza',
    items: () => ['Pedir cajas', 'Reservar la furgoneta', 'Luz, agua y gas', 'Internet', 'Cambiar la dirección del banco', 'Empadronamiento', 'Una bolsa para la primera noche'],
  },
];

/** «Ayúdame con la maleta», «qué me llevo a la playa»: un recordatorio con sus pasos, para quitar los que sobren. */
export function readyChecklist(text: string, lists: CustomList[] = []): ProposedBatch | null {
  const said = fold(text).replace(/[¿?!¡.]/g, '').trim();
  const list = HELP.test(said) ? CHECKLISTS.find(({ about }) => about.test(said)) : undefined;
  if (!list) return null;
  const home = /limpieza/i.test(list.title) ? lists.find((l) => isLimpiezaList(l.id, l)) : undefined;
  return {
    reply: 'Te propongo esto. Quita lo que no necesites:',
    tasks: [],
    action: { type: 'group_tasks', parentTitle: list.title, listId: home?.id ?? 'inbox', listName: home?.name ?? 'Bandeja de entrada', children: list.items(said).map((title, i) => ({ id: `ai_child_${Date.now()}_${i}`, title, isExisting: false, selected: true })) },
  };
}

export function answerStarter(text: string, tasks: TaskItem[], lists: CustomList[], sections: ListSection[], now = new Date()): ProposedBatch | null {
  if (asksForWeekPlan(text)) return planWeek(tasks, lists, sections, now);
  if (asksForUsualShopping(text)) return usualShopping(tasks, lists);
  return readyChecklist(text, lists);
}
