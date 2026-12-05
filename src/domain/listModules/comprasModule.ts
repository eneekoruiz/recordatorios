import type { TaskItem } from '../../models/Task';
import { getGroceryCategory, isShoppingList } from '../../utils/specialLists';
import type { ListDomainModule, SpecialSectionGroup, SpecialSectionSpec } from './types';

export const COMPRAS_AISLE_SPECS: SpecialSectionSpec[] = [
  { key: 'frutas_verduras', label: 'Frutas y Verduras', icon: 'apple', color: '#34c759', order: 0 },
  { key: 'carniceria_pescaderia', label: 'Carnicería y Pescadería', icon: 'beef', color: '#ff3b30', order: 1 },
  { key: 'lacteos_huevos', label: 'Lácteos y Huevos', icon: 'milk', color: '#5ac8fa', order: 2 },
  { key: 'panaderia_desayuno', label: 'Panadería y Desayuno', icon: 'croissant', color: '#ff9500', order: 3 },
  { key: 'despensa_secos', label: 'Despensa y Secos', icon: 'package', color: '#af52de', order: 4 },
  { key: 'congelados', label: 'Congelados', icon: 'snowflake', color: '#0a84ff', order: 5 },
  { key: 'bebidas', label: 'Bebidas', icon: 'glass-water', color: '#32ade6', order: 6 },
  { key: 'hogar_limpieza', label: 'Limpieza y Cuidado Personal', icon: 'sparkles', color: '#ff2d55', order: 7 },
  { key: 'otros', label: 'Otros productos', icon: 'shopping-bag', color: '#8e8e93', order: 8 },
];

const GROCERY_CATEGORY_TO_KEY: Record<string, string> = {
  'Frutas y Verduras': 'frutas_verduras',
  'Carnes y Pescados': 'carniceria_pescaderia',
  'Lácteos y Huevos': 'lacteos_huevos',
  'Panadería y Despensa': 'panaderia_desayuno',
  'Congelados': 'congelados',
  'Bebidas': 'bebidas',
  'Limpieza y Hogar': 'hogar_limpieza',
  'Cuidado Personal': 'hogar_limpieza',
};

export const comprasModule: ListDomainModule = {
  id: 'compras',
  label: 'Lista de la Compra',
  accentColor: '#ff9500',
  defaultSortMode: 'manual',
  viewModes: [
    { id: 'sections', label: 'Por frecuencia' },
  ],
  capabilities: {
    customSections: true,
    exerciseQuickSwap: false,
    emergencyPlan: false,
    groceryAutoClassify: true,
    supportsDuration: false,
    supportsSequenceMode: false,
  },

  matches(listIdOrView, list) {
    return isShoppingList(listIdOrView, list);
  },

  getSpecialSections() {
    return COMPRAS_AISLE_SPECS;
  },

  classifyTaskSection(task) {
    const category = getGroceryCategory(task.title || '');
    return (category && GROCERY_CATEGORY_TO_KEY[category]) || 'otros';
  },

  groupTasksForSpecialMode(tasks): SpecialSectionGroup[] {
    const buckets = new Map<string, TaskItem[]>();
    for (const spec of COMPRAS_AISLE_SPECS) buckets.set(spec.key, []);
    for (const task of tasks) {
      const key = this.classifyTaskSection!(task);
      (buckets.get(key) || buckets.get('otros')!).push(task);
    }
    return COMPRAS_AISLE_SPECS
      .map((spec) => ({ spec, tasks: buckets.get(spec.key) || [] }))
      .filter((group) => group.tasks.length > 0);
  },
};
