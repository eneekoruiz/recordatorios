export interface CustomCycle {
  id: string;
  user_id?: string; // Foreign key to users
  name: string;
  daysValue: number;
  isPinned: boolean;
  icon: string;
  color?: string;
  recurrence_rule?: string; // RRULE format
  created_at?: string; // ISO String
  updated_at?: string;
  deleted_at?: string;
  version?: number;
  _is_dirty?: boolean;
}

export type ListType = 'shopping' | 'gym' | 'routines' | 'simple' | 'events' | 'goals' | 'caducidades' | 'que_he_hecho' | 'library';

/** Criterio de orden de las tareas de una lista. «routine» = orden lógico de limpieza. */
export type TaskSortMode = 'manual' | 'dueDate' | 'priority' | 'title' | 'title_desc' | 'createdAt' | 'routine';

export type GymMuscleGroup =
  | 'multiarticular'
  | 'espalda'
  | 'pecho'
  | 'pierna'
  | 'hombro'
  | 'biceps'
  | 'triceps'
  | 'core';

export interface CustomExercise {
  id: string;
  user_id?: string;
  name: string;
  muscleGroup: GymMuscleGroup;
  isCompound?: boolean;
  equipment?: string;
  notes?: string;
  defaultSets?: number;
  defaultRestSec?: number;
  created_at: string;
  updated_at: string;
  deleted_at?: string;
  version: number;
  _is_dirty?: boolean;
}

export interface ExerciseSubstitution {
  originalTitle: string;
  substitutedTitle: string;
  substitutedExerciseId?: string;
  muscleGroup: GymMuscleGroup;
  substitutedAt: string;
  reason?: string;
}

export interface ExerciseExecutionLog {
  id: string;
  date: string;
  plannedExercise: string;
  performedExercise: string;
  performedExerciseId?: string;
  muscleGroup: GymMuscleGroup;
  wasSubstituted: boolean;
  setsCompleted: number;
  volumeKg?: number;
}

export type GoalOutcome = 'done' | 'progress' | 'missed' | 'skipped';
export interface GoalNote { id: string; at: number; text: string }

/** Lista inteligente propia: no guarda recordatorios, reúne los que cumplen estas condiciones. */
export interface SmartFilter {
  tags?: string[];
  listIds?: string[];
  date?: 'overdue' | 'today' | 'week' | 'any' | 'none';
  priority?: 'high' | 'any';
  flagged?: boolean;
  /** Con «any» basta una condición; por defecto se piden todas. */
  match?: 'all' | 'any';
}

export interface CustomList {
  id: string;
  parentId?: string; // Para jerarquía infinita (Lista -> Sublistas)
  name: string;
  color: string;
  icon?: string; // Lucide icon name
  isFinancial?: boolean; // Habilita campos de coste y modo financiero en tareas
  showCompleted?: boolean; // Persist preference to show completed tasks for this list
  showRestPeriods?: boolean;
  activeGymDaySectionId?: string;
  /** Cuándo se eligió ese día a mano: vale solo para ese día; después vuelve la rotación. */
  activeGymDaySetAt?: number;
  activeRoutineSplit?: string; // Persist preference to show intermediate rest periods for gym/routine lists
  isPinned?: boolean; // Pinned lists appear as large cards at the top of sidebar
  isFolder?: boolean; // Habilita comportamiento de carpeta organizativa (contiene listas/subcarpetas)
  /** Pausas guiadas entre tareas en el modo secuencia (descanso opcional, estilo Pomodoro). */
  guidedBreaks?: boolean;
  /** Duración de esa pausa en segundos. */
  breakSeconds?: number;
  listType?: ListType; // Tipo de lista: 'routines' (limpieza/compra), 'simple' (apuntar cosas), 'events' (citas/eventos), 'goals' (propósitos/metas), 'caducidades', 'que_he_hecho'
  autoEstimateDuration?: boolean; // Permite activar o desactivar la estimación automática de duración de tareas para esta lista
  specialType?: 'caducidades' | 'que_he_hecho'; // Tipo especial para comportamiento enriquecido (retrocompatibilidad)
  isShared?: boolean; // True si la lista tiene un enlace público de solo lectura activo
  /** Modo de vista en Gimnasio: por días de rutina o por grupos musculares. */
  gymViewMode?: 'days' | 'muscle_groups';
  /** Estado activo del Modo Plan de Emergencia para reducir la lista a tareas esenciales del mes. */
  emergencyModeActive?: boolean;
  /** Mes YYYY-MM para el cual se activó el Plan de Emergencia. */
  emergencyModeMonth?: string;
  /**
   * «Lo hice, pero no lo apunté»: hasta este instante no se registró la lista. Lo anterior no cuenta
   * para «Limpio hace N d» ni para el aviso del Plan de Emergencia de ese mes.
   */
  untrackedUntil?: number;
  /** Lista inteligente propia (ver SmartFilter). */
  smartFilter?: SmartFilter;
  /** Lista normal o tablero de columnas (por secciones, o por estado en la Biblioteca). */
  layout?: 'list' | 'columns';
  /** Compra: por pasillos del súper o por las secciones de la lista. */
  groupBy?: 'sections' | 'aisles';
  /** Compra: lo que se quiere gastar al mes, en euros. */
  monthlyBudget?: number;
  /** Eventos y caducidades: aviso que llevan los recordatorios nuevos con fecha, en días antes. */
  defaultAlertDays?: number;
  /** Los recordatorios nuevos de esta lista se apuntan para hoy. */
  defaultToday?: boolean;
  /** Gimnasio: descanso entre series de los ejercicios nuevos, en segundos. */
  defaultRestSeconds?: number;
  /** Gimnasio: días de entreno que se quiere hacer por semana. */
  weeklyGoalDays?: number;
  order?: number; // Orden de la lista para reordenación por drag & drop
  sortMode?: TaskSortMode; // Orden elegido para esta lista (si falta: «routine» en Limpieza, «manual» en el resto)
  updated_at?: string;
  deleted_at?: string;
  version?: number;
  _is_dirty?: boolean;
}

