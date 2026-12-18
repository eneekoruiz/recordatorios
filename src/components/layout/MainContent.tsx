import { useState, useRef, useMemo, useCallback, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Plus,
  ChevronDown,
  ChevronLeft,
  FolderPlus,
  Settings,
  Trash2,
  MoreHorizontal,
  Edit3,
  X,
  Share2,
  ArrowUpDown,
  Filter,
  CheckSquare,
  Flag,
  FolderOpen,
  Check,
  CalendarClock,
  Sparkles,
  Inbox,
} from 'lucide-react';
import { useAppStore, isTaskCompleted } from '../../store/useAppStore';
import { usePromptStore } from '../../store/usePromptStore';
import { isCompletedInCurrentPeriod } from '../../services/TaskService';
import type { FilterOption, SortOption, TaskItem } from '../../models/Task';
import { TaskCard } from '../tasks/TaskCard';
import { EmptyState } from '../ui/EmptyState';
import { ConfirmModal } from '../ui/ConfirmModal';
import { getCycleIcon, getListIcon } from '../../constants/icons';
import { ListConfigModal } from './ListConfigModal';
import { ShareListModal } from './ShareListModal';
import { SMART_LISTS } from '../../constants/smartLists';
import { QuickAddBar } from '../ui/QuickAddBar';
import { OnboardingGuideCard } from '../ui/OnboardingGuideCard';
import {
  formatCurrency,
  isFutureLocal,
  isOverdueLocal,
  isSameLocalDay,
  isSystemPreferenceList,
  normalizePriority,
} from '../../utils/dateUtils';

interface MainContentProps {
  currentView: string;
  onOpenNewTask: (sectionId?: string) => void;
  onOpenZenMode: (taskId: string) => void;
  onEditTask?: (taskId: string) => void;
  onBackToSidebar?: () => void;
  isMobile?: boolean;
}

type VirtualItemType =
  | { type: 'page-header'; isFirstInSection?: boolean; isLastInSection?: boolean; depth?: number }
  | {
      type: 'header';
      title: string;
      category: string;
      color: string;
      sectionId?: string;
      depth: number;
      isFirstInSection?: boolean;
      isLastInSection?: boolean;
    }
  | {
      type: 'empty-section';
      title: string;
      category: string;
      color: string;
      sectionId?: string;
      depth: number;
      isFirstInSection?: boolean;
      isLastInSection?: boolean;
    }
  | { type: 'task'; task: TaskItem; depth: number; isFirstInSection?: boolean; isLastInSection?: boolean };

const NOOP = () => {};

const SMART_COLORS: Record<string, string> = {
  smart_today: 'var(--accent-blue)',
  smart_scheduled: 'var(--accent-red)',
  smart_all: 'var(--text-secondary)',
  smart_flagged: 'var(--accent-orange)',
  smart_completed: 'var(--text-tertiary)',
  smart_overdue: 'var(--accent-red)',
};

const PRIORITY_RANK: Record<string, number> = {
  high: 3,
  medium: 2,
  low: 1,
  none: 0,
};

