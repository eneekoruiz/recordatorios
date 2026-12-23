import type { CustomList, TaskItem } from '../models/Task';
import { useAppStore } from '../store/useAppStore';
import { insideFrame } from '../utils/embed';
import { isGymList } from '../utils/specialLists';
import { isVitalHabitsList } from '../utils/vitalHabits';
import { apiUrl, isOfflineToken, syncManager } from './syncManager';

/** Entra con el pase de Helen. Nunca falla: si no vale, queda la sesión que hubiera o la pantalla de entrar. */
export async function enterWithPass(code: string): Promise<void> {
  try {
    const response = await fetch(apiUrl('/api/auth/handoff/redeem'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
      signal: AbortSignal.timeout(10000),
    });
    const data = await response.json();
    if (!response.ok || !data?.token || !data.user?.id) return;

    const { token, userId, setToken } = useAppStore.getState();
    if (userId && userId !== data.user.id) {
      // En un marco solo puede abrirla Helen (frame-ancestors). En una pestaña, un enlace de cualquiera no puede
      // cambiarle la cuenta a quien ya tiene la suya.
      if (!insideFrame) return;
      // Lo mismo que al cerrar sesión: primero se sube lo pendiente, y si no se puede, no se cambia.
      if (token && !isOfflineToken(token)) {
        await syncManager.syncNow();
        if (syncManager.hasPendingChanges()) return;
      }
    }
    setToken(data.token, data.user.id);
    localStorage.setItem('userEmail', data.user.email || '');
  } catch {
    /* sin red, sin respuesta o sin almacenamiento: se sigue como si no hubiera pase */
  }
}

/** Traduce el destino que pide Helen (`ir=`) a una vista de la app. `null` si no existe (o aún no ha llegado). */
export function resolveTarget(target: string, data: { lists: CustomList[]; tasks: Record<string, TaskItem> }): { view: string; taskId?: string } | null {
  const lists = data.lists.filter((list) => !list.deleted_at);
  const listView = (list?: CustomList) => (list ? { view: `list_${list.id}` } : null);
  const care = lists.find((list) => list.id === 'care' || /^(care|bienestar)$/i.test((list.name || '').trim()));
  const habits = lists.find((list) => isVitalHabitsList(list.id));
  const separator = target.indexOf(':');
  const kind = separator < 0 ? target : target.slice(0, separator);
  const id = target.slice(separator + 1);

  switch (kind) {
    case 'hoy': return { view: 'smart_today' };
    case 'calendario': return { view: 'smart_calendar' };
    case 'peso': return { view: 'smart_body' };
    case 'gimnasio': return listView(lists.find((list) => isGymList(list.id, list)));
    case 'animo': return listView(care ?? habits);
    case 'habitos': return listView(habits ?? care);
    case 'lista': return id === 'inbox' ? { view: 'list_inbox' } : listView(lists.find((list) => list.id === id));
    case 'tarea': {
      const task = Object.hasOwn(data.tasks, id) ? data.tasks[id] : undefined;
      if (!task || task.deleted_at) return null;
      return { view: listView(lists.find((list) => list.id === task.categoryId))?.view ?? 'smart_today', taskId: id };
    }
    default: return null;
  }
}
