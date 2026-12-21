import { VITAL_HABITS_LIST_ID, VITAL_HABIT_TITLE_REGEX } from './vitalHabits';
import type { TaskItem } from '../models/Task';

const normalize = (s?: string | null): string =>
  (s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

export interface ContentMigrationStore {
  tasks: Record<string, TaskItem>;
  lists?: any[];
  listSections?: any[];
  cycles?: any[];
  tombstones?: { tasks?: any[]; lists?: any[] };
  addList: (list: any) => void;
  updateList?: (id: string, updates: any) => void;
  deleteList?: (id: string) => void;
  addListSection: (sec: any) => void;
  updateListSection?: (id: string, updates: any) => void;
  deleteListSection?: (id: string) => void;
  addCycle?: (cycle: any) => void;
  updateCycle?: (id: string, updates: any) => void;
  addTask: (task: Partial<TaskItem>) => void;
  updateTask: (id: string, updates: Partial<TaskItem>) => void;
  deleteTask?: (id: string) => void;
}

/**
 * Migración idempotente de contenidos y secciones críticas:
 * 1. Integra Hábitos vitales como subsección fija en Quehaceres diarios (sin duración).
 * 2. Migra cualquier microhábito vital a Quehaceres > Hábitos vitales, restaurando tareas si estaban soft-deleted.
 * 3. Retira la lista independiente de Hábitos vitales tras mover con seguridad todo su contenido.
 * 4. Garantiza 'Limpiar el horno a fondo' en frecuencia mensual.
 * 5. Modifica 'Regar las plantas' para incluir 'Añadir abono para que crezcan más rápido'.
 * 6. Reestructura 'Limpiar espejos' en frecuencia semanal con 3 subtareas y 10 min de duración máxima.
 * 7. Añade la tarea semanal 'Tirar el albornoz a la lavadora'.
 * 8. Configura la Biblioteca de vida unificada.
 */
export function runContentMigrations(store: ContentMigrationStore): void {
  const allEverTasks = [
    ...Object.values(store.tasks || {}),
    ...(store.tombstones?.tasks || [])
  ];
  const hasTaskEver = (predicate: (t: TaskItem) => boolean): boolean => {
    return allEverTasks.some(t => predicate(t as TaskItem));
  };
  const tasks = store.tasks || {};
  const lists = store.lists || [];
  const sections = store.listSections || [];
  const NOW = new Date().toISOString();
  const EPOCH = new Date(0).toISOString();

  // Encontrar o crear secciones de referencia para rutinas
  const findOrCreateSection = (listId: string, periodicityName: string, fallbackId: string) => {
    let sec = sections.find(s => s.listId === listId && normalize(s.name).includes(normalize(periodicityName)));
    if (!sec) {
      sec = {
        id: fallbackId,
        listId,
        name: periodicityName,
        order: periodicityName === 'Hábitos vitales' ? 0 : periodicityName === 'Diarias' ? 1 : periodicityName === 'Semanales' ? 2 : 3,
        updated_at: EPOCH
      };
      store.addListSection(sec);
    }
    return sec;
  };

  const limpiezaList = lists.find(l => l.id === 'limpieza' || normalize(l.name).includes('limpieza'));
  const quehaceresList = lists.find(l => l.id === 'quehaceres' || normalize(l.name).includes('quehacer')) || { id: 'quehaceres' };

  // ──────────────────────────────────────────────────────────────────────────
  // 1. BIENESTAR (CARE) & HÁBITOS VITALES COMO SECCIÓN
  // ──────────────────────────────────────────────────────────────────────────
  let bienestarList = lists.find(l => !l.deleted_at && (l.id === 'care' || normalize(l.name) === 'care' || normalize(l.name) === 'bienestar'));
  if (!bienestarList) {
    const existingDeleted = lists.find(l => l.id === 'care' || normalize(l.name) === 'care' || normalize(l.name) === 'bienestar');
    if (existingDeleted) {
      store.updateList?.(existingDeleted.id, {
        name: 'Bienestar',
        icon: 'heart',
        color: '#af52de',
        listType: 'routines',
        deleted_at: undefined,
        updated_at: NOW
      });
      bienestarList = { ...existingDeleted, name: 'Bienestar', icon: 'heart', color: '#af52de', listType: 'routines', deleted_at: undefined };
    } else {
      const newList = {
        id: 'care',
        name: 'Bienestar',
        icon: 'heart',
        color: '#af52de',
        listType: 'routines',
        order: 0,
        created_at: NOW,
        updated_at: NOW
      };
      store.addList(newList);
      bienestarList = newList;
    }
  } else if (bienestarList.name !== 'Bienestar') {
    store.updateList?.(bienestarList.id, { name: 'Bienestar', updated_at: NOW });
    bienestarList.name = 'Bienestar';
  }

  const bienestarListId = bienestarList.id;

  // Sección 'Hábitos vitales' dentro de Bienestar
  let secHabitosVitales = sections.find(s => s.listId === bienestarListId && (s.id === 'sec_care_habitos_vitales' || s.id === 'sec_habitos_vitales' || normalize(s.name).includes('vital')));
  if (!secHabitosVitales) {
    secHabitosVitales = {
      id: 'sec_care_habitos_vitales',
      listId: bienestarListId,
      name: 'Hábitos vitales',
      order: 0,
      updated_at: NOW
    };
    store.addListSection(secHabitosVitales);
  }
  const vitalSectionId = secHabitosVitales.id;

  // Secciones habituales de Bienestar (Diarias, Semanales, Mensuales, Anuales)
  const secCareDiarias = findOrCreateSection(bienestarListId, 'Diarias', `sec_${bienestarListId}_diarias`);
  findOrCreateSection(bienestarListId, 'Semanales', `sec_${bienestarListId}_semanales`);
  findOrCreateSection(bienestarListId, 'Mensuales', `sec_${bienestarListId}_mensuales`);
  findOrCreateSection(bienestarListId, 'Anuales', `sec_${bienestarListId}_anuales`);

  // Retirar / marcar como borrada cualquier lista independiente residual de Hábitos vitales
  const oldHabitosLists = lists.filter(l => !l.deleted_at && (l.id === VITAL_HABITS_LIST_ID || normalize(l.name) === 'habitos vitales'));
  oldHabitosLists.forEach(l => {
    if (store.deleteList) {
      store.deleteList(l.id);
    } else {
      store.updateList?.(l.id, { deleted_at: NOW, updated_at: NOW });
    }
    l.deleted_at = NOW;
  });

  // Tareas de hogar/limpieza (horno, plantas, espejos, albornoz): en Limpieza si existe, o Quehaceres
  const routinesListId = limpiezaList?.id || quehaceresList.id || 'limpieza';

  const secSemanales = findOrCreateSection(routinesListId, 'Semanales', `sec_${routinesListId}_semanales`);
  const secMensuales = findOrCreateSection(routinesListId, 'Mensuales', `sec_${routinesListId}_mensuales`);

  // Eliminar cualquier sección residual de hábitos vitales dentro de quehaceres para que quede limpia (sin borrar nunca la de Bienestar)
  const residualQuehaceresSec = sections.find(
    s =>
      s.listId !== bienestarListId &&
      (s.id === 'sec_habitos_vitales' ||
        (s.listId === quehaceresList.id && normalize(s.name).includes('habitos vitales')))
  );
  if (residualQuehaceresSec && store.deleteListSection) {
    store.deleteListSection(residualQuehaceresSec.id);
  }

  // ──────────────────────────────────────────────────────────────────────────
  // TRASLADAR HÁBITOS VITALES A SU SECCIÓN DENTRO DE BIENESTAR
  // ──────────────────────────────────────────────────────────────────────────
  Object.values(tasks).forEach(t => {
    const titleNorm = normalize(t.title);
    const isVital =
      t.categoryId === VITAL_HABITS_LIST_ID ||
      t.categoryId === 'habitos_vitales' ||
      t.sectionId === 'sec_habitos_vitales' ||
      t.sectionId === vitalSectionId ||
      VITAL_HABIT_TITLE_REGEX.test(t.title || '') ||
      titleNorm === 'beber agua' ||
      titleNorm === 'comer' ||
      titleNorm === 'almorzar' ||
      titleNorm === 'desayunar' ||
      titleNorm === 'cenar' ||
      titleNorm.includes('registrar estado diario');

    if (isVital) {
      const updatePayload: any = {
        categoryId: bienestarListId,
        sectionId: vitalSectionId,
        duration: undefined,
        parallelDuration: undefined,
        disableDuration: true
      };
      if (titleNorm.includes('agua')) {
        updatePayload.title = 'Beber agua';
        updatePayload.targetCount = 10;
        if (t.currentCount === undefined) updatePayload.currentCount = 0;
        updatePayload.cycle_id = 'cycle_day';
      } else if (titleNorm === 'comer' || titleNorm === 'almorzar') {
        updatePayload.cycle_id = 'cycle_day';
        if (!t.timeOfDay) updatePayload.timeOfDay = 'afternoon';
      } else if (titleNorm === 'desayunar') {
        updatePayload.cycle_id = 'cycle_day';
        if (!t.timeOfDay) updatePayload.timeOfDay = 'morning';
      } else if (titleNorm === 'cenar') {
        updatePayload.cycle_id = 'cycle_day';
        if (!t.timeOfDay) updatePayload.timeOfDay = 'night';
      } else if (titleNorm.includes('registrar estado diario')) {
        updatePayload.cycle_id = 'cycle_day';
      }
      store.updateTask(t.id, updatePayload);
    }
  });

  // Asegurar que 'Beber agua' (10 veces, diaria) y 'Comer' (diaria) existen en Bienestar > Hábitos vitales
  const vitalTasks = Object.values(store.tasks || {}).filter(t => !t.deleted_at && (t.categoryId === bienestarListId && (normalize(t.title).includes('beber agua') || normalize(t.title).includes('comer'))));
  const hasAgua = vitalTasks.some(t => normalize(t.title).includes('beber agua'));
  const hasComer = vitalTasks.some(t => normalize(t.title).includes('comer'));
  const hasEverAgua = hasTaskEver(t => normalize(t.title).includes('beber agua'));
  const hasEverComer = hasTaskEver(t => normalize(t.title).includes('comer'));

  if (!hasAgua && !hasEverAgua) {
    store.addTask({
      title: 'Beber agua',
      categoryId: bienestarListId,
      sectionId: vitalSectionId,
      priority: 'none',
      status: 'pending',
      disableDuration: true,
      duration: undefined,
      cycle_id: 'cycle_day',
      targetCount: 10,
      currentCount: 0
    });
  } else {
    const aguaTask = vitalTasks.find(t => normalize(t.title).includes('beber agua'));
    if (aguaTask && (aguaTask.targetCount !== 10 || aguaTask.cycle_id !== 'cycle_day' || aguaTask.sectionId !== vitalSectionId)) {
      store.updateTask(aguaTask.id, {
        targetCount: 10,
        currentCount: aguaTask.currentCount ?? 0,
        cycle_id: 'cycle_day',
        sectionId: vitalSectionId,
        disableDuration: true,
        duration: undefined
      });
    }
  }

  if (!hasComer && !hasEverComer) {
    store.addTask({
      title: 'Comer',
      categoryId: bienestarListId,
      sectionId: vitalSectionId,
      priority: 'none',
      status: 'pending',
      disableDuration: true,
      duration: undefined,
      cycle_id: 'cycle_day',
      timeOfDay: 'afternoon'
    });
  } else {
    const comerTask = vitalTasks.find(t => normalize(t.title).includes('comer'));
    if (comerTask && (comerTask.cycle_id !== 'cycle_day' || comerTask.sectionId !== vitalSectionId)) {
      store.updateTask(comerTask.id, {
        cycle_id: 'cycle_day',
        timeOfDay: comerTask.timeOfDay || 'afternoon',
        sectionId: vitalSectionId,
        disableDuration: true,
        duration: undefined
      });
    }
  }

  // ──────────────────────────────────────────────────────────────────────────
  // 2. ENJABONARSE (CADA 2 DÍAS EN BIENESTAR > DIARIAS)
  // ──────────────────────────────────────────────────────────────────────────
  const hasEverEnjabonarse = hasTaskEver(t => normalize(t.title).includes('enjabon'));
  if (!hasEverEnjabonarse) {
    store.addTask({
      id: 'task_care_enjabonarse',
      title: 'Enjabonarse',
      description: 'Aproximadamente cada 2 días tras la ducha o aseo.',
      categoryId: bienestarListId,
      sectionId: secCareDiarias.id,
      cycle_id: 'cycle_cada_2_dias',
      duration: 5,
      status: 'pending',
      priority: 'none'
    });
  }

  // Asegurar ciclo personalizado 'cycle_cada_2_dias' con isPinned: false (sin saturar la barra lateral)
  if (store.cycles) {
    const existingCycle = store.cycles.find(c => c.id === 'cycle_cada_2_dias');
    if (!existingCycle) {
      store.addCycle?.({
        id: 'cycle_cada_2_dias',
        name: 'Cada 2 días',
        daysValue: 2,
        isPinned: false,
        icon: 'sparkles',
        color: '#007aff'
      });
    } else if (existingCycle.isPinned) {
      store.updateCycle?.('cycle_cada_2_dias', { isPinned: false });
    }
  }

  const allActiveTasks = Object.values(store.tasks || tasks).filter(t => !t.deleted_at);

  // ──────────────────────────────────────────────────────────────────────────
  // 3. 'Limpiar el horno a fondo' -> MENSUAL
  // ──────────────────────────────────────────────────────────────────────────
  let hornoTask = allActiveTasks.find(t => normalize(t.title).includes('horno'));
  const hasEverHorno = hasTaskEver(t => normalize(t.title).includes('horno'));
  if (hornoTask) {
    if (hornoTask.sectionId !== secMensuales.id || hornoTask.categoryId !== routinesListId) {
      store.updateTask(hornoTask.id, {
        title: 'Limpiar el horno a fondo',
        categoryId: routinesListId,
        sectionId: secMensuales.id
      });
    }
  } else if (!hasEverHorno) {
    store.addTask({
      title: 'Limpiar el horno a fondo',
      categoryId: routinesListId,
      sectionId: secMensuales.id,
      priority: 'medium',
      status: 'pending'
    });
  }

  // ──────────────────────────────────────────────────────────────────────────
  // 4. 'Regar las plantas' -> Incluir 'Añadir abono para que crezcan más rápido'
  // ──────────────────────────────────────────────────────────────────────────
  const EXACT_ABONO_TEXT = 'Añadir abono para que crezcan más rápido';
  const hasEverPlantas = hasTaskEver(t => normalize(t.title).includes('regar') && normalize(t.title).includes('planta'));
  const plantasTask = allActiveTasks.find(t => normalize(t.title).includes('regar') && normalize(t.title).includes('planta'));
  if (plantasTask) {
    const existingSubtasks = allActiveTasks.filter(t => t.parentId === plantasTask.id);
    const hasAbonoSubtask = existingSubtasks.some(s => (s.title || '').trim() === EXACT_ABONO_TEXT);
    const hasEverAbono = hasTaskEver(s => s.parentId === plantasTask.id && (s.title || '').trim() === EXACT_ABONO_TEXT);
    if (!hasAbonoSubtask && !hasEverAbono) {
      store.addTask({
        title: EXACT_ABONO_TEXT,
        parentId: plantasTask.id,
        categoryId: plantasTask.categoryId,
        sectionId: plantasTask.sectionId,
        priority: 'none',
        status: 'pending'
      });
    }
  } else if (!hasEverPlantas) {
    const newPlantasId = 'task_regar_plantas_' + Date.now();
    store.addTask({
      id: newPlantasId,
      title: 'Regar las plantas',
      categoryId: routinesListId,
      sectionId: secSemanales.id,
      priority: 'medium',
      status: 'pending'
    });
    store.addTask({
      title: EXACT_ABONO_TEXT,
      parentId: newPlantasId,
      categoryId: routinesListId,
      sectionId: secSemanales.id,
      priority: 'none',
      status: 'pending'
    });
  }

  // ──────────────────────────────────────────────────────────────────────────
  // 5. 'Limpiar espejos' -> SEMANAL general, 10 min máx, 3 subtareas exactas
  // ──────────────────────────────────────────────────────────────────────────
  const EXACT_ESPEJOS_SUBTASKS = [
    'Espejo de mi cuarto',
    'Espejo de la entrada',
    'Espejo del baño'
  ];

  const hasEverEspejos = hasTaskEver(t => {
    const n = normalize(t.title);
    return n.includes('espejo') && !EXACT_ESPEJOS_SUBTASKS.map(normalize).includes(n) && !t.parentId;
  });

  let espejosTask = allActiveTasks.find(t => {
    const n = normalize(t.title);
    return n.includes('espejo') && !EXACT_ESPEJOS_SUBTASKS.map(normalize).includes(n) && !t.parentId;
  });

  if (espejosTask) {
    store.updateTask(espejosTask.id, {
      title: 'Limpiar espejos',
      categoryId: routinesListId,
      sectionId: secSemanales.id,
      duration: 10,
      disableDuration: false
    });
  } else if (!hasEverEspejos) {
    const newEspejosId = 'task_limpiar_espejos_' + Date.now();
    store.addTask({
      id: newEspejosId,
      title: 'Limpiar espejos',
      categoryId: routinesListId,
      sectionId: secSemanales.id,
      duration: 10,
      priority: 'medium',
      status: 'pending'
    });
    espejosTask = { id: newEspejosId, title: 'Limpiar espejos' } as any;
  }

  // Sincronizar las 3 subtareas exactas de espejos
  const espejosTaskId = espejosTask?.id;
  const currentEspejosSubtasks = espejosTaskId ? allActiveTasks.filter(t => t.parentId === espejosTaskId) : [];
  const currentSubtaskTitles = new Set(currentEspejosSubtasks.map(s => (s.title || '').trim()));

  EXACT_ESPEJOS_SUBTASKS.forEach(subTitle => {
    if (!espejosTaskId) return;
    const hasEverSub = hasTaskEver(s => s.parentId === espejosTaskId && (s.title || '').trim() === subTitle);
      if (!currentSubtaskTitles.has(subTitle) && !hasEverSub) {
      store.addTask({
        title: subTitle,
        parentId: espejosTaskId,
        categoryId: routinesListId,
        sectionId: secSemanales.id,
        status: 'pending',
        priority: 'none',
        duration: undefined,
        disableDuration: true
      });
    }
  });

  // Limpiar subtareas huérfanas o redundantes de espejos fuera de las 3 oficiales
  currentEspejosSubtasks.forEach(s => {
    const trimmed = (s.title || '').trim();
    if (!EXACT_ESPEJOS_SUBTASKS.includes(trimmed)) {
      store.updateTask(s.id, { deleted_at: new Date().toISOString() });
    } else {
      // Las subtareas oficiales NO deben tener duración propia (el padre tiene 10 min)
      if (s.duration || !s.disableDuration) {
        store.updateTask(s.id, { duration: undefined, disableDuration: true });
      }
    }
  });

  // ──────────────────────────────────────────────────────────────────────────
  // 6. 'Tirar el albornoz a la lavadora' -> SEMANAL
  // ──────────────────────────────────────────────────────────────────────────
  const EXACT_ALBORNOZ_TITLE = 'Tirar el albornoz a la lavadora';
  const hasEverAlbornoz = hasTaskEver(t => normalize(t.title).includes('albornoz'));
  const hasAlbornoz = allActiveTasks.some(t => normalize(t.title).includes('albornoz'));
  if (!hasAlbornoz && !hasEverAlbornoz) {
    store.addTask({
      title: EXACT_ALBORNOZ_TITLE,
      categoryId: routinesListId,
      sectionId: secSemanales.id,
      priority: 'medium',
      status: 'pending',
      isParallel: true
    });
  }

  // ──────────────────────────────────────────────────────────────────────────
  // 7. 'Biblioteca de vida': unificar con 'Recuerda' si existe, crearla con sus secciones y clasificar medios
  // ──────────────────────────────────────────────────────────────────────────
  const isLibraryOrRecuerda = (l: any) => {
    if (!l) return false;
    const n = normalize(l.name);
    return l.id === 'biblioteca_vida' ||
      l.id === 'biblioteca' ||
      l.id === 'recuerda' ||
      n.includes('biblioteca de vida') ||
      n === 'biblioteca' ||
      n === 'recuerda';
  };

  const matchingLibLists = lists.filter((l: any) => !l.deleted_at && isLibraryOrRecuerda(l));
  let canonicalLibList = matchingLibLists.find((l: any) => l.id === 'biblioteca_vida') || matchingLibLists[0];

  if (canonicalLibList) {
    if (store.updateList && (canonicalLibList.listType !== 'library' || normalize(canonicalLibList.name) !== 'biblioteca de vida')) {
      store.updateList(canonicalLibList.id, {
        name: 'Biblioteca de vida',
        listType: 'library',
        color: '#ff2d55',
        icon: 'film'
      });
    }
  } else {
    const newLibId = 'biblioteca_vida';
    store.addList({
      id: newLibId,
      name: 'Biblioteca de vida',
      color: '#ff2d55',
      icon: 'film',
      listType: 'library',
      autoEstimateDuration: false,
      updated_at: EPOCH
    });
    canonicalLibList = { id: newLibId, name: 'Biblioteca de vida' };
  }

  const libListId = canonicalLibList.id;

  const defaultLibSections = [
    { name: 'Películas', key: 'peliculas' },
    { name: 'Series', key: 'series' },
    { name: 'Música', key: 'musica' },
    { name: 'Libros', key: 'libros' },
    { name: 'Apellidos', key: 'apellidos' },
    { name: 'Recursos y Web', key: 'recursos' }
  ];

  const currentLibSections = sections.filter(s => s.listId === libListId && !s.deleted_at);

  defaultLibSections.forEach((def, idx) => {
    const exists = currentLibSections.some(s => 
      s.id === `sec_${libListId}_${def.key}` || 
      normalize(s.name).includes(normalize(def.name))
    );
    if (!exists) {
      store.addListSection({
        id: `sec_${libListId}_${def.key}`,
        listId: libListId,
        name: def.name,
        order: idx,
        updated_at: EPOCH
      });
    }
  });

  // Soft-delete o eliminar secciones 'Recuerda' obsoletas en biblioteca_vida
  const obsoleteRecuerdaSecs = (store.listSections || sections).filter(
    s => s.listId === libListId && (normalize(s.name) === 'recuerda' || s.id.endsWith('_recuerda')) && !s.deleted_at
  );
  obsoleteRecuerdaSecs.forEach(s => {
    if (store.deleteListSection) {
      store.deleteListSection(s.id);
    } else if (store.updateListSection) {
      store.updateListSection(s.id, { deleted_at: NOW, updated_at: NOW });
    } else {
      s.deleted_at = NOW;
    }
  });

  const updatedLibSections = (store.listSections || sections).filter(s => s.listId === libListId && !s.deleted_at);
  const getSectionForType = (key: string) => {
    return updatedLibSections.find(s => s.id === `sec_${libListId}_${key}` || normalize(s.name).includes(key))?.id
      || updatedLibSections[0]?.id;
  };

  const CANONICAL_MEDIA_MAP: Record<string, { type: TaskItem['mediaType']; sectionKey: string; order?: number }> = {
    // 14 Apellidos familiares preservando su orden exacto (0 a 13)
    'ruiz': { type: 'other', sectionKey: 'apellidos', order: 0 },
    'mollon': { type: 'other', sectionKey: 'apellidos', order: 1 },
    'jaurena': { type: 'other', sectionKey: 'apellidos', order: 2 },
    'vega': { type: 'other', sectionKey: 'apellidos', order: 3 },
    'vela': { type: 'other', sectionKey: 'apellidos', order: 4 },
    'abril': { type: 'other', sectionKey: 'apellidos', order: 5 },
    'mujica': { type: 'other', sectionKey: 'apellidos', order: 6 },
    'iraola': { type: 'other', sectionKey: 'apellidos', order: 7 },
    'gonzalez': { type: 'other', sectionKey: 'apellidos', order: 8 },
    'colomo': { type: 'other', sectionKey: 'apellidos', order: 9 },
    'alberdi': { type: 'other', sectionKey: 'apellidos', order: 10 },
    'salaberria': { type: 'other', sectionKey: 'apellidos', order: 11 },
    'perez': { type: 'other', sectionKey: 'apellidos', order: 12 },
    'goikoetxea': { type: 'other', sectionKey: 'apellidos', order: 13 },

    // Películas y Documentales (incluyendo Titanes, Still Alice, Mommy be mine, Salvados, Generación porno, Maspalomas)
    'titanes': { type: 'movie', sectionKey: 'peliculas' },
    'siempre alice': { type: 'movie', sectionKey: 'peliculas' },
    'mommy be mine': { type: 'movie', sectionKey: 'peliculas' },
    'salvados - redes sociales': { type: 'movie', sectionKey: 'peliculas' },
    'salvados redes sociales': { type: 'movie', sectionKey: 'peliculas' },
    'generacion porno creo que era': { type: 'movie', sectionKey: 'peliculas' },
    'generacion porno': { type: 'movie', sectionKey: 'peliculas' },
    'maspalomas': { type: 'movie', sectionKey: 'peliculas' },

    // Series (Cómo defender a un asesino, Una serie de catastróficas desdichas, Los protegidos, etc.)
    'como defender a un asesino': { type: 'series', sectionKey: 'series' },
    'una serie de catastroficas desdichas': { type: 'series', sectionKey: 'series' },
    'los protegidos': { type: 'series', sectionKey: 'series' },
    'single parents': { type: 'series', sectionKey: 'series' },
    'new mexico': { type: 'series', sectionKey: 'series' },
    'clase letal': { type: 'series', sectionKey: 'series' },
    'matadero': { type: 'series', sectionKey: 'series' },
    'skam': { type: 'series', sectionKey: 'series' },
    'true detective': { type: 'series', sectionKey: 'series' },
    'derry girls': { type: 'series', sectionKey: 'series' },
    'legends of tomorrow': { type: 'series', sectionKey: 'series' },
    'mr. inbetween': { type: 'series', sectionKey: 'series' },
    'mr inbetween': { type: 'series', sectionKey: 'series' },
    'the looming tower': { type: 'series', sectionKey: 'series' },
    'stranger things': { type: 'series', sectionKey: 'series' },
    'the crown': { type: 'series', sectionKey: 'series' },
    'los originales': { type: 'series', sectionKey: 'series' },
    'the witcher': { type: 'series', sectionKey: 'series' },
    'succes': { type: 'series', sectionKey: 'series' },
    'succession': { type: 'series', sectionKey: 'series' },
    'erase una vez': { type: 'series', sectionKey: 'series' },
    'roswell': { type: 'series', sectionKey: 'series' },
    'el embarcadero': { type: 'series', sectionKey: 'series' },
    'the blacklist': { type: 'series', sectionKey: 'series' },
    'young justice': { type: 'series', sectionKey: 'series' },
    'dia a dia': { type: 'series', sectionKey: 'series' },
    'la otra mirada': { type: 'series', sectionKey: 'series' },
    'sorry for your loss': { type: 'series', sectionKey: 'series' },
    'call my agent': { type: 'series', sectionKey: 'series' },
    'vedex': { type: 'series', sectionKey: 'series' },
    '19-2': { type: 'series', sectionKey: 'series' },
    'hola': { type: 'series', sectionKey: 'series' },

    // Recursos y Web
    'koldokoak2005a': { type: 'other', sectionKey: 'recursos' },
    'coldocuak2005': { type: 'other', sectionKey: 'recursos' }
  };

  // Mover tareas de listas redundantes (ej. lista independiente 'Recuerda') a la canónica
  const redundantLibLists = matchingLibLists.filter((l: any) => l.id !== libListId);
  redundantLibLists.forEach((redList: any) => {
    const redTasks = Object.values(store.tasks || {}).filter(t => t.categoryId === redList.id);
    redTasks.forEach(t => {
      const oldSec = sections.find(s => s.id === t.sectionId);
      const oldSecName = normalize(oldSec?.name);
      const titleNorm = normalize(t.title);
      let targetSecId = t.sectionId;

      const mapped = CANONICAL_MEDIA_MAP[titleNorm];
      if (mapped) {
        targetSecId = getSectionForType(mapped.sectionKey);
      } else if (!oldSec || oldSec.listId !== libListId || oldSecName === 'recuerda') {
        if (oldSecName.includes('pelicula')) targetSecId = getSectionForType('peliculas');
        else if (oldSecName.includes('serie')) targetSecId = getSectionForType('series');
        else if (oldSecName.includes('musica') || oldSecName.includes('cancion')) targetSecId = getSectionForType('musica');
        else if (oldSecName.includes('libro')) targetSecId = getSectionForType('libros');
        else if (oldSecName.includes('apellido')) targetSecId = getSectionForType('apellidos');
        else targetSecId = getSectionForType('series');
      }

      store.updateTask(t.id, {
        categoryId: libListId,
        sectionId: targetSecId
      });
    });

    if (store.deleteList) {
      store.deleteList(redList.id);
    } else if (store.updateList) {
      store.updateList(redList.id, { deleted_at: new Date().toISOString() });
    }
  });

  // Reasignar también tareas huérfanas con categoryId 'recuerda' o 'biblioteca'
  Object.values(store.tasks || {}).forEach(t => {
    if ((t.categoryId === 'recuerda' || t.categoryId === 'biblioteca') && t.categoryId !== libListId) {
      const titleNorm = normalize(t.title);
      const mapped = CANONICAL_MEDIA_MAP[titleNorm];
      const targetSecId = mapped ? getSectionForType(mapped.sectionKey) : getSectionForType('series');
      store.updateTask(t.id, {
        categoryId: libListId,
        sectionId: targetSecId
      });
    }
  });

  // Procesar y enriquecer todas las tareas de la Biblioteca de vida
  const libTasks = Object.values(store.tasks || {}).filter(t => !t.deleted_at && t.categoryId === libListId);

  libTasks.forEach(t => {
    let taskSec = updatedLibSections.find(s => s.id === t.sectionId);
    let secName = normalize(taskSec?.name);
    let inferredType: TaskItem['mediaType'] | undefined = t.mediaType;

    const titleNorm = normalize(t.title);
    const notesNorm = normalize(t.notes || t.description);
    const mapped = CANONICAL_MEDIA_MAP[titleNorm];

    if (mapped) {
      inferredType = mapped.type;
    } else if (!inferredType) {
      if (secName.includes('pelicula') || titleNorm.includes('pelicula') || notesNorm.includes('pelicula')) inferredType = 'movie';
      else if (secName.includes('serie') || titleNorm.includes('serie')) inferredType = 'series';
      else if (secName.includes('musica') || secName.includes('cancion') || titleNorm.includes('cancion') || titleNorm.includes('disco')) inferredType = 'music';
      else if (secName.includes('libro') || titleNorm.includes('libro')) inferredType = 'book';
      else if (secName.includes('apellido') || titleNorm.includes('apellido')) inferredType = 'other';
      else inferredType = 'series';
    }

    // Si la tarea está en mapa o su sección es obsoleta (ej. Recuerda), reasignar a su sección precisa
    let newSectionId = t.sectionId;
    if (mapped) {
      newSectionId = getSectionForType(mapped.sectionKey);
    } else if (!newSectionId || !updatedLibSections.some(s => s.id === newSectionId) || secName === 'recuerda') {
      if (inferredType === 'movie' || titleNorm.includes('pelicula')) newSectionId = getSectionForType('peliculas');
      else if (inferredType === 'series' || titleNorm.includes('serie')) newSectionId = getSectionForType('series');
      else if (inferredType === 'music' || titleNorm.includes('cancion') || titleNorm.includes('musica')) newSectionId = getSectionForType('musica');
      else if (inferredType === 'book' || titleNorm.includes('libro')) newSectionId = getSectionForType('libros');
      else if (titleNorm.includes('apellido') || notesNorm.includes('apellido')) newSectionId = getSectionForType('apellidos');
      else newSectionId = getSectionForType('series');
    }

    const updates: Partial<TaskItem> = {};
    if (inferredType && t.mediaType !== inferredType) updates.mediaType = inferredType;
    if (!t.mediaStatus) updates.mediaStatus = 'want_to_watch';
    if (newSectionId && t.sectionId !== newSectionId) updates.sectionId = newSectionId;
    if (mapped?.order !== undefined && t.order !== mapped.order) updates.order = mapped.order;
    if (t.disableDuration === undefined || !t.disableDuration) updates.disableDuration = true;
    if (t.duration !== undefined) updates.duration = undefined;

    if (Object.keys(updates).length > 0) {
      store.updateTask(t.id, updates);
    }
  });

  // 9. Blindaje total de integridad: asegurar secciones completas sin resucitar tareas eliminadas por el usuario

  // Asegurar secciones completas de Compra
  const targetCompraList = lists.find((l: any) => l.id === 'compra' || l.id === 'compras' || normalize(l.name).includes('compra'));
  if (targetCompraList) {
    const cId = targetCompraList.id;
    const requiredCompraSecs = [
      { id: `sec_${cId}_cuanto_antes`, name: 'Cuanto antes', order: 0, root: 'cuanto' },
      { id: `sec_${cId}_diarias`, name: 'Diarias', order: 1, root: 'diari' },
      { id: `sec_${cId}_semanales`, name: 'Semanales', order: 2, root: 'seman' },
      { id: `sec_${cId}_mensuales`, name: 'Mensuales', order: 3, root: 'mensu' },
      { id: `sec_${cId}_anuales`, name: 'Anuales', order: 4, root: 'anual' },
      { id: `sec_${cId}_wish_list`, name: 'Wish list', order: 5, root: 'wish' },
    ];
    requiredCompraSecs.forEach(req => {
      const exists = sections.some((s: any) => s.listId === cId && (s.id === req.id || normalize(s.name).includes(req.root)));
      if (!exists) {
        store.addListSection({
          id: req.id,
          listId: cId,
          name: req.name,
          order: req.order,
          updated_at: EPOCH
        });
      }
    });

    // Remapear tareas de Compra huérfanas o con IDs de sección heredados
    Object.values(store.tasks || {}).forEach(t => {
      if ((t.categoryId === 'compra' || t.categoryId === 'compras' || t.categoryId === cId) && !t.deleted_at) {
        let targetSec = t.sectionId;
        if (t.sectionId === 'compra_cuanto_antes' || t.sectionId === 'sec_compra_cuanto_antes') {
          targetSec = `sec_${cId}_cuanto_antes`;
        } else if (t.sectionId === 'compra_wish_list' || t.sectionId === 'sec_compra_wish_list') {
          targetSec = `sec_${cId}_wish_list`;
        } else if (t.sectionId === 'compra_mensual' || t.sectionId === 'sec_compra_mensual' || t.sectionId === 'sec_compra_mensuales') {
          targetSec = `sec_${cId}_mensuales`;
        } else if (t.sectionId === 'compra_anual' || t.sectionId === 'sec_compra_anual' || t.sectionId === 'sec_compra_anuales') {
          targetSec = `sec_${cId}_anuales`;
        }
        if (targetSec && targetSec !== t.sectionId) {
          store.updateTask(t.id, { sectionId: targetSec, categoryId: cId });
        }
      }
    });
  }

  // Asegurar secciones completas de Quehaceres
  const targetQuehaceresList = lists.find((l: any) => l.id === 'quehaceres' || normalize(l.name).includes('quehacer'));
  if (targetQuehaceresList) {
    const qId = targetQuehaceresList.id;
    const requiredQSecs = [
      { id: `sec_${qId}_diarias`, name: 'Diarias', order: 0, root: 'diari' },
      { id: `sec_${qId}_semanales`, name: 'Semanales', order: 1, root: 'seman' },
      { id: `sec_${qId}_mensuales`, name: 'Mensuales', order: 2, root: 'mensu' },
      { id: `sec_${qId}_anuales`, name: 'Anuales', order: 3, root: 'anual' },
    ];
    requiredQSecs.forEach(req => {
      const exists = sections.some((s: any) => s.listId === qId && (s.id === req.id || normalize(s.name).includes(req.root)));
      if (!exists) {
        store.addListSection({
          id: req.id,
          listId: qId,
          name: req.name,
          order: req.order,
          updated_at: EPOCH
        });
      }
    });

    // Remapear tareas de Quehaceres con sección antigua
    Object.values(store.tasks || {}).forEach(t => {
      if ((t.categoryId === 'quehaceres' || t.categoryId === qId) && !t.deleted_at) {
        let targetSec = t.sectionId;
        if (t.sectionId === 'quehaceres_diarias' || t.sectionId === 'sec_quehaceres_diaria') targetSec = `sec_${qId}_diarias`;
        else if (t.sectionId === 'quehaceres_semanales' || t.sectionId === 'sec_quehaceres_semanal') targetSec = `sec_${qId}_semanales`;
        else if (t.sectionId === 'quehaceres_mensuales' || t.sectionId === 'sec_quehaceres_mensual') targetSec = `sec_${qId}_mensuales`;
        else if (t.sectionId === 'quehaceres_anuales' || t.sectionId === 'sec_quehaceres_anual') targetSec = `sec_${qId}_anuales`;
        if (targetSec && targetSec !== t.sectionId) {
          store.updateTask(t.id, { sectionId: targetSec, categoryId: qId });
        }
      }
    });
  }

  // Asegurar secciones completas de Propósitos Anuales
  const targetGoalsList = lists.find((l: any) => l.id === 'prop_sitos_anuales' || normalize(l.name).includes('proposito'));
  if (targetGoalsList) {
    const gId = targetGoalsList.id;
    // De 2020 hasta el año en curso (y el siguiente en diciembre, para ir apuntándolos), el más nuevo arriba.
    const now = new Date();
    const lastYear = now.getFullYear() + (now.getMonth() === 11 ? 1 : 0);
    const requiredYears = Array.from({ length: lastYear - 2019 }, (_, i) => lastYear - i)
      .map(y => ({ id: `sec_prop_${y}`, name: String(y), order: 2026 - y }));
    requiredYears.forEach(req => {
      const exists = sections.some((s: any) => s.listId === gId && (s.id === req.id || normalize(s.name) === req.name));
      if (!exists) {
        store.addListSection({
          id: req.id,
          listId: gId,
          name: req.name,
          order: req.order,
          updated_at: EPOCH
        });
      }
    });
    // Propósitos que se marcaron cuando la lista se trataba como «anual» (solo quedó en el historial):
    // siguen cumplidos, para que al cambiar de año no vuelvan a salir pendientes.
    Object.values(store.tasks || {}).forEach(t => {
      if (t.categoryId !== gId || t.deleted_at || t.status === 'completed' || t.goalOutcome) return;
      const history = (t.completionHistory || []).map(Number).filter(Number.isFinite);
      if (!history.length) return;
      store.updateTask(t.id, { status: 'completed', completed_at: new Date(Math.max(...history)).toISOString() });
    });

    // Remapear tareas de Propósitos con IDs tipo section_year_2021
    Object.values(store.tasks || {}).forEach(t => {
      if ((t.categoryId === 'prop_sitos_anuales' || t.categoryId === gId) && !t.deleted_at) {
        if (t.sectionId?.startsWith('section_year_')) {
          const year = t.sectionId.replace('section_year_', '');
          store.updateTask(t.id, { sectionId: `sec_prop_${year}`, categoryId: gId });
        }
      }
    });
  }

  // ──────────────────────────────────────────────────────────────────────────
  // 11. 'Ejercicios con pajita' -> Rutina de gimnasia facial en Gimnasio Diario
  // ──────────────────────────────────────────────────────────────────────────
  const gymList = lists.find((l: any) => l.id === 'gym' || l.id === 'gimnasio' || normalize(l.name).includes('gimnasio') || normalize(l.name).includes('gym'));
  const careList = lists.find((l: any) => l.id === 'care' || normalize(l.name) === 'care' || normalize(l.name) === 'bienestar');
  const targetList = gymList || careList;
  if (targetList) {
    const targetListId = targetList.id;
    const gymDiariaSec = sections.find((s: any) => s.listId === targetListId && (s.id === 'g_diaria' || normalize(s.name).includes('diari') || normalize(s.name).includes('core') || normalize(s.name).includes('estiramiento')));
    let targetSectionId = gymDiariaSec ? gymDiariaSec.id : (targetListId === 'gym' || targetListId === 'gimnasio' ? 'g_diaria' : `sec_${targetListId}_diarias`);

    if (gymList && !gymDiariaSec && store.addListSection) {
      store.addListSection({
        id: targetSectionId,
        listId: targetListId,
        name: 'Diaria: Core y Estiramientos',
        order: 0
      });
    }

    let pajitaParent = allActiveTasks.find(t => normalize(t.title).includes('pajita') && !t.parentId);
    if (!pajitaParent && !hasTaskEver(t => normalize(t.title).includes('pajita'))) {
      const newPajitaId = 'task_gym_daily_pajita_facial';
      store.addTask({
        id: newPajitaId,
        title: 'Ejercicios con pajita',
        duration: 3,
        description: 'Rutina facial completa con pajita: papada y cuello, pómulos y mejillas, y contorno de labios (1 minuto por ejercicio).',
        notes: 'Rutina diaria de ejercicios faciales con pajita:\r\n1. Papada y cuello: Pajita entre los labios, cabeza levantada hacia el techo (1 min).\r\n2. Pómulos y mejillas: Pajita entre los labios, sonreír elevando comisuras (1 min).\r\n3. Labios y contorno: Pajita horizontal solo con fuerza de los labios (1 min).\r\n*Variante opcional: Succión profunda simulando líquido espeso para activar mandíbula y mejillas.',
        categoryId: targetListId,
        sectionId: targetSectionId,
        cycle_id: 'cycle_day',
        status: 'pending',
        priority: 'none'
      });
      pajitaParent = store.tasks[newPajitaId] || { id: newPajitaId, title: 'Ejercicios con pajita', duration: 3, categoryId: targetListId, sectionId: targetSectionId };
    }
    if (pajitaParent) {
      if (pajitaParent.title !== 'Ejercicios con pajita' || pajitaParent.duration !== 3 || pajitaParent.categoryId !== targetListId || pajitaParent.sectionId !== targetSectionId) {
        store.updateTask(pajitaParent.id, {
          title: 'Ejercicios con pajita',
          duration: 3,
          description: 'Rutina facial completa con pajita: papada y cuello, pómulos y mejillas, y contorno de labios (1 minuto por ejercicio).',
          notes: 'Rutina diaria de ejercicios faciales con pajita:\r\n1. Papada y cuello: Pajita entre los labios, cabeza levantada hacia el techo (1 min).\r\n2. Pómulos y mejillas: Pajita entre los labios, sonreír elevando comisuras (1 min).\r\n3. Labios y contorno: Pajita horizontal solo con fuerza de los labios (1 min).\r\n*Variante opcional: Succión profunda simulando líquido espeso para activar mandíbula y mejillas.',
          categoryId: targetListId,
          sectionId: targetSectionId,
          cycle_id: 'cycle_day'
        });
      }

      const existingSubtasks = allActiveTasks.filter(t => t.parentId === pajitaParent.id);
      const subtaskDefs = [
        {
          key: 'papada',
          title: '1. Papada y cuello: pajita en los labios, sube la cabeza y mantén 1 min',
          notes: 'Ponte la pajita entre los labios sin morderla con los dientes. Sube e inclina la cabeza mirando hacia el techo y mantén la tensión en el cuello y la papada durante 1 minuto.'
        },
        {
          key: 'pomulo',
          title: '2. Pómulos y mejillas: sonreír elevando comisuras con la pajita 1 min',
          notes: 'Sujeta la pajita en el centro de los labios y realiza una sonrisa exagerada elevando las comisuras hacia arriba para trabajar y marcar los pómulos durante 1 minuto.'
        },
        {
          key: 'labio',
          title: '3. Labios y contorno: apretar pajita solo con los labios hacia adentro 1 min',
          notes: 'Sostén la pajita horizontalmente solo con la fuerza de los labios (sin usar los dientes) y presiona los labios firmemente hacia adentro en contracción durante 1 minuto.'
        }
      ];

      subtaskDefs.forEach((def, idx) => {
        const found = existingSubtasks.find(s => normalize(s.title).includes(def.key));
        const hasEverSub = hasTaskEver(s => s.parentId === pajitaParent.id && normalize(s.title).includes(def.key));
        if (found) {
          if (found.title !== def.title || found.notes !== def.notes || found.duration !== 1 || found.categoryId !== targetListId || found.sectionId !== targetSectionId) {
            store.updateTask(found.id, {
              title: def.title,
              notes: def.notes,
              duration: 1,
              order: idx,
              categoryId: targetListId,
              sectionId: targetSectionId,
              cycle_id: 'cycle_day'
            });
          }
        } else if (!hasEverSub) {
          store.addTask({
            id: `task_sub_pajita_${def.key}`,
            title: def.title,
            notes: def.notes,
            duration: 1,
            order: idx,
            parentId: pajitaParent.id,
            categoryId: targetListId,
            sectionId: targetSectionId,
            cycle_id: 'cycle_day',
            status: 'pending',
            priority: 'none'
          });
        }
      });
    }
  }

  // ──────────────────────────────────────────────────────────────────────────
  // 12. Autocuidado mensual: 'Hacerme las cejas', 'Manicura y pedicura', 'Ir al fisio'
  // ──────────────────────────────────────────────────────────────────────────
  if (careList) {
    const careId = careList.id;
    const careMensualSec = sections.find((s: any) => s.listId === careId && (s.id === 'sec_care_mensual' || s.id === 'sec_care_mensuales' || normalize(s.name).includes('mensu')));
    const mensualSectionId = careMensualSec ? careMensualSec.id : `sec_${careId}_mensuales`;

    // 1. Hacerme las cejas
    const hasEverCejas = hasTaskEver(t => normalize(t.title).includes('ceja'));
    if (!hasEverCejas) {
      store.addTask({
        id: 'task_hacerme_cejas_mensual',
        title: 'Hacerme las cejas',
        description: 'Depilar o repasar las cejas según necesidad (aprox. 1 vez al mes).',
        notes: 'Depilar o repasar las cejas según necesidad (aprox. 1 vez al mes).',
        categoryId: careId,
        sectionId: mensualSectionId,
        cycle_id: 'cycle_month',
        duration: 10,
        priority: 'medium',
        status: 'pending'
      });
    }

    // 2. Manicura y pedicura
    const hasEverManiPedi = hasTaskEver(t => (normalize(t.title).includes('manicura') || normalize(t.title).includes('pedicura')) && !t.parentId);
    if (!hasEverManiPedi) {
      const newManiPediId = 'task_manicura_pedicura_mensual';
      store.addTask({
        id: newManiPediId,
        title: 'Manicura y pedicura',
        description: 'Cuidado completo de uñas de manos y pies cuando se necesite.',
        notes: 'Cuidado completo de uñas de manos y pies cuando se necesite (limar, cutículas, exfoliación e hidratación aprox. 1 vez al mes).',
        categoryId: careId,
        sectionId: mensualSectionId,
        cycle_id: 'cycle_month',
        duration: 20,
        priority: 'medium',
        status: 'pending'
      });
      store.addTask({
        id: 'task_sub_manicura',
        title: 'Manicura (manos)',
        notes: 'Cortar/limar uñas de las manos, repasar cutículas e hidratar.',
        parentId: newManiPediId,
        categoryId: careId,
        sectionId: mensualSectionId,
        order: 0,
        duration: 10,
        status: 'pending',
        priority: 'none'
      });
      store.addTask({
        id: 'task_sub_pedicura',
        title: 'Pedicura (pies)',
        notes: 'Cortar/limar uñas de los pies, piedra pómez o exfoliación e hidratar.',
        parentId: newManiPediId,
        categoryId: careId,
        sectionId: mensualSectionId,
        order: 1,
        duration: 10,
        status: 'pending',
        priority: 'none'
      });
    }

    // 3. Ir al podólogo
    const hasEverPodologo = hasTaskEver(t => normalize(t.title).includes('podolog'));
    if (!hasEverPodologo) {
      store.addTask({
        id: 'task_ir_al_podologo',
        title: 'Ir al podólogo',
        description: 'Revisión podológica, quiropodia y cuidado de los pies/pisada cuando se necesite.',
        notes: 'Revisión de quiropodia, uñas, durezas y pisada cuando se necesite (o revisión periódica).',
        categoryId: careId,
        sectionId: mensualSectionId,
        cycle_id: 'cycle_month',
        duration: 30,
        priority: 'medium',
        status: 'pending'
      });
    }
  }

  // 4. Compra mensual: 'Ir al fisio (o masaje)'
  const compraList = lists.find((l: any) => l.id === 'compra' || l.id === 'compras' || normalize(l.name).includes('compra'));
  if (compraList) {
    const compraId = compraList.id;
    const compraMensualSec = sections.find((s: any) => s.listId === compraId && (s.id === 'sec_compra_mensuales' || s.id === 'sec_compras_mensuales' || normalize(s.name).includes('mensu')));
    const compraMensualSecId = compraMensualSec ? compraMensualSec.id : `sec_${compraId}_mensuales`;

    const hasEverFisio = hasTaskEver(t => (normalize(t.title).includes('fisio') || normalize(t.title).includes('masaje')) && (t.categoryId === compraId || t.categoryId === 'compra' || t.categoryId === 'compras'));
    const fisioTask = allActiveTasks.find(t => (normalize(t.title).includes('fisio') || normalize(t.title).includes('masaje')) && (t.categoryId === compraId || t.categoryId === 'compra' || t.categoryId === 'compras'));
    if (fisioTask) {
      if (!normalize(fisioTask.title).includes('fisio')) {
        store.updateTask(fisioTask.id, {
          title: 'Ir al fisio (o masaje)',
          notes: fisioTask.notes || 'Sesión mensual de fisioterapia o masaje de descarga (50€ aprox.).'
        });
      }
    } else if (!hasEverFisio) {
      store.addTask({
        id: 'task_ir_al_fisio_mensual',
        title: 'Ir al fisio (o masaje)',
        notes: 'Sesión mensual de fisioterapia o masaje de descarga (50€ aprox.).',
        price: 50,
        categoryId: compraId,
        sectionId: compraMensualSecId,
        cycle_id: 'cycle_month',
        priority: 'none',
        status: 'pending'
      });
    }
  }

  // ──────────────────────────────────────────────────────────────────────────
  // 5. Limpieza mensual del hogar y habitación:
  //    a) Echar matabichos por las esquinas y pasar las telarañas por las esquinas del techo (General)
  //    b) Limpiar arriba del armario y arriba de la tele (Habitación)
  //    c) Limpiar las baldas a fondo (Habitación)
  // ──────────────────────────────────────────────────────────────────────────
  const secMensualHab = sections.find((s: any) =>
    (s.id === 'sec_limp_mensual_hab' || s.id === 'sec_limpieza_mensual_hab' || (normalize(s.name) === 'habitacion' && (s.parentId === secMensuales.id || s.listId === routinesListId)))
  );
  const secMensualGeneral = sections.find((s: any) =>
    (s.id === 'sec_limp_mensual_general' || s.id === 'sec_limpieza_mensual_general' || (normalize(s.name) === 'general' && (s.parentId === secMensuales.id || s.listId === routinesListId)))
  );

  const habSectionId = secMensualHab ? secMensualHab.id : secMensuales.id;
  const genSectionId = secMensualGeneral ? secMensualGeneral.id : secMensuales.id;

  // a) Echar matabichos y telarañas
  const hasEverMatabichos = hasTaskEver(t =>
    normalize(t.title).includes('matabicho') || normalize(t.title).includes('telarana')
  );
  if (!hasEverMatabichos) {
    const parentId = 'task_matabichos_telaranas_mensual';
    store.addTask({
      id: parentId,
      title: 'Echar matabichos por las esquinas y pasar las telarañas por las esquinas del techo',
      description: 'Mantenimiento mensual preventivo: retirar telarañas de esquinas y techos, y aplicar insecticida en rincones.',
      notes: 'Pasar el plumero/cepillo por las esquinas del techo para retirar telarañas y echar matabichos/insecticida por las esquinas del suelo y zócalos 1 vez al mes.',
      categoryId: routinesListId,
      sectionId: genSectionId,
      cycle_id: 'cycle_month',
      duration: 10,
      priority: 'medium',
      status: 'pending'
    });
    store.addTask({
      id: 'task_sub_telaranas_techo',
      title: 'Pasar las telarañas por las esquinas del techo',
      notes: 'Retirar telarañas con plumero o cepillo largo por techos y molduras.',
      parentId,
      categoryId: routinesListId,
      sectionId: genSectionId,
      order: 0,
      duration: 5,
      status: 'pending',
      priority: 'none'
    });
    store.addTask({
      id: 'task_sub_matabichos_esquinas',
      title: 'Echar matabichos por las esquinas',
      notes: 'Pulverizar o aplicar insecticida en zócalos y esquinas estratégicas.',
      parentId,
      categoryId: routinesListId,
      sectionId: genSectionId,
      order: 1,
      duration: 5,
      status: 'pending',
      priority: 'none'
    });
  }

  // b) Limpiar arriba del armario y arriba de la tele (Habitación)
  const hasEverArmarioTele = hasTaskEver(t =>
    (normalize(t.title).includes('armario') && normalize(t.title).includes('tele')) ||
    (normalize(t.title).includes('arriba del armario') || normalize(t.title).includes('arriba de la tele'))
  );
  if (!hasEverArmarioTele) {
    const parentId = 'task_armario_tele_mensual';
    store.addTask({
      id: parentId,
      title: 'Limpiar arriba del armario y arriba de la tele',
      description: 'Limpieza mensual a fondo en mi cuarto: retirar polvo de las partes altas de muebles.',
      notes: 'Una vez al mes en mi cuarto: limpiar con bayeta húmeda la parte superior del armario y de la televisión para retirar el polvo acumulado.',
      categoryId: routinesListId,
      sectionId: habSectionId,
      cycle_id: 'cycle_month',
      duration: 10,
      priority: 'medium',
      status: 'pending'
    });
    store.addTask({
      id: 'task_sub_arriba_armario',
      title: 'Limpiar arriba del armario',
      notes: 'Bayeta húmeda con producto multiusos sobre el techo del armario.',
      parentId,
      categoryId: routinesListId,
      sectionId: habSectionId,
      order: 0,
      duration: 5,
      status: 'pending',
      priority: 'none'
    });
    store.addTask({
      id: 'task_sub_arriba_tele',
      title: 'Limpiar arriba de la tele',
      notes: 'Pasar trapo suave o bayeta sobre la televisión y soporte sin presionar la pantalla.',
      parentId,
      categoryId: routinesListId,
      sectionId: habSectionId,
      order: 1,
      duration: 5,
      status: 'pending',
      priority: 'none'
    });
  }

  // c) Limpiar las baldas a fondo (quitar todo, limpiar y recolocar)
  const hasEverBaldas = hasTaskEver(t =>
    normalize(t.title).includes('balda') && (normalize(t.title).includes('fondo') || normalize(t.title).includes('quitar todo'))
  );
  if (!hasEverBaldas) {
    const parentId = 'task_baldas_fondo_mensual';
    store.addTask({
      id: parentId,
      title: 'Limpiar las baldas a fondo',
      description: 'Quitar todo lo de las baldas, limpiar la superficie a fondo y volver a colocarlo todo ordenado.',
      notes: 'No solo sacudir el polvo: despejar completamente las baldas de mi cuarto, limpiar bien la superficie con bayeta y volver a colocarlo todo en orden.',
      categoryId: routinesListId,
      sectionId: habSectionId,
      cycle_id: 'cycle_month',
      duration: 15,
      priority: 'medium',
      status: 'pending'
    });
    store.addTask({
      id: 'task_sub_baldas_quitar',
      title: 'Quitar todo lo de las baldas',
      notes: 'Bajar libros y objetos a la cama o escritorio.',
      parentId,
      categoryId: routinesListId,
      sectionId: habSectionId,
      order: 0,
      duration: 5,
      status: 'pending',
      priority: 'none'
    });
    store.addTask({
      id: 'task_sub_baldas_limpiar',
      title: 'Limpiar la superficie a fondo',
      notes: 'Pasar bayeta húmeda y secar para que quede impecable.',
      parentId,
      categoryId: routinesListId,
      sectionId: habSectionId,
      order: 1,
      duration: 5,
      status: 'pending',
      priority: 'none'
    });
    store.addTask({
      id: 'task_sub_baldas_colocar',
      title: 'Volver a colocarlo todo ordenado',
      notes: 'Recolocar libros y elementos organizados.',
      parentId,
      categoryId: routinesListId,
      sectionId: habSectionId,
      order: 2,
      duration: 5,
      status: 'pending',
      priority: 'none'
    });
  }

  // ──────────────────────────────────────────────────────────────────────────
  // 6. Lavado de edredón, nórdico y colchas (Habitación - mensual/bimestral)
  // ──────────────────────────────────────────────────────────────────────────
  const hasEverEdredon = hasTaskEver(t =>
    normalize(t.title).includes('edredon') || normalize(t.title).includes('nordico')
  );
  if (!hasEverEdredon) {
    const parentId = 'task_edredon_nordico_mantenimiento';
    store.addTask({
      id: parentId,
      title: 'Lavar el edredón / nórdico y colcha',
      description: 'Echar a lavar el edredón nórdico y mantas de la cama cada 1-2 meses o cambio de temporada.',
      notes: 'Lavar en lavadora con programa delicado o en lavandería autoservicio si es voluminoso. Secar completamente antes de guardar o poner.',
      categoryId: routinesListId,
      sectionId: habSectionId,
      cycle_id: 'cycle_month',
      duration: 15,
      priority: 'none',
      status: 'pending'
    });
  }

  // ──────────────────────────────────────────────────────────────────────────
  // 7. Descalcificar cafetera y hervidor (Cocina - mensual)
  // ──────────────────────────────────────────────────────────────────────────
  const hasEverCafetera = hasTaskEver(t =>
    normalize(t.title).includes('cafetera') && (normalize(t.title).includes('descalc') || normalize(t.title).includes('limp'))
  );
  if (!hasEverCafetera) {
    const secMensualCocina = sections.find((s: any) =>
      (s.id === 'sec_limp_mensual_cocina' || s.id === 'sec_limpieza_mensual_cocina' || (normalize(s.name) === 'cocina' && (s.parentId === secMensuales.id || s.listId === routinesListId)))
    );
    const cocinaSectionId = secMensualCocina ? secMensualCocina.id : secMensuales.id;
    store.addTask({
      id: 'task_descalcificar_cafetera_mensual',
      title: 'Descalcificar cafetera y hervidor',
      description: 'Ciclo de descalcificación con vinagre o producto antical para alargar la vida útil y mejorar el sabor.',
      notes: 'Hacer pasar agua con solución descalcificante y luego 2 ciclos de agua limpia.',
      categoryId: routinesListId,
      sectionId: cocinaSectionId,
      cycle_id: 'cycle_month',
      duration: 10,
      priority: 'none',
      status: 'pending'
    });
  }

  // ──────────────────────────────────────────────────────────────────────────
  // 8. Mantenimiento periódico del hogar (Frigorífico, Cubos, Congelador, Lavavajillas, Lavadora)
  // ──────────────────────────────────────────────────────────────────────────
  const secMensualCocina = sections.find((s: any) =>
    (s.id === 'sec_limp_mensual_cocina' || s.id === 'sec_limpieza_mensual_cocina' || (normalize(s.name) === 'cocina' && (s.parentId === secMensuales.id || s.listId === routinesListId)))
  );
  const cocinaMensualSecId = secMensualCocina ? secMensualCocina.id : secMensuales.id;

  const secAnuales = findOrCreateSection(routinesListId, 'Anuales', `sec_${routinesListId}_anuales`);
  const secAnualCocina = sections.find((s: any) =>
    s.id === 'sec_limp_anual_cocina' || s.id === 'sec_limpieza_anual_cocina' || (normalize(s.name) === 'cocina' && (s.parentId === secAnuales.id || s.listId === routinesListId))
  );
  const cocinaAnualSecId = secAnualCocina ? secAnualCocina.id : secAnuales.id;

  const secAnualGeneral = sections.find((s: any) =>
    s.id === 'sec_limp_anual_general' || s.id === 'sec_limpieza_anual_general' || (normalize(s.name) === 'general' && (s.parentId === secAnuales.id || s.listId === routinesListId))
  );
  const generalAnualSecId = secAnualGeneral ? secAnualGeneral.id : secAnuales.id;

  // Frigorífico por dentro
  const hasEverFrigo = hasTaskEver(t =>
    normalize(t.title).includes('frigorifico') || normalize(t.title).includes('nevera')
  );
  if (!hasEverFrigo) {
    store.addTask({
      id: 'task_limpiar_frigorifico_mensual',
      title: 'Limpiar el frigorífico por dentro (baldas, cajones y gomas)',
      description: 'Limpieza mensual a fondo del interior del frigorífico.',
      notes: 'Vaciar baldas y cajones, lavar con agua templada y jabón/bicarbonato, repasar gomas de cierre.',
      categoryId: routinesListId,
      sectionId: cocinaMensualSecId,
      cycle_id: 'cycle_month',
      duration: 20,
      priority: 'none',
      status: 'pending'
    });
  }

  // Cubos de la basura por dentro
  const hasEverCubos = hasTaskEver(t =>
    normalize(t.title).includes('cubo') && normalize(t.title).includes('basura')
  );
  if (!hasEverCubos) {
    store.addTask({
      id: 'task_limpiar_cubos_basura_mensual',
      title: 'Limpiar y desinfectar los cubos de la basura por dentro',
      description: 'Limpieza y desinfección periódica de cubos y contenedores de reciclaje.',
      notes: 'Lavar con agua caliente, jabón y producto desinfectante para eliminar olores y bacterias.',
      categoryId: routinesListId,
      sectionId: cocinaMensualSecId,
      cycle_id: 'cycle_month',
      duration: 10,
      priority: 'none',
      status: 'pending'
    });
  }

  // Descongelar el congelador y quitar el hielo
  const hasEverCongelador = hasTaskEver(t =>
    normalize(t.title).includes('congelador') || normalize(t.title).includes('descongelar')
  );
  if (!hasEverCongelador) {
    store.addTask({
      id: 'task_descongelar_congelador_anual',
      title: 'Descongelar el congelador y quitar el hielo acumulado',
      description: 'Mantenimiento periódico para evitar sobreconsumo y pérdida de capacidad frigorífica.',
      notes: 'Desconectar o modo descongelado, vaciar cajones, retirar bloques de hielo con espátula no metálica y secar.',
      categoryId: routinesListId,
      sectionId: cocinaAnualSecId,
      cycle_id: 'cycle_year',
      duration: 30,
      priority: 'none',
      status: 'pending'
    });
  }

  // Filtro interior y toberas del lavavajillas
  const hasEverLavavajillas = hasTaskEver(t =>
    normalize(t.title).includes('lavavajillas') && (normalize(t.title).includes('filtro') || normalize(t.title).includes('aspa'))
  );
  if (!hasEverLavavajillas) {
    store.addTask({
      id: 'task_filtro_lavavajillas_anual',
      title: 'Limpiar filtro interior y toberas de aspas del lavavajillas.',
      description: 'Mantenimiento periódico del lavavajillas.',
      notes: 'Desmontar el filtro cilíndrico del fondo, enjuagar bajo el grifo con cepillo y comprobar los orificios de las aspas.',
      categoryId: routinesListId,
      sectionId: cocinaAnualSecId,
      cycle_id: 'cycle_year',
      duration: 15,
      priority: 'none',
      status: 'pending'
    });
  }

  // Filtro de la lavadora y ciclo a 90ºC
  const hasEverLavadora = hasTaskEver(t =>
    normalize(t.title).includes('lavadora') && (normalize(t.title).includes('filtro') || normalize(t.title).includes('descalc'))
  );
  if (!hasEverLavadora) {
    store.addTask({
      id: 'task_filtro_lavadora_anual',
      title: 'Limpiar filtro inferior de la lavadora y ciclo de descalcificación a 90ºC.',
      description: 'Mantenimiento periódico de la lavadora.',
      notes: 'Colocar toalla/bandeja, abrir la trampilla inferior, desenroscar el filtro y retirar restos. Luego ciclo vacío a 90ºC.',
      categoryId: routinesListId,
      sectionId: generalAnualSecId,
      cycle_id: 'cycle_year',
      duration: 15,
      priority: 'none',
      status: 'pending'
    });
  }
}
