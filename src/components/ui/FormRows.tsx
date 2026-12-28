import { useId, useRef, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { Check, ChevronsUpDown, ChevronRight, Minus, Plus } from 'lucide-react';
import { HapticService } from '../../services/HapticService';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { MenuSurface } from './MenuSurface';

/** Las filas de las hojas: grupos blancos sobre el lienzo, una cosa por línea y su valor a la derecha. */

interface RowBase {
  title: string;
  sub?: ReactNode;
  icon?: ReactNode;
  iconColor?: string;
  /** Para abrir la hoja directamente en esta fila. */
  id?: string;
}

export function FormGroup({ title, note, action, className = '', children }: { title?: string; note?: ReactNode; action?: ReactNode; className?: string; children: ReactNode }) {
  const id = useId();
  return (
    <section className="form-section" aria-labelledby={title ? id : undefined}>
      {title && <h4 id={id} className="form-group-label">{title}{action}</h4>}
      <div className={`form-group ${className}`.trim()}>{children}</div>
      {note && <p className="form-group-footer">{note}</p>}
    </section>
  );
}

export function RowLabel({ title, sub, icon, iconColor }: RowBase) {
  return (
    <>
      {icon && <span className="form-row-icon" style={{ color: iconColor }} aria-hidden="true">{icon}</span>}
      <span className="form-row-text">
        <span className="form-row-title">{title}</span>
        {sub && <span className="form-row-sub">{sub}</span>}
      </span>
    </>
  );
}

/** Una fila que abre algo: su valor y una flecha que gira al desplegarse debajo. */
export function LinkRow({ value, open, onClick, danger, id, ...label }: RowBase & { value?: ReactNode; open?: boolean; onClick: () => void; danger?: boolean }) {
  return (
    <button type="button" id={id} className={`form-row${danger ? ' is-danger' : ''}`} aria-expanded={open} onClick={onClick}>
      <RowLabel {...label} />
      {value !== undefined && <span className="form-row-value">{value}</span>}
      {!danger && <ChevronRight size={17} className="form-row-chevron" data-open={open || undefined} aria-hidden="true" />}
    </button>
  );
}

export function SwitchRow({ checked, onChange, id, ...label }: RowBase & { checked: boolean; onChange: (next: boolean) => void }) {
  return (
    <label className="form-row" id={id}>
      <RowLabel {...label} />
      <span className="switch">
        <input type="checkbox" role="switch" checked={checked} aria-label={label.title} onChange={() => { HapticService.selection(); onChange(!checked); }} />
        <span className="slider" aria-hidden="true" />
      </span>
    </label>
  );
}

export interface Choice<T> { value: T; label: string; color?: string; icon?: ReactNode }

/** Elegir uno de varios: se abre la misma lista que en el resto de menús. */
export function SelectRow<T extends string | number>({ value, options, onChange, placeholder = 'Elegir', id, ...label }: RowBase & {
  value: T | undefined;
  options: readonly Choice<T>[];
  onChange: (next: T) => void;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const phone = useMediaQuery('(max-width: 768px)');
  const ref = useRef<HTMLButtonElement>(null);
  const chosen = options.find((o) => o.value === value);
  const move = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const items = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="option"]')];
    items[(items.indexOf(document.activeElement as HTMLElement) + step + items.length) % items.length]?.focus();
  };
  return (
    <>
      <button ref={ref} type="button" id={id} className="form-row" aria-haspopup="listbox" aria-expanded={open} aria-label={`${label.title}: ${chosen?.label ?? placeholder}`} onClick={() => setOpen(true)}>
        <RowLabel {...label} />
        <span className="form-row-value">{chosen?.color && <i style={{ background: chosen.color }} />}{chosen?.label ?? placeholder}</span>
        <ChevronsUpDown size={15} className="form-row-chevron" aria-hidden="true" />
      </button>
      <MenuSurface open={open} onClose={() => setOpen(false)} asSheet={phone} anchorRef={ref} width={260} label={label.title} title={label.title}>
        <div role="listbox" aria-label={label.title} onKeyDown={move}>
          {options.map((o) => (
            <button
              key={String(o.value)} type="button" role="option" aria-selected={o.value === value} className="ios-dropdown-item" autoFocus={o.value === value && !phone}
              onClick={() => { HapticService.selection(); setOpen(false); onChange(o.value); }}
            >
              {o.icon}{o.color && <i className="form-dot" style={{ background: o.color }} />}
              <span className="menu-item-label">{o.label}</span>
              {o.value === value && <Check size={18} strokeWidth={2.4} className="list-menu-check" aria-hidden="true" />}
            </button>
          ))}
        </div>
      </MenuSurface>
    </>
  );
}

