import type { CustomCycle, CustomList, ListSection, TaskItem } from '../models/Task';
import { isTaskCompleted } from '../store/useAppStore';
import { getEffectiveCycleId } from '../utils/sectionRoutine';
import { collectToday, groupByList, pickStarters, type TodayItem } from './aiPlanning';

/**
 * Comprensión de lo que se dice al asistente antes de intentar apuntar nada.
 *
 * Las personas hablan con prisa, dictan sin puntuación, escriben «q tngo oy», se ríen, se enfadan
 * o dicen «da igual». Antes casi todo eso acababa convertido en un recordatorio («¿Apunto
 * “Jajaja”?», «¿Apunto “No me entiendes”?») o en la misma respuesta de siempre. Aquí se decide,
 * con reglas pensadas para frases imprecisas, si el mensaje es conversación, una consulta, un «ya
 * lo he hecho» o, solo si no es nada de eso, algo que apuntar.
 */

// ---------------------------------------------------------------- normalización

const SMS: Record<string, string> = {
  q: 'que', k: 'que', ke: 'que', qe: 'que', xq: 'porque', pq: 'porque', porq: 'porque', xk: 'porque',
  tb: 'tambien', tmb: 'tambien', tbn: 'tambien', d: 'de', x: 'por', xa: 'para', pa: 'para',
  ns: 'no se', nse: 'no se', toy: 'estoy', tngo: 'tengo', tng: 'tengo', oy: 'hoy', aki: 'aqui',
  ase: 'hace', ases: 'haces', grax: 'gracias', grcs: 'gracias', grs: 'gracias', thx: 'gracias', ty: 'gracias',
  vl: 'vale', ok: 'vale', oki: 'vale', okey: 'vale', okay: 'vale', okis: 'vale', dale: 'vale',
  bn: 'bien', mñn: 'manana', mñ: 'manana', mnn: 'manana', mñna: 'manana', finde: 'fin de semana',
  cdo: 'cuando', cnd: 'cuando', qtal: 'que tal', salu2: 'saludos', bss: 'besos', tq: 'te quiero',
};

/** Minúsculas, sin tildes ni signos, abreviaturas de chat expandidas y espacios colapsados. */
export function normalizeSpoken(text: string): string {
  const base = text
    .toLowerCase()
    .replace(/ñ/g, '\u0001') // conserva la ñ (año ≠ ano) mientras se quitan las tildes
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\u0001/g, 'ñ')
    .replace(/[^a-z0-9ñ\s:.,/€-]/g, ' ')
    .replace(/[.,]+(?=\s|$)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return base.split(' ').map(w => SMS[w] ?? w).join(' ').replace(/\s+/g, ' ').trim();
}

// Muletillas que no cambian el sentido: «oye pues mira, a ver, ¿qué tengo hoy?».
const FILLER = /^(?:(?:oye|eh+|em+|ehm+|mm+|hm+|pues|bueno|buah|bua|vale|venga|mira|a ver|o sea|osea|tio|tia|colega|hey|ey|che|en plan|es que|y|ademas|entonces|vamos|nada|porfa|por favor|please|plis|perdona|disculpa|una cosa|otra cosa|una pregunta|oye una cosa)\s+)+/;
const TRAILING = /(?:\s+(?:porfa|por favor|please|plis|vale|eh|vamos|tio|tia|anda|venga))+$/;

/** El mensaje sin muletillas al principio ni coletillas al final (si queda algo). */
export function coreOf(normalized: string): string {
  let s = normalized;
  for (let i = 0; i < 4; i++) {
    const next = `${s} `.replace(FILLER, '').trim().replace(TRAILING, '').trim();
    if (!next || next === s) break; // si solo había muletillas, se queda como estaba
    s = next;
  }
  return s;
}

// ---------------------------------------------------------------- intención

export type ChatIntent =
  | { kind: 'gibberish' }
  | { kind: 'laugh' }
  | { kind: 'thanks' }
  | { kind: 'ack' }
  | { kind: 'no' }
  | { kind: 'cancel' }
  | { kind: 'bye' }
  | { kind: 'greeting' }
  | { kind: 'howareyou' }
  | { kind: 'capabilities' }
  | { kind: 'identity' }
  | { kind: 'frustration' }
  | { kind: 'confused' }
  | { kind: 'repeat' }
  | { kind: 'time' }
  | { kind: 'date' }
  | { kind: 'venting' }
  | { kind: 'unmotivated' }
  | { kind: 'smalltalk'; topic: 'joke' | 'love' | 'bored' | 'test' | 'compliment' | 'weather' }
  | { kind: 'vague' }
  | { kind: 'loneTime'; when: string }
  | { kind: 'query'; scope: 'tomorrow' | 'week' | 'overdue' | 'count' | 'doneToday' }
  | { kind: 'done'; what: string };

/** Verbos y fórmulas de «apunta esto»: si aparecen, el mensaje es algo que apuntar (o cambiar). */
const TASK_CUE = /\b(apunta(?:me|lo)?|anota(?:me|lo)?|añade(?:me|lo)?|anade|agrega|crea(?:me)?|recuerdame|recordarme|recuerda(?:me)?\s+que|pon(?:me|lo|le)?|mete(?:me|lo)?|programa|avisame|tengo\s+que|tienes\s+que|hay\s+que|debo|deberia|necesito|quiero\s+(?:apuntar|añadir|anadir|crear|que\s+me)|no\s+(?:me\s+)?(?:olvides|dejes)|comprar|llamar|pagar|enviar|mandar|escribir\s+a|pedir|reservar|cita|recoger|llevar|devolver|sacar|limpiar|lavar|fregar|ordenar|estudiar|entregar|preparar|revisar|terminar\s+de)\b/;

