export interface MoodEntry {
  date: string;
  score: number;
  label: string;
  factors: string[];
  loggedAt: string;
  /** Energía (1 a 5) y nota del registro del día: viajan con el ánimo a los demás dispositivos. */
  energy?: number;
  note?: string;
}

export const MOOD_STORAGE_KEY = 'recordatorios_mood_entries';

export function getTodayKey(): string {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function loadMoodEntries(): Record<string, MoodEntry> {
  try {
    const raw = localStorage.getItem(MOOD_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function saveMoodEntry(entry: MoodEntry): void {
  try {
    const all = loadMoodEntries();
    all[entry.date] = entry;
    localStorage.setItem(MOOD_STORAGE_KEY, JSON.stringify(all));
    window.dispatchEvent(new CustomEvent('mood-entry-saved', { detail: entry }));
  } catch {
    // storage not available
  }
}