/** Respuestas de un toque. Con «multi» se pueden marcar varias. */
export function Chips<T extends string | number>({ options, selected, onToggle, label, children }: { options: readonly Choice<T>[]; selected: readonly (T | undefined)[]; onToggle: (value: T, on: boolean) => void; label: string; children?: ReactNode }) {
  return (
    <div className="form-chips" role="group" aria-label={label}>
      {options.map((o) => {
        const on = selected.includes(o.value);
        return <button key={String(o.value)} type="button" className="form-chip" aria-pressed={on} onClick={() => { HapticService.selection(); onToggle(o.value, !on); }}>{o.icon}{o.label}</button>;
      })}
      {children}
    </div>
  );
}

/** Una pregunta con sus respuestas debajo o, si caben, en la misma línea. */
export function ChipsRow<T extends string | number>({ options, value, onChange, id, inline, ...label }: RowBase & { options: readonly Choice<T>[]; value?: T; onChange: (next: T | undefined) => void; inline?: boolean }) {
  return (
    <div className={`form-row ${inline ? 'is-inline' : 'is-stack'}`} id={id}>
      <div className="form-row-line"><RowLabel {...label} /></div>
      <Chips options={options} selected={[value]} label={label.title} onToggle={(v, on) => onChange(on ? v : undefined)} />
    </div>
  );
}

export function TextRow({ value, onChange, id, title, sub, icon, iconColor, ...input }: RowBase & { value: string; onChange: (next: string) => void } & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'id' | 'title'>) {
  return (
    <label className="form-row" id={id}>
      <RowLabel title={title} sub={sub} icon={icon} iconColor={iconColor} />
      <input className="form-row-input" type="text" autoComplete="off" {...input} value={value} aria-label={title} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

export function NumberRow({ value, unit, placeholder, onChange, id, ...label }: RowBase & {
  value?: number;
  unit?: string;
  placeholder?: string;
  onChange: (next?: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <label className="form-row" id={id}>
      <RowLabel {...label} />
      <span className="form-row-number">
        <input
          type="text" inputMode="decimal" value={draft ?? (value === undefined ? '' : String(value).replace('.', ','))} placeholder={placeholder} aria-label={label.title}
          onBlur={() => setDraft(null)}
          onChange={(e) => {
            const text = e.target.value.replace(/[^\d.,]/g, '');
            setDraft(text);
            const next = Number(text.replace(',', '.'));
            onChange(text === '' || !Number.isFinite(next) ? undefined : next);
          }}
        />
        {unit}
      </span>
    </label>
  );
}

/** Un número pequeño que se sube y se baja. */
export function StepperRow({ value, onChange, min = 0, max = 99, step = 1, format = String, id, ...label }: RowBase & { value: number; onChange: (next: number) => void; min?: number; max?: number; step?: number; format?: (value: number) => string }) {
  const move = (by: number) => { HapticService.selection(); onChange(Math.min(max, Math.max(min, value + by * step))); };
  return (
    <div className="form-row" id={id} role="group" aria-label={label.title}>
      <RowLabel {...label} />
      <span className="form-stepper">
        <button type="button" aria-label={`Menos ${label.title.toLowerCase()}`} disabled={value <= min} onClick={() => move(-1)}><Minus size={17} strokeWidth={2.4} /></button>
        <output aria-live="polite">{format(value)}</output>
        <button type="button" aria-label={`Más ${label.title.toLowerCase()}`} disabled={value >= max} onClick={() => move(1)}><Plus size={17} strokeWidth={2.4} /></button>
      </span>
    </div>
  );
}
