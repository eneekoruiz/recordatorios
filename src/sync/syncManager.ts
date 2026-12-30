import { useAppStore } from '../store/useAppStore';
import type { CustomList, CustomCycle, CustomExercise, ListSection, TaskItem } from '../models/Task';
import {
  mergeServerTasks,
  mergeServerCollection,
  clearDirtyIfUnchanged,
  reconcileTasks,
  normalizeServerTask,
  serverWins,
  chunk,
} from './merge';
import { errorText } from '../utils/format';
import { isValidWeekday, writeStoredWeeklyDay } from '../utils/routineDay';
import { DEFAULT_SMART_LIST_VISIBILITY } from '../constants/smartLists';
import { writeStoredDisplayName, writeStoredActiveMode } from '../utils/userIdentity';

// En producción se usan URLs relativas (mismo dominio). En desarrollo, el backend corre en :3001
// del mismo host para que los móviles de la red local también puedan conectarse.
const getApiBase = () => {
  if (import.meta.env.VITE_API_URL) return import.meta.env.VITE_API_URL;
  if (!import.meta.env.DEV) return '';
  if (typeof window !== 'undefined' && window.location.hostname) {
    return `http://${window.location.hostname}:3001`;
  }
  return 'http://localhost:3001';
};
export const apiUrl = (path: string) => `${getApiBase()}${path}`;

/**
 * Cada cuántos segundos se pregunta si hay algo nuevo con la app a la vista. En Vercel no hay conexiones abiertas, y
 * preguntar sale gratis: con la marca de la última descarga, el servidor contesta sin tocar la base de datos.
 * (Bajarlo todo cada 5 s agotó el mes entero de Neon el 2026-12-30.)
 */
export const POLL_SECONDS = { active: 20, idle: 60, paused: 300 };
/** Tras un cambio, aquí o en otro dispositivo, suele venir otro: se está más atento un rato. */
const ACTIVE_FOR_MS = 5 * 60_000;
/** Una descarga completa al día, por si alguna novedad se hubiera perdido por el camino. */
const FULL_PULL_MS = 24 * 3600_000;
const PUSH_CHUNK_SIZE = 50;
const SETTINGS_LIST_PREFIX = 'user_preferences_';
const isSettings = (l: any) => typeof l?.id === 'string' && l.id.startsWith(SETTINGS_LIST_PREFIX);

export const isOfflineToken = (token: string | null | undefined) =>
  !token || token.startsWith('local_offline') || token.startsWith('offline_');

class AuthExpiredError extends Error {}
class StaleSyncError extends Error {}
/** El servidor contesta, pero su base de datos está parada: insistir no la despierta. */
class CloudPausedError extends Error {}
export class IncompletePayloadError extends Error {}
export class SuddenDataDropError extends Error {}

export function validatePullPayload(data: unknown, isFullPull: boolean): void {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new IncompletePayloadError('La respuesta del servidor no tiene un formato válido.');
  }
  const d = data as Record<string, unknown>;
  for (const key of ['tasks', 'cycles', 'lists', 'listSections'] as const) {
    if (d[key] !== undefined && !Array.isArray(d[key])) {
      throw new IncompletePayloadError(`La colección «${key}» del servidor llegó dañada.`);
    }
  }
  for (const key of ['activeTaskIds', 'activeListIds', 'activeSectionIds'] as const) {
    if (d[key] !== undefined) {
      if (!Array.isArray(d[key]) || (d[key] as unknown[]).some((id) => typeof id !== 'string')) {
        throw new IncompletePayloadError(`La lista de identificadores activos «${key}» es inválida.`);
      }
    }
  }

  // Consistency check against snapshot counts when the server includes snapshot metadata
  const snapshot = d.snapshot as {
    isFull?: boolean;
    counts?: { tasks?: number; lists?: number; listSections?: number };
    listTaskCounts?: Record<string, number>;
  } | undefined;
  if (snapshot && typeof snapshot === 'object' && snapshot.counts) {
    const { counts } = snapshot;
    if (typeof counts.lists === 'number' && Array.isArray(d.activeListIds) && d.activeListIds.length !== counts.lists) {
      throw new IncompletePayloadError('El número de listas recibidas no coincide con el esperado.');
    }
    if (typeof counts.tasks === 'number' && Array.isArray(d.activeTaskIds) && d.activeTaskIds.length !== counts.tasks) {
      throw new IncompletePayloadError('El número de recordatorios recibidos no coincide con el esperado.');
    }
    if (typeof counts.listSections === 'number' && Array.isArray(d.activeSectionIds) && d.activeSectionIds.length !== counts.listSections) {
      throw new IncompletePayloadError('El número de secciones recibidas no coincide con el esperado.');
    }
    if (isFullPull && snapshot.isFull) {
      if (typeof counts.lists === 'number' && counts.lists > 0 && (!Array.isArray(d.lists) || d.lists.length < counts.lists)) {
        throw new IncompletePayloadError('El servidor indicó listas activas pero devolvió una respuesta incompleta.');
      }
      if (typeof counts.tasks === 'number' && counts.tasks > 0) {
        const activeIncoming = Array.isArray(d.tasks) ? d.tasks.filter((t: any) => t && !t.deleted_at).length : 0;
        if (activeIncoming < counts.tasks) {
          throw new IncompletePayloadError('El servidor indicó recordatorios activos pero devolvió una respuesta incompleta.');
        }
      }
      if (snapshot.listTaskCounts && typeof snapshot.listTaskCounts === 'object' && !Array.isArray(snapshot.listTaskCounts) && Array.isArray(d.tasks)) {
        const incomingByList = new Map<string, number>();
        for (const t of d.tasks as any[]) {
          if (!t || t.deleted_at) continue;
          const cat = typeof t.categoryId === 'string' && t.categoryId
            ? t.categoryId
            : (typeof t.category_id === 'string' && t.category_id ? t.category_id : null);
          if (cat) incomingByList.set(cat, (incomingByList.get(cat) || 0) + 1);
        }
        for (const [listId, expectedCount] of Object.entries(snapshot.listTaskCounts)) {
          if (typeof expectedCount === 'number' && expectedCount > 0 && (incomingByList.get(listId) || 0) < expectedCount) {
            throw new IncompletePayloadError(`El servidor indicó ${expectedCount} recordatorios en «${listId}», pero devolvió una respuesta incompleta.`);
          }
        }
      }
    }
  }

  // Detect contradictory payload: activeListIds empty while non-deleted lists exist, or vice versa
  if (Array.isArray(d.lists) && d.lists.some((l: any) => l && !l.deleted_at && !String(l.id || '').startsWith(SETTINGS_LIST_PREFIX))) {
    if (Array.isArray(d.activeListIds) && d.activeListIds.length === 0) {
      throw new IncompletePayloadError('Respuesta contradictoria del servidor: listas sin identificadores activos.');
    }
  }
  if (Array.isArray(d.tasks) && d.tasks.some((t: any) => t && !t.deleted_at)) {
    if (Array.isArray(d.activeTaskIds) && d.activeTaskIds.length === 0) {
      throw new IncompletePayloadError('Respuesta contradictoria del servidor: recordatorios sin identificadores activos.');
    }
  }
}