const KEYBOARD = /(asdf|sdfg|dfgh|fghj|ghjk|hjkl|jklñ|qwer|wert|erty|rtyu|tyui|yuio|uiop|zxcv|xcvb|cvbn|vbnm|ñlkj|lkjh|kjhg|poiu|mnbv)/;

function isGibberish(core: string): boolean {
  if (!core) return true;
  const words = core.split(' ');
  if (/^[^a-zñ0-9]*$/.test(core)) return true; // solo signos o emojis
  if (words.length === 1 && core.length === 1) return true;
  if (/^(test|testing|prueba|probando|probando probando|hola test)$/.test(core)) return false; // smalltalk
  return words.every(w =>
    KEYBOARD.test(w)
    || /^(.)\1{2,}$/.test(w) && !/^m+$/.test(w) && !/^h+$/.test(w) // «aaaa», «zzzz»
    || (w.length >= 4 && !/[aeiouy]/.test(w) && !/^\d/.test(w)) // «sdfghk», «grrr» sin vocales
    || /^[bcdfghjklmnñpqrstvwxz]{5,}$/.test(w),
  );
}

const has = (re: RegExp, s: string) => re.test(s);

/**
 * Decide qué es el mensaje. Devuelve null si parece algo que apuntar o una petición que ya
 * resuelven otras partes del asistente (cambiar, borrar, mover, entrenos…).
 */