export interface TaskGroup extends CustomList {}

export interface ListSection {
  id: string;
  listId: string;
  parentId?: string; // Para sub-secciones anidadas
  name: string;
  order?: number;
  created_at?: string;
  updated_at?: string;
  deleted_at?: string;
  _is_dirty?: boolean;
}

export interface AlertDef {
  id: string;
  type: 'at_time' | 'before';
  time?: string; // Format "HH:MM" para notificaciones en momento exacto
  offsetMinutes?: number; // 60 = 1 hour before, 1440 = 1 day before, etc.
  label?: string; // e.g. "1 mes antes", "15 días antes", "3 días antes", "1 día antes"
}

export interface Attachment {
  id: string;
  task_id: string;
  file_url: string;
  file_type: string;
  created_at: string;
  updated_at: string;
  deleted_at?: string;
  version: number;
}

export interface TaskWeightLog {
  set: number;
  weightKg: number;
  reps?: number;
  notes?: string;
  date?: string;
}

export interface TaskItem {
  id: string;
  user_id: string; // Foreign key to users
  categoryId?: string; // Corresponds to List in frontend
  type: 'task' | 'log'; 
  title: string;
  description?: string; // Changed from notes to match DB
  notes?: string; // Alias opcional para compatibilidad con código existente

  // Estructura Espacial (Subtareas y Orden)
  parentId?: string; // Si es null o undefined, es una tarea raíz
  order?: number; // Para ordenar libremente
  _isRolledOver?: boolean; // Virtual flag para UI
  
  // Dependencias Topológicas (Bloqueadores)
  blockedBy?: string[]; // Opcional: dependencias complejas
  
  // Agrupación manual
  sectionId?: string; // Opcional: sección personalizada dentro de una lista
  
  // Ciclo dinámico
  cycle_id?: string; // Mapped to DB
  recurrencePattern?: import('../../shared/recurrence').RecurrencePattern;
  
  dueDate?: string; // ISO String
  /** Sale también en el calendario al que se ha suscrito el teléfono, con sus avisos. */
  calendarSync?: boolean;
  status: 'pending' | 'in_progress' | 'completed'; // Mapped to DB
  alerts?: AlertDef[]; 
  completedAlerts?: string[]; // IDs of AlertDefs that have fired
  completed_at?: string; // Cuándo se marcó como completada por última vez (ISO)
  completionHistory?: number[]; // Timestamps de cuando se ha completado en el pasado
  skipHistory?: number[]; // Timestamps de cuando se ha omitido en el pasado para un período
  /** Propósitos: cómo fue (cumplido, avancé, no lo hice, omitido). Sin valor y hecho = cumplido. */
  goalOutcome?: GoalOutcome;
  /** Propósitos: diario de comentarios con fecha («he empezado», «lo dejé en marzo»…). */
  goalLog?: GoalNote[];
  consecutiveSkipCount?: number; // Conteo de omisiones consecutivas sin haber sido completada
  
  // --- APPLE REMINDERS FEATURES ---
  priority?: 'none' | 'low' | 'medium' | 'high';
  flagged?: boolean;
  /** Etiquetas, sin almohadilla («casa», «urgente»). */
  tags?: string[];
  url?: string;
  image?: string;
  timeOfDay?: 'morning' | 'afternoon' | 'night';

