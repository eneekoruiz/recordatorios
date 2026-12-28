import { useAppStore } from '../store/useAppStore';
import { parseNaturalLanguage } from './nlp';
import { taskFromText } from './taskDraft';

/** Lo que se apunta en la pantalla de entrada, antes de tener cuenta: espera aquí a que haya dónde guardarlo. */
const KEY = 'first_reminders';

export function keepFirstReminders(lines: string[]): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(lines));
  } catch { /* sin almacenamiento */ }
}

function firstReminders(): string[] {
  try {
    const lines: unknown = JSON.parse(sessionStorage.getItem(KEY) || '[]');
    return Array.isArray(lines) ? lines.filter((line): line is string => typeof line === 'string') : [];
  } catch {
    return [];
  }
}

/** A qué listas apuntan, para dejarlas ya elegidas la primera vez. */
export const firstReminderLists = (): string[] =>
  [...new Set(firstReminders().map((line) => parseNaturalLanguage(line).suggestedCategory ?? ''))].filter(Boolean);

/** Los pasa a la app, cada uno a su lista si existe. Devuelve si había alguno. */
export function addFirstReminders(): boolean {
  const lines = firstReminders();
  if (!lines.length) return false;
  keepFirstReminders([]);
  const { lists, addTasksBatch } = useAppStore.getState();
  addTasksBatch(lines.map((line) => taskFromText(line, lists)));
  return true;
}
