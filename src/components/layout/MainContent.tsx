import { useState, useRef, useMemo, useCallback, useEffect, Suspense, type ReactNode } from 'react';
import { safeGetJSON, safeSetJSON } from '../../utils/safeStorage';
import { useTaskGrouping } from '../../hooks/useTaskGrouping';
import { motion, AnimatePresence } from 'framer-motion';
import { createPortal } from 'react-dom';
import { Hash, Plus, User, Users, PartyPopper, UtensilsCrossed, ShowerHead, BedDouble, DoorOpen, Flower2, House, Wind, Sparkles } from 'lucide-react';
import { useAppStore, isTaskCompleted } from '../../store/useAppStore';
import type { SmartFilter, TaskItem } from '../../models/Task';
import { TaskCard } from '../tasks/TaskCard';
import { ConfirmModal } from '../ui/ConfirmModal';
import { getCycleIcon, getListIcon } from '../../constants/icons';
import { ListConfigModal } from './ListConfigModal';
import { SMART_LISTS } from '../../constants/smartLists';
import { QuickAddBar } from '../ui/QuickAddBar';
import { InsightCard } from '../training/InsightCard';
import '../training/Training.css';
import { BottomShortcutBar } from './BottomShortcutBar';
import { HapticService } from '../../services/HapticService';
import { SoundService } from '../../services/SoundService';
import { extractPeopleFromText, calculateExpirationStatus, calculateSubscriptionCosts, findFlashbackMemories, isCompletedInCurrentPeriod, isSkippedInCurrentPeriod, isTaskActuallyCompletedInCurrentPeriod, getRoutineSessionDates, matchesPeriod, getStartOfWeek } from '../../services/TaskService';
import { calculateWeeklyActivityDays } from '../../utils/routineWeeklyCompletions';
import { AIService } from '../../services/AIService';
import { isCaducidadesList, isQueHeHechoList, isGoalsList, ensureCaducidadesSections, isLimpiezaList, isRoutineList, isShoppingList, isLifeLibraryList, getRoomForCleaningTask, getListType, doesListSupportSequenceMode, isGymList as checkIsGymList, isGymTask } from '../../utils/specialLists';
import { isVitalHabitsList, isVitalHabitTask } from '../../utils/vitalHabits';
import { 
  getSectionPeriodicity, 
  getTaskPeriodicity, 
  getEffectiveCycleId,
  getRoutineAllowedPeriodicities, 
  getPureCyclicPeriodicity,
  sortTasksByUserPreference,
  sortTasksForContinuousExecution,
  formatSectionTitle,
  getNextPeriodDate,
  type PeriodicityType,
  type TaskSortMode
} from '../../utils/sectionRoutine';
import { splitWholeHouseTasks, WHOLE_HOUSE_START, WHOLE_HOUSE_END } from '../../utils/cleaningOrder';
import { MainEmptyState } from './main/MainEmptyState';
import { summarizeGoalYear } from '../goals/GoalReview';
import { GymRoutineModal } from '../gym/GymRoutineModal';
import { GymRoutineHub, type GymHubDay } from '../gym/GymRoutineHub';
import { GymDayPreview } from '../gym/GymDayPreview';
import { GymOtherRoutinesSection } from '../gym/GymOtherRoutinesSection';
import { QuickWeightPromptModal } from '../tasks/QuickWeightPromptModal';
import { withoutUnusedRoutines, shouldPromptWeight, isSectionInGymSplit, switchGymRoutineSplit, type GymRoutineSplit } from '../../utils/gymExercises';
import { MainGlassHeader } from './main/MainGlassHeader';
import { MainSectionHeader } from './main/MainSectionHeader';
import { DeletedTaskToast } from './main/DeletedTaskToast';
import { SectionContextMenu, type SectionMenuState } from './main/SectionContextMenu';
import { MainPageHeader } from './main/MainPageHeader';
import { DailyBriefingBanner } from './DailyBriefingBanner';
import { DailyMoodCheckInCard } from '../habits/DailyMoodCheckInCard';
import { useTemporalNavigationStore } from '../../store/useTemporalNavigationStore';
import { lazyWithRetry } from '../../utils/lazyWithRetry';
// Solo se necesitan al abrir el calendario, un perfil o el resumen del mes: no viajan con el arranque.
const CalendarView = lazyWithRetry(() => import('../views/CalendarView'), 'CalendarView');
const PersonProfileModal = lazyWithRetry(() => import('../people/PersonProfileModal'), 'PersonProfileModal');
const MonthlySummaryModal = lazyWithRetry(() => import('./main/MonthlySummaryModal'), 'MonthlySummaryModal');
import { smartSortTasks } from '../../utils/smartSort';
import { confirmDialog } from '../ui/confirmDialog';
import { deduplicateTaskList } from '../../utils/taskDeduplication';
import { showUndoToast } from '../../utils/undoToast';
import { duplicateList } from '../../utils/listActions';
import { matchesSmartFilter } from '../../utils/listOptions';
import { BoardView } from '../lists/BoardView';
import { LIBRARY_COLUMNS, sectionColumns } from '../lists/boardColumns';
import { GymWeek, ShoppingBudget } from '../lists/ListProgress';
import { buildRoutineParts, buildMixParts, type RoutinePart } from '../../utils/routineBreakdown';
import { calculateTasksDuration, calculateCompletedTasksDuration, getTaskDuration, type TasksDurationSummary } from '../../utils/taskDuration';
import { getReservedFrequencyColor } from '../../constants/colors';
import { BatchTaskActionsBar } from '../tasks/BatchTaskActionsBar';
import { downloadIcsFile } from '../../utils/icsExporter';
import { exportReportToPdf } from '../../utils/pdfExport';
import { parseTaskPrice } from '../../utils/format';
import { createEdgeAutoScroll, findScrollableParent } from '../../utils/dragDrop';
import { insideHelen } from '../../utils/embed';
import { ROOM_ANY_FREQUENCY_PREFIX, roomSectionId } from '../../utils/limpiezaRooms';
import { resolveTaskMovePatch, encodeVirtualDropTarget, decodeVirtualDropTarget } from '../../utils/taskMove';
import { getTrainingDayPlan, orderTrainingSession, type TrainingDayStatus } from '../../utils/trainingDays';
import { listDomainRegistry, comprasModule, gimnasioModule } from '../../domain/listModules';
import { evaluateEmergencyMotivation, getEffectiveEvaluationNow, readEmergencyPromptState, saveEmergencyPromptState } from '../../utils/emergencyPlan';
import { EmergencyModeBanner } from './main/EmergencyModeBanner';
import { EmergencyMotivationModal } from '../modals/EmergencyMotivationModal';
import { NotificationService } from '../../services/NotificationService';

interface MainContentProps {
  currentView: string;
  onOpenNewTask: (sectionId?: string, initialTitle?: string) => void;
  onOpenZenMode: (taskId: string) => void;
  onEditTask?: (taskId: string, initialFocus?: string) => void;
  onBackToSidebar?: () => void;
  onSelectView?: (view: string) => void;
  isMobile?: boolean;
  onStartSequence?: (taskIds: string[], listName: string, listColor?: string) => void;
}

type VirtualItemType = 
  | { type: 'page-header', isFirstInSection?: boolean, isLastInSection?: boolean, depth?: number }
  | { type: 'gym-active-header', currentSplit: GymRoutineSplit, activeGymSectionId: string | null, isFirstInSection?: boolean, isLastInSection?: boolean, depth?: number }
  | { type: 'board', isFirstInSection?: boolean, isLastInSection?: boolean, depth?: number }
  | { type: 'gym-other-routines', isFirstInSection?: boolean, isLastInSection?: boolean, depth?: number }
  | {
      type: 'header',
      title: string,
      titleIcon?: ReactNode,
      category: string,
      color: string,
      sectionId?: string,
      /** Destino virtual de drop cuando no hay sectionId persistido (p. ej. secciones dinámicas de frecuencia, listas en vistas globales). */
      dropTarget?: string,
      depth: number,
      isFirstInSection?: boolean,
      isLastInSection?: boolean,
      periodicity?: PeriodicityType | null,
      routineCounts?: { full: number; only: number } | null,
      routineDurations?: { only: TasksDurationSummary; full: TasksDurationSummary } | null,
      routineParts?: RoutinePart[] | null,
      routineMode?: 'full_routine' | 'only_section',
      sessionDates?: Set<string>,
      sectionTaskIds?: string[],
      /** Pendientes de esta cabecera (con las incluidas ya mezcladas, si '+ Diarias' está activo). */
      pendingCount?: number,
      totalCount?: number,
      /** Periodo actual ya hecho: lo que se ve debajo es del siguiente. */
      rolledOver?: boolean,
      /** Por eso empieza plegada (mientras no se abra o pliegue a mano). */
      foldedByDefault?: boolean,
      /** En un programa por días: si este día toca hoy, es el siguiente u otro. */
      trainingDay?: TrainingDayStatus
    }
  | { type: 'empty-section', title: string, category: string, color: string, sectionId?: string, depth: number, isFirstInSection?: boolean, isLastInSection?: boolean }
  | { type: 'task', task: TaskItem, depth: number, isFirstInSection?: boolean, isLastInSection?: boolean, referenceDate?: Date, contextPeriodicity?: PeriodicityType | null, sessionDates?: Set<string> };


const getRoomIcon = (key: string): ReactNode => {
  switch (key) {
    case 'cocina': return <UtensilsCrossed size={14} />;
    case 'bano': return <ShowerHead size={14} />;
    case 'habitacion': return <BedDouble size={14} />;
    case 'pasillo': return <DoorOpen size={14} />;
    case 'balcon': return <Flower2 size={14} />;
    case 'general': return <House size={14} />;
    case 'para_empezar': return <Wind size={14} />;
    case 'para_terminar': return <Sparkles size={14} />;
    default: return undefined;
  }
};

const NOOP = () => {};

const SMART_COLORS: Record<string, string> = {
  'smart_today': 'var(--accent-blue)',
  'smart_scheduled': 'var(--accent-red)',
  'smart_all': 'var(--text-secondary)',
  'smart_flagged': 'var(--accent-orange)',
  'smart_completed': 'var(--text-tertiary)',
  'smart_overdue': 'var(--accent-red)',
  'smart_calendar': '#5856d6'
};

