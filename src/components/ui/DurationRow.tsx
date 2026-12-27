import { useState, type ReactNode } from 'react';
import { formatDuration } from '../../utils/taskDuration';
import { Chips, LinkRow } from './FormRows';

interface DurationRowProps {
  title: string;
  sub?: string;
  icon?: ReactNode;
  iconColor?: string;
  id?: string;
  /** Minutos (0,5 = 30 s). */
  value?: number;
  onChange: (minutes?: number) => void;
  presets: readonly number[];
  /** Cómo se dice cuando no hay valor. */
  empty: string;
  /** Otras respuestas además de un tiempo: «No cuenta». */
  extra?: { value: number; label: string };
  startOpen?: boolean;
}

const UNITS = [{ key: 'h', label: 'Horas', seconds: 3600, max: 23 }, { key: 'min', label: 'Minutos', seconds: 60, max: 59 }, { key: 's', label: 'Segundos', seconds: 1, max: 59 }] as const;

/** Un tiempo: lo normal con un toque y el exacto escribiéndolo. */
export function DurationRow({ value, onChange, presets, empty, extra, startOpen = false, id, ...label }: DurationRowProps) {
  const [open, setOpen] = useState(startOpen);
  const total = Math.round((value ?? 0) * 60);
  const parts = [Math.floor(total / 3600), Math.floor((total % 3600) / 60), total % 60];
  const say = value === undefined ? empty : extra && value === extra.value ? extra.label : formatDuration(value);
  return (
    <>
      <LinkRow {...label} id={id} value={say} open={open} onClick={() => setOpen(!open)} />
      {open && (
        <div className="form-row is-stack is-detail">
          <Chips
            label={label.title} selected={[value]}
            options={[...presets.map((m) => ({ value: m, label: formatDuration(m) })), ...(extra ? [extra] : [])]}
            onToggle={(minutes, on) => onChange(on ? minutes : undefined)}
          />
          <div className="duration-exact">
            {UNITS.map((unit, i) => (
              <label key={unit.key}>
                <input
                  type="text" inputMode="numeric" value={parts[i] || ''} placeholder="0" aria-label={`${unit.label} de ${label.title.toLowerCase()}`}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => {
                    const next = [...parts];
                    next[i] = Math.min(unit.max, Number(e.target.value.replace(/\D/g, '')) || 0);
                    const seconds = next.reduce((sum, n, j) => sum + n * UNITS[j].seconds, 0);
                    onChange(seconds ? seconds / 60 : undefined);
                  }}
                />
                {unit.key}
              </label>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