export function understand(text: string): ChatIntent | null {
  const n = normalizeSpoken(text);
  const core = coreOf(n);
  const rawHasQuestion = /\?|¿/.test(text);
  const taskCue = TASK_CUE.test(core);

  // Risas (antes que el teclado aporreado: «jsjsjs» no tiene vocales y no es ruido)
  if (/^(?:(?:j[aeiou]){2,}j?|(?:ha){2,}h?|(?:he){2,}|(?:js){2,}j?|xd+|lol|lmao|jsjs\w*|xdd+|jaj\w*)(?:\s+(?:j[aeiou]){2,}\w*|\s+xd+)*$/.test(core)) return { kind: 'laugh' };
  if (isGibberish(core) && !/^(mm+|hm+|eh+)$/.test(core)) {
    if (/^[^a-zñ0-9]*$/.test(n) && /\?/.test(text)) return { kind: 'confused' }; // «???»
    if (/^[^a-zñ0-9]*$/.test(n) && /[\u{1F600}-\u{1F64F}\u{1F44D}\u{2764}\u{1F60A}\u{1F642}]/u.test(text)) return { kind: 'ack' };
    return { kind: 'gibberish' };
  }
  if (/^(mm+|hm+|eh+|em+|uf+|buf+|pff+|ay+)$/.test(core)) return rawHasQuestion ? { kind: 'confused' } : { kind: 'vague' };


  // Cancelar / olvidar
  if (/^(olvidalo|olvida|olvida(?:lo)? todo|olvidate|dejalo|dejalo estar|da igual|no importa|nada nada|nada olvidalo|cancela(?:r|lo)?|para|parar|stop|basta|ya esta|ya no|no hace falta|no lo apuntes|no apuntes nada|nada de eso|ignoralo|ignora eso|borra eso|quita eso|deshaz(?: eso)?|me equivoque)$/.test(core)) return { kind: 'cancel' };

  // Gracias
  if (/^(muchas |mil |muchisimas )?gracias(?: (?:majo|maja|crack|tio|tia|guapo|guapa|eh|de verdad|por todo|por la ayuda|igualmente))*$/.test(core)
    || /^(genial|perfecto|estupendo|guay|de lujo|top|chachi|fenomenal|buenisimo|que bien|muy bien|bien hecho|great|nice|eres (?:un|una) crack|crack|maquina|gracias genial|genial gracias|perfecto gracias|vale gracias|ok gracias)$/.test(core)) return { kind: 'thanks' };

  // Despedidas
  if (/^(adios|hasta luego|hasta mañana|hasta otra|chao|chau|ciao|agur|nos vemos|me voy|bye|buenas noches me voy|me piro|me largo|luego hablamos|hablamos)$/.test(core)) return { kind: 'bye' };

  // Sí / no sueltos (sin propuesta pendiente: eso lo resuelve answerPendingProposal antes)
  if (/^(vale|si|sip|sii+|claro|venga|de acuerdo|entendido|perfecto|bien|aja|okey|hecho|guay|eso es|exacto|correcto|ya|ya veo|ah vale|ah ok|ah)$/.test(core)) return { kind: 'ack' };
  if (/^(no|nop|nope|noo+|nada|pues nada|nada mas|ninguno|ninguna|tampoco|para nada|que va|ni idea|no se|nose|no gracias|no hace falta nada)$/.test(core)) return { kind: 'no' };

  // Saludo / cómo estás / quién eres / qué sabes hacer
  if (/^(hola+|holi+s?|ola|buenas|buenos dias|buenas tardes|buenas noches|hey|ey|hello|hi|epa|aupa|kaixo|que pasa|que hay|hola hola|hola que tal|hola buenas|hola buenos dias)(?: (?:hola|buenas|que tal|como estas|como vas|como va))*$/.test(core) && !taskCue) {
    return /que tal|como estas|como vas|como va/.test(core) ? { kind: 'howareyou' } : { kind: 'greeting' };
  }
  if (/^(que tal|como estas|como vas|como va todo|como te va|que tal estas|como andas|todo bien|bien y tu|y tu|tu|que tal tu|estas bien|que hace|que haces|que tal todo|que cuentas)$/.test(core)) return { kind: 'howareyou' };
  if (/^(quien eres|que eres|eres una ia|eres un robot|eres humano|eres una persona|como te llamas|tienes nombre|eres chatgpt|eres gemini|con quien hablo)$/.test(core)) return { kind: 'identity' };
  if (/^(ayuda|ayudame|help|socorro|que puedes hacer|que sabes hacer|para que sirves|que haces|como funciona(?:s| esto)?|como te uso|que te puedo (?:pedir|decir)|que hago contigo|instrucciones|opciones|menu|comandos|que mas puedes hacer|en que me ayudas|en que me puedes ayudar)$/.test(core)) return { kind: 'capabilities' };

  // Frustración con el asistente
  if (!taskCue && has(/\b(no me (?:entiendes|has entendido|estas entendiendo|escuchas|haces caso)|no es eso|eso no es|no era eso|te equivocas|te has equivocado|lo has hecho mal|esta mal|estas mal|mal hecho|que dices|que estas diciendo|no tiene sentido|no sirves|inutil|tonto|tonta|idiota|estupido|estupida|torpe|pesado|pesada|cansino|cansina|que pesado|otra vez lo mismo|siempre lo mismo|me repites|no me repitas|ya te lo he dicho|te lo acabo de decir|no lo pillas|no lo has pillado|joder|hostia|me cago|mierda|no funcionas|vaya ia|menuda ia|que mal)\b/, core)) return { kind: 'frustration' };

  // No entiendo / repite
  if (/^(que|como|eh|perdona|perdon|disculpa|no entiendo|no te entiendo|no te he entendido|no lo entiendo|que quieres decir|a que te refieres|explicate|explicamelo|explicamelo mejor|mas claro|no se a que te refieres|que significa eso|como que|y eso|el que|que es eso)$/.test(core)) return { kind: 'confused' };
  if (/^(repite|repitelo|repitemelo|otra vez|dilo otra vez|que has dicho|que dijiste|vuelve a decirlo|puedes repetir(?:lo)?|lo de antes|lo ultimo|como era)$/.test(core)) return { kind: 'repeat' };

  // Hora y fecha
  if (/^(que hora es|que hora tenemos|me dices la hora|hora|la hora)$/.test(core)) return { kind: 'time' };
  if (/^(que dia es(?: hoy)?|a que dia estamos|a cuanto estamos|que fecha es(?: hoy)?|en que dia estamos|que dia de la semana es|hoy que dia es|fecha de hoy|dia de hoy|en que mes estamos|que mes es)$/.test(core)) return { kind: 'date' };

  // Consultas sobre sus recordatorios (antes de mirar «tengo que», que es apuntar)
  const asks = rawHasQuestion || /^(que|cuales|cuantas|cuantos|dime|ensename|muestrame|enseñame|dame|lista|listame|y)\b/.test(core);
  if (asks && /\b(mañana|manana)\b/.test(core) && /\b(tengo|hay|toca|me toca|queda|pendiente|pendientes|planes|plan|agenda|que hago|tareas|recordatorios|lo de)\b/.test(core) && !/\b(apunta|recuerdame|pon|añade)\b/.test(core)) return { kind: 'query', scope: 'tomorrow' };
  if (asks && /\b(semana|esta semana|los proximos dias|estos dias|proximos dias)\b/.test(core) && /\b(tengo|hay|toca|queda|pendiente|pendientes|planes|agenda|tareas|recordatorios|me espera)\b/.test(core)) return { kind: 'query', scope: 'week' };
  if (/\b(se me ha pasado|se me han pasado|se me paso|se me pasaron|atrasad[oa]s?|retrasad[oa]s?|vencid[oa]s?|caducad[oa]s?|con retraso|que tengo sin hacer|que me he dejado|que he olvidado|que se me olvido|que se me ha olvidado|lo que llevo arrastrando|que llevo arrastrando)\b/.test(core) && !taskCue) return { kind: 'query', scope: 'overdue' };
  if (/^(?:cuantas?|cuantos?)\b/.test(core) && /\b(quedan|queda|tengo|hay|me faltan|faltan|pendientes)\b/.test(core) && !/\b(he hecho|llevo hechas|hice|complet)/.test(core)) return { kind: 'query', scope: 'count' };
  if (/\b(que he hecho|que llevo hecho|que he completado|cuantas he hecho|cuantas llevo|lo que he hecho|que he terminado|cuanto he hecho)\b/.test(core) && /\b(hoy|ya|hasta ahora|de momento)?\b/.test(core)) return { kind: 'query', scope: 'doneToday' };

  // «Ya he comprado el pan», «acabo de llamar al dentista», «hecho lo de los platos»
  const workout = /\b(kg|kilos|series|serie|reps|repeticiones|gimnasio|gym|entreno|entrenamiento|press|sentadilla)\b|\d+\s*x\s*\d+/.test(core);
  if (!workout) {
    const done = core.match(/^(?:ya\s+)?(?:he|hemos)\s+((?:\w+(?:ado|ido|to|cho|sto|so|ierto))\b.*)$/)
      || core.match(/^(?:ya\s+)?acabo\s+de\s+(.+)$/)
      || core.match(/^(?:ya\s+)?(?:he\s+)?(?:terminado|acabado|completado|hecho)\s+(?:lo\s+de\s+|con\s+)?(.+)$/)
      || core.match(/^(?:listo|lista|hecho|hecha|terminado|terminada|ya esta|tachalo|tacha|marca)\s+(?:lo\s+de\s+|el\s+|la\s+|los\s+|las\s+)?(.+)$/)
      || core.match(/^(?:lo\s+de\s+)?(.+?)\s+(?:ya\s+)?(?:esta|estan)\s+(?:hech[oa]s?|list[oa]s?|terminad[oa]s?)$/)
      || core.match(/^(?!.*\b(?:otra|la|una|de|mi|esta|nueva|que|cada) lista$)(.+?)\s+(?:hecho|hecha|listo|lista|ok|terminado|terminada|check|tachado)$/)
      || core.match(/^ya\s+((?:\w+(?:e|i|o|amos|imos))\s+.+)$/); // «ya compré el pan», «ya llamé al dentista»
    if (done && done[1]) done[1] = done[1].replace(/^lo\s+del?\s+/, '');
    if (done && done[1] && done[1].split(' ').length <= 10 && !/^(no|me|te|se|lo|la|le|nos|os)\b/.test(done[1]) && !/\b(que|si|cuando|porque)\b.*\b(apunta|recuerdame)\b/.test(done[1])) {
      return { kind: 'done', what: done[1].trim() };
    }
  }

  // Ánimo
  if (!taskCue && /\b(estoy|me siento|ando|voy|llevo un dia|vaya dia|que dia|menudo dia|hoy ha sido|estoy muy|me encuentro)\b/.test(core)
    && /\b(cansad[oa]|agotad[oa]|reventad[oa]|muert[oa]|fatal|mal|triste|deprimid[oa]|de bajon|bajon|agobiad[oa]|estresad[oa]|saturad[oa]|nervios[oa]|ansios[oa]|harto|harta|quemad[oa]|enfadad[oa]|rayad[oa]|chof|hecho polvo|hecha polvo|sin energia|largo|duro|horrible|malo|de mal humor|enferm[oa]|malit[oa]|con fiebre|resfriad[oa])\b/.test(core)) return { kind: 'venting' };
  if (/^(?:uf\s+)?(vaya|menudo|que|menuda)\s+(dia|semana|tarde|mañana|manana|nochecita|tela|racha)(?:\s+llevo)?$/.test(core)) return { kind: 'venting' };
  if (!taskCue && /\b(no puedo mas|no aguanto|estoy hasta arriba|tengo mucho lio|no llego a todo|demasiadas cosas|me agobia|me estresa|estoy desbordad[oa])\b/.test(core)) return { kind: 'venting' };
  if (!taskCue && /\b(no tengo ganas|que pereza|me da pereza|pereza|no me apetece(?: nada)?|sin ganas|no me motivo|no tengo energia|no se por donde empezar|motivame|animame|dame animos)\b/.test(core)) return { kind: 'unmotivated' };

  // Charla
  if (/\b(chiste|algo gracioso|hazme reir)\b/.test(core)) return { kind: 'smalltalk', topic: 'joke' };
  if (/^(te quiero|te amo|me caes bien|eres (?:mi )?(?:amig[oa]|lo mejor)|te adoro|mua+|besos?|un beso)$/.test(core)) return { kind: 'smalltalk', topic: 'love' };
  if (/^(eres (?:genial|muy list[oa]|un sol|lo mas|increible|la leche)|que list[oa]|me gustas|me encantas|buen trabajo|muy bien hecho)$/.test(core)) return { kind: 'smalltalk', topic: 'compliment' };
  if (/^(me aburro|que aburrimiento|estoy aburrid[oa]|no se que hacer)$/.test(core)) return { kind: 'smalltalk', topic: 'bored' };
  if (/^(test|testing|prueba|probando|probando probando|esto funciona|funcionas|me oyes|me escuchas|estas ahi|hay alguien|hola test|1 2 3|uno dos tres)$/.test(core)) return { kind: 'smalltalk', topic: 'test' };
  if (/\b(que tiempo hace|va a llover|hace frio|hace calor|el tiempo hoy)\b/.test(core) && !taskCue) return { kind: 'smalltalk', topic: 'weather' };

  // Solo muletillas: «eh pues bueno a ver», «o sea»
  if (!`${core} `.replace(FILLER, '').trim()) return { kind: 'vague' };

  // Referencias sin nada a qué referirse, o solo un momento («mañana», «a las 5»)
  if (/^(eso|esto|lo otro|lo de antes|lo de siempre|lo mismo|lo que te dije|aquello|lo de ayer|eso mismo|lo que hablamos|el otro|la otra|lo de)$/.test(core)) return { kind: 'vague' };
  const lone = core.match(/^(?:para\s+)?((?:pasado\s+)?ma(?:ñ|n)ana|hoy|esta tarde|esta noche|el lunes|el martes|el miercoles|el jueves|el viernes|el sabado|el domingo|luego|despues|mas tarde|a las \d{1,2}(?::\d{2})?(?: de la (?:mañana|tarde|noche))?|el finde|el fin de semana|la semana que viene)$/);
  if (lone) return { kind: 'loneTime', when: lone[1] };

  return null;
}