export function MainContent({ currentView, onOpenNewTask, onOpenZenMode, onEditTask, onBackToSidebar, onSelectView, isMobile, onStartSequence }: MainContentProps) {
  // Store selectors
  const tasks = useAppStore((state) => state.tasks);
  const allTasksArray = useMemo(() => Object.values(tasks), [tasks]);
  const lists = useAppStore((state) => state.lists);
  const listSections = useAppStore((state) => state.listSections);
  const cycles = useAppStore((state) => state.cycles);
  const updateTask = useAppStore((state) => state.updateTask);
  const reorderTasks = useAppStore((state) => state.reorderTasks);
  const updateList = useAppStore((state) => state.updateList);
  const addListSection = useAppStore((state) => state.addListSection);
  const updateListSection = useAppStore((state) => state.updateListSection);
  const deleteListSection = useAppStore((state) => state.deleteListSection);
  const reorderListSections = useAppStore((state) => state.reorderListSections);
  const duplicateSection = useAppStore((state) => state.duplicateSection);
  const emptySection = useAppStore((state) => state.emptySection);
  const moveSectionTasks = useAppStore((state) => state.moveSectionTasks);
  const setSectionTasksCompleted = useAppStore((state) => state.setSectionTasksCompleted);
  const setSectionTasksSkipped = useAppStore((state) => state.setSectionTasksSkipped);
  const updateCycle = useAppStore((state) => state.updateCycle);
  const deleteCycle = useAppStore((state) => state.deleteCycle);
  const toggleTask = useAppStore((state) => state.toggleTask);
  const customExercises = useAppStore((state) => state.customExercises || []);
  const setListGymViewMode = useAppStore((state) => state.setListGymViewMode);
  const setListEmergencyMode = useAppStore((state) => state.setListEmergencyMode);
  const toggleTaskEssential = useAppStore((state) => state.toggleTaskEssential);
  const getTasksByList = useAppStore((state) => state.getTasksByList);
  const getTasksByCycle = useAppStore((state) => state.getTasksByCycle);
  const temporalDate = useTemporalNavigationStore((state) => state.temporalDate);
  const today = useTemporalNavigationStore((state) => state.today);
  const periodReferenceDate = useMemo(() => temporalDate || new Date(today), [temporalDate, today]);

  // Local state
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  // Las secciones de las listas empiezan plegadas: se ve el resumen (cuántas, cuánto tiempo, cuánto
  // dinero) y se abre lo que interesa. `recordatorios_sections_open` las deja abiertas (preferencia local).
  const [sectionsStartOpen] = useState(() => {
    try { return localStorage.getItem('recordatorios_sections_open') === 'true'; } catch { return false; }
  });
  const [isScrolled, setIsScrolled] = useState(false);
  const [scrollTop, setScrollTop] = useState(0);
  const [isListConfigOpen, setIsListConfigOpen] = useState(false);
  const [isGymRoutineModalOpen, setIsGymRoutineModalOpen] = useState(false);
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [confirmProps, setConfirmProps] = useState<{ title: string; message: string; onConfirm: () => void }>({ title: '', message: '', onConfirm: () => {} });
  // Orden fuera de una lista (vistas inteligentes y de frecuencia). Cada lista guarda el suyo.
  const [sortByState, setSortByState] = useState<TaskSortMode>('manual');
  const [deletedToast, setDeletedToast] = useState<{ id: string; title: string; timeoutId: number } | null>(null);
  const [isEditingCycle, setIsEditingCycle] = useState(false);
  const [cycleEditName, setCycleEditName] = useState('');
  const [showCelebration, setShowCelebration] = useState(false);
  const [sectionMenuId, setSectionMenuId] = useState<string | null>(null);
  const [editingSectionId, setEditingSectionId] = useState<string | null>(null);
  const [editingSectionName, setEditingSectionName] = useState('');
  const [dragOverSectionId, setDragOverSectionId] = useState<string | null>(null);
  const [sectionMenu, setSectionMenu] = useState<SectionMenuState>({ open: false, x: 0, y: 0 });


  useEffect(() => {
    // Misma vía que «Completar» del menú de sección: respeta el periodo y añade la marca al historial.
    const handleCompleteAll = (e: any) => {
      const taskIds: string[] = e.detail?.taskIds || [];
      if (!taskIds.length) return;
      useAppStore.getState().setSectionTasksCompleted(taskIds, true);
      HapticService.notification('success');
    };
    window.addEventListener('complete-all-tasks', handleCompleteAll);
    return () => window.removeEventListener('complete-all-tasks', handleCompleteAll);
  }, []);

  useEffect(() => {
    if (!sectionMenu.open) return;
    const handleClose = () => setSectionMenu({ open: false, x: 0, y: 0 });
    window.addEventListener('close-list-menus', handleClose);
    window.addEventListener('close-context-menus', handleClose);
    return () => {
      window.removeEventListener('close-list-menus', handleClose);
      window.removeEventListener('close-context-menus', handleClose);
    };
  }, [sectionMenu.open]);

  // Creation inline input state

  // Quick long press timer for section options

  // Grace period IDs for recently completed tasks to avoid vanishing instantly
  const [recentlyCompletedIds, setRecentlyCompletedIds] = useState<string[]>([]);

  // Menu state
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  
  // Opciones de inclusión jerárquica para ciclos (Semanales con/sin Diarias, Mensuales con/sin Semanales o Diarias)
  const [cycleInclusion] = useState<{
    weekly: 'only_weekly' | 'include_daily';
    monthly: 'only_monthly' | 'include_weekly' | 'include_all';
    annual: 'only_annual' | 'include_monthly' | 'include_all';
  }>(() => safeGetJSON('cycle_inclusion_pref', {
    weekly: 'only_weekly',
    monthly: 'only_monthly',
    annual: 'only_annual'
  }));

  // Filtro de secciones temporales dentro de listas (ej. Care, Quehaceres)
  const [listSectionFilter, setListSectionFilter] = useState<string>('all');
  // Filtro de franja horaria para vista diaria (Mañana, Tarde, Noche)
  const [dailyTimeFilter, setDailyTimeFilter] = useState<'all' | 'morning' | 'afternoon' | 'night'>('all');
  // Aislamiento contextual de sección (Ocultar el resto / Ver todas)
  const [isolatedSectionKey, setIsolatedSectionKey] = useState<string | null>(null);
  // Modo de rutina cuando una sección periódica está aislada ('full_routine' = acumulativa con anuales/semanales/diarias, 'only_section' = estricta)
  const [isolatedRoutineMode, setIsolatedRoutineMode] = useState<'full_routine' | 'only_section'>('only_section');
  // Modo de rutina por sección individual
  const [sectionRoutineModes, setSectionRoutineModes] = useState<Record<string, 'full_routine' | 'only_section'>>(() =>
    safeGetJSON('section_routine_modes', {})
  );

  const toggleSectionRoutineMode = useCallback((secKey: string, mode: 'full_routine' | 'only_section') => {
    setSectionRoutineModes(prev => {
      const next = { ...prev, [secKey]: mode };
      safeSetJSON('section_routine_modes', next);
      return next;
    });
  }, []);

  // Modo general por ciclo/frecuencia ('only_section' o 'full_routine')
  const [cycleGeneralModes, setCycleGeneralModes] = useState<Record<string, 'only_section' | 'full_routine'>>(() =>
    safeGetJSON('cycle_general_modes', {})
  );

  // Organización visual de la vista de frecuencia: 'sections' (por secciones) o 'mixed' (todas seguidas en orden óptimo)
  const [cycleViewLayout, setCycleViewLayout] = useState<'sections' | 'mixed'>(() =>
    safeGetJSON<string>('cycle_view_layout_pref', 'sections') === 'mixed' ? 'mixed' : 'sections'
  );


  const toggleCycleViewLayout = useCallback((layout?: 'sections' | 'mixed') => {
    setCycleViewLayout(prev => {
      const next = layout ?? (prev === 'sections' ? 'mixed' : 'sections');
      safeSetJSON('cycle_view_layout_pref', next);
      return next;
    });
    HapticService.selection();
  }, []);

  // Por estancias: dentro de cada estancia, separar Diarias / Semanales / Mensuales o mezclarlas.
  // Una sola preferencia para la lista de Limpieza y para las vistas de frecuencia.
  const [roomFreqSplit, setRoomFreqSplit] = useState<boolean>(() => safeGetJSON<boolean>('room_freq_split_pref', false) === true);
  const toggleRoomFreqSplit = useCallback(() => {
    setRoomFreqSplit(prev => { safeSetJSON('room_freq_split_pref', !prev); return !prev; });
    HapticService.selection();
  }, []);

  const handleUndoDelete = useCallback((taskId: string) => {
    if (deletedToast && deletedToast.timeoutId) {
      window.clearTimeout(deletedToast.timeoutId);
    }
    updateTask(taskId, { deleted_at: undefined });
    setDeletedToast(null);
    SoundService.playUncomplete();
    HapticService.selection();
  }, [deletedToast, updateTask]);
  // Vista especial para "Qué he hecho": Por Personas o Línea de Tiempo (Timeline)
  const [lifeLogViewMode, setLifeLogViewMode] = useState<'people' | 'timeline'>('people');
  // Filtro de persona específica en Qué he hecho
  const [selectedPersonFilter, setSelectedPersonFilter] = useState<string | null>(null);
  // Ficha de relación de persona (modal)
  const [selectedPersonForProfile, setSelectedPersonForProfile] = useState<string | null>(null);
  // Resumen del mes IA (modal)
  const [monthlySummaryModal, setMonthlySummaryModal] = useState<{ open: boolean; title: string; text: string; loading: boolean }>({ open: false, title: '', text: '', loading: false });

  const handleOpenMonthlySummary = async () => {
    HapticService.selection();
    const now = new Date();
    const monthNames = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
    const currentMonthName = monthNames[now.getMonth()];
    
    setMonthlySummaryModal({ open: true, title: `Memoria de ${currentMonthName}`, text: '', loading: true });
    
    const allQueHeHecho = allTasksArray.filter((t: any) => !t.deleted_at && (t.categoryId === 'que_he_hecho' || (t as any).category_id === 'que_he_hecho'));
    const thisMonthTasks = allQueHeHecho.filter(t => {
      const d = new Date(t.dueDate || t.created_at);
      return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
    });

    const tasksToSummarize = thisMonthTasks.length > 0 ? thisMonthTasks : allQueHeHecho;
    const summary = await AIService.generateMonthlySummary(tasksToSummarize, currentMonthName);
    setMonthlySummaryModal({ open: true, title: `Memoria de ${currentMonthName}`, text: summary, loading: false });
  };

  // Resetear filtros al cambiar de vista o lista (durante el render: sin un pintado intermedio)
  const [filtersView, setFiltersView] = useState(currentView);
  if (filtersView !== currentView) {
    setFiltersView(currentView);
    setListSectionFilter('all');
    setDailyTimeFilter('all');
    setIsolatedSectionKey(null);
    setIsolatedRoutineMode('full_routine');
    setSelectedPersonFilter(null);
    setCollapsed({});
  }

  // Helper para resolver franja horaria de una tarea
  const resolveTimeOfDay = useCallback((t: TaskItem): 'morning' | 'afternoon' | 'night' => {
    if (t.timeOfDay) return t.timeOfDay;
    if (t.alerts && t.alerts.length > 0) {
      const timeAlert = t.alerts.find(a => a.type === 'at_time' && a.time);
      if (timeAlert && timeAlert.time) {
        const hour = parseInt(timeAlert.time.split(':')[0], 10);
        if (!isNaN(hour)) {
          if (hour >= 6 && hour < 14) return 'morning';
          if (hour >= 14 && hour < 20) return 'afternoon';
          return 'night';
        }
      }
    }
    const text = `${t.title || ''} ${t.description || ''}`.toLowerCase();
    if (/\b(mañana|mañanero|despertar|despertarse|desayun|desayunar|aseo|dientes)\b/i.test(text)) return 'morning';
    if (/\b(tarde|almuerz|almorzar|comida|comer|meriend|merendar|siesta)\b/i.test(text)) return 'afternoon';
    return 'night';
  }, []);

const CORE_CYCLES = [
  { id: 'cycle_day', name: 'Diario', daysValue: 1, isPinned: true, icon: 'sun' },
  { id: 'cycle_week', name: 'Semanal', daysValue: 7, isPinned: true, icon: 'calendar' },
  { id: 'cycle_month', name: 'Mensual', daysValue: 30, isPinned: true, icon: 'moon' },
  { id: 'cycle_year', name: 'Anual', daysValue: 365, isPinned: true, icon: 'globe' },
];

  // Determinar el contexto actual
  // Listas inteligentes propias y etiquetas: reúnen recordatorios de cualquier lista, como las de Apple.
  const customSmartList = lists?.find(l => l.smartFilter && currentView === `list_${l.id}`);
  const viewTag = currentView.startsWith('smart_tag_') ? currentView.slice('smart_tag_'.length) : undefined;
  const viewFilter = useMemo<SmartFilter | undefined>(() => (viewTag ? { tags: [viewTag] } : customSmartList?.smartFilter), [viewTag, customSmartList?.smartFilter]);
  const isSmartView = currentView.startsWith('smart_') || Boolean(customSmartList);
  const isCalendarView = currentView === 'smart_calendar';
  const isListView = currentView.startsWith('list_') && !customSmartList && !lists?.find(l => l.id === currentView.replace('list_', ''))?.isFolder;
  const isFolderView = currentView.startsWith('folder_') || !!lists?.find(l => l.id === currentView.replace('list_', ''))?.isFolder;
  const currentList = lists?.find((l) => l.id === currentView.replace('list_', '').replace('folder_', ''));
  const isGymList = Boolean(checkIsGymList(currentView, currentList));
  const currentCycle = (cycles || []).find((c) => c.id === currentView) || (CORE_CYCLES.find((c) => c.id === currentView) as any);



  // Elegir otro día vale para hoy: mañana vuelve la rotación (antes se quedaba fijo para siempre).
  const handleSetActiveGymDay = useCallback((sectionId: string) => {
    if (!currentList) return;
    updateList(currentList.id, { activeGymDaySectionId: sectionId, activeGymDaySetAt: Date.now() });
    HapticService.selection();
  }, [currentList, updateList]);
  const handleResetGymDay = useCallback(() => {
    if (!currentList) return;
    updateList(currentList.id, { activeGymDaySectionId: undefined, activeGymDaySetAt: undefined });
    HapticService.selection();
  }, [currentList, updateList]);
  const gymDayOverride = currentList?.activeGymDaySectionId && currentList.activeGymDaySetAt
    && new Date(currentList.activeGymDaySetAt).toDateString() === periodReferenceDate.toDateString()
    ? currentList.activeGymDaySectionId : undefined;

  const resolvedListModule = useMemo(
    () => listDomainRegistry.resolve(currentList?.id || currentView, currentList),
    [currentList, currentView]
  );
  const [emergencyPromptBump, setEmergencyPromptBump] = useState(0);
  const [dismissedEmergencyKey, setDismissedEmergencyKey] = useState<string | null>(null);
  const emergencyNow = getEffectiveEvaluationNow();
  const currentMonthKey = `${emergencyNow.getFullYear()}-${String(emergencyNow.getMonth() + 1).padStart(2, '0')}`;
  const isEmergencyActive = Boolean(
    currentList &&
    !currentList.isFolder &&
    currentList.emergencyModeActive &&
    currentList.emergencyModeMonth === currentMonthKey
  );
  const emergencyEval = useMemo(() => {
    if (!currentList || currentList.isFolder) return null;
    const nowEval = getEffectiveEvaluationNow();
    const mKey = `${nowEval.getFullYear()}-${String(nowEval.getMonth() + 1).padStart(2, '0')}`;
    return evaluateEmergencyMotivation({
      listId: currentList.id,
      listName: currentList.name,
      tasks: allTasksArray,
      listSections,
      lists,
      cycles,
      now: nowEval,
      promptState: readEmergencyPromptState(currentList.id, mKey),
      emergencyActive: isEmergencyActive,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentList, allTasksArray, listSections, lists, cycles, isEmergencyActive, emergencyPromptBump]);

  const supportsEmergencyMode = Boolean(
    currentList &&
    !currentList.isFolder &&
    emergencyEval &&
    emergencyEval.monthlyTasks.length > 0 &&
    (resolvedListModule.capabilities.emergencyPlan || emergencyEval.monthlyTasks.length > 0)
  );
  const activeEmergencyTaskIds = useMemo(
    () => (isEmergencyActive && emergencyEval ? new Set(emergencyEval.essentialTasks.map((t) => t.id)) : null),
    [isEmergencyActive, emergencyEval]
  );
  const [isDailyGreetingOpen, setIsDailyGreetingOpen] = useState(
    () => typeof document !== 'undefined' && document.documentElement.dataset.greetingOpen === 'true'
  );
  useEffect(() => {
    const onGreetingState = (event: Event) => {
      const open = Boolean((event as CustomEvent<{ open?: boolean }>).detail?.open);
      setIsDailyGreetingOpen(open);
    };
    window.addEventListener('daily-greeting-state', onGreetingState);
    return () => window.removeEventListener('daily-greeting-state', onGreetingState);
  }, []);

  const emergencyModalKey = currentList && emergencyEval
    ? `${currentList.id}:${emergencyEval.monthKey}:s${emergencyEval.stage}`
    : null;
  const isEmergencyModalOpen = Boolean(
    !isDailyGreetingOpen &&
    !insideHelen &&
    emergencyEval &&
    emergencyEval.shouldShowPopup &&
    !isEmergencyActive &&
    emergencyModalKey &&
    dismissedEmergencyKey !== emergencyModalKey
  );

  useEffect(() => {
    if (!currentList || !emergencyEval || emergencyEval.stage < 1 || isEmergencyActive) return;
    NotificationService.getInstance().checkAndSendEmergencyNotification(
      currentList.id,
      currentList.name,
      emergencyEval.monthKey,
      emergencyEval.stage,
      emergencyEval.daysLeftInMonth,
      emergencyEval.pendingMonthly.length
    );
  }, [currentList, emergencyEval, isEmergencyActive]);

  // Cada lista recuerda su orden (como en Recordatorios de Apple). Limpieza empieza en «Orden de
  // limpieza» porque mezcla frecuencias y el orden útil es el del trabajo, no el de creación.
  const defaultSortForList = useCallback((listId?: string | null): TaskSortMode => {
    const list = listId ? lists?.find(l => l.id === listId) : undefined;
    if (list?.sortMode) return list.sortMode;
    return isLimpiezaList(listId || undefined, list) ? 'routine' : 'manual';
  }, [lists]);
  const sortBy: TaskSortMode = currentList && !currentList.isFolder ? defaultSortForList(currentList.id) : sortByState;
  const setSortBy = useCallback((mode: TaskSortMode) => {
    if (currentList && !currentList.isFolder) {
      if (currentList.sortMode !== mode) updateList(currentList.id, { sortMode: mode });
    } else {
      setSortByState(mode);
    }
  }, [currentList, updateList]);

  // Vistas de frecuencia (Semanal, Mensual, Anual): un único modo para toda la vista, el del
  // interruptor «Incluir…» bajo el título. Filtro, cabeceras y árbol de secciones lo usan igual.
  const cycleViewMode: 'only_section' | 'full_routine' = !currentCycle ? 'only_section' : (
    cycleGeneralModes[currentCycle.id] || (
      currentCycle.id === 'cycle_week' && cycleInclusion.weekly === 'include_daily' ? 'full_routine' :
      currentCycle.id === 'cycle_month' && cycleInclusion.monthly !== 'only_monthly' ? 'full_routine' :
      currentCycle.id === 'cycle_year' && cycleInclusion.annual !== 'only_annual' ? 'full_routine' :
      'only_section'
    )
  );

  const viewRoutineSessionDates = useMemo(() => currentCycle && cycleViewMode === 'full_routine'
    ? getRoutineSessionDates(currentCycle.id, tasks, periodReferenceDate, cycles, listSections, lists)
    : undefined, [currentCycle, cycleViewMode, tasks, periodReferenceDate, cycles, listSections, lists]);

  const toggleCycleGeneralMode = useCallback((mode: 'only_section' | 'full_routine') => {
    if (!currentCycle) return;
    setCycleGeneralModes(prev => {
      const next = { ...prev, [currentCycle.id]: mode };
      safeSetJSON('cycle_general_modes', next);
      return next;
    });
  }, [currentCycle]);

  // Si estamos en un ciclo que ya no existe (por ejemplo, eliminado recientemente), redirigir
  useEffect(() => {
    if (currentView.startsWith('cycle_')) {
      const coreIds = ['cycle_day', 'cycle_week', 'cycle_month', 'cycle_year'];
      const exists = coreIds.includes(currentView) || (cycles || []).some(c => c.id === currentView && !c.deleted_at);
      if (!exists) {
        onSelectView?.('smart_today');
      }
    }
  }, [currentView, cycles, onSelectView]);

  // Manejo de mostrar completados por lista
  const [showCompleted, setShowCompleted] = useState<boolean>(false);
  // En Propósitos lo cumplido es justo lo que se quiere ver al hacer balance: visible salvo que se oculte a mano.
  const resolvedShowCompleted = currentList?.showCompleted ?? (isGoalsList(currentView, currentList) || showCompleted);

  const toggleShowCompleted = () => {
    HapticService.selection();
    if (currentList) {
      updateList(currentList.id, { showCompleted: !resolvedShowCompleted });
    } else {
      setShowCompleted(!showCompleted);
    }
  };

  // Manejo de mostrar descansos intermedios en listas de gimnasio / rutinas
  const [showRest, setShowRest] = useState<boolean>(false);
  // En Gimnasio los descansos entre ejercicios se ven por defecto (se pueden ocultar desde «···»).
  const resolvedShowRest = currentList?.showRestPeriods ?? showRest;

  const toggleShowRest = () => {
    HapticService.selection();
    if (currentList) {
      updateList(currentList.id, { showRestPeriods: !resolvedShowRest });
    } else {
      setShowRest(!showRest);
    }
  };

  // Selección múltiple de recordatorios para acciones en lote (mover sección, anidar, etc.)
  const [selectedTaskIds, setSelectedTaskIds] = useState<Set<string>>(new Set());
  const [isExplicitSelectionMode, setIsExplicitSelectionMode] = useState(false);

  useEffect(() => {
    const handleEnterSelection = () => setIsExplicitSelectionMode(true);
    window.addEventListener('enter-selection-mode', handleEnterSelection);
    return () => window.removeEventListener('enter-selection-mode', handleEnterSelection);
  }, []);

  const [prevView, setPrevView] = useState(currentView);
  if (prevView !== currentView) {
    setPrevView(currentView);
    if (selectedTaskIds.size > 0 || isExplicitSelectionMode) {
      setSelectedTaskIds(new Set());
      setIsExplicitSelectionMode(false);
    }
  }

  const handleToggleSelectTask = useCallback((taskId: string) => {
    setSelectedTaskIds(prev => {
      const next = new Set(prev);
      if (next.has(taskId)) {
        next.delete(taskId);
      } else {
        next.add(taskId);
      }
      return next;
    });
  }, []);

  // Conteo de tareas para el conmutador nativo [Solo (X) | Todas (Y)] por sección en vistas de ciclos/frecuencias
  const cycleRoutineCounts = useMemo(() => {
    if (!currentCycle || currentCycle.id === 'cycle_day') return {};
    const counts: Record<string, { only: number; full: number }> = {};
    const allTasks = Object.values(tasks);
    const validCycles = cycles.filter(c => c.daysValue <= currentCycle.daysValue).map(c => c.id);
    const sessionDates = getRoutineSessionDates(currentCycle.id, allTasks, periodReferenceDate, cycles, listSections, lists);

    allTasks.forEach(t => {
      if (t.deleted_at) return;
      if (t.categoryId === 'primeros_pasos') return;
      const isDone = isCompletedInCurrentPeriod(t, cycles, listSections, lists, periodReferenceDate, sessionDates);
      if (!resolvedShowCompleted && isDone && !recentlyCompletedIds.includes(t.id)) return;

      const effCycle = getEffectiveCycleId(t, listSections, lists);
      if (!effCycle || !validCycles.includes(effCycle)) return;

      const catId = t.categoryId || (t as any).category_id || 'inbox';
      if (!counts[catId]) {
        counts[catId] = { only: 0, full: 0 };
      }
      counts[catId].full++;
      if (effCycle === currentCycle.id) {
        counts[catId].only++;
      }
    });

    return counts;
  }, [currentCycle, tasks, cycles, listSections, lists, resolvedShowCompleted, recentlyCompletedIds, periodReferenceDate]);

  // Helper de ordenamiento: delega en la única función de orden de la app (ver sectionRoutine.ts)
  // para que el criterio sea siempre el mismo, se mezclen o no periodicidades distintas.
  const sortTaskList = useCallback((taskList: TaskItem[]): TaskItem[] => {
    return sortTasksByUserPreference(taskList, sortBy);
  }, [sortBy]);

  // Funciones auxiliares para Smart Lists (memoized)
  const getTasksForSmartView = useCallback((includeCompleted = false, temporarilyShowIds: string[] = []) => {
    const allTasks = Object.values(tasks).filter(t => !t.deleted_at);
    const validTasks = includeCompleted 
      ? allTasks 
      : allTasks.filter(t => !isTaskCompleted(t) || temporarilyShowIds.includes(t.id));
    let filteredTasks: TaskItem[] = [];

    switch (currentView) {
      case 'smart_primeros_pasos':
        filteredTasks = validTasks.filter(t => t.categoryId === 'primeros_pasos');
        break;
      case 'smart_today': {
        const targetDate = periodReferenceDate;
        const todayStr = targetDate.toDateString();
        filteredTasks = validTasks.filter(t => {
          if (!t.dueDate) return false;
          const d = new Date(t.dueDate);
          return !isNaN(d.getTime()) && d.toDateString() === todayStr;
        });
        break;
      }
      case 'smart_scheduled':
        filteredTasks = validTasks.filter(t => {
          if (!t.dueDate) return false;
          const d = new Date(t.dueDate);
          return !isNaN(d.getTime()) && d > new Date();
        });
        break;
      case 'smart_all':
        filteredTasks = withoutUnusedRoutines(validTasks, lists, listSections);
        break;
      case 'smart_flagged':
        filteredTasks = validTasks.filter(t => Boolean(t.flagged || (t.priority && t.priority !== 'none')));
        break;
      case 'smart_completed':
        filteredTasks = allTasks.filter(t => isTaskCompleted(t)); // always completed
        break;
      case 'smart_overdue': {
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        filteredTasks = validTasks.filter(t => {
          if (!t.dueDate) return false;
          const d = new Date(t.dueDate);
          d.setHours(0, 0, 0, 0);
          return !isNaN(d.getTime()) && d < today;
        });
        break;
      }
      default:
        if (viewFilter) filteredTasks = validTasks.filter(t => matchesSmartFilter(t, viewFilter));
    }

    const tasksToInclude = new Map<string, TaskItem>();
    filteredTasks.forEach((t: any) => {
      tasksToInclude.set(t.id, t);
      let current = t;
      while (current.parentId) {
        const parent = tasks[current.parentId];
        if (!parent || parent.deleted_at) break;
        if (!tasksToInclude.has(parent.id)) {
          tasksToInclude.set(parent.id, parent);
        }
        current = parent;
      }
    });

    const grouped: Record<string, TaskItem[]> = {};
    Array.from(tasksToInclude.values()).forEach(task => {
      let catId = task.categoryId || (task as any).category_id;
      if (!catId) {
        catId = (currentView === 'smart_primeros_pasos') ? 'primeros_pasos' : 'inbox';
      }
      if (!grouped[catId]) grouped[catId] = [];
      grouped[catId].push(task);
    });
    return grouped;
  }, [currentView, tasks, periodReferenceDate, viewFilter, lists, listSections]);

  const groupedTasks = useTaskGrouping({
    currentView, isFolderView, isSmartView, isListView, getTasksForSmartView, getTasksByList, 
    getTasksByCycle, tasks, resolvedShowCompleted: true, recentlyCompletedIds, lists, listSections, cycles, 
    currentCycle, cycleViewMode, listSectionFilter, dailyTimeFilter, resolveTimeOfDay, currentList, 
    sortTaskList, lifeLogViewMode, selectedPersonFilter, extractPeopleFromText,
    referenceDate: periodReferenceDate
  });

    
  const smartTasks = useMemo(
    () => (currentView === 'cycle_day' ? smartSortTasks(tasks, cycles, recentlyCompletedIds) : []),
    [currentView, tasks, cycles, recentlyCompletedIds]
  );

  // Conteos precalculados: las tarjetas no recorren todo el almacén para contar subtareas.
  const childCountByTaskId = useMemo(() => {
    const counts = new Map<string, number>();
    for (const t of Object.values(tasks)) {
      if (t.parentId && !t.deleted_at) counts.set(t.parentId, (counts.get(t.parentId) || 0) + 1);
    }
    return counts;
  }, [tasks]);


  const flashbackMemories = useMemo(() => 
    isQueHeHechoList(currentView, currentList) ? findFlashbackMemories(allTasksArray) : [], 
    [currentView, currentList, allTasksArray]
  );

  // Auto-inicializar secciones de Caducidades para cualquier lista que sea de caducidades
  useEffect(() => {
    if (currentList && isCaducidadesList(currentList.id, currentList)) {
      ensureCaducidadesSections(currentList.id, listSections, addListSection);
    }
  }, [currentList, listSections, addListSection]);

  const caducidadesStats = useMemo(() => {
    if (!isCaducidadesList(currentView, currentList)) return null;
    const targetCatId = currentList?.id || 'caducidades';
    const allCaducidades = Object.values(tasks).filter((t: any) => 
      !t.deleted_at && (
        t.categoryId === targetCatId || 
        (t as any).category_id === targetCatId || 
        t.categoryId === 'caducidades' ||
        isCaducidadesList(t.categoryId)
      )
    );
    const cards = allCaducidades.filter((t: any) => 
      t.expirationType === 'card' || 
      t.sectionId === 'sec_tarjetas' || 
      t.sectionId?.includes('tarjeta') ||
      /tarjeta|banco|dni|carnet|pasaporte/i.test(t.title)
    );
    const subs = allCaducidades.filter((t: any) => 
      t.expirationType === 'subscription' || 
      t.sectionId === 'sec_suscripciones' || 
      t.sectionId?.includes('suscrip') ||
      /suscrip|netflix|spotify|gimnasio|cloud|hosting/i.test(t.title)
    );
    let criticalCount = 0;
    allCaducidades.forEach((t: any) => {
      if (t.dueDate && !isTaskCompleted(t)) {
        const status = calculateExpirationStatus(t.dueDate);
        if (status && (status.status === 'expired' || status.status === 'imminent')) {
          criticalCount++;
        }
      }
    });
    const subCosts = calculateSubscriptionCosts(allCaducidades);
    return {
      total: allCaducidades.length,
      cards: cards.length,
      subs: subs.length,
      critical: criticalCount,
      subCosts
    };
  }, [currentView, currentList, tasks]);

  const totalCompletedInCurrentView = useMemo(() => {
    const all = Object.values(tasks).filter(t => !t.deleted_at && isTaskCompleted(t));
    if (isSmartView) {
      if (currentView === 'smart_completed') return all.length;
      return 0;
    }
    if (isFolderView) {
      const folderId = currentView.replace('folder_', '').replace('list_', '');
      const descendantListIds = new Set<string>();
      const findDescendants = (parentId: string) => {
        lists?.forEach(l => {
          if (l.parentId === parentId) {
            descendantListIds.add(l.id);
            findDescendants(l.id);
          }
        });
      };
      findDescendants(folderId);
      return all.filter(t => {
        const catId = t.categoryId || (t as any).category_id;
        return catId && descendantListIds.has(catId);
      }).length;
    }
    if (isListView) {
      const targetCat = currentView.replace('list_', '');
      return all.filter(t => {
        const catId = t.categoryId || (t as any).category_id;
        return targetCat === 'inbox' ? (catId === 'inbox' || !catId) : catId === targetCat;
      }).length;
    }
    if (currentCycle) {
      return all.filter(t => t.cycle_id === currentCycle.id).length;
    }
    return 0;
  }, [tasks, currentView, isSmartView, isFolderView, isListView, lists, currentCycle]);

  // Handlers
  const [pendingWeightPrompt, setPendingWeightPrompt] = useState<{
    task: TaskItem;
    forceReverse?: boolean;
    customTimestamp?: number | Date;
  } | null>(null);

  const executeToggleTask = useCallback(async (taskId: string, forceReverse?: boolean, customTimestamp?: number | Date) => {
    const task = tasks[taskId];
    if (task) {
      

      const isTargetTask = Boolean(task.targetCount && task.targetCount > 1);
      const targetCount = task.targetCount || 1;
      const refDate = customTimestamp !== undefined
        ? (typeof customTimestamp === 'number' ? new Date(customTimestamp) : customTimestamp)
        : (temporalDate ? new Date(temporalDate) : new Date());
      const effCycle = getEffectiveCycleId(task, listSections, lists);
      const currentCount = effCycle && !matchesPeriod(task.updated_at ? [task.updated_at] : [], effCycle, refDate, cycles) ? 0 : (task.currentCount || 0);
      const isDone = effCycle
        ? isCompletedInCurrentPeriod(task, cycles, listSections, lists, refDate)
        : isTaskCompleted(task);

      let willBeCompleted = false;
      if (forceReverse) {
        willBeCompleted = false;
      } else if (isDone) {
        willBeCompleted = false;
      } else if (isTargetTask) {
        willBeCompleted = (currentCount + 1 >= targetCount);
      } else {
        willBeCompleted = true;
      }

      if (willBeCompleted) {
        // Incluir también los descendientes en el período de gracia para que no desaparezcan de golpe
        const childIds: string[] = [];
        const queue = [taskId];
        while (queue.length > 0) {
          const pid = queue.shift()!;
          Object.values(tasks).forEach(t => {
            if (t.parentId === pid && !t.deleted_at) {
              childIds.push(t.id);
              queue.push(t.id);
            }
          });
        }
        const idsToGrace = [taskId, ...childIds];
        setRecentlyCompletedIds(prev => Array.from(new Set([...prev, ...idsToGrace])));
        setTimeout(() => {
          setRecentlyCompletedIds(prev => prev.filter(x => !idsToGrace.includes(x)));
        }, 3000);

        const completedTitle = task.activeSubstitution?.substitutedTitle || task.title;
        showUndoToast(
          completedTitle ? `«${completedTitle}» completado` : 'Recordatorio completado',
          () => {
            toggleTask(taskId, true, refDate.getTime());
            SoundService.playUncomplete();
            HapticService.selection();
          }
        );

        const remainingActive = Object.values(tasks).filter((t: any) => !t.deleted_at && !isTaskCompleted(t)).length;
        if (remainingActive === 1) {
          setShowCelebration(true);
          SoundService.playComplete();
          HapticService.notification('success');
          setTimeout(() => setShowCelebration(false), 3500);
        } else {
          SoundService.playComplete();
          HapticService.notification('success');
        }
      } else {
        SoundService.playUncomplete();
        HapticService.selection();
        // Si se destacha un hijo, retirar tanto al hijo como a sus ancestros del grace period
        const idsToRemove = new Set<string>([taskId]);
        if (task.parentId) idsToRemove.add(task.parentId);
        setRecentlyCompletedIds(prev => prev.filter(x => !idsToRemove.has(x)));
      }
    }
    const refTimestamp = customTimestamp !== undefined
      ? (typeof customTimestamp === 'number' ? customTimestamp : customTimestamp.getTime())
      : (temporalDate ? new Date(temporalDate).getTime() : undefined);
    toggleTask(taskId, forceReverse, refTimestamp);
  }, [tasks, cycles, lists, listSections, toggleTask, temporalDate]);

  const handleToggleTask = useCallback((taskId: string, forceReverse?: boolean, customTimestamp?: number | Date) => {
    const task = tasks[taskId];
    if (!task) return;

    const effCycle = getEffectiveCycleId(task, listSections, lists);
    const refDate = customTimestamp !== undefined
      ? (typeof customTimestamp === 'number' ? new Date(customTimestamp) : customTimestamp)
      : (temporalDate ? new Date(temporalDate) : new Date());
    const isDone = effCycle
      ? isCompletedInCurrentPeriod(task, cycles, listSections, lists, refDate)
      : isTaskCompleted(task);
    const willBeCompleted = forceReverse !== undefined ? !forceReverse : !isDone;

    const list = lists.find(l => l.id === task.categoryId);
    if (willBeCompleted && shouldPromptWeight(task, list?.name)) {
      setPendingWeightPrompt({ task, forceReverse, customTimestamp });
      return;
    }

    executeToggleTask(taskId, forceReverse, customTimestamp);
  }, [tasks, lists, listSections, cycles, temporalDate, executeToggleTask]);

  const handleConfirmWeight = useCallback((weightKg: number, reps?: number) => {
    if (!pendingWeightPrompt) return;
    const { task, forceReverse, customTimestamp } = pendingWeightPrompt;
    const existingLogs = task.weightLogs ? [...task.weightLogs] : [];
    existingLogs.push({
      set: existingLogs.length + 1,
      weightKg,
      reps: reps || task.targetCount || 10,
      date: new Date().toISOString()
    });
    updateTask(task.id, { weightLogs: existingLogs });
    setPendingWeightPrompt(null);
    executeToggleTask(task.id, forceReverse, customTimestamp);
  }, [pendingWeightPrompt, updateTask, executeToggleTask]);

  const handleSkipWeight = useCallback(() => {
    if (!pendingWeightPrompt) return;
    const { task, forceReverse, customTimestamp } = pendingWeightPrompt;
    setPendingWeightPrompt(null);
    executeToggleTask(task.id, forceReverse, customTimestamp);
  }, [pendingWeightPrompt, executeToggleTask]);

  const handleCancelWeight = useCallback(() => {
    setPendingWeightPrompt(null);
  }, []);

  const handleDeleteTask = useCallback((taskId: string) => {
    const task = tasks[taskId];
    if (!task) return;

    HapticService.selection();
    updateTask(taskId, { deleted_at: new Date().toISOString() });
    // Un recordatorio que se quedó en blanco (Intro y luego nada) se descarta sin avisar:
    // no hay nada que recuperar y el aviso «eliminado» solo confunde.
    if (!(task.title || '').trim()) return;

    const timeoutId = window.setTimeout(() => {
      setDeletedToast(null);
    }, 6000);

    setDeletedToast({ id: taskId, title: task.title, timeoutId });
  }, [tasks, updateTask]);

  const isCatCollapsed = useCallback((category: string) => {
    if (collapsed[category] !== undefined) {
      return Boolean(collapsed[category]);
    }
    // Subtareas y tareas incluidas de otras frecuencias empiezan desplegadas
    // En la compra por pasillos hay que ver los productos, no los pasillos.
    if (category.startsWith('task_') || category.startsWith('aisle_') || category.startsWith('incluidas_') || category.includes('__freq_')) {
      return false;
    }
    // En Qué he hecho (bitácora de vida), las personas y meses se muestran abiertos
    if (isQueHeHechoList(currentView, currentList)) {
      return false;
    }
    // En vistas inteligentes (Hoy, Todos, Programados, etc.), las agrupaciones por lista empiezan abiertas
    if (isSmartView) {
      return false;
    }
    // La sección que se está mirando sola (enfocada) se ve abierta.
    if (category === isolatedSectionKey) {
      return false;
    }
    // Las secciones empiezan plegadas (descubrir poco a poco); abrir o plegar se recuerda por sección.
    return !sectionsStartOpen;
  }, [collapsed, currentView, currentList, isSmartView, isolatedSectionKey, sectionsStartOpen]);

  // `shownCollapsed`: lo que enseña la cabecera, si lo sabe (una sección con el periodo hecho
  // empieza plegada aunque por defecto las secciones estén abiertas).
  const toggleCategory = useCallback((category: string, shownCollapsed?: boolean) => {
    HapticService.selection();
    setCollapsed(prev => {
      const isCurrentlyCollapsed = prev[category] !== undefined
        ? Boolean(prev[category])
        : shownCollapsed ?? isCatCollapsed(category);
      return {
        ...prev,
        [category]: !isCurrentlyCollapsed
      };
    });
  }, [isCatCollapsed]);

  const handleAddSection = useCallback((parentId?: string) => {
    if (!currentList) return;
    const { addListSection: storeAddSection } = useAppStore.getState();
    const existing = (listSections || []).filter(s => s.listId === currentList.id);
    const newSecId = `sec_${Date.now()}`;
    storeAddSection({
      id: newSecId,
      listId: currentList.id,
      name: 'Nueva sección',
      parentId,
      order: existing.length
    });
    // Una sección nueva se ve abierta (aunque por defecto empiecen plegadas) para empezar a llenarla.
    setCollapsed(prev => ({ ...prev, [`section_${newSecId}`]: false }));
    setEditingSectionId(newSecId);
    setEditingSectionName('Nueva sección');
  }, [currentList, listSections]);

  const startEditingSection = useCallback((e: any, id: string, name: string) => {
    e.stopPropagation();
    setEditingSectionId(id);
    setEditingSectionName(name);
  }, []);

  const saveSectionName = useCallback((e?: any, id?: string) => {
    if (e && e.preventDefault) e.preventDefault();
    const targetId = id || editingSectionId;
    if (targetId && editingSectionName.trim()) {
      updateListSection(targetId, editingSectionName.trim());
    }
    setEditingSectionId(null);
    setEditingSectionName('');
  }, [editingSectionId, editingSectionName, updateListSection]);

  const updateTaskSection = useCallback((taskId: string, sectionIdOrVirtual: string) => {
    const store = useAppStore.getState();
    const task = store.tasks[taskId];
    if (!task) return;
    const virtual = decodeVirtualDropTarget(sectionIdOrVirtual);
    if (virtual) {
      store.moveTaskToDestination(taskId, { sectionId: sectionIdOrVirtual });
    } else {
      const targetSec = (store.listSections || []).find(s => s.id === sectionIdOrVirtual);
      const targetListId = targetSec?.listId || (currentList ? currentList.id : undefined);
      store.moveTaskToDestination(taskId, {
        sectionId: sectionIdOrVirtual,
        ...(targetListId ? { listId: targetListId } : {}),
      });
    }
    setDragOverSectionId(null);
    HapticService.selection();
  }, [currentList]);

  const handleRenameSectionMenu = useCallback(() => {
    if (sectionMenu.sectionId && sectionMenu.sectionName) {
      setEditingSectionId(sectionMenu.sectionId);
      setEditingSectionName(sectionMenu.sectionName);
      setSectionMenu({ open: false, x: 0, y: 0 });
    }
  }, [sectionMenu]);

  const handleAddTaskMenu = useCallback(() => {
    if (sectionMenu.sectionId) {
      onOpenNewTask(sectionMenu.sectionId);
      setSectionMenu({ open: false, x: 0, y: 0 });
    }
  }, [sectionMenu, onOpenNewTask]);

  const handleDeleteSectionMenu = useCallback(async () => {
    const sectionId = sectionMenu.sectionId;
    if (!sectionId) return;
    setSectionMenu({ open: false, x: 0, y: 0 });
    const ok = await confirmDialog({
      title: 'Eliminar sección',
      message: 'La sección desaparecerá, pero sus recordatorios se conservarán sin sección.',
      confirmText: 'Eliminar',
    });
    if (!ok) return;
    // Lo que hay que recolocar al deshacer: los recordatorios de la sección y sus subsecciones.
    const st = useAppStore.getState();
    const section = (st.listSections || []).find((s) => s.id === sectionId);
    const taskIds = Object.values(st.tasks).filter((t) => t.sectionId === sectionId && !t.deleted_at).map((t) => t.id);
    const childIds = (st.listSections || []).filter((s) => s.parentId === sectionId && !s.deleted_at).map((s) => s.id);
    deleteListSection(sectionId);
    showUndoToast(`Sección «${section?.name || ''}» eliminada`, () => {
      const s = useAppStore.getState();
      s.restoreListSection(sectionId);
      taskIds.forEach((id) => s.updateTask(id, { sectionId }));
      childIds.forEach((id) => s.updateListSection(id, { parentId: sectionId }));
    });
  }, [sectionMenu, deleteListSection]);

  const handleEmptySectionMenu = useCallback(async () => {
    const st = useAppStore.getState();
    const foundTasks = (sectionMenu.category ? (groupedTasks[sectionMenu.category] || []) : [])
      .concat(sectionMenu.sectionTaskIds && sectionMenu.sectionTaskIds.length > 0
        ? sectionMenu.sectionTaskIds.map(id => st.tasks[id]).filter(Boolean)
        : [])
      .concat(sectionMenu.sectionId
        ? Object.values(st.tasks).filter(t => !t.deleted_at && t.sectionId === sectionMenu.sectionId)
        : []);
    const uniqueTasks = deduplicateTaskList(foundTasks);
    if (uniqueTasks.length === 0) return;
    setSectionMenu({ open: false, x: 0, y: 0 });
    const ok = await confirmDialog({
      title: `¿Vaciar sección «${sectionMenu.sectionName || 'Sección'}»?`,
      message: `Se moverán ${uniqueTasks.length} recordatorios a la papelera. La sección se mantendrá intacta.`,
      confirmText: 'Vaciar sección',
      tone: 'danger',
    });
    if (ok) {
      emptySection(sectionMenu.sectionId || '', uniqueTasks.map(t => t.id));
      const timeoutId = window.setTimeout(() => setDeletedToast(null), 5000);
      setDeletedToast({
        id: sectionMenu.sectionId || 'section',
        title: `Se vació «${sectionMenu.sectionName}» (${uniqueTasks.length} recordatorios)`,
        timeoutId: timeoutId as unknown as number
      });
    }
  }, [sectionMenu, groupedTasks, emptySection]);

  // 1. Flatten Data para Virtualización (QA Performance Optimization)
  // Estancia de Limpieza sin sección guardada (deducida del título): se puede soltar encima, no editar.
  const isVirtualRoomSection = useCallback((sectionId?: string) => Boolean(
    sectionId && (sectionId.startsWith(ROOM_ANY_FREQUENCY_PREFIX) || (sectionId.startsWith('sec_limp_') && !(listSections || []).some(sec => sec.id === sectionId)))
  ), [listSections]);

  // Programa por días (Gimnasio: «Día 1», «Día 2»…): qué día toca hoy y cuál viene después.
  const trainingPlan = useMemo(
    () => (currentList && !currentList.isFolder ? getTrainingDayPlan(currentList.id, listSections, allTasksArray, periodReferenceDate.getTime(), gymDayOverride) : null),
    [currentList, listSections, allTasksArray, periodReferenceDate, gymDayOverride]
  );

  // Días de la rutina para la tarjeta «Hoy»: hecho esta semana, ejercicios y duración.
  const gymHubDays = useMemo<GymHubDay[]>(() => {
    if (!trainingPlan || !currentList) return [];
    const weekStart = getStartOfWeek(periodReferenceDate).getTime();
    return trainingPlan.daySectionIds.map(dayId => {
      const sec = listSections.find(ls => ls.id === dayId);
      const [shortName, ...rest] = (sec?.name || '').split(':');
      const dayTasks = allTasksArray.filter(t => !t.deleted_at && t.categoryId === currentList.id && t.sectionId === dayId);
      const exercises = dayTasks.filter(t => !t.isRest && !t.parentId);
      const doneThisWeek = exercises.length > 0 && exercises.every(t => (t.completionHistory || []).some(ts => Number(ts) >= weekStart));
      // Incluye ejercicios y descansos entre ellos para que la duración sume el entreno completo en todos los días
      const tasksForDuration = dayTasks.filter(t => !t.parentId);
      const duration = calculateTasksDuration(tasksForDuration, listSections, lists, cycles, periodReferenceDate);
      return {
        id: dayId,
        shortName: shortName.trim(),
        focus: rest.join(':').trim(),
        status: trainingPlan.status[dayId],
        doneThisWeek,
        exercises: exercises.length,
        duration: duration.activeMinutes > 0 ? duration.formattedActive : undefined,
      };
    });
  }, [trainingPlan, currentList, listSections, allTasksArray, lists, cycles, periodReferenceDate]);

  const { flattenedData: rawFlattenedData, renderedSectionTasks } = useMemo<{ flattenedData: VirtualItemType[]; renderedSectionTasks: Record<string, TaskItem[]>; }>(() => {
    const flat: VirtualItemType[] = [{ type: 'page-header' }];
    // Tareas que pinta cada cabecera agrupada (habitaciones de Limpieza…), para su precio y su menú.
    const sectionTasksByKey: Record<string, TaskItem[]> = {};

    // Tareas de una estancia: en árbol (subtareas debajo) y, si se pide, separadas por frecuencia.
    const pushTaskTree = (tasks: TaskItem[], depth: number, extra?: Partial<VirtualItemType>) => {
      const inScope = new Set(tasks.map(t => t.id));
      const roots = tasks.filter(t => !t.parentId || !inScope.has(t.parentId));
      const processNode = (task: TaskItem, d: number) => {
        flat.push({ type: 'task', task, depth: d, ...(extra || {}) } as VirtualItemType);
        if (!isCatCollapsed(`task_${task.id}`)) tasks.filter(t => t.parentId === task.id).forEach(c => processNode(c, d + 1));
      };
      roots.forEach(r => processNode(r, depth));
    };
    const FREQ_ORDER = ['day', 'week', 'month', 'year'] as const;
    const FREQ_LABEL: Record<string, string> = { day: 'Diarias', week: 'Semanales', month: 'Mensuales', year: 'Anuales' };
    const pushRoomTasks = (roomTasks: TaskItem[], catKey: string, depth: number, color: string, sectionId?: string, extra?: Partial<VirtualItemType>) => {
      if (roomFreqSplit) {
        const byId = new Map(roomTasks.map(t => [t.id, t]));
        const rootOf = (t: TaskItem) => { let r = t; const seen = new Set<string>(); while (r.parentId && byId.has(r.parentId) && !seen.has(r.parentId)) { seen.add(r.parentId); r = byId.get(r.parentId)!; } return r; };
        const groups = new Map<string, TaskItem[]>();
        roomTasks.forEach(t => {
          const p = getTaskPeriodicity(rootOf(t), listSections, lists) || 'none';
          if (!groups.has(p)) groups.set(p, []);
          groups.get(p)!.push(t);
        });
        if (groups.size > 1) {
          const keys = [...groups.keys()].sort((a, b) => {
            const ia = FREQ_ORDER.indexOf(a as typeof FREQ_ORDER[number]); const ib = FREQ_ORDER.indexOf(b as typeof FREQ_ORDER[number]);
            return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
          });
          keys.forEach(p => {
            const tasks = groups.get(p)!;
            const subKey = `${catKey}__freq_${p}`;
            sectionTasksByKey[subKey] = tasks;
            const pending = tasks.filter(t => !isTaskCompleted(t));
            flat.push({
              type: 'header', title: FREQ_LABEL[p] || 'Otras', category: subKey, color, depth: depth + 1, sectionId,
              sectionTaskIds: pending.map(t => t.id), pendingCount: pending.length, totalCount: tasks.length,
            } as VirtualItemType);
            if (!isCatCollapsed(subKey)) pushTaskTree(tasks, depth + 1, extra);
          });
          return;
        }
      }
      pushTaskTree(roomTasks, depth, extra);
    };
    // Mismo criterio que el recuento de la barra lateral: lo hecho en su periodo no cuenta.
    const countPending = (list: TaskItem[], sessionDates = viewRoutineSessionDates) => {
      const ref = periodReferenceDate;
      return list.filter(t => {
        if (t.isRest) return false;
        const effCycle = getEffectiveCycleId(t, listSections, lists);
        const isDone = effCycle
          ? isCompletedInCurrentPeriod(t, cycles, listSections, lists, ref, sessionDates)
          : isTaskCompleted(t);
        return !isDone;
      }).length;
    };

    const filterTasks = (tasks: TaskItem[], targetRefDate?: Date, keepCompleted = false, sessionDates = viewRoutineSessionDates) => {
      let filtered = tasks;
      if (!resolvedShowCompleted && !keepCompleted) {
        const ref = targetRefDate || periodReferenceDate;
        filtered = tasks.filter(t => {
          const effCycle = getEffectiveCycleId(t, listSections, lists);
          const isDone = effCycle
            ? isCompletedInCurrentPeriod(t, cycles, listSections, lists, ref, sessionDates)
            : isTaskCompleted(t);
          return !isDone || recentlyCompletedIds.includes(t.id);
        });
      }
      if (!resolvedShowRest) {
        filtered = filtered.filter(t => !t.isRest);
      }
      if (activeEmergencyTaskIds) {
        filtered = filtered.filter(t => activeEmergencyTaskIds.has(t.id));
      }
      return filtered;
    };

    // Periodo ya hecho («Octubre hecho»): lo que se ve debajo es del siguiente y no corre prisa, así
    // que la sección empieza plegada hasta que se abra a mano. Antes esas tareas se veían sin más y
    // parecían pendientes de ahora. Si la última se acaba de marcar, espera a que pase su momento de
    // gracia: se ve la marca y después se recoge.
    const startsFolded = (category: string, rolledOver: boolean, sectionTasks: TaskItem[]) =>
      rolledOver && collapsed[category] === undefined && category !== isolatedSectionKey &&
      !sectionTasks.some(t => recentlyCompletedIds.includes(t.id));

    // Categorías (Si estamos en ciclo o carpeta) o Ciclos/Secciones (Si estamos en Lista)
    if (currentView === 'TRASH') {
      const trashTasks = (groupedTasks['Papelera'] || []).sort((a, b) => {
        const dA = a.deleted_at ? new Date(a.deleted_at).getTime() : 0;
        const dB = b.deleted_at ? new Date(b.deleted_at).getTime() : 0;
        return dB - dA;
      });
      trashTasks.forEach((task) => {
        flat.push({ type: 'task', task, depth: 0 });
      });
    } else if (!isListView) {
      Object.entries(groupedTasks).forEach(([categoryOrCycle, categoryTasks]) => {

        let color = '#34c759';
        let headerTitle = categoryOrCycle;
        let headerDepth = 0;

        if (categoryOrCycle === 'primeros_pasos' || categoryOrCycle === 'Guía de inicio' || currentView === 'smart_primeros_pasos') {
          headerTitle = 'Guía de inicio';
          color = '#ff2d55';
        } else if (categoryOrCycle === 'inbox' || categoryOrCycle === 'undefined' || !categoryOrCycle) {
          headerTitle = 'Sin lista';
          color = '#8e8e93';
        } else {
          const catObj = lists?.find(l => l.id === categoryOrCycle);
          if (catObj) { headerTitle = catObj.name; color = catObj.color; }
          else if (categoryOrCycle === 'tod_morning') { headerTitle = 'Mañana'; color = '#FF9500'; }
          else if (categoryOrCycle === 'tod_afternoon') { headerTitle = 'Tarde'; color = '#007AFF'; }
          else if (categoryOrCycle === 'tod_night') { headerTitle = 'Noche'; color = '#5856D6'; }
          else if (categoryOrCycle === 'tod_none') { headerTitle = 'Cualquier momento'; color = '#8e8e93'; }
          else if (isVitalHabitsList(categoryOrCycle)) { headerTitle = 'Hábitos vitales'; color = '#ff2d55'; }
          else { headerTitle = categoryOrCycle === 'Sin Lista' ? 'Sin lista' : categoryOrCycle; color = '#8e8e93'; }
        }

        // Lógica de periodicidad y rutina para cabeceras
        const sectionPeriodicity = currentCycle 
          ? (currentCycle.id.replace('cycle_', '') as PeriodicityType)
          : getSectionPeriodicity(categoryOrCycle, headerTitle, listSections, lists);
        // «Incluir diarias» (o acumuladas): categoryTasks ya trae las de frecuencias más cortas
        // mezcladas (groupedTasks las filtra según cycleViewMode), al mismo nivel, sin subcabecera.
        const rawTasksToRender = categoryTasks; 
        let tasksToRender = filterTasks(rawTasksToRender);
        // Si todas las tareas están completadas (o vacías) y están ocultas, no mostrar cabecera vacía
        if (tasksToRender.length === 0) {
          return;
        }
        let routineCounts = null;
        if (currentCycle && currentCycle.id !== 'cycle_day') {
          const rCounts = cycleRoutineCounts[categoryOrCycle];
          if (rCounts && rCounts.full > rCounts.only) {
            routineCounts = rCounts;
          }
        }
        const sectionRoutineMode = currentCycle ? cycleViewMode : (sectionRoutineModes[categoryOrCycle] || 'only_section');
        sectionTasksByKey[categoryOrCycle] = rawTasksToRender;

        const nonFolderCatObj = lists?.find(l => l.id === categoryOrCycle && !l.isFolder)
          || lists?.find(l => !l.isFolder && l.name === categoryOrCycle);
        const headerDropTarget = categoryOrCycle === 'tod_morning'
          ? encodeVirtualDropTarget({ kind: 'tod', timeOfDay: 'morning' })
          : categoryOrCycle === 'tod_afternoon'
            ? encodeVirtualDropTarget({ kind: 'tod', timeOfDay: 'afternoon' })
            : categoryOrCycle === 'tod_night'
              ? encodeVirtualDropTarget({ kind: 'tod', timeOfDay: 'night' })
              : categoryOrCycle === 'inbox'
                ? encodeVirtualDropTarget({ kind: 'list', listId: 'inbox' })
                : nonFolderCatObj
                  ? encodeVirtualDropTarget({ kind: 'list', listId: nonFolderCatObj.id })
                  : undefined;

        flat.push({ 
          type: 'header', 
          title: headerTitle, 
          titleIcon: undefined, // el nombre («Semanales») ya dice la frecuencia: sin icono de repetición
          category: categoryOrCycle, 
          color, 
          dropTarget: headerDropTarget,
          depth: headerDepth,
          periodicity: sectionPeriodicity,
          // En las vistas de frecuencia manda el interruptor de la vista: sin conmutador por grupo.
          routineCounts: currentCycle ? null : routineCounts,
          routineMode: sectionRoutineMode,
          sectionTaskIds: rawTasksToRender.filter(t => !isTaskCompleted(t)).map(t => t.id),
          pendingCount: countPending(rawTasksToRender), totalCount: rawTasksToRender.length
        });
        
        if (!isCatCollapsed(categoryOrCycle)) {
          const renderSectionTreeForTasks = (tasksInScope: TaskItem[], listId: string, baseDepth: number, parentColor: string) => {
            const sectionsForList = (listSections || []).filter(s => s.listId === listId && !s.deleted_at);

            const listMode = currentCycle ? cycleViewMode : (sectionRoutineModes[listId] || 'only_section');

            const allowedCycleIds = new Set<string>();
            if (currentCycle) {
              if (currentCycle.id === 'cycle_day') {
                allowedCycleIds.add('cycle_day');
                cycles.filter(c => c.daysValue > 0 && c.daysValue <= 3).forEach(c => allowedCycleIds.add(c.id));
              } else if (listMode === 'full_routine') {
                cycles.filter(c => c.daysValue <= currentCycle.daysValue).forEach(c => allowedCycleIds.add(c.id));
              } else {
                allowedCycleIds.add(currentCycle.id);
              }
            }

            // Comprobar si la lista tiene raíces de ciclo periódicas con subsecciones de estancia (ej. Limpieza con Diarias, Semanales -> Cocina, Baño, etc.)
            const periodicRoots = sectionsForList.filter(s => !s.parentId && getPureCyclicPeriodicity(s.name));
            const hasPeriodicChildSections = isLimpiezaList(listId) || periodicRoots.some(pr =>
              sectionsForList.some(s => s.parentId === pr.id ||
                (pr.id.startsWith('sec_limpieza_') && s.parentId === pr.id.replace('sec_limpieza_', 'sec_limp_')) ||
                (pr.id.startsWith('sec_limp_') && s.parentId === pr.id.replace('sec_limp_', 'sec_limpieza_'))
              )
            );

            if (currentCycle && cycleViewLayout === 'mixed') {
              const listSortMode = sortBy === 'manual' ? defaultSortForList(listId) : sortBy;
              const flatMixedTasks = sortTasksForContinuousExecution(deduplicateTaskList(tasksInScope), listSortMode);
              sectionTasksByKey[categoryOrCycle] = flatMixedTasks;

              if (flatMixedTasks.length === 0) {
                flat.push({
                  type: 'empty-section',
                  title: 'Aquí no hay tareas',
                  category: categoryOrCycle,
                  color: parentColor,
                  depth: baseDepth,
                });
              } else {
                const inScope = new Set(flatMixedTasks.map(t => t.id));
                const roots = flatMixedTasks.filter(t => !t.parentId || !inScope.has(t.parentId));
                const processNode = (task: TaskItem, d: number) => {
                  flat.push({ type: 'task', task, depth: d });
                  if (!isCatCollapsed(`task_${task.id}`)) {
                    const children = flatMixedTasks.filter(t => t.parentId === task.id);
                    children.forEach(c => processNode(c, d + 1));
                  }
                };
                roots.forEach(r => processNode(r, baseDepth));
              }
              return;
            }

            if (hasPeriodicChildSections) {
              // UNIFICACIÓN DE ESTANCIAS:
              // En lugar de duplicar secciones de habitación para cada ciclo ("Cocina" en Diarias y "Cocina" en Semanales),
              // unificamos todas las tareas de la estancia en una sola sección coherente ordenada por frecuencia.
              const canonicalRoomInfo = (name: string) => {
                const norm = (name || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
                if (norm.includes('empezar') || norm.includes('start')) return { key: 'para_empezar', name: 'Para empezar', order: -1 };
                if (norm.includes('terminar') || norm.includes('acabar') || norm.includes('end')) return { key: 'para_terminar', name: 'Para terminar', order: 99 };
                if (norm.includes('cocin')) return { key: 'cocina', name: 'Cocina', order: 0 };
                if (norm.includes('ban') || norm.includes('duch') || norm.includes('aseo')) return { key: 'bano', name: 'Baño', order: 1 };
                if (norm.includes('habitaci') || norm.includes('dormitori') || norm.includes('cam') || /(^|_)hab$/.test(norm)) return { key: 'habitacion', name: 'Habitación', order: 2 };
                if (norm.includes('pasill') || norm.includes('entrad') || norm.includes('recibid')) return { key: 'pasillo', name: 'Pasillo / Entrada', order: 3 };
                if (norm.includes('balcon') || norm.includes('terraz')) return { key: 'balcon', name: 'Balcón', order: 4 };
                if (norm.includes('general')) return { key: 'general', name: 'General', order: 5 };
                return { key: norm.replace(/\s+/g, '_') || 'custom', name: name.trim(), order: 10 };
              };

              const roomsMap = new Map<string, { key: string; name: string; order: number; sectionIds: Set<string>; primarySectionId: string }>();

              const defaultRooms = [
                { key: 'para_empezar', name: 'Para empezar', order: -1 },
                { key: 'cocina', name: 'Cocina', order: 0 },
                { key: 'bano', name: 'Baño', order: 1 },
                { key: 'habitacion', name: 'Habitación', order: 2 },
                { key: 'pasillo', name: 'Pasillo / Entrada', order: 3 },
                { key: 'balcon', name: 'Balcón', order: 4 },
                { key: 'para_terminar', name: 'Para terminar', order: 99 },
                { key: 'general', name: 'General', order: 5 },
              ];
              defaultRooms.forEach(dr => {
                roomsMap.set(dr.key, {
                  key: dr.key,
                  name: dr.name,
                  order: dr.order,
                  sectionIds: new Set<string>(),
                  primarySectionId: `sec_limp_semanal_${dr.key}`
                });
              });

              sectionsForList.forEach(s => {
                if (!s.parentId && getPureCyclicPeriodicity(s.name)) return;
                const info = canonicalRoomInfo(s.name);
                if (!roomsMap.has(info.key)) {
                  roomsMap.set(info.key, {
                    key: info.key,
                    name: info.name,
                    order: info.order,
                    sectionIds: new Set<string>(),
                    primarySectionId: s.id
                  });
                }
                const entry = roomsMap.get(info.key)!;
                entry.sectionIds.add(s.id);
                entry.primarySectionId = s.id;
                if (s.id.startsWith('sec_limpieza_')) entry.sectionIds.add(s.id.replace('sec_limpieza_', 'sec_limp_'));
                if (s.id.startsWith('sec_limp_')) entry.sectionIds.add(s.id.replace('sec_limp_', 'sec_limpieza_'));
              });

              const assignedTasksByRoom = new Map<string, TaskItem[]>();
              roomsMap.forEach((_, key) => assignedTasksByRoom.set(key, []));

              for (const task of tasksInScope) {
                // Si la tarea tiene parentId, resolver la estancia a partir de la tarea padre raíz
                let effectiveTask = task;
                const visitedParents = new Set<string>();
                while (effectiveTask.parentId && !visitedParents.has(effectiveTask.parentId)) {
                  visitedParents.add(effectiveTask.parentId);
                  const p = tasksInScope.find(t => t.id === effectiveTask.parentId) || (useAppStore.getState().tasks[effectiveTask.parentId]);
                  if (p) effectiveTask = p;
                  else break;
                }
                const tSec = effectiveTask.sectionId || (effectiveTask as any).section_id;
                let matchedKey: string | null = null;

                if (tSec) {
                  for (const [rKey, room] of roomsMap.entries()) {
                    if (room.sectionIds.has(tSec)) {
                      matchedKey = rKey;
                      break;
                    }
                  }
                }

                if (!matchedKey && isLimpiezaList(listId)) {
                  const roomNameFromTitle = getRoomForCleaningTask(task.title);
                  const info = canonicalRoomInfo(roomNameFromTitle);
                  if (assignedTasksByRoom.has(info.key)) {
                    matchedKey = info.key;
                  }
                }

                if (matchedKey) {
                  assignedTasksByRoom.get(matchedKey)!.push(task);
                } else {
                  if (assignedTasksByRoom.has('general')) {
                    assignedTasksByRoom.get('general')!.push(task);
                  } else {
                    const firstKey = roomsMap.keys().next().value;
                    if (firstKey) assignedTasksByRoom.get(firstKey)!.push(task);
                  }
                }
              }

              // Igual que dentro de la lista: con «Orden de limpieza», lo que no tiene habitación se
              // reparte en «Para empezar» y «Para terminar».
              const listSortMode = defaultSortForList(listId);
              let roomRenders = Array.from(roomsMap.values()).map(r => ({
                key: r.key, name: r.name, order: r.order, primarySectionId: r.primarySectionId,
                tasks: assignedTasksByRoom.get(r.key) || []
              }));
              if (listSortMode === 'routine' && isLimpiezaList(listId)) {
                const general = roomRenders.find(r => r.key === 'general');
                if (general && general.tasks.length > 0) {
                  const { start, end } = splitWholeHouseTasks(deduplicateTaskList(general.tasks));
                  roomRenders = roomRenders.filter(r => r.key !== 'general');
                  const existingStart = roomRenders.find(r => r.key === 'para_empezar');
                  if (existingStart) {
                    existingStart.tasks.push(...start);
                  } else {
                    roomRenders.push({ ...WHOLE_HOUSE_START, order: -1, primarySectionId: general.primarySectionId, tasks: start });
                  }
                  const existingEnd = roomRenders.find(r => r.key === 'para_terminar');
                  if (existingEnd) {
                    existingEnd.tasks.push(...end);
                  } else {
                    roomRenders.push({ ...WHOLE_HOUSE_END, order: 99, primarySectionId: general.primarySectionId, tasks: end });
                  }
                }
              }
              const sortedRooms = roomRenders.sort((a, b) => a.order - b.order);

              sortedRooms.forEach(room => {
                const rawRoomTasks = room.tasks;
                if ((currentCycle || listSortMode === 'routine') && rawRoomTasks.length === 0) {
                  return;
                }

                // Mismo criterio que dentro de la lista: frecuencias intercaladas, no en bloques.
                const roomTasks = sortTasksByUserPreference(deduplicateTaskList(rawRoomTasks), listSortMode);

                const roomCategoryKey = `unified_room_${listId}_${room.key}`;
                sectionTasksByKey[roomCategoryKey] = roomTasks;
                const pendingIds = roomTasks.filter(t => !isTaskCompleted(t)).map(t => t.id);

                flat.push({
                  type: 'header',
                  title: formatSectionTitle(room.name),
                  titleIcon: getRoomIcon(room.key),
                  category: roomCategoryKey,
                  color: parentColor,
                  sectionId: room.primarySectionId,
                  depth: baseDepth,
                  sectionTaskIds: pendingIds
                });

                if (!isCatCollapsed(roomCategoryKey)) {
                  if (roomTasks.length === 0) {
                    flat.push({
                      type: 'empty-section',
                      title: 'Aquí no hay tareas',
                      category: roomCategoryKey,
                      color: parentColor,
                      sectionId: room.primarySectionId,
                      depth: baseDepth
                    });
                  } else {
                    pushRoomTasks(roomTasks, roomCategoryKey, baseDepth, parentColor, room.primarySectionId);
                  }
                }
              });

              return;
            }

            const hasTasksRecursively = (sId: string): boolean => {
              if (tasksInScope.some(t => t.sectionId === sId)) return true;
              return sectionsForList.filter(s => s.parentId === sId).some(child => hasTasksRecursively(child.id));
            };

            // 1. Uncategorized tasks in scope
            const uncategorized = deduplicateTaskList(tasksInScope.filter(t => !t.sectionId || !sectionsForList.some(s => s.id === t.sectionId)));
            if (uncategorized.length > 0) {
              if (currentCycle && cycleViewLayout === 'sections' &&
                (cycleViewMode === 'full_routine' || sectionsForList.some(s => hasTasksRecursively(s.id)))) {
                const uncatByCycle = new Map<string, TaskItem[]>();
                uncategorized.forEach(t => {
                  const eff = getEffectiveCycleId(t, listSections, lists) || t.cycle_id || currentCycle.id;
                  if (!uncatByCycle.has(eff)) uncatByCycle.set(eff, []);
                  uncatByCycle.get(eff)!.push(t);
                });

                const daysByCycle = new Map(cycles.map(cycle => [cycle.id, cycle.daysValue]));
                const orderedGroups = [...uncatByCycle].sort(([a], [b]) =>
                  (daysByCycle.get(a) ?? Infinity) - (daysByCycle.get(b) ?? Infinity)
                );
                orderedGroups.forEach(([cId, cycleTasks]) => {
                  const cycleObj = cycles.find(c => c.id === cId) || (cId === currentCycle.id ? currentCycle : null);
                  const cycleName = cycleObj?.name || (cId === 'cycle_day' ? 'Diarias' : cId === 'cycle_week' ? 'Semanales' : cId === 'cycle_month' ? 'Mensuales' : cId === 'cycle_year' ? 'Anuales' : 'Otras');
                  const cycleColor = (cycleObj && 'color' in cycleObj && cycleObj.color) ? cycleObj.color : (getReservedFrequencyColor(cId) || parentColor);
                  const secKey = `sec_uncat_${listId}_${cId}`;
                  sectionTasksByKey[secKey] = cycleTasks;

                  flat.push({
                    type: 'header',
                    title: formatSectionTitle(cycleName),
                    category: secKey,
                    color: cycleColor,
                    dropTarget: ['day', 'week', 'month', 'year'].includes(cId.replace('cycle_', ''))
                      ? encodeVirtualDropTarget({ kind: 'cycle', listId, period: cId.replace('cycle_', '') as PeriodicityType })
                      : undefined,
                    depth: baseDepth,
                    periodicity: cId.replace('cycle_', '') as PeriodicityType,
                    sectionTaskIds: cycleTasks.filter(t => !isTaskCompleted(t)).map(t => t.id),
                    pendingCount: countPending(cycleTasks),
                    totalCount: cycleTasks.length
                  });

                  if (!isCatCollapsed(secKey)) {
                    const inGroup = new Set(cycleTasks.map(t => t.id));
                    const roots = cycleTasks.filter(t => !t.parentId || !inGroup.has(t.parentId));
                    const processNode = (task: TaskItem, depthLevel: number) => {
                      flat.push({ type: 'task', task, depth: depthLevel });
                      if (!isCatCollapsed(`task_${task.id}`)) {
                        const children = cycleTasks.filter(t => t.parentId === task.id);
                        children.forEach(c => processNode(c, depthLevel + 1));
                      }
                    };
                    roots.forEach(r => processNode(r, baseDepth));
                  }
                });
              } else {
                const inUncat = new Set(uncategorized.map(t => t.id));
                const roots = uncategorized.filter(t => !t.parentId || !inUncat.has(t.parentId));
                const processNode = (task: TaskItem, depthLevel: number) => {
                  flat.push({ type: 'task', task, depth: depthLevel });
                  if (!isCatCollapsed(`task_${task.id}`)) {
                    const children = uncategorized.filter(t => t.parentId === task.id);
                    children.forEach(c => processNode(c, depthLevel + 1));
                  }
                };
                roots.forEach(r => processNode(r, baseDepth));
              }
            }

            // 2. Sections in scope
            const renderSectionBranch = (secId: string, depthLevel: number) => {
              const sec = sectionsForList.find(s => s.id === secId);
              if (!sec) return;

              const hasTasksRecursively = (sId: string): boolean => {
                if (tasksInScope.some(t => t.sectionId === sId)) return true;
                return sectionsForList.filter(s => s.parentId === sId).some(child => hasTasksRecursively(child.id));
              };

              // En vistas de ciclos temporales, ignorar secciones que no tengan tareas en su árbol
              if (currentCycle && !hasTasksRecursively(sec.id)) {
                return;
              }

              // Si es una sección pura de periodicidad (Diarias, Semanales, Mensuales, Anuales):
              // solo omitimos la cabecera si es la ÚNICA sección activa de la lista (para no duplicar "Diario" -> "Diarias").
              // Si la lista tiene otras secciones (ej. Hábitos vitales + Diarias en Quehaceres), mostramos cabecera separada.
              const purePeriodicity = getPureCyclicPeriodicity(sec.name);
              const isMatchingCurrentCycle = Boolean(currentCycle && purePeriodicity === currentCycle.id.replace('cycle_', ''));
              const activeRootSections = sectionsForList.filter(s => !s.parentId && hasTasksRecursively(s.id));
              const isOnlyRootSection = activeRootSections.length <= 1 && !activeRootSections.some(s => !getPureCyclicPeriodicity(s.name));

              const shouldOmitSectionHeader = Boolean(
                currentCycle &&
                purePeriodicity &&
                isMatchingCurrentCycle &&
                isOnlyRootSection &&
                activeRootSections.length <= 1 &&
                cycleViewMode !== 'full_routine'
              );

              if (shouldOmitSectionHeader && purePeriodicity) {
                const cycleOrder: Record<string, number> = { day: 1, week: 2, month: 3, year: 4 };
                const currentCycleRank = currentCycle.id === 'cycle_day' ? 1 : currentCycle.id === 'cycle_week' ? 2 : currentCycle.id === 'cycle_month' ? 3 : 4;
                const secRank = cycleOrder[purePeriodicity] || 1;
                if (secRank > currentCycleRank || !allowedCycleIds.has(`cycle_${purePeriodicity}`)) {
                  return;
                }

                const secTasks = deduplicateTaskList(tasksInScope.filter(t => t.sectionId === secId));
                if (secTasks.length > 0) {
                  const inSec = new Set(secTasks.map(t => t.id));
                  const roots = secTasks.filter(t => !t.parentId || !inSec.has(t.parentId));
                  const processNode = (task: TaskItem, d: number) => {
                    flat.push({ type: 'task', task, depth: d });
                    if (!isCatCollapsed(`task_${task.id}`)) {
                      const children = secTasks.filter(t => t.parentId === task.id);
                      children.forEach(c => processNode(c, d + 1));
                    }
                  };
                  roots.forEach(r => processNode(r, 0));
                }
                const children = sectionsForList
                  .filter(s => s.parentId === sec.id)
                  .sort((a, b) => {
            const isYearA = /^\d{4}$/.test((a.name || '').trim());
            const isYearB = /^\d{4}$/.test((b.name || '').trim());
            if (isYearA && isYearB) {
              return Number(b.name.trim()) - Number(a.name.trim());
            }
            return (a.order ?? 0) - (b.order ?? 0);
          });
                children.forEach(c => renderSectionBranch(c.id, depthLevel));
                return;
              }

              const secTasks = deduplicateTaskList(tasksInScope.filter(t => t.sectionId === secId));
              const secKey = sec.id.startsWith('sec_') || sec.id.startsWith('section_') ? sec.id : `sec_${sec.id}`;
              const secPeriodicity = getSectionPeriodicity(secKey, sec.name, listSections, lists);
              
              // En ciclos temporales, no mostrar secciones cuya periodicidad sea mayor al ciclo activo
              if (currentCycle && secPeriodicity) {
                const cycleOrder: Record<string, number> = { day: 1, week: 2, month: 3, year: 4 };
                const currentCycleRank = currentCycle.id === 'cycle_day' ? 1 : currentCycle.id === 'cycle_week' ? 2 : currentCycle.id === 'cycle_month' ? 3 : 4;
                const secRank = cycleOrder[secPeriodicity] || 1;
                if (secRank > currentCycleRank || !allowedCycleIds.has(`cycle_${secPeriodicity}`)) {
                  return;
                }
              }
              
              flat.push({ 
                type: 'header', 
                title: formatSectionTitle(sec.name), 
                category: secKey, 
                color: parentColor, 
                sectionId: sec.id, 
                depth: depthLevel,
                periodicity: secPeriodicity,
                sectionTaskIds: secTasks.filter(t => !isTaskCompleted(t)).map(t => t.id),
                pendingCount: countPending(secTasks),
                totalCount: secTasks.length
              });
              
              if (!isCatCollapsed(secKey)) {
                if (secTasks.length === 0) {
                  if (!currentCycle) {
                    flat.push({ type: 'empty-section', title: 'Aquí no hay tareas', category: secKey, color: parentColor, sectionId: sec.id, depth: depthLevel });
                  }
                } else {
                  const inSec = new Set(secTasks.map(t => t.id));
                  const roots = secTasks.filter(t => !t.parentId || !inSec.has(t.parentId));
                  const processNode = (task: TaskItem, d: number) => {
                    flat.push({ type: 'task', task, depth: d });
                    if (!isCatCollapsed(`task_${task.id}`)) {
                      const children = secTasks.filter(t => t.parentId === task.id);
                      children.forEach(c => processNode(c, d + 1));
                    }
                  };
                  roots.forEach(r => processNode(r, 0));
                }

                // Child sections
                const children = sectionsForList
                  .filter(s => s.parentId === sec.id)
                  .sort((a, b) => {
            const isYearA = /^\d{4}$/.test((a.name || '').trim());
            const isYearB = /^\d{4}$/.test((b.name || '').trim());
            if (isYearA && isYearB) {
              return Number(b.name.trim()) - Number(a.name.trim());
            }
            return (a.order ?? 0) - (b.order ?? 0);
          });
                children.forEach(c => renderSectionBranch(c.id, depthLevel + 1));
              }
            };

            const rootSections = sectionsForList
              .filter(s => !s.parentId)
              .sort((a, b) => {
            const isYearA = /^\d{4}$/.test((a.name || '').trim());
            const isYearB = /^\d{4}$/.test((b.name || '').trim());
            if (isYearA && isYearB) {
              return Number(b.name.trim()) - Number(a.name.trim());
            }
            return (a.order ?? 0) - (b.order ?? 0);
          });
            rootSections.forEach(r => renderSectionBranch(r.id, baseDepth));
          };

          renderSectionTreeForTasks(tasksToRender, categoryOrCycle, 1, color);
        }
      });
    } else {
      // isListView
      const color = currentList?.color || '#34c759';
      
      if (currentView === 'list_que_he_hecho') {
        const monthNames = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

        Object.entries(groupedTasks).forEach(([groupKey, groupTasks]) => {
          if (isolatedSectionKey && isolatedSectionKey !== groupKey) return;

          let headerTitle = groupKey;
          let headerIcon: ReactNode = undefined;
          if (groupKey.startsWith('persona_')) {
            const pName = groupKey.replace('persona_', '');
            if (groupKey === 'persona_solo') {
              headerTitle = 'Individual / Sin personas';
              headerIcon = <User size={15} />;
            } else {
              headerTitle = pName;
              headerIcon = <Users size={15} />;
            }
          } else if (groupKey.startsWith('timeline_')) {
            const parts = groupKey.replace('timeline_', '').split('_');
            const y = parts[0];
            const m = parseInt(parts[1], 10) - 1;
            headerTitle = `${monthNames[m] || ''} ${y}`;
          }

          flat.push({
            type: 'header',
            title: headerTitle,
            titleIcon: headerIcon,
            category: groupKey,
            color: '#5856D6',
            depth: 0,
            sectionTaskIds: groupTasks.filter(t => !isTaskCompleted(t)).map(t => t.id)
          });

          if (!isCatCollapsed(groupKey)) {
            if (groupTasks.length === 0) {
              flat.push({
                type: 'empty-section',
                title: 'Aquí no hay recuerdos',
                category: groupKey,
                color: '#5856D6',
                depth: 0
              });
            } else {
              const inScope = new Set(groupTasks.map(t => t.id));
              const roots = groupTasks.filter(t => !t.parentId || !inScope.has(t.parentId));
              const processNode = (task: TaskItem, depthLevel: number) => {
                flat.push({ type: 'task', task, depth: depthLevel });
                if (!isCatCollapsed(`task_${task.id}`)) {
                  const children = groupTasks.filter(t => t.parentId === task.id);
                  children.forEach(c => processNode(c, depthLevel + 1));
                }
              };
              roots.forEach(r => processNode(r, 0));
            }
          }
        });
      } else {
        const byAisles = currentList?.groupBy === 'aisles' && isShoppingList(currentView, currentList);

        if (currentList && currentList.layout === 'columns' && !isGymList) {
          flat.push({ type: 'board' });
        } else if (currentList && byAisles) {
          const products = sortTasksByUserPreference(filterTasks(deduplicateTaskList(
            allTasksArray.filter(t => !t.deleted_at && (t.categoryId || (t as any).category_id) === currentList.id)
          )), sortBy);
          const ids = new Set(products.map(t => t.id));
          comprasModule.groupTasksForSpecialMode!(products.filter(t => !t.parentId || !ids.has(t.parentId))).forEach(({ spec, tasks: aisle }) => {
            const key = `aisle_${spec.key}`;
            if (isolatedSectionKey && isolatedSectionKey !== key) return;
            const pending = aisle.filter(t => !isTaskCompleted(t)).map(t => t.id);
            sectionTasksByKey[key] = aisle;
            flat.push({ type: 'header', title: spec.label, category: key, color: spec.color, depth: 0, sectionTaskIds: pending, pendingCount: pending.length, totalCount: aisle.length });
            if (isCatCollapsed(key)) return;
            aisle.forEach(task => {
              flat.push({ type: 'task', task, depth: 0 });
              if (!isCatCollapsed(`task_${task.id}`)) products.filter(t => t.parentId === task.id).forEach(child => flat.push({ type: 'task', task: child, depth: 1 }));
            });
          });
        } else if (isGymList && currentList?.gymViewMode === 'muscle_groups') {
          const allGymRaw = deduplicateTaskList(
            allTasksArray.filter(
              t => !t.deleted_at && !t.isRest && (t.categoryId || (t as any).category_id) === currentList.id
            )
          );
          const filteredGym = filterTasks(allGymRaw);
          const muscleGroups = gimnasioModule.groupTasksForSpecialMode!(
            sortTasksByUserPreference(filteredGym, sortBy),
            { customExercises }
          );
          muscleGroups.forEach(({ spec, tasks: groupTasks }) => {
            const groupKey = `gym_muscle_${spec.key}`;
            if (isolatedSectionKey && isolatedSectionKey !== groupKey) return;
            const pendingIds = groupTasks.filter(t => !isTaskCompleted(t)).map(t => t.id);
            sectionTasksByKey[groupKey] = groupTasks;
            flat.push({
              type: 'header',
              title: spec.label,
              category: groupKey,
              color: spec.color,
              depth: 0,
              sectionTaskIds: pendingIds,
              pendingCount: pendingIds.length,
              totalCount: groupTasks.length,
            });
            if (!isCatCollapsed(groupKey)) {
              groupTasks.forEach((t) => {
                flat.push({ type: 'task', task: t, depth: 0 });
              });
            }
          });
        } else {
        // 1. Uncategorized (no_section)
        if (groupedTasks['no_section'] && groupedTasks['no_section'].length > 0) {
          if (!isolatedSectionKey || isolatedSectionKey === 'no_section') {
            if (!collapsed['no_section']) {
              const uncatTasks = deduplicateTaskList(groupedTasks['no_section']);
              const inScope = new Set(uncatTasks.map(t => t.id));
              const roots = uncatTasks.filter(t => !t.parentId || !inScope.has(t.parentId));
              const processNode = (task: TaskItem, depth: number) => {
                flat.push({ type: 'task', task, depth });
                if (!isCatCollapsed(`task_${task.id}`)) {
                  const children = uncatTasks.filter(t => t.parentId === task.id);
                  children.forEach(c => processNode(c, depth + 1));
                }
              };
              roots.forEach(r => processNode(r, 0));
            }
          }
        }

        // 2. Sections Hierarchy & Dynamic Cycle Sections
        const isGym = isGymList;
        const currentSplit = ((currentList?.activeRoutineSplit as GymRoutineSplit) || 'torso_pierna_4d');

        const allListSections = (listSections || []).filter(s => s.listId === currentList?.id && !s.deleted_at);
        const sectionsForList = (isGym
          ? allListSections.filter(s => isSectionInGymSplit(s, currentSplit))
          : allListSections
        ).sort((a, b) => {
          const isYearA = /^\d{4}$/.test((a.name || '').trim());
          const isYearB = /^\d{4}$/.test((b.name || '').trim());
          if (isYearA && isYearB) {
            return Number(b.name.trim()) - Number(a.name.trim());
          }
          return (a.order ?? 0) - (b.order ?? 0);
        });

        const allCycles = useAppStore.getState().cycles || [];

        // Present cycle keys: include keys that have tasks, or that match a defined manual cyclic section
        const cycleKeys = new Set<string>();
        Object.keys(groupedTasks).forEach(k => {
          if (k.startsWith('cycle_') && (groupedTasks[k]?.length || 0) > 0) {
            cycleKeys.add(k);
          }
        });
        sectionsForList.forEach(s => {
          if (!s.parentId) {
            const p = getPureCyclicPeriodicity(s.name);
            if (p) {
              cycleKeys.add(`cycle_cycle_${p}`);
            }
          }
        });
        const presentCycleKeys = Array.from(cycleKeys);

        const visitedSectionIds = new Set<string>();
        const processSection = (secId: string, depth: number) => {
          if (visitedSectionIds.has(secId)) return;
          visitedSectionIds.add(secId);

          const sec = sectionsForList.find(s => s.id === secId);
          if (!sec || sec.deleted_at) return;

          // Las secciones manuales que son literalmente "Diaria/Semanal/Mensual/Anual" son un
          // duplicado de la sección de ciclo equivalente (ya renderizada con sus tareas e hijas en presentCycleKeys).
          if (getPureCyclicPeriodicity(sec.name)) {
            return;
          }

          const categoryKey = `section_${sec.id}`;

          // Obtenemos tareas asignadas a esta sección (incluyendo soporte de alias de prefijo sec_limp_ / sec_limpieza_)
          const categoryTasks = [
            ...(groupedTasks[categoryKey] || []),
            ...(sec.id.startsWith('sec_limpieza_') ? (groupedTasks[`section_${sec.id.replace('sec_limpieza_', 'sec_limp_')}`] || []) : []),
            ...(sec.id.startsWith('sec_limp_') ? (groupedTasks[`section_${sec.id.replace('sec_limp_', 'sec_limpieza_')}`] || []) : []),
          ];

          // Subsecciones hijas
          const childSections = sectionsForList
            .filter(s => s.parentId === sec.id ||
              (sec.id.startsWith('sec_limpieza_') && s.parentId === sec.id.replace('sec_limpieza_', 'sec_limp_')) ||
              (sec.id.startsWith('sec_limp_') && s.parentId === sec.id.replace('sec_limp_', 'sec_limpieza_'))
            )
            .sort((a, b) => {
            const isYearA = /^\d{4}$/.test((a.name || '').trim());
            const isYearB = /^\d{4}$/.test((b.name || '').trim());
            if (isYearA && isYearB) {
              return Number(b.name.trim()) - Number(a.name.trim());
            }
            return (a.order ?? 0) - (b.order ?? 0);
          });

          const sectionPeriodicity = getSectionPeriodicity(categoryKey, sec.name, listSections, lists);
          let tasksToRender = deduplicateTaskList(categoryTasks);
          let routineCounts: { full: number; only: number } | null = null;
          let routineDurations: { only: TasksDurationSummary; full: TasksDurationSummary } | null = null;
          let routineParts: RoutinePart[] | null = null;
          let fullRoutineSessionDates: Set<string> | undefined;

          const allChildTasks = childSections.flatMap(cs => [
            ...(groupedTasks[`section_${cs.id}`] || []),
            ...(cs.id.startsWith('sec_limpieza_') ? (groupedTasks[`section_${cs.id.replace('sec_limpieza_', 'sec_limp_')}`] || []) : []),
            ...(cs.id.startsWith('sec_limp_') ? (groupedTasks[`section_${cs.id.replace('sec_limp_', 'sec_limpieza_')}`] || []) : []),
          ]);

          const thisSectionTasksTotal = deduplicateTaskList([...categoryTasks, ...allChildTasks]);

          if (sectionPeriodicity && sectionPeriodicity !== 'day') {
            const allTasksInList = Object.values(groupedTasks).flat();
            const allowedPeriodicities = getRoutineAllowedPeriodicities(sectionPeriodicity);
            const fullRoutineTasks = deduplicateTaskList(allTasksInList.filter(t => {
              const p = getTaskPeriodicity(t, listSections, lists);
              return p && allowedPeriodicities.has(p);
            }));

            const pendingThisSection = countPending(thisSectionTasksTotal);
            fullRoutineSessionDates = getRoutineSessionDates(`cycle_${sectionPeriodicity}`, fullRoutineTasks, periodReferenceDate, cycles, listSections, lists);
            const pendingFullRoutine = countPending(fullRoutineTasks, fullRoutineSessionDates);

            if (fullRoutineTasks.length > thisSectionTasksTotal.length) {
              routineCounts = {
                full: pendingFullRoutine,
                only: pendingThisSection
              };

              const onlyDuration = calculateTasksDuration(thisSectionTasksTotal, listSections, lists, cycles, periodReferenceDate);
              const fullDuration = calculateTasksDuration(fullRoutineTasks, listSections, lists, cycles, periodReferenceDate, fullRoutineSessionDates);
              routineDurations = { only: onlyDuration, full: fullDuration };
              routineParts = buildRoutineParts(fullRoutineTasks, listSections, lists, cycles, periodReferenceDate, fullRoutineSessionDates);

              const currentRoutineMode = sectionRoutineModes[categoryKey] || 'only_section';
              if (currentRoutineMode === 'full_routine') {
                // Las incluidas se mezclan con las propias, al mismo nivel (sin subcabecera).
                tasksToRender = deduplicateTaskList(sortTasksByUserPreference(fullRoutineTasks, sortBy));
              }
            }
          }

          // Si se está filtrando por temporalidad y ni esta sección ni sus hijas tienen tareas
          if (listSectionFilter !== 'all' && tasksToRender.length === 0 && allChildTasks.length === 0) {
            return;
          }

          const currentRoutineMode = sectionRoutineModes[categoryKey] || 'only_section';
          const activeSessionDates = currentRoutineMode === 'full_routine' ? fullRoutineSessionDates : undefined;
          const sectionScopeForCounts = currentRoutineMode === 'full_routine' && routineCounts ? tasksToRender : thisSectionTasksTotal;
          const ref = periodReferenceDate;
          const isManualSecRolledOver = Boolean(
            sectionPeriodicity &&
            sectionScopeForCounts.length > 0 &&
            countPending(sectionScopeForCounts, activeSessionDates) === 0
          );
          const effectiveManualSecRefDate = (isManualSecRolledOver && sectionPeriodicity && sectionPeriodicity !== 'week')
            ? getNextPeriodDate(sectionPeriodicity, ref)
            : ref;

          const rowSessionDates = activeSessionDates && sectionPeriodicity
            ? getRoutineSessionDates(`cycle_${sectionPeriodicity}`, tasksToRender, effectiveManualSecRefDate, cycles, listSections, lists) : undefined;
          tasksToRender = filterTasks(tasksToRender, effectiveManualSecRefDate, isManualSecRolledOver && sectionPeriodicity === 'week', rowSessionDates);
          if (activeEmergencyTaskIds && tasksToRender.length === 0 && childSections.length === 0) {
            return;
          }
          const allSectionPendingTaskIds = sectionScopeForCounts.filter(t => !isCompletedInCurrentPeriod(t, cycles, listSections, lists, effectiveManualSecRefDate, rowSessionDates)).map(t => t.id);

          // Los días que no tocan hoy empiezan plegados (se abren a mano si se quiere mirar).
          const trainingDayStatus = depth === 0 ? trainingPlan?.status[sec.id] : undefined;
          const otherTrainingDay = Boolean(trainingDayStatus && trainingDayStatus !== 'today' && trainingDayStatus !== 'done_today' && collapsed[categoryKey] === undefined);

          // Gym active header replaced by native section badges (Toca hoy, Siguiente, Otro día)

          flat.push({
            type: 'header',
            title: formatSectionTitle(sec.name),
            category: categoryKey,
            color,
            sectionId: sec.id,
            depth,
            periodicity: sectionPeriodicity,
            routineCounts,
            routineDurations,
            routineParts: currentRoutineMode === 'full_routine' ? routineParts : null,
            sessionDates: rowSessionDates,
            sectionTaskIds: allSectionPendingTaskIds,
            pendingCount: countPending(sectionScopeForCounts, activeSessionDates),
            totalCount: sectionScopeForCounts.length,
            rolledOver: isManualSecRolledOver,
            foldedByDefault: startsFolded(categoryKey, isManualSecRolledOver, sectionScopeForCounts) || otherTrainingDay,
            trainingDay: trainingDayStatus
          });

          if (!isCatCollapsed(categoryKey) && !startsFolded(categoryKey, isManualSecRolledOver, sectionScopeForCounts) && !otherTrainingDay) {
            if (tasksToRender.length === 0 && childSections.length === 0) {
              flat.push({ type: 'empty-section', title: 'Aquí no hay tareas', category: categoryKey, color, sectionId: sec.id, depth });
            } else {
              if (tasksToRender.length > 0) {
                const inScope = new Set(tasksToRender.map(t => t.id));
                const roots = tasksToRender.filter(t => !t.parentId || !inScope.has(t.parentId) || t.parentId === t.id);
                const visitedTaskIds = new Set<string>();
                const processNode = (task: TaskItem, depthLevel: number) => {
                  if (visitedTaskIds.has(task.id)) return;
                  visitedTaskIds.add(task.id);
                  flat.push({
                    type: 'task',
                    task,
                    depth: depthLevel,
                    referenceDate: isManualSecRolledOver ? effectiveManualSecRefDate : undefined,
                    sessionDates: rowSessionDates
                  });
                  if (!isCatCollapsed(`task_${task.id}`)) {
                    const children = tasksToRender.filter(t => t.parentId === task.id);
                    children.forEach(c => processNode(c, depthLevel + 1));
                  }
                };
                roots.forEach(r => processNode(r, 0));
                // Rescate de seguridad: si alguna tarea no fue visitada por incoherencia de parentId, mostrarla a nivel 0
                tasksToRender.forEach(t => {
                  if (!visitedTaskIds.has(t.id)) {
                    processNode(t, 0);
                  }
                });
              }

              if (childSections.length > 0) {
                childSections.forEach(child => processSection(child.id, depth + 1));
              }
            }
          }
        };
        
        if (isLimpiezaList(currentList?.id, currentList)) {
          // LIMPIEZA: jerarquía correcta = Frecuencia (depth 0) → Habitaciones (depth 1)
          // Cada sección de frecuencia (Diaria, Semanal, Mensual, Anual) agrupa sus habitaciones.
          const canonicalRoomInfo = (name: string) => {
            const norm = (name || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
            if (norm.includes('empezar') || norm.includes('start')) return { key: 'para_empezar', name: 'Para empezar', order: -1 };
            if (norm.includes('terminar') || norm.includes('acabar') || norm.includes('end')) return { key: 'para_terminar', name: 'Para terminar', order: 99 };
            if (norm.includes('cocin')) return { key: 'cocina', name: 'Cocina', order: 0 };
            if (norm.includes('ban') || norm.includes('duch') || norm.includes('aseo')) return { key: 'bano', name: 'Baño', order: 1 };
            if (norm.includes('habitaci') || norm.includes('dormitori') || norm.includes('cam') || /(^|_)hab$/.test(norm)) return { key: 'habitacion', name: 'Habitación', order: 2 };
            if (norm.includes('pasill') || norm.includes('entrad') || norm.includes('recibid')) return { key: 'pasillo', name: 'Pasillo / Entrada', order: 3 };
            if (norm.includes('balcon') || norm.includes('terraz')) return { key: 'balcon', name: 'Balcón', order: 4 };
            if (norm.includes('general')) return { key: 'general', name: 'General', order: 5 };
            return { key: norm.replace(/\s+/g, '_') || 'general', name: name.trim() || 'General', order: 5 };
          };

          // Las frecuencias en orden
          const FREQ_ORDER = [
            { periodicity: 'day',   label: 'Diaria',   cycleId: 'cycle_day' },
            { periodicity: 'week',  label: 'Semanal',  cycleId: 'cycle_week' },
            { periodicity: 'month', label: 'Mensual',  cycleId: 'cycle_month' },
            { periodicity: 'year',  label: 'Anual',    cycleId: 'cycle_year' },
          ];

          const allListTasks = Object.values(groupedTasks).flat();

          if (cycleViewLayout === 'mixed') {
            // ── VISTA POR ESTANCIAS (LISTA CONTINUA DE ARRIBA A ABAJO) ────────────
            // Se combinan diarias, semanales y mensuales en el orden de trabajo por habitaciones
            const defaultRooms = [
              { key: 'para_empezar', name: 'Para empezar', order: -1 },
              { key: 'cocina', name: 'Cocina', order: 0 },
              { key: 'bano', name: 'Baño', order: 1 },
              { key: 'habitacion', name: 'Habitación', order: 2 },
              { key: 'pasillo', name: 'Pasillo / Entrada', order: 3 },
              { key: 'balcon', name: 'Balcón', order: 4 },
              { key: 'para_terminar', name: 'Para terminar', order: 99 },
              { key: 'general', name: 'General', order: 5 },
            ];

            const buildUnifiedRooms = (source: TaskItem[]) => {
              const roomBuckets = new Map<string, { key: string; name: string; order: number; tasks: TaskItem[] }>();
              defaultRooms.forEach(dr => roomBuckets.set(dr.key, { ...dr, tasks: [] }));
              source.forEach(t => {
                if (t.deleted_at) return;
                // Si la tarea tiene parentId, sigue la estancia de la tarea padre raíz
                let effectiveTask = t;
                const visitedParents = new Set<string>();
                while (effectiveTask.parentId && !visitedParents.has(effectiveTask.parentId)) {
                  visitedParents.add(effectiveTask.parentId);
                  const p = source.find(st => st.id === effectiveTask.parentId) || (useAppStore.getState().tasks[effectiveTask.parentId]);
                  if (p) effectiveTask = p;
                  else break;
                }
                const tSecId = effectiveTask.sectionId;
                let roomKey: string | null = null;
                if (tSecId) {
                  const tSec = sectionsForList.find(s => s.id === tSecId);
                  if (tSec && !getPureCyclicPeriodicity(tSec.name)) {
                    roomKey = canonicalRoomInfo(tSec.name).key;
                  }
                  if (!roomKey) {
                    const info = canonicalRoomInfo(tSecId);
                    // Solo una estancia conocida: un id de frecuencia (sec_limpieza_mensual) no es una estancia.
                    if (info.key !== 'general' && defaultRooms.some(dr => dr.key === info.key)) {
                      roomKey = info.key;
                    }
                  }
                }
                if (!roomKey) {
                  roomKey = canonicalRoomInfo(getRoomForCleaningTask(effectiveTask.title)).key;
                }
                if (!roomBuckets.has(roomKey)) {
                  roomBuckets.set(roomKey, { ...canonicalRoomInfo(roomKey), tasks: [] });
                }
                roomBuckets.get(roomKey)!.tasks.push(t);
              });

              if (sortBy === 'routine') {
                const general = roomBuckets.get('general');
                if (general && general.tasks.length > 0) {
                  const { start, end } = splitWholeHouseTasks(deduplicateTaskList(general.tasks));
                  roomBuckets.delete('general');
                  const curStart = roomBuckets.get('para_empezar') || { ...WHOLE_HOUSE_START, order: -1, tasks: [] };
                  curStart.tasks.push(...start);
                  roomBuckets.set('para_empezar', curStart);

                  const curEnd = roomBuckets.get('para_terminar') || { ...WHOLE_HOUSE_END, order: 99, tasks: [] };
                  curEnd.tasks.push(...end);
                  roomBuckets.set('para_terminar', curEnd);
                }
              }

              return Array.from(roomBuckets.values())
                .filter(rb => rb.tasks.length > 0)
                .sort((a, b) => a.order - b.order)
                .map(rb => ({ ...rb, tasks: sortTasksByUserPreference(deduplicateTaskList(rb.tasks), sortBy) }));
            };

            const filteredAllTasks = filterTasks(allListTasks, periodReferenceDate, false);
            const sortedUnifiedRooms = buildUnifiedRooms(filteredAllTasks);

            sortedUnifiedRooms.forEach(room => {
              const roomCatKey = `limpieza_estancia_${room.key}`;
              const roomTasks = room.tasks;
              sectionTasksByKey[roomCatKey] = roomTasks;
              const pendingIds = roomTasks.filter(t => !isCompletedInCurrentPeriod(t, cycles, listSections, lists, periodReferenceDate)).map(t => t.id);

              // Mezcla frecuencias: la estancia se resuelve con la frecuencia de cada tarea al soltarla
              // (una semanal no puede pasar a la «Cocina» mensual por moverla de sitio).
              const effectiveRoomSectionId = `${ROOM_ANY_FREQUENCY_PREFIX}${room.key}`;

              flat.push({
                type: 'header',
                title: formatSectionTitle(room.name),
                titleIcon: getRoomIcon(room.key),
                category: roomCatKey,
                color,
                sectionId: effectiveRoomSectionId,
                depth: 0,
                sectionTaskIds: pendingIds,
                pendingCount: pendingIds.length,
                totalCount: roomTasks.length,
              });

              if (!isCatCollapsed(roomCatKey)) {
                if (roomTasks.length === 0) {
                  flat.push({ type: 'empty-section', title: 'Sin tareas', category: roomCatKey, color, sectionId: effectiveRoomSectionId, depth: 0 });
                } else {
                  pushRoomTasks(roomTasks, roomCatKey, 0, color, effectiveRoomSectionId, { referenceDate: periodReferenceDate, contextPeriodicity: undefined } as Partial<VirtualItemType>);
                }
              }
            });

            const noFreqTasks = deduplicateTaskList(allListTasks.filter(t => !t.deleted_at && !getTaskPeriodicity(t, listSections, lists) && !sortedUnifiedRooms.some(r => r.tasks.some(rt => rt.id === t.id))));
            if (noFreqTasks.length > 0) {
              const otherKey = 'limpieza_freq_none';
              sectionTasksByKey[otherKey] = noFreqTasks;
              flat.push({
                type: 'header',
                title: 'Otras',
                category: otherKey,
                color,
                dropTarget: currentList ? encodeVirtualDropTarget({ kind: 'none', listId: currentList.id }) : undefined,
                depth: 0,
                sectionTaskIds: noFreqTasks.filter(t => !isTaskCompleted(t)).map(t => t.id),
                pendingCount: countPending(noFreqTasks),
                totalCount: noFreqTasks.length
              });
              if (!isCatCollapsed(otherKey)) {
                noFreqTasks.forEach(task => {
                  flat.push({ type: 'task', task, depth: task.parentId ? 1 : 0 });
                });
              }
            }
          } else {
            FREQ_ORDER.forEach(({ periodicity, label, cycleId }) => {
            // Tareas que pertenecen a esta frecuencia (por cycle_id o por sectionId cuya sección tiene esta periodicidad)
            const freqTasks = deduplicateTaskList(
              allListTasks.filter(t => {
                if (t.deleted_at) return false;
                const tPeriodicity = getTaskPeriodicity(t, listSections, lists);
                return tPeriodicity === periodicity;
              })
            );

            if (freqTasks.length === 0) return; // Omitir frecuencias vacías

            const PERIOD_ORDER_MAP: Record<string, number> = { day: 1, week: 2, month: 3, year: 4 };
            const currentRank = PERIOD_ORDER_MAP[periodicity] || 1;
            const cumulativeTasks = deduplicateTaskList(
              allListTasks.filter(t => {
                if (t.deleted_at) return false;
                // Las tareas sin frecuencia no son parte de ninguna rutina: tienen su propia sección
                // («Otras»). Antes contaban como diarias y descuadraban los números.
                const tPeriodicity = getTaskPeriodicity(t, listSections, lists);
                if (!tPeriodicity) return false;
                return (PERIOD_ORDER_MAP[tPeriodicity] || 1) <= currentRank;
              })
            );

            const pendingFreq = countPending(freqTasks);
            const fullRoutineSessionDates = getRoutineSessionDates(cycleId, cumulativeTasks, periodReferenceDate, cycles, listSections, lists);
            const pendingCumulative = countPending(cumulativeTasks, fullRoutineSessionDates);

            const routineCounts = periodicity !== 'day' && cumulativeTasks.length > freqTasks.length ? {
              only: pendingFreq,
              full: pendingCumulative
            } : null;

            const onlyDuration = calculateTasksDuration(freqTasks, listSections, lists, cycles, periodReferenceDate);
            const fullDuration = calculateTasksDuration(cumulativeTasks, listSections, lists, cycles, periodReferenceDate, fullRoutineSessionDates);
            const routineDurations = routineCounts ? { only: onlyDuration, full: fullDuration } : null;
            const routineParts = routineCounts ? buildRoutineParts(cumulativeTasks, listSections, lists, cycles, periodReferenceDate, fullRoutineSessionDates) : null;

            const mode = sectionRoutineModes[`limpieza_freq_${periodicity}`] || 'only_section';
            // Con «+ Acumuladas», las incluidas se mezclan en su habitación, al mismo nivel.
            const tasksToGroup = (mode === 'full_routine' && cumulativeTasks.length > freqTasks.length)
              ? cumulativeTasks
              : freqTasks;

            const freqCatKey = `limpieza_freq_${periodicity}`;
            // Sección manual del store (por si existe "Semanal", "Diaria"...)
            const manualFreqSec = sectionsForList.find(s =>
              !s.parentId && getPureCyclicPeriodicity(s.name) === periodicity
            );

            // Con el periodo hecho se ven las del siguiente: se filtra con esa fecha (con la de hoy
            // salían todas como hechas y la sección quedaba vacía bajo «Octubre hecho»).
            const ref = periodReferenceDate;
            const isLimpiezaRolledOver = Boolean(
              periodicity &&
              tasksToGroup.length > 0 &&
              countPending(tasksToGroup, mode === 'full_routine' ? fullRoutineSessionDates : undefined) === 0
            );
            const effectiveLimpiezaRefDate = isLimpiezaRolledOver && periodicity !== 'week'
              ? getNextPeriodDate(periodicity as PeriodicityType, ref)
              : ref;
            const rowSessionDates = mode === 'full_routine'
              ? getRoutineSessionDates(cycleId, cumulativeTasks, effectiveLimpiezaRefDate, cycles, listSections, lists) : undefined;
            const filteredTasksToGroup = filterTasks(tasksToGroup, effectiveLimpiezaRefDate, isLimpiezaRolledOver && periodicity === 'week', rowSessionDates);

            // Agrupar por habitación. Con «Orden de limpieza», lo que no tiene habitación se parte en
            // «Para empezar» (ventilar, recoger, polvo…) y «Para terminar» (suelos de toda la casa,
            // basura, ambientador), y cada habitación sigue el orden del trabajo, no el de creación.
            const defaultRooms = [
              { key: 'para_empezar', name: 'Para empezar', order: -1 },
              { key: 'cocina', name: 'Cocina', order: 0 },
              { key: 'bano', name: 'Baño', order: 1 },
              { key: 'habitacion', name: 'Habitación', order: 2 },
              { key: 'pasillo', name: 'Pasillo / Entrada', order: 3 },
              { key: 'balcon', name: 'Balcón', order: 4 },
              { key: 'para_terminar', name: 'Para terminar', order: 99 },
              { key: 'general', name: 'General', order: 5 },
            ];
            const buildRooms = (source: TaskItem[]) => {
              const roomBuckets = new Map<string, { key: string; name: string; order: number; tasks: TaskItem[] }>();
              defaultRooms.forEach(dr => roomBuckets.set(dr.key, { ...dr, tasks: [] }));
              source.forEach(t => {
                // Intentar detectar estancia por sección o ancestro
                let effectiveTask = t;
                const visitedParents = new Set<string>();
                while (effectiveTask.parentId && !visitedParents.has(effectiveTask.parentId)) {
                  visitedParents.add(effectiveTask.parentId);
                  const p = source.find(st => st.id === effectiveTask.parentId) || (useAppStore.getState().tasks[effectiveTask.parentId]);
                  if (p) effectiveTask = p;
                  else break;
                }
                const tSecId = effectiveTask.sectionId;
                let roomKey: string | null = null;
                if (tSecId) {
                  const tSec = sectionsForList.find(s => s.id === tSecId);
                  if (tSec && !getPureCyclicPeriodicity(tSec.name)) {
                    roomKey = canonicalRoomInfo(tSec.name).key;
                  }
                  if (!roomKey) {
                    const info = canonicalRoomInfo(tSecId);
                    // Solo una estancia conocida: un id de frecuencia (sec_limpieza_mensual) no es una estancia.
                    if (info.key !== 'general' && defaultRooms.some(dr => dr.key === info.key)) {
                      roomKey = info.key;
                    }
                  }
                }
                // Fallback: detectar por título de la tarea raíz
                if (!roomKey) {
                  roomKey = canonicalRoomInfo(getRoomForCleaningTask(effectiveTask.title)).key;
                }
                if (!roomBuckets.has(roomKey)) {
                  roomBuckets.set(roomKey, { ...canonicalRoomInfo(roomKey), tasks: [] });
                }
                roomBuckets.get(roomKey)!.tasks.push(t);
              });

              if (sortBy === 'routine') {
                const general = roomBuckets.get('general');
                if (general && general.tasks.length > 0) {
                  const { start, end } = splitWholeHouseTasks(deduplicateTaskList(general.tasks));
                  roomBuckets.delete('general');
                  const curStart = roomBuckets.get('para_empezar') || { ...WHOLE_HOUSE_START, order: -1, tasks: [] };
                  curStart.tasks.push(...start);
                  roomBuckets.set('para_empezar', curStart);

                  const curEnd = roomBuckets.get('para_terminar') || { ...WHOLE_HOUSE_END, order: 99, tasks: [] };
                  curEnd.tasks.push(...end);
                  roomBuckets.set('para_terminar', curEnd);
                }
              }

              // Solo habitaciones con algo que hacer: una fila «Sin tareas» por estancia vacía es ruido.
              return Array.from(roomBuckets.values())
                .filter(rb => rb.tasks.length > 0)
                .sort((a, b) => a.order - b.order)
                .map(rb => ({ ...rb, tasks: sortTasksByUserPreference(deduplicateTaskList(rb.tasks), sortBy) }));
            };
            const sortedRooms = buildRooms(filteredTasksToGroup);
            if (activeEmergencyTaskIds && sortedRooms.length === 0) return;
            // El modo secuencia («Empezar») recorre las tareas en el mismo orden en que se ven.
            const orderedTasksToGroup = buildRooms(tasksToGroup).flatMap(rb => rb.tasks);

            // Calcular IDs pendientes de toda la frecuencia (todas habitaciones juntas)
            const freqPendingIds = orderedTasksToGroup.filter(t => !isCompletedInCurrentPeriod(t, cycles, listSections, lists, effectiveLimpiezaRefDate, rowSessionDates)).map(t => t.id);

            // Cabecera de frecuencia (depth 0)
            const freqColor = getReservedFrequencyColor(cycleId) || color;
            sectionTasksByKey[freqCatKey] = orderedTasksToGroup;

            flat.push({
              type: 'header',
              title: formatSectionTitle(label),
              category: freqCatKey,
              color: freqColor,
              sectionId: manualFreqSec?.id,
              dropTarget: manualFreqSec?.id
                ? undefined
                : (currentList ? encodeVirtualDropTarget({ kind: 'cycle', listId: currentList.id, period: periodicity as PeriodicityType }) : undefined),
              depth: 0,
              periodicity: periodicity as PeriodicityType,
              routineCounts,
              routineDurations,
              routineParts: mode === 'full_routine' ? routineParts : null,
              sessionDates: rowSessionDates,
              sectionTaskIds: freqPendingIds,
              pendingCount: countPending(tasksToGroup, mode === 'full_routine' ? fullRoutineSessionDates : undefined),
              totalCount: tasksToGroup.length,
              rolledOver: isLimpiezaRolledOver,
              foldedByDefault: startsFolded(freqCatKey, isLimpiezaRolledOver, tasksToGroup)
            });

            if (!isCatCollapsed(freqCatKey) && !startsFolded(freqCatKey, isLimpiezaRolledOver, tasksToGroup)) {
              if (sortedRooms.length === 0) {
                flat.push({ type: 'empty-section', title: 'Sin tareas', category: freqCatKey, color: freqColor, depth: 0 });
              } else {
                sortedRooms.forEach(room => {
                  const roomCatKey = `limpieza_${periodicity}_${room.key}`;
                  const roomTasks = room.tasks;
                  sectionTasksByKey[roomCatKey] = roomTasks;
                  const roomPendingIds = roomTasks.filter(t => !isCompletedInCurrentPeriod(t, cycles, listSections, lists, effectiveLimpiezaRefDate, rowSessionDates)).map(t => t.id);

                  // Localizar la sección específica de esta habitación bajo esta periodicidad
                  const roomSection = sectionsForList.find(s => 
                    (manualFreqSec?.id && s.parentId === manualFreqSec.id && canonicalRoomInfo(s.name).key === room.key) ||
                    s.id === `sec_limp_${periodicity}_${room.key}` ||
                    s.id === `sec_limpieza_${periodicity}_${room.key}`
                  );
                  // Sin sección guardada, el identificador canónico de la estancia (no el de la frecuencia):
                  // así soltar aquí una tarea la lleva a esta estancia y no a «Semanales» sin más.
                  const effectiveRoomSectionId = roomSection?.id || (currentList ? roomSectionId(periodicity as PeriodicityType, room.key, listSections, currentList.id) : manualFreqSec?.id);

                  // Cabecera de habitación (depth 1)
                  flat.push({
                    type: 'header',
                    title: formatSectionTitle(room.name),
                    titleIcon: getRoomIcon(room.key),
                    category: roomCatKey,
                    color: freqColor,
                    sectionId: effectiveRoomSectionId,
                    depth: 1,
                    sectionTaskIds: roomPendingIds,
                    sessionDates: rowSessionDates
                  });

                  if (!isCatCollapsed(roomCatKey)) {
                    if (roomTasks.length === 0) {
                      flat.push({ type: 'empty-section', title: 'Sin tareas', category: roomCatKey, color: freqColor, sectionId: effectiveRoomSectionId, depth: 1 });
                    } else {
                      const inRoom = new Set(roomTasks.map(t => t.id));
                      const roots = roomTasks.filter(t => !t.parentId || !inRoom.has(t.parentId));
                      const processNode = (task: TaskItem, d: number) => {
                        flat.push({
                          type: 'task',
                          task,
                          depth: d,
                          referenceDate: isLimpiezaRolledOver ? effectiveLimpiezaRefDate : undefined,
                          contextPeriodicity: periodicity as PeriodicityType,
                          sessionDates: rowSessionDates
                        });
                        if (!isCatCollapsed(`task_${task.id}`)) {
                          const children = roomTasks.filter(t => t.parentId === task.id);
                          children.forEach(c => processNode(c, d + 1));
                        }
                      };
                      roots.forEach(r => processNode(r, 0));
                    }
                  }
                });
              }
            }
          });

          // Sin frecuencia: también se ven, al final (si no, el total de la lista no cuadra con lo que hay).
          const noFreqTasks = deduplicateTaskList(allListTasks.filter(t => !t.deleted_at && !getTaskPeriodicity(t, listSections, lists)));
          if (noFreqTasks.length > 0) {
            const filteredNoFreqToRender = filterTasks(noFreqTasks);

            const otherKey = 'limpieza_freq_none';
            sectionTasksByKey[otherKey] = noFreqTasks;
            flat.push({
              type: 'header',
              title: 'Otras',
              category: otherKey,
              color,
              dropTarget: currentList ? encodeVirtualDropTarget({ kind: 'none', listId: currentList.id }) : undefined,
              depth: 0,
              sectionTaskIds: noFreqTasks.filter(t => !isTaskCompleted(t)).map(t => t.id),
              pendingCount: countPending(noFreqTasks),
              totalCount: noFreqTasks.length
            });
            if (!isCatCollapsed(otherKey)) {
              const inScope = new Set(filteredNoFreqToRender.map(t => t.id));
              const processNode = (task: TaskItem, depthLevel: number) => {
                flat.push({ type: 'task', task, depth: depthLevel });
                if (!isCatCollapsed(`task_${task.id}`)) {
                  filteredNoFreqToRender.filter(t => t.parentId === task.id).forEach(c => processNode(c, depthLevel + 1));
                }
              };
              sortTasksByUserPreference(filteredNoFreqToRender.filter(t => !t.parentId || !inScope.has(t.parentId)), sortBy)
                .forEach(r => processNode(r, 0));
            }
          }
        }
        } else {
          // Procesar primero secciones prioritarias fijas que deben estar arriba del todo (ej. Hábitos vitales)
          const prioritySections = sectionsForList
            .filter(s => (
              s.id === 'sec_habitos_vitales' ||
              s.id === 'sec_habitos' ||
              (s.name || '').toLowerCase().includes('habito') ||
              (s.name || '').toLowerCase().includes('hábito')
            ))
            .sort((a, b) => {
            const isYearA = /^\d{4}$/.test((a.name || '').trim());
            const isYearB = /^\d{4}$/.test((b.name || '').trim());
            if (isYearA && isYearB) {
              return Number(b.name.trim()) - Number(a.name.trim());
            }
            return (a.order ?? 0) - (b.order ?? 0);
          });
          prioritySections.forEach(ps => processSection(ps.id, 0));

          if (presentCycleKeys.length > 0) {
            const sortedCycles = presentCycleKeys.sort((a, b) => {
              const idA = a.replace('cycle_', '');
              const idB = b.replace('cycle_', '');
              const pureA = idA.startsWith('cycle_') ? idA.replace('cycle_', '') : idA;
              const pureB = idB.startsWith('cycle_') ? idB.replace('cycle_', '') : idB;
              const cOrder: Record<string, number> = { day: 1, week: 2, month: 3, year: 4 };
              const cA = allCycles.find(c => c.id === idA || c.id === pureA)?.daysValue || cOrder[pureA] || 0;
              const cB = allCycles.find(c => c.id === idB || c.id === pureB)?.daysValue || cOrder[pureB] || 0;
              return cA - cB;
            });

            sortedCycles.forEach(catKey => {
              const cId = catKey.replace('cycle_', '');
              const purePeriod = cId.startsWith('cycle_') ? cId.replace('cycle_', '') : cId;
              const cObj = allCycles.find(c => c.id === cId || c.id === purePeriod || c.id === `cycle_${purePeriod}`);
              const manualSec = sectionsForList.find(s => !s.parentId && getPureCyclicPeriodicity(s.name) === purePeriod);
              if (manualSec) visitedSectionIds.add(manualSec.id);
              const cName = manualSec ? manualSec.name : (cObj ? cObj.name : purePeriod);
              const categoryTasks = groupedTasks[catKey] || [];

              const sectionPeriodicity = (purePeriod as PeriodicityType) || getSectionPeriodicity(catKey, cName, listSections, lists);
              const cDays = cObj?.daysValue || (purePeriod === 'day' ? 1 : purePeriod === 'week' ? 7 : purePeriod === 'month' ? 30 : 365);
              const getDaysForTask = (t: TaskItem): number => {
                const tCycle = allCycles.find(c => c.id === t.cycle_id);
                if (tCycle?.daysValue) return tCycle.daysValue;
                const p = getTaskPeriodicity(t, listSections, lists);
                if (p === 'day') return 1;
                if (p === 'week') return 7;
                if (p === 'month') return 30;
                if (p === 'year') return 365;
                if (t.cycle_id) {
                  const c = t.cycle_id.toLowerCase();
                  if (c.includes('day') || c.includes('diari')) return 1;
                  if (c.includes('week') || c.includes('seman')) return 7;
                  if (c.includes('month') || c.includes('mensu')) return 30;
                  if (c.includes('year') || c.includes('anual')) return 365;
                }
                return 9999;
              };

              const fullTasks = Object.values(groupedTasks)
                .flat()
                .filter(t => {
                  if (t.deleted_at) return false;
                  return getDaysForTask(t) <= cDays;
                });

              const childSections = manualSec 
                ? sectionsForList.filter(s => s.parentId === manualSec.id ||
                    (manualSec.id.startsWith('sec_limpieza_') && s.parentId === manualSec.id.replace('sec_limpieza_', 'sec_limp_')) ||
                    (manualSec.id.startsWith('sec_limp_') && s.parentId === manualSec.id.replace('sec_limp_', 'sec_limpieza_'))
                  ).sort((a, b) => {
            const isYearA = /^\d{4}$/.test((a.name || '').trim());
            const isYearB = /^\d{4}$/.test((b.name || '').trim());
            if (isYearA && isYearB) {
              return Number(b.name.trim()) - Number(a.name.trim());
            }
            return (a.order ?? 0) - (b.order ?? 0);
          })
                : [];

              const allChildTasks = childSections.flatMap(cs => [
                ...(groupedTasks[`section_${cs.id}`] || []),
                ...(cs.id.startsWith('sec_limpieza_') ? (groupedTasks[`section_${cs.id.replace('sec_limpieza_', 'sec_limp_')}`] || []) : []),
                ...(cs.id.startsWith('sec_limp_') ? (groupedTasks[`section_${cs.id.replace('sec_limp_', 'sec_limpieza_')}`] || []) : []),
              ]);

              const thisSectionTasksTotal = deduplicateTaskList([...categoryTasks, ...allChildTasks]);
              const fullTasksTotal = deduplicateTaskList(fullTasks);

              const pendingThisSection = countPending(thisSectionTasksTotal);
              const fullRoutineSessionDates = getRoutineSessionDates(`cycle_${sectionPeriodicity}`, fullTasksTotal, periodReferenceDate, cycles, listSections, lists);
              const pendingFull = countPending(fullTasksTotal, fullRoutineSessionDates);

              const routineCounts = sectionPeriodicity && sectionPeriodicity !== 'day' && fullTasksTotal.length > thisSectionTasksTotal.length ? {
                only: pendingThisSection,
                full: pendingFull
              } : null;

              const onlyDuration = calculateTasksDuration(thisSectionTasksTotal, listSections, lists, cycles, periodReferenceDate);
              const fullDuration = calculateTasksDuration(fullTasksTotal, listSections, lists, cycles, periodReferenceDate, fullRoutineSessionDates);
              const routineDurations = routineCounts ? { only: onlyDuration, full: fullDuration } : null;
              const routineParts = routineCounts ? buildRoutineParts(fullTasksTotal, listSections, lists, cycles, periodReferenceDate, fullRoutineSessionDates) : null;

              const mode = sectionRoutineModes[catKey] || 'only_section';
              // Con «+ Diarias», las incluidas se mezclan con las propias, al mismo nivel.
              const tasksToRender = deduplicateTaskList(
                mode === 'full_routine' && fullTasksTotal.length > thisSectionTasksTotal.length
                  ? sortTasksByUserPreference(fullTasksTotal, sortBy)
                  : categoryTasks
              );

              const countScope = mode === 'full_routine' && routineCounts ? fullTasksTotal : thisSectionTasksTotal;
              const ref = periodReferenceDate;
              const isSectionRolledOver = Boolean(
                sectionPeriodicity &&
                countScope.length > 0 &&
                countPending(countScope, mode === 'full_routine' ? fullRoutineSessionDates : undefined) === 0
              );
              const effectiveSectionRefDate = isSectionRolledOver && sectionPeriodicity !== 'week'
                ? getNextPeriodDate(sectionPeriodicity, ref)
                : ref;

              const sessionDates = mode === 'full_routine' && (sectionPeriodicity && sectionPeriodicity !== 'day')
                ? getRoutineSessionDates(`cycle_${sectionPeriodicity}`, fullTasksTotal, effectiveSectionRefDate, cycles, listSections, lists)
                : undefined;

              let finalTasksToRender = filterTasks(tasksToRender, effectiveSectionRefDate, isSectionRolledOver && sectionPeriodicity === 'week', sessionDates);

              const allSectionPendingTaskIds = countScope.filter(t => {
                const effCycle = getEffectiveCycleId(t, listSections, lists);
                return effCycle
                  ? !isCompletedInCurrentPeriod(t, cycles, listSections, lists, effectiveSectionRefDate, sessionDates)
                  : !isTaskCompleted(t);
              }).map(t => t.id);

              if (finalTasksToRender.length === 0 && (Boolean(activeEmergencyTaskIds) || childSections.length === 0)) {
                if (!resolvedShowCompleted || !manualSec || Boolean(activeEmergencyTaskIds)) {
                  return;
                }
              }

              flat.push({
                type: 'header',
                title: formatSectionTitle(cName),
                category: catKey,
                color,
                sectionId: manualSec?.id,
                dropTarget: manualSec?.id
                  ? undefined
                  : (currentList && sectionPeriodicity
                      ? encodeVirtualDropTarget({ kind: 'cycle', listId: currentList.id, period: sectionPeriodicity })
                      : undefined),
                depth: 0,
                periodicity: sectionPeriodicity,
                routineCounts,
                routineDurations,
                routineParts: mode === 'full_routine' ? routineParts : null,
                sessionDates,
                sectionTaskIds: allSectionPendingTaskIds,
                pendingCount: countPending(countScope, mode === 'full_routine' ? fullRoutineSessionDates : undefined),
                totalCount: countScope.length,
                rolledOver: isSectionRolledOver,
                foldedByDefault: startsFolded(catKey, isSectionRolledOver, countScope)
              });

              if (!isCatCollapsed(catKey) && !startsFolded(catKey, isSectionRolledOver, countScope)) {
                if (finalTasksToRender.length > 0) {
                  const inScope = new Set(finalTasksToRender.map(t => t.id));
                  const roots = finalTasksToRender.filter(t => !t.parentId || !inScope.has(t.parentId) || t.parentId === t.id);
                  const visitedCycleTaskIds = new Set<string>();
                  const processNode = (task: TaskItem, depthLevel: number) => {
                    if (visitedCycleTaskIds.has(task.id)) return;
                    visitedCycleTaskIds.add(task.id);
                    flat.push({
                      type: 'task',
                      task,
                      depth: depthLevel,
                      referenceDate: isSectionRolledOver ? effectiveSectionRefDate : undefined,
                      sessionDates
                    });
                    if (!isCatCollapsed(`task_${task.id}`)) {
                      const children = finalTasksToRender.filter(t => t.parentId === task.id);
                      children.forEach(c => processNode(c, depthLevel + 1));
                    }
                  };
                  roots.forEach(r => processNode(r, 0));
                  finalTasksToRender.forEach(t => {
                    if (!visitedCycleTaskIds.has(t.id)) {
                      processNode(t, 0);
                    }
                  });
                } else if (manualSec && childSections.length === 0) {
                  // Con subsecciones no hace falta la fila de añadir: ya hay contenido debajo (como en las demás secciones).
                  flat.push({
                    type: 'empty-section',
                    title: 'No hay recordatorios en esta sección',
                    category: catKey,
                    sectionId: manualSec.id,
                    color,
                    depth: 0
                  });
                }

                if (childSections.length > 0) {
                  childSections.forEach(child => processSection(child.id, 1));
                }
              }
            });
          }

          // Start with root sections
          const seenRootNames = new Set<string>();
          const allSectionIds = new Set(sectionsForList.map(s => s.id));
          const rootSections = sectionsForList
            .filter(s => !s.parentId || !allSectionIds.has(s.parentId) || s.parentId === s.id)
            .sort((a, b) => {
            const isYearA = /^\d{4}$/.test((a.name || '').trim());
            const isYearB = /^\d{4}$/.test((b.name || '').trim());
            if (isYearA && isYearB) {
              return Number(b.name.trim()) - Number(a.name.trim());
            }
            return (a.order ?? 0) - (b.order ?? 0);
          })
            .filter(s => {
              const norm = (s?.name || '').trim().toLowerCase();
              if (!norm) return true;
              if (seenRootNames.has(norm)) return false;
              seenRootNames.add(norm);
              return true;
            });
          rootSections.forEach(rs => processSection(rs.id, 0));

          // Rescate de seguridad: asegurar que cualquier sección huérfana o omitida se procesa a nivel 0
          sectionsForList.forEach(s => {
            if (!visitedSectionIds.has(s.id) && !getPureCyclicPeriodicity(s.name)) {
              processSection(s.id, 0);
            }
          });

          if (isGymList) {
            flat.push({ type: 'gym-other-routines' });
          }
        }
        }
      }
    }

    // Identify first and last tasks in sections for Apple-style rounding
    for (let i = 0; i < flat.length; i++) {
      const item = flat[i];
      if (item && item.type === 'task') {
        item.isFirstInSection = (i === 0 || flat[i - 1]?.type !== 'task');
        item.isLastInSection = (i === flat.length - 1 || flat[i + 1]?.type !== 'task');
      }
    }

    // Programa por días: la tarjeta «Hoy» va justo bajo el título de la lista.
    if (trainingPlan && currentList?.gymViewMode !== 'muscle_groups' && flat[0]?.type === 'page-header') {
      flat.splice(1, 0, { type: 'gym-active-header', currentSplit: ((currentList?.activeRoutineSplit as GymRoutineSplit) || 'torso_pierna_4d'), activeGymSectionId: trainingPlan.currentId });
    }

    return { flattenedData: flat, renderedSectionTasks: sectionTasksByKey };
  }, [groupedTasks, currentView, currentCycle, cycleViewMode, collapsed, isListView, lists, listSections, cycles, currentList, listSectionFilter, sortBy, defaultSortForList, isCatCollapsed, isolatedSectionKey, sectionRoutineModes, cycleRoutineCounts, periodReferenceDate, resolvedShowCompleted, cycleViewLayout, recentlyCompletedIds, viewRoutineSessionDates, trainingPlan, resolvedShowRest, roomFreqSplit, activeEmergencyTaskIds, customExercises, allTasksArray, isGymList]);

  // Tareas visibles en pantalla respetando el orden visual exacto de renderizado
  // En las vistas inteligentes (Con marca, Todos…) una sección sin tareas no aporta nada: ni su cabecera ni su
  // hueco vacío se muestran. En las listas sí, porque ahí la sección es un sitio donde añadir.
  const flattenedData = useMemo(() => {
    if (!isSmartView) return rawFlattenedData;
    const drop = new Set<number>();
    rawFlattenedData.forEach((item: VirtualItemType, index: number) => {
      if (item.type !== 'empty-section') return;
      drop.add(index);
      const previous = rawFlattenedData[index - 1];
      if (previous?.type === 'header' && previous.category === item.category) drop.add(index - 1);
    });
    return drop.size ? rawFlattenedData.filter((_: VirtualItemType, index: number) => !drop.has(index)) : rawFlattenedData;
  }, [rawFlattenedData, isSmartView]);

  const visibleTasks = useMemo(() => {
    const fromFlat: TaskItem[] = [];
    const seen = new Set<string>();
    for (const item of flattenedData) {
      if (item.type === 'task' && !seen.has(item.task.id)) {
        seen.add(item.task.id);
        fromFlat.push(item.task);
      }
    }
    if (fromFlat.length > 0) return fromFlat;
    if (isolatedSectionKey) {
      return groupedTasks[isolatedSectionKey] || [];
    }
    return Object.values(groupedTasks).flat();
  }, [flattenedData, isolatedSectionKey, groupedTasks]);

  // Todas las tareas de la vista, estén desplegadas o no. Los totales de la cabecera (número,
  // duración, precio), la secuencia y las exportaciones se calculan sobre esto: antes usaban solo
  // lo desplegado y cambiaban al plegar una sección (o si había alguna tarea suelta a la vista).
  const viewTasks = useMemo(() => {
    const source = isolatedSectionKey ? (groupedTasks[isolatedSectionKey] || []) : Object.values(groupedTasks).flat();
    const seen = new Set<string>();
    const out: TaskItem[] = [];
    for (const t of source) {
      if (t && !seen.has(t.id)) {
        seen.add(t.id);
        out.push(t);
      }
    }
    return out.length > 0 ? out : visibleTasks;
  }, [groupedTasks, isolatedSectionKey, visibleTasks]);

  // En una vista de frecuencia («Mensual»…), las filas de esa misma frecuencia no repiten la etiqueta.
  const viewPeriodicity: PeriodicityType | null = currentCycle?.id === 'cycle_day' ? 'day'
    : currentCycle?.id === 'cycle_week' ? 'week'
    : currentCycle?.id === 'cycle_month' ? 'month'
    : currentCycle?.id === 'cycle_year' ? 'year'
    : null;

  // Gimnasio por días: la cabecera habla de la sesión de hoy (día que toca + secciones comunes),
  // no de la suma de todos los días y rutinas, que no se van a hacer en una sola jornada.
  const headerTasks = useMemo(() => {
    if (!trainingPlan || currentCycle) return viewTasks;
    const today = new Set([trainingPlan.currentId, ...trainingPlan.sharedSectionIds]);
    const parentOf = new Map(listSections.filter(sec => sec.parentId).map(sec => [sec.id, sec.parentId as string]));
    const rootOf = (id?: string) => { let cur = id; for (let i = 0; cur && parentOf.has(cur) && i < 10; i++) cur = parentOf.get(cur); return cur; };
    // Solo ejercicios (no sus pasos internos), como cuenta la tarjeta «Hoy».
    return viewTasks.filter(t => !t.parentId && today.has(rootOf(t.sectionId) || ''));
  }, [trainingPlan, currentCycle, viewTasks, listSections]);

  // Duración estimada agregada de todas las tareas de la vista
  const viewTasksDuration = useMemo(() => {
    const tasksToCalculate = currentCycle ? viewTasks.filter(t => !isGymTask(t, lists)) : headerTasks;
    return calculateTasksDuration(tasksToCalculate, listSections, lists, cycles, periodReferenceDate, viewRoutineSessionDates);
  }, [viewTasks, headerTasks, currentCycle, listSections, lists, cycles, periodReferenceDate, viewRoutineSessionDates]);

  const viewCompletedTasksDuration = useMemo(() => {
    const tasksToCalculate = currentCycle ? viewTasks.filter(t => !isGymTask(t, lists)) : viewTasks;
    return calculateCompletedTasksDuration(tasksToCalculate, listSections, lists, cycles, periodReferenceDate, viewRoutineSessionDates);
  }, [viewTasks, currentCycle, listSections, lists, cycles, periodReferenceDate, viewRoutineSessionDates]);

  const visibleIndexById = useMemo(() => new Map(visibleTasks.map((t, i) => [t.id, i])), [visibleTasks]);


  // Reordenación manual de tareas (también actualiza sección/lista/frecuencia si cruza de sección)
  const buildNeighborMoveUpdates = useCallback((sourceTask: TaskItem, neighborTask: TaskItem): Record<string, Partial<TaskItem>> | undefined => {
    const store = useAppStore.getState();
    const neighborFlatIdx = flattenedData.findIndex(item => item.type === 'task' && (item as any).task?.id === neighborTask.id);
    let targetSectionOrDrop: string | undefined = neighborTask.sectionId;
    if (!targetSectionOrDrop && neighborFlatIdx !== -1) {
      for (let i = neighborFlatIdx - 1; i >= 0; i--) {
        const prevItem = flattenedData[i];
        if (prevItem.type === 'header') {
          targetSectionOrDrop = prevItem.sectionId || prevItem.dropTarget;
          break;
        }
      }
    }
    const targetListId = (isListView && currentList ? currentList.id : neighborTask.categoryId || sourceTask.categoryId);
    const { patch, descendantPatch } = resolveTaskMovePatch(
      sourceTask,
      {
        listId: targetListId,
        sectionId: targetSectionOrDrop ?? null,
        cycleId: neighborTask.cycle_id ?? undefined,
        parentId: neighborTask.parentId ?? null,
        preserveCycleIfNonPeriodicTarget: !targetSectionOrDrop && neighborTask.cycle_id === sourceTask.cycle_id,
      },
      { lists: store.lists, listSections: store.listSections || [], cycles: store.cycles }
    );
    const updates: Record<string, Partial<TaskItem>> = {};
    if (
      patch.categoryId !== sourceTask.categoryId ||
      patch.sectionId !== sourceTask.sectionId ||
      patch.cycle_id !== sourceTask.cycle_id ||
      patch.parentId !== sourceTask.parentId ||
      patch.title !== undefined
    ) {
      updates[sourceTask.id] = patch;
      const allTasks = store.tasks;
      const isDesc = (cid: string, rid: string): boolean => {
        let curr = allTasks[cid];
        const seen = new Set<string>();
        while (curr && curr.parentId) {
          if (curr.parentId === rid) return true;
          if (seen.has(curr.parentId)) break;
          seen.add(curr.parentId);
          curr = allTasks[curr.parentId];
        }
        return false;
      };
      Object.values(allTasks).forEach(c => {
        if (!c.deleted_at && isDesc(c.id, sourceTask.id)) {
          updates[c.id] = descendantPatch;
        }
      });
    }
    return Object.keys(updates).length > 0 ? updates : undefined;
  }, [flattenedData, isListView, currentList]);

  const handleMoveTaskUp = useCallback((taskId: string) => {
    const idx = visibleTasks.findIndex(t => t.id === taskId);
    if (idx <= 0) return;

    if (sortBy !== 'manual') {
      setSortBy('manual');
    }

    const reordered = [...visibleTasks];
    const sourceTask = reordered[idx];
    const neighborTask = reordered[idx - 1];
    reordered[idx] = neighborTask;
    reordered[idx - 1] = sourceTask;

    const updates = buildNeighborMoveUpdates(sourceTask, neighborTask);
    reorderTasks(reordered.map(t => t.id), updates);
    HapticService.selection();
  }, [visibleTasks, reorderTasks, sortBy, setSortBy, buildNeighborMoveUpdates]);

  const handleMoveTaskDown = useCallback((taskId: string) => {
    const idx = visibleTasks.findIndex(t => t.id === taskId);
    if (idx < 0 || idx >= visibleTasks.length - 1) return;

    if (sortBy !== 'manual') {
      setSortBy('manual');
    }

    const reordered = [...visibleTasks];
    const sourceTask = reordered[idx];
    const neighborTask = reordered[idx + 1];
    reordered[idx] = neighborTask;
    reordered[idx + 1] = sourceTask;

    const updates = buildNeighborMoveUpdates(sourceTask, neighborTask);
    reorderTasks(reordered.map(t => t.id), updates);
    HapticService.selection();
  }, [visibleTasks, reorderTasks, sortBy, setSortBy, buildNeighborMoveUpdates]);

  // Arrastre con ratón: el navegador apenas desplaza la lista al acercarse al borde (y abajo lo
  // tapa la barra «Nuevo recordatorio»), así que la lista se desplaza sola mientras se arrastra
  // una tarea o una sección cerca del borde. Las filas recalculan la zona en cada «dragover».
  // En fase de captura: las filas detienen la propagación de estos eventos.
  useEffect(() => {
    let autoScroll: ReturnType<typeof createEdgeAutoScroll> | null = null;
    const onStart = (e: DragEvent) => {
      const el = e.target instanceof HTMLElement ? e.target : null;
      if (!el?.closest('.task-item-wrapper, .group-header')) return;
      autoScroll = createEdgeAutoScroll(findScrollableParent(el));
    };
    const onOver = (e: DragEvent) => autoScroll?.update(e.clientY);
    const onEnd = () => {
      autoScroll?.stop();
      autoScroll = null;
      setDragOverSectionId(null);
      if (typeof document !== 'undefined') {
        document.querySelectorAll('[data-drag-over-pos], [data-touch-drag-over], [data-task-drop-section], [data-section-drag-over]').forEach(el => {
          el.removeAttribute('data-drag-over-pos');
          el.removeAttribute('data-touch-drag-over');
          el.removeAttribute('data-task-drop-section');
          el.removeAttribute('data-section-drag-over');
        });
      }
    };
    document.addEventListener('dragstart', onStart, true);
    document.addEventListener('dragover', onOver, true);
    document.addEventListener('dragend', onEnd, true);
    document.addEventListener('drop', onEnd, true);
    return () => {
      onEnd();
      document.removeEventListener('dragstart', onStart, true);
      document.removeEventListener('dragover', onOver, true);
      document.removeEventListener('dragend', onEnd, true);
      document.removeEventListener('drop', onEnd, true);
    };
  }, []);

  const handleReorderTasks = useCallback((sourceTaskId: string, targetTaskId: string, position: 'before' | 'after' = 'before') => {
    if (sourceTaskId === targetTaskId) return;
    const sourceIdx = visibleTasks.findIndex(t => t.id === sourceTaskId);
    const targetIdx = visibleTasks.findIndex(t => t.id === targetTaskId);
    if (sourceIdx === -1 || targetIdx === -1) return;

    const currentTasks = useAppStore.getState().tasks;
    // Verificar si el objetivo es descendiente de la tarea arrastrada (evitar ciclos)
    const isDescendant = (candidateId: string, rootId: string): boolean => {
      let curr = currentTasks[candidateId];
      const visited = new Set<string>();
      while (curr && curr.parentId) {
        if (curr.parentId === rootId) return true;
        if (visited.has(curr.parentId)) break;
        visited.add(curr.parentId);
        curr = currentTasks[curr.parentId];
      }
      return false;
    };

    if (isDescendant(targetTaskId, sourceTaskId)) {
      return; // No se puede soltar una tarea padre dentro de una de sus subtareas
    }

    if (sortBy !== 'manual') {
      setSortBy('manual');
    }

    const sourceTask = currentTasks[sourceTaskId] || visibleTasks[sourceIdx];
    const targetTask = currentTasks[targetTaskId] || visibleTasks[targetIdx];

    const hasChildren = Object.values(currentTasks).some(t => !t.deleted_at && t.parentId === sourceTaskId);

    // Mover la tarea fuente y todos sus descendientes visibles juntos como un bloque
    const clusterIds = new Set<string>([sourceTaskId]);
    Object.values(currentTasks).forEach(t => {
      if (!t.deleted_at && isDescendant(t.id, sourceTaskId)) {
        clusterIds.add(t.id);
      }
    });

    const clusterTasks = visibleTasks.filter(t => clusterIds.has(t.id));
    const reordered = visibleTasks.filter(t => !clusterIds.has(t.id));

    const newTargetIdx = reordered.findIndex(t => t.id === targetTaskId);
    if (newTargetIdx === -1) return;
    const insertIdx = position === 'after' ? newTargetIdx + 1 : newTargetIdx;
    reordered.splice(insertIdx, 0, ...clusterTasks);

    const taskUpdates: Record<string, Partial<TaskItem>> = {};

    if (sourceTask && targetTask) {
      const prevTask = insertIdx > 0 ? reordered[insertIdx - 1] : undefined;
      const nextTask = (insertIdx + clusterTasks.length < reordered.length) ? reordered[insertIdx + clusterTasks.length] : undefined;

      let newParentId: string | undefined = undefined;

      if (!hasChildren) {
        // Escenario 1: Soltado entre una tarea principal y su primera subtarea
        if (prevTask && nextTask && nextTask.parentId && nextTask.parentId === prevTask.id) {
          newParentId = prevTask.id;
        }
        // Escenario 2: Soltado entre dos subtareas del mismo padre
        else if (prevTask && nextTask && prevTask.parentId && nextTask.parentId && prevTask.parentId === nextTask.parentId) {
          newParentId = prevTask.parentId;
        }
        // Escenario 3: Soltado después de la última subtarea de un grupo → queda como tarea normal,
        // tras el grupo. (Entre dos subtareas ya lo cubre el escenario 2; para añadirla como subtarea
        // se suelta sobre el centro del padre.) Así llevar una tarea al final de la lista no la
        // convierte por sorpresa en subtarea de la última.
        else if (position === 'after' && targetTask.parentId) {
          newParentId = undefined;
        }
        // Escenario 4: Soltado antes de una subtarea, cuando el elemento anterior es el padre o un hermano
        else if (position === 'before' && targetTask.parentId && prevTask && (prevTask.id === targetTask.parentId || prevTask.parentId === targetTask.parentId)) {
          newParentId = targetTask.parentId;
        }
        // Escenario 5: Soltado después de un padre: permanece como tarea raíz (para anidar se suelta en el centro 'inside')
        else if (position === 'after' && !targetTask.parentId) {
          newParentId = undefined;


        }
        // Escenario 6: Soltado como tarea raíz ordinaria
        else {
          newParentId = undefined;
        }
      }

      // Seguridad total: newParentId nunca puede ser sourceTaskId ni ninguno de sus descendientes
      if (newParentId === sourceTaskId || (newParentId && clusterIds.has(newParentId))) {
        newParentId = undefined;
      }

      // Sincronizar sección, lista y frecuencia sin restricciones (incluye Smart Views y cambios de frecuencia en Limpieza)
      const effectiveParent = newParentId ? (currentTasks[newParentId] || visibleTasks.find(t => t.id === newParentId)) : undefined;
      const newCategoryId = effectiveParent?.categoryId || (isListView && currentList ? currentList.id : targetTask.categoryId || sourceTask.categoryId);

      // Determinar la sección o destino virtual exacto del punto de soltado
      let resolvedTargetSectionId: string | undefined = targetTask.sectionId;
      let resolvedTargetDropTarget: string | undefined;
      const targetFlatIdx = flattenedData.findIndex(item => item.type === 'task' && (item as any).task?.id === targetTaskId);
      if (!resolvedTargetSectionId || getPureCyclicPeriodicity((listSections || []).find(s => s.id === resolvedTargetSectionId)?.name || '')) {
        if (targetFlatIdx !== -1) {
          for (let i = targetFlatIdx - 1; i >= 0; i--) {
            const prevItem = flattenedData[i];
            if (prevItem.type === 'header') {
              if (prevItem.sectionId) {
                resolvedTargetSectionId = prevItem.sectionId;
              } else if (prevItem.dropTarget) {
                resolvedTargetDropTarget = prevItem.dropTarget;
              }
              break;
            }
          }
        }
      }

      const destSectionOrVirtual = effectiveParent
        ? effectiveParent.sectionId
        : (resolvedTargetSectionId || resolvedTargetDropTarget || null);
      const { patch, descendantPatch } = resolveTaskMovePatch(
        sourceTask,
        {
          listId: newCategoryId,
          sectionId: destSectionOrVirtual,
          parentId: newParentId ?? null,
          cycleId: effectiveParent
            ? (effectiveParent.cycle_id ?? null)
            : (destSectionOrVirtual ? undefined : (targetTask.cycle_id ?? null)),
          preserveCycleIfNonPeriodicTarget: !destSectionOrVirtual && targetTask.cycle_id === sourceTask.cycle_id,
        },
        { lists, listSections: listSections || [], cycles }
      );

      if (
        sourceTask.parentId !== patch.parentId ||
        sourceTask.categoryId !== patch.categoryId ||
        sourceTask.sectionId !== patch.sectionId ||
        sourceTask.cycle_id !== patch.cycle_id ||
        patch.title !== undefined
      ) {
        taskUpdates[sourceTaskId] = patch;

        // Mantener consistentes todas las subtareas descendientes de la tarea movida
        Object.values(currentTasks).forEach(c => {
          if (!c.deleted_at && isDescendant(c.id, sourceTaskId)) {
            taskUpdates[c.id] = descendantPatch;
          }
        });
      }
    }

    reorderTasks(reordered.map(t => t.id), Object.keys(taskUpdates).length > 0 ? taskUpdates : undefined);
    HapticService.selection();
  }, [visibleTasks, reorderTasks, sortBy, setSortBy, isListView, currentList, flattenedData, listSections, lists, cycles]);

  const handleReorderSections = useCallback((sourceSectionId: string, targetSectionId: string, position: 'before' | 'after' = 'before') => {
    if (sourceSectionId === targetSectionId) return;
    const currentListSections = (listSections || [])
      .filter(s => s.listId === currentList?.id && !s.deleted_at)
      .sort((a, b) => {
            const isYearA = /^\d{4}$/.test((a.name || '').trim());
            const isYearB = /^\d{4}$/.test((b.name || '').trim());
            if (isYearA && isYearB) {
              return Number(b.name.trim()) - Number(a.name.trim());
            }
            return (a.order ?? 0) - (b.order ?? 0);
          });

    const sourceIdx = currentListSections.findIndex(s => s.id === sourceSectionId);
    const targetIdx = currentListSections.findIndex(s => s.id === targetSectionId);
    if (sourceIdx === -1 || targetIdx === -1) return;

    const sourceSec = currentListSections[sourceIdx];
    const targetSec = currentListSections[targetIdx];

    // Verificar que targetSec no sea descendiente de sourceSec (evitar ciclos)
    const secMap = new Map(currentListSections.map(s => [s.id, s]));
    let isTargetDescendant = false;
    let curr = targetSec;
    const visited = new Set<string>();
    while (curr && curr.parentId) {
      if (curr.parentId === sourceSectionId) {
        isTargetDescendant = true;
        break;
      }
      if (visited.has(curr.parentId)) break;
      visited.add(curr.parentId);
      curr = secMap.get(curr.parentId)!;
    }
    if (isTargetDescendant) return;

    const reordered = [...currentListSections];
    const [removed] = reordered.splice(sourceIdx, 1);
    const newTargetIdx = reordered.findIndex(s => s.id === targetSectionId);
    const insertIdx = position === 'after' ? newTargetIdx + 1 : newTargetIdx;

    // Solo adoptar targetSec.parentId si es seguro y no apunta a sourceSec
    const safeParentId = (targetSec.parentId && targetSec.parentId !== sourceSectionId)
      ? targetSec.parentId
      : undefined;

    reordered.splice(insertIdx, 0, { ...removed, parentId: safeParentId });

    const updates = reordered.map((s, idx) => ({ id: s.id, order: idx }));
    reorderListSections(updates);
    if (sourceSec.parentId !== safeParentId) {
      updateListSection(sourceSec.id, { parentId: safeParentId });
    }
    HapticService.selection();
  }, [listSections, currentList?.id, reorderListSections, updateListSection]);

  // Hecho en su periodo: una compra mensual marcada este mes cuenta como pagada este mes (antes solo
  // restaba lo que quedaba hecho para siempre y el total no bajaba al ir marcando).
  const isDoneThisPeriod = useCallback((t: TaskItem) => (
    getEffectiveCycleId(t, listSections, lists)
      ? isCompletedInCurrentPeriod(t, cycles, listSections, lists, periodReferenceDate, viewRoutineSessionDates)
      : isTaskCompleted(t)
  ), [listSections, lists, cycles, periodReferenceDate, viewRoutineSessionDates]);

  // Calcular Resumen Financiero Total
  const totalCost = useMemo(() => {
    let sum = 0;
    const taskSet = isListView && currentList
      ? Object.values(tasks).filter(t => !t.deleted_at && (t.categoryId === currentList.id || (t as any).category_id === currentList.id))
      : viewTasks;
    taskSet.forEach(t => {
      if (t.price && !isDoneThisPeriod(t)) {
        sum += parseTaskPrice(t.price) * (t.quantity || 1);
      }
    });
    return sum;
  }, [viewTasks, isListView, currentList, tasks, isDoneThisPeriod]);

  const completedCost = useMemo(() => {
    let sum = 0;
    const taskSet = isListView && currentList
      ? Object.values(tasks).filter(t => !t.deleted_at && (t.categoryId === currentList.id || (t as any).category_id === currentList.id))
      : viewTasks;
    taskSet.forEach(t => {
      if (t.price && isDoneThisPeriod(t)) {
        sum += parseTaskPrice(t.price) * (t.quantity || 1);
      }
    });
    return sum;
  }, [viewTasks, isListView, currentList, tasks, isDoneThisPeriod]);


  // Número del título: como en la barra lateral (lo hecho en su periodo no cuenta)
  const titleCount = useMemo(() => new Set(headerTasks.filter(t => {
    if (currentCycle && isGymTask(t, lists)) return false;
    if (trainingPlan && t.isRest) return false; // los descansos no son ejercicios pendientes
    return !isCompletedInCurrentPeriod(t, cycles, listSections, lists, periodReferenceDate, viewRoutineSessionDates);
  }).map(t => t.id)).size, [headerTasks, trainingPlan, currentCycle, cycles, listSections, lists, periodReferenceDate, viewRoutineSessionDates]);
  const completedVisibleCount = useMemo(() => new Set(headerTasks.filter(t => {
    if (currentCycle && isGymTask(t, lists)) return false;
    if (trainingPlan && t.isRest) return false;
    return isTaskActuallyCompletedInCurrentPeriod(t, cycles, listSections, lists, periodReferenceDate, viewRoutineSessionDates);
  }).map(t => t.id)).size, [headerTasks, trainingPlan, currentCycle, cycles, listSections, lists, periodReferenceDate, viewRoutineSessionDates]);

  const cycleBreakdown = useMemo(() => {
    if (!currentCycle || cycleViewMode !== 'full_routine') return undefined;

    const pending = viewTasks.filter(t => !isCompletedInCurrentPeriod(t, cycles, listSections, lists, periodReferenceDate, viewRoutineSessionDates));
    const groups = new Map<string, { cycleId: string; cycleName: string; color?: string; count: number; durationMinutes: number; daysValue: number }>();

    for (const t of pending) {
      if (isGymTask(t, lists)) continue;
      const effId = getEffectiveCycleId(t, listSections, lists) || t.cycle_id || currentCycle.id;
      const cycleObj = cycles.find(c => c.id === effId);
      const cycleName = cycleObj?.name || (effId === 'cycle_day' ? 'Diarias' : effId === 'cycle_week' ? 'Semanales' : effId === 'cycle_month' ? 'Mensuales' : effId === 'cycle_year' ? 'Anuales' : 'Otras');
      const color = cycleObj?.color || (effId === 'cycle_day' ? '#ff9500' : effId === 'cycle_week' ? '#007aff' : effId === 'cycle_month' ? '#af52de' : effId === 'cycle_year' ? '#34c759' : undefined);
      const daysVal = cycleObj?.daysValue || (effId === 'cycle_day' ? 1 : effId === 'cycle_week' ? 7 : effId === 'cycle_month' ? 30 : effId === 'cycle_year' ? 365 : 999);

      const dur = getTaskDuration(t, listSections, lists).activeMinutes;
      const current = groups.get(effId) || { cycleId: effId, cycleName, color, count: 0, durationMinutes: 0, daysValue: daysVal };
      current.count += 1;
      current.durationMinutes += dur;
      groups.set(effId, current);
    }

    const own = groups.get(currentCycle.id) || { cycleId: currentCycle.id, cycleName: currentCycle.name, color: currentCycle.color, count: 0, durationMinutes: 0, daysValue: currentCycle.daysValue };
    let accumulatedCount = 0;
    let accumulatedDurationMinutes = 0;

    const sortedGroups = Array.from(groups.values()).sort((a, b) => b.daysValue - a.daysValue);

    for (const grp of sortedGroups) {
      if (grp.cycleId !== currentCycle.id) {
        accumulatedCount += grp.count;
        accumulatedDurationMinutes += grp.durationMinutes;
      }
    }

    if (accumulatedCount === 0) return undefined;

    return {
      ownCount: own.count,
      accumulatedCount,
      ownDurationMinutes: own.durationMinutes,
      accumulatedDurationMinutes,
      details: sortedGroups
    };
  }, [currentCycle, cycleViewMode, viewTasks, cycles, listSections, lists, periodReferenceDate, viewRoutineSessionDates]);

  // Vistas sin desglose por frecuencia: la duración total se reparte en puntuales y frecuencias (si hay mezcla).
  const viewMixParts = useMemo(
    () => (currentCycle || cycleBreakdown || isShoppingList(currentView, currentList) ? null : buildMixParts(viewTasks, listSections, lists, cycles, periodReferenceDate)),
    [currentCycle, cycleBreakdown, currentView, currentList, viewTasks, listSections, lists, cycles, periodReferenceDate]
  );

  // Las tareas de una sección se alinean con su título (como en Recordatorios): la sangría solo expresa
  // el anidamiento de subtareas, no la profundidad de la sección que las contiene.
  // Frecuencia en la fila: en una sección donde todas comparten frecuencia no aporta nada; si se mezclan,
  // se escribe («Mensual») para distinguirlas; en las listas inteligentes basta el glifo.
  const { taskIndentLevels, mixedFrequencyIndexes } = useMemo(() => {
    const levels = new Map<number, number>();
    const mixed = new Set<number>();
    // Cada tramo entre cabeceras toma como base la profundidad mínima de sus tareas.
    let segment: { index: number; depth: number; kind: string }[] = [];
    const flush = () => {
      if (!segment.length) return;
      const base = Math.min(...segment.map(row => row.depth));
      const roots = segment.filter(row => row.depth === base);
      const isMixed = new Set(roots.map(row => row.kind)).size > 1;
      for (const row of segment) {
        levels.set(row.index, row.depth - base);
        if (isMixed && row.depth === base) mixed.add(row.index);
      }
      segment = [];
    };
    flattenedData.forEach((item: VirtualItemType, index: number) => {
      if (item.type === 'header') flush();
      else if (item.type === 'task') segment.push({ index, depth: item.depth, kind: getTaskPeriodicity(item.task, listSections, lists) || 'none' });
    });
    flush();
    return { taskIndentLevels: levels, mixedFrequencyIndexes: mixed };
  }, [flattenedData, listSections, lists]);

  // Group flattenedData into sections to enable native multi-tier CSS sticky push effect between sections
  const sectionGroups = useMemo(() => {
    interface SubSectionGroup {
      key: string;
      subHeaderItem?: { item: VirtualItemType; index: number };
      items: { item: VirtualItemType; index: number }[];
    }

    interface MasterSectionGroup {
      key: string;
      depth: number;
      headerItem?: { item: VirtualItemType; index: number };
      items: { item: VirtualItemType; index: number }[];
      subGroups: SubSectionGroup[];
    }

    const groups: MasterSectionGroup[] = [];

    let currentMasterGroup: MasterSectionGroup | null = null;
    let currentSubGroup: SubSectionGroup | null = null;
    const seenGroupKeys = new Map<string, number>();
    const uniqueGroupKey = (base: string) => {
      const count = seenGroupKeys.get(base) || 0;
      seenGroupKeys.set(base, count + 1);
      return count === 0 ? base : `${base}#${count}`;
    };

    for (let i = 0; i < flattenedData.length; i++) {
      const item = flattenedData[i];
      if (item.type === 'page-header') {
        if (currentMasterGroup) {
          groups.push(currentMasterGroup);
          currentMasterGroup = null;
          currentSubGroup = null;
        }
        groups.push({
          key: 'page-header-group',
          depth: 0,
          items: [{ item, index: i }],
          subGroups: []
        });
      } else if (item.type === 'gym-active-header' || item.type === 'gym-other-routines') {
        if (currentMasterGroup) {
          groups.push(currentMasterGroup);
          currentMasterGroup = null;
          currentSubGroup = null;
        }
        groups.push({
          key: uniqueGroupKey(`group-${item.type}`),
          depth: 0,
          items: [{ item, index: i }],
          subGroups: []
        });
      } else if (item.type === 'header') {
        const itemDepth = item.depth ?? 0;
        if (itemDepth === 0) {
          if (currentMasterGroup) {
            groups.push(currentMasterGroup);
          }
          currentMasterGroup = {
            key: uniqueGroupKey(`master-group-${item.category || ''}-${item.sectionId || ''}`),
            depth: 0,
            headerItem: { item, index: i },
            items: [],
            subGroups: []
          };
          currentSubGroup = null;
        } else {
          // Sub-header (depth > 0, e.g. room like "Cocina", "Baño")
          if (currentMasterGroup) {
            currentSubGroup = {
              key: uniqueGroupKey(`sub-group-${item.category || ''}-${item.sectionId || ''}`),
              subHeaderItem: { item, index: i },
              items: []
            };
            currentMasterGroup.subGroups.push(currentSubGroup);
          } else {
            currentMasterGroup = {
              key: uniqueGroupKey(`master-group-${item.category || ''}-${item.sectionId || ''}`),
              depth: itemDepth,
              headerItem: { item, index: i },
              items: [],
              subGroups: []
            };
            currentSubGroup = null;
          }
        }
      } else {
        if (currentSubGroup) {
          currentSubGroup.items.push({ item, index: i });
        } else if (currentMasterGroup) {
          currentMasterGroup.items.push({ item, index: i });
        } else {
          currentMasterGroup = {
            key: uniqueGroupKey('group-no-header'),
            depth: 0,
            items: [{ item, index: i }],
            subGroups: []
          };
          currentSubGroup = null;
        }
      }
    }

    if (currentMasterGroup) {
      groups.push(currentMasterGroup);
    }

    return groups;
  }, [flattenedData]);

  // 2. Scroll Container & Item Keys (Refactored to native fluid block layout for zero-overlap & perfect touch scroll)
  const parentRef = useRef<HTMLDivElement>(null);
  const scrollContentRef = useRef<HTMLDivElement>(null);
  const [needsBottomPadding, setNeedsBottomPadding] = useState(false);

  // Al cambiar de lista, el contenido entra con un fundido corto (sin remontar nada: solo una
  // animación del contenedor) y el scroll vuelve arriba, como al abrir otra lista en Recordatorios.
  const lastViewRef = useRef(currentView);
  useEffect(() => {
    if (lastViewRef.current === currentView) return;
    lastViewRef.current = currentView;
    parentRef.current?.scrollTo({ top: 0 });
    const el = scrollContentRef.current;
    const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (!el || reduce || typeof el.animate !== 'function') return;
    el.animate(
      [{ opacity: 0 }, { opacity: 1 }],
      { duration: 180, easing: 'cubic-bezier(0.25, 1, 0.5, 1)' }
    );
  }, [currentView]);

  // Dynamic clearance for floating dock: only add bottom padding when content naturally exceeds or approaches the viewport
  useEffect(() => {
    const checkOverflow = () => {
      if (!parentRef.current || !scrollContentRef.current) return;
      const parentH = parentRef.current.clientHeight;
      const contentH = scrollContentRef.current.scrollHeight;
      setNeedsBottomPadding(contentH > parentH - 90);
    };

    checkOverflow();

    const parentEl = parentRef.current;
    const contentEl = scrollContentRef.current;
    if (!parentEl || !contentEl) return;

    const ro = new ResizeObserver(() => {
      checkOverflow();
    });
    ro.observe(parentEl);
    ro.observe(contentEl);

    return () => ro.disconnect();
  }, [flattenedData.length, currentView]);

  // Reset scroll position to top instantly whenever navigating to a different view or list
  useEffect(() => {
    if (parentRef.current) {
      parentRef.current.scrollTo({ top: 0, behavior: 'instant' as any });
      setScrollTop(0);
      setIsScrolled(false);
    }
  }, [currentView]);

  const getItemKey = useCallback((item: VirtualItemType, index: number) => {
    if (!item) return `empty-${index}`;
    if (item.type === 'page-header') return 'page-header';
    if (item.type === 'header') return `header-${item.category || ''}-${item.sectionId || ''}`;
    if (item.type === 'empty-section') return `empty-${item.category || ''}-${item.sectionId || ''}`;
    if (item.type === 'task') return (item as any).isUpNext ? `task-upnext-${item.task.id}` : `task-${item.task.id}`;
    return `item-${index}`;
  }, []);

  const currentListType = getListType(currentList, currentView);
  const isRoutine = doesListSupportSequenceMode(currentListType) || isRoutineList(currentView, currentList);
  const isVital = isVitalHabitsList(currentView) || isVitalHabitsList(currentList?.id);
  const isCareList = currentList?.id === 'care' || (currentList?.name || '').toLowerCase() === 'bienestar' || (currentList?.name || '').toLowerCase() === 'care';
  const showMoodCheckIn = isVital || isCareList;
  const isShopping = isShoppingList(currentView, currentList);
  const isLibrary = currentListType === 'library' || isLifeLibraryList(currentView, currentList);
  const isGoals = currentListType === 'goals' || isGoalsList(currentView, currentList);
  const hasDurationToRun = Boolean(viewTasksDuration && viewTasksDuration.activeMinutes > 0);
  // Las vistas de frecuencia (Diarias, Semanales…) son justo donde más sentido tiene «empezar»:
  // la lista entera, una sección o una tarea suelta. Antes solo se ofrecía en listas de rutinas.
  const isFrequencyView = currentView.startsWith('cycle_');
  const canRunExecutionMode = (isRoutine || isFrequencyView) && hasDurationToRun && !isShopping && !isVital && !isLibrary && !isGoals;
  // Empezar una tarea suelta: disponible en listas de rutinas y en las vistas de frecuencia
  const canStartIndividualTasks = isRoutine || isFrequencyView;
  const handleStartTask = useCallback((task: TaskItem) => {
    onStartSequence?.([task.id], task.title);
  }, [onStartSequence]);


  const renderTask = useCallback((task: TaskItem, itemStyle: React.CSSProperties, index: number, depth: number, isFirst: boolean, isLast: boolean, previousTaskId?: string, itemKey?: React.Key, referenceDate?: Date, contextPeriodicity?: PeriodicityType | null, sessionDates?: Set<string>) => {
    const routineDates = sessionDates ?? viewRoutineSessionDates;
    let taskReferenceDate = referenceDate;
    if (routineDates && !isTaskActuallyCompletedInCurrentPeriod(task, cycles, listSections, lists, referenceDate ?? periodReferenceDate)) {
      const sessionMark = task.completionHistory?.findLast(ts => routineDates.has(new Date(ts).toDateString()));
      if (sessionMark !== undefined) taskReferenceDate = new Date(sessionMark);
    }
    const childCount = childCountByTaskId.get(task.id) || 0;
    const hasChildren = childCount > 0;
    const isExpanded = !isCatCollapsed(`task_${task.id}`);
    const taskIdxInVisible = visibleIndexById.get(task.id) ?? -1;
    const canMoveUp = taskIdxInVisible > 0;
    const canMoveDown = taskIdxInVisible >= 0 && taskIdxInVisible < visibleTasks.length - 1;

    return (
      <div
        key={itemKey ?? `task-${task.id}`}
        data-index={index}
        data-task-id={task.id}
        style={{ ...itemStyle, margin: 0, padding: '0 16px', boxSizing: 'border-box' }}
      >
        <div style={{ position: 'relative', width: '100%', boxSizing: 'border-box' }}>
          <TaskCard 
            task={task}
            virtualStyle={{ margin: 0, padding: 0, boxSizing: 'border-box' }}
            indent={depth * (isMobile ? 24 : 28)}
            onToggle={handleToggleTask}
            onDelete={handleDeleteTask}
            onOpenZenMode={onOpenZenMode}
            onEdit={onEditTask || NOOP}
            index={index}
            // Las tareas se agrupan bajo la cabecera de su lista: repetirla en cada fila sobra.
            showListName={false}
            hideDueDate={currentView === 'smart_today'}
            frequencyMode={currentView.startsWith('cycle_') || depth > 0 ? 'none' : isSmartView ? 'glyph' : mixedFrequencyIndexes.has(index) ? 'label' : 'none'}
            isFirstInSection={isFirst}
            isLastInSection={isLast}
            previousTaskId={previousTaskId}
            onNavigateView={onSelectView}
            onPersonClick={(p) => setSelectedPersonForProfile(p)}
            isGracePeriod={recentlyCompletedIds.includes(task.id)}
            onMoveUp={handleMoveTaskUp}
            onMoveDown={handleMoveTaskDown}
            canMoveUp={canMoveUp}
            canMoveDown={canMoveDown}
            onReorderTasks={handleReorderTasks}
            onStartTask={canStartIndividualTasks ? handleStartTask : undefined}
            isSelected={selectedTaskIds.has(task.id)}
            onToggleSelect={handleToggleSelectTask}
            isSelectionMode={selectedTaskIds.size > 0 || isExplicitSelectionMode}
            referenceDate={taskReferenceDate}
            contextPeriodicity={contextPeriodicity}
            sessionDates={sessionDates ?? viewRoutineSessionDates}
            {...({
            hasChildren,
            childCount,
              isExpanded,
              onToggleExpand: () => toggleCategory(`task_${task.id}`)
            } as any)}
          />
        </div>
      </div>
    );
  }, [childCountByTaskId, mixedFrequencyIndexes, isSmartView, visibleIndexById, isCatCollapsed, toggleCategory, handleToggleTask, handleDeleteTask, onOpenZenMode, onEditTask, onSelectView, currentView, setSelectedPersonForProfile, recentlyCompletedIds, visibleTasks, handleMoveTaskUp, handleMoveTaskDown, handleReorderTasks, canStartIndividualTasks, handleStartTask, selectedTaskIds, handleToggleSelectTask, isMobile, isExplicitSelectionMode, viewRoutineSessionDates, cycles, listSections, lists, periodReferenceDate]);

  const CycleIcon = currentCycle ? getCycleIcon(currentCycle.icon) : null;
  const smartListInfo = !isSmartView ? null
    : viewTag ? { id: currentView, name: `#${viewTag}`, icon: Hash, color: '#5856d6' }
      : customSmartList ? { id: currentView, name: customSmartList.name, icon: getListIcon(customSmartList.icon), color: customSmartList.color }
        : SMART_LISTS.find(l => l.id === currentView);
  const SmartIcon = smartListInfo ? smartListInfo.icon : null;
  // «Todos» es gris grafito: sobre negro no se lee, así que en oscuro usa un gris claro (--smart-all-color).
  const viewColorRaw = currentView === 'TRASH' ? '#8e8e93' : isSmartView ? (smartListInfo?.color || SMART_COLORS[currentView] || 'var(--accent-primary)') : (isListView && currentList) ? (currentList.color || 'var(--accent-primary)') : isFolderView ? (lists?.find(l => l.id === currentView.replace('folder_', ''))?.color || 'var(--accent-primary)') : currentCycle ? (currentCycle.color || getReservedFrequencyColor(currentCycle.id)) : 'var(--accent-primary)';
  const viewColor = viewColorRaw === '#48484a' ? 'var(--smart-all-color, #48484a)' : viewColorRaw;

  const getTitle = () => {
    if (currentView === 'TRASH') return 'Papelera';
    if (isSmartView) return smartListInfo?.name || 'Recordatorios';
    if (isFolderView) return currentList?.name || 'Carpeta';
    if (isListView) {
      if (currentList) return currentList.name;
      // La Bandeja de entrada es una lista virtual: no tiene objeto propio en `lists`.
      return currentView === 'list_inbox' ? 'Bandeja de entrada' : 'Lista';
    }
    return currentCycle?.name || 'Frecuencia';
  };

  const isRoutineView = Boolean(currentCycle || isLimpiezaList(currentList?.id, currentList) || isRoutineList(currentList?.id, currentList) || currentList?.id === 'list_quehaceres');
  const viewPendingRoutineTasks = viewTasks.filter(t => !isTaskCompleted(t) && !isCompletedInCurrentPeriod(t, cycles, listSections, lists, periodReferenceDate, viewRoutineSessionDates) && !isVitalHabitTask(t));
  const allViewSkipped = viewTasks.length > 0 && viewTasks.every(t => isSkippedInCurrentPeriod(t, cycles, listSections, lists, periodReferenceDate));
  const canSkipView = isRoutineView && (allViewSkipped || viewPendingRoutineTasks.length > 0);
  const viewSkipLabel = currentCycle ? currentCycle.name.toLowerCase() : currentList ? currentList.name : 'este período';

  return (
    <main className="main-content" style={{ display: 'flex', flexDirection: 'column', height: '100dvh', overflow: 'hidden', overflowX: 'hidden', overscrollBehaviorX: 'none', position: 'relative' }}>
      {/* Sticky Glass Top Bar */}
      <MainGlassHeader
        cycleViewLayout={currentCycle || isLimpiezaList(currentList?.id, currentList) ? cycleViewLayout : undefined}
        onToggleCycleViewLayout={currentCycle || isLimpiezaList(currentList?.id, currentList) ? toggleCycleViewLayout : undefined}
        canSkipView={canSkipView}
        allViewSkipped={allViewSkipped}
        viewSkipLabel={viewSkipLabel}
        accentColor={viewColor}
        onDuplicateList={currentList ? () => {
          const copyId = duplicateList(currentList.id);
          if (!copyId) return;
          onSelectView?.(`list_${copyId}`);
          showUndoToast(`«${currentList.name}» duplicada`, () => {
            onSelectView?.(`list_${currentList.id}`);
            useAppStore.getState().removeList(copyId);
          });
        } : undefined}
        onToggleSkipView={() => {
          if (allViewSkipped) {
            const allIds = viewTasks.map(t => t.id);
            setSectionTasksSkipped(allIds, false, periodReferenceDate);
            showUndoToast(`Omisión de «${getTitle()}» deshecha`, () => setSectionTasksSkipped(allIds, true, periodReferenceDate));
          } else {
            const targetIds = viewPendingRoutineTasks.map(t => t.id);
            if (targetIds.length === 0) return;
            setSectionTasksSkipped(targetIds, true, periodReferenceDate);
            showUndoToast(`«${getTitle()}» omitido en este período`, () => setSectionTasksSkipped(targetIds, false, periodReferenceDate));
          }
        }}
        isScrolled={isScrolled}
        scrollTop={scrollTop}
        isMobile={isMobile}
        onBackToSidebar={onBackToSidebar}
        isSmartView={isSmartView}
        isListView={isListView}
        isFolderView={isFolderView}
        currentView={currentView}
        currentList={currentList}
        title={getTitle()}
        isMenuOpen={isMenuOpen}
        setIsMenuOpen={setIsMenuOpen}
        resolvedShowCompleted={resolvedShowCompleted}
        toggleShowCompleted={toggleShowCompleted}
        resolvedShowRest={resolvedShowRest}
        toggleShowRest={toggleShowRest}
        sortBy={sortBy}
        setSortBy={setSortBy}
        canUseRoutineOrder={isLimpiezaList(currentList?.id, currentList)}
        updateList={updateList}
        setIsListConfigOpen={setIsListConfigOpen}
        onOpenGymRoutineModal={() => setIsGymRoutineModalOpen(true)}
        onAddSection={handleAddSection}
        completedCount={totalCompletedInCurrentView || completedVisibleCount}
        showProminentStartButton={canRunExecutionMode}
        startDuration={canRunExecutionMode ? viewTasksDuration?.formattedActive : undefined}
        isStartDisabled={!viewTasks.some(t => !isTaskCompleted(t))}
        onStartSequence={onStartSequence && canRunExecutionMode ? () => {
          const pendingTasks = viewTasks.filter(t => !isTaskCompleted(t) && !isCompletedInCurrentPeriod(t, cycles, listSections, lists, periodReferenceDate, viewRoutineSessionDates) && !isVitalHabitTask(t));
          // En un programa por días solo entra el día de hoy (y lo común: calentamiento, core, estiramientos).
          const queue = trainingPlan ? orderTrainingSession(trainingPlan, pendingTasks, listSections) : pendingTasks;
          if (queue.length > 0) {
            const dayName = trainingPlan ? listSections.find(sec => sec.id === trainingPlan.currentId)?.name : undefined;
            onStartSequence(queue.map(t => t.id), dayName ? `${getTitle()} · ${dayName}` : getTitle(), viewColor);
          }
        } : undefined}
        onExportIcs={() => {
          downloadIcsFile(viewTasks, `${getTitle().toLowerCase().replace(/\s+/g, '_')}.ics`, getTitle());
          window.dispatchEvent(new CustomEvent('show-toast', { detail: `Calendario "${getTitle()}" (.ics) descargado` }));
        }}
        onExportPdf={() => {
          const total = viewTasks.length;
          const completed = viewTasks.filter(t => isTaskCompleted(t)).length;
          const pending = total - completed;
          const totalCost = viewTasks.reduce((acc, t) => acc + (t.price ? parseTaskPrice(t.price) * (t.quantity || 1) : 0), 0);

          exportReportToPdf({
            title: getTitle(),
            subtitle: `Lista de recordatorios — ${total} elementos`,
            stats: [
              { label: 'Total Recordatorios', value: total },
              { label: 'Completados', value: completed },
              { label: 'Pendientes', value: pending },
              ...(totalCost > 0 ? [{ label: 'Coste Total', value: `${totalCost.toFixed(2)} €` }] : [])
            ],
            items: viewTasks.map(t => ({
              title: t.title,
              status: t.status,
              dueDate: t.dueDate ? new Date(t.dueDate).toLocaleDateString('es-ES') : undefined,
              price: t.price,
              duration: t.duration,
              notes: t.description
            }))
          });
        }}
        onOpenIntegrations={() => window.dispatchEvent(new CustomEvent('open-integrations-modal'))}
      />

      {/* Main Scrollable View */}
      {(() => {
        const hasSections = flattenedData.some((item: VirtualItemType) => item.type === 'header' || item.type === 'empty-section');
        // Vacía también cuando hay tareas que la vista no pinta (hábitos vitales, gimnasio en Diario…):
        // si solo queda la cabecera, se explica en vez de dejar la pantalla en blanco.
        const onlyHeader = flattenedData.every((item: VirtualItemType) => item.type === 'page-header');
        const isActuallyEmpty = !isCalendarView && (onlyHeader || (visibleTasks.length === 0 && smartTasks.length === 0 && !hasSections));
        return (
          <div 
            ref={parentRef}
            className="content-scroll" 
            data-testid="content-scroll-container"
            onScroll={(e) => {
              const top = e.currentTarget.scrollTop;
              const clamped = Math.min(80, Math.max(0, top));
              setScrollTop(clamped);
              setIsScrolled(top > 32);
            }}
            style={{
              flex: 1,
              overflowY: isActuallyEmpty ? 'hidden' : 'auto',
              overflowX: 'hidden',
              width: '100%',
              overscrollBehaviorY: isActuallyEmpty ? 'none' : 'contain',
              touchAction: isActuallyEmpty ? 'none' : 'auto',
              position: 'relative',
              display: isActuallyEmpty ? 'flex' : 'block',
              flexDirection: isActuallyEmpty ? 'column' : undefined,
            }}
          >
            <div 
              ref={scrollContentRef}
              style={{
                width: '100%',
                position: 'relative',
                boxSizing: 'border-box',
                flex: isActuallyEmpty ? 1 : undefined,
                display: isActuallyEmpty ? 'flex' : undefined,
                flexDirection: isActuallyEmpty ? 'column' : undefined
              }}
            >
              {(currentView === 'smart_today' || isListView) && (
                <div style={{ padding: '0 16px' }}><InsightCard scope={['task', 'list']} /></div>
              )}
              {sectionGroups.map((group, groupIndex) => {
                const renderItem = (item: any, index: number) => {
                  const data = item as any;
                  const itemKey = getItemKey(item, index);
                  const itemStyle: React.CSSProperties = {
                    width: '100%',
                    boxSizing: 'border-box'
                  };

                  if (data.type === 'page-header') {
                    return (
                      <div key={itemKey} data-index={index} style={{ ...itemStyle, padding: 0 }}>
                        <MainPageHeader
                          scrollTop={scrollTop}
                          isMobile={isMobile}
                          onBackToSidebar={onBackToSidebar}
                          onNavigateView={onSelectView}
                          currentList={currentList}
                          setIsListConfigOpen={setIsListConfigOpen}
                          viewColor={viewColor}
                          CycleIcon={CycleIcon}
                          SmartIcon={SmartIcon}
                          smartListInfo={smartListInfo}
                          isEditingCycle={isEditingCycle}
                          currentCycle={currentCycle}
                          cycleEditName={cycleEditName}
                          setCycleEditName={setCycleEditName}
                          updateCycle={updateCycle}
                          setIsEditingCycle={setIsEditingCycle}
                          getTitle={getTitle}
                          currentView={currentView}
                          totalCost={totalCost}
                          completedCost={completedCost}
                          totalDuration={!isShoppingList(currentView, currentList) ? viewTasksDuration : undefined}
                          completedDuration={!isShoppingList(currentView, currentList) ? viewCompletedTasksDuration : undefined}
                          activeVisibleCount={titleCount}
                          completedVisibleCount={completedVisibleCount}
                          cycleBreakdown={cycleBreakdown}
                          mixParts={viewMixParts}
                          setConfirmProps={setConfirmProps}
                          setIsConfirmOpen={setIsConfirmOpen}
                          deleteCycle={deleteCycle}
                          sortBy={sortBy}
                          setSortBy={setSortBy}
                          defaultSortBy={isLimpiezaList(currentList?.id, currentList) ? 'routine' : 'manual'}
                          lifeLogViewMode={lifeLogViewMode}
                          setLifeLogViewMode={setLifeLogViewMode}
                          handleOpenMonthlySummary={handleOpenMonthlySummary}
                          allTasksArray={allTasksArray}
                          extractPeopleFromText={extractPeopleFromText}
                          selectedPersonFilter={selectedPersonFilter}
                          setSelectedPersonFilter={setSelectedPersonFilter}
                          flashbackMemories={flashbackMemories}
                          onEditTask={(taskId) => onEditTask?.(taskId)}
                          caducidadesStats={caducidadesStats}
                          cycleRoutineMode={currentCycle ? cycleViewMode : undefined}
                          onToggleCycleRoutineMode={currentCycle ? toggleCycleGeneralMode : undefined}
                          cycleViewLayout={currentCycle || isLimpiezaList(currentList?.id, currentList) ? cycleViewLayout : undefined}
                          roomFreqSplit={roomFreqSplit}
                          onToggleRoomFreqSplit={currentCycle || isLimpiezaList(currentList?.id, currentList) ? toggleRoomFreqSplit : undefined}
                          onToggleCycleViewLayout={currentCycle || isLimpiezaList(currentList?.id, currentList) ? toggleCycleViewLayout : undefined}
                          gymViewMode={isGymList ? (currentList?.gymViewMode || 'days') : undefined}
                          onToggleGymViewMode={isGymList && currentList ? (mode) => setListGymViewMode(currentList.id, mode) : undefined}
                          supportsEmergencyMode={supportsEmergencyMode}
                          isEmergencyModeActive={isEmergencyActive}
                          onToggleEmergencyMode={supportsEmergencyMode && currentList && emergencyEval
                            ? () => setListEmergencyMode(currentList.id, !isEmergencyActive, emergencyEval.monthKey)
                            : undefined}
                          onStartSequence={onStartSequence && canRunExecutionMode ? () => {
                            const pendingTasks = visibleTasks.filter(t => !isTaskCompleted(t) && !isVitalHabitTask(t));
                            if (pendingTasks.length > 0) {
                              onStartSequence(pendingTasks.map(t => t.id), getTitle(), viewColor);
                            }
                          } : undefined}
                        />
                        {isEmergencyActive && emergencyEval && currentList && (
                          <div style={{ padding: '0 16px' }}>
                            <EmergencyModeBanner
                              evaluation={emergencyEval}
                              onToggleEssential={(taskId) => toggleTaskEssential(taskId)}
                              onExitEmergency={() => setListEmergencyMode(currentList.id, false)}
                            />
                          </div>
                        )}
                        {isListView && currentList && isShoppingList(currentView, currentList) && Boolean(currentList.monthlyBudget) && (
                          <ShoppingBudget tasks={allTasksArray.filter(t => t.categoryId === currentList.id)} budget={currentList.monthlyBudget!} />
                        )}
                        {isGymList && currentList && Boolean(currentList.weeklyGoalDays) && (
                          <GymWeek tasks={allTasksArray.filter(t => t.categoryId === currentList.id)} goal={currentList.weeklyGoalDays!} />
                        )}
                        {currentView === 'smart_today' && (
                          <>
                            <DailyBriefingBanner onOpenTask={onEditTask} onStartTask={onOpenZenMode} onSelectView={onSelectView} />
                          </>
                        )}
                        {showMoodCheckIn && (
                          <DailyMoodCheckInCard referenceDate={periodReferenceDate} />
                        )}
                        {isCalendarView && (
                          <Suspense fallback={null}>
                            <CalendarView onSelectView={(view: string) => onSelectView?.(view)} onEditTask={(taskId: string) => onEditTask?.(taskId)} />
                          </Suspense>
                        )}
                      </div>
                    );
                  } else if (data.type === 'header') {
                    // Editable (renombrar, menú, moverla) solo si es una sección guardada; soltar tareas encima,
                    // en todas las secciones guardadas y virtuales (frecuencias, estancias, listas, franjas).
                    const dropKey = data.sectionId || data.dropTarget;
                    const canDropTasks = Boolean(dropKey && currentView !== 'TRASH');
                    const isCustomSection = Boolean(data.sectionId && !isVirtualRoomSection(data.sectionId));
                    const isDraggingOver = Boolean(dropKey && dragOverSectionId === dropKey && canDropTasks);

                    const showDivider = index > 0 && flattenedData[index - 1]?.type !== 'page-header';
                    const sectionTasks = (data.category ? renderedSectionTasks[data.category] : null) || groupedTasks[data.category] || [];
                    const isSectionSkipped = sectionTasks.length > 0 && sectionTasks.every((t: TaskItem) => isSkippedInCurrentPeriod(t, cycles, listSections, lists, periodReferenceDate));
                    const isCleaningSection = isLimpiezaList(currentView, currentList) || isLimpiezaList(data.category);
                    const sectionWeeklyActivity = calculateWeeklyActivityDays(sectionTasks, { referenceDate: periodReferenceDate, kind: isCleaningSection ? 'cleaning' : undefined, untrackedUntil: currentList?.untrackedUntil });
                    const sectionTotal = sectionTasks.reduce((sum: number, t: TaskItem) => sum + (t.price && !isDoneThisPeriod(t) ? parseTaskPrice(t.price) * (t.quantity || 1) : 0), 0);
                    const sectionCompletedTotal = sectionTasks.reduce((sum: number, t: TaskItem) => sum + (t.price && isDoneThisPeriod(t) ? parseTaskPrice(t.price) * (t.quantity || 1) : 0), 0);
                    const sectionPendingTaskIds = (data.sectionTaskIds ? data.sectionTaskIds.filter((id: string) => tasks[id] && !isVitalHabitTask(tasks[id])) : null) || sectionTasks.filter((t: TaskItem) => !isTaskCompleted(t) && !isVitalHabitTask(t)).map((t: TaskItem) => t.id);
                    const tasksForSection = data.sectionTaskIds && data.sectionTaskIds.length > 0
                      ? data.sectionTaskIds.map((id: string) => tasks[id]).filter(Boolean)
                      : sectionTasks;
                    const activeMode = sectionRoutineModes[data.category] || data.routineMode || 'only_section';
                    const sectionDurationSummary = !isShoppingList(currentView, currentList) ? (data.routineDurations
                      ? (activeMode === 'full_routine' ? data.routineDurations.full : data.routineDurations.only)
                      : calculateTasksDuration(tasksForSection, listSections, lists, cycles, periodReferenceDate, data.sessionDates ?? viewRoutineSessionDates)) : undefined;
                    const sectionCompletedDurationSummary = !isShoppingList(currentView, currentList)
                      ? calculateCompletedTasksDuration(tasksForSection, listSections, lists, cycles, periodReferenceDate, data.sessionDates ?? viewRoutineSessionDates)
                      : undefined;
                    // Con «+ Diarias» ya hay desglose por frecuencia; si no, se reparte por tipo de tarea (solo en listas sin periodicidad fija).
                    const sectionMixParts = !isShoppingList(currentView, currentList) && !data.periodicity && !(activeMode === 'full_routine' && data.routineParts)
                      ? buildMixParts(tasksForSection, listSections, lists, cycles, periodReferenceDate, data.sessionDates ?? viewRoutineSessionDates)
                      : null;
                    return (
                      <MainSectionHeader
                        key={itemKey}
                        data={data}
                        itemKey={itemKey}
                        index={index}
                        itemStyle={itemStyle}
                        showDivider={showDivider}
                        isActiveGymDay={Boolean(trainingPlan && data.sectionId === trainingPlan.currentId)}
                        isGymSection={isCustomSection && checkIsGymList(currentList?.id, currentList)}
                        isCustomSection={isCustomSection}
                        canDropTasks={canDropTasks}
                        isDraggingOver={isDraggingOver}
                        isCatCollapsed={isCatCollapsed}
                        toggleCategory={toggleCategory}
                        sectionMenuId={sectionMenuId}
                        setSectionMenuId={setSectionMenuId}
                        setDragOverSectionId={setDragOverSectionId}
                        updateTaskSection={updateTaskSection}
                        setSectionMenu={setSectionMenu}
                        sectionMenu={sectionMenu}
                        editingSectionId={editingSectionId}
                        editingSectionName={editingSectionName}
                        setEditingSectionName={setEditingSectionName}
                        saveSectionName={saveSectionName}
                        startEditingSection={startEditingSection}
                        setSelectedPersonForProfile={setSelectedPersonForProfile}
                        sectionTotal={sectionTotal}
                        sectionCompletedTotal={sectionCompletedTotal}
                        pendingTaskCount={data.pendingCount}
                        totalTaskCount={data.totalCount}
                        durationSummary={sectionDurationSummary}
                        mixParts={sectionMixParts}
                        completedDurationSummary={sectionCompletedDurationSummary}
                        onOpenNewTask={onOpenNewTask}
                        onAddSection={handleAddSection}
                        deleteListSection={deleteListSection}
                        isSectionSkipped={isSectionSkipped}
                        weeklyActivityBadge={isGoals ? summarizeGoalYear(sectionTasks) : sectionWeeklyActivity.badgeLabel}
                        hidePeriodContext={!!currentCycle}
                        referenceDate={periodReferenceDate}
                        isolatedSectionKey={isolatedSectionKey}
                        setIsolatedSectionKey={setIsolatedSectionKey}
                        isolatedRoutineMode={isolatedRoutineMode}
                        setIsolatedRoutineMode={setIsolatedRoutineMode}
                        sectionRoutineModes={sectionRoutineModes}
                        toggleSectionRoutineMode={toggleSectionRoutineMode}
                        dragOverSectionId={dragOverSectionId}
                        showStartButton={((isFrequencyView && !isCustomSection) || (isGymList && isCustomSection))}
                        onStartSectionSequence={onStartSequence && (canRunExecutionMode || isGymList) && sectionPendingTaskIds.length > 0 ? () => {
                          const rawTitle = (data?.title || '').replace(/^[\p{Emoji}\s⏳]+/gu, '').trim() || (data?.title || '');
                          const cleanTitle = rawTitle.length > 0 
                            ? rawTitle.charAt(0).toUpperCase() + rawTitle.slice(1).toLowerCase() 
                            : 'Sección';
                          const isFullRoutine = activeMode === 'full_routine' && Boolean(data.routineCounts);
                          const modeSuffix = isFullRoutine
                            ? ' · Rutina completa'
                            : (data.routineCounts ? ` · Solo ${cleanTitle.toLowerCase()}` : '');
                          const seqTitle = currentList ? `${currentList.name} · ${cleanTitle}${modeSuffix}` : `${cleanTitle}${modeSuffix}`;
                          onStartSequence(sectionPendingTaskIds, seqTitle, data.color);
                        } : undefined}
                        isMobile={isMobile}
                        isPrevHeader={index > 0 && flattenedData[index - 1]?.type === 'header'}
                        isFirstAfterPageHeader={index > 0 && flattenedData[index - 1]?.type === 'page-header'}
                        isRoutine={isRoutine}
                        onReorderSections={handleReorderSections}
                      />
                    );
                  } else if (data.type === 'empty-section') {
                    const isCustomSection = Boolean(data.sectionId);
                    const isOver = dragOverSectionId === data.sectionId && isCustomSection;
                    return (
                      <div 
                        key={itemKey}
                        data-index={index}
                        data-section-drag-key={data.sectionId}
                        onDragOver={(e) => {
                          if (data.sectionId) {
                            e.preventDefault();
                            e.stopPropagation();
                            setDragOverSectionId(data.sectionId);
                          }
                        }}
                        onDragLeave={() => {
                          if (data.sectionId) setDragOverSectionId(null);
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setDragOverSectionId(null);
                          if (data.sectionId) {
                            const taskId = e.dataTransfer.getData('text/task-id') || e.dataTransfer.getData('text/plain');
                            if (taskId) updateTaskSection(taskId, data.sectionId);
                          }
                        }}
                        style={{ 
                          ...itemStyle, 
                          paddingLeft: '16px',
                          paddingRight: '16px',
                          margin: '0 0 4px 0',
                          boxSizing: 'border-box',
                          display: 'flex',
                          alignItems: 'center',
                          borderRadius: 8,
                          background: isOver ? 'rgba(0, 122, 255, 0.08)' : undefined,
                          transition: 'background 0.15s ease'
                        }}
                      >
                        {/* Sección vacía: una sola fila gris para añadir, alineada con las casillas. */}
                        <span className="sr-only">{data.title || 'Aquí no hay tareas'}</span>
                        <button
                          type="button"
                          className="empty-section-btn"
                          onClick={() => {
                            HapticService.selection();
                            onOpenNewTask(data.sectionId);
                          }}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 10,
                            minHeight: 44,
                            padding: '0 8px 0 7px',
                            background: 'transparent',
                            border: 'none',
                            color: 'var(--label-2)',
                            fontSize: 'var(--type-body)',
                            fontWeight: 400,
                            cursor: 'pointer',
                            transition: 'opacity 0.15s ease'
                          }}
                          title="Añadir un nuevo recordatorio a esta sección"
                        >
                          <Plus size={20} strokeWidth={1.8} style={{ color: 'var(--label-3)' }} />
                          <span>Nuevo recordatorio</span>
                        </button>
                      </div>
                    );
                  } else if (data.type === 'gym-active-header') {
                    // La duración de hoy, con el mismo cálculo que la cabecera del día (una sola cifra).
                    const todayHeader = flattenedData.find(it => it.type === 'header' && it.sectionId === (data as any).activeGymSectionId);
                    const todayDuration = todayHeader && todayHeader.type === 'header' && todayHeader.sectionTaskIds
                      ? calculateTasksDuration(todayHeader.sectionTaskIds.map(id => tasks[id]).filter(Boolean), listSections, lists, cycles, periodReferenceDate, todayHeader.sessionDates ?? viewRoutineSessionDates)
                      : null;
                    const hubDays = todayDuration
                      ? gymHubDays.map(d => d.id === (data as any).activeGymSectionId ? { ...d, duration: todayDuration.activeMinutes > 0 ? todayDuration.formattedActive : undefined } : d)
                      : gymHubDays;
                    return (
                      <div key={itemKey} data-index={index} style={{ ...itemStyle, padding: 0 }}>
                        <GymRoutineHub
                          days={hubDays}
                          isManualPick={Boolean(gymDayOverride)}
                          onSelectDay={handleSetActiveGymDay}
                          onResetDay={handleResetGymDay}
                          renderDayPreview={(dayId) => <GymDayPreview sectionId={dayId} onEditTask={(taskId) => onEditTask?.(taskId)} />}
                        />
                      </div>
                    );
                  } else if (data.type === 'board' && currentList) {
                    const boardTasks = sortTasksByUserPreference(allTasksArray.filter(t => !t.deleted_at && t.categoryId === currentList.id && (resolvedShowCompleted || recentlyCompletedIds.includes(t.id) || !isTaskCompleted(t))), sortBy);
                    const byStatus = isLifeLibraryList(currentView, currentList);
                    return (
                      <BoardView
                        key={itemKey} listId={currentList.id} color={viewColor}
                        columns={byStatus ? LIBRARY_COLUMNS : sectionColumns((listSections || []).filter(s => s.listId === currentList.id && !s.deleted_at && !s.parentId).sort((a, b) => (a.order ?? 0) - (b.order ?? 0)), boardTasks)}
                        tasks={boardTasks}
                        isDone={isTaskCompleted}
                        onToggle={handleToggleTask}
                        onEdit={(id) => onEditTask?.(id)}
                        onMove={updateTask}
                        onAddSection={byStatus ? undefined : handleAddSection}
                      />
                    );
                  } else if (data.type === 'gym-other-routines') {
                    return (
                      <div key={itemKey} data-index={index} style={{ ...itemStyle, padding: 0 }}>
                        <GymOtherRoutinesSection
                          listId={currentList?.id || 'gimnasio'}
                          currentSplit={((currentList?.activeRoutineSplit as GymRoutineSplit) || 'torso_pierna_4d')}
                          onSwitchSplit={(newSplit) => {
                            const state = useAppStore.getState();
                            switchGymRoutineSplit(currentList?.id || 'gimnasio', newSplit, state.userId || '');
                          }}
                          onEditTask={(taskId) => onEditTask?.(taskId)}
                        />
                      </div>
                    );
                  } else if (data.type === 'task') {
                    const previousTaskId = index > 0 && flattenedData[index - 1]?.type === 'task' 
                      ? (flattenedData[index - 1] as any).task.id 
                      : undefined;

                    return renderTask(
                      data.task, 
                      itemStyle, 
                      index, 
                      taskIndentLevels.get(index) ?? data.depth, 
                      !!data.isFirstInSection, 
                      !!data.isLastInSection, 
                      previousTaskId, 
                      itemKey,
                      data.referenceDate,
                      data.contextPeriodicity ?? viewPeriodicity,
                      data.sessionDates
                    );
                  }

                  return null;
                };

                const hasSubGroups = group.subGroups && group.subGroups.length > 0;
                // Línea fina entre secciones principales, como en Recordatorios: encima de cada cabecera de
                // primer nivel que sigue a otra cosa de la lista (no bajo el título ni en las subsecciones).
                const previousGroup = groupIndex > 0 ? sectionGroups[groupIndex - 1] : null;
                const dividerAbove = Boolean(group.headerItem && group.depth === 0 && previousGroup && previousGroup.key !== 'page-header-group');

                return (
                  <div 
                    key={group.key} 
                    className="section-container" 
                    data-testid="master-section-container"
                    data-divider-above={dividerAbove || undefined}
                    style={{ position: 'relative', width: '100%', boxSizing: 'border-box' }}
                  >
                    {group.headerItem && renderItem(group.headerItem.item, group.headerItem.index)}
                    {group.items.map(({ item, index }) => renderItem(item, index))}
                    {hasSubGroups && group.subGroups.map((subGroup) => (
                      <div
                        key={subGroup.key}
                        className="sub-section-container"
                        data-testid="sub-section-container"
                        style={{ position: 'relative', width: '100%', boxSizing: 'border-box' }}
                      >
                        {subGroup.subHeaderItem && renderItem(subGroup.subHeaderItem.item, subGroup.subHeaderItem.index)}
                        {subGroup.items.map(({ item, index }) => renderItem(item, index))}
                      </div>
                    ))}
                  </div>
                );
              })}

          {/* Se añade desde la barra de abajo (una sola forma de añadir, siempre en el mismo sitio) */}

          {isActuallyEmpty && (
            <div style={{
              flex: 1,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: '100%',
              minHeight: 0,
              paddingBottom: 'calc(100px + env(safe-area-inset-bottom, 0px))',
              boxSizing: 'border-box'
            }}>
              <div style={{ width: '100%', maxWidth: 420, padding: '0 16px' }}>
                <MainEmptyState
                  currentView={currentView}
                  currentList={currentList}
                  currentCycle={currentCycle}
                />
              </div>
            </div>
          )}
        </div>

        {/* Dynamic bottom dock spacer: ONLY when content naturally exceeds or approaches the viewport */}
        {needsBottomPadding && !isActuallyEmpty && (
          <div 
            aria-hidden="true"
            style={{ 
              height: 'calc(90px + env(safe-area-inset-bottom, 0px))', 
              width: '100%', 
              flexShrink: 0,
              pointerEvents: 'none' 
            }} 
          />
        )}
      </div>
    );
  })()}

      <ListConfigModal 
        isOpen={isListConfigOpen} 
        onClose={() => setIsListConfigOpen(false)} 
        listId={currentList?.id} 
      />

      {currentList && (
        <GymRoutineModal
          isOpen={isGymRoutineModalOpen}
          onClose={() => setIsGymRoutineModalOpen(false)}
          listId={currentList.id}
        />
      )}

      {currentList && emergencyEval && (
        <EmergencyMotivationModal
          evaluation={emergencyEval}
          isOpen={isEmergencyModalOpen}
          onActivateEmergency={() => {
            saveEmergencyPromptState(currentList.id, {
              monthKey: emergencyEval.monthKey,
              dismissedStage: emergencyEval.stage,
              lastPromptDate: getEffectiveEvaluationNow().toDateString(),
            });
            setDismissedEmergencyKey(emergencyModalKey);
            setEmergencyPromptBump((b) => b + 1);
            setListEmergencyMode(currentList.id, true, emergencyEval.monthKey);
          }}
          onStartQuickTask={(taskId) => {
            saveEmergencyPromptState(currentList.id, {
              monthKey: emergencyEval.monthKey,
              dismissedStage: emergencyEval.stage,
              lastPromptDate: getEffectiveEvaluationNow().toDateString(),
            });
            setDismissedEmergencyKey(emergencyModalKey);
            setEmergencyPromptBump((b) => b + 1);
            onOpenZenMode(taskId);
          }}
          onDismiss={() => {
            saveEmergencyPromptState(currentList.id, {
              monthKey: emergencyEval.monthKey,
              dismissedStage: emergencyEval.stage,
              lastPromptDate: getEffectiveEvaluationNow().toDateString(),
            });
            setDismissedEmergencyKey(emergencyModalKey);
            setEmergencyPromptBump((b) => b + 1);
          }}
          onSkipUntracked={() => {
            // «Lo hice, pero no lo apunté»: se deja de contar el silencio anterior y no se avisa más este mes.
            saveEmergencyPromptState(currentList.id, {
              monthKey: emergencyEval.monthKey,
              dismissedStage: 3,
              lastPromptDate: getEffectiveEvaluationNow().toDateString(),
            });
            updateList(currentList.id, { untrackedUntil: getEffectiveEvaluationNow().getTime() });
            setDismissedEmergencyKey(emergencyModalKey);
            setEmergencyPromptBump((b) => b + 1);
          }}
        />
      )}

      <ConfirmModal
        isOpen={isConfirmOpen}
        onCancel={() => setIsConfirmOpen(false)}
        onConfirm={() => { confirmProps.onConfirm(); setIsConfirmOpen(false); }}
        title={confirmProps.title}
        message={confirmProps.message}
      />

      {(() => {
        const sectionMenuTasks = (sectionMenu.category ? renderedSectionTasks[sectionMenu.category] : null)
          || (sectionMenu.category ? (groupedTasks[sectionMenu.category] || null) : null)
          || (sectionMenu.sectionTaskIds && sectionMenu.sectionTaskIds.length > 0
              ? sectionMenu.sectionTaskIds.map((id: string) => tasks[id]).filter(Boolean)
              : null)
          || (sectionMenu.sectionId ? Object.values(tasks).filter(t => !t.deleted_at && t.sectionId === sectionMenu.sectionId) : []);
        const pendingSectionTasks = sectionMenuTasks.filter((t: TaskItem) => !isTaskCompleted(t) && !isCompletedInCurrentPeriod(t, cycles, listSections, lists, periodReferenceDate));
        const allCompleted = sectionMenuTasks.length > 0 && pendingSectionTasks.length === 0;
        const allSkipped = sectionMenuTasks.length > 0 && sectionMenuTasks.every((t: TaskItem) => isSkippedInCurrentPeriod(t, cycles, listSections, lists, periodReferenceDate));
        const periodicityLabel = (() => {
          if (currentCycle) {
            if (currentCycle.id === 'cycle_day') return 'hoy';
            if (currentCycle.id === 'cycle_week') return 'esta semana';
            if (currentCycle.id === 'cycle_month') return 'este mes';
            if (currentCycle.id === 'cycle_year') return 'este año';
          }
          if (sectionMenuTasks.length === 0) return undefined;
          const firstCycle = getEffectiveCycleId(sectionMenuTasks[0], listSections, lists);
          if (firstCycle === 'cycle_day') return 'hoy';
          if (firstCycle === 'cycle_week') return 'esta semana';
          if (firstCycle === 'cycle_month') return 'este mes';
          if (firstCycle === 'cycle_year') return 'este año';
          return 'sección';
        })();
        const curSection = sectionMenu.sectionId ? (listSections || []).find(s => s.id === sectionMenu.sectionId) : null;
        const siblings = curSection ? (listSections || [])
          .filter(s => s.listId === curSection.listId && !s.deleted_at && (s.parentId || undefined) === (curSection.parentId || undefined))
          .sort((a, b) => {
            const isYearA = /^\d{4}$/.test((a.name || '').trim());
            const isYearB = /^\d{4}$/.test((b.name || '').trim());
            if (isYearA && isYearB) {
              return Number(b.name.trim()) - Number(a.name.trim());
            }
            return (a.order ?? 0) - (b.order ?? 0);
          }) : [];
        const curSectionIdx = curSection ? siblings.findIndex(s => s.id === curSection.id) : -1;
        const canMoveUp = curSectionIdx > 0;
        const canMoveDown = curSectionIdx >= 0 && curSectionIdx < siblings.length - 1;

        return (
          <SectionContextMenu
            sectionMenu={sectionMenu}
            onClose={() => setSectionMenu({ open: false, x: 0, y: 0 })}
            onRename={handleRenameSectionMenu}
            onAddTask={handleAddTaskMenu}
            onAddNestedSection={currentList && !currentList.isFolder ? () => {
              if (sectionMenu.sectionId) {
                handleAddSection(sectionMenu.sectionId);
                const category = sectionMenu.category;
                const foldedByDefault = Boolean(category && flattenedData.some((item: VirtualItemType) => item.type === 'header' && item.category === category && item.foldedByDefault));
                if (category && (foldedByDefault || isCatCollapsed(category))) {
                  toggleCategory(category, true);
                }
              }
            } : undefined}
            onStartSequence={onStartSequence ? () => {
              if (sectionMenu.category) {
                const pendingIds = pendingSectionTasks.filter((t: TaskItem) => !isVitalHabitTask(t)).map((t: TaskItem) => t.id);
                if (pendingIds.length > 0) {
                  const rawTitle = (sectionMenu.sectionName || '').replace(/^[\p{Emoji}\s⏳]+/gu, '').trim() || sectionMenu.sectionName || 'Sección';
                  const cleanTitle = rawTitle.length > 0 
                    ? rawTitle.charAt(0).toUpperCase() + rawTitle.slice(1).toLowerCase() 
                    : 'Sección';
                  const seqTitle = currentList ? `${currentList.name} · ${cleanTitle}` : cleanTitle;
                  onStartSequence(pendingIds, seqTitle, sectionMenu.color);
                }
              }
            } : undefined}
            onDelete={handleDeleteSectionMenu}
            canMoveUp={canMoveUp}
            canMoveDown={canMoveDown}
            onMoveUp={() => {
              if (!canMoveUp || curSectionIdx <= 0) return;
              const targetIdx = curSectionIdx - 1;
              const reordered = siblings.map((s, idx) => {
                let order = idx;
                if (idx === curSectionIdx) order = targetIdx;
                else if (idx === targetIdx) order = curSectionIdx;
                return { id: s.id, order };
              });
              reorderListSections(reordered);
            }}
            onMoveDown={() => {
              if (!canMoveDown || curSectionIdx < 0 || curSectionIdx >= siblings.length - 1) return;
              const targetIdx = curSectionIdx + 1;
              const reordered = siblings.map((s, idx) => {
                let order = idx;
                if (idx === curSectionIdx) order = targetIdx;
                else if (idx === targetIdx) order = curSectionIdx;
                return { id: s.id, order };
              });
              reorderListSections(reordered);
            }}
            taskCount={sectionMenuTasks.length}
            allCompleted={allCompleted}
            allSkipped={allSkipped}
            periodicityLabel={periodicityLabel}
            onToggleAllCompleted={() => {
              const taskIds = sectionMenuTasks.map((t: TaskItem) => t.id);
              if (taskIds.length === 0) return;
              if (allCompleted) {
                setSectionTasksCompleted(taskIds, false);
              } else {
                setSectionTasksCompleted(pendingSectionTasks.map((t: TaskItem) => t.id), true);
              }
            }}
            onToggleSkipSection={() => {
              const taskIds = sectionMenuTasks.map((t: TaskItem) => t.id);
              if (taskIds.length === 0) return;
              if (allSkipped) {
                setSectionTasksSkipped(taskIds, false, periodReferenceDate);
                showUndoToast('Sección reactivada', () => setSectionTasksSkipped(taskIds, true, periodReferenceDate));
              } else {
                const targetIds = pendingSectionTasks.map((t: TaskItem) => t.id);
                const idsToSkip = targetIds.length > 0 ? targetIds : taskIds;
                if (idsToSkip.length === 0) return;
                setSectionTasksSkipped(idsToSkip, true, periodReferenceDate);
                showUndoToast('Sección omitida en este período', () => setSectionTasksSkipped(idsToSkip, false, periodReferenceDate));
              }
            }}
            onDuplicateSection={sectionMenu.sectionId ? () => {
              duplicateSection(sectionMenu.sectionId!);
            } : undefined}
            onEmptySection={sectionMenuTasks.length > 0 ? handleEmptySectionMenu : undefined}
            onSortTasks={(criteria) => {
              if (sectionMenuTasks.length <= 1) return;
              const sorted = [...sectionMenuTasks].sort((a, b) => {
                if (criteria === 'priority') {
                  const pMap: Record<string, number> = { high: 3, medium: 2, low: 1, none: 0 };
                  const pA = pMap[a.priority || 'none'] || 0;
                  const pB = pMap[b.priority || 'none'] || 0;
                  return pB - pA;
                }
                if (criteria === 'dueDate') {
                  if (!a.dueDate && !b.dueDate) return 0;
                  if (!a.dueDate) return 1;
                  if (!b.dueDate) return -1;
                  return new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime();
                }
                return (a.title || '').localeCompare(b.title || '', 'es');
              });
              reorderTasks(sorted.map(t => t.id));
            }}
            onMoveAllTasks={(targetListId, targetSectionId) => {
              const taskIds = sectionMenuTasks.map((t: TaskItem) => t.id);
              if (taskIds.length === 0) return;
              moveSectionTasks(taskIds, targetListId, targetSectionId);
            }}
            lists={lists || []}
            sections={(listSections || []).filter(s => !s.deleted_at)}
            currentListId={currentList?.id}
          />
        );
      })()}

      {showCelebration && createPortal(
        <AnimatePresence>
          <motion.div
            initial={{ opacity: 0, scale: 0.8 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.8 }}
            style={{
              position: 'fixed',
              top: '20%',
              left: '50%',
              transform: 'translateX(-50%)',
              background: 'rgba(0,0,0,0.85)',
              color: 'white',
              padding: '16px 24px',
              borderRadius: '24px',
              backdropFilter: 'blur(20px)',
              zIndex: 99999,
              display: 'flex',
              alignItems: 'center',
              gap: '12px',
              boxShadow: '0 20px 40px rgba(0,0,0,0.4)',
              pointerEvents: 'none'
            }}
          >
            <span style={{ display: 'flex', width: 32, height: 32, borderRadius: '50%', background: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <PartyPopper size={17} color="#ffd60a" strokeWidth={2.2} />
            </span>
            <div>
              <div style={{ fontWeight: 600, fontSize: '15px' }}>¡Todo completado!</div>
              <div style={{ fontSize: '12px', opacity: 0.8 }}>Gran trabajo por hoy</div>
            </div>
          </motion.div>
        </AnimatePresence>,
        document.body
      )}

      <Suspense fallback={null}>
        {selectedPersonForProfile && (
          <PersonProfileModal
            personName={selectedPersonForProfile}
            isOpen
            onClose={() => setSelectedPersonForProfile(null)}
            allTasks={allTasksArray}
            onEditTask={onEditTask}
            onAddMemoryWithPerson={() => onOpenNewTask('que_he_hecho')}
          />
        )}
        {monthlySummaryModal.open && (
          <MonthlySummaryModal
            modal={monthlySummaryModal}
            onClose={() => setMonthlySummaryModal(prev => ({ ...prev, open: false }))}
          />
        )}
      </Suspense>

      {currentView !== 'TRASH' && (
        <>
          {/* Capa de desenfoque y degradado inferior para controles flotantes */}
          <div
            className="bottom-floating-glass-bar"
            aria-hidden="true"
          />

          <div
            className="bottom-dock-container"
            style={{
              position: 'absolute',
              bottom: 'max(18px, env(safe-area-inset-bottom))',
              left: 0,
              right: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 10,
              padding: '0 20px',
              pointerEvents: 'none',
              zIndex: 42,
              boxSizing: 'border-box'
            }}
          >
            <div style={{ flex: 1, maxWidth: 560, minWidth: 0, pointerEvents: 'auto' }}>
              <QuickAddBar currentView={currentView} onExpandDrawer={(draft) => onOpenNewTask(undefined, draft)} />
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, pointerEvents: 'auto', flexShrink: 0 }}>
              <BottomShortcutBar />
            </div>
          </div>
        </>
      )}

      <DeletedTaskToast
        toast={deletedToast}
        onUndo={handleUndoDelete}
        onDismiss={() => {
          if (deletedToast?.timeoutId) window.clearTimeout(deletedToast.timeoutId);
          setDeletedToast(null);
        }}
      />

      <BatchTaskActionsBar
        selectedTaskIds={selectedTaskIds}
        isExplicitSelectionMode={isExplicitSelectionMode}
        onClearSelection={() => { setSelectedTaskIds(new Set()); setIsExplicitSelectionMode(false); }}
        listSections={listSections || []}
        tasks={tasks}
        currentListId={currentList?.id}
      />

      <QuickWeightPromptModal
        isOpen={Boolean(pendingWeightPrompt)}
        task={pendingWeightPrompt?.task || null}
        onConfirm={handleConfirmWeight}
        onSkip={handleSkipWeight}
        onCancel={handleCancelWeight}
      />
    </main>
  );
}
