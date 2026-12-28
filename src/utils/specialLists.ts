import type { CustomList, ListSection, ListType, TaskItem } from '../models/Task';
import { isVitalHabitsList } from './vitalHabits';

export type { ListType };

export interface ListTypeInfo {
  type: ListType;
  label: string;
  description: string;
  badgeLabel: string;
  iconName: string;
  color: string;
  supportsDuration: boolean;
  supportsSequence: boolean;
}

export const LIST_TYPE_CONFIG: Record<ListType, ListTypeInfo> = {
  shopping: {
    type: 'shopping',
    label: 'Compra',
    description: 'Productos ordenados por pasillos, con precios y presupuesto',
    badgeLabel: 'Compra',
    iconName: 'cart',
    color: '#ff9500',
    supportsDuration: false,
    supportsSequence: false
  },
  gym: {
    type: 'gym',
    label: 'Gimnasio',
    description: 'Rutinas por días, con series, pesos y descansos',
    badgeLabel: 'Gimnasio',
    iconName: 'dumbbell',
    color: '#ff3b30',
    supportsDuration: true,
    supportsSequence: true
  },
  routines: {
    type: 'routines',
    label: 'Rutinas',
    description: 'Limpieza, hogar y quehaceres con duraciones y frecuencias',
    badgeLabel: 'Rutinas',
    iconName: 'sparkles',
    color: '#0a84ff',
    supportsDuration: true,
    supportsSequence: true
  },
  simple: {
    type: 'simple',
    label: 'Checklist',
    description: 'Apuntar cosas, notas y checklist sin duraciones artificiales',
    badgeLabel: 'Checklist',
    iconName: 'check-square',
    color: '#30d158',
    supportsDuration: false,
    supportsSequence: false
  },
  events: {
    type: 'events',
    label: 'Eventos y Citas',
    description: 'Cumpleaños, aniversarios y eventos fechados',
    badgeLabel: 'Eventos',
    iconName: 'calendar',
    color: '#ff2d55',
    supportsDuration: false,
    supportsSequence: false
  },
  goals: {
    type: 'goals',
    label: 'Propósitos y Metas',
    description: 'Objetivos del año, resoluciones y metas a largo plazo',
    badgeLabel: 'Propósitos',
    iconName: 'target',
    color: '#af52de',
    supportsDuration: false,
    supportsSequence: false
  },
  caducidades: {
    type: 'caducidades',
    label: 'Caducidades',
    description: 'Tarjetas, documentos y suscripciones con recordatorios',
    badgeLabel: 'Caducidades',
    iconName: 'credit-card',
    color: '#ff9500',
    supportsDuration: false,
    supportsSequence: false
  },
  que_he_hecho: {
    type: 'que_he_hecho',
    label: 'Bitácora',
    description: 'Diario de vivencias, personas y recuerdos especiales',
    badgeLabel: 'Bitácora',
    iconName: 'book-open',
    color: '#5856d6',
    supportsDuration: false,
    supportsSequence: false
  },
  library: {
    type: 'library',
    label: 'Biblioteca de Vida',
    description: 'Series, películas, libros y contenidos culturales',
    badgeLabel: 'Biblioteca',
    iconName: 'film',
    color: '#ff2d55',
    supportsDuration: false,
    supportsSequence: false
  }
};

/**
 * Determina si una lista o vista corresponde a la lista especial de Caducidades y Suscripciones.
 * Evalúa tanto el ID, el tipo especial, como coincidencias de nombre.
 */
