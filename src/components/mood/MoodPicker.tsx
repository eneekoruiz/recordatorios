import React from 'react';
import { MOODS, type MoodType } from './moodHistory';
import './mood.css';

/** La fila de cinco caras. La misma en el saludo de la mañana y en Bienestar. */
export const MoodPicker: React.FC<{
  value: MoodType | null;
  onPick: (mood: MoodType) => void;
  size?: 'regular' | 'large';
}> = ({ value, onPick, size = 'regular' }) => (
  <div className={`mood-picker is-${size}`} role="radiogroup" aria-label="Cómo estás">
    {MOODS.map(m => {
      const on = value === m.type;
      return (
        <button
          key={m.type}
          type="button"
          role="radio"
          aria-checked={on}
          className={`mood-pick${on ? ' is-on' : ''}${value && !on ? ' is-dim' : ''}`}
          style={{ ['--mood' as string]: m.color }}
          onClick={() => onPick(m.type)}
          data-testid={`mood-pick-${m.type}`}
        >
          <span className="mood-pick-face" aria-hidden="true">{m.emoji}</span>
          <span className="mood-pick-label">{m.label}</span>
        </button>
      );
    })}
  </div>
);
