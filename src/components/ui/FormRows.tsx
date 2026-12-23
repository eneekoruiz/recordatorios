import type { ReactNode } from 'react';

/** Filas de las hojas de la app (estilo Ajustes de iOS): un interruptor, un desplegable o un número. */

interface RowBase {
  title: string;
  sub?: string;
  icon?: ReactNode;
  iconColor?: string;
}

function RowLabel({ title, sub, icon, iconColor = '#8e8e93' }: RowBase) {
  return (
    <>
      {icon && <span className="form-row-icon" style={{ background: iconColor }}>{icon}</span>}
      <span className="form-row-text">
        <span className="form-row-title">{title}</span>
        {sub && <span className="form-row-sub">{sub}</span>}
      </span>
    </>
  );
}

export function SwitchRow({ checked, onChange, ...label }: RowBase & { checked: boolean; onChange: (next: boolean) => void }) {
  return (
    <label className="form-row">
      <RowLabel {...label} />
      <span className="switch" style={{ flexShrink: 0, margin: 0 }}>
        <input type="checkbox" role="switch" checked={checked} onChange={() => onChange(!checked)} />
        <span className="slider round"></span>
      </span>
    </label>
  );
}

export function SelectRow<T extends string | number>({ value, options, onChange, ...label }: RowBase & {
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (next: T) => void;
}) {
  return (
    <label className="form-row">
      <RowLabel {...label} />
      <select
        className="form-row-select"
        value={String(value)}
        aria-label={label.title}
        onChange={(e) => onChange(options.find((o) => String(o.value) === e.target.value)!.value)}
      >
        {options.map((o) => <option key={String(o.value)} value={String(o.value)}>{o.label}</option>)}
      </select>
    </label>
  );
}

export function NumberRow({ value, unit, placeholder, onChange, ...label }: RowBase & {
  value?: number;
  unit: string;
  placeholder?: string;
  onChange: (next?: number) => void;
}) {
  return (
    <label className="form-row">
      <RowLabel {...label} />
      <span className="form-row-number">
        <input
          type="number" inputMode="decimal" min={0} value={value ?? ''} placeholder={placeholder} aria-label={label.title}
          onChange={(e) => {
            const next = Number(e.target.value);
            onChange(e.target.value === '' || !Number.isFinite(next) || next < 0 ? undefined : next);
          }}
        />
        {unit}
      </span>
    </label>
  );
}
