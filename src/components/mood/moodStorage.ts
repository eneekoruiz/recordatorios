export interface MoodEntry {
  date: string;
  score: number;
  label: string;
  factors: string[];
  loggedAt: string;
}

export function getTodayKey(): string {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function loadMoodEntries(): Record<string, MoodEntry> {
  try {
    const raw = localStorage.getItem('recordatorios_mood_entries');
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function saveMoodEntry(entry: MoodEntry): void {
  try {
    const all = loadMoodEntries();
    all[entry.date] = entry;
    localStorage.setItem('recordatorios_mood_entries', JSON.stringify(all));
    window.dispatchEvent(new CustomEvent('mood-entry-saved', { detail: entry }));
  } catch {
    // storage not available
  }
}
