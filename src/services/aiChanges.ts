/**
 * Cambios dichos de palabra sobre lo que ya está apuntado: «mueve lo del dentista al viernes»,
 * «cancela la reunión», «la demo es a las 12», «retrasa el gimnasio una hora», «pasa el pan a Casa».
 *
 * Se entiende aquí, sin modelo: lo primero que se le pide a un asistente es que cambie lo que ya
 * hay, y apuntarlo como un recordatorio nuevo («Mueve lo del dentista al») es peor que no hacer nada.
 */
import type { AlertDef, CustomList, TaskItem } from '../models/Task';
import { leadingInfinitive, parseClockTime, parseWeekdayPhrase, timeOfDayForHour, weekdayIndex } from '../utils/aiPhrasing';
import { firstAlertTime } from '../utils/dueTime';
import { formatRelativeDay } from '../utils/format';
import { readExtendedDate } from '../utils/nlp';
import type { ProposedBatch, ProposedTaskUpdate } from './AIService';
import { matchTasks } from './aiUnderstanding';

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// ── Cuándo ──────────────────────────────────────────────────────────────────────────────────

export interface When {
  day?: Date;
  clock?: { hour: number; minute: number; /** Dicho sin «de la mañana» ni «de la tarde». */ vague: boolean };
  part?: 'morning' | 'afternoon' | 'night';
}

const PART: Record<string, When['part']> = { manana: 'morning', tarde: 'afternoon', noche: 'night' };
const GLUE = /(?<![a-záéíóúñ])(?:a|al|de|del|el|la|las|los|en|por|para|hasta|y|ya|mejor|mismo|este|esta|pr[oó]xim[oa]|sobre|lo)(?![a-záéíóúñ])|[,.]/g;

/** «el viernes a las 10», «mañana por la tarde», «al 15»… Null si en la frase hay algo más que un momento. */
export function readWhen(phrase: string, now = new Date()): When | null {
  let rest = ` ${phrase.toLowerCase().trim()} `;
  const take = (re: RegExp) => {
    const found = rest.match(re);
    if (found) rest = rest.replace(found[0], ' ');
    return found;
  };
  const inDays = (days: number) => { const d = new Date(now); d.setDate(d.getDate() + days); return d; };

  const clock = parseClockTime(rest);
  if (clock) rest = rest.replace(clock.matched, ' ');
  const today = take(/\besta (ma[ñn]ana|tarde|noche)\b/);
  const part = PART[fold((today ?? take(/\b(?:por|de|en|a) la (ma[ñn]ana|tarde|noche)\b/))?.[1] ?? '')];

  let day = today ? inDays(0) : undefined;
  if (take(/\bpasado ma[ñn]ana\b/)) day = inDays(2);
  else if (take(/\bma[ñn]ana\b/)) day = inDays(1);
  else if (take(/\bhoy\b/)) day = inDays(0);
  else {
    const weekday = /\d\s+de\s+[a-z]|\d\/\d/.test(rest) ? null : parseWeekdayPhrase(rest, now);
    if (weekday) {
      if (weekday.recurring) return null;
      day = weekday.date;
      rest = rest.replace(weekday.matched, ' ');
      // «El martes de la semana que viene»: no el de esta.
      if (take(/\b(?:de )?(?:la )?(?:semana que viene|pr[oó]xima semana)\b/)) {
        const monday = inDays(((8 - now.getDay()) % 7) || 7);
        monday.setDate(monday.getDate() + ((weekdayIndex(weekday.days[0]) + 6) % 7));
        day = monday;
      }
    } else {
      const dated = rest.replace(/\bpr[oó]xima semana\b/, 'semana que viene').replace(/\b(?:al|el)\s+(\d{1,2})(?=\s*$|\s+(?!de\b))/, 'día $1');
      const extended = readExtendedDate(dated, now);
      if (extended.cycle) return null;
      if (extended.date) {
        day = extended.date;
        rest = extended.consumed.reduce((left, re) => left.replace(re, ' '), dated);
      }
    }
  }
  if (rest.replace(GLUE, ' ').trim() || !(day || clock || part)) return null;
  return {
    day, part,
    clock: clock ? { hour: clock.hour, minute: clock.minute, vague: !part && !/am|pm|h$|de la|del|noche|tarde|:/i.test(clock.matched) && Number(clock.matched.match(/\d+/)?.[0]) <= 12 } : undefined,
  };
}

