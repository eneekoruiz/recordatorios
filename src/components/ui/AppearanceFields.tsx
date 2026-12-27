import { useState, type ComponentType, type CSSProperties } from 'react';
import { Check } from 'lucide-react';
import { HapticService } from '../../services/HapticService';
import { focusOnMount } from '../../utils/focusOnMount';
import { onTint } from '../../utils/tint';
import { FormGroup } from './FormRows';

type Icon = ComponentType<{ size?: number; strokeWidth?: number }>;

/** Cuántos colores e iconos se ven antes de «Más»: filas completas. */
export const COLOR_PREVIEW = 6;
const ICON_PREVIEW = 12;

/** Cómo se verá la lista, y su nombre. */
export function NameHero({ icon: Icon, color, value, onChange, onEnter, label }: { icon: Icon; color: string; value: string; onChange: (next: string) => void; onEnter: () => void; label: string }) {
  return (
    <div className="form-group name-hero">
      <span className="name-hero-icon" style={{ background: color, color: onTint(color) }}><Icon size={36} strokeWidth={2} aria-hidden="true" /></span>
      <input
        ref={focusOnMount} type="text" autoComplete="off" enterKeyHint="done" value={value} placeholder={label} aria-label={label}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
          e.preventDefault();
          onEnter();
        }}
      />
    </div>
  );
}

/** Color e icono, en la misma cuadrícula. */
export function AppearanceFields({ colors, color, onColor, icons, icon, onIcon }: {
  colors: readonly string[]; color: string; onColor: (next: string) => void;
  icons: Record<string, Icon>; icon: string; onIcon: (next: string) => void;
}) {
  const names = Object.keys(icons);
  const [all, setAll] = useState(() => !names.slice(0, ICON_PREVIEW).includes(icon) || !colors.slice(0, COLOR_PREVIEW).some((c) => c.toLowerCase() === color.toLowerCase()));
  const more = colors.length > COLOR_PREVIEW || names.length > ICON_PREVIEW;
  return (
    <FormGroup title="Color e icono" className="is-padded">
      <div className="look-grid" role="group" aria-label="Color">
        {(all ? colors : colors.slice(0, COLOR_PREVIEW)).map((c) => (
          <button key={c} type="button" className="swatch" style={{ ['--swatch' as string]: c, color: onTint(c) } as CSSProperties} aria-label={`Color ${c}`} aria-pressed={color === c} onClick={() => { HapticService.selection(); onColor(c); }}>
            {color === c && <Check size={18} strokeWidth={3} aria-hidden="true" />}
          </button>
        ))}
      </div>
      <div className="look-grid is-icons" role="group" aria-label="Icono">
        {(all ? names : names.slice(0, ICON_PREVIEW)).map((name) => {
          const Icon = icons[name];
          const on = icon === name;
          return (
            <button key={name} type="button" className="icon-choice" style={on ? { background: color, color: onTint(color) } : undefined} aria-label={`Icono ${name}`} aria-pressed={on} onClick={() => { HapticService.selection(); onIcon(name); }}>
              <Icon size={21} aria-hidden="true" />
            </button>
          );
        })}
      </div>
      {more && <button type="button" className="look-more" onClick={() => setAll(!all)}>{all ? 'Ver menos' : 'Ver más'}</button>}
    </FormGroup>
  );
}