export interface SuddenDataDropResult {
  scope: 'lists' | 'tasks' | 'list_tasks' | 'sections';
  listId?: string;
  listName?: string;
  localCount: number;
  serverCount: number;
  droppedCount: number;
  reason: string;
}

export function detectSuddenDataDrop(params: {
  localTasks: Record<string, TaskItem> | TaskItem[];
  localLists: CustomList[];
  localSections: ListSection[];
  tombstoneTaskIds?: Set<string>;
  tombstoneListIds?: Set<string>;
  activeTaskIds?: string[];
  activeListIds?: string[];
  activeSectionIds?: string[];
}): SuddenDataDropResult | null {
  const {
    localTasks,
    localLists,
    localSections,
    tombstoneTaskIds,
    tombstoneListIds,
    activeTaskIds,
    activeListIds,
    activeSectionIds,
  } = params;

  const isEpochSeed = (updatedAt?: string) =>
    typeof updatedAt === 'string' && updatedAt.startsWith('1970-01-01');

  const cleanLocalLists = (localLists || []).filter(
    (l) => l && !l._is_dirty && !l.deleted_at && !isSettings(l) && l.id !== 'primeros_pasos' && !isEpochSeed(l.updated_at)
  );
  if (Array.isArray(activeListIds) && cleanLocalLists.length >= 3) {
    const activeSet = new Set<string>(activeListIds);
    const surviving = cleanLocalLists.filter((l) => activeSet.has(l.id));
    const unexplainedDrops = cleanLocalLists.filter((l) => !activeSet.has(l.id) && !tombstoneListIds?.has(l.id));
    if (surviving.length <= Math.floor(cleanLocalLists.length * 0.5) && unexplainedDrops.length >= 2) {
      return {
        scope: 'lists',
        localCount: cleanLocalLists.length,
        serverCount: surviving.length,
        droppedCount: unexplainedDrops.length,
        reason: `El servidor solo devolvió ${surviving.length} de tus ${cleanLocalLists.length} listas guardadas (se conservan a salvo en este dispositivo).`,
      };
    }
  }

  const rawTasks = Array.isArray(localTasks) ? localTasks : Object.values(localTasks || {});
  const cleanLocalTasks = rawTasks.filter(
    (t) => t && !t._is_dirty && !t.deleted_at && t.categoryId !== 'primeros_pasos' && !isEpochSeed(t.updated_at)
  );
  if (Array.isArray(activeTaskIds)) {
    const activeTaskSet = new Set<string>(activeTaskIds);
    if (cleanLocalTasks.length >= 10) {
      const survivingTasks = cleanLocalTasks.filter((t) => activeTaskSet.has(t.id));
      const unexplainedTaskDrops = cleanLocalTasks.filter((t) => !activeTaskSet.has(t.id) && !tombstoneTaskIds?.has(t.id));
      if (survivingTasks.length <= Math.floor(cleanLocalTasks.length * 0.5) && unexplainedTaskDrops.length >= 5) {
        return {
          scope: 'tasks',
          localCount: cleanLocalTasks.length,
          serverCount: survivingTasks.length,
          droppedCount: unexplainedTaskDrops.length,
          reason: `El servidor solo devolvió ${survivingTasks.length} de tus ${cleanLocalTasks.length} recordatorios locales (se bloqueó el borrado de ${unexplainedTaskDrops.length}).`,
        };
      }
    }

    const byList = new Map<string, TaskItem[]>();
    for (const t of cleanLocalTasks) {
      const cat = t.categoryId || (t as any).category_id;
      if (!cat) continue;
      if (!byList.has(cat)) byList.set(cat, []);
      byList.get(cat)!.push(t);
    }
    const listNameById = new Map((localLists || []).map((l) => [l.id, l.name]));
    for (const [listId, listTasks] of byList.entries()) {
      if (listTasks.length < 6) continue;
      const surviving = listTasks.filter((t) => activeTaskSet.has(t.id));
      const dropped = listTasks.filter((t) => !activeTaskSet.has(t.id) && !tombstoneTaskIds?.has(t.id));
      if (surviving.length <= Math.floor(listTasks.length * 0.3) && dropped.length >= 5) {
        const listName = listNameById.get(listId) || listId;
        return {
          scope: 'list_tasks',
          listId,
          listName,
          localCount: listTasks.length,
          serverCount: surviving.length,
          droppedCount: dropped.length,
          reason: `La lista «${listName}» bajaría de ${listTasks.length} a ${surviving.length} recordatorios en el servidor (conservamos tus ${listTasks.length} recordatorios locales a salvo).`,
        };
      }
    }
  }

  const cleanLocalSections = (localSections || []).filter(
    (s) => s && !s._is_dirty && !s.deleted_at && !isEpochSeed(s.updated_at)
  );
  if (Array.isArray(activeSectionIds) && cleanLocalSections.length >= 8) {
    const activeSecSet = new Set<string>(activeSectionIds);
    const survivingSecs = cleanLocalSections.filter((s) => activeSecSet.has(s.id));
    const droppedSecs = cleanLocalSections.filter((s) => !activeSecSet.has(s.id));
    if (survivingSecs.length <= Math.floor(cleanLocalSections.length * 0.5) && droppedSecs.length >= 4) {
      return {
        scope: 'sections',
        localCount: cleanLocalSections.length,
        serverCount: survivingSecs.length,
        droppedCount: droppedSecs.length,
        reason: `El servidor solo devolvió ${survivingSecs.length} de tus ${cleanLocalSections.length} secciones locales.`,
      };
    }
  }

  return null;
}

