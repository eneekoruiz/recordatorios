import type { TaskItem, CustomList, ListSection } from '../models/Task';
import type { TaskSortMode } from '../models/Task';
import { sortByCleaningOrder } from './cleaningOrder';
import type { PeriodicityType } from '../../shared/periodicity.js';
import { PERIODICITY_PREFIX_REGEX, getTaskPeriodicity } from '../../shared/periodicity.js';

// La detección de periodicidad vive en shared/ para que el servidor (avisos push)
// cuente exactamente lo mismo que la app.
export type { PeriodicityType };
export {
  PERIODICITY_PREFIX_REGEX,
  getPeriodicityFromPrefix,
  getTaskPeriodicity,
  getEffectiveCycleId,
} from '../../shared/periodicity.js';

/**
 * Detecta la periodicidad temporal de una sección a partir de su clave, título, objeto sección o lista.
 */
export const getSectionPeriodicity = (
  sectionKeyOrId: string,
  title?: string,
  sections?: ListSection[],
  lists?: CustomList[]
): PeriodicityType | null => {
  const raw = `${sectionKeyOrId || ''} ${title || ''}`.toLowerCase();

  // 1. Si es un section_id manual de la lista (con prefijo 'section_', 'sec_' o id directo)
  const safeKey = sectionKeyOrId || '';
  const secIdClean = safeKey.startsWith('section_') ? safeKey.replace('section_', '') :
                     safeKey.startsWith('sec_') ? safeKey : safeKey;
  if (sections) {
    let sec = sections.find(s => s.id === secIdClean || s.id === `sec_${secIdClean}` || s.id === `section_${secIdClean}`);
    while (sec) {
      const secNorm = `${sec.id || ''} ${sec.name || ''}`.toLowerCase();
      if (secNorm.includes('diari') || secNorm.includes('vital') || secNorm.includes('recurrent') || /\b(d[ií]as?)\b/i.test(secNorm)) return 'day';
      if (secNorm.includes('seman') || /\b(sem)\b/i.test(secNorm)) return 'week';
      if (secNorm.includes('mensu') || /\b(mes(es)?)\b/i.test(secNorm)) return 'month';
      if (secNorm.includes('anual') || /\b(a[ñn]os?)\b/i.test(secNorm)) return 'year';
      sec = sec.parentId ? sections.find(s => s.id === sec!.parentId) : undefined;
    }
  }

  // 2. Si es una lista (o sublista en carpetas, ej. limpieza_mensual)
  if (lists) {
    const listObj = lists.find(l => l.id === safeKey || (l.name || '').toLowerCase() === safeKey.toLowerCase());
    if (listObj) {
      const lNorm = `${listObj.id || ''} ${listObj.name || ''}`.toLowerCase();
      if (lNorm.includes('diari') || lNorm.includes('recurrent') || /\b(d[ií]as?)\b/i.test(lNorm)) return 'day';
      if (lNorm.includes('seman') || /\b(sem)\b/i.test(lNorm)) return 'week';
      if (lNorm.includes('mensu') || /\b(mes(es)?)\b/i.test(lNorm)) return 'month';
      if (lNorm.includes('anual') || /\b(a[ñn]os?)\b/i.test(lNorm)) return 'year';
    }
  }

  // 3. Patrones generales por texto / ciclo
  if (raw.includes('cycle_day') || raw.includes('diari') || raw.includes('vital') || raw.includes('recurrent') || /\b(d[ií]as?)\b/i.test(raw)) return 'day';
  if (raw.includes('cycle_week') || raw.includes('seman') || /\b(sem)\b/i.test(raw)) return 'week';
  if (raw.includes('cycle_month') || raw.includes('mensu') || /\b(mes(es)?)\b/i.test(raw)) return 'month';
  if (raw.includes('cycle_year') || raw.includes('anual') || /\b(a[ñn]os?)\b/i.test(raw)) return 'year';

  return null;
};

/**
 * Comprueba si un título contiene un prefijo de periodicidad al inicio.
 */
export const hasPeriodicityPrefix = (title?: string | null): boolean => {
  if (!title) return false;
  return PERIODICITY_PREFIX_REGEX.test(title);
};

