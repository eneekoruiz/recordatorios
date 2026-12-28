import { useState } from 'react';
import { Minus, Plus } from 'lucide-react';

interface StepperProps {
  label: string;
  /** El nombre completo del campo, si la etiqueta visible no basta: «Kilos de la serie 2». */
  name?: string;
  value?: number;
  onChange: (value?: number) => void;
  step?: number;
  min?: number;
  max?: number;
  /** Lo de la última vez, en gris: no se apunta si no se escribe. */
  hint?: number;
  compact?: boolean;
}

const show = (value?: number) => (value === undefined ? '' : String(Math.round(value * 100) / 100).replace('.', ','));

/** Un número con − y + a los lados; también se puede escribir, con coma o con punto. */
export function Stepper({ label, name = label, value, onChange, step = 1, min = 0, max = 9999, hint, compact }: StepperProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const move = (by: number) => {
    setDraft(null);
    onChange(Math.min(max, Math.max(min, Math.round(((value ?? hint ?? 0) + by) * 100) / 100)));
  };
  return (
    <div className={`stepper${compact ? ' is-compact' : ''}`}>
      <button type="button" onClick={() => move(-step)} aria-label={`${label}: quitar ${show(step)}`}><Minus size={20} aria-hidden="true" /></button>
      <label>
        <span aria-hidden="true">{label}</span>
        <input
          inputMode="decimal" autoComplete="off" aria-label={name} placeholder={show(hint) || '0'} value={draft ?? show(value)}
          onFocus={(e) => e.target.select()}
          onBlur={() => setDraft(null)}
          onChange={(e) => {
            const text = e.target.value.replace(/[^\d.,]/g, '');
            const number = parseFloat(text.replace(',', '.'));
            setDraft(text);
            onChange(Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : undefined);
          }}
        />
      </label>
      <button type="button" onClick={() => move(step)} aria-label={`${label}: sumar ${show(step)}`}><Plus size={20} aria-hidden="true" /></button>
    </div>
  );
}