  duration?: number;
  /** @deprecated Solo lectura (datos antiguos). «Sin duración» se representa con `duration === 0`. */
  disableDuration?: boolean;
  isParallel?: boolean; // Tarea que corre en segundo plano/paralelo (ej: lavadora, mascarilla)
  parallelDuration?: number; // Minutos pasivos de espera en segundo plano

  // --- HABIT & REPETITION FIELDS ---
  targetCount?: number;
  currentCount?: number;
  restDuration?: number; // Descanso entre series en segundos (ej: 60, 90, 120)
  isRest?: boolean; // Marca si este recordatorio es un descanso intermedio entre ejercicios
  weightLogs?: TaskWeightLog[]; // Historial de pesos y repeticiones registradas por serie
  /** Grupo muscular asignado/inferido para ejercicios de gimnasio. */
  muscleGroup?: GymMuscleGroup;
  /** Sustitución temporal activa durante el entrenamiento actual ("Solo hoy"). */
  activeSubstitution?: ExerciseSubstitution | null;
  /** Registro histórico real de qué ejercicio se ejecutó realmente (incluyendo sustituciones). */
  exerciseExecutionLogs?: ExerciseExecutionLog[];
  /** Marca la tarea como mínima imprescindible para el Modo Plan de Emergencia. */
  isEssential?: boolean;

  // --- SHOPPING & FINANCE FIELDS ---
  isDetailed?: boolean; 
  price?: number;       
  quantity?: number;    
  brand?: string;       

  // --- INNOVATION FIELDS ---
  location?: { lat: number; lng: number; radius: number; address: string };
  locationName?: string; 

  // --- SPECIAL LISTS: CADUCIDADES & QUÉ HE HECHO ---
  people?: string[]; // Nombres de personas con las que se vivió la experiencia
  expirationType?: 'card' | 'subscription' | 'other'; // Tipo de caducidad (tarjeta, suscripción, etc.) 
  issuerMask?: string; // e.g. "VISA •• 4821", "DNI", "Revolut" (Apple Wallet badge)
  autoRollover?: boolean; // Renovación automática de fecha al completar suscripción
  subscriptionPeriod?: 'monthly' | 'yearly'; // Periodicidad de suscripción para cálculo financiero y auto-rollover
  managementUrl?: string; // Enlace web directo para gestionar o cancelar suscripción
  vibe?: string; // Estado de ánimo o tipo de recuerdo (Apple Journal emoji badge, ej: "✨ Especial", "🏔️ Aventura")

  // --- SYNC-READY FIELDS ---
  created_at: string; // ISO String
  updated_at: string; // ISO String
  deleted_at?: string; // ISO String
  version: number;

  // --- SMART DURATIONS & PERSONALIZATION ---
  executionHistory?: number[]; // historical elapsed times in seconds
  suggestedDuration?: number; // AI suggested duration in minutes
  postponeCount?: number; // count of times the task was postponed

  // --- BIBLIOTECA DE VIDA (SERIES, PELÍCULAS, MÚSICA, LIBROS, RECUERDA) ---
  mediaType?: 'series' | 'movie' | 'book' | 'music' | 'podcast' | 'other';
  mediaStatus?: 'want_to_watch' | 'in_progress' | 'completed' | 'dropped' | 'favorite';
  mediaRating?: number; // 1-5 estrellas
  mediaPlatform?: string; // Netflix, HBO, Prime, Disney+, Spotify, Apple Music, YouTube, etc.
  mediaSeasonEpisode?: string; // ej: "T2 E5", "Pág 120/350", "Pista / Álbum"
  mediaNotes?: string; // Comentarios o valoración personal
  mediaRecommendedBy?: string; // Quién te lo recomendó o cómo lo descubriste

  // --- INTEGRACIONES EXTERNAS (GOOGLE CALENDAR, GMAIL, NOTION) ---
  googleCalendarUrl?: string;
  gmailQuery?: string;
  gmailThreadId?: string;
  notionPageUrl?: string;
  completedBy?: 'user' | 'ai';
  canAiExecute?: boolean;
  aiExecutionAction?: string;

  // --- LOCAL ONLY STATE ---
  _is_dirty?: boolean; // Flag to indicate if it needs to be synced to server
}

export interface TaskDependency {
  task_id: string;
  depends_on_task_id: string;
}

export interface LogEntry {
  id: string;
  user_id: string;
  task_id?: string;
  action: string;
  details?: Record<string, any>;
  created_at: string;
}