type Syncable = { id: string; updated_at?: string; version?: number; _is_dirty?: boolean };
type SessionContext = { userId: string | null; generation: number };

class SyncManager {
  private running = false;
  private pollTimeout: ReturnType<typeof setTimeout> | null = null;
  /** Segundos hasta la próxima pregunta, cuando no toca el ritmo normal. */
  private wait: number | null = null;
  private lastChange = 0;
  private isSyncing = false;
  private pendingResync = false;
  private isOnline = typeof navigator === 'undefined' ? true : navigator.onLine;
  private eventSource: EventSource | null = null;
  private eventSourceGeneration: number | null = null;
  private realtimeUnsupported = false;
  private realtimeFailures = 0;
  private connectingRealtime = false;
  private debounceTimeout: ReturnType<typeof setTimeout> | null = null;

  private handleOnline = () => {
    this.isOnline = true;
    this.syncNow();
  };

  private handleOffline = () => {
    this.isOnline = false;
    useAppStore.getState().setSyncStatus('offline');
  };

  private handleVisibilityChange = () => {
    if (document.visibilityState === 'hidden') {
      if (this.hasPendingChanges()) this.syncNow();
    } else {
      this.handleReturn();
    }
  };

  /** Al volver a la app: lo que haya de nuevo, ya. El navegador no siempre avisa de que ha vuelto la conexión. */
  private handleReturn = () => {
    this.isOnline = navigator.onLine;
    if (document.visibilityState === 'visible' && !this.isSyncing) this.syncNow();
  };

  private handlePageHide = () => {
    if (this.hasPendingChanges()) this.syncNow();
  };

  triggerDebouncedSync() {
    // Con la nube parada, lo apuntado espera a la siguiente prueba en vez de fallar a cada cambio.
    if (useAppStore.getState().syncStatus === 'paused') return;
    if (this.debounceTimeout) clearTimeout(this.debounceTimeout);
    this.debounceTimeout = setTimeout(() => this.syncNow(), 400);
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.isOnline = navigator.onLine;
    window.addEventListener('online', this.handleOnline);
    window.addEventListener('offline', this.handleOffline);
    window.addEventListener('focus', this.handleReturn);
    window.addEventListener('pagehide', this.handlePageHide);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    this.syncNow();
  }

  stop() {
    this.running = false;
    if (this.pollTimeout) clearTimeout(this.pollTimeout);
    this.eventSource?.close();
    this.eventSource = null;
    this.eventSourceGeneration = null;
    if (typeof window === 'undefined') return;
    window.removeEventListener('online', this.handleOnline);
    window.removeEventListener('offline', this.handleOffline);
    window.removeEventListener('focus', this.handleReturn);
    window.removeEventListener('pagehide', this.handlePageHide);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
  }

  private scheduleNext() {
    if (this.pollTimeout) clearTimeout(this.pollTimeout);
    if (!this.running) return;
    const seconds = this.wait ?? (Date.now() - this.lastChange < ACTIVE_FOR_MS ? POLL_SECONDS.active : POLL_SECONDS.idle);
    // Con la app oculta no se pregunta: al volver se sincroniza y se empieza a contar otra vez.
    this.pollTimeout = setTimeout(() => { if (document.visibilityState === 'visible') void this.syncNow(); }, seconds * 1000);
  }

