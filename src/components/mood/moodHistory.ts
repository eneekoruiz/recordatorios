import { MOOD_STORAGE_KEY, loadMoodEntries, saveMoodEntry, type MoodEntry } from './moodStorage';

/**
 * Registro diario de ánimo, el mismo para el saludo de la mañana y la tarjeta de Bienestar
 * (antes cada uno guardaba lo suyo con escalas distintas). También deja la entrada que pinta el
 * calendario, para que el día se vea coloreado.
 */
export type MoodType = 'radiant' | 'good' | 'calm' | 'tired' | 'low';

export interface DailyCheckInRecord {
  date: string; // YYYY-MM-DD
  mood: MoodType;
  energy: number; // 1 a 5
  note?: string;
  tags?: string[];
  timestamp: number;
}

export const MOODS: { type: MoodType; emoji: string; label: string; color: string; score: number }[] = [
  { type: 'radiant', emoji: '🤩', label: 'Increíble', color: '#FF9500', score: 5 },
  { type: 'good', emoji: '😊', label: 'Bien', color: '#34C759', score: 4 },
  { type: 'calm', emoji: '😌', label: 'Tranquilo', color: '#007AFF', score: 3 },
  { type: 'tired', emoji: '🥱', label: 'Cansado', color: '#AF52DE', score: 2 },
  { type: 'low', emoji: '😔', label: 'Regular', color: '#FF3B30', score: 1 },
];

export const MOOD_HISTORY_KEY = 'recordatorios_mood_history';
export const MOOD_HISTORY_EVENT = 'mood-history-changed';

export const dateKey = (date: Date = new Date()): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

export function loadMoodHistory(): Record<string, DailyCheckInRecord> {
  try {
    const saved = localStorage.getItem(MOOD_HISTORY_KEY);
    return saved ? JSON.parse(saved) : {};
  } catch {
    return {};
  }
}

const moodEntryOf = (record: DailyCheckInRecord): MoodEntry => {
  const mood = MOODS.find(m => m.type === record.mood);
  return { date: record.date, score: mood?.score ?? 3, label: mood?.label ?? '', factors: record.tags || [], loggedAt: new Date(record.timestamp).toISOString(), energy: record.energy, note: record.note };
};

/** Todo lo apuntado, por día: lo que pinta el calendario con la energía y la nota del registro diario. */
export function loadMoods(): Record<string, MoodEntry> {
  const all = loadMoodEntries();
  for (const record of Object.values(loadMoodHistory())) {
    if (!Number.isFinite(record?.timestamp)) continue;
    all[record.date] = { ...moodEntryOf(record), ...all[record.date], energy: record.energy, note: record.note };
  }
  return all;
}

/**
 * Escribe lo que llega de otros dispositivos (null = borrado) en los dos sitios que lo usan, el calendario y el
 * registro diario, y avisa a las pantallas. Falla si no hay almacenamiento.
 */
export function storeMoods(changes: Record<string, MoodEntry | null>): void {
  const entries = loadMoodEntries();
  const history = loadMoodHistory();
  for (const [date, entry] of Object.entries(changes)) {
    delete entries[date];
    const previous = history[date];
    delete history[date];
    if (!entry) continue;
    entries[date] = entry;
    history[date] = {
      ...previous,
      date,
      mood: (MOODS.find(m => m.score === entry.score) ?? MOODS[2]).type,
      energy: entry.energy ?? previous?.energy ?? 3,
      note: entry.note ?? previous?.note,
      tags: entry.factors,
      timestamp: Date.parse(entry.loggedAt),
    };
  }
  localStorage.setItem(MOOD_STORAGE_KEY, JSON.stringify(entries));
  localStorage.setItem(MOOD_HISTORY_KEY, JSON.stringify(history));
  window.dispatchEvent(new CustomEvent('mood-entry-saved'));
  window.dispatchEvent(new CustomEvent(MOOD_HISTORY_EVENT));
}

export function saveMoodRecord(record: DailyCheckInRecord): Record<string, DailyCheckInRecord> {
  const history = loadMoodHistory();
  // Siempre después de lo que sustituye: aunque dos relojes no cuadren, gana el último cambio.
  const saved = { ...record, timestamp: Math.max(record.timestamp, (history[record.date]?.timestamp || 0) + 1) };
  const all = { ...history, [record.date]: saved };
  try {
    localStorage.setItem(MOOD_HISTORY_KEY, JSON.stringify(all));
  } catch { /* sin almacenamiento */ }
  saveMoodEntry(moodEntryOf(saved));
  window.dispatchEvent(new CustomEvent(MOOD_HISTORY_EVENT, { detail: saved }));
  return all;
}
