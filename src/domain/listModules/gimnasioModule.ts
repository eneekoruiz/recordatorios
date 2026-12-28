import type { CustomExercise, GymMuscleGroup, TaskItem } from '../../models/Task';
import { GYM_EXERCISE_CATALOG, getExerciseAlternatives } from '../../utils/gymExercises';
import { plural } from '../../utils/format';
import { formatRestSeconds } from '../../utils/seriesTasks';
import { isGymList } from '../../utils/specialLists';
import type { ListDomainContext, ListDomainModule, SpecialSectionGroup, SpecialSectionSpec } from './types';

export const GYM_MUSCLE_GROUP_SECTIONS: (SpecialSectionSpec & { key: GymMuscleGroup })[] = [
  { key: 'multiarticular', label: 'Multiarticulares', icon: 'flame', color: '#ff3b30', order: 0, description: 'Compuestos básicos que movilizan varios grupos musculares' },
  { key: 'espalda', label: 'Espalda', icon: 'shield', color: '#0a84ff', order: 1, description: 'Tracción vertical y horizontal para dorsal, romboides y trapecio' },
  { key: 'pecho', label: 'Pecho', icon: 'dumbbell', color: '#ff9500', order: 2, description: 'Empujes horizontales, inclinados y aperturas' },
  { key: 'pierna', label: 'Pierna', icon: 'footprints', color: '#34c759', order: 3, description: 'Cuádriceps, isquiosurales, glúteo y gemelos' },
  { key: 'hombro', label: 'Hombro', icon: 'zap', color: '#af52de', order: 4, description: 'Deltoides anterior, lateral y posterior' },
  { key: 'biceps', label: 'Bíceps', icon: 'biceps-flexed', color: '#5856d6', order: 5, description: 'Flexión de codo con barra, mancuerna o polea' },
  { key: 'triceps', label: 'Tríceps', icon: 'sparkles', color: '#ff2d55', order: 6, description: 'Extensiones, fondos y empujes de brazo' },
  { key: 'core', label: 'Core y Estiramientos', icon: 'heart-pulse', color: '#32ade6', order: 7, description: 'Abdominales, estabilidad lumbopélvica y movilidad' },
];

export const MUSCLE_GROUP_LABELS: Record<GymMuscleGroup, string> = {
  multiarticular: 'Multiarticulares',
  espalda: 'Espalda',
  pecho: 'Pecho',
  pierna: 'Pierna',
  hombro: 'Hombro',
  biceps: 'Bíceps',
  triceps: 'Tríceps',
  core: 'Core',
};