/** «una hora», «dos días», «media hora»: cuánto se mueve, en minutos. */
export function readShift(phrase: string): number | null {
  const m = fold(phrase).match(/^(\d+|un|una|dos|tres|cuatro|cinco|seis|siete|diez|media)\s+(minuto|min|hora|dia|semana)s?(?:\s+mas(?:\s+tarde)?|\s+antes)?$/);
  if (!m) return null;
  const amount = m[1] === 'media' ? 0.5 : Number(m[1]) || ({ un: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, diez: 10 } as Record<string, number>)[m[1]];
  return amount * { minuto: 1, min: 1, hora: 60, dia: 1440, semana: 10080 }[m[2] as 'hora'];
}

// ── Qué se pide ─────────────────────────────────────────────────────────────────────────────

export interface Change {
  /** Cómo se nombra el recordatorio: «lo del dentista». */
  what: string;
  when?: When;
  shift?: number;
  remove?: true;
  rename?: string;
  list?: { id: string; name: string };
  urgent?: true;
  /** «La cena es el viernes» también puede ser algo nuevo: solo vale si el recordatorio encaja entero. */
  strict?: true;
}

const VERBS = 'mueve|cambia|pasa|traslada|pon|deja|aplaza|pospon|retrasa|adelanta|reprograma';
const INFINITIVES: Record<string, string> = {
  mover: 'mueve', cambiar: 'cambia', pasar: 'pasa', trasladar: 'traslada', poner: 'pon', dejar: 'deja',
  aplazar: 'aplaza', posponer: 'pospon', retrasar: 'retrasa', adelantar: 'adelanta', reprogramar: 'reprograma',
};
const REMOVE = /^(?:cancela|anula|elimina|borra|quita|olvida)(?:me)?\s+(?=\S)|^olvidate\s+de\s+|^ya\s+no\s+(?:hace\s+falta|hay\s+que|tengo\s+que|voy\s+a|quiero|necesito|tengo)\s+/;

/** Parte «lo del dentista | al viernes a las 10» por donde empieza lo que «read» entiende, dejando el trozo más largo. */
function splitTail<T>(body: string, read: (tail: string) => T | null): { what: string; value: T } | null {
  const words = body.split(/\s+/);
  for (let i = 1; i < words.length; i++) {
    const value = read(words.slice(i).join(' '));
    if (value) return { what: words.slice(0, i).join(' ').replace(/\s+(?:mejor|a|al|para)$/i, ''), value };
  }
  return null;
}

