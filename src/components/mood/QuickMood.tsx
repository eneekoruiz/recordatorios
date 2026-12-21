import React, { useEffect, useState } from 'react';
import { HapticService } from '../../services/HapticService';
import { MoodPicker } from './MoodPicker';
import { MOODS, MOOD_HISTORY_EVENT, dateKey, loadMoodHistory, saveMoodRecord, type MoodType } from './moodHistory';

/**
 * Pregunta corta del saludo: un toque y queda apuntado. Si ya hay registro de hoy (desde aquí o
 * desde Bienestar) se ve marcado y se puede cambiar; lo demás (energía, nota) se conserva.
 */
export const QuickMood: React.FC = () => {
  const today = dateKey();
  const [mood, setMood] = useState<MoodType | null>(() => loadMoodHistory()[today]?.mood ?? null);

  useEffect(() => {
    const sync = () => setMood(loadMoodHistory()[today]?.mood ?? null);
    window.addEventListener(MOOD_HISTORY_EVENT, sync);
    return () => window.removeEventListener(MOOD_HISTORY_EVENT, sync);
  }, [today]);

  const pick = (next: MoodType) => {
    HapticService.selection();
    const prev = loadMoodHistory()[today];
    saveMoodRecord({ ...prev, date: today, mood: next, energy: prev?.energy ?? 3, timestamp: Date.now() });
    setMood(next);
  };

  const picked = MOODS.find(m => m.type === mood);
  return (
    <div className="quick-mood" data-testid="quick-mood">
      <div className="quick-mood-head">
        <span className="quick-mood-q">¿Cómo te levantas hoy?</span>
        <span className={`quick-mood-ok${picked ? ' is-visible' : ''}`} aria-live="polite">
          {picked ? 'Apuntado' : ''}
        </span>
      </div>
      <MoodPicker value={mood} onPick={pick} />
    </div>
  );
};