/**
 * Elimina cualquier prefijo de periodicidad en el título de la tarea (ej. "[D] Lavar rostro." -> "Lavar rostro."),
 * ya que la app dispone de una etiqueta visual dedicada con icono y nombre para identificar la frecuencia.
 */
export const stripPeriodicityPrefix = (title?: string | null): string => {
  if (!title) return '';
  return title.replace(PERIODICITY_PREFIX_REGEX, '').trim();
};

/**
 * Retorna el conjunto de periodicidades que corresponden a la rutina de una sección.
 * Solo se acumulan las frecuencias más cortas: el día de la ronda también toca lo de cada día.
 * - Anual: Anuales + Mensuales + Semanales + Diarias (limpieza a fondo anual).
 * - Mensual: Mensuales + Semanales + Diarias (las anuales no: son más largas).
 * - Semanal: Semanales + Diarias.
 * - Diaria: Diarias.
 */
export const getRoutineAllowedPeriodicities = (
  periodicity: PeriodicityType
): Set<PeriodicityType> => {
  switch (periodicity) {
    case 'month':
      return new Set<PeriodicityType>(['month', 'week', 'day']);
    case 'week':
      return new Set<PeriodicityType>(['week', 'day']);
    case 'year':
      return new Set<PeriodicityType>(['year', 'month', 'week', 'day']);
    case 'day':
    default:
      return new Set<PeriodicityType>(['day']);
  }
};

/**
 * @deprecated Agrupa las tareas en bloques por periodicidad (primero la principal, luego el
 * resto). Ya no se usa para renderizar ninguna vista de la app: agrupar en bloques es
 * precisamente el comportamiento que se reportó como no deseado ("primero todas las
 * mensuales, luego las semanales..."). Se mantiene solo por compatibilidad con código o
 * tests existentes que la importen; para ordenar vistas que mezclan periodicidades usa
 * `sortTasksByUserPreference`.
 */
export const sortTasksByRoutinePriority = (
  tasks: TaskItem[],
  primaryPeriodicity: PeriodicityType,
  sections?: ListSection[],
  lists?: CustomList[]
): TaskItem[] => {
  const priorityMap: Record<PeriodicityType, number> = primaryPeriodicity === 'month'
    ? { month: 0, year: 1, week: 2, day: 3 }
    : primaryPeriodicity === 'week'
    ? { week: 0, day: 1, month: 2, year: 3 }
    : primaryPeriodicity === 'year'
    ? { year: 0, month: 1, week: 2, day: 3 }
    : { day: 0, week: 1, month: 2, year: 3 };

  return [...tasks].sort((a, b) => {
    const pA = getTaskPeriodicity(a, sections, lists);
    const pB = getTaskPeriodicity(b, sections, lists);
    const valA = pA ? priorityMap[pA] ?? 99 : 99;
    const valB = pB ? priorityMap[pB] ?? 99 : 99;
    return valA - valB;
  });
};

/**
 * Determina si un nombre de sección es EXACTAMENTE una de las cuatro periodicidades
 * estándar (Diaria/Semanal/Mensual/Anual), sin heurísticas de subcadena.
 *
 * A diferencia de `getSectionPeriodicity` (que también clasifica secciones personalizadas
 * cuyo nombre solo *menciona* la periodicidad, p. ej. "Compra semanal de fruta" → 'week'),
 * esta función solo devuelve una periodicidad cuando el nombre ES, literalmente, esa
 * periodicidad (tal y como los normaliza `formatSectionTitle`).
 *
 * Se usa para decidir de forma segura cuándo una sección manual es un duplicado literal
 * de la sección dinámica de ciclo (y debe fusionarse con ella) sin arrastrar accidentalmente
 * secciones personalizadas que solo contienen esa palabra en el nombre.
 */
export function getPureCyclicPeriodicity(name?: string | null): PeriodicityType | null {
  if (!name || typeof name !== 'string') return null;
  const clean = name.replace(/^⏳\s*/, '').trim().toLowerCase();
  if (['diaria', 'diarias', 'diario', 'diarios', 'recurrentes', 'recurrente', 'rutina diaria', 'rutinas diarias', 'quehaceres diarios'].includes(clean)) return 'day';
  if (['semanal', 'semanales', 'rutina semanal', 'rutinas semanales', 'quehaceres semanales'].includes(clean)) return 'week';
  if (['mensual', 'mensuales', 'rutina mensual', 'rutinas mensuales', 'quehaceres mensuales'].includes(clean)) return 'month';
  if (['anual', 'anuales', 'rutina anual', 'rutinas anuales', 'quehaceres anuales'].includes(clean)) return 'year';
  return null;
}