// ---------------------------------------------------------------- buscar una tarea por cómo se nombra

const STOP = new Set('el la los las un una unos unas de del al a en y o con para por mi mis tu su lo que ya he has ha hemos acabo esta este esto eso hoy ayer'.split(' '));
const stem = (w: string) => (w.length >= 5 ? w.slice(0, 5) : w.replace(/(es|s)$/, ''));
const tokens = (s: string) => normalizeSpoken(s).split(' ').filter(w => w && !STOP.has(w) && !/^\d+$/.test(w)).map(stem);

/** Tareas pendientes que encajan con «comprado el pan», «lo de los platos»… mejor primero. */
export function matchTasks(what: string, tasks: TaskItem[], now = new Date()): TaskItem[] {
  const q = tokens(what);
  if (!q.length) return [];
  const scored = tasks
    .filter(t => !t.deleted_at && !t.isRest && !isTaskCompleted(t, now))
    .map(t => {
      const tt = tokens(t.title);
      if (!tt.length) return { t, score: 0 };
      const hit = (w: string) => q.some(x => x === w || (x.length >= 4 && w.length >= 4 && (x.startsWith(w) || w.startsWith(x))));
      const hits = tt.filter(hit).length;
      // Con solo el verbo no basta: «he comprado bombillas» no es «Comprar pan».
      if (tt.length > 1 && /^\S+(?:[aei]r|[aei]r(?:me|te|se|lo|la))\s/i.test(t.title.trim()) && !tt.slice(1).some(hit)) return { t, score: 0 };
      return { t, score: hits / tt.length + hits * 0.15 };
    })
    .filter(x => x.score >= 0.5)
    .sort((a, b) => b.score - a.score || (a.t.parentId ? 1 : 0) - (b.t.parentId ? 1 : 0));
  if (!scored.length) return [];
  const best = scored[0].score;
  return scored.filter(x => x.score >= best - 0.05).map(x => x.t).slice(0, 4);
}

