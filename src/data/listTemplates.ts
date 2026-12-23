import type { CustomList, ListSection, ListType, TaskItem } from '../models/Task';
import { useAppStore } from '../store/useAppStore';
import { ensureAllGymRoutinesExist } from '../utils/gymExercises';
import { DEFAULT_SMART_LIST_VISIBILITY } from '../constants/smartLists';

/** Recordatorio de ejemplo: título y, si hace falta, su sección (por posición), frecuencia y veces. */
interface Starter {
  title: string;
  section?: number;
  cycle?: 'day' | 'week' | 'month' | 'year';
  times?: number;
}

export interface ListTemplate {
  /** También es la id de la lista la primera vez que se crea. */
  id: string;
  name: string;
  /** Una frase: qué hace esta lista que no haga una normal. */
  about: string;
  icon: string;
  color: string;
  type: ListType;
  sections?: string[];
  starters?: Starter[];
  options?: Partial<CustomList>;
  /** Solo tiene sentido una por cuenta. */
  single?: boolean;
}

export const LIST_TEMPLATES: ListTemplate[] = [
  {
    id: 'compras', name: 'Compra', icon: 'cart', color: '#F59E0B', type: 'shopping',
    about: 'Se ordena sola por pasillos y suma lo que llevas gastado.',
    options: { groupBy: 'aisles', isFinancial: true },
  },
  {
    id: 'gimnasio', name: 'Gimnasio', icon: 'dumbbell', color: '#E63946', type: 'gym', single: true,
    about: 'Rutinas por días, con series, pesos y descansos.',
    options: { activeRoutineSplit: 'torso_pierna_4d', weeklyGoalDays: 4 },
  },
  {
    id: 'limpieza', name: 'Limpieza', icon: 'sparkles', color: '#38BDF8', type: 'routines', single: true,
    about: 'Cada tarea vuelve cuando toca: diaria, semanal, mensual o anual.',
    sections: ['Diarias', 'Semanales', 'Mensuales', 'Anuales'],
    starters: [
      { title: 'Hacer la cama', section: 0, cycle: 'day' }, { title: 'Fregar los platos', section: 0, cycle: 'day' },
      { title: 'Pasar la aspiradora', section: 1, cycle: 'week' }, { title: 'Limpiar el baño', section: 1, cycle: 'week' },
      { title: 'Cambiar las sábanas', section: 1, cycle: 'week' }, { title: 'Limpiar la nevera', section: 2, cycle: 'month' },
      { title: 'Limpiar los cristales', section: 2, cycle: 'month' }, { title: 'Ordenar los armarios', section: 3, cycle: 'year' },
    ],
  },
  {
    id: 'care', name: 'Bienestar', icon: 'heart', color: '#FF6584', type: 'routines', single: true,
    about: 'Hábitos de cada día y cómo te vas sintiendo.',
    sections: ['Hábitos vitales', 'Diarias', 'Semanales'],
    starters: [
      { title: 'Beber agua', section: 0, cycle: 'day', times: 8 }, { title: 'Dormir ocho horas', section: 0, cycle: 'day' },
      { title: 'Salir a caminar', section: 1, cycle: 'day' }, { title: 'Quedar con alguien', section: 2, cycle: 'week' },
    ],
  },
  {
    id: 'propositos', name: 'Propósitos', icon: 'star', color: '#5E5CE6', type: 'goals', single: true,
    about: 'Apunta cómo va cada uno durante el año y haz balance al final.',
    sections: [],
  },
  {
    id: 'trabajo', name: 'Trabajo', icon: 'briefcase', color: '#0284C7', type: 'simple',
    about: 'Un tablero con lo pendiente, lo que está en marcha y lo que espera.',
    sections: ['Por hacer', 'En marcha', 'Esperando respuesta'],
    options: { layout: 'columns' },
  },
  {
    id: 'estudios', name: 'Estudios', icon: 'cap', color: '#6366F1', type: 'simple',
    about: 'Exámenes, entregas y temas por repasar.',
    sections: ['Exámenes', 'Entregas', 'Por repasar'],
  },
  {
    id: 'fechas', name: 'Cumpleaños y citas', icon: 'gift', color: '#FF375F', type: 'events',
    about: 'Cuenta atrás y un aviso unos días antes.',
    options: { defaultAlertDays: 3 },
  },
  {
    id: 'caducidades', name: 'Caducidades', icon: 'card', color: '#F4A261', type: 'caducidades', single: true,
    about: 'Carnés, seguros y suscripciones, con aviso antes de que venzan.',
    sections: ['Tarjetas y Documentos', 'Suscripciones'],
    options: { isFinancial: true, defaultAlertDays: 15 },
  },
  {
    id: 'biblioteca', name: 'Series, pelis y libros', icon: 'video', color: '#457B9D', type: 'library',
    about: 'Lo que quieres ver, lo que tienes a medias y lo que te gustó.',
    sections: ['Series', 'Películas', 'Libros'],
  },
  {
    id: 'viaje', name: 'Viaje', icon: 'plane', color: '#20B2AA', type: 'simple',
    about: 'La maleta y lo que hay que dejar cerrado antes de salir.',
    sections: ['Antes de salir', 'Maleta', 'Al volver'],
    starters: [
      { title: 'Revisar el DNI o el pasaporte', section: 0 }, { title: 'Sacar los billetes', section: 0 },
      { title: 'Cargador', section: 1 }, { title: 'Neceser', section: 1 }, { title: 'Medicación', section: 1 },
      { title: 'Poner una lavadora', section: 2 },
    ],
  },
  {
    id: 'que_he_hecho', name: 'Qué he hecho', icon: 'book', color: '#8D6E63', type: 'que_he_hecho', single: true,
    about: 'Un diario de planes y recuerdos, por fechas y por personas.',
  },
];