const FREQ_WORDS: Record<string, string> = {
  diaria: 'Diarias', diarias: 'Diarias', day: 'Diarias', daily: 'Diarias',
  semanal: 'Semanales', semanales: 'Semanales', week: 'Semanales', weekly: 'Semanales',
  mensual: 'Mensuales', mensuales: 'Mensuales', month: 'Mensuales', monthly: 'Mensuales',
  anual: 'Anuales', anuales: 'Anuales', year: 'Anuales', yearly: 'Anuales',
};
const ROOM_WORDS: Record<string, string> = {
  cocina: 'Cocina', bano: 'Baño', hab: 'Habitación', habitacion: 'Habitación', pasillo: 'Pasillo / Entrada',
  entrada: 'Pasillo / Entrada', balcon: 'Balcón', general: 'General', salon: 'Salón',
};
const INTERNAL_PREFIX = /^(?:sec|section|lst|list|cat|cycle|task|room|limp|limpieza|gym|gimnasio|sec_limp_room)$/;
const UUID_LIKE = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i;

/** ¿Parece un identificador interno (sec_limpieza_mensual, un uuid…) y no un nombre puesto por alguien? */
export function looksLikeInternalId(value?: string | null): boolean {
  const v = (value || '').trim();
  if (!v) return false;
  if (UUID_LIKE.test(v)) return true;
  return /^[a-z0-9]+(?:_[a-z0-9]+)+$/.test(v) && INTERNAL_PREFIX.test(v.split('_')[0]);
}

/**
 * Un identificador interno nunca se enseña tal cual: se traduce a algo que se entienda
 * («sec_limpieza_mensual» → «Mensuales», «sec_limp_semanal_cocina» → «Cocina · Semanales»).
 * Un nombre normal se devuelve sin tocar.
 */
