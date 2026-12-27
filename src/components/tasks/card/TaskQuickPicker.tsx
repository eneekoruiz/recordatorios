import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Check } from 'lucide-react';

interface TaskQuickPickerProps<T extends string> {
  title: string;
  options: { value: T; label: string; mark: ReactNode }[];
  current: T;
  anchor: DOMRect;
  onPick: (value: T) => void;
  onClose: () => void;
}

const WIDTH = 208;
const ROW = 44;

/** Menú pequeño para cambiar un dato de la fila (urgencia, frecuencia) sin abrir el editor. */
export function TaskQuickPicker<T extends string>({ title, options, current, anchor, onPick, onClose }: TaskQuickPickerProps<T>) {
  const ref = useRef<HTMLDivElement>(null);
  const height = options.length * ROW + 44;
  const left = Math.max(12, Math.min(anchor.left, window.innerWidth - WIDTH - 12));
  const below = anchor.bottom + 6;
  const top = below + height > window.innerHeight - 12 ? Math.max(12, anchor.top - height - 6) : below;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    const onScroll = (e: Event) => { if (!ref.current?.contains(e.target as Node)) onClose(); };
    window.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [onClose]);

  return createPortal(
    <>
      <div className="quick-picker-shade" onClick={(e) => { e.stopPropagation(); onClose(); }} onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); onClose(); }} />
      <div ref={ref} className="quick-picker" role="menu" aria-label={title} style={{ top, left, width: WIDTH }} onClick={(e) => e.stopPropagation()}>
        <div className="quick-picker-title">{title}</div>
        {options.map((option) => (
          <button key={option.value} type="button" role="menuitemradio" aria-checked={option.value === current} className="quick-picker-item" onClick={() => onPick(option.value)}>
            <span className="quick-picker-mark" aria-hidden="true">{option.mark}</span>
            <span>{option.label}</span>
            {option.value === current && <Check size={17} strokeWidth={2.4} aria-hidden="true" />}
          </button>
        ))}
      </div>
    </>,
    document.body,
  );
}
