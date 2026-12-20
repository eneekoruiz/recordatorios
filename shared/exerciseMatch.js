// Emparejar el nombre de un ejercicio dicho de palabra («press horizontal») con el de la rutina
// («Press horizontal en máquina»). Lo usan la app (registro de entrenos por IA) y el servidor MCP.

/** @param {string} s */
export function normalizeExerciseName(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const STOP = new Set(['en', 'de', 'con', 'la', 'el', 'a', 'al', 'y', 'maquina', 'the']);
/** @param {string} s */
const tokens = (s) => normalizeExerciseName(s).split(' ').filter((t) => t.length > 1 && !STOP.has(t));

/**
 * 0–1: cuánto se parece el nombre dicho al título de un ejercicio.
 * @param {string} said
 * @param {string} title
 */
export function exerciseMatchScore(said, title) {
  const a = normalizeExerciseName(said);
  const b = normalizeExerciseName(title);
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (b.includes(a) || a.includes(b)) return 0.85;
  const ta = tokens(said);
  const tb = new Set(tokens(title));
  if (ta.length === 0 || tb.size === 0) return 0;
  const hits = ta.filter((t) => tb.has(t) || [...tb].some((x) => x.startsWith(t) || t.startsWith(x))).length;
  return hits / Math.max(ta.length, tb.size);
}

export const EXERCISE_MATCH_THRESHOLD = 0.6;