  /** Gestiona la respuesta común: renovación de token y sesión caducada. */
  private isCurrentSession(context: SessionContext) {
    const current = useAppStore.getState();
    return current.userId === context.userId && current.sessionGeneration === context.generation;
  }

  private handleAuth(response: Response, context: SessionContext, requestToken: string) {
    if (!this.isCurrentSession(context)) throw new StaleSyncError('Respuesta de una sesión anterior');
    const refreshed = response.headers.get('X-Refreshed-Token');
    if (refreshed) {
      const current = useAppStore.getState();
      // No dejamos que una respuesta anterior sustituya un token ya renovado.
      if (current.token === requestToken) current.setToken(refreshed, context.userId);
    }
    if (response.status === 401 || response.status === 403) {
      const current = useAppStore.getState();
      if (!this.isCurrentSession(context) || current.token !== requestToken) {
        throw new StaleSyncError('Respuesta para un token anterior');
      }
      current.expireSession();
      throw new AuthExpiredError('Sesión caducada');
    }
  }

  private async failure(response: Response, what: string) {
    const data = await response.json().catch(() => null);
    return data?.code === 'db_down' ? new CloudPausedError(data.error) : new Error(`${what} failed (${response.status})`);
  }

  private async setupRealtime(token: string, context: SessionContext) {
    if (this.realtimeUnsupported || isOfflineToken(token) || typeof EventSource === 'undefined' || this.connectingRealtime) return;
    this.eventSource?.close();
    this.connectingRealtime = true;

    // El token de sesión nunca va en la URL: se canjea por un ticket de 60 s de un solo uso.
    let ticket = '';
    try {
      const res = await fetch(apiUrl('/api/sync/live-ticket'), { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
      this.handleAuth(res, context, token);
      // Un 204 es que este servidor no tiene tiempo real.
      if (res.status === 204) this.realtimeUnsupported = true;
      else if (res.ok) ticket = (await res.json())?.ticket || '';
    } catch {
      /* sin red o sesión caducada: se reintenta más abajo */
    } finally {
      this.connectingRealtime = false;
    }
    if (!this.isCurrentSession(context)) return;
    if (!ticket) {
      this.realtimeFailures += 1;
      if (this.realtimeFailures >= 2) this.realtimeUnsupported = true;
      return;
    }

    const source = new EventSource(`${apiUrl('/api/sync/live')}?ticket=${encodeURIComponent(ticket)}`);
    this.eventSource = source;
    this.eventSourceGeneration = context.generation;
    let opened = false;

    source.onopen = () => {
      opened = true;
      this.realtimeFailures = 0;
    };
    source.onmessage = (event) => {
      if (this.isCurrentSession(context) && event.data === 'check_sync') this.syncNow();
    };
    source.onerror = () => {
      source.close();
      if (this.eventSource === source) this.eventSource = null;
      if (this.eventSourceGeneration === context.generation) this.eventSourceGeneration = null;
      if (!this.isCurrentSession(context)) return;
      // Un 204 (servidor sin tiempo real, p. ej. Vercel) cierra sin llegar a abrir: dejamos de insistir.
      if (!opened) this.realtimeFailures += 1;
      if (this.realtimeFailures >= 2) {
        this.realtimeUnsupported = true;
        return;
      }
      setTimeout(() => {
        const current = useAppStore.getState().token;
        if (current && this.isOnline && !isOfflineToken(current) && !this.eventSource && this.isCurrentSession(context)) {
          this.setupRealtime(current, context);
        }
      }, 5000);
    };
  }

  async acceptServerSnapshot() {
    const initial = useAppStore.getState();
    const { token } = initial;
    if (!token || isOfflineToken(token) || !this.isOnline || this.isSyncing) return;
    const context = { userId: initial.userId, generation: initial.sessionGeneration };
    this.isSyncing = true;
    useAppStore.getState().setSyncStatus('syncing');
    try {
      await this.pull(token, context, true, true);
      if (!this.isCurrentSession(context)) return;
      useAppStore.setState({
        syncStatus: 'synced',
        lastSyncedAt: Date.now(),
        initialSyncState: 'ready',
        syncFatalError: null,
      });
    } catch (error) {
      if (this.isCurrentSession(context)) {
        useAppStore.getState().setSyncStatus('error');
        useAppStore.getState().setInitialSyncState('error');
        useAppStore.getState().setSyncFatalError({
          kind: error instanceof IncompletePayloadError ? 'incomplete_payload' : 'initial_pull_failed',
          message: 'No se pudo aceptar la copia del servidor.',
          detail: errorText(error, '') || undefined,
        });
      }
    } finally {
      this.isSyncing = false;
    }
  }

  /** `forceFullPull`: lo pide alguien a mano. Se mira de verdad la base de datos y se baja todo. */
  async syncNow(forceFullPull = false) {
    await this.sync(forceFullPull);
    this.scheduleNext();
  }

  private async sync(forceFullPull: boolean) {
    const initial = useAppStore.getState();
    const { token } = initial;
    if (!token || isOfflineToken(token)) {
      useAppStore.setState({
        syncStatus: 'idle',
        initialSyncState: 'ready',
        syncFatalError: null,
      });
      return;
    }
    if (!this.isOnline) {
      useAppStore.getState().setSyncStatus('offline');
      if (initial.initialSyncState !== 'ready' && initial.lists.length === 0 && Object.keys(initial.tasks).length === 0) {
        useAppStore.getState().setInitialSyncState('error');
        useAppStore.getState().setSyncFatalError({
          kind: 'initial_pull_failed',
          message: 'Sin conexión para recuperar tus recordatorios desde el servidor.',
        });
      }
      return;
    }
    if (this.isSyncing) {
      // Llegan cambios mientras sincronizamos: repetir al terminar.
      this.pendingResync = true;
      return;
    }

    const context = { userId: initial.userId, generation: initial.sessionGeneration };
    if (this.eventSource && this.eventSourceGeneration !== context.generation) {
      this.eventSource.close();
      this.eventSource = null;
      this.eventSourceGeneration = null;
    }
    if (!this.eventSource) this.setupRealtime(token, context);

    this.isSyncing = true;
    const isInitialBootstrap = initial.initialSyncState !== 'ready';
    /** Aquí ya se ha bajado esta cuenta alguna vez: si ahora falla la nube, se trabaja con lo que hay. */
    const knownHere = initial.syncCursor?.userId === initial.userId;
    if (isInitialBootstrap) {
      useAppStore.getState().setInitialSyncState('loading');
    }
    useAppStore.getState().setSyncStatus('syncing');
    try {
      const hasLocalData = initial.lists.length > 0 && Object.keys(initial.tasks).length > 0;
      if (isInitialBootstrap && !hasLocalData) {
        // Pull first on clean/new device so no local defaults overwrite cloud state
        await this.pull(useAppStore.getState().token || token, context, true);
        if (!this.isCurrentSession(context)) return;
        await this.push(useAppStore.getState().token || token, context);
      } else {
        await this.push(token, context);
        if (!this.isCurrentSession(context)) return;
        await this.pull(useAppStore.getState().token || token, context, forceFullPull);
      }
      if (!this.isCurrentSession(context)) return;
      useAppStore.setState({
        syncStatus: 'synced',
        lastSyncedAt: Date.now(),
        initialSyncState: 'ready',
        syncFatalError: null,
      });
    } catch (error) {
      if (!(error instanceof AuthExpiredError) && !(error instanceof StaleSyncError)) console.error('Sync failed:', error);
      const isIntegrityError = error instanceof IncompletePayloadError || error instanceof SuddenDataDropError;
      this.wait = isIntegrityError || error instanceof CloudPausedError ? POLL_SECONDS.paused : null;
      if (this.isCurrentSession(context)) {
        const current = useAppStore.getState();
        current.setSyncStatus(error instanceof CloudPausedError ? 'paused' : 'error');
        const hasIncompleteLocalData = !knownHere && (
          current.lists.filter((l) => !l.deleted_at).length === 0 ||
          Object.values(current.tasks).filter((t) => t && !t.deleted_at).length === 0);
        if (isIntegrityError || (isInitialBootstrap && hasIncompleteLocalData)) {
          current.setInitialSyncState('error');
          current.setSyncFatalError({
            kind: error instanceof SuddenDataDropError
              ? 'sudden_data_drop'
              : error instanceof IncompletePayloadError
                ? 'incomplete_payload'
                : 'initial_pull_failed',
            message: error instanceof IncompletePayloadError || error instanceof SuddenDataDropError
              ? 'El servidor devolvió datos incompletos y hemos bloqueado la carga para evitar que desaparezcan tus listas.'
              : error instanceof CloudPausedError
                ? 'La nube está parada y en este dispositivo aún no hay una copia. Tus recordatorios siguen guardados: vuelve a probar más tarde.'
                : 'Ha habido un problema al recuperar tus recordatorios desde el servidor.',
            detail: errorText(error, '') || undefined,
          });
        }
      }
    } finally {
      this.isSyncing = false;
      if (this.pendingResync) {
        this.pendingResync = false;
        const current = useAppStore.getState();
        // The request that set pendingResync may belong to a different account.
        // Always schedule from current state so the next sync captures its context.
        if (this.isOnline && current.token && !isOfflineToken(current.token)) this.triggerDebouncedSync();
      }
    }
  }

  /** ¿Quedan cambios locales sin subir? */
  hasPendingChanges() {
    const s = useAppStore.getState();
    return (
      !!s._preferences_dirty ||
      s.tombstones.lists.length > 0 ||
      s.tombstones.cycles.length > 0 ||
      (s.tombstones.tasks || []).length > 0 ||
      s.lists.some((l) => l._is_dirty) ||
      s.cycles.some((c) => c._is_dirty) ||
      (s.listSections || []).some((x) => x._is_dirty) ||
      Object.values(s.tasks).some((t) => t._is_dirty)
    );
  }

  private async push(token: string, context: SessionContext) {
    if (!this.isCurrentSession(context)) throw new StaleSyncError('Sesión cambiada antes del envío');
    const state = useAppStore.getState();
    const tasks = Object.values(state.tasks).filter((t) => t._is_dirty);
    const cycles = state.cycles.filter((c) => c._is_dirty);
    const lists = state.lists.filter((l) => l._is_dirty && !l.id.startsWith(SETTINGS_LIST_PREFIX));
    const listSections = (state.listSections || []).filter((s) => s._is_dirty);
    const customExercises = (state.customExercises || []).filter((ex) => ex._is_dirty);
    const tombstones = state.tombstones || { lists: [], cycles: [], tasks: [] };
    const hasDirtyPrefs = !!state._preferences_dirty;

    const allTasks = [...tasks, ...(tombstones.tasks || [])];
    const allLists = [...lists, ...tombstones.lists];
    const allCycles = [...cycles, ...tombstones.cycles];
    if (!allTasks.length && !allCycles.length && !allLists.length && !listSections.length && !customExercises.length && !hasDirtyPrefs) return;

    const preferencesUpdatedAt = state.preferences_updated_at || new Date().toISOString();
    const preferences = hasDirtyPrefs
      ? {
          smartListVisibility: state.smartListVisibility,
          pinnedSmartLists: state.pinnedSmartLists,
          cycleVisibility: state.cycleVisibility,
          hideOnboarding: safeLocalStorageGet('hide_onboarding_guide') === 'true',
          weeklyTasksDay: state.weeklyTasksDay,
          displayName: state.displayName,
          activeMode: state.activeMode || { mode: 'normal' },
          accountSetup: state.accountSetup,
          aiConfig: state.aiConfig,
          updated_at: preferencesUpdatedAt,
        }
      : undefined;
    const serializedPreferences = preferences ? JSON.stringify(preferences) : undefined;

    // Listas, ciclos y secciones viajan en la primera petición; las tareas, en lotes.
    // Cada lote confirmado limpia sus propios _is_dirty de inmediato para evitar estados parciales si falla un lote posterior.
    const taskChunks = allTasks.length ? chunk(allTasks, PUSH_CHUNK_SIZE) : [[]];
    const clearArray = <T extends Syncable>(arr: T[], sent: T[]): T[] => {
      if (!sent.length) return arr;
      const sentById = new Map(sent.map((s) => [s.id, s]));
      return arr.map((item) => {
        const s = sentById.get(item.id);
        return (s && clearDirtyIfUnchanged(item, s)) || item;
      });
    };
    const removeAcknowledged = <T extends { id: string }>(currentItems: T[], sentItems: T[]) => {
      const sentById = new Map(sentItems.map((item) => [item.id, JSON.stringify(item)]));
      return currentItems.filter((item) => sentById.get(item.id) !== JSON.stringify(item));
    };

    for (let i = 0; i < taskChunks.length; i++) {
      const first = i === 0;
      const chunkTasks = taskChunks[i];
      const body = first
        ? { tasks: chunkTasks, cycles: allCycles, lists: allLists, listSections, customExercises, preferences }
        : { tasks: chunkTasks };
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 15000);
      let response: Response;
      try {
        response = await fetch(apiUrl('/api/sync/push'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify(body),
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timeoutId);
      }
      this.handleAuth(response, context, token);
      if (!response.ok) throw await this.failure(response, 'Push');
      this.lastChange = Date.now();
      const data = await response.json().catch(() => ({}));
      if (!this.isCurrentSession(context)) throw new StaleSyncError('Respuesta de una sesión anterior');

      const chunkStaleTasks: any[] = data?.stale?.tasks || [];
      const staleLists: any[] = first ? (data?.stale?.lists || []) : [];
      const staleCycles: any[] = first ? (data?.stale?.cycles || []) : [];
      const staleSections: any[] = first ? (data?.stale?.listSections || []) : [];
      const staleCustomExercises: any[] = first ? (data?.stale?.customExercises || []) : [];
      const chunkTaskIds = new Set(chunkTasks.map((t: any) => t.id));
      const sentActiveInChunk = tasks.filter((t) => chunkTaskIds.has(t.id));
      const sentTombstonesInChunk = (tombstones.tasks || []).filter((t: any) => chunkTaskIds.has(t.id));

      useAppStore.setState((current) => {
        if (!this.isCurrentSession(context)) return {};
        const nextTasks = { ...current.tasks };
        for (const sent of sentActiveInChunk) {
          const cleared = clearDirtyIfUnchanged(current.tasks[sent.id], sent);
          if (cleared) nextTasks[sent.id] = cleared;
        }
        for (const raw of chunkStaleTasks) {
          const local = nextTasks[raw.id];
          if (!local || !local._is_dirty || serverWins(raw, local)) nextTasks[raw.id] = normalizeServerTask(raw);
        }

        const nextLists = first ? mergeServerCollection(clearArray(current.lists, lists), staleLists).items : current.lists;
        const nextCycles = first ? mergeServerCollection(clearArray(current.cycles, cycles), staleCycles).items : current.cycles;
        const nextSections = first ? mergeServerCollection(clearArray(current.listSections || [], listSections), staleSections).items : current.listSections;
        const nextCustomExercises = first
          ? mergeServerCollection<CustomExercise>(clearArray(current.customExercises || [], customExercises), staleCustomExercises).items
          : current.customExercises;

        const currentPreferences = first && hasDirtyPrefs
          ? {
              smartListVisibility: current.smartListVisibility,
              pinnedSmartLists: current.pinnedSmartLists,
              cycleVisibility: current.cycleVisibility,
              hideOnboarding: safeLocalStorageGet('hide_onboarding_guide') === 'true',
              weeklyTasksDay: current.weeklyTasksDay,
              displayName: current.displayName,
              activeMode: current.activeMode || { mode: 'normal' },
              accountSetup: current.accountSetup,
              aiConfig: current.aiConfig,
              updated_at: current.preferences_updated_at || preferencesUpdatedAt,
            }
          : undefined;
        const preferencesUnchanged = first && !!preferences && !!current._preferences_dirty &&
          JSON.stringify(currentPreferences) === serializedPreferences;

        return {
          tasks: nextTasks,
          ...(first ? { lists: nextLists, cycles: nextCycles, listSections: nextSections, customExercises: nextCustomExercises } : {}),
          tombstones: {
            lists: first ? removeAcknowledged(current.tombstones.lists, tombstones.lists) : current.tombstones.lists,
            cycles: first ? removeAcknowledged(current.tombstones.cycles, tombstones.cycles) : current.tombstones.cycles,
            tasks: removeAcknowledged(current.tombstones.tasks || [], sentTombstonesInChunk),
          },
          ...(preferencesUnchanged ? { _preferences_dirty: false } : {}),
        };
      });
    }
  }

  private async pull(token: string, context: SessionContext, forceFullPull = false, skipSuddenDropGuard = false) {
    if (!this.isCurrentSession(context)) throw new StaleSyncError('Sesión cambiada antes de la descarga');
    const state = useAppStore.getState();
    const isLocalEmpty = Object.keys(state.tasks).length === 0 || state.lists.length === 0;
    // Con `null` toca bajarlo todo.
    const cursor = !forceFullPull && !isLocalEmpty && state.syncCursor?.userId === context.userId && Date.now() - state.syncCursor.fullAt < FULL_PULL_MS
      ? state.syncCursor
      : null;

    const url = new URL(apiUrl('/api/sync/pull'), window.location.origin);
    url.searchParams.set('lastToken', String(cursor?.since ?? 0));
    url.searchParams.set('docs', '0'); // los documentos del asistente no son para la app, y pesan mucho
    if (cursor?.mark) url.searchParams.set('mark', cursor.mark);
    if (forceFullPull) url.searchParams.set('fresh', '1');
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 15000);
    let response: Response;
    try {
      response = await fetch(url.toString(), { 
        headers: { Authorization: `Bearer ${token}` },
        signal: controller.signal
      });
    } finally {
      clearTimeout(timeoutId);
    }
    this.handleAuth(response, context, token);
    if (!response.ok) throw await this.failure(response, 'Pull');
    const data = await response.json();
    if (!this.isCurrentSession(context)) throw new StaleSyncError('Respuesta de una sesión anterior');
    this.wait = data.next ?? null;
    if (data.unchanged) return;

    validatePullPayload(data, !cursor);
    if (cursor && [data.tasks, data.lists, data.listSections].some((items) => items?.length)) this.lastChange = Date.now();

    // Guardia anti-pérdida súbita (global en listas, global en tareas, por lista individual y secciones):
    // si la descarga reduciría bruscamente datos limpios locales sin tombstone, pedirlo todo mirando de verdad la
    // base de datos y bloquear antes de tocar el store si persiste.
    if (!skipSuddenDropGuard) {
      const tombstoneTaskIds = new Set<string>((state.tombstones?.tasks || []).map((t: any) => t.id));
      const tombstoneListIds = new Set<string>((state.tombstones?.lists || []).map((l: any) => l.id));
      // Una descarga parcial no dice todo lo que queda: es lo de aquí, menos lo que llega borrado.
      const remaining = (active: string[] | undefined, local: { id: string }[], incoming: any[] | undefined) => {
        if (active || !cursor) return active;
        const gone = new Set((incoming || []).filter((item) => item.deleted_at).map((item) => item.id));
        return local.map((item) => item.id).filter((id) => !gone.has(id));
      };
      const drop = detectSuddenDataDrop({
        localTasks: state.tasks,
        localLists: state.lists,
        localSections: state.listSections || [],
        tombstoneTaskIds,
        tombstoneListIds,
        activeTaskIds: remaining(data.activeTaskIds, Object.values(state.tasks), data.tasks),
        activeListIds: remaining(data.activeListIds, state.lists, data.lists),
        activeSectionIds: remaining(data.activeSectionIds, state.listSections || [], data.listSections),
      });
      if (drop) {
        if (!forceFullPull) {
          await this.pull(token, context, true, false);
          return;
        }
        throw new SuddenDataDropError(drop.reason);
      }
    }

    useAppStore.setState((current) => {
      if (!this.isCurrentSession(context)) return {};
      const update: Record<string, unknown> = {};

      // Tareas
      let tasks = current.tasks;
      const tombstoneIds = new Set<string>((current.tombstones?.tasks || []).map((t: any) => t.id));
      if (Array.isArray(data.tasks) && data.tasks.length) tasks = mergeServerTasks(tasks, data.tasks, tombstoneIds).tasks;
      if (Array.isArray(data.activeTaskIds)) {
        const incomingIds = new Set<string>((data.tasks || []).map((t: any) => t.id));
        tasks = reconcileTasks(tasks, data.activeTaskIds, incomingIds).tasks;
      }
      if (tasks !== current.tasks) update.tasks = tasks;

      // Listas (los antiguos registros de ajustes "user_preferences_*" se ignoran)
      let lists = current.lists;
      if (Array.isArray(data.lists) && data.lists.length) {
        lists = mergeServerCollection<CustomList>(lists, data.lists, { skip: isSettings }).items;
      }
      if (Array.isArray(data.activeListIds)) {
        const active = new Set<string>(data.activeListIds);
        const filtered = lists.filter((l) => l._is_dirty || active.has(l.id) || isSettings(l));
        if (filtered.length !== lists.length) lists = filtered;
      }
      if (lists !== current.lists) update.lists = lists;

      // Ciclos
      if (Array.isArray(data.cycles) && data.cycles.length) {
        const merged = mergeServerCollection<CustomCycle>(current.cycles, data.cycles);
        if (merged.changed) update.cycles = [...merged.items].sort((a, b) => a.daysValue - b.daysValue);
      }

      // Secciones
      const currentSections = current.listSections || [];
      let sections = currentSections;
      if (Array.isArray(data.listSections) && data.listSections.length) {
        sections = mergeServerCollection<ListSection>(sections, data.listSections).items;
      }
      if (Array.isArray(data.activeSectionIds)) {
        const active = new Set<string>(data.activeSectionIds);
        const filtered = sections.filter((s) => s._is_dirty || active.has(s.id));
        if (filtered.length !== sections.length) sections = filtered;
      }
      if (sections !== currentSections) update.listSections = sections;

      // Ejercicios personalizados de gimnasio asociados al usuario
      const currentExercises = current.customExercises || [];
      let nextCustomExercises = currentExercises;
      if (Array.isArray(data.customExercises) && data.customExercises.length) {
        nextCustomExercises = mergeServerCollection<CustomExercise>(nextCustomExercises, data.customExercises).items;
      }
      if (Array.isArray(data.activeCustomExerciseIds)) {
        const activeEx = new Set<string>(data.activeCustomExerciseIds);
        const filteredEx = nextCustomExercises.filter((ex) => ex._is_dirty || activeEx.has(ex.id));
        if (filteredEx.length !== nextCustomExercises.length) nextCustomExercises = filteredEx;
      }
      if (nextCustomExercises !== currentExercises) update.customExercises = nextCustomExercises;

      // Preferencias (columna User.preferences); LWW frente a cambios locales
      const prefs = data.preferences;
      if (prefs && typeof prefs === 'object') {
        const localUpdatedAt = current.preferences_updated_at ? new Date(current.preferences_updated_at).getTime() : 0;
        const serverUpdatedAt = prefs.updated_at ? new Date(prefs.updated_at).getTime() : 0;
        const shouldApply = !current._preferences_dirty || (serverUpdatedAt >= localUpdatedAt);

        if (shouldApply) {
          if (prefs.smartListVisibility && typeof prefs.smartListVisibility === 'object') {
            update.smartListVisibility = { ...DEFAULT_SMART_LIST_VISIBILITY, ...prefs.smartListVisibility };
          }
          if (Array.isArray(prefs.pinnedSmartLists)) update.pinnedSmartLists = prefs.pinnedSmartLists;
          if (prefs.cycleVisibility && typeof prefs.cycleVisibility === 'object') {
            update.cycleVisibility = { ...prefs.cycleVisibility };
          }
          if (prefs.accountSetup === 'chosen') update.accountSetup = 'chosen';
          if (prefs.hideOnboarding) safeLocalStorageSet('hide_onboarding_guide', 'true');
          if (typeof prefs.displayName === 'string') {
            update.displayName = prefs.displayName.trim().slice(0, 60);
            writeStoredDisplayName(update.displayName as string);
          }
          if (isValidWeekday(prefs.weeklyTasksDay)) {
            update.weeklyTasksDay = prefs.weeklyTasksDay;
            writeStoredWeeklyDay(prefs.weeklyTasksDay);
          }
          if (prefs.activeMode && typeof prefs.activeMode === 'object' && prefs.activeMode.mode) {
            update.activeMode = prefs.activeMode;
            writeStoredActiveMode(prefs.activeMode);
          }
          if (prefs.aiConfig && typeof prefs.aiConfig === 'object') {
            update.aiConfig = prefs.aiConfig;
          }
          if (serverUpdatedAt >= localUpdatedAt) {
            update._preferences_dirty = false;
            update.preferences_updated_at = prefs.updated_at;
          }
        }
      }

      if (data.serverTime) {
        update.syncCursor = { userId: context.userId, since: data.serverTime, mark: data.mark ?? null, fullAt: cursor?.fullAt ?? Date.now() };
      }
      return update;
    });
  }
}

function safeLocalStorageGet(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function safeLocalStorageSet(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* almacenamiento no disponible */
  }
}

export const syncManager = new SyncManager();

// Sincroniza automáticamente cuando alguna colección o preferencia cambia y contiene cambios pendientes.
useAppStore.subscribe((state, prev) => {
  if (
    state.tasks === prev.tasks &&
    state.lists === prev.lists &&
    state.cycles === prev.cycles &&
    state.listSections === prev.listSections &&
    state.tombstones === prev.tombstones &&
    state._preferences_dirty === prev._preferences_dirty &&
    state.smartListVisibility === prev.smartListVisibility &&
    state.pinnedSmartLists === prev.pinnedSmartLists &&
    state.cycleVisibility === prev.cycleVisibility
  ) {
    return;
  }
  if (syncManager.hasPendingChanges()) syncManager.triggerDebouncedSync();
});