export function readChange(text: string, lists: CustomList[] = [], now = new Date()): Change | null {
  const asked = /^\W*(?:(?:oye|pues|vale|bueno|por favor|porfa)[\s,¿¡]+)*(?:me\s+)?(?:puedes|podr[ií]as|puedo|quiero|quisiera|necesito|me gustar[ií]a|vamos a)\s+/i;
  const mayBeInfinitive = asked.test(text);
  const clean = text.replace(/[¿¡?!]/g, '').trim().replace(/[.\s]+$/, '')
    .replace(/^(?:(?:oye|pues|vale|bueno|ah|ay|y|por favor|porfa|al final|finalmente|mira|que)[\s,]+)+/i, '')
    .replace(asked, '').replace(/[\s,]+(?:por favor|porfa|gracias)$/i, '');
  const folded = fold(clean);
  if (folded.length !== clean.length) return null;

  // Quitar
  const removing = folded.match(REMOVE) ?? (mayBeInfinitive ? folded.match(/^(?:cancelar|anular|eliminar|borrar|quitar)\s+/) : null);
  if (removing) return { what: clean.slice(removing[0].length), remove: true };

  // Urgente
  const urgent = clean.match(/^(?:marca|pon)\s+(.+?)\s+(?:como|en|con)\s+(?:muy\s+)?(?:urgente|importante|prioridad\s+alta|prioritari[oa])$/i)
    ?? clean.match(/^pon(?:le)?\s+(?:mucha\s+)?prioridad(?:\s+alta)?\s+a\s+(.+)$/i);
  if (urgent) return { what: urgent[1], urgent: true };
  const isUrgent = clean.match(/^(.+?)\s+(?:es|son)\s+(?:muy\s+|lo\s+m[aá]s\s+)?(?:urgentes?|importantes?|prioritari[oa]s?)$/i);
  if (isUrgent) return { what: isUrgent[1], urgent: true, strict: true };

  const when = (tail: string) => readWhen(tail, now);
  const list = (tail: string) => {
    const name = fold(tail).match(/^(?:a|al|en|para)\s+(?:la\s+|el\s+)?(?:lista\s+)?(?:de\s+(?:la\s+)?)?(.+)$/)?.[1];
    return lists.find((l) => name && !l.isFolder && !l.smartFilter && fold(l.name) === name) ?? null;
  };

  // «Mueve X al viernes», «retrasa X una hora», «pasa X a Casa», «cambia X por Y»
  const first = folded.split(/\s+/)[0];
  const infinitive = INFINITIVES[first];
  const verb = infinitive && (mayBeInfinitive || /^(?:aplaza|pospone|retrasa|adelanta|reprograma)r$/.test(first)) ? infinitive
    : first.match(new RegExp(`^(${VERBS})(?:me)?$`))?.[1];
  if (verb) {
    const body = clean.slice(first.length).trim().replace(/^(?:la\s+(?:hora|fecha)|el\s+d[ií]a)\s+(?:de\s+|del\s+)/i, '');
    if (!body) return null;
    if (/^(?:retrasa|aplaza|pospon|adelanta)$/.test(verb)) {
      const shifted = splitTail(body, readShift);
      if (shifted) return { what: shifted.what, shift: verb === 'adelanta' ? -shifted.value : shifted.value };
    }
    const moved = splitTail(body, when);
    if (moved) return { what: moved.what, when: moved.value };
    const placed = splitTail(body, list);
    if (placed) return { what: placed.what, list: placed.value };
    const renamed = verb === 'cambia' ? body.match(/^(.+?)\s+por\s+(\D+)$/i) : null;
    if (renamed) return { what: renamed[1], rename: renamed[2] };
    return /^(?:retrasa|aplaza|pospon|reprograma)$/.test(verb) ? { what: body } : null;
  }

  // «Me han cambiado el dentista al martes», «mejor lo del dentista el lunes»
  const told = clean.match(/^(?:(?:me|nos)\s+)?(?:han|(?:he|hemos)\s+(?=movido|aplazado|retrasado|adelantado))\s*(?:cambiado|movido|pasado|retrasado|aplazado|adelantado)\s+(.+)$/i)
    ?? clean.match(/^mejor\s+(.+)$/i);
  const toldWhen = told && splitTail(told[1], when);
  if (toldWhen) return { what: toldWhen.what, when: toldWhen.value };

  // «El dentista mejor el lunes a las 9», «la demo es a las 12»
  const after = clean.match(/^(.+?)\s+(mejor|es|ser[aá]|va\s+a\s+ser|queda|se\s+(?:retrasa|adelanta|pasa|cambia|mueve|aplaza)|(?:lo|la|los|las)\s+(?:dejo|dejamos|paso|muevo|cambio|hago))\s+(.+)$/i);
  const afterWhen = after && when(after[3]);
  if (after && afterWhen) return { what: after[1], when: afterWhen, ...(/^(?:es|ser|va)/i.test(after[2]) ? { strict: true as const } : {}) };
  return null;
}

// ── A qué recordatorio, y cómo queda ────────────────────────────────────────────────────────

