import { create, type StateCreator } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { idbStorage } from '../utils/idbStorage';
import type {
  AccentColor,
  CurrencyCode,
  CustomCycle,
  CustomList,
  DensityMode,
  ListSection,
  SyncStatus,
  TaskItem,
  ThemeMode,
  ZenSession,
} from '../models/Task';
import { TaskRepository } from '../repositories/TaskRepository';
import { isCompletedInCurrentPeriod, wouldCreateDependencyCycle } from '../services/TaskService';
import { getSnoozeDate, isOverdueLocal, isSystemPreferenceList } from '../utils/dateUtils';

const isDev = import.meta.env.DEV;
const API_BASE = isDev ? (import.meta.env.VITE_API_URL || 'http://localhost:3001') : '';

const optimisticUpdate = (
  get: () => AppState,
  set: (fn: (state: AppState) => Partial<AppState>) => void,
  mutationFn: (state: AppState) => Partial<AppState>
) => {
  const previousState = {
    tasks: get().tasks,
    lists: get().lists,
    cycles: get().cycles,
    listSections: get().listSections,
  };
  try {
    set(mutationFn);
  } catch (err) {
    console.error('Storage persistence error, silently rolling back state:', err);
    set(() => previousState);
  }
};

export const isTaskCompleted = (t: Partial<TaskItem> & { completed?: boolean }) => {
  return t.status === 'completed' || Boolean(t.completed_at);
};

const INITIAL_LISTS: CustomList[] = [];

const INITIAL_CYCLES: CustomCycle[] = [
  { id: 'cycle_day', name: 'Diario', daysValue: 1, isPinned: true, icon: 'sun' },
  { id: 'cycle_week', name: 'Semanal', daysValue: 7, isPinned: true, icon: 'calendar' },
  { id: 'cycle_month', name: 'Mensual', daysValue: 30, isPinned: true, icon: 'moon' },
  { id: 'cycle_year', name: 'Anual', daysValue: 365, isPinned: true, icon: 'globe' },
];

export interface AppState {
  tasks: Record<string, TaskItem>;
  cycles: CustomCycle[];
  lists: CustomList[];
  listSections: ListSection[];
  smartListVisibility: Record<string, boolean>;
  cycleVisibility: Record<string, boolean>;
  zenSessions: ZenSession[];
  theme: ThemeMode;
  currency: CurrencyCode;
  accentColor: AccentColor;
  density: DensityMode;
  userEmail: string | null;

  // Ephemeral sync state (excluded from IDB persistence)
  syncStatus: SyncStatus;
  lastSyncedAt: number | null;
  syncError: string | null;
  setSyncState: (partial: Partial<Pick<AppState, 'syncStatus' | 'lastSyncedAt' | 'syncError'>>) => void;

  toggleSmartList: (listId: string) => void;
  toggleCycleVisibility: (cycleId: string) => void;
  globalCyclesEnabled: boolean;
  toggleGlobalCycles: () => void;
  setTheme: (theme: ThemeMode) => void;
  setCurrency: (currency: CurrencyCode) => void;
  setAccentColor: (accentColor: AccentColor) => void;
  setDensity: (density: DensityMode) => void;
  setUserEmail: (email: string | null) => void;
  addZenSession: (session: ZenSession) => void;
  rescheduleOverdueToToday: () => number;

  addTask: (task: Partial<TaskItem>) => void;
  updateTaskRaw: (task: TaskItem) => void;
  toggleTask: (id: string, forceReverse?: boolean) => void;
  deleteTask: (id: string) => void;
  restoreTask: (id: string) => void;
  permanentlyDeleteTask: (id: string) => void;
  emptyTrash: () => void;
  updateTask: (id: string, updates: Partial<TaskItem>) => void;
  bulkUpdateTasks: (ids: string[], updates: Partial<TaskItem>) => void;
  bulkDeleteTasks: (ids: string[]) => void;
  reorderTasks: (orderedIds: string[]) => void;
  addSubtask: (parentId: string, title: string) => void;

  addCycle: (cycle: CustomCycle) => void;
  updateCycle: (id: string, updates: Partial<CustomCycle>) => void;
  deleteCycle: (id: string) => void;

  addList: (list: CustomList) => void;
  updateList: (id: string, data: Partial<CustomList>) => void;
  deleteList: (id: string) => void;
  removeList: (id: string) => void;

  addListSection: (section: ListSection) => void;
  updateListSection: (id: string, name: string) => void;
  deleteListSection: (id: string) => void;
  updateTaskSection: (taskId: string, sectionId: string | undefined) => void;

  purgeOldDeletedTasks: () => void;

  getTasksByCycle: (cycle_id: string, includeCompleted?: boolean, temporarilyShowIds?: string[]) => Record<string, TaskItem[]>;
  getTasksByList: (listId: string, includeCompleted?: boolean, temporarilyShowIds?: string[]) => Record<string, TaskItem[]>;
  getSmartSortTasks: () => TaskItem[];

  exportData: () => string;
  importData: (jsonData: string) => void;
  parsePlainTextTasks: (text: string) => void;
  addDependency: (targetTaskId: string, blockedByTaskId: string) => void;
  removeDependency: (targetTaskId: string, blockedByTaskId: string) => void;
  nestTask: (taskId: string, parentId: string | undefined) => void;

  hasHydrated: boolean;
  setHasHydrated: (val: boolean) => void;