export function isCaducidadesList(listIdOrView?: string | null, list?: CustomList | null): boolean {
  if (!listIdOrView && !list) return false;
  
  const cleanId = (listIdOrView || '').replace(/^list_/, '').toLowerCase();
  if (cleanId === 'caducidades') return true;
  
  if (list) {
    if (list.specialType === 'caducidades') return true;
    if (list.id === 'caducidades') return true;
    
    const cleanName = (list.name || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
      
    if (
      cleanName.includes('caducidad') ||
      cleanName.includes('caducidades') ||
      cleanName.includes('suscripcion') ||
      cleanName.includes('suscripciones') ||
      cleanName.includes('vencimiento')
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Determina si una lista o vista corresponde a la lista especial de Qué he hecho (Bitácora de vida).
 * Evalúa tanto el ID, el tipo especial, como coincidencias de nombre.
 */
export function isQueHeHechoList(listIdOrView?: string | null, list?: CustomList | null): boolean {
  if (!listIdOrView && !list) return false;

  const cleanId = (listIdOrView || '').replace(/^list_/, '').toLowerCase();
  if (cleanId === 'que_he_hecho' || cleanId === 'quehehecho') return true;

  if (list) {
    if (list.listType) return list.listType === 'que_he_hecho';
    if (list.specialType === 'que_he_hecho') return true;
    if (list.id === 'que_he_hecho') return true;

    const cleanName = (list.name || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');

    if (
      cleanName.includes('que he hecho') ||
      cleanName.includes('quehehecho') ||
      cleanName.includes('bitacora') ||
      cleanName.includes('vivencias') ||
      cleanName.includes('diario')
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Determina si una lista o vista corresponde a la rutina de Gimnasio / Entrenamiento físico.
 * Estas rutinas se gestionan por splits y días de entreno independientes, por lo que no deben acumularse
 * en las rutinas de ciclos temporales generales (como Semanal o Mensual).
 */
export function isGymList(listIdOrView?: string | null, list?: CustomList | null): boolean {
  if (!listIdOrView && !list) return false;
  const cleanId = (listIdOrView || '').replace(/^list_/, '').toLowerCase();
  if (['gimnasio', 'gym', 'gym-routine', 'entrenamiento'].includes(cleanId)) return true;
  if (list) {
    if (list.listType === 'gym') return true;
    const cleanName = (list.name || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return cleanName.includes('gimnasio') || cleanName.includes('gym') || cleanName.includes('entrenamiento');
  }
  return false;
}

export function isGymTask(task: Partial<TaskItem>, lists?: CustomList[]): boolean {
  if (!task) return false;
  const catId = (task.categoryId || (task as any).category_id || '').toLowerCase();
  if (isGymList(catId)) return true;
  if (lists && lists.length > 0) {
    const list = lists.find(l => l.id === task.categoryId || l.id === (task as any).category_id);
    if (isGymList(null, list)) return true;
  }
  return false;
}

/**
 * Determina si una lista o vista corresponde a la Biblioteca de Vida (Series, Películas, Música, Libros, Recuerda, etc.).
 */
export function isLifeLibraryList(listIdOrView?: string | null, list?: CustomList | null): boolean {
  if (!listIdOrView && !list) return false;

  const cleanId = (listIdOrView || '').replace(/^list_/, '').toLowerCase();
  if ([
    'series', 'peliculas', 'libros', 'biblioteca', 'biblioteca_vida', 
    'biblioteca_de_vida', 'lecturas', 'anime', 'manga', 'podcasts', 
    'musica', 'canciones', 'recuerda'
  ].includes(cleanId)) return true;

  if (list) {
    if (list.listType === 'library') return true;
    const cleanName = (list.name || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');

    if (
      cleanName.includes('serie') ||
      cleanName.includes('pelicula') ||
      cleanName.includes('film') ||
      cleanName.includes('cinema') ||
      cleanName.includes('libro') ||
      cleanName.includes('lectura') ||
      cleanName.includes('biblioteca') ||
      cleanName.includes('podcast') ||
      cleanName.includes('musica') ||
      cleanName.includes('cancion') ||
      cleanName.includes('recuerda') ||
      cleanName.includes('apellidos') ||
      cleanName.includes('watchlist') ||
      cleanName.includes('anime')
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Determina si una sección pertenece a contenidos culturales o de biblioteca de vida.
 */
export function isLifeLibrarySection(sectionName?: string | null): boolean {
  if (!sectionName) return false;
  const clean = sectionName.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return (
    clean.includes('serie') ||
    clean.includes('pelicula') ||
    clean.includes('musica') ||
    clean.includes('cancion') ||
    clean.includes('libro') ||
    clean.includes('apellido') ||
    clean.includes('recuerda')
  );
}

/**
 * Inicializa las secciones predefinidas de la Biblioteca de Vida si no existen aún.
 */
export function ensureLifeLibrarySections(
  listId: string,
  sections: ListSection[],
  addSection: (sec: ListSection) => void
): void {
  const currentSections = sections.filter(s => s.listId === listId && !s.deleted_at);

  const defaultSections = [
    { name: 'Películas', key: 'peliculas' },
    { name: 'Series', key: 'series' },
    { name: 'Música', key: 'musica' },
    { name: 'Libros', key: 'libros' },
    { name: 'Apellidos', key: 'apellidos' },
    { name: 'Recuerda', key: 'recuerda' }
  ];

  defaultSections.forEach((def, idx) => {
    const exists = currentSections.some(s => 
      s.id === `sec_${listId}_${def.key}` || 
      s.name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').includes(def.key)
    );
    if (!exists) {
      addSection({
        id: `sec_${listId}_${def.key}`,
        listId,
        name: def.name,
        order: idx
      });
    }
  });
}

/**
 * Inicializa las secciones predefinidas de Caducidades si aún no existen para una lista dada.
 */
export function ensureCaducidadesSections(
  listId: string, 
  sections: ListSection[], 
  addSection: (sec: ListSection) => void
): void {
  const currentSections = sections.filter(s => s.listId === listId && !s.deleted_at);

  const hasTarjetas = currentSections.some(s => 
    s.id === 'sec_tarjetas' || 
    s.id === `sec_tarjetas_${listId}` ||
    /tarjeta|documento|banco/i.test(s.name)
  );

  const hasSuscripciones = currentSections.some(s => 
    s.id === 'sec_suscripciones' || 
    s.id === `sec_suscripciones_${listId}` ||
    /suscrip|servicio|recurrente/i.test(s.name)
  );

  if (!hasTarjetas) {
    addSection({
      id: listId === 'caducidades' ? 'sec_tarjetas' : `sec_tarjetas_${listId}`,
      listId,
      name: 'Tarjetas y Documentos',
      order: 0
    });
  }

  if (!hasSuscripciones) {
    addSection({
      id: listId === 'caducidades' ? 'sec_suscripciones' : `sec_suscripciones_${listId}`,
      listId,
      name: 'Suscripciones',
      order: 1
    });
  }
}

/**
 * Determina si una lista o vista corresponde a la lista de Limpieza.
 */
export function isLimpiezaList(listIdOrView?: string | null, list?: CustomList | null): boolean {
  if (!listIdOrView && !list) return false;
  const cleanId = (listIdOrView || '').replace(/^list_/, '').toLowerCase();
  if (cleanId === 'limpieza') return true;
  if (list) {
    if (list.id === 'limpieza') return true;
    const cleanName = (list.name || '').toLowerCase();
    if (cleanName === 'limpieza') return true;
  }
  return false;
}

/**
 * Determina si una lista corresponde a eventos o citas fechadas.
 */
export function isEventsList(listIdOrView?: string | null, list?: CustomList | null): boolean {
  if (list?.listType) return list.listType === 'events';
  if (!listIdOrView && !list) return false;
  const cleanId = (listIdOrView || list?.id || '').replace(/^list_/, '').toLowerCase();
  if (cleanId === 'eventos' || cleanId === 'citas' || cleanId === 'cumpleanos') return true;
  if (list) {
    const cleanName = (list.name || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (
      cleanName.includes('evento') ||
      cleanName.includes('cita') ||
      cleanName.includes('cumplean') ||
      cleanName.includes('aniversario') ||
      cleanName.includes('calendario') ||
      cleanName.includes('concierto') ||
      cleanName.includes('fecha')
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Determina si una lista corresponde a propósitos, metas u objetivos.
 */
export function isGoalsList(listIdOrView?: string | null, list?: CustomList | null): boolean {
  if (list?.listType) return list.listType === 'goals';
  if (!listIdOrView && !list) return false;
  const cleanId = (listIdOrView || list?.id || '').replace(/^list_/, '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (
    cleanId.includes('proposito') ||
    cleanId.includes('prop_sito') ||
    cleanId.includes('meta') ||
    cleanId.includes('objetivo') ||
    cleanId.includes('resolucion')
  ) {
    return true;
  }
  if (list) {
    const cleanName = (list.name || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (
      cleanName.includes('proposito') ||
      cleanName.includes('meta') ||
      cleanName.includes('objetivo') ||
      cleanName.includes('resolucion') ||
      cleanName.includes('sueno') ||
      cleanName.includes('deseo')
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Determina si una lista o vista corresponde a una lista de rutinas periódicas (Limpieza, Quehaceres, Care).
 */
export function isRoutineList(listIdOrView?: string | null, list?: CustomList | null): boolean {
  if (isVitalHabitsList(listIdOrView) || isVitalHabitsList(list?.id)) return false;
  if (isShoppingList(listIdOrView, list)) return false;
  if (isGoalsList(listIdOrView, list)) return false;
  if (isLifeLibraryList(listIdOrView, list)) return false;
  if (isCaducidadesList(listIdOrView, list)) return false;
  if (isQueHeHechoList(listIdOrView, list)) return false;
  if (list?.listType) return list.listType === 'routines' || list.listType === 'gym';
  if (!listIdOrView && !list) return false;
  const cleanId = (listIdOrView || '').replace(/^list_/, '').toLowerCase();
  if (cleanId === 'limpieza' || cleanId === 'quehaceres' || cleanId === 'care' || cleanId === 'bienestar') return true;
  if (list) {
    if (list.id === 'limpieza' || list.id === 'quehaceres' || list.id === 'care' || list.id === 'bienestar') return true;
    const cleanName = (list.name || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (
      cleanName.includes('limpieza') ||
      cleanName.includes('quehacer') ||
      cleanName.includes('care') ||
      cleanName.includes('bienestar') ||
      cleanName.includes('cuidado') ||
      cleanName.includes('skincare') ||
      cleanName.includes('rutina') ||
      cleanName.includes('mantenimiento') ||
      cleanName.includes('domest')
    ) return true;
  }
  return false;
}

/**
 * Detecta si la lista es de compra/supermercado (no muestra duraciones, solo precios).
 */
export function isShoppingList(listIdOrView?: string | null, list?: CustomList | null): boolean {
  if (!listIdOrView && !list) return false;
  const cleanId = (listIdOrView || '').replace(/^list_/, '').toLowerCase();
  // Un tipo elegido a mano manda sobre el nombre («Compra de billetes» puede ser de eventos).
  if (list?.listType && !['simple', 'routines'].includes(list.listType)) return list.listType === 'shopping';
  if (cleanId === 'compra' || cleanId === 'compras' || cleanId === 'supermercado') return true;
  if (list) {
    if (list.id === 'compra' || list.id === 'compras' || list.id === 'supermercado') return true;
    const cleanName = (list.name || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (
      cleanName === 'compra' ||
      cleanName === 'compras' ||
      cleanName.startsWith('lista de la compra') ||
      cleanName.startsWith('lista compra') ||
      cleanName.includes('supermercado') ||
      (cleanName.includes('compra') && !cleanName.includes('limpieza') && !cleanName.includes('quehacer'))
    ) return true;
  }
  return false;
}

/**
 * Obtiene el tipo canónico de una lista, combinando configuración explícita y detección automática inteligente.
 */
export function getListType(list?: CustomList | null, listIdOrView?: string | null): ListType {
  // «simple» y «routines» son también lo que se guardaba antes de existir Compra y Gimnasio.
  if (list?.listType && !['simple', 'routines'].includes(list.listType)) return list.listType;
  if (isGymList(listIdOrView, list)) return 'gym';
  if (isShoppingList(listIdOrView, list)) return 'shopping';
  if (list?.listType) return list.listType;
  if (isLifeLibraryList(listIdOrView, list)) return 'library';
  if (isCaducidadesList(listIdOrView, list)) return 'caducidades';
  if (isQueHeHechoList(listIdOrView, list)) return 'que_he_hecho';
  if (isEventsList(listIdOrView, list)) return 'events';
  if (isGoalsList(listIdOrView, list)) return 'goals';
  if (isRoutineList(listIdOrView, list)) return 'routines';
  return 'simple';
}

/**
 * Determina si este tipo de lista admite duraciones estimadas de tareas y de secciones.
 * Solo las listas de tipo 'routines' (Limpieza, Compra, Quehaceres) calculan duraciones automáticas.
 * En eventos, propósitos o listas simples de apuntar cosas, las duraciones automáticas no aplican.
 */
export function doesListSupportDuration(listType: ListType): boolean {
  return LIST_TYPE_CONFIG[listType].supportsDuration;
}

/**
 * Determina si este tipo de lista admite el modo secuencia (temporizador en serie "▶ Empezar").
 */
export function doesListSupportSequenceMode(listType: ListType): boolean {
  return LIST_TYPE_CONFIG[listType].supportsSequence;
}

/**
 * Asegura las 4 secciones unificadas estándar de rutinas (Diarias, Semanales, Mensuales, Anuales)
 * tanto para Limpieza como para Quehaceres y cualquier otra lista de tareas periódicas.
 */
export function ensureRoutineSections(
  listId: string,
  sections: ListSection[],
  addSection: (sec: ListSection) => void
): void {
  const currentSections = sections.filter(s => s.listId === listId && !s.deleted_at);
  const required = [
    { id: `sec_${listId}_diaria`, name: 'Diarias', order: 0, root: 'diari' },
    { id: `sec_${listId}_semanal`, name: 'Semanales', order: 1, root: 'seman' },
    { id: `sec_${listId}_mensual`, name: 'Mensuales', order: 2, root: 'mensu' },
    { id: `sec_${listId}_anual`, name: 'Anuales', order: 3, root: 'anual' },
  ];

  required.forEach(req => {
    const exists = currentSections.some(s => 
      s.id === req.id || 
      s.id === `sec_limpieza_${req.root === 'diari' ? 'diaria' : req.root === 'seman' ? 'semanal' : req.root === 'mensu' ? 'mensual' : 'anual'}` ||
      (s.name || '').toLowerCase().includes(req.root) ||
      (req.root === 'diari' && (s.name || '').toLowerCase().includes('recurrent'))
    );
    if (!exists) {
      addSection({
        id: req.id,
        listId,
        name: req.name,
        order: req.order
      });
    }
  });
}

/**
 * Clasifica una tarea de limpieza en su estancia correspondiente (Cocina, Baño, Habitación, Pasillo / Entrada, Balcón, General).
 */
export function getRoomForCleaningTask(title?: string | null): 'Cocina' | 'Baño' | 'Habitación' | 'Pasillo / Entrada' | 'Balcón' | 'General' {
  if (!title) return 'General';
  const t = title.toLowerCase();

  // Cocina
  if (
    t.includes('plato') || t.includes('lavavajillas') || t.includes('vitro') ||
    t.includes('fregadero') || t.includes('cocina') || t.includes('microondas') ||
    t.includes('bayeta') || t.includes('escurreplatos') || t.includes('horno') ||
    t.includes('campana') || t.includes('despensa') || t.includes('frigorífico') ||
    t.includes('frigo') || t.includes('congelador') || t.includes('electrodoméstico') ||
    t.includes('encimera') || t.includes('fuegos') || t.includes('fregona') ||
    t.includes('cubo de basura') || t.includes('basura')
  ) {
    return 'Cocina';
  }

  // Baño
  if (
    t.includes('lavabo') || t.includes('baño') || t.includes('bano') || t.includes('ducha') ||
    t.includes('inodoro') || t.includes('toalla') || t.includes('toallero') ||
    t.includes('cepillo de diente') || t.includes('portacepillos') ||
    t.includes('jabonera') || t.includes('bandejita') || t.includes('rebosadero') ||
    t.includes('desagüe') || t.includes('mampara') || t.includes('alcachofa') ||
    t.includes('anti-humedad') || t.includes('antihumedad') || t.includes('azulejo') ||
    t.includes('váter') || t.includes('vater') || t.includes('bidet') || t.includes('bidé') ||
    (t.includes('espejo') && !t.includes('todos') && !t.includes('casa') && !t.includes('entrada') && !t.includes('recibidor') && !t.includes('cuarto') && !t.includes('habitacion'))
  ) {
    return 'Baño';
  }

  // Habitación
  if (
    t.includes('cama') || t.includes('colchón') || t.includes('colchon') ||
    t.includes('canapé') || t.includes('canape') || t.includes('almohada') ||
    t.includes('edredón') || t.includes('edredon') || t.includes('sábana') ||
    t.includes('sabana') || t.includes('mesilla') || t.includes('escritorio') ||
    t.includes('armario') || t.includes('ropa de temporada') ||
    t.includes('habitación') || t.includes('habitacion') || t.includes('cuarto') ||
    t.includes('balda') || t.includes('baldas') || t.includes('estante') ||
    t.includes('estantería') || t.includes('tele') || t.includes('televisi') ||
    t.includes('cortina') || t.includes('estor') || t.includes('ropa sucia') ||
    t.includes('cesto') || t.includes('manta') || t.includes('funda')
  ) {
    return 'Habitación';
  }

  // Pasillo / Entrada
  if (
    t.includes('entrada') || t.includes('pasillo') || t.includes('zapatero') ||
    t.includes('zapatilla') || t.includes('puerta de entrada') || t.includes('puerta principal') ||
    t.includes('perchero') || t.includes('espejo de entrada') || t.includes('recibidor') ||
    t.includes('felpudo')
  ) {
    return 'Pasillo / Entrada';
  }

  // Balcón
  if (
    t.includes('balcón') || t.includes('balcon') || t.includes('barandilla') ||
    t.includes('maceta') || t.includes('exterior') || t.includes('terraza') ||
    t.includes('toldo')
  ) {
    return 'Balcón';
  }

  // General (matabichos, telarañas, zócalos, techos, etc.)
  if (t.includes('matabicho') || t.includes('telaraña') || t.includes('insecticida') || t.includes('todos los espejos') || t.includes('espejos de la casa') || t.includes('toda la casa')) {
    return 'General';
  }
  return 'General';
}

/**
 * Inicializa y asegura las 4 secciones estándar de Limpieza: Diarias, Semanales, Mensuales, Anuales,
 * así como sus subgrupos/subsecciones de estancia (Cocina, Baño, Habitación, etc.) para mantener la organización.
 */
export function ensureLimpiezaSections(
  listId: string,
  sections: ListSection[],
  addSection: (sec: ListSection) => void,
  updateSection?: (id: string, updates: Partial<ListSection>) => void
): void {
  ensureRoutineSections(listId, sections, addSection);

  const currentSections = sections.filter(s => s.listId === listId && !s.deleted_at);
  const rootDiaria = currentSections.find(s => s.id === 'sec_limpieza_diaria' || s.id === 'sec_limp_diaria' || (!s.parentId && (s.name || '').toLowerCase().includes('diari')));
  const rootSemanal = currentSections.find(s => s.id === 'sec_limpieza_semanal' || s.id === 'sec_limp_semanal' || (!s.parentId && (s.name || '').toLowerCase().includes('seman')));
  const rootMensual = currentSections.find(s => s.id === 'sec_limpieza_mensual' || s.id === 'sec_limp_mensual' || (!s.parentId && (s.name || '').toLowerCase().includes('mensu')));
  const rootAnual = currentSections.find(s => s.id === 'sec_limpieza_anual' || s.id === 'sec_limp_anual' || (!s.parentId && (s.name || '').toLowerCase().includes('anual')));

  const roomDefs = [
    { freq: 'diaria', parentId: rootDiaria?.id || 'sec_limpieza_diaria', rooms: ['Para empezar', 'Cocina', 'Baño', 'Habitación', 'Pasillo / Entrada', 'Para terminar', 'General'] },
    { freq: 'semanal', parentId: rootSemanal?.id || 'sec_limpieza_semanal', rooms: ['Para empezar', 'Cocina', 'Baño', 'Habitación', 'Pasillo / Entrada', 'Balcón', 'Para terminar', 'General'] },
    { freq: 'mensual', parentId: rootMensual?.id || 'sec_limpieza_mensual', rooms: ['Para empezar', 'Cocina', 'Baño', 'Habitación', 'Pasillo / Entrada', 'Balcón', 'Para terminar', 'General'] },
    { freq: 'anual', parentId: rootAnual?.id || 'sec_limpieza_anual', rooms: ['Para empezar', 'Cocina', 'Baño', 'Habitación', 'Pasillo / Entrada', 'Balcón', 'Para terminar', 'General'] },
  ];

  roomDefs.forEach(def => {
    def.rooms.forEach((roomName, idx) => {
      const roomSlug = roomName === 'Para empezar' ? 'para_empezar' :
                       roomName === 'Para terminar' ? 'para_terminar' :
                       roomName === 'Pasillo / Entrada' ? 'pasillo' :
                       roomName === 'Habitación' ? 'hab' :
                       roomName === 'Baño' ? 'bano' :
                       roomName === 'Balcón' ? 'balcon' :
                       roomName === 'Cocina' ? 'cocina' : 'general';
      const secId = `sec_limp_${def.freq}_${roomSlug}`;
      const existing = currentSections.find(s => s.id === secId || ((s.name || '').toLowerCase() === (roomName || '').toLowerCase() && (s.parentId === def.parentId || s.parentId === def.parentId.replace('sec_limpieza_', 'sec_limp_'))));
      if (!existing) {
        addSection({
          id: secId,
          listId,
          parentId: def.parentId,
          name: roomName,
          order: idx
        });
      } else if (existing.parentId !== def.parentId && updateSection) {
        updateSection(existing.id, { parentId: def.parentId });
      }
    });
  });
}

// Cada palabra se busca al principio de palabra («té» no está en «detergente»). «$» exige la palabra
// completa, en singular o plural.
const GROCERY_WORDS: [string, string][] = [
  ['Congelados', 'congelad helad hielo$ pizza varitas polo$'],
  ['Limpieza y Hogar', 'detergente lejia estropajo bayeta papel suavizante fregasuelos lavavajillas bolsa servilleta albal film$ limpia amoniaco pila$ bombilla friegaplatos ambientador insecticida vela$ mocho fregona escoba quitamanchas'],
  ['Cuidado Personal', 'champu acondicionador gel$ dentifrico pasta-de-dientes pasta-dientes desodorante colonia toallita cepillo jabon crema-de-manos crema-solar crema-hidratante afeitad cuchilla compresa tampon panal algodon hilo-dental enjuague tirita maquillaje bastoncillo'],
  ['Lácteos y Huevos', 'leche queso yogur huevo mantequilla margarina nata$ kefir mozzarella parmesano requeson cuajada natilla flan batido'],
  ['Carnes y Pescados', 'pollo carne pescado ternera cerdo salmon atun-fresco jamon pavo merluza gamba langostino lomo hamburguesa pechuga bacon salchich chorizo fuet mejillon calamar bacalao anchoa filete costilla solomillo cordero sepia'],
  ['Panadería y Desayuno', 'pan$ pan-de barra-de-pan tostada croissant cruasan bolleria magdalena bizcocho galleta cereal avena mermelada muesli granola cacao colacao donut'],
  ['Bebidas', 'agua$ zumo cafe$ capsula te$ infusion cerveza vino refresco coca-cola cocacola fanta bebida sidra tonica kombucha cava isotonic'],
  ['Frutas y Verduras', 'manzana platano banana tomate lechuga cebolla patata papa$ zanahoria aguacate fruta verdura limon naranja mandarina fresa espinaca champin seta$ pimiento pepino calabac calabaza brocoli ajo$ pera$ uva$ melon sandia kiwi pina$ mango arandano frambuesa cereza melocoton ciruela berenjena puerro apio coliflor col$ judias-verdes acelga rucula canonigo perejil cilantro albahaca jengibre remolacha esparrago datil granada ensalada'],
  ['Despensa', 'pasta$ arroz harina lenteja garbanzo alubia judia macarron espagueti fideo tallarin aceite vinagre sal$ azucar miel$ conserva tomate-frito tomate-triturado atun maiz caldo sopa salsa ketchup mayonesa mostaza pimenton especia oregano canela curry chocolate frutos-secos nuez nueces almendra cacahuete pistacho anacardo aceituna patatas-fritas chips$ quinoa cuscus levadura tofu hummus sardina legumbre edulcorante tortitas'],
];
const GROCERY_RULES = GROCERY_WORDS.map(([category, words]) => ({
  category,
  re: new RegExp(`(?:^|[^a-z])(${words.split(' ')
    .sort((a, b) => b.length - a.length)
    .map((w) => {
      const word = w.replace(/-/g, '\\s+(?:de\\s+)?');
      return word.endsWith('$') ? `${word.slice(0, -1)}(?:e?s)?(?![a-z])` : word;
    })
    .join('|')})`),
}));

/** Pasillo del súper para un producto, según su nombre. Manda lo primero que se nombra: «zumo de naranja» es una bebida. */
export function getGroceryCategory(title?: string | null): string | null {
  if (!title) return null;
  const norm = title.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  // «Guisantes congelados» o «pizza» están en el congelador, se nombren donde se nombren.
  if (/\bcongelad/.test(norm)) return 'Congelados';
  let best: { category: string; at: number; length: number } | null = null;
  for (const { category, re } of GROCERY_RULES) {
    const match = re.exec(norm);
    if (!match) continue;
    const at = match.index + match[0].length - match[1].length;
    if (!best || at < best.at || (at === best.at && match[1].length > best.length)) best = { category, at, length: match[1].length };
  }
  return best?.category ?? null;
}

/**
 * Obtiene la información distintiva del tipo de lista (Duraciones, Financiera, Anotar, etc.)
 * para mostrar un distintivo claro y visible junto al nombre.
 */
export function getListBadgeInfo(list?: CustomList | null, listIdOrView?: string | null): { label: string; color: string; generic?: boolean } {
  // Las listas de usuario no llevan distintivos ruidosos estilo IA junto al título principal
  if (!list && !listIdOrView) return { label: 'Anotar', color: 'var(--ink-3)', generic: true };
  if (list?.isFinancial || isShoppingList(listIdOrView, list)) {
    return { label: 'Financiera', color: '#30d158' };
  }
  const type = getListType(list, listIdOrView);
  if (type === 'routines') {
    return { label: 'Duraciones', color: '#0a84ff' };
  }
  if (type === 'caducidades') {
    return { label: 'Caducidades', color: '#ff9500' };
  }
  if (type === 'que_he_hecho') {
    return { label: 'Bitácora', color: '#af52de' };
  }
  if (type === 'events') {
    return { label: 'Eventos', color: '#ff2d55' };
  }
  if (type === 'goals') {
    return { label: 'Propósitos', color: '#af52de' };
  }
  return { label: 'Anotar', color: 'var(--ink-3)', generic: true };
}

/** Qué se añade en cada lista: un producto, un ejercicio, un propósito… */
export function newItemLabel(view?: string | null, list?: CustomList | null): string {
  if (isShoppingList(view, list)) return 'Nuevo producto';
  if (isGymList(view, list)) return 'Nuevo ejercicio';
  if (list && isGoalsList(list.id, list)) return 'Nuevo propósito';
  if (isLifeLibraryList(view, list)) return 'Nuevo título';
  if (isQueHeHechoList(view, list)) return 'Nuevo momento';
  return 'Nuevo recordatorio';
}
