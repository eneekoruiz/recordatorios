import { saveMoodEntry } from './moodStorage';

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

const KEY = 'recordatorios_mood_history';
export const MOOD_HISTORY_EVENT = 'mood-history-changed';

export const dateKey = (date: Date = new Date()): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

export function loadMoodHistory(): Record<string, DailyCheckInRecord> {
  try {
    const saved = localStorage.getItem(KEY);
    return saved ? JSON.parse(saved) : {};
  } catch {
    return {};
  }
}

export function saveMoodRecord(record: DailyCheckInRecord): Record<string, DailyCheckInRecord> {
  const all = { ...loadMoodHistory(), [record.date]: record };
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch { /* sin almacenamiento */ }
  const mood = MOODS.find(m => m.type === record.mood);
  saveMoodEntry({ date: record.date, score: mood?.score ?? 3, label: mood?.label ?? '', factors: record.tags || [], loggedAt: new Date(record.timestamp).toISOString() });
  window.dispatchEvent(new CustomEvent(MOOD_HISTORY_EVENT, { detail: record }));
  return all;
}