// ---------------------------------------------------------------- consultas por fechas

const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const fmtMin = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`);
const listNameOf = (t: TaskItem, lists: CustomList[]) => lists.find(l => l.id === t.categoryId)?.name || (!t.categoryId || t.categoryId === 'inbox' ? 'Bandeja de entrada' : t.categoryId);

function datedBetween(tasks: TaskItem[], lists: CustomList[], sections: ListSection[], from: Date, to: Date, now: Date): TaskItem[] {
  return tasks.filter(t => {
    if (t.deleted_at || t.isRest || t.parentId || !t.dueDate) return false;
    if (getEffectiveCycleId(t, sections, lists)) return false;
    if (isTaskCompleted(t, now)) return false;
    const d = new Date(t.dueDate);
    return d >= from && d < to;
  }).sort((a, b) => new Date(a.dueDate!).getTime() - new Date(b.dueDate!).getTime());
}

const WEEKDAY = (d: Date) => d.toLocaleDateString('es-ES', { weekday: 'long' });
const hourOf = (iso: string) => { const d = new Date(iso); return d.getHours() || d.getMinutes() ? ` a las ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}` : ''; };

export interface Reply { reply: string; suggestedReplies: string[] }

export function answerQuery(
  scope: 'tomorrow' | 'week' | 'overdue' | 'count' | 'doneToday',
  tasks: TaskItem[], lists: CustomList[], sections: ListSection[], cycles: CustomCycle[], now = new Date(),
): Reply {
  const today = dayStart(now);
  if (scope === 'tomorrow') {
    const items = datedBetween(tasks, lists, sections, addDays(today, 1), addDays(today, 2), now);
    const daily = tasks.filter(t => !t.deleted_at && !t.parentId && getEffectiveCycleId(t, sections, lists) === 'cycle_day').length;
    if (!items.length) {
      return { reply: `Para mañana no tienes nada con fecha${daily ? `; solo tus ${daily} diarias de siempre` : ''}. ¿Quieres dejar algo apuntado para mañana?`, suggestedReplies: ['¿Qué tengo esta semana?', '¿Qué tengo hoy?'] };
    }
    const lines = items.slice(0, 8).map(t => `- **${t.title}**${hourOf(t.dueDate!)} · ${listNameOf(t, lists)}`);
    return { reply: `Mañana tienes ${items.length === 1 ? '**1** cosa' : `**${items.length}** cosas`} con fecha${daily ? ` (más tus ${daily} diarias)` : ''}:\n\n${lines.join('\n')}${items.length > 8 ? `\n- y ${items.length - 8} más` : ''}`, suggestedReplies: ['¿Qué tengo esta semana?', '¿Por cuál empiezo?'] };
  }
  if (scope === 'week') {
    const items = datedBetween(tasks, lists, sections, addDays(today, 1), addDays(today, 8), now);
    if (!items.length) return { reply: 'Los próximos 7 días no tienes nada con fecha. Tus rutinas siguen como siempre.', suggestedReplies: ['¿Qué tengo hoy?'] };
    const byDay = new Map<string, TaskItem[]>();
    for (const t of items) {
      const d = new Date(t.dueDate!);
      const k = WEEKDAY(d);
      byDay.set(k, [...(byDay.get(k) || []), t]);
    }
    const body = [...byDay.entries()].map(([day, ts]) => `- **${day[0].toUpperCase()}${day.slice(1)}** · ${ts.slice(0, 3).map(t => t.title).join(', ')}${ts.length > 3 ? ` y ${ts.length - 3} más` : ''}`).join('\n');
    return { reply: `Esta semana tienes **${items.length}** con fecha:\n\n${body}`, suggestedReplies: ['¿Qué tengo mañana?', '¿Qué se me ha pasado?'] };
  }
  if (scope === 'overdue') {
    const items = datedBetween(tasks, lists, sections, new Date(0), today, now);
    if (!items.length) return { reply: 'No se te ha pasado nada: lo que tenía fecha está al día.', suggestedReplies: ['¿Qué tengo hoy?'] };
    const days = (t: TaskItem) => Math.max(1, Math.round((today.getTime() - dayStart(new Date(t.dueDate!)).getTime()) / 86400000));
    const lines = items.slice(0, 6).map(t => `- **${t.title}** · ${listNameOf(t, lists)} · hace ${days(t)} ${days(t) === 1 ? 'día' : 'días'}`);
    return {
      reply: `Tienes **${items.length}** ${items.length === 1 ? 'pendiente' : 'pendientes'} con la fecha pasada:\n\n${lines.join('\n')}${items.length > 6 ? `\n- y ${items.length - 6} más` : ''}\n\nPuedes decirme «pásalo a mañana» o «ya está hecho» con cualquiera.`,
      suggestedReplies: [`Ya he hecho «${items[0].title}»`, '¿Por cuál empiezo?'],
    };
  }
  if (scope === 'count') {
    const items = collectToday(tasks, lists, sections, cycles, now);
    if (!items.length) return { reply: 'Hoy no te queda nada.', suggestedReplies: ['¿Qué tengo mañana?'] };
    const min = items.reduce((m, i) => m + i.minutes, 0);
    const groups = groupByList(items);
    return {
      reply: `Te quedan **${items.length}** para hoy${min ? `, unas ${fmtMin(min)}` : ''}. La que más tiene es **${groups[0].listName}** (${groups[0].items.length}).`,
      suggestedReplies: ['¿Por cuál empiezo?', '¿Qué tengo hoy?'],
    };
  }
  // doneToday
  const done = tasks.filter(t => !t.deleted_at && t.completed_at && new Date(t.completed_at) >= today);
  if (!done.length) return { reply: 'Hoy todavía no has marcado nada. ¿Empezamos por algo rápido?', suggestedReplies: ['¿Por cuál empiezo?'] };
  return {
    reply: `Hoy llevas **${done.length}** ${done.length === 1 ? 'hecha' : 'hechas'}: ${done.slice(0, 6).map(t => t.title).join(', ')}${done.length > 6 ? ` y ${done.length - 6} más` : ''}. Buen ritmo.`,
    suggestedReplies: ['¿Cuántas me quedan?'],
  };
}

// ---------------------------------------------------------------- respuestas de conversación

/** Elige una variante distinta según lo ya dicho en la conversación (nunca la misma dos veces seguidas). */
export function pick(variants: string[], history: { role: string; text: string }[] = []): string {
  const said = new Set(history.filter(h => h.role === 'assistant').slice(-6).map(h => normalizeSpoken(h.text)));
  const fresh = variants.filter(v => !said.has(normalizeSpoken(v)));
  const pool = fresh.length ? fresh : variants;
  return pool[history.length % pool.length];
}

const lastAssistant = (history: { role: string; text: string }[]) => [...history].reverse().find(h => h.role === 'assistant')?.text;

/** Explica con otras palabras el último mensaje del asistente. */
function rephraseLast(history: { role: string; text: string }[]): string | null {
  const last = lastAssistant(history);
  if (!last) return null;
  const proposal = last.match(/¿Apunto «([^»]+)»(?: (cada [^?]+?))?(?: en ([^?]+))?\?/);
  if (proposal) {
    return `Te preguntaba si guardo «${proposal[1]}» como recordatorio${proposal[2] ? ` (${proposal[2]})` : ''}${proposal[3] ? ` en la lista ${proposal[3]}` : ''}. Dime «sí» para guardarlo, «no» para dejarlo, o cómo lo quieres.`;
  }
  if (/Yo empezaría así/.test(last)) return 'Te proponía por qué tareas empezar, en ese orden. Si prefieres, te digo solo una.';
  if (/Hoy te quedan/.test(last)) return 'Era el resumen de lo que te queda hoy, agrupado por listas. Puedo decirte por cuál empezar.';
  return null;
}

export function chatReply(intent: ChatIntent, ctx: {
  history?: { role: 'user' | 'assistant'; text: string }[];
  tasks?: TaskItem[]; lists?: CustomList[]; sections?: ListSection[]; cycles?: CustomCycle[];
  now?: Date; userText?: string;
}): (Reply & { tasks?: never }) | null {
  const h = ctx.history || [];
  const now = ctx.now || new Date();
  const tasks = ctx.tasks || [];
  const lists = ctx.lists || [];
  const sections = ctx.sections || [];
  const cycles = ctx.cycles || [];
  const hour = now.getHours();
  const todayItems = () => collectToday(tasks, lists, sections, cycles, now);

  switch (intent.kind) {
    case 'gibberish':
      return { reply: pick(['Eso no lo he entendido. ¿Me lo escribes otra vez?', 'Creo que se ha colado algo raro. ¿Qué querías decirme?', 'No consigo leer eso. Prueba a decírmelo con otras palabras.'], h), suggestedReplies: ['¿Qué tengo hoy?', '¿Qué puedes hacer?'] };
    case 'laugh':
      return { reply: pick(['Jaja.', 'Jaja. ¿Te ayudo con algo más?', 'Aquí sigo si necesitas algo.'], h), suggestedReplies: ['¿Qué tengo hoy?'] };
    case 'thanks':
      return { reply: pick(['A ti.', 'De nada. Aquí sigo si necesitas algo más.', '¡Para eso estoy!'], h), suggestedReplies: [] };
    case 'ack':
      return { reply: pick(['Vale.', 'Perfecto.', 'Hecho. ¿Algo más?'], h), suggestedReplies: [] };
    case 'no':
      return { reply: pick(['Vale, nada entonces.', 'Sin problema.', 'Entendido, lo dejamos aquí.'], h), suggestedReplies: [] };
    case 'cancel':
      return { reply: pick(['Olvidado. No he apuntado nada.', 'Hecho, lo dejamos estar.', 'Vale, no toco nada.'], h), suggestedReplies: [] };
    case 'bye':
      return { reply: pick([hour >= 20 || hour < 5 ? 'Buenas noches.' : '¡Hasta luego!', 'Hasta luego. Aquí tienes todo cuando vuelvas.', '¡Nos vemos!'], h), suggestedReplies: [] };
    case 'greeting': {
      const left = todayItems().length;
      const salute = hour < 13 && hour >= 5 ? 'Buenos días' : hour < 21 && hour >= 5 ? 'Buenas tardes' : 'Buenas noches';
      return {
        reply: pick([
          `${salute}. ${left ? `Hoy te quedan ${left}.` : 'Hoy lo tienes todo hecho.'} ¿Qué necesitas?`,
          `¡Hola! ${left ? `Tienes ${left} para hoy.` : 'Nada pendiente para hoy.'} Dime qué apunto o qué quieres saber.`,
          `${salute}. Cuéntame.`,
        ], h),
        suggestedReplies: left ? ['¿Por cuál empiezo?', '¿Qué tengo hoy?'] : ['¿Qué tengo mañana?'],
      };
    }
    case 'howareyou':
      return { reply: pick(['Bien, listo para echarte una mano. ¿Y tú, qué tal el día?', 'Todo en orden por aquí. ¿Cómo vas tú?', 'Bien, gracias. ¿Qué tal tú?'], h), suggestedReplies: ['Bien', 'Cansado', '¿Qué tengo hoy?'] };
    case 'identity':
      return { reply: 'Soy el asistente de tus Recordatorios. Apunto lo que me digas, te digo qué tienes pendiente y por dónde empezar, marco cosas como hechas y registro tus entrenos.', suggestedReplies: ['¿Qué puedes hacer?', '¿Qué tengo hoy?'] };
    case 'capabilities':
      return {
        reply: 'Puedo:\n\n- **Apuntar**: «comprar pan mañana», «cejas una vez al mes».\n- **Contarte qué tienes**: hoy, mañana, la semana o lo que se te ha pasado.\n- **Marcar como hecho**: «ya he llamado al dentista».\n- **Cambiar o borrar**: «pon 3 € al pan», «borra lo del pan».\n- **Entrenos**: «hoy he hecho press banca 3×10 con 40 kg».\n\nHabla como te salga; si dudo, te pregunto.',
        suggestedReplies: ['¿Por cuál empiezo?', '¿Qué tengo mañana?'],
      };
    case 'frustration':
      return {
        reply: pick([
          'Perdona, me he liado. ¿Qué querías: apuntar algo, saber qué tienes o cambiar algo que ya está?',
          'Tienes razón, no te he entendido. Dímelo con otras palabras y lo intento otra vez.',
          'Lo siento. Para no fallar otra vez: ¿quieres apuntar algo nuevo, o es sobre algo que ya tienes?',
        ], h),
        suggestedReplies: ['Apuntar algo', '¿Qué tengo hoy?', 'Marcar algo como hecho'],
      };
    case 'confused':
      return { reply: rephraseLast(h) ?? pick(['Me explico: puedo apuntar cosas, decirte qué tienes pendiente o marcar algo como hecho. ¿Qué te viene mejor?', 'Perdona si no ha quedado claro. ¿Qué necesitas ahora mismo?'], h), suggestedReplies: ['¿Qué tengo hoy?', '¿Qué puedes hacer?'] };
    case 'repeat': {
      const last = lastAssistant(h);
      return last ? { reply: last, suggestedReplies: [] } : { reply: 'Todavía no te he dicho nada. ¿En qué te ayudo?', suggestedReplies: ['¿Qué tengo hoy?'] };
    }
    case 'time':
      return { reply: `Son las ${now.getHours()}:${String(now.getMinutes()).padStart(2, '0')}.`, suggestedReplies: ['¿Qué tengo hoy?'] };
    case 'date': {
      const s = now.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
      return { reply: `Hoy es ${s}.`, suggestedReplies: ['¿Qué tengo hoy?', '¿Qué tengo mañana?'] };
    }
    case 'venting': {
      const items = todayItems();
      const quick = items.filter(i => i.minutes > 0 && i.minutes <= 10).length;
      return {
        reply: pick([
          `Vaya, lo siento. ${items.length ? `Hoy te quedan ${items.length}; si quieres, te digo solo ${quick ? 'las rápidas' : 'lo imprescindible'} y lo demás lo pasamos a mañana.` : 'Hoy no tienes nada pendiente, así que toca descansar.'}`,
          `Ánimo. ${items.length ? 'No hace falta hacerlo todo hoy: dime y te dejo solo una cosa para hoy.' : 'Hoy no te queda nada: date un respiro.'}`,
        ], h),
        suggestedReplies: items.length ? ['Solo lo imprescindible', 'Pásalo todo a mañana', 'Apuntar cómo me siento'] : ['Apuntar cómo me siento'],
      };
    }
    case 'unmotivated': {
      const items = todayItems();
      const starter = pickStarters(items, 1)[0];
      const quick = items.filter(i => i.minutes > 0 && i.minutes <= 5).sort((a, b) => a.minutes - b.minutes)[0] as TodayItem | undefined;
      const pickItem = quick || starter?.item;
      return {
        reply: pickItem
          ? `Normal, pasa. Empieza solo por **${pickItem.task.title}**${pickItem.minutes ? ` (${fmtMin(pickItem.minutes)})` : ''}: lo difícil es arrancar, y con una hecha suele venir la siguiente.`
          : 'Hoy no tienes nada pendiente, así que puedes descansar sin culpa.',
        suggestedReplies: pickItem ? [`Empezar con «${pickItem.task.title}»`, '¿Qué tengo hoy?'] : [],
      };
    }
    case 'smalltalk': {
      const r: Record<string, Reply> = {
        joke: { reply: pick(['¿Por qué el libro de mates estaba triste? Porque tenía demasiados problemas. Los tuyos, si quieres, los apuntamos.', '— ¿Qué le dice una tarea a otra? — Nos vemos mañana.'], h), suggestedReplies: ['¿Qué tengo hoy?'] },
        love: { reply: pick(['Yo también te tengo cariño. Aquí estoy para lo que necesites.', 'Gracias, de verdad.'], h), suggestedReplies: [] },
        compliment: { reply: pick(['¡Gracias!', 'Se hace lo que se puede.'], h), suggestedReplies: [] },
        bored: { reply: (() => { const s = pickStarters(todayItems(), 1)[0]; return s ? `Pues aprovecha: **${s.item.task.title}** te está esperando.` : 'Hoy no tienes nada pendiente. ¿Algo que te apetezca apuntar para el finde?'; })(), suggestedReplies: ['¿Por cuál empiezo?'] },
        test: { reply: 'Funciono. Dime algo que apuntar o pregúntame qué tienes hoy.', suggestedReplies: ['¿Qué tengo hoy?'] },
        weather: { reply: 'El tiempo no lo puedo ver desde aquí. Si tienes que llevar paraguas o algo, dímelo y te lo recuerdo.', suggestedReplies: [] },
      };
      return r[intent.topic];
    }
    case 'vague':
      return { reply: rephraseLast(h) ?? pick(['¿A qué te refieres? Dime qué quieres apuntar o consultar.', 'No sé bien a qué te refieres. ¿Me das algún detalle más?'], h), suggestedReplies: ['¿Qué tengo hoy?', 'Apuntar algo'] };
    case 'loneTime':
      return { reply: `¿Qué quieres que te recuerde ${intent.when}?`, suggestedReplies: [] };
    case 'query':
      return answerQuery(intent.scope, tasks, lists, sections, cycles, now);
    case 'done':
      return null; // lo resuelve quien tiene las tareas (devuelve un taskUpdate)
  }
}

// ---------------------------------------------------------------- no repetirse

/**
 * Si la respuesta es idéntica a la anterior del asistente (o el usuario ha repetido su mensaje,
 * señal de que no le sirvió), se cambia por una pregunta que ofrece salidas distintas.
 */
export function avoidLoop<T extends { reply: string; tasks?: unknown[]; taskUpdates?: unknown[]; suggestedReplies?: string[] }>(
  batch: T, history: { role: 'user' | 'assistant'; text: string }[] = [], userText = '',
): T {
  const assistant = history.filter(h => h.role === 'assistant');
  const users = history.filter(h => h.role === 'user');
  const sameReply = assistant.length > 0 && normalizeSpoken(assistant[assistant.length - 1].text) === normalizeSpoken(batch.reply);
  const userRepeated = users.length > 0 && normalizeSpoken(users[users.length - 1].text) === normalizeSpoken(userText) && !!userText.trim();
  const actionable = (batch.tasks?.length || 0) + (batch.taskUpdates?.length || 0) > 0;
  if (understand(userText)?.kind === 'repeat') return batch; // «repite» repite a propósito
  if (!sameReply || (actionable && !userRepeated)) {
    if (!(userRepeated && sameReply)) return batch;
  }
  const loops = assistant.slice(-4).filter(a => /no te estoy entendiendo|probemos de otra forma|vamos paso a paso/i.test(a.text)).length;
  const reply = [
    'Creo que no te estoy entendiendo bien. ¿Quieres **apuntar** algo, **saber** qué tienes o **cambiar** algo que ya está?',
    'Probemos de otra forma: dime solo lo que quieres que haga, por ejemplo «apunta comprar pan» o «¿qué tengo mañana?».',
    'Vamos paso a paso. Elige una opción de abajo y seguimos desde ahí.',
  ][Math.min(loops, 2)];
  return { ...batch, reply, tasks: [], taskUpdates: [], suggestedReplies: ['Apuntar algo', '¿Qué tengo hoy?', 'Marcar algo como hecho'] } as T;
}