/** Vence la frecuencia por la sección (así funciona el resto de la app) y, si no, por la propia tarea. */
const CYCLE_ID = { day: 'cycle_day', week: 'cycle_week', month: 'cycle_month', year: 'cycle_year' } as const;
const SECTION_SUFFIX: Record<string, string> = {
  Diarias: 'diarias', Semanales: 'semanales', Mensuales: 'mensuales', Anuales: 'anuales', 'Hábitos vitales': 'habitos_vitales',
};

/**
 * Crea la lista de una plantilla con sus secciones, ejemplos y opciones, y devuelve su id.
 * Si ya existe y es de las que solo tienen sentido una vez, devuelve la que hay.
 */
export function createListFromTemplate(template: ListTemplate, { examples = true } = {}): string {
  const state = useAppStore.getState();
  const existing = state.lists.find((l) => l.id === template.id && !l.deleted_at);
  if (existing && template.single) return existing.id;
  const listId = existing ? `${template.id}-${crypto.randomUUID().slice(0, 8)}` : template.id;
  const now = new Date().toISOString();

  // Dos listas con el mismo nombre se confunden (y la barra lateral solo enseña una).
  const taken = new Set(state.lists.filter((l) => !l.deleted_at).map((l) => l.name.trim().toLowerCase()));
  let name = template.name;
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${template.name} ${n}`;

  state.addList({
    id: listId, name, icon: template.icon, color: template.color, listType: template.type,
    specialType: template.type === 'caducidades' || template.type === 'que_he_hecho' ? template.type : undefined,
    order: state.lists.length, updated_at: now, ...template.options,
  });

  if (template.type === 'gym') {
    ensureAllGymRoutinesExist(listId, state.userId || '');
    return listId;
  }

  const names = template.type === 'goals' ? goalYears(new Date()) : template.sections ?? [];
  const sectionIds = names.map((name, order) => {
    const id = `sec_${listId}_${SECTION_SUFFIX[name] ?? order}`;
    state.addListSection({ id, listId, name, order, updated_at: now } as ListSection);
    return id;
  });

  if (examples && template.starters?.length) {
    state.addTasksBatch(template.starters.map((s, order): Partial<TaskItem> => ({
      title: s.title,
      categoryId: listId,
      sectionId: s.section === undefined ? undefined : sectionIds[s.section],
      cycle_id: s.cycle && CYCLE_ID[s.cycle],
      targetCount: s.times,
      order,
    })));
  }
  return listId;
}

/** En los dos últimos meses del año ya se piensa en el siguiente. */
export function goalYears(now: Date): string[] {
  const year = now.getFullYear();
  return now.getMonth() >= 10 ? [String(year + 1), String(year)] : [String(year)];
}

/** Primera vez: solo las listas elegidas. A partir de aquí la cuenta no recibe contenido que no haya pedido. */
export function finishAccountSetup(templateIds: string[]): void {
  for (const template of LIST_TEMPLATES) {
    if (templateIds.includes(template.id)) createListFromTemplate(template);
  }
  try { localStorage.setItem('hide_onboarding_guide', 'true'); } catch { /* sin almacenamiento */ }
  useAppStore.setState((state) => ({
    accountSetup: 'chosen' as const,
    smartListVisibility: { ...DEFAULT_SMART_LIST_VISIBILITY, ...state.smartListVisibility, smart_primeros_pasos: false },
    preferences_updated_at: new Date().toISOString(),
    _preferences_dirty: true,
  }));
}