  token: string | null;
  userId: string | null;
  setToken: (token: string | null, userId: string | null) => void;
  logout: () => void;
  cleanupDataHygiene: () => void;
}

function syncAppSettingsRecord(
  lists: CustomList[],
  settings: {
    theme: ThemeMode;
    currency: CurrencyCode;
    accentColor: AccentColor;
    density: DensityMode;
  }
): CustomList[] {
  const settingsId = 'user_preferences_app_settings';
  const existing = lists.find((l) => l.id === settingsId);
  const updated: CustomList = {
    id: settingsId,
    name: 'AppSettings',
    color: '#000000',
    icon: JSON.stringify(settings),
    _is_dirty: true,
    updated_at: new Date().toISOString(),
  };
  return existing
    ? lists.map((l) => (l.id === settingsId ? updated : l))
    : [...lists, updated];
}

function pushPurgedTombstonesToServer(token: string | null, tasksToPurge: TaskItem[]) {
  if (!token || tasksToPurge.length === 0) return;
  const nowStr = new Date().toISOString();
  const payload = tasksToPurge.map((t) => ({
    ...t,
    deleted_at: t.deleted_at || nowStr,
    updated_at: nowStr,
  }));
  fetch(`${API_BASE}/api/sync/push`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`,
    },
    body: JSON.stringify({ tasks: payload, cycles: [], lists: [], listSections: [] }),
  }).catch(() => {
    // Best-effort purge sync
  });
}

function sortTasksStable(a: TaskItem, b: TaskItem): number {
  const orderA = typeof a.order === 'number' ? a.order : Number.MAX_SAFE_INTEGER;
  const orderB = typeof b.order === 'number' ? b.order : Number.MAX_SAFE_INTEGER;
  if (orderA !== orderB) return orderA - orderB;
  return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
}

const storeInitializer: StateCreator<AppState> = (set, get) => ({
      tasks: {},
      cycles: INITIAL_CYCLES,
      lists: INITIAL_LISTS,
      listSections: [],
      token: null,
      userId: null,
      userEmail: typeof localStorage !== 'undefined' ? localStorage.getItem('userEmail') : null,
      smartListVisibility: {
        smart_today: true,
        smart_scheduled: true,
        smart_all: true,
        smart_flagged: true,
        smart_completed: false,
      },
      cycleVisibility: {},
      globalCyclesEnabled: true,
      zenSessions: [],
      theme: 'system',
      currency: 'EUR',
      accentColor: 'blue',
      density: 'comfortable',
      syncStatus: 'idle',
      lastSyncedAt: null,
      syncError: null,

      setSyncState: (partial) => set(partial),

      setToken: (token, userId) => set({ token, userId }),
      setUserEmail: (userEmail) => {
        if (typeof localStorage !== 'undefined') {
          if (userEmail) localStorage.setItem('userEmail', userEmail);
          else localStorage.removeItem('userEmail');
        }
        set({ userEmail });
      },

      logout: () => {
        const currentUserId = get().userId;
        const currentToken = get().token;
        if (currentUserId) localStorage.removeItem('sync_token_' + currentUserId);
        if (currentToken) localStorage.removeItem('sync_token_' + currentToken.slice(-16));
        localStorage.removeItem('sync_token_null');
        localStorage.removeItem('userEmail');
        set({
          token: null,
          userId: null,
          userEmail: null,
          tasks: {},
          lists: INITIAL_LISTS,
          cycles: INITIAL_CYCLES,
          listSections: [],
          zenSessions: [],
          syncStatus: 'idle',
          lastSyncedAt: null,
          syncError: null,
        });
      },

      hasHydrated: false,
      setHasHydrated: (val) => set({ hasHydrated: val }),

      toggleGlobalCycles: () => set((state: AppState) => ({ globalCyclesEnabled: !state.globalCyclesEnabled })),

      setTheme: (theme) =>
        optimisticUpdate(get, set, (state) => ({
          theme,
          lists: syncAppSettingsRecord(state.lists, {
            theme,
            currency: state.currency,
            accentColor: state.accentColor,
            density: state.density,
          }),
        })),

      setCurrency: (currency) =>
        optimisticUpdate(get, set, (state) => ({
          currency,
          lists: syncAppSettingsRecord(state.lists, {
            theme: state.theme,
            currency,
            accentColor: state.accentColor,
            density: state.density,
          }),
        })),

      setAccentColor: (accentColor) =>
        optimisticUpdate(get, set, (state) => ({
          accentColor,
          lists: syncAppSettingsRecord(state.lists, {
            theme: state.theme,
            currency: state.currency,
            accentColor,
            density: state.density,
          }),
        })),

      setDensity: (density) =>
        optimisticUpdate(get, set, (state) => ({
          density,
          lists: syncAppSettingsRecord(state.lists, {
            theme: state.theme,
            currency: state.currency,
            accentColor: state.accentColor,
            density,
          }),
        })),

      rescheduleOverdueToToday: () => {
        const currentTasks = get().tasks;
        const overdue = Object.values(currentTasks).filter(
          (t) => !t.deleted_at && !isTaskCompleted(t) && isOverdueLocal(t.dueDate)
        );
        if (overdue.length === 0) return 0;
        const todayIso = getSnoozeDate('today').toISOString();
        optimisticUpdate(get, set, (state) => {
          const nextTasks = { ...state.tasks };
          for (const task of overdue) {
            const latest = nextTasks[task.id];
            if (latest) {
              nextTasks[task.id] = TaskRepository.update(latest, { dueDate: todayIso });
            }
          }
          return { tasks: nextTasks };
        });
        return overdue.length;
      },

      addZenSession: (session) =>
        set((state: AppState) => ({
          zenSessions: [...state.zenSessions, session].slice(-500),
        })),

      toggleSmartList: (listId) =>
        optimisticUpdate(get, set, (state) => {
          const newVisibility = {
            ...state.smartListVisibility,
            [listId]: !state.smartListVisibility[listId],
          };

          const settingsId = 'user_preferences_smart_lists';
          const existingSettings = state.lists.find((l) => l.id === settingsId);
          const updatedList: CustomList = {
            id: settingsId,
            name: 'Settings',
            color: '#000000',
            icon: JSON.stringify(newVisibility),
            _is_dirty: true,
            updated_at: new Date().toISOString(),
          };

          const newLists = existingSettings
            ? state.lists.map((l) => (l.id === settingsId ? updatedList : l))
            : [...state.lists, updatedList];

          return {
            smartListVisibility: newVisibility,
            lists: newLists,
          };
        }),

      toggleCycleVisibility: (cycleId) =>
        optimisticUpdate(get, set, (state) => {
          const newVisibility = {
            ...state.cycleVisibility,
            [cycleId]: !state.cycleVisibility[cycleId],
          };

          const settingsId = 'user_preferences_cycle_visibility';
          const existingSettings = state.lists.find((l) => l.id === settingsId);
          const updatedList: CustomList = {
            id: settingsId,
            name: 'CycleSettings',
            color: '#000000',
            icon: JSON.stringify(newVisibility),
            _is_dirty: true,
            updated_at: new Date().toISOString(),
          };

          const newLists = existingSettings
            ? state.lists.map((l) => (l.id === settingsId ? updatedList : l))
            : [...state.lists, updatedList];

          return {
            cycleVisibility: newVisibility,
            lists: newLists,
          };
        }),

      addTask: (payload) =>
        optimisticUpdate(get, set, (state) => {
          const newTask = TaskRepository.create(payload);
          let newCycleVisibility = state.cycleVisibility;
          if (newTask.cycle_id && state.cycleVisibility[newTask.cycle_id] === undefined) {
            newCycleVisibility = { ...state.cycleVisibility, [newTask.cycle_id]: true };
          }
          return {
            tasks: {
              ...state.tasks,
              [newTask.id]: newTask,
            },
            cycleVisibility: newCycleVisibility,
          };
        }),

      updateTaskRaw: (task) =>
        optimisticUpdate(get, set, (state) => ({
          tasks: {
            ...state.tasks,
            [task.id]: task,
          },
        })),

      toggleTask: (id, forceReverse?: boolean) =>
        optimisticUpdate(get, set, (state) => {
          const existingTask = state.tasks[id];
          if (!existingTask) return state;

          let updatedTask: TaskItem;
          const alerts = existingTask.alerts || [];
          const completedAlerts = existingTask.completedAlerts || [];
          const isOneOff = !existingTask.cycle_id;

          const shouldReverse = forceReverse || isTaskCompleted(existingTask);

          if (shouldReverse) {
            const newHistory = [...(existingTask.completionHistory || [])];

            if (completedAlerts.length > 0 && !existingTask.status?.includes('completed')) {
              updatedTask = TaskRepository.update(existingTask, {
                completedAlerts: completedAlerts.slice(0, -1),
                status: 'pending',
                completed_at: undefined,
              });
            } else if (newHistory.length > 0) {
              newHistory.pop();
              const restoredAlerts =
                alerts.length > 1
                  ? (alerts.slice(0, -1).map((a) => a.id).filter(Boolean) as string[])
                  : [];
              updatedTask = TaskRepository.update(existingTask, {
                status: 'pending',
                completed_at: undefined,
                completedAlerts: restoredAlerts,
                completionHistory: newHistory,
              });
            } else {
              updatedTask = TaskRepository.update(existingTask, {
                status: 'pending',
                completed_at: undefined,
                completedAlerts: [],
              });
            }
          } else {
            if (alerts.length > 1 && completedAlerts.length < alerts.length - 1) {
              const nextAlert = alerts[completedAlerts.length] || alerts[alerts.length - 1];
              updatedTask = TaskRepository.update(existingTask, {
                completedAlerts: [...completedAlerts, nextAlert.id],
              });
            } else {
              const nowMs = Date.now();
              const newCompletionHistory = [...(existingTask.completionHistory || []), nowMs];
              if (!isOneOff) {
                updatedTask = TaskRepository.update(existingTask, {
                  completedAlerts: [],
                  completionHistory: newCompletionHistory,
                  status: 'pending',
                  completed_at: undefined,
                });
              } else {
                updatedTask = TaskRepository.update(existingTask, {
                  status: 'completed',
                  completed_at: new Date(nowMs).toISOString(),
                  completedAlerts: [
                    ...completedAlerts,
                    alerts[completedAlerts.length]?.id,
                  ].filter(Boolean) as string[],
                  completionHistory: newCompletionHistory,
                });
              }
            }
          }

          return {
            tasks: {
              ...state.tasks,
              [id]: updatedTask,
            },
          };
        }),

      deleteTask: (id) =>
        optimisticUpdate(get, set, (state) => {
          const existingTask = state.tasks[id];
          if (!existingTask) return state;
          const deletedTask = TaskRepository.markAsDeleted(existingTask);
          return {
            tasks: {
              ...state.tasks,
              [id]: deletedTask,
            },
          };
        }),

      restoreTask: (id) =>
        optimisticUpdate(get, set, (state) => {
          const existingTask = state.tasks[id];
          if (!existingTask) return state;
          return {
            tasks: {
              ...state.tasks,
              [id]: TaskRepository.update(existingTask, { deleted_at: undefined }),
            },
          };
        }),

      permanentlyDeleteTask: (id) => {
        const existingTask = get().tasks[id];
        const token = get().token;
        if (!existingTask) return;
        optimisticUpdate(get, set, (state) => {
          const nextTasks = { ...state.tasks };
          delete nextTasks[id];
          return { tasks: nextTasks };
        });
        pushPurgedTombstonesToServer(token, [existingTask]);
      },

      emptyTrash: () => {
        const token = get().token;
        const trashed = Object.values(get().tasks).filter((t) => Boolean(t.deleted_at));
        if (trashed.length === 0) return;
        optimisticUpdate(get, set, (state) => {
          const nextTasks: Record<string, TaskItem> = {};
          for (const [id, task] of Object.entries(state.tasks)) {
            if (!task.deleted_at) nextTasks[id] = task;
          }
          return { tasks: nextTasks };
        });
        pushPurgedTombstonesToServer(token, trashed);
      },

      updateTask: (id, updates) =>
        optimisticUpdate(get, set, (state) => {
          const task = state.tasks[id];
          if (!task) return state;
          const updated = TaskRepository.update(task, updates);
          return {
            tasks: {
              ...state.tasks,
              [id]: updated,
            },
          };
        }),

      bulkUpdateTasks: (ids, updates) =>
        optimisticUpdate(get, set, (state) => {
          if (ids.length === 0) return state;
          const nextTasks = { ...state.tasks };
          let changed = false;
          for (const id of ids) {
            const task = nextTasks[id];
            if (task) {
              nextTasks[id] = TaskRepository.update(task, updates);
              changed = true;
            }
          }
          return changed ? { tasks: nextTasks } : state;
        }),

      bulkDeleteTasks: (ids) =>
        optimisticUpdate(get, set, (state) => {
          if (ids.length === 0) return state;
          const nextTasks = { ...state.tasks };
          let changed = false;
          for (const id of ids) {
            const task = nextTasks[id];
            if (task && !task.deleted_at) {
              nextTasks[id] = TaskRepository.markAsDeleted(task);
              changed = true;
            }
          }
          return changed ? { tasks: nextTasks } : state;
        }),

      reorderTasks: (orderedIds) =>
        optimisticUpdate(get, set, (state) => {
          if (orderedIds.length === 0) return state;
          const nextTasks = { ...state.tasks };
          let changed = false;
          orderedIds.forEach((id, index) => {
            const task = nextTasks[id];
            if (task && task.order !== index) {
              nextTasks[id] = TaskRepository.update(task, { order: index });
              changed = true;
            }
          });
          return changed ? { tasks: nextTasks } : state;
        }),

      addSubtask: (parentId, title) =>
        optimisticUpdate(get, set, (state) => {
          const trimmed = title.trim();
          const parent = state.tasks[parentId];
          if (!trimmed || !parent) return state;
          const child = TaskRepository.create({
            title: trimmed,
            type: 'task',
            parentId,
            categoryId: parent.categoryId || 'inbox',
            sectionId: parent.sectionId,
            cycle_id: parent.cycle_id,
            status: 'pending',
          });
          return {
            tasks: {
              ...state.tasks,
              [child.id]: child,
            },
          };
        }),

      addCycle: (cycle) =>
        optimisticUpdate(get, set, (state) => ({
          cycles: [
            ...state.cycles.filter((c) => c.id !== cycle.id),
            {
              ...cycle,
              _is_dirty: cycle._is_dirty ?? true,
              updated_at: cycle.updated_at || new Date().toISOString(),
            },
          ].sort((a, b) => a.daysValue - b.daysValue),
        })),

      updateCycle: (id, updates) =>
        optimisticUpdate(get, set, (state) => ({
          cycles: state.cycles
            .map((c) =>
              c.id === id
                ? {
                    ...c,
                    ...updates,
                    _is_dirty: updates._is_dirty ?? true,
                    updated_at: updates.updated_at || new Date().toISOString(),
                  }
                : c
            )
            .sort((a, b) => a.daysValue - b.daysValue),
        })),

      deleteCycle: (id) =>
        optimisticUpdate(get, set, (state) => {
          const nowStr = new Date().toISOString();
          const nextTasks = { ...state.tasks };
          let tasksChanged = false;
          for (const taskId of Object.keys(nextTasks)) {
            if (nextTasks[taskId].cycle_id === id && !nextTasks[taskId].deleted_at) {
              nextTasks[taskId] = TaskRepository.update(nextTasks[taskId], { cycle_id: undefined });
              tasksChanged = true;
            }
          }
          return {
            cycles: state.cycles.map((c) =>
              c.id === id
                ? {
                    ...c,
                    deleted_at: nowStr,
                    updated_at: nowStr,
                    version: (c.version || 1) + 1,
                    _is_dirty: true,
                  }
                : c
            ),
            tasks: tasksChanged ? nextTasks : state.tasks,
          };
        }),

      addList: (list) =>
        optimisticUpdate(get, set, (state) => ({
          lists: [
            ...state.lists.filter((l) => l.id !== list.id),
            {
              ...list,
              _is_dirty: list._is_dirty ?? true,
              updated_at: list.updated_at || new Date().toISOString(),
            },
          ],
        })),

      updateList: (id, data) =>
        optimisticUpdate(get, set, (state) => ({
          lists: state.lists.map((l) =>
            l.id === id
              ? {
                  ...l,
                  ...data,
                  _is_dirty: data._is_dirty ?? true,
                  updated_at: data.updated_at || new Date().toISOString(),
                }
              : l
          ),
        })),

      deleteList: (id) => get().removeList(id),

      removeList: (id) =>
        optimisticUpdate(get, set, (state) => {
          const nowStr = new Date().toISOString();
          const idsToRemove = new Set<string>([id]);
          const queue = [id];
          while (queue.length > 0) {
            const curr = queue.shift()!;
            for (const l of state.lists) {
              if (l.parentId === curr && !idsToRemove.has(l.id)) {
                idsToRemove.add(l.id);
                queue.push(l.id);
              }
            }
          }

          const nextTasks = { ...state.tasks };
          let tasksChanged = false;
          for (const taskId of Object.keys(nextTasks)) {
            const t = nextTasks[taskId];
            const catId = t.categoryId || (t as { category_id?: string }).category_id;
            if (catId && idsToRemove.has(catId)) {
              nextTasks[taskId] = TaskRepository.update(t, {
                categoryId: 'inbox',
                sectionId: undefined,
              });
              tasksChanged = true;
            }
          }

          return {
            lists: state.lists.map((l) =>
              idsToRemove.has(l.id)
                ? { ...l, deleted_at: nowStr, updated_at: nowStr, _is_dirty: true }
                : l
            ),
            listSections: (state.listSections || []).map((s) =>
              idsToRemove.has(s.listId) && !s.deleted_at
                ? { ...s, deleted_at: nowStr, updated_at: nowStr, _is_dirty: true }
                : s
            ),
            tasks: tasksChanged ? nextTasks : state.tasks,
          };
        }),

      addListSection: (section) =>
        set((state: AppState) => ({
          listSections: [
            ...(state.listSections || []).filter((s) => s.id !== section.id),
            { ...section, _is_dirty: true, updated_at: new Date().toISOString() },
          ],
        })),

      updateListSection: (id, name) =>
        set((state: AppState) => ({
          listSections: (state.listSections || []).map((s) =>
            s.id === id ? { ...s, name, _is_dirty: true, updated_at: new Date().toISOString() } : s
          ),
        })),

      deleteListSection: (id) =>
        optimisticUpdate(get, set, (state) => {
          const updatedTasks = { ...state.tasks };
          let changed = false;
          for (const taskId in updatedTasks) {
            if (updatedTasks[taskId].sectionId === id) {
              updatedTasks[taskId] = TaskRepository.update(updatedTasks[taskId], { sectionId: undefined });
              changed = true;
            }
          }
          const nowStr = new Date().toISOString();
          return {
            listSections: (state.listSections || []).map((s) =>
              s.id === id ? { ...s, deleted_at: nowStr, _is_dirty: true, updated_at: nowStr } : s
            ),
            tasks: changed ? updatedTasks : state.tasks,
          };
        }),

      updateTaskSection: (taskId, sectionId) =>
        optimisticUpdate(get, set, (state) => {
          const task = state.tasks[taskId];
          if (!task) return state;
          return {
            tasks: {
              ...state.tasks,
              [taskId]: TaskRepository.update(task, { sectionId }),
            },
          };
        }),

      purgeOldDeletedTasks: () =>
        optimisticUpdate(get, set, (state) => {
          const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
          const now = Date.now();
          const newTasks = { ...state.tasks };
          let purged = false;

          for (const taskId in newTasks) {
            const task = newTasks[taskId];
            if (
              task.deleted_at &&
              task.updated_at &&
              now - new Date(task.updated_at).getTime() > THIRTY_DAYS_MS
            ) {
              delete newTasks[taskId];
              purged = true;
            }
          }

          return purged ? { tasks: newTasks } : state;
        }),

      // Algoritmo de Cascada Matemático
      getTasksByCycle: (cycleId, includeCompleted = false, temporarilyShowIds = []) => {
        const tasks = get().tasks;
        const activeCycles = get().cycles.filter((c) => !c.deleted_at);
        const targetCycle = activeCycles.find((c) => c.id === cycleId);
        if (!targetCycle) return {};

        const validCycles = activeCycles
          .filter((c) => c.daysValue <= targetCycle.daysValue)
          .map((c) => c.id);

        const grouped: Record<string, TaskItem[]> = {};
        Object.values(tasks)
          .filter(
            (t) =>
              !t.deleted_at &&
              (includeCompleted || !isTaskCompleted(t) || temporarilyShowIds.includes(t.id))
          )
          .filter((t) => {
            if (!t.cycle_id) return false;
            return validCycles.includes(t.cycle_id);
          })
          .filter(
            (t) =>
              includeCompleted ||
              temporarilyShowIds.includes(t.id) ||
              !isCompletedInCurrentPeriod(t, activeCycles)
          )
          .sort(sortTasksStable)
          .forEach((t) => {
            const listId = t.categoryId || (t as { category_id?: string }).category_id || 'inbox';
            if (!grouped[listId]) grouped[listId] = [];
            grouped[listId].push(t);
          });
        return grouped;
      },

      getTasksByList: (listId, includeCompleted = false, temporarilyShowIds = []) => {
        const tasks = get().tasks;
        const lists = get().lists;
        const listSections = get().listSections;
        const validListIds = new Set(
          lists.filter((l) => !l.deleted_at && !isSystemPreferenceList(l.id)).map((l) => l.id)
        );
        const filtered = Object.values(tasks)
          .filter((t) => {
            if (t.deleted_at) return false;
            const taskCat = t.categoryId || (t as { category_id?: string }).category_id;
            const effectiveCat =
              taskCat && taskCat !== 'inbox' && !validListIds.has(taskCat) ? undefined : taskCat;
            const matchesList =
              listId === 'inbox' ? effectiveCat === 'inbox' || !effectiveCat : effectiveCat === listId;
            return (
              matchesList &&
              (includeCompleted || !isTaskCompleted(t) || temporarilyShowIds.includes(t.id))
            );
          })
          .sort(sortTasksStable);

        const grouped: Record<string, TaskItem[]> = {};
        grouped['no_section'] = [];

        const sectionsForList = (listSections || []).filter(
          (s) => s.listId === listId && !s.deleted_at
        );
        const activeSectionIds = new Set(sectionsForList.map((s) => s.id));
        for (const sec of sectionsForList) {
          grouped[`section_${sec.id}`] = [];
        }

        for (const task of filtered) {
          let groupKey = '';
          if (task.cycle_id) {
            groupKey = `cycle_${task.cycle_id}`;
          } else if (task.sectionId && activeSectionIds.has(task.sectionId)) {
            groupKey = `section_${task.sectionId}`;
          } else {
            groupKey = 'no_section';
          }

          if (!grouped[groupKey]) grouped[groupKey] = [];
          grouped[groupKey].push(task);
        }

        if (grouped['no_section'].length === 0) {
          delete grouped['no_section'];
        }

        return grouped;
      },

      getSmartSortTasks: () => {
        const tasks = get().tasks;
        const activeCycles = get().cycles.filter((c) => !c.deleted_at);
        const tasksArray = Object.values(tasks).filter(
          (t) =>
            !t.deleted_at &&
            !isTaskCompleted(t) &&
            !isCompletedInCurrentPeriod(t, activeCycles)
        );
        const now = new Date();
        const currentHours = now.getHours();

        const scoredTasks = tasksArray.map((task) => {
          let score = 0;
          if (task.priority === 'high') score += 40;
          else if (task.priority === 'medium') score += 20;
          if (task.flagged) score += 25;

          if (task.alerts && task.alerts.length > 0) {
            let closestDiff = 999;
            task.alerts.forEach((alert) => {
              if (alert.type === 'at_time' && alert.time) {
                const [h] = alert.time.split(':');
                const alertHour = parseInt(h, 10);
                const diff = alertHour - currentHours;
                if (diff >= 0 && diff < closestDiff) closestDiff = diff;
              }
            });
            if (closestDiff <= 2) score += 50;
            else if (closestDiff <= 5) score += 20;
          }

          const taskCycle = activeCycles.find((c) => c.id === task.cycle_id);
          if (taskCycle && taskCycle.daysValue === 1 && currentHours > 18) {
            score += 30;
          }
          return { task, score };
        });

        return scoredTasks
          .sort((a, b) => {
            if (b.score !== a.score) return b.score - a.score;
            return sortTasksStable(a.task, b.task);
          })
          .map((item) => item.task);
      },

      exportData: () => {
        const {
          tasks,
          cycles,
          lists,
          listSections,
          smartListVisibility,
          zenSessions,
          theme,
          currency,
          accentColor,
          density,
        } = get();
        const data = {
          tasks,
          cycles,
          lists,
          listSections,
          smartListVisibility,
          zenSessions,
          theme,
          currency,
          accentColor,
          density,
          version: 5,
          exportedAt: new Date().toISOString(),
        };
        return JSON.stringify(data, null, 2);
      },

      importData: (jsonData: string) => {
        try {
          const parsed = JSON.parse(jsonData);
          if (parsed.tasks && parsed.cycles) {
            set({
              tasks: parsed.tasks,
              cycles: parsed.cycles,
              lists: parsed.lists || INITIAL_LISTS,
              listSections: parsed.listSections || [],
              smartListVisibility: parsed.smartListVisibility || get().smartListVisibility,
              zenSessions: Array.isArray(parsed.zenSessions) ? parsed.zenSessions : get().zenSessions,
            });
          }
        } catch (e) {
          console.error('Failed to import data', e);
        }
      },

      parsePlainTextTasks: (text: string) => {
        const { cycles, addCycle } = get();
        const activeCycles = cycles.filter((c) => !c.deleted_at);
        const lines = text.split('\n');
        const newTasks: TaskItem[] = [];

        lines.forEach((line) => {
          const trimmed = line.trim();
          if (!trimmed || trimmed.startsWith('//')) return;

          let title = trimmed;
          let categoryId = 'inbox';
          let cycle_id: string | undefined = undefined;

          const catMatch = title.match(/@(\w+)/);
          if (catMatch) {
            categoryId = catMatch[1].toLowerCase();
            title = title.replace(`@${catMatch[1]}`, '').trim();
          }

          const cycleMatch = title.match(/#(\w+)/);
          if (cycleMatch) {
            const rawCycle = cycleMatch[1];
            title = title.replace(`#${rawCycle}`, '').trim();

            const existing = activeCycles.find(
              (c) => c.name.toLowerCase() === rawCycle.toLowerCase()
            );
            if (existing) {
              cycle_id = existing.id;
            } else {
              const newCycleId = `cycle_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
              addCycle({
                id: newCycleId,
                name: rawCycle,
                daysValue: 14,
                isPinned: true,
                icon: 'sparkles',
              });
              cycle_id = newCycleId;
            }
          }

          if (title) {
            newTasks.push(
              TaskRepository.create({
                title,
                type: 'task',
                categoryId,
                cycle_id,
                blockedBy: [],
                dueDate: new Date().toISOString(),
                alerts: [],
              })
            );
          }
        });

        if (newTasks.length > 0) {
          optimisticUpdate(get, set, (state) => {
            const updatedTasks = { ...state.tasks };
            newTasks.forEach((t) => {
              updatedTasks[t.id] = t;
            });
            return { tasks: updatedTasks };
          });
        }
      },

      addDependency: (targetTaskId: string, blockedByTaskId: string) =>
        optimisticUpdate(get, set, (state) => {
          if (targetTaskId === blockedByTaskId) return state;

          const targetTask = state.tasks[targetTaskId];
          if (!targetTask) return state;

          if (wouldCreateDependencyCycle(targetTaskId, blockedByTaskId, state.tasks)) {
            if (typeof window !== 'undefined') {
              window.dispatchEvent(
                new CustomEvent('show-toast', {
                  detail: 'No se puede añadir: crearía una dependencia circular.',
                })
              );
            }
            return state;
          }

          const currentBlockedBy = targetTask.blockedBy || [];
          if (!currentBlockedBy.includes(blockedByTaskId)) {
            return {
              tasks: {
                ...state.tasks,
                [targetTaskId]: TaskRepository.update(targetTask, {
                  blockedBy: [...currentBlockedBy, blockedByTaskId],
                }),
              },
            };
          }
          return state;
        }),

      removeDependency: (targetTaskId: string, blockedByTaskId: string) =>
        optimisticUpdate(get, set, (state) => {
          const targetTask = state.tasks[targetTaskId];
          if (!targetTask) return state;

          return {
            tasks: {
              ...state.tasks,
              [targetTaskId]: TaskRepository.update(targetTask, {
                blockedBy: (targetTask.blockedBy || []).filter((id) => id !== blockedByTaskId),
              }),
            },
          };
        }),

      nestTask: (taskId: string, parentId: string | undefined) =>
        optimisticUpdate(get, set, (state) => {
          if (taskId === parentId) return state;
          const task = state.tasks[taskId];
          if (!task) return state;

          return {
            tasks: {
              ...state.tasks,
              [taskId]: TaskRepository.update(task, { parentId }),
            },
          };
        }),

      cleanupDataHygiene: () =>
        optimisticUpdate(get, set, (state) => {
          const validListIds = new Set(
            state.lists
              .filter((l) => !l.deleted_at && !isSystemPreferenceList(l.id))
              .map((l) => l.id)
          );
          const cleanedTasks: Record<string, TaskItem> = {};
          let changed = false;

          Object.entries(state.tasks).forEach(([id, t]) => {
            if (t.deleted_at) {
              const delTimestamp = new Date(t.deleted_at).getTime();
              if (!Number.isNaN(delTimestamp) && Date.now() - delTimestamp > 30 * 24 * 60 * 60 * 1000) {
                changed = true;
                return; // Purge trash > 30 days
              }
              cleanedTasks[id] = t;
              return;
            }

            const rawListId =
              t.categoryId ||
              (t as { category_id?: string }).category_id ||
              (t as { listId?: string }).listId;

            if (isSystemPreferenceList(rawListId)) {
              changed = true;
              return;
            }

            // Reassign tasks from unknown/deleted lists back to inbox instead of deleting them
            if (
              rawListId &&
              rawListId !== 'inbox' &&
              !validListIds.has(rawListId) &&
              !String(rawListId).startsWith('cycle_')
            ) {
              cleanedTasks[id] = TaskRepository.update(t, {
                categoryId: 'inbox',
                sectionId: undefined,
              });
              changed = true;
              return;
            }

            cleanedTasks[id] = t;
          });

          return changed ? { tasks: cleanedTasks } : state;
        }),
});

export const useAppStore = create<AppState>()(
  persist(
    storeInitializer,
    {
      name: 'reminders-storage',
      storage: createJSONStorage(() => idbStorage),
      version: 10,
      onRehydrateStorage: () => (state) => {
        state?.setHasHydrated(true);
      },
      partialize: (state) => {
        const rest = { ...state };
        delete (rest as Partial<AppState>).hasHydrated;
        delete (rest as Partial<AppState>).syncStatus;
        delete (rest as Partial<AppState>).lastSyncedAt;
        delete (rest as Partial<AppState>).syncError;
        return rest;
      },
      merge: (persistedState: any, currentState: any) => {
        const rawLists = persistedState?.lists || currentState.lists || [];
        const uniqueLists = Array.from(new Map(rawLists.map((l: any) => [l.id, l])).values());
        const rawCycles = persistedState?.cycles || currentState.cycles || [];
        const uniqueCycles = Array.from(new Map(rawCycles.map((c: any) => [c.id, c])).values());
        const rawSections = persistedState?.listSections || currentState.listSections || [];
        const uniqueSections = Array.from(new Map(rawSections.map((s: any) => [s.id, s])).values());

        return {
          ...currentState,
          ...persistedState,
          lists: uniqueLists,
          cycles: uniqueCycles,
          listSections: uniqueSections,
          zenSessions: Array.isArray(persistedState?.zenSessions) ? persistedState.zenSessions : [],
          theme: persistedState?.theme || currentState.theme || 'system',
          currency: persistedState?.currency || currentState.currency || 'EUR',
          accentColor: persistedState?.accentColor || currentState.accentColor || 'blue',
          density: persistedState?.density || currentState.density || 'comfortable',
          smartListVisibility: {
            ...currentState.smartListVisibility,
            ...(persistedState?.smartListVisibility || {}),
          },
          cycleVisibility: {
            ...currentState.cycleVisibility,
            ...(persistedState?.cycleVisibility || {}),
          },
        };
      },
      migrate: (persistedState: any, version: number) => {
        let state = persistedState || {};

        if (version === 0 || version === 1) {
          const newTasks: Record<string, TaskItem> = {};
          if (state.tasks) {
            Object.entries(state.tasks).forEach(([id, t]: [string, any]) => {
              let cycle_id = 'cycle_day';
              if (t.frequencyLevel === 'weekly') cycle_id = 'cycle_week';
              if (t.frequencyLevel === 'monthly') cycle_id = 'cycle_month';
              if (t.frequencyLevel === 'yearly') cycle_id = 'cycle_year';

              const migratedTask: any = {
                ...t,
                cycle_id,
                blockedBy: t.blockedBy || [],
              };
              delete migratedTask.frequencyLevel;
              newTasks[id] = migratedTask;
            });
          }
          state = { ...state, tasks: newTasks, cycles: INITIAL_CYCLES, lists: INITIAL_LISTS };
        }

        if (version < 3) {
          const migratedCycles = (state.cycles || INITIAL_CYCLES).map((c: any) => {
            const iconMap: Record<string, string> = {
              '🌅': 'sun',
              '📅': 'calendar',
              '🌙': 'moon',
              '🌍': 'globe',
              '🚀': 'rocket',
              '🔥': 'flame',
              '✨': 'sparkles',
              '🌟': 'star',
            };
            return {
              ...c,
              icon: c.icon || iconMap[c.emoji] || 'circle',
            };
          });
          state = { ...state, cycles: migratedCycles, lists: state.lists || INITIAL_LISTS };
        }

        if (version < 4) {
          const dirtyTasks: Record<string, TaskItem> = {};
          if (state.tasks) {
            Object.entries(state.tasks).forEach(([id, t]: [string, any]) => {
              dirtyTasks[id] = { ...t, _is_dirty: true, version: t.version || 1 };
            });
          }
          const dirtyCycles = (state.cycles || []).map((c: any) => ({
            ...c,
            _is_dirty: true,
            version: c.version || 1,
          }));
          const dirtyLists = (state.lists || []).map((l: any) => ({
            ...l,
            _is_dirty: true,
            version: l.version || 1,
          }));
          state = { ...state, tasks: dirtyTasks, cycles: dirtyCycles, lists: dirtyLists };
        }

        if (version < 6) {
          const fixedTasks: Record<string, TaskItem> = {};
          const nowStr = new Date().toISOString();
          if (state.tasks) {
            Object.entries(state.tasks).forEach(([id, t]: [string, any]) => {
              const isDefaultCycle = t.cycle_id === 'cycle_day';
              const hasRecurringHistory = t.completionHistory && t.completionHistory.length > 0;
              if (isDefaultCycle && !hasRecurringHistory) {
                fixedTasks[id] = {
                  ...t,
                  cycle_id: undefined,
                  version: (t.version || 1) + 1,
                  updated_at: nowStr,
                  _is_dirty: true,
                };
              } else {
                fixedTasks[id] = t;
              }
            });
          }
          state = { ...state, tasks: fixedTasks };
        }

        if (version < 8) {
          const taggedTasks: Record<string, TaskItem> = {};
          const nowStr = new Date().toISOString();
          if (state.tasks) {
            Object.entries(state.tasks).forEach(([id, t]: [string, any]) => {
              let changed = false;
              let newCycleId = t.cycle_id;
              const titleStr = String(t.title || '');

              if (titleStr.includes('[D]')) {
                newCycleId = 'cycle_day';
                changed = true;
              } else if (titleStr.includes('[S]')) {
                newCycleId = 'cycle_week';
                changed = true;
              } else if (titleStr.includes('[M]')) {
                newCycleId = 'cycle_month';
                changed = true;
              } else if (titleStr.includes('[A]')) {
                newCycleId = 'cycle_year';
                changed = true;
              }

              if (changed && newCycleId !== t.cycle_id) {
                taggedTasks[id] = {
                  ...t,
                  cycle_id: newCycleId,
                  version: (t.version || 1) + 1,
                  updated_at: nowStr,
                  _is_dirty: true,
                };
              } else {
                taggedTasks[id] = t;
              }
            });
          }
          state = { ...state, tasks: taggedTasks };
        }

        if (version < 9) {
          state = {
            ...state,
            zenSessions: Array.isArray(state.zenSessions) ? state.zenSessions : [],
            theme: state.theme || 'system',
            currency: state.currency || 'EUR',
          };
        }

        if (version < 10) {
          state = {
            ...state,
            accentColor: state.accentColor || 'blue',
            density: state.density || 'comfortable',
          };
        }

        return state as AppState;
      },
    }
  )
);
