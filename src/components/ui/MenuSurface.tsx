import { useEffect, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type ComponentType, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useDragControls } from 'framer-motion';
import { useModalFocus } from '../../hooks/useModalFocus';

interface MenuSurfaceProps {
  open: boolean;
  onClose: () => void;
  label: string;
  /** Con el dedo, hoja desde abajo; con ratón, desplegable junto a su botón. */
  asSheet: boolean;
  anchorRef: RefObject<HTMLElement | null>;
  width?: number;
  className?: string;
  testId?: string;
  /** Título arriba, en la hoja del móvil. */
  title?: ReactNode;
  children: ReactNode;
}

/** El único armazón de los menús: mismo fondo, mismas esquinas, y se cierra tocando fuera, tirando hacia abajo o con Escape. */
export function MenuSurface({ open, onClose, label, asSheet, anchorRef, width = 280, className = '', testId, title, children }: MenuSurfaceProps) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useDragControls();
  const [place, setPlace] = useState<{ top: number; left: number; maxHeight: number } | null>(null);
  useModalFocus(ref, open && asSheet, onClose);

  useLayoutEffect(() => {
    if (!open || asSheet) return;
    const anchor = anchorRef.current?.getBoundingClientRect();
    if (!anchor) return;
    const top = anchor.bottom + 8;
    const height = Math.min(ref.current?.scrollHeight ?? 320, window.innerHeight - 24);
    const fits = height <= window.innerHeight - top - 12;
    // Si debajo no cabe, va encima del botón; si tampoco, sube lo justo para verse entero.
    const y = fits ? top : anchor.top - 8 - height >= 12 ? anchor.top - 8 - height : Math.max(12, window.innerHeight - 12 - height);
    setPlace({ top: y, left: Math.max(12, Math.min(anchor.right - width, window.innerWidth - width - 12)), maxHeight: window.innerHeight - y - 12 });
  }, [open, asSheet, anchorRef, width]);

  useEffect(() => {
    if (!open || asSheet) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      onClose();
      anchorRef.current?.focus({ preventScroll: true });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, asSheet, onClose, anchorRef]);

  return createPortal(
    <AnimatePresence>
      {open && (asSheet ? [
        <motion.div key="scrim" className="menu-scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} onClick={onClose} />,
        <motion.div
          key="sheet" ref={ref} role="dialog" aria-modal="true" aria-label={label} data-testid={testId}
          className={`menu-sheet ios-bottom-sheet ${className}`.trim()}
          initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }} transition={{ type: 'spring', damping: 34, stiffness: 380 }}
          drag="y" dragControls={drag} dragListener={false} dragConstraints={{ top: 0, bottom: 0 }} dragElastic={{ top: 0, bottom: 0.8 }}
          onDragEnd={(_, info) => { if (info.offset.y > 70 || info.velocity.y > 400) onClose(); }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="sheet-grip" onPointerDown={(e) => drag.start(e)}>
            <span className="sheet-grabber" aria-hidden="true" />
            {title && <strong className="menu-sheet-title">{title}</strong>}
          </div>
          {children}
        </motion.div>,
      ] : [
        <div key="shade" className="menu-shade" onClick={onClose} onContextMenu={(e) => { e.preventDefault(); onClose(); }} />,
        <motion.div
          key="popover" ref={ref} aria-label={label} data-testid={testId}
          className={`menu-popover ios-dropdown-menu ${className}`.trim()}
          initial={{ opacity: 0, scale: 0.95, y: -6 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.97, y: -4 }}
          transition={{ type: 'spring', stiffness: 520, damping: 34 }}
          style={{ width, ...(place ?? { visibility: 'hidden' as const }), transformOrigin: 'top right' }}
          onClick={(e) => e.stopPropagation()}
        >
          {children}
        </motion.div>,
      ])}
    </AnimatePresence>,
    document.body,
  );
}

type IconType = ComponentType<{ size?: number; strokeWidth?: number }>;

interface MenuItemProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  icon?: IconType;
  children: ReactNode;
  /** Dato a la derecha: la hora de la última copia, la tecla… */
  detail?: ReactNode;
  danger?: boolean;
  /** Con valor, la fila es un interruptor. */
  checked?: boolean;
  'data-testid'?: string;
}

/** Una línea de un menú: icono, qué hace y, si hace falta, un dato o un interruptor. */
export function MenuItem({ icon: Icon, children, detail, danger, checked, className = '', ...rest }: MenuItemProps) {
  return (
    <button
      type="button"
      {...rest}
      {...(checked === undefined ? null : { role: 'switch', 'aria-checked': checked })}
      className={`ios-dropdown-item${danger ? ' danger' : ''} ${className}`.trim()}
    >
      {Icon && <Icon size={19} strokeWidth={2} />}
      <span className="menu-item-label">{children}</span>
      {detail !== undefined && <span className="menu-item-detail">{detail}</span>}
      {checked !== undefined && <span className="mini-switch" data-on={checked || undefined} aria-hidden="true" />}
    </button>
  );
}

export const MenuDivider = () => <div className="ios-dropdown-divider" />;