/** El momento nuevo, contando con el que tenía: «a las 8» de algo que era a las 21:00 son las 20:00. */
function moveTo(task: TaskItem, when: When, now: Date): Pick<ProposedTaskUpdate, 'dueDate' | 'timeOfDay' | 'time'> {
  const alert = firstAlertTime(task);
  const due = new Date(when.day ?? task.dueDate ?? now);
  let time = alert ?? undefined;
  if (when.clock) {
    let { hour } = when.clock;
    const evening = /\bcen/i.test(task.title);
    if (when.clock.vague && (alert || evening)) {
      const before = alert ? Number(alert.slice(0, 2)) : 21;
      const other = hour >= 12 ? hour - 12 : hour + 12;
      if (other < 24 && Math.abs(other - before) < Math.abs(hour - before)) hour = other;
    }
    time = `${String(hour).padStart(2, '0')}:${String(when.clock.minute).padStart(2, '0')}`;
  } else if (when.part) time = undefined;
  const [h, m] = time ? time.split(':').map(Number) : [12, 0];
  due.setHours(h, m, 0, 0);
  return { dueDate: due.toISOString(), timeOfDay: when.part ?? (time ? timeOfDayForHour(h) : task.timeOfDay), time };
}

const spokenMoment = (update: Pick<ProposedTaskUpdate, 'dueDate' | 'time' | 'timeOfDay'>, now: Date) => {
  const date = new Date(update.dueDate!);
  const relative = formatRelativeDay(date, now).toLowerCase();
  const day = /\d/.test(relative) ? date.toLocaleDateString('es-ES', { day: 'numeric', month: 'long' }) : relative;
  const part = update.time || !update.timeOfDay ? '' : { morning: ' por la mañana', afternoon: ' por la tarde', night: ' por la noche' }[update.timeOfDay];
  return `${/^(?:hoy|mañana|ayer)$/.test(day) ? 'a' : 'al'} ${day}${update.time ? ` a las ${update.time.replace(/^0/, '')}` : part}`;
};