export function MainContent({
  currentView,
  onOpenNewTask,
  onOpenZenMode,
  onEditTask,
  onBackToSidebar,
  isMobile = false,
}: MainContentProps) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [sectionMenu, setSectionMenu] = useState<{
    open: boolean;
    x: number;
    y: number;
    sectionId?: string;
    sectionName?: string;
  }>({ open: false, x: 0, y: 0 });
  const sectionTouchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const getTasksByCycle = useAppStore((state) => state.getTasksByCycle);
  const getTasksByList = useAppStore((state) => state.getTasksByList);
  const getSmartSortTasks = useAppStore((state) => state.getSmartSortTasks);
  const toggleTask = useAppStore((state) => state.toggleTask);
  const restoreTask = useAppStore((state) => state.restoreTask);
  const permanentlyDeleteTask = useAppStore((state) => state.permanentlyDeleteTask);
  const emptyTrash = useAppStore((state) => state.emptyTrash);
  const bulkUpdateTasks = useAppStore((state) => state.bulkUpdateTasks);
  const bulkDeleteTasks = useAppStore((state) => state.bulkDeleteTasks);
  const reorderTasks = useAppStore((state) => state.reorderTasks);
  const cycles = useAppStore((state) => state.cycles);
  const updateCycle = useAppStore((state) => state.updateCycle);
  const deleteCycle = useAppStore((state) => state.deleteCycle);
  const lists = useAppStore((state) => state.lists);
  const addListSection = useAppStore((state) => state.addListSection);
  const updateListSection = useAppStore((state) => state.updateListSection);
  const deleteListSection = useAppStore((state) => state.deleteListSection);
  const updateTaskSection = useAppStore((state) => state.updateTaskSection);
  const listSections = useAppStore((state) => state.listSections);
  const tasks = useAppStore((state) => state.tasks);
  const updateList = useAppStore((state) => state.updateList);
  const updateTask = useAppStore((state) => state.updateTask);
  const rescheduleOverdueToToday = useAppStore((state) => state.rescheduleOverdueToToday);
  const currency = useAppStore((state) => state.currency);

  const [isScrolled, setIsScrolled] = useState(false);
  const [sortBy, setSortBy] = useState<SortOption>('manual');
  const [filterBy, setFilterBy] = useState<FilterOption>('all');
  const [showFilterBar, setShowFilterBar] = useState(false);

  // Multi-selection state
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [showBulkMoveMenu, setShowBulkMoveMenu] = useState(false);

  // Drag reorder state
  const [dragSourceTaskId, setDragSourceTaskId] = useState<string | null>(null);
  const [dragOverTaskId, setDragOverTaskId] = useState<string | null>(null);

  // Share modal
  const [isShareModalOpen, setIsShareModalOpen] = useState(false);

  const activeCycles = useMemo(() => (cycles || []).filter((c) => !c.deleted_at), [cycles]);
  const visibleLists = useMemo(
    () => (lists || []).filter((l) => !l.deleted_at && !isSystemPreferenceList(l.id)),
    [lists]
  );

  const currentCycle = useMemo(() => activeCycles.find((c) => c.id === currentView), [activeCycles, currentView]);
  const currentList = useMemo(
    () => visibleLists.find((l) => `list_${l.id}` === currentView),
    [visibleLists, currentView]
  );

  const isListView = currentView.startsWith('list_');
  const isSmartView = currentView.startsWith('smart_');
  const isFolderView = currentView.startsWith('folder_');
  const isTrashView = currentView === 'TRASH';

  const currentFolder = useMemo(
    () => (isFolderView ? visibleLists.find((l) => `folder_${l.id}` === currentView) : undefined),
    [isFolderView, visibleLists, currentView]
  );

  const headerAccentColor = useMemo(() => {
    if (isSmartView) return SMART_COLORS[currentView] || 'var(--accent-primary)';
    if (currentView === 'list_inbox') return '#0a84ff';
    if (isListView && currentList) return currentList.color;
    if (isFolderView && currentFolder) return currentFolder.color;
    if (isTrashView) return 'var(--accent-red)';
    return 'var(--accent-primary)';
  }, [isSmartView, currentView, isListView, currentList, isFolderView, currentFolder, isTrashView]);

  const viewProgress = useMemo(() => {
    const validListIds = new Set(visibleLists.map((l) => l.id));
    const allActiveTasks = Object.values(tasks).filter((t) => !t.deleted_at);
    let scoped: TaskItem[] = [];
    let isCycleScope = false;

    if (currentView === 'smart_today') {
      const now = new Date();
      scoped = allActiveTasks.filter((t) => isSameLocalDay(t.dueDate, now));
    } else if (currentView === 'smart_all') {
      scoped = allActiveTasks;
    } else if (isListView) {
      const listId = currentView.replace('list_', '');
      scoped = allActiveTasks.filter((t) => {
        const taskCat = t.categoryId || (t as { category_id?: string }).category_id;
        const effectiveCat =
          taskCat && taskCat !== 'inbox' && !validListIds.has(taskCat) ? undefined : taskCat;
        return listId === 'inbox' ? effectiveCat === 'inbox' || !effectiveCat : effectiveCat === listId;
      });
    } else if (currentCycle) {
      isCycleScope = true;
      const targetDays = currentCycle.daysValue;
      const matchingIds = new Set(
        activeCycles.filter((c) => c.daysValue <= targetDays).map((c) => c.id)
      );
      scoped = allActiveTasks.filter((t) => Boolean(t.cycle_id && matchingIds.has(t.cycle_id)));
    } else if (isFolderView && currentFolder) {
      const descendantListIds = new Set<string>();
      const queue = [currentFolder.id];
      while (queue.length > 0) {
        const currId = queue.shift()!;
        visibleLists
          .filter((l) => l.parentId === currId)
          .forEach((c) => {
            descendantListIds.add(c.id);
            queue.push(c.id);
          });
      }
      scoped = allActiveTasks.filter((t) => {
        const catId = t.categoryId || (t as { category_id?: string }).category_id;
        return Boolean(catId && descendantListIds.has(catId));
      });
    } else {
      return null;
    }

    const total = scoped.length;
    if (total === 0) return null;
    const completed = scoped.filter((t) =>
      isCycleScope ? isCompletedInCurrentPeriod(t, activeCycles) : isTaskCompleted(t)
    ).length;
    const percent = Math.round((completed / total) * 100);
    return { total, completed, percent };
  }, [tasks, currentView, isListView, currentCycle, isFolderView, currentFolder, visibleLists, activeCycles]);

  // Reset transient selection/menus on view change
  useEffect(() => {
    setIsSelectionMode(false);
    setSelectedIds(new Set());
    setShowBulkMoveMenu(false);
  }, [currentView]);

  // Precompute subtask stats and blocked status once for all TaskCards
  const { childStatsMap, blockedTaskIds } = useMemo(() => {
    const stats = new Map<string, { total: number; completed: number }>();
    const blocked = new Set<string>();

    for (const t of Object.values(tasks)) {
      if (!t || t.deleted_at) continue;
      if (t.parentId) {
        const prev = stats.get(t.parentId) || { total: 0, completed: 0 };
        prev.total += 1;
        if (isTaskCompleted(t) || isCompletedInCurrentPeriod(t, activeCycles)) {
          prev.completed += 1;
        }
        stats.set(t.parentId, prev);
      }
      if (
        t.blockedBy &&
        t.blockedBy.some((depId) => {
          const dep = tasks[depId];
          return (
            dep &&
            !dep.deleted_at &&
            !isTaskCompleted(dep) &&
            !isCompletedInCurrentPeriod(dep, activeCycles)
          );
        })
      ) {
        blocked.add(t.id);
      }
    }

    return { childStatsMap: stats, blockedTaskIds: blocked };
  }, [tasks, activeCycles]);

  const emptyStateProps = useMemo(() => {
    const handleNewTask = () => {
      onOpenNewTask(currentView.startsWith('list_') ? currentView.replace('list_', '') : undefined);
    };

    switch (currentView) {
      case 'smart_today':
        return {
          title: 'Todo al día para hoy',
          subtitle: 'No tienes tareas programadas para el día de hoy. Disfruta tu tiempo o añade algo nuevo.',
          iconName: 'today',
          ctaText: 'Añadir tarea para hoy',
          onAction: handleNewTask,
        };
      case 'smart_scheduled':
        return {
          title: 'Sin tareas programadas',
          subtitle: 'Planifica tus próximos días añadiendo tareas con fecha límite.',
          iconName: 'scheduled',
          ctaText: 'Programar tarea',
          onAction: handleNewTask,
        };
      case 'smart_all':
        return {
          title: 'No hay tareas en absoluto',
          subtitle: 'Tienes todo bajo control. Relájate o añade un nuevo recordatorio.',
          iconName: 'sparkles',
          ctaText: 'Nueva tarea',
          onAction: handleNewTask,
        };
      case 'smart_flagged':
        return {
          title: 'Sin tareas destacadas',
          subtitle: 'Marca tareas importantes con una bandera para tenerlas siempre a la mano.',
          iconName: 'flagged',
          ctaText: 'Añadir tarea destacada',
          onAction: handleNewTask,
        };
      case 'smart_completed':
        return {
          title: 'Sin tareas completadas',
          subtitle: 'A medida que vayas marcando tareas como terminadas, se guardarán aquí.',
          iconName: 'completed',
          ctaText: undefined,
          onAction: undefined,
        };
      case 'smart_overdue':
        return {
          title: '¡Todo al día!',
          subtitle: 'Excelente trabajo, no tienes ninguna tarea atrasada o vencida.',
          iconName: 'overdue',
          ctaText: undefined,
          onAction: undefined,
        };
      case 'list_inbox':
        return {
          title: 'Bandeja de entrada vacía',
          subtitle: 'Todos tus pendientes rápidos están procesados. ¡Gran productividad!',
          iconName: 'inbox',
          ctaText: 'Añadir a bandeja',
          onAction: () => onOpenNewTask('inbox'),
        };
      case 'TRASH':
        return {
          title: 'La papelera está vacía',
          subtitle: 'Cuando elimines tareas o listas, aparecerán aquí antes de borrarse permanentemente.',
          iconName: 'trash',
          ctaText: undefined,
          onAction: undefined,
        };
      case 'cycle_day':
        return {
          title: 'Día libre de ciclos',
          subtitle: 'No hay tareas activas para tu ciclo diario actual.',
          iconName: 'clock',
          ctaText: 'Crear tarea diaria',
          onAction: handleNewTask,
        };
      case 'cycle_week':
        return {
          title: 'Semana despejada',
          subtitle: 'No hay tareas asignadas para tu ciclo semanal actual.',
          iconName: 'clock',
          ctaText: 'Crear tarea semanal',
          onAction: handleNewTask,
        };
      case 'cycle_month':
      case 'cycle_year':
        return {
          title: 'Ciclo temporal despejado',
          subtitle: 'No tienes objetivos o recordatorios para este ciclo temporal.',
          iconName: 'clock',
          ctaText: 'Añadir a ciclo',
          onAction: handleNewTask,
        };
      default:
        return {
          title: `Sin tareas en "${currentList?.name || (currentCycle ? currentCycle.name : 'la lista')}"`,
          subtitle: 'Esta lista está vacía en este momento. Empieza añadiendo tu primer ítem.',
          iconName: 'list',
          ctaText: 'Añadir tarea',
          onAction: handleNewTask,
        };
    }
  }, [currentView, currentList, currentCycle, onOpenNewTask]);

  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isEditingCycle, setIsEditingCycle] = useState(false);
  const [cycleEditName, setCycleEditName] = useState('');
  const [recentlyCompletedIds, setRecentlyCompletedIds] = useState<string[]>([]);
  const [deletedToast, setDeletedToast] = useState<{ id: string; title: string; timeoutId: number } | null>(null);

  const handleDeleteTask = useCallback(
    (id: string) => {
      const taskToDelete = tasks[id];
      if (!taskToDelete) return;

      updateTask(id, { deleted_at: new Date().toISOString() });

      if (deletedToast?.timeoutId) {
        window.clearTimeout(deletedToast.timeoutId);
      }

      const timeoutId = window.setTimeout(() => {
        setDeletedToast(null);
      }, 5000);

      setDeletedToast({ id, title: taskToDelete.title, timeoutId });
    },
    [tasks, updateTask, deletedToast]
  );

  const getTasksForSmartView = useCallback(
    (includeCompleted = false, temporarilyShowIds: string[] = []) => {
      const allTasks = Object.values(tasks).filter((t) => !t.deleted_at);
      const validTasks = includeCompleted
        ? allTasks
        : allTasks.filter((t) => !isTaskCompleted(t) || temporarilyShowIds.includes(t.id));
      let filteredTasks: TaskItem[] = [];
      const now = new Date();

      switch (currentView) {
        case 'smart_today':
          filteredTasks = validTasks.filter((t) => isSameLocalDay(t.dueDate, now));
          break;
        case 'smart_scheduled':
          filteredTasks = validTasks.filter((t) => isFutureLocal(t.dueDate));
          break;
        case 'smart_all':
          filteredTasks = validTasks;
          break;
        case 'smart_flagged':
          filteredTasks = validTasks.filter((t) => Boolean(t.flagged));
          break;
        case 'smart_completed':
          filteredTasks = allTasks.filter((t) => isTaskCompleted(t));
          break;
        case 'smart_overdue':
          filteredTasks = validTasks.filter((t) => isOverdueLocal(t.dueDate));
          break;
      }

      const grouped: Record<string, TaskItem[]> = {};
      filteredTasks.forEach((task) => {
        const catId = task.categoryId || (task as { category_id?: string }).category_id;
        const listName = visibleLists.find((l) => l.id === catId)?.name || 'Sin Lista';
        if (!grouped[listName]) grouped[listName] = [];
        grouped[listName].push(task);
      });
      return grouped;
    },
    [currentView, tasks, visibleLists]
  );

  const resolvedShowCompleted = isListView ? Boolean(currentList?.showCompleted) : false;

  const handleToggleTask = useCallback(
    (id: string, forceReverse?: boolean) => {
      const task = tasks[id];
      if (task) {
        const willBeCompleted = !isTaskCompleted(task);
        if (willBeCompleted) {
          setRecentlyCompletedIds((prev) => [...prev, id]);
          setTimeout(() => {
            setRecentlyCompletedIds((prev) => prev.filter((x) => x !== id));
          }, 3000);
        } else {
          setRecentlyCompletedIds((prev) => prev.filter((x) => x !== id));
        }
      }
      toggleTask(id, forceReverse);
    },
    [tasks, toggleTask]
  );

  const applyFilterAndSort = useCallback(
    (items: TaskItem[]): TaskItem[] => {
      let filtered = items;
      if (filterBy !== 'all' && !isTrashView) {
        filtered = items.filter((t) => {
          if (filterBy === 'high_priority') return normalizePriority(t.priority) === 'high';
          if (filterBy === 'has_date') return Boolean(t.dueDate);
          if (filterBy === 'flagged') return Boolean(t.flagged);
          if (filterBy === 'blocked') return blockedTaskIds.has(t.id);
          return true;
        });
      }

      if (sortBy === 'manual') return filtered;

      return [...filtered].sort((a, b) => {
        switch (sortBy) {
          case 'dueDate': {
            const dA = a.dueDate ? new Date(a.dueDate).getTime() : Number.MAX_SAFE_INTEGER;
            const dB = b.dueDate ? new Date(b.dueDate).getTime() : Number.MAX_SAFE_INTEGER;
            return dA - dB;
          }
          case 'priority':
            return (
              PRIORITY_RANK[normalizePriority(b.priority)] -
              PRIORITY_RANK[normalizePriority(a.priority)]
            );
          case 'title':
            return (a.title || '').localeCompare(b.title || '', 'es');
          case 'price':
            return (b.price || 0) * (b.quantity || 1) - (a.price || 0) * (a.quantity || 1);
          case 'createdAt':
            return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
          default:
            return 0;
        }
      });
    },
    [filterBy, sortBy, isTrashView, blockedTaskIds]
  );

  const groupedTasks = useMemo(() => {
    let rawGrouped: Record<string, TaskItem[]>;

    if (currentView === 'TRASH') {
      rawGrouped = { Papelera: Object.values(tasks).filter((t) => t.deleted_at) };
    } else if (isFolderView) {
      const folderId = currentView.replace('folder_', '');
      const descendantListIds = new Set<string>();
      const queue = [folderId];
      while (queue.length > 0) {
        const currId = queue.shift()!;
        const children = visibleLists.filter((l) => l.parentId === currId);
        children.forEach((c) => {
          descendantListIds.add(c.id);
          queue.push(c.id);
        });
      }

      const allTasks = Object.values(tasks).filter((t) => !t.deleted_at);
      const validTasks = resolvedShowCompleted
        ? allTasks
        : allTasks.filter((t) => !isTaskCompleted(t) || recentlyCompletedIds.includes(t.id));

      const filteredTasks = validTasks.filter((t) => {
        const catId = t.categoryId || (t as { category_id?: string }).category_id;
        return catId && descendantListIds.has(catId);
      });

      const grouped: Record<string, TaskItem[]> = {};
      filteredTasks.forEach((task) => {
        const catId = task.categoryId || (task as { category_id?: string }).category_id;
        const listName = visibleLists.find((l) => l.id === catId)?.name || 'Sin Lista';
        if (!grouped[listName]) grouped[listName] = [];
        grouped[listName].push(task);
      });
      rawGrouped = grouped;
    } else if (isSmartView) {
      rawGrouped = getTasksForSmartView(resolvedShowCompleted, recentlyCompletedIds);
    } else if (isListView) {
      rawGrouped = getTasksByList(currentView.replace('list_', ''), resolvedShowCompleted, recentlyCompletedIds);
    } else {
      rawGrouped = getTasksByCycle(currentView, resolvedShowCompleted, recentlyCompletedIds);
    }

    if (filterBy === 'all' && sortBy === 'manual') {
      return rawGrouped;
    }

    const transformed: Record<string, TaskItem[]> = {};
    for (const [groupKey, groupItems] of Object.entries(rawGrouped)) {
      const processed = applyFilterAndSort(groupItems);
      if (processed.length > 0 || (isListView && groupKey.startsWith('section_') && filterBy === 'all')) {
        transformed[groupKey] = processed;
      }
    }
    return transformed;
  }, [
    currentView,
    isFolderView,
    isSmartView,
    isListView,
    getTasksForSmartView,
    getTasksByList,
    getTasksByCycle,
    tasks,
    resolvedShowCompleted,
    recentlyCompletedIds,
    visibleLists,
    filterBy,
    sortBy,
    applyFilterAndSort,
  ]);

  const smartTasks = useMemo(
    () => (currentView === 'cycle_day' ? getSmartSortTasks() : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [currentView, getSmartSortTasks, tasks]
  );

  const totalCost = useMemo(() => {
    let sum = 0;
    Object.values(groupedTasks)
      .flat()
      .forEach((t) => {
        if (t.isDetailed && t.price) {
          sum += t.price * (t.quantity || 1);
        }
      });
    return sum;
  }, [groupedTasks]);

  const visibleTasks = useMemo(() => Object.values(groupedTasks).flat(), [groupedTasks]);
  const activeVisibleCount = useMemo(() => visibleTasks.filter((t) => !isTaskCompleted(t)).length, [visibleTasks]);
  const completedVisibleCount = useMemo(() => visibleTasks.filter((t) => isTaskCompleted(t)).length, [visibleTasks]);

  const isCatCollapsed = useCallback((cat: string) => Boolean(collapsed[cat]), [collapsed]);

  const toggleCategory = useCallback((cat: string) => {
    setCollapsed((prev) => ({ ...prev, [cat]: !prev[cat] }));
  }, []);

  const getTitle = useCallback(() => {
    if (isSmartView) {
      const names: Record<string, string> = {
        smart_today: 'Hoy',
        smart_scheduled: 'Programado',
        smart_all: 'Todos',
        smart_flagged: 'Destacado',
        smart_completed: 'Terminado',
        smart_overdue: 'Retrasados',
      };
      return names[currentView] || currentView;
    }
    if (currentView === 'TRASH') return 'Papelera Eliminados';
    if (isFolderView) {
      const folderId = currentView.replace('folder_', '');
      const folder = visibleLists.find((l) => l.id === folderId);
      return folder ? folder.name : 'Carpeta';
    }
    if (currentView === 'list_inbox') return 'Bandeja de entrada';
    if (currentCycle) return currentCycle.name;
    if (currentList) return currentList.name;
    return 'Tareas';
  }, [isSmartView, isFolderView, currentView, currentCycle, currentList, visibleLists]);

  const handleAddSection = useCallback(
    async (parentId?: string) => {
      if (!currentList) return;
      const name = await usePromptStore.getState().openPrompt('Nombre de la nueva sección:', 'Ej: Compras');
      if (name) {
        addListSection({
          id: crypto.randomUUID(),
          listId: currentList.id,
          parentId,
          name,
        });
      }
    },
    [currentList, addListSection]
  );

  const [isListConfigOpen, setIsListConfigOpen] = useState(false);
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [confirmProps, setConfirmProps] = useState({ title: '', message: '', onConfirm: () => {} });
  const [editingSectionId, setEditingSectionId] = useState<string | null>(null);
  const [editingSectionName, setEditingSectionName] = useState('');
  const [sectionMenuId, setSectionMenuId] = useState<string | null>(null);
  const [dragOverSectionId, setDragOverSectionId] = useState<string | null>(null);

  useEffect(() => {
    if (!sectionMenu.open && !sectionMenuId) return;
    const handleScroll = (e: Event) => {
      if (e.target instanceof HTMLElement && e.target.closest('.ios-dropdown-menu')) return;
      setSectionMenu({ open: false, x: 0, y: 0 });
      setSectionMenuId(null);
    };
    window.addEventListener('scroll', handleScroll, true);
    return () => window.removeEventListener('scroll', handleScroll, true);
  }, [sectionMenu.open, sectionMenuId]);

  const startEditingSection = useCallback((e: React.MouseEvent, sectionId: string, currentName: string) => {
    e.stopPropagation();
    setEditingSectionId(sectionId);
    setEditingSectionName(currentName);
  }, []);

  const saveSectionName = useCallback(
    (e: React.MouseEvent | React.FocusEvent | React.KeyboardEvent, sectionId: string) => {
      e.stopPropagation();
      if (editingSectionName.trim()) {
        updateListSection(sectionId, editingSectionName.trim());
      }
      setEditingSectionId(null);
    },
    [editingSectionName, updateListSection]
  );

  const handleRenameSectionMenu = useCallback(async () => {
    const secId = sectionMenu.sectionId;
    const secName = sectionMenu.sectionName || '';
    setSectionMenu({ open: false, x: 0, y: 0 });
    if (secId) {
      setEditingSectionId(secId);
      setEditingSectionName(secName);
    } else {
      const newName = await usePromptStore.getState().openPrompt('Renombrar:', secName);
      if (newName && newName.trim()) {
        const listToUpdate = visibleLists.find((l) => l.name === secName);
        if (listToUpdate) updateList(listToUpdate.id, { name: newName.trim() });
      }
    }
  }, [sectionMenu, visibleLists, updateList]);

  const handleAddTaskMenu = useCallback(() => {
    const secId = sectionMenu.sectionId;
    setSectionMenu({ open: false, x: 0, y: 0 });
    onOpenNewTask(secId);
  }, [sectionMenu, onOpenNewTask]);

  const handleDeleteSectionMenu = useCallback(() => {
    const secId = sectionMenu.sectionId;
    setSectionMenu({ open: false, x: 0, y: 0 });
    if (secId) {
      setConfirmProps({
        title: 'Eliminar Sección',
        message: '¿Seguro que quieres borrar esta sección? Las tareas no se borrarán, solo quedarán sin sección.',
        onConfirm: () => deleteListSection(secId),
      });
      setIsConfirmOpen(true);
    }
  }, [sectionMenu, deleteListSection]);

  // Flatten Data
  const flattenedData = useMemo(() => {
    const flat: VirtualItemType[] = [{ type: 'page-header' }];

    if (currentCycle && currentCycle.daysValue === 1 && smartTasks.length > 0 && filterBy === 'all') {
      const prioritizedTasks = smartTasks.filter(
        (t) => t.flagged || t.priority === 'high' || t.priority === 'medium'
      );
      if (prioritizedTasks.length > 0) {
        flat.push({ type: 'header', title: 'Up Next (Priorizado)', category: 'smart', color: '#0a84ff', depth: 0 });
        if (!collapsed['smart']) {
          prioritizedTasks.slice(0, 2).forEach((task) => flat.push({ type: 'task', task, depth: 0 }));
        }
      }
    }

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
        const headerDepth = 0;

        if (categoryOrCycle === 'inbox' || categoryOrCycle === 'undefined' || !categoryOrCycle) {
          headerTitle = 'Sin lista';
          color = '#8e8e93';
        } else {
          const catObj = visibleLists.find((l) => l.id === categoryOrCycle);
          if (catObj) {
            headerTitle = catObj.name;
            color = catObj.color;
          } else if (isSmartView || isFolderView) {
            headerTitle = categoryOrCycle;
          } else {
            headerTitle = 'Sin lista';
            color = '#8e8e93';
          }
        }

        flat.push({ type: 'header', title: headerTitle, category: categoryOrCycle, color, depth: headerDepth });

        if (!collapsed[categoryOrCycle]) {
          const renderSectionTreeForTasks = (
            tasksInScope: TaskItem[],
            listId: string,
            baseDepth: number,
            parentColor: string
          ) => {
            const sectionsForList = (listSections || []).filter((s) => s.listId === listId && !s.deleted_at);
            const tasksBySectionId = new Set(tasksInScope.map((t) => t.id));

            const uncategorized = tasksInScope.filter(
              (t) => !t.sectionId || !sectionsForList.some((s) => s.id === t.sectionId)
            );
            if (uncategorized.length > 0) {
              const roots = uncategorized.filter((t) => !t.parentId || !tasksBySectionId.has(t.parentId));
              const processNode = (task: TaskItem, d: number) => {
                flat.push({ type: 'task', task, depth: d });
                if (!isCatCollapsed(`task_${task.id}`)) {
                  const children = uncategorized.filter((t) => t.parentId === task.id);
                  children.forEach((c) => processNode(c, d + 1));
                }
              };
              roots.forEach((r) => processNode(r, baseDepth));
            }

            const processSection = (secId: string, d: number) => {
              const sec = sectionsForList.find((s) => s.id === secId);
              if (!sec) return;

              const secTasks = tasksInScope.filter((t) => t.sectionId === sec.id);
              const hasTasksRecursively = (sId: string): boolean => {
                if (tasksInScope.some((t) => t.sectionId === sId)) return true;
                return sectionsForList.filter((s) => s.parentId === sId).some((child) => hasTasksRecursively(child.id));
              };

              if (!hasTasksRecursively(sec.id)) return;

              const categoryKey = `section_${sec.id}`;
              flat.push({
                type: 'header',
                title: sec.name,
                category: categoryKey,
                color: parentColor,
                sectionId: sec.id,
                depth: d,
              });

              if (!isCatCollapsed(categoryKey)) {
                if (secTasks.length > 0) {
                  const roots = secTasks.filter((t) => !t.parentId || !tasksBySectionId.has(t.parentId));
                  const processNode = (task: TaskItem, dLevel: number) => {
                    flat.push({ type: 'task', task, depth: dLevel });
                    if (!isCatCollapsed(`task_${task.id}`)) {
                      const children = secTasks.filter((t) => t.parentId === task.id);
                      children.forEach((c) => processNode(c, dLevel + 1));
                    }
                  };
                  roots.forEach((r) => processNode(r, d));
                }

                const childSections = sectionsForList.filter((s) => s.parentId === sec.id);
                childSections.forEach((child) => processSection(child.id, d + 1));
              }
            };

            const rootSections = sectionsForList.filter((s) => !s.parentId);
            rootSections.forEach((sec) => processSection(sec.id, baseDepth));
          };

          const presentCycleIds = Array.from(new Set(categoryTasks.map((t) => t.cycle_id).filter(Boolean))) as string[];
          if (presentCycleIds.length > 1) {
            const sortedCycleIds = presentCycleIds.sort((a, b) => {
              const cA = activeCycles.find((c) => c.id === a)?.daysValue || 0;
              const cB = activeCycles.find((c) => c.id === b)?.daysValue || 0;
              return cA - cB;
            });

            sortedCycleIds.forEach((cId) => {
              const cObj = activeCycles.find((c) => c.id === cId);
              const cName = cObj ? cObj.name : cId;
              const cycleSepKey = `cycle_sep_${categoryOrCycle}_${cId}`;
              flat.push({ type: 'header', title: `⏳ ${cName}`, category: cycleSepKey, color: '#0a84ff', depth: 1 });

              if (!collapsed[cycleSepKey]) {
                const cTasks = categoryTasks.filter((t) => t.cycle_id === cId);
                renderSectionTreeForTasks(cTasks, categoryOrCycle, 2, color);
              }
            });
          } else {
            renderSectionTreeForTasks(categoryTasks, categoryOrCycle, 0, color);
          }
        }
      });
    } else {
      const color = currentList?.color || '#34c759';

      if (groupedTasks['no_section'] && groupedTasks['no_section'].length > 0) {
        if (!collapsed['no_section']) {
          const roots = groupedTasks['no_section'].filter((t) => !t.parentId);
          const processNode = (task: TaskItem, depth: number) => {
            flat.push({ type: 'task', task, depth });
            if (!isCatCollapsed(`task_${task.id}`)) {
              const children = groupedTasks['no_section'].filter((t) => t.parentId === task.id);
              children.forEach((c) => processNode(c, depth + 1));
            }
          };
          roots.forEach((r) => processNode(r, 0));
        }
      }

      const presentCycleKeys = Object.keys(groupedTasks).filter(
        (k) => k.startsWith('cycle_') && groupedTasks[k].length > 0
      );

      if (presentCycleKeys.length > 0) {
        const sortedCycles = presentCycleKeys.sort((a, b) => {
          const idA = a.replace('cycle_', '');
          const idB = b.replace('cycle_', '');
          const cA = activeCycles.find((c) => c.id === idA)?.daysValue || 0;
          const cB = activeCycles.find((c) => c.id === idB)?.daysValue || 0;
          return cA - cB;
        });

        sortedCycles.forEach((catKey) => {
          const cId = catKey.replace('cycle_', '');
          const cObj = activeCycles.find((c) => c.id === cId);
          const cName = cObj ? cObj.name : cId;

          flat.push({ type: 'header', title: `⏳ ${cName}`, category: catKey, color, depth: 0 });
          if (!isCatCollapsed(catKey)) {
            const categoryTasks = groupedTasks[catKey] || [];
            const roots = categoryTasks.filter((t) => !t.parentId);
            const processNode = (task: TaskItem, depthLevel: number) => {
              flat.push({ type: 'task', task, depth: depthLevel });
              if (!isCatCollapsed(`task_${task.id}`)) {
                const children = categoryTasks.filter((t) => t.parentId === task.id);
                children.forEach((c) => processNode(c, depthLevel + 1));
              }
            };
            roots.forEach((r) => processNode(r, 0));
          }
        });
      }

      const sectionsForList = (listSections || []).filter((s) => s.listId === currentList?.id && !s.deleted_at);

      const processSection = (secId: string, depth: number) => {
        const sec = sectionsForList.find((s) => s.id === secId);
        if (!sec) return;

        const categoryKey = `section_${sec.id}`;
        const categoryTasks = groupedTasks[categoryKey] || [];

        const isDuplicateEmpty =
          categoryTasks.length === 0 &&
          presentCycleKeys.some((k) => {
            const cName = activeCycles.find((c) => c.id === k.replace('cycle_', ''))?.name || '';
            return (
              sec.name.toLowerCase().includes(cName.toLowerCase()) ||
              cName.toLowerCase().includes(sec.name.toLowerCase())
            );
          });
        if (isDuplicateEmpty) return;

        flat.push({ type: 'header', title: sec.name, category: categoryKey, color, sectionId: sec.id, depth });

        if (!isCatCollapsed(categoryKey)) {
          if (categoryTasks.length === 0) {
            flat.push({
              type: 'empty-section',
              title: 'Aquí no hay tareas',
              category: categoryKey,
              color,
              sectionId: sec.id,
              depth,
            });
          } else {
            const roots = categoryTasks.filter((t) => !t.parentId);
            const processNode = (task: TaskItem, depthLevel: number) => {
              flat.push({ type: 'task', task, depth: depthLevel });
              if (!isCatCollapsed(`task_${task.id}`)) {
                const children = categoryTasks.filter((t) => t.parentId === task.id);
                children.forEach((c) => processNode(c, depthLevel + 1));
              }
            };
            roots.forEach((r) => processNode(r, depth));
          }

          const childSections = sectionsForList.filter((s) => s.parentId === sec.id);
          childSections.forEach((child) => processSection(child.id, depth + 1));
        }
      };

      const rootSections = sectionsForList.filter((s) => !s.parentId);
      rootSections.forEach((rs) => processSection(rs.id, 0));
    }

    for (let i = 0; i < flat.length; i++) {
      if (flat[i].type === 'task') {
        flat[i].isFirstInSection = i === 0 || flat[i - 1].type !== 'task';
        flat[i].isLastInSection = i === flat.length - 1 || flat[i + 1].type !== 'task';
      }
    }

    return flat;
  }, [
    groupedTasks,
    smartTasks,
    currentCycle,
    currentView,
    collapsed,
    isListView,
    isSmartView,
    isFolderView,
    visibleLists,
    activeCycles,
    listSections,
    currentList,
    isCatCollapsed,
    filterBy,
  ]);

  const parentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (parentRef.current) {
      parentRef.current.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    }
  }, [currentView]);

  const getItemKey = useCallback((item: VirtualItemType, index: number) => {
    if (!item) return index;
    if (item.type === 'page-header') return 'page-header';
    if (item.type === 'header') return `header-${item.category || ''}-${item.sectionId || ''}-${item.title || ''}-${index}`;
    if (item.type === 'empty-section') return `empty-${item.category || ''}-${item.sectionId || ''}-${index}`;
    if (item.type === 'task') return `task-${item.task.id}`;
    return index;
  }, []);

  const handleToggleSelect = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const handleDragReorderDrop = useCallback(
    (targetTaskId: string) => {
      setDragOverTaskId(null);
      if (!dragSourceTaskId || dragSourceTaskId === targetTaskId) {
        setDragSourceTaskId(null);
        return;
      }

      const orderedIds = flattenedData
        .filter((item): item is Extract<VirtualItemType, { type: 'task' }> => item.type === 'task')
        .map((item) => item.task.id);

      const fromIdx = orderedIds.indexOf(dragSourceTaskId);
      const toIdx = orderedIds.indexOf(targetTaskId);
      if (fromIdx === -1 || toIdx === -1) {
        setDragSourceTaskId(null);
        return;
      }

      const nextOrder = [...orderedIds];
      const [moved] = nextOrder.splice(fromIdx, 1);
      nextOrder.splice(toIdx, 0, moved);
      reorderTasks(nextOrder);
      setDragSourceTaskId(null);
    },
    [dragSourceTaskId, flattenedData, reorderTasks]
  );

  const renderTask = useCallback(
    (
      task: TaskItem,
      itemStyle: React.CSSProperties,
      index: number,
      depth: number,
      isFirst: boolean,
      isLast: boolean,
      previousTaskId?: string,
      itemKey?: React.Key
    ) => {
      const childStats = childStatsMap.get(task.id);
      const hasChildren = Boolean(childStats && childStats.total > 0);
      const isExpanded = !isCatCollapsed(`task_${task.id}`);
      const isBlocked = blockedTaskIds.has(task.id);

      return (
        <motion.div
          layout="position"
          initial={{ opacity: 0, height: 0, scaleY: 0.95, overflow: 'hidden' }}
          animate={{ opacity: 1, height: 'auto', scaleY: 1, overflow: 'visible' }}
          exit={{ opacity: 0, height: 0, scaleY: 0.95, overflow: 'hidden' }}
          transition={{ type: 'spring', damping: 28, stiffness: 400 }}
          key={itemKey ?? `task-${task.id}`}
          data-index={index}
          style={{ ...itemStyle, margin: 0, padding: '0 16px', boxSizing: 'border-box' }}
        >
          <div style={{ position: 'relative', width: '100%', boxSizing: 'border-box' }}>
            {depth > 0 && (
              <div
                style={{
                  position: 'absolute',
                  left: 8 + (depth - 1) * 24,
                  top: 0,
                  bottom: 0,
                  width: 2,
                  background: 'var(--accent-primary)',
                  opacity: Math.max(0.15, 1 - depth * 0.2),
                  zIndex: 1,
                  borderRadius: 2,
                }}
              />
            )}

            <TaskCard
              task={task}
              virtualStyle={{ margin: 0, padding: '0 16px', boxSizing: 'border-box' }}
              indent={depth * 24}
              onToggle={handleToggleTask}
              onDelete={handleDeleteTask}
              onOpenZenMode={onOpenZenMode}
              onEdit={onEditTask || NOOP}
              index={index}
              showListName={isSmartView || currentView === 'cycles'}
              isFirstInSection={isFirst}
              isLastInSection={isLast}
              previousTaskId={previousTaskId}
              hasChildren={hasChildren}
              childCount={childStats?.total || 0}
              completedChildCount={childStats?.completed || 0}
              isExpanded={isExpanded}
              onToggleExpand={() => toggleCategory(`task_${task.id}`)}
              isMobile={isMobile}
              isBlocked={isBlocked}
              isTrashView={isTrashView}
              onRestore={restoreTask}
              onPermanentDelete={permanentlyDeleteTask}
              isSelectionMode={isSelectionMode}
              isSelected={selectedIds.has(task.id)}
              onToggleSelect={handleToggleSelect}
              canReorder={sortBy === 'manual' && !isTrashView}
              onDragReorderStart={setDragSourceTaskId}
              onDragReorderOver={(id) => {
                if (dragSourceTaskId && dragSourceTaskId !== id) setDragOverTaskId(id);
              }}
              onDragReorderDrop={handleDragReorderDrop}
              isDragTarget={dragOverTaskId === task.id}
            />
          </div>
        </motion.div>
      );
    },
    [
      childStatsMap,
      blockedTaskIds,
      isCatCollapsed,
      toggleCategory,
      handleToggleTask,
      handleDeleteTask,
      onOpenZenMode,
      onEditTask,
      isSmartView,
      currentView,
      isMobile,
      isTrashView,
      restoreTask,
      permanentlyDeleteTask,
      isSelectionMode,
      selectedIds,
      handleToggleSelect,
      sortBy,
      dragSourceTaskId,
      dragOverTaskId,
      handleDragReorderDrop,
    ]
  );

  const CycleIcon = currentCycle ? getCycleIcon(currentCycle.icon) : null;
  const smartListInfo = isSmartView ? SMART_LISTS.find((l) => l.id === currentView) : null;
  const SmartIcon = smartListInfo ? smartListInfo.icon : null;
  const movableLists = visibleLists.filter((l) => !l.isFolder);

  return (
    <main
      className="main-content"
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100dvh',
        overflow: 'hidden',
        overflowX: 'hidden',
        overscrollBehaviorX: 'none',
      }}
    >
      {/* Sticky Glass Top Bar */}
      <header
        className="glass-header"
        style={{
          position: 'relative',
          flexShrink: 0,
          paddingTop: 'calc(env(safe-area-inset-top, 0px) + 12px)',
          paddingBottom: '12px',
          paddingLeft: '16px',
          paddingRight: '16px',
          minHeight: 'calc(env(safe-area-inset-top, 0px) + 56px)',
          display: 'flex',
          width: '100%',
          alignItems: 'center',
          justifyContent: 'space-between',
          zIndex: 100,
          boxSizing: 'border-box',
          background: isScrolled ? 'var(--bg-surface-glass)' : 'transparent',
          borderBottom: isScrolled ? '0.5px solid var(--border-subtle)' : '0.5px solid transparent',
          backdropFilter: isScrolled ? 'blur(20px) saturate(180%)' : 'none',
          WebkitBackdropFilter: isScrolled ? 'blur(20px) saturate(180%)' : 'none',
          transition: 'background 0.25s ease, border-color 0.25s ease, backdrop-filter 0.25s ease',
        }}
      >
        {isMobile && onBackToSidebar ? (
          <button
            onClick={onBackToSidebar}
            className="back-btn-ios"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 4,
              background: 'transparent',
              border: 'none',
              color: 'var(--accent-primary, #0a84ff)',
              fontWeight: 500,
              fontSize: '1.05rem',
              cursor: 'pointer',
              padding: '4px 8px 4px 0',
              WebkitTapHighlightColor: 'transparent',
              flexShrink: 0,
              zIndex: 10,
            }}
            title="Volver a listas"
          >
            <ChevronLeft size={22} /> Listas
          </button>
        ) : (
          <div style={{ minWidth: 24, flexShrink: 0 }} />
        )}

        <div
          style={{
            flex: 1,
            minWidth: 0,
            textAlign: 'center',
            fontWeight: 600,
            fontSize: '1rem',
            color: isSmartView ? SMART_COLORS[currentView] : currentList ? currentList.color : 'var(--text-primary)',
            opacity: isScrolled ? 1 : 0,
            transform: isScrolled ? 'translateY(0)' : 'translateY(4px)',
            transition: 'opacity 0.25s ease, transform 0.25s ease',
            pointerEvents: isScrolled ? 'auto' : 'none',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            padding: '0 8px',
          }}
        >
          {getTitle()}
        </div>

        <div
          className="header-actions"
          style={{
            display: 'flex',
            gap: '8px',
            alignItems: 'center',
            marginLeft: 'auto',
            flexWrap: 'nowrap',
            flexShrink: 0,
            justifyContent: 'flex-end',
            position: 'relative',
          }}
        >
          {isTrashView && visibleTasks.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setConfirmProps({
                  title: 'Vaciar papelera',
                  message: `Se eliminarán permanentemente ${visibleTasks.length} recordatorios. Esta acción no se puede deshacer.`,
                  onConfirm: () => {
                    emptyTrash();
                    window.dispatchEvent(new CustomEvent('show-toast', { detail: 'Papelera vaciada' }));
                  },
                });
                setIsConfirmOpen(true);
              }}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '7px 12px',
                borderRadius: 999,
                border: 'none',
                background: 'rgba(255, 59, 48, 0.14)',
                color: 'var(--accent-red)',
                fontSize: '0.82rem',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <Trash2 size={14} /> Vaciar papelera
            </button>
          )}

          {!isTrashView && (
            <button
              type="button"
              className="icon-btn"
              onClick={() => {
                setIsSelectionMode((prev) => !prev);
                setSelectedIds(new Set());
              }}
              title={isSelectionMode ? 'Salir de selección múltiple' : 'Selección múltiple'}
              style={{
                color: isSelectionMode ? 'white' : 'var(--accent-primary)',
                background: isSelectionMode ? 'var(--accent-primary)' : undefined,
              }}
            >
              <CheckSquare size={18} />
            </button>
          )}

          {isListView && currentList && (
            <div style={{ position: 'relative' }}>
              <button className="icon-btn" onClick={() => setIsMenuOpen(!isMenuOpen)} title="Opciones de Lista">
                <MoreHorizontal size={20} color="var(--accent-primary)" />
              </button>
              <AnimatePresence>
                {isMenuOpen && (
                  <>
                    <motion.div
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      style={{ position: 'fixed', inset: 0, zIndex: 90, background: 'rgba(0,0,0,0.15)' }}
                      onClick={() => setIsMenuOpen(false)}
                    />
                    <motion.div
                      className="ios-dropdown-menu glass-panel"
                      initial={{ opacity: 0, scale: 0.92, y: -6, transformOrigin: 'top right' }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.92, y: -6 }}
                      transition={{ type: 'spring', stiffness: 500, damping: 30 }}
                      style={{ position: 'absolute', right: 0, top: '100%', marginTop: 10, zIndex: 100 }}
                    >
                      <button
                        className="ios-dropdown-item"
                        onClick={() => {
                          updateList(currentList.id, { showCompleted: !currentList.showCompleted });
                          setIsMenuOpen(false);
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={Boolean(currentList.showCompleted)}
                          readOnly
                          style={{ marginRight: 12, pointerEvents: 'none', accentColor: 'var(--accent-primary)' }}
                        />
                        Mostrar Completados
                      </button>
                      <button
                        className="ios-dropdown-item"
                        onClick={() => {
                          updateList(currentList.id, { isFinancial: !currentList.isFinancial });
                          setIsMenuOpen(false);
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={Boolean(currentList.isFinancial)}
                          readOnly
                          style={{ marginRight: 12, pointerEvents: 'none', accentColor: 'var(--accent-primary)' }}
                        />
                        Modo Financiero
                      </button>
                      <button
                        className="ios-dropdown-item"
                        onClick={() => {
                          setIsShareModalOpen(true);
                          setIsMenuOpen(false);
                        }}
                      >
                        <Share2 size={16} />
                        Compartir Lista
                      </button>
                      <div className="ios-dropdown-divider" style={{ height: 1, background: 'var(--border-subtle)', margin: '4px 0' }} />
                      <button
                        className="ios-dropdown-item"
                        onClick={() => {
                          setIsListConfigOpen(true);
                          setIsMenuOpen(false);
                        }}
                      >
                        <Settings size={16} />
                        Personalizar Lista
                      </button>
                    </motion.div>
                  </>
                )}
              </AnimatePresence>
            </div>
          )}

          {isListView && (
            <button className="icon-btn" onClick={() => handleAddSection()} title="Añadir Sección Raíz">
              <FolderPlus size={20} color="var(--accent-primary)" />
            </button>
          )}
          {!isTrashView && (
            <button className="icon-btn" onClick={() => onOpenNewTask()} title="Añadir Tarea">
              <Plus size={22} color="var(--accent-primary)" />
            </button>
          )}
        </div>
      </header>

      {/* Scroll Container */}
      <div
        ref={parentRef}
        onScroll={(e) => {
          setIsScrolled(e.currentTarget.scrollTop > 20);
        }}
        style={{
          flex: 1,
          position: 'relative',
          overflowY: 'auto',
          overflowX: 'hidden',
          overscrollBehaviorY: 'auto',
          overscrollBehaviorX: 'none',
          touchAction: 'pan-y',
          WebkitOverflowScrolling: 'touch',
          paddingBottom: 'max(56px, calc(env(safe-area-inset-bottom) + 40px))',
        }}
      >
        <div
          className="tasks-container"
          style={{
            display: 'flex',
            flexDirection: 'column',
            width: '100%',
            position: 'relative',
            background: 'transparent',
            overflowX: 'hidden',
            touchAction: 'pan-y',
            minHeight: '100%',
            boxSizing: 'border-box',
          }}
        >
          {flattenedData.map((data, index) => {
            const hasAnyTasks = visibleTasks.length > 0 || smartTasks.length > 0 || filterBy !== 'all';
            if (!hasAnyTasks && data.type !== 'page-header') return null;

            const itemKey = getItemKey(data, index);
            const itemStyle: React.CSSProperties = {
              position: 'relative',
              width: '100%',
              zIndex: data.type === 'header' || data.type === 'empty-section' ? 10 : 1,
              boxSizing: 'border-box',
            };

            if (data.type === 'page-header') {
              return (
                <div key={itemKey} data-index={index} style={{ ...itemStyle, zIndex: 20, margin: 0, boxSizing: 'border-box' }}>
                  <header
                    className="content-header"
                    style={{
                      padding: '14px 16px 16px 16px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '12px',
                      flexShrink: 0,
                      margin: '4px 12px 10px 12px',
                      borderRadius: 20,
                      borderBottom: 'none',
                      background: `radial-gradient(ellipse 80% 110% at 12% 0%, color-mix(in srgb, ${headerAccentColor} 14%, transparent), transparent 72%)`,
                      boxSizing: 'border-box',
                    }}
                  >
                    <div style={{ width: '100%', boxSizing: 'border-box', display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
                      <h1
                        className="text-display"
                        style={{
                          fontSize: '34px',
                          fontWeight: 700,
                          lineHeight: '1.2',
                          wordBreak: 'break-word',
                          letterSpacing: '-0.5px',
                          color: isSmartView
                            ? SMART_COLORS[currentView]
                            : isListView && currentList
                              ? currentList.color
                              : isFolderView
                                ? currentFolder?.color || 'var(--text-primary)'
                                : 'var(--text-primary)',
                          display: 'flex',
                          alignItems: 'center',
                          margin: 0,
                          padding: 0,
                          boxSizing: 'border-box',
                        }}
                      >
                        {CycleIcon && <CycleIcon size={32} color="var(--accent-primary)" style={{ marginRight: 12 }} />}
                        {SmartIcon && smartListInfo && (
                          <div
                            style={{
                              marginRight: 12,
                              width: 38,
                              height: 38,
                              borderRadius: '50%',
                              backgroundColor: smartListInfo.color,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              boxShadow: `0 4px 12px ${smartListInfo.color}40`,
                            }}
                          >
                            <SmartIcon size={22} color="white" />
                          </div>
                        )}
                        {currentView === 'list_inbox' && (
                          <div
                            style={{
                              marginRight: 12,
                              width: 38,
                              height: 38,
                              borderRadius: '50%',
                              backgroundColor: '#0a84ff',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              boxShadow: '0 4px 12px rgba(10, 132, 255, 0.35)',
                            }}
                          >
                            <Inbox size={20} color="white" />
                          </div>
                        )}
                        {isListView && currentList && (() => {
                          const HeaderListIcon = getListIcon(currentList.icon, currentList.isFolder);
                          return (
                            <div
                              style={{
                                marginRight: 12,
                                width: 38,
                                height: 38,
                                borderRadius: '50%',
                                backgroundColor: currentList.color,
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                boxShadow: `0 4px 12px ${currentList.color}40`,
                              }}
                            >
                              <HeaderListIcon size={20} color="white" />
                            </div>
                          );
                        })()}
                        {isFolderView && currentFolder && (() => {
                          const HeaderFolderIcon = getListIcon(currentFolder.icon, true);
                          return (
                            <div
                              style={{
                                marginRight: 12,
                                width: 38,
                                height: 38,
                                borderRadius: '50%',
                                backgroundColor: currentFolder.color,
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                boxShadow: `0 4px 12px ${currentFolder.color}40`,
                              }}
                            >
                              <HeaderFolderIcon size={20} color="white" />
                            </div>
                          );
                        })()}

                        {isEditingCycle && currentCycle ? (
                          <input
                            type="text"
                            value={cycleEditName}
                            onChange={(e) => setCycleEditName(e.target.value)}
                            onBlur={() => {
                              if (cycleEditName.trim()) {
                                updateCycle(currentCycle.id, { name: cycleEditName.trim() });
                              }
                              setIsEditingCycle(false);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') e.currentTarget.blur();
                            }}
                            autoFocus
                            style={{
                              background: 'transparent',
                              border: 'none',
                              borderBottom: '2px solid var(--accent-primary)',
                              color: 'inherit',
                              fontSize: 'inherit',
                              fontFamily: 'inherit',
                              outline: 'none',
                              width: 'auto',
                            }}
                          />
                        ) : (
                          <span
                            onDoubleClick={() => {
                              if (currentCycle) {
                                setCycleEditName(currentCycle.name);
                                setIsEditingCycle(true);
                              }
                            }}
                            style={{ cursor: currentCycle ? 'text' : 'default' }}
                            title={currentCycle ? 'Doble click para editar nombre' : undefined}
                          >
                            {getTitle()}
                          </span>
                        )}
                      </h1>

                      {currentCycle && (
                        <div className="content-stats" style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginLeft: '4px' }}>
                          <span
                            className="stat-chip"
                            style={{
                              minHeight: '32px',
                              padding: '4px 12px',
                              display: 'inline-flex',
                              alignItems: 'center',
                              background: 'var(--bg-card)',
                              border: '1px solid var(--border-subtle)',
                              borderRadius: 999,
                            }}
                          >
                            <strong>{activeVisibleCount}</strong> &nbsp;pendientes
                          </span>
                          <span
                            className="stat-chip"
                            style={{
                              minHeight: '32px',
                              padding: '4px 12px',
                              display: 'inline-flex',
                              alignItems: 'center',
                              background: 'var(--bg-card)',
                              border: '1px solid var(--border-subtle)',
                              borderRadius: 999,
                            }}
                          >
                            <strong>{completedVisibleCount}</strong> &nbsp;completadas
                          </span>
                        </div>
                      )}

                      {currentCycle && !['cycle_day', 'cycle_week', 'cycle_month', 'cycle_year'].includes(currentCycle.id) && (
                        <div>
                          <button
                            onClick={() => {
                              setConfirmProps({
                                title: 'Eliminar Ciclo',
                                message: `¿Estás seguro de eliminar el ciclo ${currentCycle.name}? Esta acción no se puede deshacer.`,
                                onConfirm: () => deleteCycle(currentCycle.id),
                              });
                              setIsConfirmOpen(true);
                            }}
                            className="time-pill"
                            style={{ cursor: 'pointer', background: 'rgba(255, 69, 58, 0.1)', color: 'var(--accent-red)', border: 'none' }}
                          >
                            Eliminar Ciclo
                          </button>
                        </div>
                      )}

                      {totalCost > 0 && (
                        <div
                          style={{
                            display: 'inline-block',
                            background: 'var(--accent-glow)',
                            color: 'var(--accent-primary)',
                            padding: '6px 12px',
                            borderRadius: 999,
                            fontWeight: 700,
                            border: '1px solid rgba(37,99,235,0.12)',
                          }}
                        >
                          Total Estimado: {formatCurrency(totalCost, currency)}
                        </div>
                      )}

                      {currentView === 'smart_overdue' && activeVisibleCount > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            const moved = rescheduleOverdueToToday();
                            window.dispatchEvent(
                              new CustomEvent('show-toast', {
                                detail:
                                  moved === 1
                                    ? '1 tarea movida a hoy'
                                    : `${moved} tareas movidas a hoy`,
                              })
                            );
                          }}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 6,
                            padding: '7px 14px',
                            borderRadius: 999,
                            border: 'none',
                            background: 'var(--accent-primary)',
                            color: 'white',
                            fontSize: '0.82rem',
                            fontWeight: 650,
                            cursor: 'pointer',
                            boxShadow: '0 4px 12px var(--accent-glow)',
                          }}
                        >
                          <CalendarClock size={15} /> Reprogramar todas para hoy
                        </button>
                      )}
                    </div>

                    {/* Sleek View Progress Bar */}
                    {viewProgress && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, width: '100%' }}>
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            fontSize: '0.78rem',
                            fontWeight: 600,
                            color: 'var(--text-secondary)',
                          }}
                        >
                          <span>
                            {viewProgress.completed} de {viewProgress.total} completadas
                          </span>
                          {viewProgress.percent === 100 ? (
                            <span
                              style={{
                                color: 'var(--accent-green)',
                                fontWeight: 700,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 4,
                              }}
                            >
                              <Sparkles size={13} /> ¡Todo completado!
                            </span>
                          ) : (
                            <span>{viewProgress.percent}%</span>
                          )}
                        </div>
                        <div className="view-progress-track">
                          <div
                            className="view-progress-fill"
                            style={{
                              width: `${viewProgress.percent}%`,
                              background:
                                viewProgress.percent === 100
                                  ? 'var(--accent-green)'
                                  : headerAccentColor,
                            }}
                          />
                        </div>
                      </div>
                    )}

                    {/* Compact Sort & Filter Toolbar */}
                    {!isTrashView && (visibleTasks.length > 0 || filterBy !== 'all') && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <div
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 6,
                              padding: '5px 10px',
                              borderRadius: 999,
                              background: 'var(--bg-hover)',
                              border: '1px solid var(--border-subtle)',
                              fontSize: '0.8rem',
                              color: 'var(--text-secondary)',
                            }}
                          >
                            <ArrowUpDown size={13} />
                            <select
                              aria-label="Ordenar tareas"
                              value={sortBy}
                              onChange={(e) => setSortBy(e.target.value as SortOption)}
                              style={{
                                border: 'none',
                                background: 'transparent',
                                color: 'var(--text-primary)',
                                fontSize: '0.8rem',
                                fontWeight: 600,
                                cursor: 'pointer',
                                outline: 'none',
                              }}
                            >
                              <option value="manual">Orden: Manual</option>
                              <option value="dueDate">Orden: Fecha</option>
                              <option value="priority">Orden: Prioridad</option>
                              <option value="title">Orden: Nombre</option>
                              <option value="price">Orden: Precio</option>
                              <option value="createdAt">Orden: Recientes</option>
                            </select>
                          </div>

                          <button
                            type="button"
                            onClick={() => setShowFilterBar((prev) => !prev)}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 6,
                              padding: '5px 12px',
                              borderRadius: 999,
                              border: '1px solid var(--border-subtle)',
                              background: filterBy !== 'all' || showFilterBar ? 'var(--accent-glow)' : 'var(--bg-hover)',
                              color: filterBy !== 'all' || showFilterBar ? 'var(--accent-primary)' : 'var(--text-secondary)',
                              fontSize: '0.8rem',
                              fontWeight: 600,
                              cursor: 'pointer',
                            }}
                          >
                            <Filter size={13} />
                            {filterBy === 'all' ? 'Filtrar' : 'Filtro activo'}
                          </button>

                          {filterBy !== 'all' && (
                            <button
                              type="button"
                              onClick={() => setFilterBy('all')}
                              style={{
                                background: 'transparent',
                                border: 'none',
                                color: 'var(--accent-red)',
                                fontSize: '0.78rem',
                                fontWeight: 600,
                                cursor: 'pointer',
                              }}
                            >
                              Limpiar filtro
                            </button>
                          )}
                        </div>

                        {(showFilterBar || filterBy !== 'all') && (
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            {(
                              [
                                { id: 'all', label: 'Todas' },
                                { id: 'high_priority', label: '🚨 Alta prioridad' },
                                { id: 'has_date', label: '📅 Con fecha' },
                                { id: 'flagged', label: '🚩 Destacadas' },
                                { id: 'blocked', label: '🔒 Bloqueadas' },
                              ] as { id: FilterOption; label: string }[]
                            ).map((pill) => (
                              <button
                                key={pill.id}
                                type="button"
                                onClick={() => setFilterBy(pill.id)}
                                style={{
                                  padding: '4px 10px',
                                  borderRadius: 999,
                                  border: '1px solid var(--border-subtle)',
                                  background: filterBy === pill.id ? 'var(--accent-primary)' : 'var(--bg-surface)',
                                  color: filterBy === pill.id ? 'white' : 'var(--text-secondary)',
                                  fontSize: '0.78rem',
                                  fontWeight: 600,
                                  cursor: 'pointer',
                                }}
                              >
                                {pill.label}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    <OnboardingGuideCard />
                  </header>
                </div>
              );
            } else if (data.type === 'header') {
              const isCustomSection = data.sectionId !== undefined;
              const sectionId = data.sectionId;
              const isDraggingOver = dragOverSectionId === sectionId && isCustomSection;
              const showDivider = index > 0 && flattenedData[index - 1]?.type !== 'page-header';

              return (
                <div
                  key={itemKey}
                  data-index={index}
                  className="group-header"
                  style={{
                    ...itemStyle,
                    borderBottom: 'none',
                    borderTop: 'none',
                    paddingLeft: `calc(32px + ${data.depth * 24}px)`,
                    paddingRight: '16px',
                    minHeight: showDivider ? 56 : 44,
                    paddingTop: showDivider ? 16 : 8,
                    paddingBottom: 8,
                    margin: 0,
                    boxSizing: 'border-box',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'center',
                    outline: isDraggingOver ? `2px solid ${data.color}` : undefined,
                    background: isDraggingOver ? `${data.color}14` : 'transparent',
                    zIndex: sectionMenuId === data.sectionId ? 50 : 10,
                  }}
                  onClick={() => toggleCategory(data.category)}
                  onDragOver={
                    isCustomSection
                      ? (e) => {
                          e.preventDefault();
                          setDragOverSectionId(data.sectionId!);
                        }
                      : undefined
                  }
                  onDragLeave={isCustomSection ? () => setDragOverSectionId(null) : undefined}
                  onDrop={
                    isCustomSection
                      ? (e) => {
                          e.preventDefault();
                          setDragOverSectionId(null);
                          const taskId = e.dataTransfer.getData('text/plain');
                          if (taskId) updateTaskSection(taskId, data.sectionId!);
                        }
                      : undefined
                  }
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setSectionMenu({ open: true, x: e.clientX, y: e.clientY, sectionId: data.sectionId, sectionName: data.title });
                  }}
                  onPointerDown={(e) => {
                    if (sectionTouchTimer.current) clearTimeout(sectionTouchTimer.current);
                    const clientX = e.clientX;
                    const clientY = e.clientY;
                    const secId = data.sectionId;
                    const secTitle = data.title;
                    sectionTouchTimer.current = setTimeout(() => {
                      setSectionMenu({ open: true, x: clientX, y: clientY, sectionId: secId, sectionName: secTitle });
                    }, 400);
                  }}
                  onPointerUp={() => {
                    if (sectionTouchTimer.current) clearTimeout(sectionTouchTimer.current);
                  }}
                  onPointerCancel={() => {
                    if (sectionTouchTimer.current) clearTimeout(sectionTouchTimer.current);
                  }}
                  onPointerMove={() => {
                    if (sectionTouchTimer.current) clearTimeout(sectionTouchTimer.current);
                  }}
                >
                  {showDivider && (
                    <div
                      className="ios-section-divider"
                      style={{ height: '0.5px', background: 'var(--separator-color, rgba(142, 142, 147, 0.3))', margin: '0 0 12px 0', width: '100%' }}
                    />
                  )}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, width: '100%' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1, minWidth: 0 }}>
                      {isCustomSection && editingSectionId === data.sectionId ? (
                        <input
                          type="text"
                          value={editingSectionName}
                          onChange={(e) => setEditingSectionName(e.target.value)}
                          onBlur={(e) => saveSectionName(e, data.sectionId!)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') saveSectionName(e, data.sectionId!);
                          }}
                          autoFocus
                          onClick={(e) => e.stopPropagation()}
                          style={{
                            background: 'transparent',
                            border: 'none',
                            borderBottom: `2px solid ${data.color}`,
                            color: 'inherit',
                            fontSize: 'inherit',
                            fontFamily: 'inherit',
                            outline: 'none',
                          }}
                        />
                      ) : (
                        <h3
                          onDoubleClick={(e) => isCustomSection && startEditingSection(e, data.sectionId!, data.title)}
                          style={{
                            cursor: isCustomSection ? 'text' : 'pointer',
                            fontWeight: data.depth === 0 ? 700 : 600,
                            color: data.depth === 0 ? 'var(--text-primary)' : data.depth === 1 ? 'var(--text-secondary)' : 'var(--text-tertiary)',
                            fontSize: data.depth === 0 ? '1.2rem' : data.depth === 1 ? '1rem' : '0.85rem',
                            textTransform: data.depth >= 2 ? 'uppercase' : 'none',
                            letterSpacing: data.depth >= 2 ? '0.5px' : '0',
                            lineHeight: '1.3',
                            minHeight: '28px',
                            wordBreak: 'break-word',
                            margin: 0,
                            padding: '4px 0',
                            boxSizing: 'border-box',
                          }}
                          title={isCustomSection ? 'Doble click para editar' : ''}
                        >
                          {data.title}
                        </h3>
                      )}
                      {isCustomSection && (
                        <div style={{ position: 'relative' }}>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setSectionMenuId(sectionMenuId === data.sectionId ? null : data.sectionId!);
                            }}
                            style={{ background: 'none', border: 'none', cursor: 'pointer', opacity: 0.5, padding: 4 }}
                            title="Opciones de sección"
                          >
                            <MoreHorizontal size={16} color="var(--text-primary)" />
                          </button>

                          {sectionMenuId === data.sectionId && (
                            <>
                              <div
                                style={{ position: 'fixed', inset: 0, zIndex: 90 }}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSectionMenuId(null);
                                }}
                              />
                              <div
                                className="ios-dropdown-menu"
                                style={{ position: 'absolute', left: '0', top: '100%', marginTop: '8px', zIndex: 100 }}
                                onClick={(e) => e.stopPropagation()}
                              >
                                <button
                                  className="ios-dropdown-item"
                                  onClick={() => {
                                    setSectionMenuId(null);
                                    onOpenNewTask(data.sectionId);
                                  }}
                                >
                                  <Plus size={16} /> Añadir tarea
                                </button>
                                <button
                                  className="ios-dropdown-item"
                                  onClick={() => {
                                    setSectionMenuId(null);
                                    handleAddSection(data.sectionId);
                                    if (isCatCollapsed(data.category)) toggleCategory(data.category);
                                  }}
                                >
                                  <FolderPlus size={16} /> Añadir sección anidada
                                </button>
                                <div className="ios-dropdown-divider" />
                                <button
                                  className="ios-dropdown-item danger"
                                  onClick={() => {
                                    const targetSecId = data.sectionId!;
                                    setSectionMenuId(null);
                                    setConfirmProps({
                                      title: 'Eliminar Sección',
                                      message: '¿Seguro que quieres borrar esta sección? Las tareas no se borrarán, solo quedarán sin sección.',
                                      onConfirm: () => deleteListSection(targetSecId),
                                    });
                                    setIsConfirmOpen(true);
                                  }}
                                >
                                  <Trash2 size={16} /> Eliminar sección
                                </button>
                              </div>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                    <ChevronDown
                      size={18}
                      color="var(--text-tertiary)"
                      style={{
                        transform: isCatCollapsed(data.category) ? 'rotate(-90deg)' : 'none',
                        transition: 'transform 0.2s',
                        flexShrink: 0,
                      }}
                    />
                  </div>
                  {isCustomSection && dragOverSectionId === data.sectionId && (
                    <span style={{ fontSize: '0.8rem', color: data.color }}>Mover aquí</span>
                  )}
                </div>
              );
            } else if (data.type === 'empty-section') {
              return (
                <div
                  key={itemKey}
                  data-index={index}
                  style={{
                    ...itemStyle,
                    paddingLeft: `calc(16px + ${data.depth * 24}px)`,
                    paddingRight: '16px',
                    minHeight: 44,
                    margin: 0,
                    boxSizing: 'border-box',
                    display: 'flex',
                    alignItems: 'center',
                  }}
                >
                  <button
                    onClick={() => {
                      onOpenNewTask(data.sectionId);
                    }}
                    className="empty-section-btn"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      background: 'transparent',
                      border: '1px dashed var(--border-subtle)',
                      color: 'var(--text-tertiary)',
                      borderRadius: 8,
                      padding: '8px 16px',
                      minHeight: 36,
                      lineHeight: '1.3',
                      wordBreak: 'break-word',
                      boxSizing: 'border-box',
                      cursor: 'pointer',
                      width: '100%',
                      maxWidth: 300,
                      fontSize: '0.9rem',
                      margin: 0,
                    }}
                  >
                    <Plus size={16} />
                    {data.title}
                  </button>
                </div>
              );
            } else {
              let prevId;
              if (index > 0) {
                const prevData = flattenedData[index - 1];
                if (prevData.type === 'task') {
                  prevId = prevData.task.id;
                }
              }
              return renderTask(
                data.task,
                itemStyle,
                index,
                data.depth,
                Boolean(data.isFirstInSection),
                Boolean(data.isLastInSection),
                prevId,
                itemKey
              );
            }
          })}

          {visibleTasks.length === 0 && smartTasks.length === 0 && (
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', width: '100%', padding: '32px 16px', boxSizing: 'border-box' }}>
              <EmptyState {...emptyStateProps} />
            </div>
          )}
        </div>
      </div>

      {/* Bulk Action Bar (when selection mode is active) */}
      {isSelectionMode && selectedIds.size > 0 && (
        <div
          style={{
            position: 'sticky',
            bottom: 72,
            margin: '0 auto 8px',
            padding: '8px 14px',
            borderRadius: 16,
            background: 'var(--bg-elevated)',
            border: '1px solid var(--border-subtle)',
            boxShadow: '0 12px 32px rgba(0,0,0,0.22)',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            flexWrap: 'wrap',
            zIndex: 60,
            maxWidth: '94%',
          }}
        >
          <span style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--text-primary)', marginRight: 4 }}>
            {selectedIds.size} selec.
          </span>
          <button
            type="button"
            onClick={() => {
              Array.from(selectedIds).forEach((id) => {
                const t = tasks[id];
                if (t && !isTaskCompleted(t)) toggleTask(id);
              });
              setSelectedIds(new Set());
              setIsSelectionMode(false);
            }}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              padding: '6px 10px',
              borderRadius: 10,
              border: 'none',
              background: 'rgba(52, 199, 89, 0.16)',
              color: 'var(--accent-green)',
              fontSize: '0.8rem',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <Check size={14} /> Completar
          </button>
          <button
            type="button"
            onClick={() => {
              bulkUpdateTasks(Array.from(selectedIds), { flagged: true });
              setSelectedIds(new Set());
              setIsSelectionMode(false);
            }}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              padding: '6px 10px',
              borderRadius: 10,
              border: 'none',
              background: 'rgba(255, 149, 0, 0.16)',
              color: 'var(--accent-orange)',
              fontSize: '0.8rem',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <Flag size={14} /> Destacar
          </button>
          <div style={{ position: 'relative' }}>
            <button
              type="button"
              onClick={() => setShowBulkMoveMenu((p) => !p)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                padding: '6px 10px',
                borderRadius: 10,
                border: '1px solid var(--border-subtle)',
                background: 'var(--bg-hover)',
                color: 'var(--text-primary)',
                fontSize: '0.8rem',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <FolderOpen size={14} /> Mover
            </button>
            {showBulkMoveMenu && (
              <div
                className="ios-dropdown-menu"
                style={{ position: 'absolute', bottom: 'calc(100% + 6px)', left: 0, zIndex: 120 }}
              >
                <button
                  className="ios-dropdown-item"
                  onClick={() => {
                    bulkUpdateTasks(Array.from(selectedIds), { categoryId: 'inbox', sectionId: undefined });
                    setShowBulkMoveMenu(false);
                    setSelectedIds(new Set());
                    setIsSelectionMode(false);
                  }}
                >
                  Bandeja de entrada
                </button>
                {movableLists.map((l) => (
                  <button
                    key={l.id}
                    className="ios-dropdown-item"
                    onClick={() => {
                      bulkUpdateTasks(Array.from(selectedIds), { categoryId: l.id, sectionId: undefined });
                      setShowBulkMoveMenu(false);
                      setSelectedIds(new Set());
                      setIsSelectionMode(false);
                    }}
                  >
                    {l.name}
                  </button>
                ))}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              bulkDeleteTasks(Array.from(selectedIds));
              setSelectedIds(new Set());
              setIsSelectionMode(false);
            }}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              padding: '6px 10px',
              borderRadius: 10,
              border: 'none',
              background: 'rgba(255, 59, 48, 0.16)',
              color: 'var(--accent-red)',
              fontSize: '0.8rem',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <Trash2 size={14} /> Eliminar
          </button>
          <button
            type="button"
            onClick={() => {
              setSelectedIds(new Set());
              setIsSelectionMode(false);
            }}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--text-tertiary)',
              fontSize: '0.8rem',
              cursor: 'pointer',
              padding: '4px 6px',
            }}
          >
            Cancelar
          </button>
        </div>
      )}

      <ListConfigModal isOpen={isListConfigOpen} onClose={() => setIsListConfigOpen(false)} listId={currentList?.id} />
      <ShareListModal
        isOpen={isShareModalOpen}
        listId={currentList?.id || null}
        listName={currentList?.name || ''}
        onClose={() => setIsShareModalOpen(false)}
      />

      <ConfirmModal
        isOpen={isConfirmOpen}
        onCancel={() => setIsConfirmOpen(false)}
        onConfirm={() => {
          confirmProps.onConfirm();
          setIsConfirmOpen(false);
        }}
        title={confirmProps.title}
        message={confirmProps.message}
      />

      {deletedToast &&
        createPortal(
          <AnimatePresence>
            <motion.div
              className="premium-toast"
              style={{
                position: 'fixed',
                bottom: 'max(28px, env(safe-area-inset-bottom))',
                left: '50%',
                background: 'var(--bg-elevated, #1c1c1e)',
                backdropFilter: 'blur(35px) saturate(200%)',
                WebkitBackdropFilter: 'blur(35px) saturate(200%)',
                border: '1px solid var(--border-subtle, rgba(255, 255, 255, 0.15))',
                borderRadius: '16px',
                padding: '12px 16px',
                boxShadow: '0 12px 36px rgba(0,0,0,0.3)',
                display: 'flex',
                alignItems: 'center',
                gap: '12px',
                zIndex: 999999,
                pointerEvents: 'auto',
                minWidth: '280px',
                maxWidth: '90vw',
                justifyContent: 'space-between',
                boxSizing: 'border-box',
              }}
              initial={{ opacity: 0, y: 24, x: '-50%', scale: 0.9 }}
              animate={{ opacity: 1, y: 0, x: '-50%', scale: 1 }}
              exit={{ opacity: 0, y: 20, x: '-50%', scale: 0.9 }}
              transition={{ type: 'spring', stiffness: 450, damping: 28 }}
              drag="x"
              dragConstraints={{ left: -100, right: 100 }}
              onDragEnd={(_, info) => {
                if (Math.abs(info.offset.x) > 60) {
                  if (deletedToast.timeoutId) window.clearTimeout(deletedToast.timeoutId);
                  setDeletedToast(null);
                }
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, overflow: 'hidden', flex: 1 }}>
                <Trash2 size={18} color="var(--accent-red)" style={{ flexShrink: 0 }} />
                <span
                  style={{
                    fontSize: '0.95rem',
                    fontWeight: 500,
                    color: 'var(--text-primary)',
                    display: '-webkit-box',
                    WebkitLineClamp: 2,
                    WebkitBoxOrient: 'vertical',
                    overflow: 'hidden',
                    wordBreak: 'break-word',
                    whiteSpace: 'normal',
                  }}
                >
                  Eliminado "{deletedToast.title}"
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                <button
                  onClick={() => {
                    if (deletedToast.timeoutId) window.clearTimeout(deletedToast.timeoutId);
                    updateTask(deletedToast.id, { deleted_at: undefined });
                    setDeletedToast(null);
                  }}
                  style={{
                    background: 'var(--accent-primary)',
                    color: '#ffffff',
                    border: 'none',
                    borderRadius: '999px',
                    padding: '6px 14px',
                    fontSize: '0.9rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    boxShadow: '0 2px 8px rgba(10, 132, 255, 0.3)',
                    transition: 'transform 0.15s ease',
                  }}
                >
                  Deshacer
                </button>
                <button
                  onClick={() => {
                    if (deletedToast.timeoutId) window.clearTimeout(deletedToast.timeoutId);
                    setDeletedToast(null);
                  }}
                  style={{
                    background: 'transparent',
                    color: 'var(--text-tertiary)',
                    border: 'none',
                    borderRadius: '50%',
                    width: 28,
                    height: 28,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                  }}
                  title="Cerrar"
                >
                  <X size={16} />
                </button>
              </div>
            </motion.div>
          </AnimatePresence>,
          document.body
        )}

      {sectionMenu.open &&
        createPortal(
          <>
            <div
              style={{ position: 'fixed', inset: 0, zIndex: 999990 }}
              onClick={() => setSectionMenu({ open: false, x: 0, y: 0 })}
              onContextMenu={(e) => {
                e.preventDefault();
                setSectionMenu({ open: false, x: 0, y: 0 });
              }}
            />
            <motion.div
              className="ios-dropdown-menu glass-panel"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              style={{
                position: 'fixed',
                left: Math.min(sectionMenu.x, window.innerWidth - 220),
                top: Math.min(sectionMenu.y, window.innerHeight - 150),
                zIndex: 999995,
                minWidth: 200,
                boxShadow: '0 12px 36px rgba(0,0,0,0.3)',
                border: '1px solid var(--border-subtle, rgba(255,255,255,0.15))',
                borderRadius: 12,
                background: 'var(--bg-elevated, #1c1c1e)',
                padding: 6,
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <button className="ios-dropdown-item" onClick={handleRenameSectionMenu}>
                <Edit3 size={16} /> Renombrar sección
              </button>
              <button className="ios-dropdown-item" onClick={handleAddTaskMenu}>
                <Plus size={16} /> Añadir tarea aquí
              </button>
              {sectionMenu.sectionId && (
                <>
                  <div className="ios-dropdown-divider" style={{ height: 1, background: 'var(--border-subtle)', margin: '4px 0' }} />
                  <button className="ios-dropdown-item danger" style={{ color: 'var(--accent-red)' }} onClick={handleDeleteSectionMenu}>
                    <Trash2 size={16} /> Eliminar sección
                  </button>
                </>
              )}
            </motion.div>
          </>,
          document.body
        )}

      {currentView !== 'TRASH' && <QuickAddBar currentView={currentView} onExpandDrawer={() => onOpenNewTask()} />}
    </main>
  );
}
