import { useAppStore } from '../store/useAppStore';
import type { CustomCycle, CustomList, ListSection, TaskItem } from '../models/Task';

const isDev = import.meta.env.DEV;
const API_BASE = isDev ? (import.meta.env.VITE_API_URL || 'http://localhost:3001') : '';
const PULL_URL = `${API_BASE}/api/sync/pull`;
const PUSH_URL = `${API_BASE}/api/sync/push`;
const LIVE_URL = `${API_BASE}/api/sync/live`;
const SYNC_INTERVAL_MS = 30 * 1000;
const MAX_SSE_RETRIES = 4;

class AuthExpiredError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AuthExpiredError';
  }
}

class SyncManager {
  private syncInterval: ReturnType<typeof setInterval> | null = null;
  private isSyncing = false;
  private isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
  private eventSource: EventSource | null = null;
  private debounceTimeout: ReturnType<typeof setTimeout> | null = null;
  private sseReconnectTimeout: ReturnType<typeof setTimeout> | null = null;
  private sseRetries = 0;

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => {
        this.isOnline = true;
        this.sseRetries = 0;
        useAppStore.getState().setSyncState({ syncStatus: 'idle', syncError: null });
        this.syncNow();
      });
      window.addEventListener('offline', () => {
        this.isOnline = false;
        useAppStore.getState().setSyncState({ syncStatus: 'offline' });
      });
    }
  }

  triggerDebouncedSync() {
    if (this.debounceTimeout) {
      clearTimeout(this.debounceTimeout);
    }
    this.debounceTimeout = setTimeout(() => {
      this.syncNow();
    }, 1000);
  }

  start() {
    if (this.syncInterval) return;
    if (!this.isOnline) {
      useAppStore.getState().setSyncState({ syncStatus: 'offline' });
    }
    this.syncInterval = setInterval(() => this.syncNow(), SYNC_INTERVAL_MS);
    this.syncNow();
  }

  stop() {
    if (this.syncInterval) {
      clearInterval(this.syncInterval);
      this.syncInterval = null;
    }
    if (this.debounceTimeout) {
      clearTimeout(this.debounceTimeout);
      this.debounceTimeout = null;
    }
    if (this.sseReconnectTimeout) {
      clearTimeout(this.sseReconnectTimeout);
      this.sseReconnectTimeout = null;
    }
    if (this.eventSource) {
      this.eventSource.close();
      this.eventSource = null;
    }
    this.sseRetries = 0;
  }

  private setupRealtime(token: string) {
    if (this.sseRetries >= MAX_SSE_RETRIES) return;
    if (this.eventSource) {
      this.eventSource.close();
      this.eventSource = null;
    }

    const url = `${LIVE_URL}?token=${encodeURIComponent(token)}`;
    const source = new EventSource(url);
    this.eventSource = source;

    source.onopen = () => {
      this.sseRetries = 0;
    };

    source.onmessage = (event) => {
      if (event.data === 'check_sync') {
        this.pull(token).catch((err) => console.error('Silent pull failed:', err));
      }
    };

    source.onerror = () => {
      source.close();
      if (this.eventSource === source) {
        this.eventSource = null;
      }
      this.sseRetries += 1;
      if (this.sseRetries >= MAX_SSE_RETRIES) return;

      const delay = 5000 * Math.pow(2, this.sseRetries - 1);
      if (this.sseReconnectTimeout) clearTimeout(this.sseReconnectTimeout);
      this.sseReconnectTimeout = setTimeout(() => {
        const currentToken = useAppStore.getState().token;
        if (currentToken && this.isOnline) {
          this.setupRealtime(currentToken);
        }
      }, delay);
    };
  }

  async syncNow() {
    if (this.isSyncing) return;
    if (!this.isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      this.isOnline = false;
      useAppStore.getState().setSyncState({ syncStatus: 'offline' });
      return;
    }

    const { token, setSyncState } = useAppStore.getState();
    if (!token) return;

    if (!this.eventSource && this.sseRetries < MAX_SSE_RETRIES) {
      this.setupRealtime(token);
    }

    this.isSyncing = true;
    setSyncState({ syncStatus: 'syncing', syncError: null });

    try {
      await this.push(token);
      await this.pull(token);
      setSyncState({ syncStatus: 'synced', lastSyncedAt: Date.now(), syncError: null });
    } catch (error: unknown) {
      if (error instanceof AuthExpiredError) {
        this.stop();
        setSyncState({ syncStatus: 'error', syncError: 'Sesión expirada' });
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('show-toast', {
              detail: 'Sesión expirada. Vuelve a iniciar sesión para sincronizar.',
            })
          );
        }
      } else {
        console.error('Sync failed:', error);
        const message = error instanceof Error ? error.message : 'Error de sincronización';
        setSyncState({ syncStatus: 'error', syncError: message });
      }
    } finally {
      this.isSyncing = false;
    }
  }

  private async push(token: string) {
    const state = useAppStore.getState();
    const tasks = Object.values(state.tasks).filter((t) => t._is_dirty);
    const cycles = state.cycles.filter((c) => c._is_dirty);
    const lists = state.lists.filter((l) => l._is_dirty);
    const listSections = (state.listSections || []).filter((s) => s._is_dirty);

    if (tasks.length === 0 && cycles.length === 0 && lists.length === 0 && listSections.length === 0) {
      return;
    }

    // Snapshot versions/timestamps before async fetch so concurrent user edits aren't unmarked
    const taskSnapshot = new Map(tasks.map((t) => [t.id, { updated_at: t.updated_at, version: t.version }]));
    const cycleSnapshot = new Map(cycles.map((c) => [c.id, { updated_at: c.updated_at, version: c.version }]));
    const listSnapshot = new Map(lists.map((l) => [l.id, { updated_at: l.updated_at }]));
    const sectionSnapshot = new Map(listSections.map((s) => [s.id, { updated_at: s.updated_at }]));

    const response = await fetch(PUSH_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`,
      },
      body: JSON.stringify({ tasks, cycles, lists, listSections }),
    });

    if (response.status === 401 || response.status === 403) {
      throw new AuthExpiredError('Sesión expirada');
    }
    if (!response.ok) {
      throw new Error(`Error al subir cambios (${response.status})`);
    }

    // Clear _is_dirty in a single state update without modifying updated_at
    const latest = useAppStore.getState();
    const nextTasks = { ...latest.tasks };
    let tasksUpdated = false;
    for (const [id, snap] of taskSnapshot.entries()) {
      const curr = nextTasks[id];
      if (curr && curr.updated_at === snap.updated_at && curr.version === snap.version && curr._is_dirty) {
        nextTasks[id] = { ...curr, _is_dirty: false };
        tasksUpdated = true;
      }
    }

    let cyclesUpdated = false;
    const nextCycles = latest.cycles.map((c) => {
      const snap = cycleSnapshot.get(c.id);
      if (snap && c.updated_at === snap.updated_at && c.version === snap.version && c._is_dirty) {
        cyclesUpdated = true;
        return { ...c, _is_dirty: false };
      }
      return c;
    });

    let listsUpdated = false;
    const nextLists = latest.lists.map((l) => {
      const snap = listSnapshot.get(l.id);
      if (snap && l.updated_at === snap.updated_at && l._is_dirty) {
        listsUpdated = true;
        return { ...l, _is_dirty: false };
      }
      return l;
    });

    let sectionsUpdated = false;
    const nextSections = (latest.listSections || []).map((s) => {
      const snap = sectionSnapshot.get(s.id);
      if (snap && s.updated_at === snap.updated_at && s._is_dirty) {
        sectionsUpdated = true;
        return { ...s, _is_dirty: false };
      }
      return s;
    });

    if (tasksUpdated || cyclesUpdated || listsUpdated || sectionsUpdated) {
      useAppStore.setState({
        ...(tasksUpdated ? { tasks: nextTasks } : {}),
        ...(cyclesUpdated ? { cycles: nextCycles } : {}),
        ...(listsUpdated ? { lists: nextLists } : {}),
        ...(sectionsUpdated ? { listSections: nextSections } : {}),
      });
    }
  }

  private async pull(token: string) {
    const initialState = useAppStore.getState();
    const resolvedUserId = initialState.userId || token.slice(-16);
    const tokenKey = 'sync_token_' + resolvedUserId;
    if (localStorage.getItem('sync_token_null')) {
      localStorage.removeItem('sync_token_null');
    }
    const isLocalEmpty = Object.keys(initialState.tasks).length === 0;
    const lastToken = isLocalEmpty ? '0' : localStorage.getItem(tokenKey) || '0';

    const url = new URL(PULL_URL, window.location.origin);
    url.searchParams.append('lastToken', lastToken);

    const response = await fetch(url.toString(), {
      headers: {
        'Authorization': `Bearer ${token}`,
      },
    });

    if (response.status === 401 || response.status === 403) {
      throw new AuthExpiredError('Sesión expirada');
    }
    if (!response.ok) {
      throw new Error(`Error al obtener cambios (${response.status})`);
    }

    const data = await response.json();
    const latest = useAppStore.getState();

    // Merge Tasks (LWW by version then updated_at)
    const nextTasks = { ...latest.tasks };
    let tasksChanged = false;
    if (Array.isArray(data.tasks)) {
      for (const rawTask of data.tasks) {
        if (!rawTask?.id) continue;
        const serverTask: TaskItem = {
          ...rawTask,
          categoryId: rawTask.categoryId || rawTask.category_id || undefined,
        };
        const localTask = nextTasks[serverTask.id];
        const serverTime = new Date(serverTask.updated_at || 0).getTime();
        const localTime = localTask ? new Date(localTask.updated_at || 0).getTime() : 0;

        if (
          !localTask ||
          (serverTask.version || 0) > (localTask.version || 0) ||
          ((serverTask.version || 0) === (localTask.version || 0) && serverTime > localTime)
        ) {
          nextTasks[serverTask.id] = { ...serverTask, _is_dirty: false };
          tasksChanged = true;
        }
      }
    }

    // Merge Lists & synced system preference records
    let nextSmartVisibility = latest.smartListVisibility;
    let smartChanged = false;
    let nextCycleVisibility = latest.cycleVisibility;
    let cycleVisChanged = false;
    let nextTheme = latest.theme;
    let themeChanged = false;
    let nextCurrency = latest.currency;
    let currencyChanged = false;
    let nextAccentColor = latest.accentColor;
    let accentChanged = false;
    let nextDensity = latest.density;
    let densityChanged = false;

    const listMap = new Map<string, CustomList>(latest.lists.map((l) => [l.id, l]));
    let listsChanged = false;

    if (Array.isArray(data.lists)) {
      for (const serverList of data.lists as CustomList[]) {
        if (!serverList?.id) continue;

        if (serverList.id === 'user_preferences_smart_lists') {
          try {
            if (serverList.icon) {
              nextSmartVisibility = JSON.parse(serverList.icon);
              smartChanged = true;
            }
          } catch (e) {
            console.error('Failed to parse smart list visibility:', e);
          }
          listMap.set(serverList.id, { ...serverList, _is_dirty: false });
          listsChanged = true;
          continue;
        }

        if (serverList.id === 'user_preferences_cycle_visibility') {
          try {
            if (serverList.icon) {
              nextCycleVisibility = JSON.parse(serverList.icon);
              cycleVisChanged = true;
            }
          } catch (e) {
            console.error('Failed to parse cycle visibility:', e);
          }
          listMap.set(serverList.id, { ...serverList, _is_dirty: false });
          listsChanged = true;
          continue;
        }

        if (serverList.id === 'user_preferences_app_settings') {
          try {
            if (serverList.icon) {
              const parsed = JSON.parse(serverList.icon);
              if (parsed.theme) {
                nextTheme = parsed.theme;
                themeChanged = true;
              }
              if (parsed.currency) {
                nextCurrency = parsed.currency;
                currencyChanged = true;
              }
              if (parsed.accentColor) {
                nextAccentColor = parsed.accentColor;
                accentChanged = true;
              }
              if (parsed.density) {
                nextDensity = parsed.density;
                densityChanged = true;
              }
            }
          } catch (e) {
            console.error('Failed to parse app settings:', e);
          }
          listMap.set(serverList.id, { ...serverList, _is_dirty: false });
          listsChanged = true;
          continue;
        }

        const localList = listMap.get(serverList.id);
        const serverTime = new Date(serverList.updated_at || 0).getTime();
        const localTime = localList?.updated_at ? new Date(localList.updated_at).getTime() : 0;

        if (!localList || !localList.updated_at || serverTime > localTime) {
          listMap.set(serverList.id, { ...serverList, _is_dirty: false });
          listsChanged = true;
        }
      }
    }

    // Merge Cycles (preserve tombstones via deleted_at)
    const cycleMap = new Map<string, CustomCycle>(latest.cycles.map((c) => [c.id, c]));
    let cyclesChanged = false;
    if (Array.isArray(data.cycles)) {
      for (const serverCycle of data.cycles as CustomCycle[]) {
        if (!serverCycle?.id) continue;
        const localCycle = cycleMap.get(serverCycle.id);
        const serverTime = new Date(serverCycle.updated_at || 0).getTime();
        const localTime = localCycle?.updated_at ? new Date(localCycle.updated_at).getTime() : 0;

        if (!localCycle || !localCycle.updated_at || serverTime > localTime) {
          cycleMap.set(serverCycle.id, { ...serverCycle, _is_dirty: false });
          cyclesChanged = true;
        }
      }
    }

    // Merge ListSections
    const sectionMap = new Map<string, ListSection>(
      (latest.listSections || []).map((s) => [s.id, s])
    );
    let sectionsChanged = false;
    if (Array.isArray(data.listSections)) {
      for (const serverSection of data.listSections as ListSection[]) {
        if (!serverSection?.id) continue;
        const localSection = sectionMap.get(serverSection.id);
        const serverTime = new Date(serverSection.updated_at || 0).getTime();
        const localTime = localSection?.updated_at ? new Date(localSection.updated_at).getTime() : 0;

        if (!localSection || !localSection.updated_at || serverTime > localTime) {
          sectionMap.set(serverSection.id, { ...serverSection, _is_dirty: false });
          sectionsChanged = true;
        }
      }
    }

    if (
      tasksChanged ||
      listsChanged ||
      cyclesChanged ||
      sectionsChanged ||
      smartChanged ||
      cycleVisChanged ||
      themeChanged ||
      currencyChanged ||
      accentChanged ||
      densityChanged
    ) {
      useAppStore.setState({
        ...(tasksChanged ? { tasks: nextTasks } : {}),
        ...(listsChanged ? { lists: Array.from(listMap.values()) } : {}),
        ...(cyclesChanged
          ? { cycles: Array.from(cycleMap.values()).sort((a, b) => a.daysValue - b.daysValue) }
          : {}),
        ...(sectionsChanged ? { listSections: Array.from(sectionMap.values()) } : {}),
        ...(smartChanged ? { smartListVisibility: nextSmartVisibility } : {}),
        ...(cycleVisChanged ? { cycleVisibility: nextCycleVisibility } : {}),
        ...(themeChanged ? { theme: nextTheme } : {}),
        ...(currencyChanged ? { currency: nextCurrency } : {}),
        ...(accentChanged ? { accentColor: nextAccentColor } : {}),
        ...(densityChanged ? { density: nextDensity } : {}),
      });
    }

    if (data.serverTime) {
      const resolvedUserIdForSave = useAppStore.getState().userId || token.slice(-16);
      localStorage.setItem('sync_token_' + resolvedUserIdForSave, data.serverTime.toString());
    }
  }
}

export const syncManager = new SyncManager();

useAppStore.subscribe((state) => {
  const hasDirtyTasks = Object.values(state.tasks).some((t) => t._is_dirty);
  const hasDirtyCycles = state.cycles.some((c) => c._is_dirty);
  const hasDirtyLists = state.lists.some((l) => l._is_dirty);
  const hasDirtySections = (state.listSections || []).some((s) => s._is_dirty);

  if (hasDirtyTasks || hasDirtyCycles || hasDirtyLists || hasDirtySections) {
    syncManager.triggerDebouncedSync();
  }
});
