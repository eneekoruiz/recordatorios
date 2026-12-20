import type { TaskItem } from '../../models/Task';
import { getRoomForCleaningTask, isLimpiezaList } from '../../utils/specialLists';
import type { ListDomainModule, SpecialSectionGroup, SpecialSectionSpec } from './types';

export const LIMPIEZA_ROOM_SPECS: SpecialSectionSpec[] = [
  { key: 'para_empezar', label: 'Para empezar', icon: 'play-circle', color: '#34c759', order: 0 },
  { key: 'cocina', label: 'Cocina', icon: 'utensils', color: '#ff9500', order: 1 },
  { key: 'bano', label: 'Baño', icon: 'bath', color: '#0a84ff', order: 2 },
  { key: 'habitacion', label: 'Habitación', icon: 'bed', color: '#af52de', order: 3 },
  { key: 'salon', label: 'Salón y Zonas Comunes', icon: 'sofa', color: '#5856d6', order: 4 },
  { key: 'pasillo', label: 'Pasillo / Entrada', icon: 'door-open', color: '#32ade6', order: 5 },
  { key: 'balcon', label: 'Balcón / Terraza', icon: 'sun', color: '#ffcc00', order: 6 },
  { key: 'general', label: 'General', icon: 'home', color: '#8e8e93', order: 7 },
  { key: 'para_terminar', label: 'Para terminar', icon: 'check-circle-2', color: '#30d158', order: 8 },
];

const ROOM_NAME_TO_KEY: Record<string, string> = {
  'Para empezar': 'para_empezar',
  'Cocina': 'cocina',
  'Baño': 'bano',
  'Habitación': 'habitacion',
  'Salón y Zonas Comunes': 'salon',
  'Pasillo / Entrada': 'pasillo',
  'Balcón': 'balcon',
  'Balcón / Terraza': 'balcon',
  'General': 'general',
  'Para terminar': 'para_terminar',
};

export const limpiezaModule: ListDomainModule = {
  id: 'limpieza',
  label: 'Limpieza del hogar',
  accentColor: '#ff9500',
  defaultSortMode: 'routine',
  viewModes: [
    { id: 'sections', label: 'Por frecuencias' },
    { id: 'mixed', label: 'Por estancias (continua)' },
  ],
  capabilities: {
    customSections: true,
    exerciseQuickSwap: false,
    emergencyPlan: true,
    groceryAutoClassify: false,
    supportsDuration: true,
    supportsSequenceMode: true,
  },

  matches(listIdOrView, list) {
    return isLimpiezaList(listIdOrView, list);
  },

  getSpecialSections() {
    return LIMPIEZA_ROOM_SPECS;
  },

  classifyTaskSection(task) {
    const room = getRoomForCleaningTask(task.title || '');
    return ROOM_NAME_TO_KEY[room] || 'general';
  },

  groupTasksForSpecialMode(tasks): SpecialSectionGroup[] {
    const buckets = new Map<string, TaskItem[]>();
    for (const spec of LIMPIEZA_ROOM_SPECS) {
      buckets.set(spec.key, []);
    }
    for (const task of tasks) {
      const key = this.classifyTaskSection!(task);
      const list = buckets.get(key) || buckets.get('general')!;
      list.push(task);
    }
    return LIMPIEZA_ROOM_SPECS
      .map((spec) => ({ spec, tasks: buckets.get(spec.key) || [] }))
      .filter((group) => group.tasks.length > 0);
  },
};
