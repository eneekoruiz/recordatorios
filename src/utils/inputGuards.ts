/**
 * Guardas de entrada compartidas: nombres visibles, fechas tecleadas y atajos.
 * Nacieron de fallos reales de la migración manual de Eneko (2026-12-26):
 * listas con espacios de no separación, caída al teclear el mes «04» y
 * atajos globales comiéndose caracteres al escribir notas.
 */

/** Espacios Unicode que no deben sobrevivir en un nombre visible. */
const UNICODE_SPACES = /[\u00a0\u1680\u2000-\u200a\u202f\u205f\u3000\ufeff]/g;

/**
 * Normaliza un nombre visible (lista, sección) al guardar: espacios de no
 * separación y demás espacios Unicode pasan a espacio normal, se colapsan
 * los repetidos y se recortan los extremos. Sin esto, «Lista de Sueños»
 * guardada con NBSP se ve bien pero rompe búsqueda y accesibilidad.
 */
export function normalizeDisplayName(name?: string | null): string {
  if (!name) return '';
  return name.replace(UNICODE_SPACES, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Parsea el valor de un <input type="date"> sin producir jamás una fecha
 * inválida: mientras se teclea (p. ej. el 0 del mes «04») el valor llega
 * vacío o parcial, y un `new Date('')` guardado en el estado tumbaba la
 * app al renderizar con `toISOString()`. Devuelve null si no es válida.
 */
export function parseDateInputValue(value?: string | null): Date | null {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const [, y, m, d] = match;
  const date = new Date(Number(y), Number(m) - 1, Number(d));
  // Rechaza desbordes tipo 2027-02-31 que JS «corrige» en silencio.
  if (date.getFullYear() !== Number(y) || date.getMonth() !== Number(m) - 1 || date.getDate() !== Number(d)) {
    return null;
  }
  return date;
}

/** Fecha válida o null; para no guardar/renderizar un Invalid Date. */
export function validDateOrNull(date?: Date | string | null): Date | null {
  if (!date) return null;
  const parsed = date instanceof Date ? date : new Date(date);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/** Valor seguro para <input type="date">: '' si la fecha no es válida. */
export function dateInputValue(date?: Date | string | null): string {
  const valid = validDateOrNull(date);
  if (!valid) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${valid.getFullYear()}-${pad(valid.getMonth() + 1)}-${pad(valid.getDate())}`;
}

interface EditableLike {
  tagName?: string;
  isContentEditable?: boolean;
  getAttribute?: (name: string) => string | null;
  closest?: (selector: string) => unknown;
}

const EDITABLE_SELECTOR = 'input, textarea, select, [contenteditable], [role="textbox"]';

function isEditableElement(el: unknown): boolean {
  if (!el || typeof el !== 'object') return false;
  const node = el as EditableLike;
  const tag = (node.tagName || '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (node.isContentEditable) return true;
  const ce = node.getAttribute?.('contenteditable');
  if (ce !== null && ce !== undefined && ce !== 'false') return true;
  if (node.getAttribute?.('role') === 'textbox') return true;
  return Boolean(node.closest?.(EDITABLE_SELECTOR));
}

/**
 * ¿Debe ignorarse un atajo global de una tecla («/», «n», «1»…)?
 * Sí si se está escribiendo en cualquier campo editable (mirando el target
 * del evento y el elemento activo, no solo uno), si hay composición IME, o
 * si hay un diálogo/modal abierto (editor de tarea incluido): con el editor
 * abierto, perder el foco un instante no debe convertir las notas en atajos.
 */
export function shouldIgnoreGlobalShortcut(
  event: { target?: unknown; isComposing?: boolean },
  doc: { activeElement?: unknown; querySelector?: (selector: string) => unknown } | undefined =
    typeof document !== 'undefined' ? document : undefined,
): boolean {
  if (event.isComposing) return true;
  if (isEditableElement(event.target)) return true;
  if (doc && isEditableElement(doc.activeElement)) return true;
  if (doc?.querySelector?.('[role="dialog"][aria-modal="true"]')) return true;
  return false;
}
