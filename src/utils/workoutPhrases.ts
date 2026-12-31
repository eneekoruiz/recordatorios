import type { WorkoutEntry, WorkoutLog, WorkoutSet } from './workoutLog';

/**
 * Un entreno contado de palabra, sin modelo de IA: «press banca 3x8 con 60 kg y curl de bíceps 3 series de 12 con 14».
 * Solo se reconoce si hay series o repeticiones: «comprar 2 kg de patatas» no es un entreno.
 */

const NUM = '\\d+(?:[.,]\\d+)?';
const SETS_BY_REPS = /(\d{1,2})\s*(?:x|×|por)\s*(\d{1,3})(?!\s*(?:kg|kilos?))/i;
const SETS = /(\d{1,2}|una|dos|tres|cuatro|cinco|seis)\s+series?(?:\s*(?:de|x|por)\s*(\d{1,3})(?!\s*(?:kg|kilos?)|[.,]?\d))?/i;
const REPS = /(?:(?:a|de|x|por|y)\s+)?(\d{1,3})\s*(?:repeticiones|repes|reps?)\b/i;
/** «60 kg», «con 14», «60, 65 y 70 kg»: uno por serie si hay varios. Entre dos números tiene que haber algo: si no, unas cifras largas se parten de mil maneras y la app se queda colgada. */
const WEIGHTS = new RegExp(`(?:con\\s+|a\\s+)?(\\d+(?:\\.\\d+)?(?:(?:\\s*[,/y-]\\s*|\\s+)\\d+(?:\\.\\d+)?)*)\\s*(?:kgs?|kilos?)\\b(?:\\s+cada\\s+(?:lado|mano|brazo))?|con\\s+(${NUM})(?!\\s*(?:series?|rep|x|×))`, 'i');
const WORDS: Record<string, number> = { una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6 };
const LEAD = /^(?:(?:hoy|ayer|esta\s+(?:mañana|tarde|noche)|en\s+el\s+(?:gym|gimnasio)|(?:y\s+)?(?:luego|despu[ée]s|tambi[ée]n|por\s+[úu]ltimo)|he\s+(?:hecho|entrenado|metido)|hice|entren[ée]|ap[úu]nta(?:me)?|an[óo]ta(?:me)?|registra|mi\s+entreno|el\s+entreno|entreno|entrenamiento)(?:\s+de(?:\s+hoy)?)?\s*[:,]?\s*)+/i;
const TAIL = /(?:\s+(?:con|de|a|por|y|en|cada|una|x)|[,:;.\s-])+$/i;
const OTHER_REQUEST = /^\s*(?:compra|marca|completa|termina|borra|elimina|quita|cambia|recu[ée]rdame|ya\s+hice)/i;

const toNumber = (text: string) => Number(text.replace(',', '.'));

function readSegment(segment: string): { name: string; sets: WorkoutSet[]; hasSets: boolean; found: boolean } {
  let rest = ` ${segment} `;
  const take = (pattern: RegExp) => {
    const match = rest.match(pattern);
    if (match) rest = rest.replace(match[0], ' ');
    return match;
  };
  const weights = take(WEIGHTS);
  const grid = take(SETS_BY_REPS);
  const series = grid ? null : take(SETS);
  const reps = grid ? null : take(REPS);
  const loads = weights ? (weights[1] ?? weights[2]).split(/\s*(?:,(?!\d)|,\s+|\/|-|\by\b|\s)\s*/).filter(Boolean).map(toNumber) : [];
  const count = grid ? Number(grid[1]) : series ? WORDS[series[1].toLowerCase()] ?? Number(series[1]) : Math.max(1, loads.length);
  const each = Number(grid?.[2] ?? reps?.[1] ?? series?.[2]) || undefined;
  const sets = Array.from({ length: Math.min(Math.max(count, loads.length), 20) }, (_, i) => ({
    ...(loads.length ? { weightKg: loads[Math.min(i, loads.length - 1)] } : {}),
    ...(each ? { reps: each } : {}),
  }));
  return {
    name: rest.replace(/\s+/g, ' ').trim().replace(LEAD, '').replace(TAIL, '').trim(),
    sets, hasSets: Boolean(grid || series || reps), found: Boolean(grid || series || reps || weights),
  };
}

export function readWorkout(text: string, now = new Date()): WorkoutLog | null {
  if (OTHER_REQUEST.test(text) || /[¿?]/.test(text) || text.length > 1200) return null;
  if (!/\bseries?\b|\brep(?:s|es|eticiones)?\b|\d\s*[x×]\s*\d/i.test(text)) return null;
  // Se corta en cada ejercicio, no en «60, 65 y 70 kg»: detrás de la coma o la «y» tiene que venir una palabra.
  const segments = text.split(/\n+|;|\.\s+|,?\s+(?:y\s+)?(?:luego|despu[ée]s|adem[áa]s)\s+|,\s*(?:y\s+)?(?=[a-záéíóúñ])|\s+y\s+(?=[a-záéíóúñ])/i).map((s) => s.trim()).filter(Boolean);
  const entries: WorkoutEntry[] = [];
  let anySets = false;
  for (const segment of segments) {
    const { name, sets, hasSets, found } = readSegment(segment);
    const last = entries.at(-1);
    // «press banca, 3 series de 10»: lo que viene sin nombre completa el ejercicio anterior.
    if (!name || /^(?:con|de|a)$/i.test(name)) {
      if (found && last) { last.sets = mergeSets(last.sets, sets); anySets ||= hasSets; }
      continue;
    }
    if (!found && !/^[a-záéíóúñ\s]{3,40}$/i.test(name)) return null;
    entries.push({ exercise: name, sets: found ? sets : [], selected: true });
    anySets ||= hasSets;
  }
  // «hoy he hecho pierna: sentadilla 3x10…»: la palabra del día no es un ejercicio.
  const done = entries.filter((e, i) => e.sets.length > 0 || i > 0);
  if (!anySets || !done.some((e) => e.sets.length)) return null;
  const when = /\bayer\b/i.test(text) ? new Date(now.getTime() - 86_400_000) : undefined;
  return { ...(when ? { date: when.toISOString() } : {}), entries: done.filter((e) => e.sets.length) };
}

/** «60 kg» y luego «3 series de 10»: es la misma serie contada en dos trozos. */
function mergeSets(before: WorkoutSet[], next: WorkoutSet[]): WorkoutSet[] {
  if (!before.length) return next;
  const long = before.length >= next.length ? before : next;
  return long.map((_, i) => ({ ...before[Math.min(i, before.length - 1)], ...next[Math.min(i, next.length - 1)] }));
}