export function humanizeInternalName(value?: string | null, fallback = 'Sin sección'): string {
  const v = (value || '').trim();
  if (!looksLikeInternalId(v)) return v;
  if (UUID_LIKE.test(v)) return fallback;
  const parts = v.split('_').filter(part => !INTERNAL_PREFIX.test(part));
  const freq = parts.map(part => FREQ_WORDS[part]).find(Boolean);
  const room = parts.map(part => ROOM_WORDS[part]).find(Boolean);
  if (room && freq) return `${room} · ${freq}`;
  if (room || freq) return (room || freq)!;
  const words = parts.filter(part => !/^\d+$/.test(part) && part.length > 1);
  if (!words.length) return fallback;
  const text = words.join(' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Unifica el formato de los títulos de sección (especialmente periódicas: Diarias, Semanales, etc.)
 * garantizando coherencia visual idéntica estilo Apple entre todas las listas (Quehaceres, Limpieza, etc.),
 * eliminando discrepancias de mayúsculas agresivas o singular/plural.
 */
export function formatSectionTitle(title?: string | null): string {
  if (!title || typeof title !== 'string') return '';
  if (looksLikeInternalId(title)) return humanizeInternalName(title);
  const clean = title.replace(/^⏳\s*/, '').trim();

  // Periodicidades estándar unificadas en formato plural Apple (Diarias, Semanales, Mensuales, Anuales)
  const pureCyclic = getPureCyclicPeriodicity(clean);
  if (pureCyclic === 'day') return 'Diarias';
  if (pureCyclic === 'week') return 'Semanales';
  if (pureCyclic === 'month') return 'Mensuales';
  if (pureCyclic === 'year') return 'Anuales';

  const lower = clean.toLowerCase();
  if (lower === 'otra' || lower === 'otras' || lower === 'otras tareas') {
    return 'Otras';
  }

  // Si no es una periodicidad estándar y tiene prefijo temporal (ej. timeline "⏳ Marzo 2026"), preservar título
  if (title.startsWith('⏳')) {
    return title;
  }

  // Si está completamente en mayúsculas (ej. "COCINA", "NOTAS", "TARJETAS"), pasar a Title Case limpio
  if (clean.length > 2 && clean === clean.toUpperCase() && !/^\d+$/.test(clean)) {
    return clean.charAt(0).toUpperCase() + clean.slice(1).toLowerCase();
  }

  return clean;
}

export type { TaskSortMode } from '../models/Task';

/**
 * Única función de ordenación de tareas de toda la aplicación cuando se mezclan
 * periodicidades distintas (p. ej. la "rutina completa" de un día de limpieza mensual,
 * que junta diarias + semanales + mensuales + anuales).
 *
 * A propósito NO tiene en cuenta la periodicidad de la tarea: ordena únicamente según el
 * criterio que el usuario ha elegido para la lista (manual, fecha límite, prioridad, título
 * o creación), exactamente igual que para una sección normal. Así, al ver "todas" las tareas
 * de una rutina, quedan intercaladas por su valor/orden cronológico real en vez de agrupadas
 * en bloques por periodicidad (primero todas las mensuales, luego las semanales, etc.).
 *
 * Se usa tanto para las secciones normales (`MainContent.sortTaskList`, que delega aquí)
 * como para cualquier vista que combine periodicidades, garantizando que el orden entre
 * tareas es siempre el mismo en toda la app.
 */
export function sortTasksByUserPreference(taskList: TaskItem[], sortBy: TaskSortMode): TaskItem[] {
  // «Orden de limpieza»: por fases (preparar → arriba → superficies → suelos → acabar) y,
  // dentro de cada fase, por el orden manual. Intercala frecuencias a propósito.
  if (sortBy === 'routine') {
    return sortByCleaningOrder(taskList);
  }
  if (sortBy === 'manual') {
    return [...taskList].sort((a, b) => {
      const orderA = a.order ?? 0;
      const orderB = b.order ?? 0;
      if (orderA !== orderB) return orderA - orderB;
      return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
    });
  }
  return [...taskList].sort((a, b) => {
    if (sortBy === 'dueDate') {
      if (!a.dueDate) return 1;
      if (!b.dueDate) return -1;
      return new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime();
    }
    if (sortBy === 'priority') {
      const pMap: Record<string, number> = { high: 3, medium: 2, low: 1, none: 0 };
      return (pMap[b.priority || 'none'] || 0) - (pMap[a.priority || 'none'] || 0);
    }
    if (sortBy === 'title') {
      return (a.title || '').localeCompare(b.title || '', 'es', { sensitivity: 'base' });
    }
    if (sortBy === 'createdAt') {
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    }
    return 0;
  });
}

/**
 * Ordena tareas de distintas frecuencias y secciones en una sola secuencia óptima para
 * ejecutarlas todas seguidas de forma continua:
 * 1. Respetar fases de limpieza si son tareas domésticas/limpieza.
 * 2. Si el usuario eligió orden explícito (prioridad, fecha, título, creación), delegar en sortTasksByUserPreference.
 * 3. En orden manual/por defecto:
 *    - Franja horaria / momento del día (mañana -> tarde -> noche -> sin hora).
 *    - Orden manual y antigüedad.
 *    - Topología de bloqueo (si una tarea bloquea a otra, el prerrequisito se ejecuta antes).
 */
export function sortTasksForContinuousExecution(
  taskList: TaskItem[],
  sortBy: TaskSortMode = 'manual'
): TaskItem[] {
  if (sortBy === 'routine') {
    return sortByCleaningOrder(taskList);
  }
  if (sortBy !== 'manual') {
    return sortTasksByUserPreference(taskList, sortBy);
  }

  const todOrder: Record<string, number> = { morning: 1, afternoon: 2, night: 3, none: 4 };

  const sorted = [...taskList].sort((a, b) => {
    // 1. Momento del día (si ambas tienen momento y difiere)
    const todA = todOrder[a.timeOfDay || 'none'] || 4;
    const todB = todOrder[b.timeOfDay || 'none'] || 4;
    if (todA !== todB) return todA - todB;

    // Dentro de la franja, conservar el orden de las tareas sin agrupar por frecuencia.
    const orderA = a.order ?? 0;
    const orderB = b.order ?? 0;
    if (orderA !== orderB) return orderA - orderB;

    return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
  });

  // Topología: si alguna tarea tiene dependencias (blockedBy), asegurar que los bloqueadores van antes
  const taskMap = new Map<string, TaskItem>();
  sorted.forEach(t => taskMap.set(t.id, t));

  const hasBlockers = sorted.some(t => t.blockedBy && t.blockedBy.some(id => taskMap.has(id)));
  if (!hasBlockers) return sorted;

  const result: TaskItem[] = [];
  const visited = new Set<string>();

  const visit = (task: TaskItem) => {
    if (visited.has(task.id)) return;
    // Marcar al entrar para cortar también dependencias circulares.
    visited.add(task.id);
    if (task.blockedBy && task.blockedBy.length > 0) {
      task.blockedBy.forEach(blockerId => {
        const blocker = taskMap.get(blockerId);
        if (blocker) visit(blocker);
      });
    }
    result.push(task);
  };

  sorted.forEach(t => visit(t));
  return result;
}

export interface PeriodContextInfo {
  label: string;
  shortLabel: string;
  /**
   * Texto mínimo para la cabecera de sección: solo lo que no repite el título
   * ("Octubre", "12–18 oct", "2026"; vacío para hoy). Si el periodo ya está hecho: "Octubre hecho".
   */
  compactLabel: string;
  /** Con el periodo hecho, para cuándo son las tareas que se ven ("estas son para noviembre"). */
  nextLabel?: string;
  isRolledOver: boolean;
  activePeriod: string;
  nextPeriodDate?: Date;
}

/**
 * Retorna la fecha de referencia representativa del siguiente período para una periodicidad dada.
 * Se utiliza cuando una sección periódica ha completado todas sus tareas en el período actual y
 * hace rollover para mostrar las tareas del siguiente período (limpias, sin tachar y listas para realizar).
 */
export function getNextPeriodDate(
  periodicity: PeriodicityType,
  referenceDate: Date = new Date()
): Date {
  const d = new Date(referenceDate);
  if (periodicity === 'year') {
    return new Date(d.getFullYear() + 1, 0, 1, 12, 0, 0);
  }
  if (periodicity === 'month') {
    return new Date(d.getFullYear(), d.getMonth() + 1, 1, 12, 0, 0);
  }
  if (periodicity === 'week') {
    const day = d.getDay();
    const diff = d.getDate() - day + (day === 0 ? -6 : 1) + 7;
    const nextMon = new Date(d);
    nextMon.setDate(diff);
    nextMon.setHours(12, 0, 0, 0);
    return nextMon;
  }
  d.setDate(d.getDate() + 1);
  d.setHours(12, 0, 0, 0);
  return d;
}

/**
 * Genera la etiqueta contextual temporal (año, mes, semana o día) para cabeceras de frecuencia.
 * Informa con exactitud al usuario si está viendo las tareas del período actual (ej. 2026, Octubre, Semana 41)
 * o si, habiendo completado todas las del período actual, la sección ya refleja el próximo período (ej. 2027, Noviembre).
 */
export function getPeriodContextLabel(
  periodicity: PeriodicityType | null | undefined,
  pendingCount: number = 0,
  totalTasks: number = 0,
  referenceDate: Date = new Date()
): PeriodContextInfo | null {
  if (!periodicity) return null;

  const MONTH_NAMES = [
    'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
    'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
  ];
  const MONTH_SHORTS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const DAY_SHORTS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];

  const isRolledOver = totalTasks > 0 && pendingCount === 0;

  if (periodicity === 'year') {
    const curYear = referenceDate.getFullYear();
    if (isRolledOver) {
      const nextYear = curYear + 1;
      return {
        label: `${curYear} hecho. Las que ves son para ${nextYear}.`,
        shortLabel: `${nextYear}`,
        compactLabel: `${curYear} hecho`,
        nextLabel: `estas son para ${nextYear}`,
        isRolledOver: true,
        activePeriod: `${nextYear}`,
        nextPeriodDate: getNextPeriodDate('year', referenceDate)
      };
    }
    return {
      label: `Año ${curYear}`,
      shortLabel: `${curYear}`,
      compactLabel: `${curYear}`,
      isRolledOver: false,
      activePeriod: `${curYear}`
    };
  }

  if (periodicity === 'month') {
    const curMIdx = referenceDate.getMonth();
    const curYear = referenceDate.getFullYear();
    const curName = MONTH_NAMES[curMIdx];
    if (isRolledOver) {
      const nextMIdx = (curMIdx + 1) % 12;
      const nextYear = curMIdx === 11 ? curYear + 1 : curYear;
      const nextName = MONTH_NAMES[nextMIdx];
      return {
        label: `${curName} hecho. Las que ves son para ${nextName.toLowerCase()} de ${nextYear}.`,
        shortLabel: `${nextName}`,
        compactLabel: `${curName} hecho`,
        nextLabel: `estas son para ${nextName.toLowerCase()}`,
        isRolledOver: true,
        activePeriod: `${nextName}`,
        nextPeriodDate: getNextPeriodDate('month', referenceDate)
      };
    }
    return {
      label: `${curName} ${curYear}`,
      shortLabel: `${curName}`,
      compactLabel: curName,
      isRolledOver: false,
      activePeriod: `${curName}`
    };
  }

  if (periodicity === 'week') {
    const d = new Date(Date.UTC(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate()));
    const dayNum = d.getUTCDay() || 7;
    d.setUTCDate(d.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    const weekNo = Math.ceil((((d.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);

    // Fechas de inicio (lunes) y fin (domingo)
    const monday = new Date(referenceDate);
    const day = monday.getDay();
    const diff = monday.getDate() - day + (day === 0 ? -6 : 1);
    monday.setDate(diff);
    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);

    const mMonth = MONTH_SHORTS[monday.getMonth()];
    const sMonth = MONTH_SHORTS[sunday.getMonth()];
    const dateRange = monday.getMonth() === sunday.getMonth()
      ? `${monday.getDate()}–${sunday.getDate()} ${sMonth}`
      : `${monday.getDate()} ${mMonth}–${sunday.getDate()} ${sMonth}`;

    if (isRolledOver) {
      const nextMonday = getNextPeriodDate('week', referenceDate);
      const renewal = `se renuevan el lunes ${nextMonday.getDate()} ${MONTH_SHORTS[nextMonday.getMonth()]}`;
      return {
        label: `Semana hecha. Se mantienen marcadas hasta el lunes ${nextMonday.getDate()} ${MONTH_SHORTS[nextMonday.getMonth()]}.`,
        shortLabel: `Sem. ${weekNo}`,
        compactLabel: 'Semana hecha',
        nextLabel: renewal,
        isRolledOver: true,
        activePeriod: `Semana ${weekNo}`,
        nextPeriodDate: nextMonday
      };
    }
    return {
      label: `Semana ${weekNo} · ${dateRange}`,
      shortLabel: `Sem. ${weekNo}`,
      compactLabel: dateRange,
      isRolledOver: false,
      activePeriod: `Semana ${weekNo}`
    };
  }

  if (periodicity === 'day') {
    const dayName = DAY_SHORTS[referenceDate.getDay()];
    const mName = MONTH_SHORTS[referenceDate.getMonth()];
    if (isRolledOver) {
      const tom = getNextPeriodDate('day', referenceDate);
      const tomDayName = DAY_SHORTS[tom.getDay()];
      const tomMName = MONTH_SHORTS[tom.getMonth()];
      return {
        label: `Hecho por hoy. Las que ves son para mañana, ${tomDayName} ${tom.getDate()} ${tomMName}.`,
        shortLabel: 'Mañana',
        compactLabel: 'Hecho por hoy',
        nextLabel: 'estas son para mañana',
        isRolledOver: true,
        activePeriod: 'Mañana',
        nextPeriodDate: getNextPeriodDate('day', referenceDate)
      };
    }
    // Bajo «Diarias», «Hoy» no añade nada: solo se dice el día si se está mirando otro.
    const isToday = referenceDate.toDateString() === new Date().toDateString();
    const dayText = `${dayName} ${referenceDate.getDate()} ${mName}`;
    return {
      label: isToday ? `Hoy · ${dayText}` : dayText,
      shortLabel: isToday ? 'Hoy' : dayText,
      compactLabel: isToday ? '' : dayText,
      isRolledOver: false,
      activePeriod: isToday ? 'Hoy' : dayText
    };
  }

  return null;
}