/** Los recordatorios de los que se habla. Con el título entre comillas o escrito tal cual, solo ese. */
function find(change: Change, tasks: TaskItem[], now: Date): TaskItem[] {
  const what = change.what.replace(/[«»"“”]/g, '').trim();
  const exact = tasks.filter((t) => !t.deleted_at && t.status !== 'completed' && fold(t.title) === fold(what));
  if (exact.length > 0) return exact.slice(0, 1);
  const found = matchTasks(what, tasks, now);
  if (!change.strict) return found;
  const said = new Set(fold(what).split(/\W+/).map((w) => w.slice(0, 5)));
  return found.filter((t) => fold(t.title.replace(/^\S+(?:ar|er|ir)(?:me|te|se)?\s+/i, '')).split(/\W+/).filter((w) => w.length > 3).every((w) => said.has(w.slice(0, 5))));
}

/** La propuesta para un cambio dicho de palabra, o null si la frase no es un cambio (o no se sabe de qué habla). */
export function answerChange(text: string, tasks: TaskItem[], lists: CustomList[], now = new Date()): ProposedBatch | null {
  const change = readChange(text, lists, now);
  if (!change) return null;
  const matches = find(change, tasks, now);
  const what = change.what.replace(/[«»"“”]/g, '').trim();

  if (matches.length === 0) {
    // «Cancela», «borra», «aplaza»: nadie se apunta eso así, de modo que se dice que no está.
    if (change.strict || !/^\W*(?:cancela|anula|elimina|borra|aplaza|posp[oó]n|retrasa|reprograma)(?:me)?\s/i.test(text)) return null;
    const task = capital(text.trim().replace(/^\W+/, '').replace(/^(\S+?)(?:me)?\s/, (_, verb: string) => `${fold(verb) === 'pospon' ? 'posponer' : `${verb.toLowerCase()}r`} `));
    return { reply: `No encuentro ${/^(?:lo|la|el|los|las)\b/i.test(what) ? what : `«${what}»`} entre lo pendiente.`, tasks: [], suggestedReplies: [`Apunta «${task}»`, '¿Qué tengo hoy?'] };
  }
  if (matches.length > 1) {
    return {
      reply: `¿Cuál de estos?\n\n${matches.map((t) => `- ${t.title}`).join('\n')}`,
      tasks: [],
      suggestedReplies: matches.map((t) => text.replace(change.what, `«${t.title}»`).replace(/^\W+/, '')),
    };
  }

  const [task] = matches;
  const propose = (reply: string, patch: Partial<ProposedTaskUpdate>, more: string[] = []): ProposedBatch => ({
    reply, tasks: [], taskUpdates: [{ taskId: task.id, originalTitle: task.title, selected: true, ...patch }], suggestedReplies: more,
  });
  const name = `**${task.title}**`;
  if (change.remove) return propose(`¿Elimino ${name}?`, { deleted: true });
  if (change.urgent) return propose(`¿Marco ${name} como urgente?`, { priority: 'high' });
  if (change.list) return propose(`¿Paso ${name} a ${change.list.name}?`, { listId: change.list.id, listName: change.list.name });
  if (change.rename) {
    const article = /^(?:lo\s+de(?:l|\s+la)?|el|la|los|las|un|una|mi)\s+/i;
    const [from, to] = [what.replace(article, ''), change.rename.replace(article, '')];
    const at = fold(task.title).indexOf(fold(from));
    const title = capital(!leadingInfinitive(change.rename) && at > 0 ? task.title.slice(0, at) + to + task.title.slice(at + from.length) : change.rename);
    return propose(`¿Le cambio el nombre a ${name}?`, { newTitle: title });
  }
  if (change.shift !== undefined) {
    if (!task.dueDate) return null;
    const alert = firstAlertTime(task);
    const due = new Date(task.dueDate);
    due.setHours(...((alert ?? '12:00').split(':').map(Number) as [number, number]), 0, 0);
    due.setMinutes(due.getMinutes() + change.shift);
    const time = alert || change.shift % 1440 ? `${String(due.getHours()).padStart(2, '0')}:${String(due.getMinutes()).padStart(2, '0')}` : undefined;
    const patch = { dueDate: due.toISOString(), time, timeOfDay: time ? timeOfDayForHour(due.getHours()) : task.timeOfDay };
    return propose(`¿Paso ${name} ${spokenMoment(patch, now)}?`, patch);
  }
  // «Aplaza lo del dentista», sin decir cuándo: se propone el día siguiente y se deja contestar con otro día.
  const nextDay = new Date(Math.max(now.getTime(), new Date(task.dueDate ?? now).getTime()));
  nextDay.setDate(nextDay.getDate() + 1);
  const patch = moveTo(task, change.when ?? { day: nextDay }, now);
  return propose(`¿Paso ${name} ${spokenMoment(patch, now)}?`, patch, change.when ? [] : ['Mejor el lunes', 'La semana que viene']);
}

/** Los avisos que le quedan al recordatorio con su momento nuevo: el de hora fija va con la hora, o se quita si ya no la tiene. */
export function alertsAfter(task: TaskItem | undefined, { time, timeOfDay }: ProposedTaskUpdate): AlertDef[] | undefined {
  const others = (task?.alerts ?? []).filter((a) => a.type !== 'at_time');
  if (time) return [...others, { id: `alert_${Date.now()}`, type: 'at_time', time, label: 'En el momento' }];
  return timeOfDay && others.length !== (task?.alerts?.length ?? 0) ? others : undefined;
}

/** «Mejor el jueves», «a las 11»: contesta a «¿Paso X a mañana?» con otro momento. */
export function rephraseChange(text: string, updates: ProposedTaskUpdate[] | undefined): string | null {
  const said = text.replace(/[¿?¡!]/g, '').trim().replace(/^(?:no|y si)[\s,]+/i, '');
  const when = updates?.length === 1 && !updates[0].deleted && updates[0].dueDate ? readWhen(said) : null;
  if (!when) return null;
  // Lo que no se dice se queda como estaba en la propuesta: el día o la hora.
  const [update] = updates!;
  const day = when.day ? '' : ` ${new Date(update.dueDate!).toLocaleDateString('es-ES', { day: 'numeric', month: 'long' })}`;
  const time = when.clock || when.part || !update.time ? '' : ` a las ${update.time}`;
  return `Mueve «${update.originalTitle}»${day} ${said}${time}`;
}
