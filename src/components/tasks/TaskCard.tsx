import React, { useState, useRef, useEffect, useLayoutEffect, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { motion, useMotionValue, useTransform, useMotionValueEvent, animate } from 'framer-motion';
import { ArrowLeftRight, ChevronDown, Flag, GripVertical, Info, Lock, RotateCcw, X } from 'lucide-react';
import type { TaskItem, ListSection } from '../../models/Task';
import { useAppStore, isTaskCompleted } from '../../store/useAppStore';
import { useTemporalNavigationStore } from '../../store/useTemporalNavigationStore';
import { isCompletedInCurrentPeriod, isSkippedInCurrentPeriod, isTaskActuallyCompletedInCurrentPeriod, calculateExpirationStatus, matchesPeriod } from '../../services/TaskService';
import { calculateTaskStreak } from '../../utils/streaks';
import { detectTaskSmartSuggestion } from '../../utils/taskSmartSuggestions';
import { SoundService } from '../../services/SoundService';
import { RestRowTimer } from '../gym/RestRowTimer';
import { HapticService } from '../../services/HapticService';
import { ConfettiService } from '../../services/ConfettiService';
import { ConfirmModal } from '../ui/ConfirmModal';
import { confirmDialog } from '../ui/confirmDialog';
import { DeleteParentModal } from './DeleteParentModal';
import type { SpotlightRect } from '../ui/SpotlightBackdrop';
import { isCaducidadesList, isQueHeHechoList, isLifeLibraryList, isGymList, isGoalsList } from '../../utils/specialLists';
import { GoalStatusRow } from '../goals/GoalReview';
import { ExerciseSwapModal } from '../gym/ExerciseSwapModal';
import { MediaTrackerFields } from '../library/MediaTrackerFields';
import { TaskContextMenu } from './card/TaskContextMenu';
import { TaskSwipeBackground } from './card/TaskSwipeBackground';
import { TaskCheck } from './card/TaskCheck';
import { TaskMetaBadges } from './card/TaskMetaBadges';
import { TaskQuickPicker } from './card/TaskQuickPicker';
import { TaskHabitCounter } from './card/TaskHabitCounter';
import { TaskNoteEditor } from './card/TaskNoteEditor';
import { getTaskPeriodicity, getSectionPeriodicity, stripPeriodicityPrefix, getEffectiveCycleId } from '../../utils/sectionRoutine';
import { extractPrice } from '../../utils/priceExtractor';
import { onTint } from '../../utils/tint';
import { classifyDropZone, DROP_GAP_PX, createEdgeAutoScroll, findScrollableParent, relativeYInRow, dropTargetAt, guardNativeScroll, createDragGhost } from '../../utils/dragDrop';
import { handleSidebarTaskDrop, type SidebarDropType } from '../../utils/sidebarDrop';

interface TaskCardProps {
  task: TaskItem;
  onToggle: (id: string, forceReverse?: boolean, customTimestamp?: number | Date) => void;
  onDelete: (id: string) => void;
  onOpenZenMode?: (id: string) => void;
  onEdit: (id: string, initialFocus?: string) => void;
  index?: number;
  showListName?: boolean;
  /** Oculta la fecha en vistas donde ya es obvia (p. ej. «Hoy»). */
  hideDueDate?: boolean;
  /** Cómo mostrar la frecuencia: nada si el contexto ya la dice, glifo, o texto si la sección mezcla frecuencias. */
  frequencyMode?: 'none' | 'glyph' | 'label';
  isFirstInSection?: boolean;
  isLastInSection?: boolean;
  previousTaskId?: string;
  hasChildren?: boolean;
  childCount?: number;
  isExpanded?: boolean;
  onToggleExpand?: () => void;
  indent?: number;
  onNavigateView?: (view: string) => void;
  onPersonClick?: (person: string) => void;
  isGracePeriod?: boolean;
  onMoveUp?: (id: string) => void;
  onMoveDown?: (id: string) => void;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
  onReorderTasks?: (sourceId: string, targetId: string, position: 'before' | 'after') => void;
  /** Solo si la lista admite duración (rutinas): empezar esta tarea sola, como una sección o una lista. */
  onStartTask?: (task: TaskItem) => void;
  isSelected?: boolean;
  onToggleSelect?: (taskId: string) => void;
  isSelectionMode?: boolean;
  referenceDate?: Date;
  /** Frecuencia de la sección que contiene la fila: si coincide con la de la tarea, no se repite. */
  contextPeriodicity?: 'day' | 'week' | 'month' | 'year' | null;
  sessionDates?: Set<string> | string[];
}

// Recorrido del dedo (px) a partir del cual deslizar completa (→) o pide borrar (←).
const SWIPE_COMPLETE_THRESHOLD = 65;
const SWIPE_DELETE_THRESHOLD = -65;

function isTaskSuggestionDismissed(taskId: string): boolean {
  try {
    const raw = localStorage.getItem('dismissed_task_suggestions') || localStorage.getItem('dismissed_habit_suggestions');
    if (!raw) return false;
    const list = JSON.parse(raw);
    return Array.isArray(list) && list.includes(taskId);
  } catch {
    return false;
  }
}

function dismissTaskSuggestion(taskId: string): void {
  try {
    const raw = localStorage.getItem('dismissed_task_suggestions') || localStorage.getItem('dismissed_habit_suggestions');
    const list = raw ? JSON.parse(raw) : [];
    if (Array.isArray(list) && !list.includes(taskId)) {
      list.push(taskId);
      localStorage.setItem('dismissed_task_suggestions', JSON.stringify(list));
    }
  } catch {}
}

type PriorityLevel = 'high' | 'medium' | 'low';
type FrequencyChoice = 'day' | 'week' | 'month' | 'year' | 'none';

const PRIORITY: Record<PriorityLevel, { mark: string; spoken: string }> = {
  high: { mark: '!!!', spoken: 'Prioridad alta: ' },
  medium: { mark: '!!', spoken: 'Prioridad media: ' },
  low: { mark: '!', spoken: 'Prioridad baja: ' },
};
const PRIORITY_OPTIONS: { value: PriorityLevel | 'none'; label: string; mark: React.ReactNode }[] = [
  { value: 'high', label: 'Alta', mark: <span className="priority-badge high">!!!</span> },
  { value: 'medium', label: 'Media', mark: <span className="priority-badge medium">!!</span> },
  { value: 'low', label: 'Baja', mark: <span className="priority-badge low">!</span> },
  { value: 'none', label: 'Ninguna', mark: null },
];
const FREQUENCY_OPTIONS: { value: FrequencyChoice; label: string; mark: React.ReactNode }[] = [
  { value: 'day', label: 'Cada día', mark: null },
  { value: 'week', label: 'Cada semana', mark: null },
  { value: 'month', label: 'Cada mes', mark: null },
  { value: 'year', label: 'Cada año', mark: null },
  { value: 'none', label: 'No se repite', mark: null },
];

/** La prioridad llega como palabra o como el número de un calendario importado (1, 5, 9). */
function priorityOf(value: unknown): PriorityLevel | null {
  if (value === 1 || value === 'high') return 'high';
  if (value === 5 || value === 'medium') return 'medium';
  return value && value !== 'none' ? 'low' : null;
}

export const TaskCard = React.memo(function TaskCard({
  task, onToggle, onDelete, onOpenZenMode, onEdit, index, showListName = true, hideDueDate = false, frequencyMode = 'glyph', isFirstInSection, isLastInSection, previousTaskId, hasChildren, childCount = 0, isExpanded, onToggleExpand, indent = 0, onNavigateView, onPersonClick, isGracePeriod,
  onMoveUp, onMoveDown, canMoveUp, canMoveDown, onReorderTasks, onStartTask,
  isSelected, onToggleSelect, isSelectionMode, referenceDate: propReferenceDate, contextPeriodicity, sessionDates
}: TaskCardProps) {
  const cycles = useAppStore(state => state.cycles);
  const tasks = useAppStore(state => state.tasks);
  const hasSubtasks = childCount > 0;
  const nestTask = useAppStore(state => state.nestTask);
  const lists = useAppStore(state => state.lists);
  const listSections = useAppStore(state => state.listSections);
  const skipTask = useAppStore(state => state.skipTask);
  const taskList = lists?.find(l => l.id === task.categoryId);

  let dueDateColor = 'var(--ink-3)';
  if (task.dueDate) {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const due = new Date(task.dueDate); due.setHours(0, 0, 0, 0);
    if (due < today) dueDateColor = '#ff3b30'; // Apple Red
    else if (due.getTime() === today.getTime()) dueDateColor = '#007aff'; // Apple Blue
    else dueDateColor = 'var(--ink-3)';
  }

  // Helper para franja horaria diaria: solo si el usuario la configuró explícitamente en la tarea
  const timeOfDayInfo = (() => {
    if (!task.timeOfDay) return null;

    switch (task.timeOfDay) {
      case 'morning':
        return { tag: 'morning' as const, label: 'Mañana', next: 'afternoon' as const };
      case 'afternoon':
        return { tag: 'afternoon' as const, label: 'Tarde', next: 'night' as const };
      case 'night':
        return { tag: 'night' as const, label: 'Noche', next: 'morning' as const };
    }
  })();

  const isGymTask = Boolean(
    isGymList(task.categoryId, taskList) ||
    (task.sectionId && listSections?.some(s => s.id === task.sectionId && /gimnasio|gym|tren |pierna|pecho|espalda|brazo|hombro/i.test(s.name)))
  );

  // Helper para etiqueta de frecuencia sobria: según periodicidad detectada o ciclo asignado
  const cycleBadge = (() => {
    // En el gimnasio no se muestra la frecuencia semanal para mantener la interfaz limpia y despejada
    const periodicity = getTaskPeriodicity(task, listSections, lists);
    if (isGymTask && (periodicity === 'week' || task.cycle_id === 'cycle_week' || task.cycle_id === 'week')) {
      return null;
    }
    if (periodicity && contextPeriodicity && periodicity === contextPeriodicity) return null;
    if (periodicity) {
      if (isGymTask && (periodicity === 'week' || periodicity === 'day')) return null;
      const labelMap: Record<string, string> = {
        day: 'Diaria',
        week: 'Semanal',
        month: 'Mensual',
        year: 'Anual'
      };
      return { 
        type: periodicity as 'day' | 'week' | 'month' | 'year', 
        label: labelMap[periodicity] || periodicity 
      };
    }

    // 2. Ciclo explícito o personalizado
    const cycleId = task.cycle_id;
    if (cycleId) {
      if (cycleId === 'cycle_day' || cycleId === 'day') return { type: 'day' as const, label: 'Diaria' };
      if (cycleId === 'cycle_week' || cycleId === 'week') {
        if (isGymTask) return null;
        return { type: 'week' as const, label: 'Semanal' };
      }
      if (cycleId === 'cycle_month' || cycleId === 'month') return { type: 'month' as const, label: 'Mensual' };
      if (cycleId === 'cycle_year' || cycleId === 'year') return { type: 'year' as const, label: 'Anual' };
      const custom = cycles.find(c => c.id === cycleId);
      return { type: 'custom' as const, label: custom?.name || cycleId, color: custom?.color, icon: custom?.icon };
    }

    return null;
  })();

  const [contextMenuOpen, setContextMenuOpen] = useState(false);
  const [contextMenuPosition, setContextMenuPosition] = useState<{ x: number; y: number; maxHeight: number }>({ x: 0, y: 0, maxHeight: 400 });
  const [contextMenuTriggerRect, setContextMenuTriggerRect] = useState<SpotlightRect | null>(null);

  useEffect(() => {
    if (!contextMenuOpen) return;
    const handleDismissScroll = (e: Event) => {
      const target = e.target as HTMLElement | null;
      if (target && target.closest && target.closest('.ios-dropdown-menu')) {
        return; // Permite hacer scroll interno dentro del menú desplegable
      }
      setContextMenuOpen(false);
    };
    const handleDismiss = () => setContextMenuOpen(false);
    window.addEventListener('wheel', handleDismissScroll, { passive: true });
    window.addEventListener('close-list-menus', handleDismiss);
    window.addEventListener('close-context-menus', handleDismiss);
    return () => {
      window.removeEventListener('wheel', handleDismissScroll);
      window.removeEventListener('close-list-menus', handleDismiss);
      window.removeEventListener('close-context-menus', handleDismiss);
    };
  }, [contextMenuOpen]);

  const [isMobile, setIsMobile] = useState(window.innerWidth <= 768);
  const [isHovered, setIsHovered] = useState(false);
  const longPressTimer = useRef<number | null>(null);
  const touchStartX = useRef<number>(0);
  const touchStartY = useRef<number>(0);
  const hasCrossedLeftThreshold = useRef(false);
  const hasCrossedRightThreshold = useRef(false);
  const didLongPressRef = useRef(false);

  // ── Touch drag-to-reorder (long press → drag, no handle needed) ──────────
  const [isDraggingTouch, setIsDraggingTouch] = useState(false);
  const touchDragGhostRef = useRef<ReturnType<typeof createDragGhost> | null>(null);
  const touchDragCleanupRef = useRef<(() => void) | null>(null);
  const touchDragActiveRef = useRef(false); // true once finger moves after long-press lift
  const touchDragLiftedRef = useRef(false); // true after 380ms (card "lifted", waiting to see if drag or menu)
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  // iOS: sin esta escucha no pasiva desde el principio del toque, el scroll nativo acompañaba al
  // arrastre (y en sentido contrario al dedo). Solo actúa con la pulsación larga ya armada.
  useEffect(() => {
    const el = wrapperRef.current;
    if (!el) return;
    return guardNativeScroll(el, () => touchDragLiftedRef.current || touchDragActiveRef.current);
  }, []);

  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth <= 768);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    return () => {
      if (longPressTimer.current) window.clearTimeout(longPressTimer.current);
      touchDragCleanupRef.current?.();
      if (touchDragGhostRef.current) {
        touchDragGhostRef.current.remove();
        touchDragGhostRef.current = null;
      }
    };
  }, []);
  const [isDeleteConfirmOpen, setIsDeleteConfirmOpen] = useState(false);
  const [isSwapModalOpen, setIsSwapModalOpen] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [editTitle, setEditTitle] = useState(task.title || '');
  const [isEditingNote, setIsEditingNote] = useState(false);
  const [editNote, setEditNote] = useState(task.description || '');
  const cardRef = useRef<HTMLDivElement>(null);
  const titleTextareaRef = useRef<HTMLTextAreaElement>(null);
  const updateTask = useAppStore(state => state.updateTask);
  const revertGymSubstitution = useAppStore(state => state.revertGymSubstitution);
  const inlineEditingTaskId = useAppStore(state => state.inlineEditingTaskId);
  const setInlineEditingTaskId = useAppStore(state => state.setInlineEditingTaskId);

  const [dismissedTaskId, setDismissedTaskId] = useState(task.id);
  const [isSuggestionDismissed, setIsSuggestionDismissed] = useState(() => isTaskSuggestionDismissed(task.id));
  if (dismissedTaskId !== task.id) {
    setDismissedTaskId(task.id);
    setIsSuggestionDismissed(isTaskSuggestionDismissed(task.id));
  }

  const smartSuggestion = useMemo(() => {
    if (isSuggestionDismissed) return null;
    return detectTaskSmartSuggestion(task);
  }, [isSuggestionDismissed, task]);

  const handleApplySmartSuggestion = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    if (!smartSuggestion) return;
    SoundService.playPop();
    HapticService.impact('medium');
    updateTask(task.id, smartSuggestion.patch);
  }, [smartSuggestion, task.id, updateTask]);

  const handleDismissSmartSuggestion = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    dismissTaskSuggestion(task.id);
    setIsSuggestionDismissed(true);
    HapticService.selection();
  }, [task.id]);

  const adjustTitleTextarea = useCallback((el: HTMLTextAreaElement | null) => {
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(24, el.scrollHeight)}px`;
  }, []);

  // Recién creada desde la fila en línea: entra directa a editar el título (durante el render).
  const isInlineTarget = inlineEditingTaskId === task.id;
  const [wasInlineTarget, setWasInlineTarget] = useState(false);
  if (isInlineTarget !== wasInlineTarget) {
    setWasInlineTarget(isInlineTarget);
    if (isInlineTarget) {
      setIsEditingTitle(true);
      setEditTitle(task.title || '');
    }
  }

  useEffect(() => {
    if (isEditingTitle && titleTextareaRef.current) {
      adjustTitleTextarea(titleTextareaRef.current);
    }
  }, [isEditingTitle, editTitle, adjustTitleTextarea]);

  const [picker, setPicker] = useState<{ kind: 'priority' | 'frequency'; anchor: DOMRect } | null>(null);
  const closePicker = useCallback(() => setPicker(null), []);
  const openPicker = (kind: 'priority' | 'frequency') => (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    HapticService.selection();
    const anchor = ((e.target as HTMLElement).closest('[data-meta-field]') ?? e.currentTarget).getBoundingClientRect();
    setPicker((open) => (open?.kind === kind ? null : { kind, anchor }));
  };
  const handlePriorityBadgeClick = openPicker('priority');
  const handleFrequencyBadgeClick = openPicker('frequency');

  const handleSelectFrequency = useCallback((freq: FrequencyChoice) => {
    HapticService.impact('medium');

    const cleanTitle = stripPeriodicityPrefix(task.title);
    const cycleId = freq === 'none' ? undefined : `cycle_${freq}`;

    const listSecs: ListSection[] = task.categoryId && listSections ? listSections.filter((s: ListSection) => s.listId === task.categoryId) : [];
    let newSectionId = task.sectionId;

    if (freq === 'none') {
      if (task.sectionId) {
        const currentSecPeriodicity = getSectionPeriodicity(task.sectionId, undefined, listSecs, lists);
        if (currentSecPeriodicity) {
          const nonPeriodicSec = listSecs.find((s: ListSection) => !getSectionPeriodicity(s.id, s.name, listSecs, lists));
          newSectionId = nonPeriodicSec ? nonPeriodicSec.id : undefined;
        }
      }
    } else {
      const matchingSec = listSecs.find((s: ListSection) => getSectionPeriodicity(s.id, s.name, listSecs, lists) === freq);
      if (matchingSec) {
        newSectionId = matchingSec.id;
      }
    }

    updateTask(task.id, {
      title: cleanTitle,
      cycle_id: cycleId,
      sectionId: newSectionId,
    });
  }, [task.id, task.title, task.categoryId, task.sectionId, listSections, lists, updateTask]);


  // --- SWIPE (iOS-style: card physically moves) ---
  const x = useMotionValue(0);
  useLayoutEffect(() => {
    x.stop();
    x.set(0);
    if (cardRef.current && !isDraggingTouch) {
      cardRef.current.style.transform = '';
    }
  }, [task.id, task.order, task.sectionId, task.categoryId, task.parentId, index, isDraggingTouch, contextMenuOpen, x]);

  useEffect(() => {
    if (!isDraggingTouch && !contextMenuOpen && x.get() !== 0) {
      x.set(0);
      if (cardRef.current) cardRef.current.style.transform = '';
    }
  }, [isDraggingTouch, contextMenuOpen, x]);

  const getCardElement = useCallback(() => cardRef.current, []);

  const openContextMenu = useCallback(() => {
    if (typeof document !== 'undefined' && document.querySelector('[role="dialog"], [aria-modal="true"], .duration-info-card-overlay, .spotlight-overlay, .drawer-overlay, .prompt-overlay, .premium-overlay')) {
      return;
    }
    HapticService.impact('medium');
    x.set(0); // Reset any active horizontal swipe offset immediately
    if (cardRef.current) {
      const rect = cardRef.current.getBoundingClientRect();
      setContextMenuTriggerRect({ top: rect.top, left: rect.left, width: rect.width, height: rect.height });
      const viewportH = window.innerHeight;
      const viewportW = window.innerWidth;
      const menuWidth = Math.min(260, viewportW - 24);
      const estimatedMenuHeight = 360;
      const padding = 12;

      // Colocación inteligente: si hay espacio abajo, abajo; si no, arriba para NO tapar nunca la tarjeta
      const spaceBelow = Math.max(0, viewportH - (rect.bottom + 6) - padding);
      const spaceAbove = Math.max(0, rect.top - 6 - padding);

      let top: number;
      let maxH: number;
      if (spaceBelow >= estimatedMenuHeight || spaceBelow >= spaceAbove) {
        top = rect.bottom + 6;
        maxH = Math.max(120, spaceBelow);
      } else {
        maxH = Math.max(120, spaceAbove);
        const actualH = Math.min(estimatedMenuHeight, maxH);
        top = rect.top - 6 - actualH;
      }

      let left = rect.right - menuWidth;
      if (viewportW <= 640) {
        left = Math.max(padding, (viewportW - menuWidth) / 2);
      } else {
        left = Math.max(padding, Math.min(viewportW - menuWidth - 16, left));
      }

      setContextMenuPosition({ x: left, y: top, maxHeight: maxH });
    }
    setContextMenuOpen(true);
  }, [x, setContextMenuOpen, setContextMenuPosition]);

  // Si la tarea cambia desde fuera (otra pestaña, sincronización) y no se está editando,
  // los campos reflejan el valor guardado (se ajusta durante el render).
  if (!isEditingTitle && editTitle !== (task.title || '')) setEditTitle(task.title || '');
  if (!isEditingNote && editNote !== (task.description || '')) setEditNote(task.description || '');

  const handleTitleSubmit = () => {
    // Delay setting isEditingTitle to false to prevent race condition with clicking "Añadir nota..."
    setTimeout(() => {
      setIsEditingTitle(false);
      const raw = editTitle.trim();
      if (!raw) {
        // Si el recordatorio queda vacío, se elimina ("como si no se hubiera creado")
        HapticService.selection();
        if (onDelete) {
          onDelete(task.id);
        } else {
          useAppStore.getState().deleteTask(task.id);
        }
        return;
      }
      if (raw !== task.title) {
        const extracted = extractPrice(raw, false);
        if (extracted && extracted.price > 0) {
          updateTask(task.id, {
            title: extracted.cleanText || raw,
            price: extracted.price
          });
        } else {
          updateTask(task.id, { title: raw });
        }
      }
    }, 150);
  };

  const startEditingNote = () => {
    const raw = editTitle.trim();
    if (raw && raw !== task.title) {
      const extracted = extractPrice(raw, false);
      if (extracted && extracted.price > 0) {
        updateTask(task.id, {
          title: extracted.cleanText || raw,
          price: extracted.price
        });
      } else {
        updateTask(task.id, { title: raw });
      }
    }
    setIsEditingTitle(false);
    setIsEditingNote(true);
  };

  const handleNoteSubmit = () => {
    setIsEditingNote(false);
    const rawNote = editNote.trim();
    if (rawNote !== (task.description || '')) {
      const extracted = extractPrice(rawNote, true);
      if (extracted && extracted.price > 0) {
        updateTask(task.id, {
          description: extracted.cleanText || undefined,
          price: extracted.price
        });
      } else {
        updateTask(task.id, { description: rawNote });
      }
    }
  };

  const temporalDate = useTemporalNavigationStore((state) => state.temporalDate);
  const today = useTemporalNavigationStore((state) => state.today);
  const referenceDate = useMemo(() => {
    if (propReferenceDate) return propReferenceDate;
    return temporalDate ? new Date(temporalDate) : new Date(today);
  }, [propReferenceDate, temporalDate, today]);

  const pendingBlockersList = useMemo(() => {
    if (!task.blockedBy || task.blockedBy.length === 0) return [];
    return task.blockedBy
      .map(id => tasks[id])
      .filter((b): b is TaskItem => {
        if (!b || b.deleted_at) return false;
        const bEff = getEffectiveCycleId(b, listSections, lists);
        if (!bEff) {
          return !isTaskCompleted(b) && b.status !== 'completed';
        }
        const bDone = isTaskActuallyCompletedInCurrentPeriod(b, cycles, listSections, lists, referenceDate);
        const bSkipped = isSkippedInCurrentPeriod(b, cycles, listSections, lists, referenceDate);
        return !bDone && !bSkipped;
      });
  }, [task.blockedBy, tasks, listSections, lists, cycles, referenceDate]);
  const isBlocked = pendingBlockersList.length > 0;
  // Se decide por el puntero, no por el ancho: una ventana estrecha con ratón también revela el (i) al pasar.
  const canHover = useMemo(() => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(hover: hover) and (pointer: fine)').matches), []);
  const showInfoButton = contextMenuOpen || (canHover ? isHovered : (isEditingTitle || isEditingNote));
  const effCycleId = getEffectiveCycleId(task, listSections, lists);
  const isRecurring = Boolean(effCycleId);
  const isCompletedPeriod = isCompletedInCurrentPeriod(task, cycles, listSections, lists, referenceDate, sessionDates);
  const isSkippedThisPeriod = isSkippedInCurrentPeriod(task, cycles, listSections, lists, referenceDate);
  const isJournalEntry = task.type === 'log' || isQueHeHechoList(task.categoryId, lists.find(l => l.id === task.categoryId));
  const isEffectivelyDone = isRecurring
    ? (isCompletedPeriod || !!isGracePeriod)
    : (isTaskCompleted(task) || !!isGracePeriod);

  // Background reveal: opacity tied to card x position
  const leftBgOpacity = useTransform(x, [0, 40, 80], [0, 0.7, 1]);
  const rightBgOpacity = useTransform(x, [0, -40, -80], [0, 0.7, 1]);
  const leftIconScale = useTransform(x, [20, 80], [0.6, 1]);
  const rightIconScale = useTransform(x, [-20, -80], [0.6, 1]);
  const leftIconX = useTransform(x, [0, 100], [-30, 10]);
  const rightIconX = useTransform(x, [0, -100], [30, -10]);

  useMotionValueEvent(x, "change", (latest) => {
    if (latest > SWIPE_COMPLETE_THRESHOLD) {
      if (!hasCrossedLeftThreshold.current) {
        HapticService.impact('light');
        hasCrossedLeftThreshold.current = true;
      }
    } else {
      hasCrossedLeftThreshold.current = false;
    }

    if (latest < SWIPE_DELETE_THRESHOLD) {
      if (!hasCrossedRightThreshold.current) {
        HapticService.impact('light');
        hasCrossedRightThreshold.current = true;
      }
    } else {
      hasCrossedRightThreshold.current = false;
    }
  });


  const handleSkipTask = useCallback(async () => {
    if (isBlocked) return;
    HapticService.selection();

    if (isSkippedThisPeriod) {
      skipTask(task.id, true, referenceDate);
      window.dispatchEvent(new CustomEvent('show-toast', {
        detail: `Recordatorio «${task.title}» reactivado como pendiente`
      }));
      return;
    }

    const currentSkips = task.consecutiveSkipCount || 0;
    if (currentSkips >= 2) {
      let freqUnit = 'veces';
      if (effCycleId === 'cycle_day' || effCycleId === 'day') freqUnit = 'días';
      else if (effCycleId === 'cycle_week' || effCycleId === 'week') freqUnit = 'semanas';
      else if (effCycleId === 'cycle_month' || effCycleId === 'month') freqUnit = 'meses';
      else if (effCycleId === 'cycle_year' || effCycleId === 'year') freqUnit = 'años';

      const ok = await confirmDialog({
        title: '¿Seguro que quieres omitir?',
        message: `Llevas ${currentSkips} ${freqUnit} seguidos omitiendo "${task.title}". ¿Quieres omitirla también para este período?`,
        confirmText: 'Omitir de todas formas',
        cancelText: 'Hacerla ahora'
      });
      if (!ok) return;
    }

    skipTask(task.id, false, referenceDate);
    const nextSkips = currentSkips + 1;
    window.dispatchEvent(new CustomEvent('show-toast', {
      detail: `Recordatorio «${task.title}» omitido este período (${nextSkips}ª vez consecutiva)`
    }));
  }, [isBlocked, isSkippedThisPeriod, skipTask, task.id, task.title, task.consecutiveSkipCount, referenceDate, effCycleId]);

  const handleSwipeEnd = useCallback((offsetX: number) => {
    const anim = animate(x, 0, { type: 'spring', damping: 25, stiffness: 400 });
    void anim.then(() => {
      if (cardRef.current && Math.abs(x.get()) < 0.5) {
        x.set(0);
        cardRef.current.style.transform = '';
      }
    });
    if (offsetX > SWIPE_COMPLETE_THRESHOLD && !isBlocked) {
      HapticService.notification('success');
      // Always toggle: if completed → uncomplete, if pending → complete
      if (!isEffectivelyDone) SoundService.playComplete(); else SoundService.playUncomplete();
      onToggle(task.id, isEffectivelyDone, propReferenceDate ? propReferenceDate.getTime() : undefined);
    } else if (offsetX < SWIPE_DELETE_THRESHOLD) {
      HapticService.impact('heavy');
      setIsDeleteConfirmOpen(true);
    }
  }, [x, isBlocked, isEffectivelyDone, onToggle, task.id, setIsDeleteConfirmOpen, propReferenceDate]);

  const isSameCountPeriod = matchesPeriod(
    task.updated_at ? [task.updated_at] : [], effCycleId || 'cycle_day', referenceDate, cycles
  );

  const hasTargetCount = Boolean(task.targetCount && task.targetCount > 1);
  const targetCount = task.targetCount || 1;

  const totalAlerts = task.alerts?.length || 0;
  const rawCompletedAlerts = task.completedAlerts?.length || 0;
  const completedAlertsCount = (isRecurring && !isSameCountPeriod) ? 0 : rawCompletedAlerts;

  const effectiveCurrentCount = hasTargetCount
    ? (isCompletedPeriod
        ? targetCount
        : (isSameCountPeriod ? (task.currentCount || 0) : 0))
    : (task.currentCount || 0);

  const isTargetPartial = hasTargetCount && effectiveCurrentCount > 0 && effectiveCurrentCount < targetCount;
  const isPartial = (totalAlerts > 1 && completedAlertsCount > 0 && completedAlertsCount < totalAlerts) || isTargetPartial;
  const percentage = hasTargetCount
    ? (Math.min(effectiveCurrentCount, targetCount) / targetCount) * 100
    : (totalAlerts > 1 ? (completedAlertsCount / totalAlerts) * 100 : 0);

  const habitStreak = useMemo(() => calculateTaskStreak(task, listSections, lists, cycles), [task, listSections, lists, cycles]);
  const isCaducidad = isCaducidadesList(task.categoryId) || !!task.expirationType;
  const expirationStatus = isCaducidad ? calculateExpirationStatus(task.dueDate) : null;

  const [dragOverPosition, setDragOverPosition] = useState<'top' | 'bottom' | 'inside' | null>(null);

  // Escuchar eventos globales de arrastre para limpiar de inmediato el hueco en caso de soltar fuera o cancelar
  useEffect(() => {
    if (!dragOverPosition) return;
    const handleGlobalDragEnd = () => {
      setDragOverPosition(null);
      if (typeof document !== 'undefined') {
        document.querySelectorAll('[data-drag-over-pos]').forEach(el => {
          el.removeAttribute('data-drag-over-pos');
        });
      }
    };
    window.addEventListener('dragend', handleGlobalDragEnd);
    window.addEventListener('drop', handleGlobalDragEnd);
    return () => {
      window.removeEventListener('dragend', handleGlobalDragEnd);
      window.removeEventListener('drop', handleGlobalDragEnd);
    };
  }, [dragOverPosition]);

  const handleDragEnd = useCallback(() => {
    setDragOverPosition(null);
    if (typeof document !== 'undefined') {
      document.querySelectorAll('[data-drag-over-pos], [data-touch-drag-over], [data-task-drop-section], [data-section-drag-over]').forEach(el => {
        el.removeAttribute('data-drag-over-pos');
        el.removeAttribute('data-touch-drag-over');
        el.removeAttribute('data-task-drop-section');
        el.removeAttribute('data-section-drag-over');
      });
    }
  }, []);

  const handleDragOver = (e: React.DragEvent) => {
    if (!onReorderTasks) return;
    if (e.dataTransfer.types.includes('text/task-id') || e.dataTransfer.types.includes('text/plain')) {
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = 'move';
      setDragOverPosition(classifyDropZone(relativeYInRow(e.currentTarget as HTMLElement, e.clientY)));
    }
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOverPosition(null);
  };

  const handleDrop = (e: React.DragEvent) => {
    if (!onReorderTasks) return;
    e.preventDefault();
    e.stopPropagation();
    const sourceId = e.dataTransfer.getData('text/task-id') || e.dataTransfer.getData('text/plain');
    const pos = dragOverPosition;
    setDragOverPosition(null);
    if (typeof document !== 'undefined') {
      document.querySelectorAll('[data-drag-over-pos]').forEach(el => {
        el.removeAttribute('data-drag-over-pos');
      });
    }
    if (sourceId && sourceId !== task.id) {
      if (pos === 'inside') {
        nestTask(sourceId, task.id);
        HapticService.notification('success');
      } else {
        onReorderTasks(sourceId, task.id, pos === 'bottom' ? 'after' : 'before');
        HapticService.impact('medium');
      }
    }
  };

  const handleDragStart = (e: React.DragEvent) => {
    // Desktop only — touch drag is handled separately via touch events
    e.stopPropagation();
    // Arrastrar no es mantener pulsado: sin esto, a los 380 ms se abría el menú en mitad del arrastre.
    if (longPressTimer.current) {
      window.clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
    e.dataTransfer.setData('text/task-id', task.id);
    e.dataTransfer.setData('text/plain', task.id);
    e.dataTransfer.effectAllowed = 'move';
    if (typeof document !== 'undefined' && e.dataTransfer.setDragImage) {
      const isDark = typeof window !== 'undefined' && (
        document.documentElement.classList.contains('dark') || 
        window.matchMedia?.('(prefers-color-scheme: dark)').matches
      );
      const ghost = document.createElement('div');
      ghost.style.position = 'fixed';
      ghost.style.top = '-9999px';
      ghost.style.left = '-9999px';
      ghost.style.padding = '8px 16px';
      ghost.style.borderRadius = '12px';
      ghost.style.background = isDark ? '#2c2c2e' : '#ffffff';
      ghost.style.color = isDark ? '#ffffff' : '#000000';
      ghost.style.fontSize = '14px';
      ghost.style.fontWeight = '500';
      ghost.style.boxShadow = '0 8px 24px rgba(0,0,0,0.22)';
      ghost.style.border = isDark ? '1px solid rgba(255,255,255,0.15)' : '1px solid rgba(0,0,0,0.1)';
      ghost.style.pointerEvents = 'none';
      ghost.style.zIndex = '999999';
      ghost.textContent = task.title || 'Recordatorio';
      document.body.appendChild(ghost);
      e.dataTransfer.setDragImage(ghost, 20, 20);
      setTimeout(() => {
        if (ghost.parentNode) ghost.parentNode.removeChild(ghost);
      }, 0);
    }
  };

  // ── Touch drag helpers ─────────────────────────────────────────────────────
  const startTouchDrag = useCallback((startY: number, startX: number) => {
    if (!onReorderTasks || !wrapperRef.current) return;
    touchDragCleanupRef.current?.();
    const previousBodyOverflow = document.body.style.overflow;
    x.set(0); // Cancel any horizontal swipe translation
    touchDragLiftedRef.current = true;
    touchDragActiveRef.current = true;

    // La copia flota bajo el dedo: sin identificador para que nunca cuente como fila de destino.
    touchDragGhostRef.current = createDragGhost(wrapperRef.current, startY, ['data-task-id']);
    setIsDraggingTouch(true);
    HapticService.impact('medium');

    // Dónde se soltaría. Se busca la fila que hay de verdad bajo el dedo (una cabecera de sección
    // fija tapa las filas que pasan por debajo) y se mantiene mientras el dedo siga en ella o en el
    // hueco que ha abierto: si no, el hueco movería la fila y el objetivo parpadearía.
    let target: HTMLElement | null = null;
    let zone: 'top' | 'bottom' | 'inside' | 'section' | 'sidebar' | null = null;
    let lastX = startX;
    let lastY = startY;
    const clearTarget = () => {
      if (typeof document !== 'undefined') {
        document.querySelectorAll('[data-touch-drag-over], [data-task-drop-section], [data-drag-over-pos], [data-section-drag-over], [data-task-drop-active]').forEach(el => {
          el.removeAttribute('data-touch-drag-over');
          el.removeAttribute('data-task-drop-section');
          el.removeAttribute('data-drag-over-pos');
          el.removeAttribute('data-section-drag-over');
          el.removeAttribute('data-task-drop-active');
        });
      }
      target = null;
      zone = null;
    };
    const updateTarget = () => {
      let next: HTMLElement | null = null;
      if (target?.isConnected && !target.hasAttribute('data-task-drop-type')) {
        const rel = relativeYInRow(target, lastY);
        const slack = (DROP_GAP_PX + 2) / target.getBoundingClientRect().height;
        if (rel >= -slack && rel <= 1 + slack) next = target;
      }
      if (!next) {
        next = dropTargetAt(lastX, lastY, '.task-item-wrapper[data-task-id], .group-header[data-section-drag-key], [data-section-drag-key], [data-task-drop-type]');
        if (next?.getAttribute('data-task-id') === task.id) next = null;
      }
      if (next !== target) clearTarget();
      target = next;
      if (!target) return;
      if (target.hasAttribute('data-task-drop-type')) {
        zone = 'sidebar';
        target.setAttribute('data-task-drop-active', 'true');
        return;
      }
      if (target.classList.contains('group-header') || target.hasAttribute('data-section-drag-key')) {
        zone = 'section';
        target.setAttribute('data-task-drop-section', 'true');
        return;
      }
      zone = classifyDropZone(relativeYInRow(target, lastY));
      if (target.getAttribute('data-touch-drag-over') !== zone) target.setAttribute('data-touch-drag-over', zone);
    };
    const autoScroll = createEdgeAutoScroll(findScrollableParent(wrapperRef.current), updateTarget);

    const onMove = (ev: TouchEvent) => {
      const t = ev.touches && ev.touches.length > 0 ? ev.touches[0] : null;
      if (!t) return;
      if (ev.cancelable) ev.preventDefault();
      touchDragGhostRef.current?.move(t.clientY);
      lastX = t.clientX;
      lastY = t.clientY;
      autoScroll.update(lastY);
      updateTarget();
    };

    // Un solo final para soltar y para cancelar: quita las escuchas a la vez.
    let finished = false;
    const finish = (commit: boolean) => {
      if (finished) return;
      finished = true;
      touchDragCleanupRef.current = null;
      autoScroll.stop();
      document.removeEventListener('touchmove', onMove);
      document.removeEventListener('touchend', onEnd);
      document.removeEventListener('touchcancel', onCancel);
      document.removeEventListener('pointerup', onEnd);
      document.removeEventListener('pointercancel', onCancel);
      document.removeEventListener('mouseup', onEnd);
      touchDragGhostRef.current?.remove();
      touchDragGhostRef.current = null;
      if (typeof document !== 'undefined') {
        document.querySelectorAll('.drag-ghost, [data-drag-ghost], [data-touch-drag-ghost]').forEach(el => el.remove());
      }
      setIsDraggingTouch(false);
      touchDragLiftedRef.current = false;
      touchDragActiveRef.current = false;
      document.body.style.overflow = previousBodyOverflow;
      x.set(0);
      if (!commit) {
        clearTarget();
        touchDragActiveRef.current = false;
        return;
      }

      const targetId = target?.getAttribute('data-task-id') || null;
      const targetSectionId = target?.getAttribute('data-section-drag-key') || null;
      const sidebarDropType = target?.getAttribute('data-task-drop-type') as SidebarDropType | null;
      const sidebarDropId = target?.getAttribute('data-task-drop-id') || null;
      const dropZone = zone;
      clearTarget();
      if (dropZone === 'sidebar' && sidebarDropType && sidebarDropId) {
        handleSidebarTaskDrop(task.id, sidebarDropType, sidebarDropId);
      } else if (dropZone === 'section' && targetSectionId) {
        // Soltar sobre la cabecera de una sección: pasa a esa sección (igual que con el ratón).
        useAppStore.getState().updateTaskSection(task.id, targetSectionId);
        HapticService.impact('medium');
      } else if (targetId && targetId !== task.id) {
        if (dropZone === 'inside') {
          nestTask(task.id, targetId);
          HapticService.notification('success');
        } else if (onReorderTasks) {
          onReorderTasks(task.id, targetId, dropZone === 'bottom' ? 'after' : 'before');
          HapticService.impact('medium');
        }
      }
    };
    const onEnd = () => finish(true);
    const onCancel = () => finish(false);
    touchDragCleanupRef.current = onCancel;

    document.body.style.overflow = 'hidden';
    document.addEventListener('touchmove', onMove, { passive: false });
    document.addEventListener('touchend', onEnd);
    document.addEventListener('touchcancel', onCancel);
    document.addEventListener('pointerup', onEnd);
    document.addEventListener('pointercancel', onCancel);
    document.addEventListener('mouseup', onEnd);
  }, [onReorderTasks, task.id, nestTask, x]);

  const handleCheck = () => {
    if (isBlocked) {
      HapticService.notification('warning');
      SoundService.playUncomplete();
      const blockerNames = pendingBlockersList.map(b => `«${b.title}»`).slice(0, 2).join(', ');
      const extra = pendingBlockersList.length > 2 ? ` y ${pendingBlockersList.length - 2} más` : '';
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('show-toast', {
          detail: {
            message: `Bloqueado por: ${blockerNames || 'otra tarea'}${extra}`
          }
        }));
      }
      return;
    }
    if (isEffectivelyDone) {
      HapticService.selection();
      SoundService.playUncomplete();
      onToggle(task.id, true, propReferenceDate ? propReferenceDate.getTime() : undefined);
    } else {
      const isNextFinal = hasTargetCount
        ? (effectiveCurrentCount + 1 >= targetCount)
        : (!task.alerts || task.alerts.length <= 1 || completedAlertsCount + 1 >= totalAlerts);

      if (isNextFinal) {
        HapticService.notification('success');
        SoundService.playComplete();
        if (hasTargetCount || task.vibe?.includes('Celebración') || task.vibe?.includes('Especial')) {
          ConfettiService.fire({ count: 55 });
        }
      } else {
        // Un paso de un hábito (1 de 8 vasos): toque ligero, no el de «hecho».
        HapticService.impact('light');
        SoundService.playPop();
      }
      onToggle(task.id, false, propReferenceDate ? propReferenceDate.getTime() : undefined);
    }
  };

  /** Intro en un recordatorio abre otro justo debajo. */
  const createBelow = () => {
    // Hacer hueco justo debajo. Se renumeran los hermanos en el orden en que se ven
    //    (orden manual y, a igualdad, antigüedad): si varios compartían el mismo número
    //    (todos a 0, típico de listas antiguas), el nuevo acababa al final de la lista.
    const st = useAppStore.getState();
    const same = (a?: string | null, b?: string | null) => (a ?? null) === (b ?? null);
    const siblings = Object.values(st.tasks)
      .filter(t => !t.deleted_at && same(t.categoryId, task.categoryId) && same(t.sectionId, task.sectionId) && same(t.parentId, task.parentId))
      .sort((a, b) => ((a.order ?? 0) - (b.order ?? 0)) || (new Date(a.created_at).getTime() - new Date(b.created_at).getTime()));
    const here = Math.max(0, siblings.findIndex(t => t.id === task.id));
    siblings.forEach((t, i) => {
      const wanted = i <= here ? i : i + 1;
      if (t.order !== wanted) st.updateTask(t.id, { order: wanted });
    });
    const currentOrder = here;
    const newTaskId = crypto.randomUUID();
    useAppStore.getState().addTask({
      id: newTaskId,
      title: '',
      categoryId: task.categoryId,
      sectionId: task.sectionId,
      cycle_id: task.cycle_id,
      parentId: task.parentId,
      order: currentOrder + 1,
      status: 'pending',
      type: 'task',
      created_at: new Date().toISOString()
    });
    useAppStore.getState().setInlineEditingTaskId(newTaskId);
  };

  const priority = priorityOf(task.priority);
  const listTint = taskList?.color;
  return (
    <div
      ref={wrapperRef}
      className="task-item-wrapper"
      data-task-id={task.id}
      data-first={isFirstInSection || undefined}
      data-last={isLastInSection || undefined}
      data-nested={(Boolean(task.parentId) && indent > 0) || undefined}
      data-dragging={isDraggingTouch || undefined}
      data-menu={contextMenuOpen || undefined}
      // El hueco y la línea donde caería la fila los pinta el CSS, igual para ratón y para dedo.
      data-drag-over-pos={dragOverPosition || undefined}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      style={{ ['--tint' as string]: listTint || 'var(--accent)', ['--on-tint' as string]: onTint(listTint), ['--indent' as string]: `${indent}px` }}
      onPointerDown={(e) => {
        if (typeof document !== 'undefined' && document.querySelector('[role="dialog"], [aria-modal="true"], .duration-info-card-overlay, .spotlight-overlay, .drawer-overlay, .prompt-overlay, .premium-overlay')) {
          return;
        }
        if (isEditingTitle || isEditingNote) return;
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        if (onToggleSelect && (isSelectionMode || e.ctrlKey || e.metaKey)) {
          e.stopPropagation();
          onToggleSelect(task.id);
          HapticService.selection();
          return;
        }
        didLongPressRef.current = false;
        touchStartX.current = e.clientX;
        touchStartY.current = e.clientY;
        if (longPressTimer.current) window.clearTimeout(longPressTimer.current);

        if (e.pointerType === 'touch' && onReorderTasks) {
          // Mobile: long press arms touch-drag first; context menu opens on lift-up if finger didn't drag
          longPressTimer.current = window.setTimeout(() => {
            longPressTimer.current = null;
            didLongPressRef.current = true;
            touchDragLiftedRef.current = true;
            HapticService.impact('medium');
          }, 280);
        } else {
          // Desktop / mouse: long press → context menu as before
          longPressTimer.current = window.setTimeout(() => {
            didLongPressRef.current = true;
            openContextMenu();
          }, 380);
        }
      }}
      onClickCapture={(e) => {
        if (didLongPressRef.current) {
          e.stopPropagation();
          e.preventDefault();
        }
      }}
      onPointerMove={(e) => {
        if (e.pointerType === 'touch' && didLongPressRef.current && touchDragLiftedRef.current && !touchDragActiveRef.current && !isDraggingTouch) {
          const dx = Math.abs(e.clientX - touchStartX.current);
          const dy = Math.abs(e.clientY - touchStartY.current);
          if (dx > 10 || dy > 10) {
            touchDragActiveRef.current = true;
            touchDragLiftedRef.current = false;
            setContextMenuOpen(false);
            startTouchDrag(touchStartY.current, touchStartX.current);
          }
        }
        if (!longPressTimer.current) return;
        const dx = Math.abs(e.clientX - touchStartX.current);
        const dy = Math.abs(e.clientY - touchStartY.current);
        if (dx > 20 || dy > 20) {
          window.clearTimeout(longPressTimer.current);
          longPressTimer.current = null;
        }
      }}
      onPointerUp={(e) => {
        if (longPressTimer.current) {
          window.clearTimeout(longPressTimer.current);
          longPressTimer.current = null;
        }
        if (e.pointerType === 'touch' && didLongPressRef.current && touchDragLiftedRef.current && !touchDragActiveRef.current && !isDraggingTouch) {
          touchDragLiftedRef.current = false;
          openContextMenu();
          return;
        }
        touchDragLiftedRef.current = false;
      }}
      onPointerCancel={() => {
        if (longPressTimer.current) {
          window.clearTimeout(longPressTimer.current);
          longPressTimer.current = null;
        }
        touchDragLiftedRef.current = false;
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (typeof document !== 'undefined' && document.querySelector('[role="dialog"], [aria-modal="true"], .duration-info-card-overlay, .spotlight-overlay, .drawer-overlay, .prompt-overlay, .premium-overlay')) {
          return;
        }
        if (longPressTimer.current) {
          window.clearTimeout(longPressTimer.current);
          longPressTimer.current = null;
        }
        openContextMenu();
      }}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      {/* Fixed swipe action backgrounds - hidden during context menu or drag to prevent bleed-through */}
      {!contextMenuOpen && !isDraggingTouch && (
        <TaskSwipeBackground
          isEffectivelyDone={isEffectivelyDone}
          leftBgOpacity={leftBgOpacity}
          leftIconScale={leftIconScale}
          leftIconX={leftIconX}
          rightBgOpacity={rightBgOpacity}
          rightIconScale={rightIconScale}
          rightIconX={rightIconX}
        />
      )}

      {/* La fila: es lo que se desliza con el dedo */}
      <motion.div
        ref={cardRef}
        className={`task-row${contextMenuOpen ? ' selected-card' : ''}`}
        data-state={isEffectivelyDone ? 'done' : undefined}
        data-selected={isSelected || undefined}
        data-blocked={isBlocked || undefined}
        data-rest={task.isRest || undefined}
        data-editing={isEditingTitle || isEditingNote || undefined}
        drag={contextMenuOpen || isDraggingTouch ? false : "x"}
        dragSnapToOrigin
        dragConstraints={{ left: -140, right: 140 }}
        dragElastic={0.25}
        dragTransition={{ bounceStiffness: 500, bounceDamping: 35 }}
        onDragEnd={(_, info) => handleSwipeEnd(info.offset.x)}
        style={{ x }}
      >
        {task.isRest ? (
          <div className="task-rest">
            <RestRowTimer
              title={task.title || 'Descanso entre ejercicios'}
              minutes={task.duration || 2}
              onChangeMinutes={(minutes) => updateTask(task.id, { duration: minutes })}
            />
            {onReorderTasks && (
              <div className="drag-handle touch-drag-handle task-grip" title="Arrastrar para mover el descanso"><GripVertical size={15} /></div>
            )}
          </div>
        ) : (
          <>
            {task.deleted_at ? (
              <button
                type="button"
                className="task-restore hit-44"
                aria-label="Restaurar recordatorio"
                title="Restaurar recordatorio"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  HapticService.notification('success');
                  SoundService.playUncomplete();
                  useAppStore.getState().restoreTask(task.id);
                }}
              >
                <RotateCcw size={14} strokeWidth={2.4} />
              </button>
            ) : isJournalEntry ? (
              // El diario («Qué he hecho») ya está hecho: nada que marcar.
              <span className="task-dot" aria-hidden="true" />
            ) : (
              <TaskCheck
                state={isSkippedThisPeriod ? 'skipped' : isEffectivelyDone ? 'done' : isPartial ? 'partial' : 'todo'}
                label={isEffectivelyDone ? 'Marcar como pendiente' : 'Completar tarea'}
                progress={percentage}
                count={hasTargetCount ? effectiveCurrentCount : undefined}
                blocked={isBlocked}
                onPress={handleCheck}
              />
            )}

            <div
              className="task-row-content"
              onClick={(e) => {
                // Toda la columna es la zona táctil del título (≥ 44 px): tocar el hueco equivale a tocar el texto.
                if (isEditingTitle || task.deleted_at) return;
                if ((e.target as HTMLElement).closest('button, a, input, textarea, [role="button"], [data-meta-field], .task-meta-line')) return;
                setIsEditingTitle(true);
              }}
            >
              {isEditingTitle ? (
                <div className="task-title-edit">
                  {priority && (
                    <button type="button" className={`priority-badge ${priority}`} onClick={handlePriorityBadgeClick} onPointerDown={(e) => e.stopPropagation()} title="Cambiar urgencia" aria-label="Cambiar urgencia">
                      {PRIORITY[priority].mark}
                    </button>
                  )}
              <textarea
                ref={(el) => {
                  titleTextareaRef.current = el;
                  if (el) {
                    adjustTitleTextarea(el);
                    if (inlineEditingTaskId === task.id) {
                      el.focus();
                      setInlineEditingTaskId(null);
                    }
                  }
                }}
                className="task-title-input"
                value={editTitle}
                autoFocus
                rows={1}
                placeholder="Nuevo recordatorio..."
                onChange={e => {
                  setEditTitle(e.target.value);
                  adjustTitleTextarea(e.target);
                }}
                onBlur={handleTitleSubmit}
                onKeyDown={e => {
                  e.stopPropagation();
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    const raw = editTitle.trim();
                    if (!raw) {
                      setIsEditingTitle(false);
                      setInlineEditingTaskId(null);
                      HapticService.selection();
                      if (onDelete) onDelete(task.id);
                      else useAppStore.getState().deleteTask(task.id);
                    } else {
                      // 1. Guardar el recordatorio actual
                      setIsEditingTitle(false);
                      if (raw !== task.title) {
                        const extracted = extractPrice(raw, false);
                        if (extracted && extracted.price > 0) {
                          updateTask(task.id, {
                            title: extracted.cleanText || raw,
                            price: extracted.price
                          });
                        } else {
                          updateTask(task.id, { title: raw });
                        }
                      }
                      // 2. Abrir el siguiente justo debajo, listo para escribir
                      createBelow();
                      HapticService.selection();
                    }
                  } else if (e.key === 'Backspace' && !editTitle) {
                    e.preventDefault();
                    setIsEditingTitle(false);
                    setInlineEditingTaskId(null);
                    HapticService.selection();
                    if (onDelete) onDelete(task.id);
                    else useAppStore.getState().deleteTask(task.id);
                  } else if (e.key === 'Tab') {
                    e.preventDefault();
                    if (e.shiftKey) {
                      if (task.parentId) {
                        nestTask(task.id, undefined);
                        HapticService.selection();
                      }
                    } else {
                      if (previousTaskId && previousTaskId !== task.id) {
                        nestTask(task.id, previousTaskId);
                        HapticService.selection();
                      }
                    }
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    setIsEditingTitle(false);
                    setInlineEditingTaskId(null);
                    if (!editTitle.trim()) {
                      if (onDelete) onDelete(task.id);
                      else useAppStore.getState().deleteTask(task.id);
                    } else {
                      setEditTitle(task.title || '');
                    }
                  }
                }}
                onClick={e => e.stopPropagation()}
                onPointerDown={e => e.stopPropagation()}
                onPointerDownCapture={e => e.stopPropagation()}
                onTouchStart={e => e.stopPropagation()}
                onPaste={e => {
                  const pasted = e.clipboardData.getData('text');
                  if (pasted.includes('\n')) {
                    e.preventDefault();
                    const lines = pasted.split('\n').map(l => l.trim()).filter(Boolean);
                    if (lines.length > 0) {
                      setEditTitle(lines[0]);
                      const { addTask } = useAppStore.getState();
                      lines.slice(1).forEach((line, idx) => {
                        addTask({
                          id: crypto.randomUUID(),
                          title: line,
                          categoryId: task.categoryId,
                          sectionId: task.sectionId,
                          order: (task.order ?? 0) + idx + 1,
                          type: 'task',
                          completed: false,
                          created_at: new Date().toISOString()
                        } as any, { allowDuplicate: true });
                      });
                    }
                  }
                }}
              />
                </div>
              ) : (
                <span
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.currentTarget.click(); } }}
                  onClick={() => setIsEditingTitle(true)}
                  className="task-title"
                >
                  {isBlocked && <Lock size={15} strokeWidth={2.3} className="task-lock" aria-label="Bloqueada" />}
                  {priority && (
                    <>
                      {/* Dentro del título (que ya es un botón) no cabe otro botón: el lector anuncia la prioridad como texto. */}
                      <span className="sr-only">{PRIORITY[priority].spoken}</span>
                      <span className={`priority-badge ${priority}`} onClick={handlePriorityBadgeClick} onPointerDown={(e) => e.stopPropagation()} title="Cambiar urgencia" aria-hidden="true">{PRIORITY[priority].mark}</span>
                    </>
                  )}
                  <span className="task-title-text">
                    {(task.activeSubstitution?.substitutedTitle || task.title) ? (
                      stripPeriodicityPrefix(task.activeSubstitution?.substitutedTitle || task.title).split(/(https?:\/\/[^\s]+)/g).map((part, i) =>
                        part.match(/^https?:\/\//) ? (
                          <a key={i} href={part} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>{part}</a>
                        ) : part
                      )
                    ) : 'Nuevo recordatorio'}
                  </span>
                </span>
              )}

              <TaskNoteEditor
                task={task}
                isEditingNote={isEditingNote}
                isEditingTitle={isEditingTitle}
                editNote={editNote}
                setEditNote={setEditNote}
                handleNoteSubmit={handleNoteSubmit}
                startEditingNote={startEditingNote}
                isEffectivelyDone={isEffectivelyDone}
                lists={lists}
                onNavigateView={onNavigateView}
              />

              {/* Propósitos: valoración del año y último comentario */}
              {!task.parentId && !isEditingTitle && taskList && isGoalsList(taskList.id, taskList) && <GoalStatusRow task={task} />}

              <TaskMetaBadges
                task={task}
                showListName={showListName}
                hideDueDate={hideDueDate || Boolean(expirationStatus && expirationStatus.status !== 'safe')}
                taskList={taskList}
                dueDateColor={dueDateColor}
                cycleBadge={frequencyMode === 'none' ? null : cycleBadge}
                frequencyAsLabel={frequencyMode === 'label'}
                timeOfDayInfo={timeOfDayInfo}
                expiration={expirationStatus}
                onUnskip={isSkippedThisPeriod ? handleSkipTask : undefined}
                onPersonClick={onPersonClick}
                onEdit={onEdit}
                onNavigateView={onNavigateView}
                lists={lists}
                onOpenFrequencyPicker={handleFrequencyBadgeClick}
                streak={habitStreak && habitStreak.count >= 2 ? habitStreak : null}
              />

              {/* Biblioteca: estado, plataforma y nota de la serie, el libro o la película */}
              {(isLifeLibraryList(task.categoryId, taskList) || task.mediaType || task.mediaStatus || task.mediaPlatform || (task.mediaRating && task.mediaRating > 0) || task.mediaNotes || task.mediaRecommendedBy) && (
                <div className="task-media" onClick={(e) => { e.stopPropagation(); onEdit(task.id); }} title="Tocar para editar la ficha">
                  <MediaTrackerFields task={task} onUpdate={(updates) => updateTask(task.id, updates)} isCompact />
                </div>
              )}

              {task.activeSubstitution && (
                <div className="task-hint" data-testid="gym-substituted-badge" onClick={(e) => e.stopPropagation()}>
                  <span>Sustituye a: {task.activeSubstitution.originalTitle}</span>
                  <button
                    type="button"
                    className="task-hint-action"
                    data-testid="gym-revert-swap-btn"
                    aria-label="Restaurar ejercicio original"
                    onClick={(e) => { e.stopPropagation(); HapticService.selection(); revertGymSubstitution(task.id); }}
                  >
                    Volver al original
                  </button>
                </div>
              )}

              {smartSuggestion && !isSuggestionDismissed && !isEffectivelyDone && (
                <div className="task-hint" onClick={(e) => e.stopPropagation()}>
                  <span>{smartSuggestion.prompt}</span>
                  <button type="button" className="task-hint-action" onClick={handleApplySmartSuggestion}>{smartSuggestion.actionLabel}</button>
                  <button type="button" className="task-hint-close hit-44" onClick={handleDismissSmartSuggestion} aria-label="Ignorar sugerencia"><X size={14} strokeWidth={2.4} /></button>
                </div>
              )}
            </div>

            <div className="task-row-trailing">
              {/* Como en Recordatorios: con ratón aparece al pasar por encima; con el dedo, en la fila que se está
                  editando. El lector de pantalla y el teclado lo encuentran siempre. */}
              <button
                type="button"
                className="task-info-btn"
                data-shown={showInfoButton || undefined}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => { e.stopPropagation(); HapticService.selection(); onEdit(task.id); }}
                aria-label={`Detalles de «${task.title || 'recordatorio'}»`}
                title="Detalles"
              >
                <Info size={19} strokeWidth={2} />
              </button>
              {!isMobile && Boolean(onReorderTasks) && (
                <div
                  className="task-drag-handle"
                  role="img"
                  draggable={!isEditingTitle && !isEditingNote && !contextMenuOpen}
                  onDragStart={handleDragStart}
                  onDragEnd={handleDragEnd}
                  onPointerDown={(e) => e.stopPropagation()}
                  title="Arrastrar para reordenar o anidar"
                  aria-label="Arrastrar para reordenar o anidar"
                >
                  <GripVertical size={16} />
                </div>
              )}
              {task.flagged && <Flag size={15} className="task-flag" aria-label="Con marca" />}
              {task.targetCount && task.targetCount > 1 && (
                <TaskHabitCounter
                  task={task}
                  effectiveCurrentCount={effectiveCurrentCount}
                  isEffectivelyDone={isEffectivelyDone}
                  targetCount={targetCount}
                  onToggle={onToggle}
                />
              )}
              {hasChildren && (
                <button
                  type="button"
                  className="task-subtasks-btn"
                  onClick={(e) => { e.stopPropagation(); onToggleExpand?.(); }}
                  title={isExpanded ? 'Ocultar subtareas' : 'Mostrar subtareas'}
                  aria-expanded={isExpanded}
                  aria-label={`${isExpanded ? 'Ocultar' : 'Mostrar'} ${childCount === 1 ? 'la subtarea' : `las ${childCount} subtareas`} de «${task.title}»`}
                >
                  <span>{childCount}</span>
                  <ChevronDown size={16} strokeWidth={2.4} aria-hidden="true" />
                </button>
              )}
              {isGymList(task.categoryId, taskList) && !isEffectivelyDone && (
                <button
                  type="button"
                  data-testid="gym-quick-swap-btn"
                  className="row-icon-btn"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => { e.stopPropagation(); HapticService.selection(); setIsSwapModalOpen(true); }}
                  aria-label={`Sustituir ejercicio «${task.activeSubstitution?.substitutedTitle || task.title}»`}
                  title="¿Máquina ocupada? Cambiar por otro del mismo grupo muscular"
                >
                  <ArrowLeftRight size={16} strokeWidth={2.1} aria-hidden="true" />
                  {!isMobile && <span>Cambiar</span>}
                </button>
              )}
            </div>
          </>
        )}
      </motion.div>

      <ExerciseSwapModal
        task={task}
        isOpen={isSwapModalOpen}
        onClose={() => setIsSwapModalOpen(false)}
      />

      {/* ── Context Menu (Universal Floating Popover) ── */}
      <TaskContextMenu
        task={task}
        isOpen={contextMenuOpen}
        onClose={() => setContextMenuOpen(false)}
        position={contextMenuPosition}
        triggerRect={contextMenuTriggerRect}
        getTriggerElement={getCardElement}
        onEdit={onEdit}
        nestTask={nestTask}
        previousTaskId={previousTaskId}
        setIsDeleteConfirmOpen={setIsDeleteConfirmOpen}
        onOpenZenMode={onOpenZenMode}
        onToggle={(id, forceReverse) => onToggle(id, forceReverse, propReferenceDate ? propReferenceDate.getTime() : undefined)}
        isCompleted={isCompletedPeriod}
        onMoveUp={onMoveUp ? () => onMoveUp(task.id) : undefined}
        onMoveDown={onMoveDown ? () => onMoveDown(task.id) : undefined}
        canMoveUp={canMoveUp}
        canMoveDown={canMoveDown}
        onStartTask={onStartTask ? () => onStartTask(task) : undefined}
        onToggleSelect={onToggleSelect ? () => onToggleSelect(task.id) : undefined}
        onSkipTask={isRecurring ? handleSkipTask : undefined}
        isSkipped={isSkippedThisPeriod}
      />

      {picker?.kind === 'priority' && (
        <TaskQuickPicker
          title="Urgencia"
          anchor={picker.anchor}
          current={priority ?? 'none'}
          options={PRIORITY_OPTIONS}
          onClose={closePicker}
          onPick={(value) => {
            HapticService.impact('medium');
            updateTask(task.id, { priority: value === 'none' ? undefined : value });
            closePicker();
          }}
        />
      )}
      {picker?.kind === 'frequency' && (
        <TaskQuickPicker
          title="Se repite"
          anchor={picker.anchor}
          current={(getTaskPeriodicity(task, listSections, lists) ?? 'none') as FrequencyChoice}
          options={FREQUENCY_OPTIONS}
          onClose={closePicker}
          onPick={(value) => { closePicker(); handleSelectFrequency(value); }}
        />
      )}

      {hasSubtasks ? (
        <DeleteParentModal
          isOpen={isDeleteConfirmOpen}
          parentTitle={task.title}
          childCount={childCount}
          isPermanent={Boolean(task.deleted_at)}
          onDeleteAll={() => {
            setIsDeleteConfirmOpen(false);
            SoundService.playDelete();
            if (task.deleted_at) {
              useAppStore.getState().deleteTaskWithOptions(task.id, { keepSubtasks: false, permanent: true });
              HapticService.notification('warning');
            } else {
              useAppStore.getState().deleteTaskWithOptions(task.id, { keepSubtasks: false });
              HapticService.notification('success');
            }
          }}
          onKeepSubtasks={() => {
            setIsDeleteConfirmOpen(false);
            SoundService.playDelete();
            if (task.deleted_at) {
              useAppStore.getState().deleteTaskWithOptions(task.id, { keepSubtasks: true, permanent: true });
              HapticService.notification('warning');
            } else {
              useAppStore.getState().deleteTaskWithOptions(task.id, { keepSubtasks: true });
              HapticService.notification('success');
            }
          }}
          onCancel={() => setIsDeleteConfirmOpen(false)}
        />
      ) : (
        <ConfirmModal
          isOpen={isDeleteConfirmOpen}
          title={task.deleted_at ? "Eliminar definitivamente" : "Eliminar recordatorio"}
          message={task.deleted_at ? `"${task.title}" se eliminará permanentemente. Esta acción no se puede deshacer.` : `"${task.title}" se moverá a la papelera.`}
          confirmText="Eliminar"
          onCancel={() => setIsDeleteConfirmOpen(false)}
          onConfirm={() => {
            setIsDeleteConfirmOpen(false);
            SoundService.playDelete();
            if (task.deleted_at) {
              useAppStore.getState().permanentDeleteTask(task.id);
              HapticService.notification('warning');
            } else {
              onDelete(task.id);
            }
          }}
        />
      )}

      {feedback && createPortal(
        <motion.div
          className="premium-toast"
          role="status"
          style={{ display: 'flex', alignItems: 'center', gap: 12, justifyContent: 'space-between', minWidth: 260, boxSizing: 'border-box' }}
          initial={{ opacity: 0, y: 14, x: '-50%' }}
          animate={{ opacity: 1, y: 0, x: '-50%' }}
          exit={{ opacity: 0, y: 14, x: '-50%' }}
          transition={{ type: 'spring', stiffness: 420, damping: 30 }}
          drag="x"
          dragConstraints={{ left: -100, right: 100 }}
          onDragEnd={(_, info) => { if (Math.abs(info.offset.x) > 50) setFeedback(null); }}
        >
          <span>{feedback}</span>
          <button
            onClick={() => setFeedback(null)}
            style={{ background: 'transparent', border: 'none', color: 'var(--ink-3)', cursor: 'pointer', display: 'flex', padding: 4 }}
            title="Cerrar"
          >
            <X size={16} />
          </button>
        </motion.div>,
        document.body
      )}
    </div>
  );
});

