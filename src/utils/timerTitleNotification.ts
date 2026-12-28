import { NotificationService } from '../services/NotificationService';
import { SoundService } from '../services/SoundService';
import { formatClock } from './clock';

const APP = 'Recordatorios';
let reset: number | null = null;

const setTitle = (text: string) => {
  if (reset !== null) window.clearTimeout(reset);
  reset = null;
  document.title = text;
};

/** El descanso, en la pestaña: «0:45 · Descanso». */
export const setRestCountdownTitle = (secondsLeft: number) => setTitle(`${formatClock(secondsLeft)} · Descanso`);

/** Acabó: suena, lo dice la pestaña y, si la app no está a la vista, un aviso. */
export function notifyRestFinished(next?: string): void {
  SoundService.playRestEnd();
  setTitle(next ? `Ahora: ${next}` : 'Descanso terminado');
  if (document.hidden) {
    try {
      NotificationService.getInstance().show('Descanso terminado', { body: next ? `Ahora: ${next}` : undefined, icon: '/icons/icon-192.png', tag: 'rest-timer-finished' });
    } catch { /* sin permiso para avisar */ }
  }
  reset = window.setTimeout(restoreDocumentTitle, 8000);
}

export const restoreDocumentTitle = () => setTitle(APP);