function normalize(text: string): string {
  return (text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const COMPOUND_PATTERNS = [
  /sentadilla/i,
  /peso muerto/i,
  /press (de )?banca/i,
  /press militar/i,
  /dominad/i,
  /remo con barra/i,
  /hip thrust/i,
  /prensa/i,
  /zancada/i,
  /fondos/i,
  /clean|snatch|thruster/i,
];

function mapCatalogCategory(cat: string): GymMuscleGroup {
  switch (cat) {
    case 'pecho':
      return 'pecho';
    case 'espalda':
      return 'espalda';
    case 'hombro':
      return 'hombro';
    case 'triceps':
      return 'triceps';
    case 'biceps':
      return 'biceps';
    case 'pierna':
    case 'femoral':
    case 'gemelos':
      return 'pierna';
    case 'core':
    case 'cardio':
    default:
      return 'core';
  }
}

export function isCompoundExercise(title: string, customExercises: CustomExercise[] = []): boolean {
  const norm = normalize(title);
  if (!norm) return false;
  const customMatch = customExercises.find((ex) => !ex.deleted_at && normalize(ex.name) === norm);
  if (customMatch) {
    return Boolean(customMatch.isCompound || customMatch.muscleGroup === 'multiarticular');
  }
  return COMPOUND_PATTERNS.some((pattern) => pattern.test(norm));
}

/**
 * Resuelve el grupo muscular anatómico exacto de un ejercicio (para filtrar alternativas coherentes).
 */
export function classifyGymMuscleGroup(
  title: string,
  customExercises: CustomExercise[] = [],
  explicitGroup?: GymMuscleGroup
): GymMuscleGroup {
  if (explicitGroup) return explicitGroup;
  const norm = normalize(title);
  if (!norm) return 'multiarticular';

  const customMatch = customExercises.find((ex) => !ex.deleted_at && normalize(ex.name) === norm);
  if (customMatch) return customMatch.muscleGroup;

  // Pass 1: exact name or exact synonym match
  for (const item of GYM_EXERCISE_CATALOG) {
    if (normalize(item.name) === norm) return mapCatalogCategory(item.category);
    if (item.synonyms.some((syn) => normalize(syn) === norm)) {
      return mapCatalogCategory(item.category);
    }
  }

  // Pass 2: exact alternative match
  for (const item of GYM_EXERCISE_CATALOG) {
    if (item.alternatives.some((alt) => normalize(alt.name) === norm)) {
      return mapCatalogCategory(item.category);
    }
  }

  // Pass 3: longest synonym/name substring match (prevents short 'remo' cardio synonym overriding 'remo en polea')
  let bestMatch: { category: GymMuscleGroup; len: number } | null = null;
  for (const item of GYM_EXERCISE_CATALOG) {
    const candidates = [item.name, ...item.synonyms, ...item.alternatives.map((a) => a.name)];
    for (const cand of candidates) {
      const nc = normalize(cand);
      if (nc.length < 4) continue;
      if (item.category === 'cardio' && nc === 'remo' && !/(ergometr|cardio|concept)/i.test(norm)) continue;
      if ((norm.includes(nc) || nc.includes(norm)) && (!bestMatch || nc.length > bestMatch.len)) {
        bestMatch = { category: mapCatalogCategory(item.category), len: nc.length };
      }
    }
  }
  if (bestMatch) return bestMatch.category;

  const catalogResult = getExerciseAlternatives(title);
  if (catalogResult.found) return mapCatalogCategory(catalogResult.category);

  if (/(tricep|frances|katana|cuerda|extension de codo)/i.test(norm)) return 'triceps';
  if (/(bicep|curl|martillo|predicador|concentrado)/i.test(norm)) return 'biceps';
  if (/(espalda|remo|jalon|dominad|face pull|lumbar|pull over|pulldown)/i.test(norm)) return 'espalda';
  if (/(pecho|pectoral|banca|apertura|cruce|flexion|fondos)/i.test(norm)) return 'pecho';
  if (/(pierna|sentadilla|cuadricep|femoral|isquio|gluteo|gemelo|zancada|prensa|hip thrust|peso muerto rumano|abducc|aducc)/i.test(norm)) return 'pierna';
  if (/(hombro|deltoid|militar|elevacion|pajaros|arnold)/i.test(norm)) return 'hombro';
  if (/(core|abdom|plancha|crunch|pajita|rueda|oblicuo|estiramiento)/i.test(norm)) return 'core';
  return 'multiarticular';
}

/**
 * Determina en qué sección visual se agrupa una tarea dentro del modo "Por grupo muscular".
 */
export function classifyGymDisplaySection(
  task: Pick<TaskItem, 'title' | 'muscleGroup' | 'activeSubstitution'>,
  customExercises: CustomExercise[] = []
): GymMuscleGroup {
  const effectiveTitle = task.activeSubstitution?.substitutedTitle || task.title;
  const effectiveGroup = task.activeSubstitution?.muscleGroup || task.muscleGroup;
  if (effectiveGroup === 'multiarticular' || isCompoundExercise(effectiveTitle, customExercises)) {
    return 'multiarticular';
  }
  return classifyGymMuscleGroup(effectiveTitle, customExercises, effectiveGroup);
}

export interface MuscleGroupAlternativeOption {
  id: string;
  name: string;
  muscleGroup: GymMuscleGroup;
  equipment: string;
  note: string;
  isCustom: boolean;
  defaultSets?: number;
  defaultRestSec?: number;
}

/**
 * Devuelve únicamente ejercicios que pertenecen al MISMO grupo muscular.
 */
export function getExercisesForMuscleGroup(
  muscleGroup: GymMuscleGroup,
  customExercises: CustomExercise[] = [],
  excludeTitle?: string
): MuscleGroupAlternativeOption[] {
  const excludedNorm = excludeTitle ? normalize(excludeTitle) : '';
  const results: MuscleGroupAlternativeOption[] = [];
  const seen = new Set<string>();

  const pushUnique = (opt: MuscleGroupAlternativeOption) => {
    const key = normalize(opt.name);
    if (!key || key === excludedNorm || seen.has(key)) return;
    seen.add(key);
    results.push(opt);
  };

  // 1. Primero ejercicios personalizados del usuario para ese mismo grupo muscular
  for (const custom of customExercises) {
    if (custom.deleted_at) continue;
    if (custom.muscleGroup !== muscleGroup) continue;
    pushUnique({
      id: custom.id,
      name: custom.name,
      muscleGroup: custom.muscleGroup,
      equipment: custom.equipment || 'Personalizado',
      note: custom.notes || 'Ejercicio personalizado de tu perfil',
      isCustom: true,
      defaultSets: custom.defaultSets,
      defaultRestSec: custom.defaultRestSec,
    });
  }

  // 2. Alternativas directas del ejercicio actual si comparten exactamente el mismo grupo
  if (excludeTitle) {
    const direct = getExerciseAlternatives(excludeTitle);
    const directGroup = direct.found ? mapCatalogCategory(direct.category) : null;
    if (direct.found && (directGroup === muscleGroup || muscleGroup === 'multiarticular')) {
      for (const alt of direct.alternatives) {
        pushUnique({
          id: `catalog_alt_${normalize(alt.name)}`,
          name: alt.name,
          muscleGroup,
          equipment: alt.equipment,
          note: alt.note,
          isCustom: false,
        });
      }
    }
  }

  // 3. Catálogo completo filtrado estrictamente por el grupo muscular solicitado
  for (const item of GYM_EXERCISE_CATALOG) {
    const mapped = mapCatalogCategory(item.category);
    const matchesTarget = muscleGroup === 'multiarticular'
      ? isCompoundExercise(item.name, customExercises)
      : mapped === muscleGroup;
    if (!matchesTarget) continue;

    pushUnique({
      id: item.id,
      name: item.name,
      muscleGroup,
      equipment: item.categoryLabel,
      note: [plural(item.defaultSets, 'serie'), item.defaultRestSeconds > 0 && `${formatRestSeconds(item.defaultRestSeconds)} de descanso`].filter(Boolean).join(' · '),
      isCustom: false,
      defaultSets: item.defaultSets,
      defaultRestSec: item.defaultRestSeconds,
    });

    for (const alt of item.alternatives) {
      pushUnique({
        id: `${item.id}_${normalize(alt.name)}`,
        name: alt.name,
        muscleGroup,
        equipment: alt.equipment,
        note: alt.note,
        isCustom: false,
        defaultSets: item.defaultSets,
        defaultRestSec: item.defaultRestSeconds,
      });
    }
  }

  return results;
}

export const gimnasioModule: ListDomainModule = {
  id: 'gimnasio',
  label: 'Gimnasio',
  accentColor: '#ff3b30',
  defaultSortMode: 'manual',
  viewModes: [
    { id: 'days', label: 'Por días' },
    { id: 'muscle_groups', label: 'Por grupo muscular' },
  ],
  capabilities: {
    customSections: true,
    exerciseQuickSwap: true,
    emergencyPlan: false,
    groceryAutoClassify: false,
    supportsDuration: true,
    supportsSequenceMode: true,
  },

  matches(listIdOrView, list) {
    return isGymList(listIdOrView, list);
  },

  getSpecialSections() {
    return GYM_MUSCLE_GROUP_SECTIONS;
  },

  classifyTaskSection(task, context?: ListDomainContext) {
    return classifyGymDisplaySection(task, context?.customExercises || []);
  },

  groupTasksForSpecialMode(tasks, context?: ListDomainContext): SpecialSectionGroup[] {
    const customExercises = context?.customExercises || [];
    const buckets = new Map<GymMuscleGroup, TaskItem[]>();
    for (const spec of GYM_MUSCLE_GROUP_SECTIONS) {
      buckets.set(spec.key, []);
    }
    for (const task of tasks) {
      if (task.isRest) continue;
      const group = classifyGymDisplaySection(task, customExercises);
      buckets.get(group)!.push(task);
    }
    return GYM_MUSCLE_GROUP_SECTIONS
      .map((spec) => ({ spec, tasks: buckets.get(spec.key) || [] }))
      .filter((group) => group.tasks.length > 0);
  },
};
