import { useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type ComponentType, type CSSProperties, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useDragControls } from 'framer-motion';
import { ArrowDown, ArrowUp, Check, ChevronLeft, ChevronRight } from 'lucide-react';
import { useModalFocus } from '../../hooks/useModalFocus';
import { SpotlightBackdrop } from './SpotlightBackdrop';

interface MenuSurfaceProps {
  open: boolean;
  onClose: () => void;
  label: string;
  /** Con el dedo, hoja desde abajo; con ratón, desplegable junto a su botón. */
  asSheet: boolean;
  anchorRef: RefObject<HTMLElement | null>;
  /** El menú es de lo que señala el ancla (una fila): se queda nítida, el resto se desenfoca y el menú nunca la tapa. */
  spotlight?: boolean;
  width?: number;
  className?: string;
  testId?: string;
  /** Título arriba, en la hoja del móvil. */
  title?: ReactNode;
  children: ReactNode;
}

const GAP = 8, EDGE = 12;

/** Las flechas recorren el menú, como en cualquier menú del sistema. */
function moveFocus(event: KeyboardEvent<HTMLElement>) {
  if ((event.key !== 'ArrowDown' && event.key !== 'ArrowUp') || event.target instanceof HTMLInputElement) return;
  const items = [...event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled)')].filter((item) => item.getClientRects().length);
  if (!items.length) return;
  event.preventDefault();
  const at = items.indexOf(document.activeElement as HTMLElement);
  items[(at + (event.key === 'ArrowDown' ? 1 : at < 0 ? 0 : -1) + items.length) % items.length].focus();
}

/** El único armazón de los menús: mismo fondo, mismas esquinas, y se cierra tocando fuera, tirando hacia abajo o con Escape. */
export function MenuSurface({ open, onClose, label, asSheet, anchorRef, spotlight = false, width = 280, className = '', testId, title, children }: MenuSurfaceProps) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useDragControls();
  const [place, setPlace] = useState<CSSProperties | null>(null);
  useModalFocus(ref, open, onClose);

  useLayoutEffect(() => {
    if (!open || asSheet) return;
    const anchor = anchorRef.current?.getBoundingClientRect();
    if (!anchor) return;
    const below = window.innerHeight - anchor.bottom - GAP - EDGE;
    const above = anchor.top - GAP - EDGE;
    const height = Math.min(ref.current?.scrollHeight ?? 320, window.innerHeight - EDGE * 2);
    const left = Math.max(EDGE, Math.min(anchor.right - width, window.innerWidth - width - EDGE));
    // Debajo si cabe; si no, encima. Si no cabe en ninguno, sube lo justo o, junto a una fila, se desplaza por dentro.
    const under = height <= below || (height > above && spotlight && below >= above);
    if (under) setPlace({ left, top: anchor.bottom + GAP, maxHeight: below, transformOrigin: 'top right' });
    else if (height <= above || spotlight) setPlace({ left, bottom: window.innerHeight - anchor.top + GAP, maxHeight: above, transformOrigin: 'bottom right' });
    else setPlace({ left, top: window.innerHeight - EDGE - height, maxHeight: height, transformOrigin: 'top right' });
  }, [open, asSheet, anchorRef, spotlight, width]);

  const shade = spotlight
    ? <SpotlightBackdrop key="shade" getTarget={() => anchorRef.current} sheetRef={asSheet ? ref : undefined} onClose={onClose} />
    : asSheet
      ? <motion.div key="shade" className="menu-scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} onClick={onClose} />
      : <div key="shade" className="menu-shade" onClick={onClose} onContextMenu={(e) => { e.preventDefault(); onClose(); }} />;

  return createPortal(
    <AnimatePresence>
      {open && (asSheet ? [
        shade,
        <motion.div
          key="menu" ref={ref} role="dialog" aria-modal="true" aria-label={label} data-testid={testId}
          className={`menu-sheet ios-bottom-sheet${spotlight ? ' is-beside' : ''} ${className}`.trim()}
          initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }} transition={{ type: 'spring', damping: 34, stiffness: 380 }}
          drag="y" dragControls={drag} dragListener={false} dragConstraints={{ top: 0, bottom: 0 }} dragElastic={{ top: 0, bottom: 0.8 }}
          onDragEnd={(_, info) => { if (info.offset.y > 70 || info.velocity.y > 400) onClose(); }}
          onClick={(e) => e.stopPropagation()} onKeyDown={moveFocus}
        >
          <div className="sheet-grip" onPointerDown={(e) => drag.start(e)}>
            <span className="sheet-grabber" aria-hidden="true" />
            {title && <strong className="menu-sheet-title">{title}</strong>}
          </div>
          {children}
        </motion.div>,
      ] : [
        shade,
        <motion.div
          key="menu" ref={ref} role="dialog" aria-label={label} data-testid={testId}
          className={`menu-popover ios-dropdown-menu ${className}`.trim()}
          initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.97 }}
          transition={{ type: 'spring', stiffness: 520, damping: 34 }}
          style={{ width, ...(place ?? { visibility: 'hidden' as const }) }}
          onClick={(e) => e.stopPropagation()} onKeyDown={moveFocus}
        >
          {children}
        </motion.div>,
      ])}
    </AnimatePresence>,
    document.body,
  );
}

type IconType = ComponentType<{ size?: number; strokeWidth?: number; fill?: string }>;

interface MenuItemProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  icon?: IconType;
  children: ReactNode;
  /** Dato a la derecha: la hora de la última copia, la tecla… */
  detail?: ReactNode;
  danger?: boolean;
  /** Con valor, la fila es un interruptor. */
  checked?: boolean;
  /** Con valor, la fila es una de varias respuestas. */
  chosen?: boolean;
  /** Lleva a otra página del menú. */
  opens?: boolean;
  'data-testid'?: string;
}

/** Una línea de un menú: icono, qué hace y, si hace falta, un dato o un interruptor. */
export function MenuItem({ icon: Icon, children, detail, danger, checked, chosen, opens, className = '', ...rest }: MenuItemProps) {
  return (
    <button
      type="button"
      {...rest}
      {...(checked === undefined ? null : { role: 'switch', 'aria-checked': checked })}
      {...(chosen === undefined ? null : { role: 'radio', 'aria-checked': chosen })}
      className={`ios-dropdown-item${danger ? ' danger' : ''} ${className}`.trim()}
    >
      {Icon && <Icon size={19} strokeWidth={2} />}
      <span className="menu-item-label">{children}</span>
      {detail !== undefined && <span className="menu-item-detail">{detail}</span>}
      {chosen && <Check size={18} strokeWidth={2.4} className="list-menu-check" aria-hidden="true" />}
      {opens && <ChevronRight size={16} className="menu-item-chevron" aria-hidden="true" />}
      {checked !== undefined && <span className="mini-switch" data-on={checked || undefined} aria-hidden="true" />}
    </button>
  );
}

export const MenuDivider = () => <div className="ios-dropdown-divider" />;

/** Lo que más se hace, arriba y con un toque. */
export function MenuTiles({ children }: { children: ReactNode }) {
  return <div className="menu-tiles">{children}</div>;
}

export function MenuTile({ icon: Icon, children, tone, ...rest }: Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & { icon: IconType; children: ReactNode; tone?: 'green' | 'orange' | 'accent' }) {
  return (
    <button type="button" {...rest} className="menu-tile" data-tone={tone}>
      <Icon size={21} strokeWidth={2} />
      <span>{children}</span>
    </button>
  );
}

/** Una página dentro del menú: su nombre arriba es también el botón de volver. */
export function MenuPage({ title, onBack, children }: { title: string; onBack: () => void; children: ReactNode }) {
  return (
    <div className="menu-page">
      <button type="button" className="menu-back" onClick={onBack} aria-label={`Volver desde ${title}`}><ChevronLeft size={20} strokeWidth={2.3} aria-hidden="true" />{title}</button>
      {children}
    </div>
  );
}

/** Subir y bajar en una sola línea. */
export function MenuOrder({ children, onUp, onDown, icon: Icon }: { children: ReactNode; onUp?: () => void; onDown?: () => void; icon?: IconType }) {
  return (
    <div className="ios-dropdown-item is-order">
      {Icon && <Icon size={19} strokeWidth={2} />}
      <span className="menu-item-label">{children}</span>
      <button type="button" aria-label="Mover arriba" disabled={!onUp} onClick={onUp}><ArrowUp size={18} strokeWidth={2.2} /></button>
      <button type="button" aria-label="Mover abajo" disabled={!onDown} onClick={onDown}><ArrowDown size={18} strokeWidth={2.2} /></button>
    </div>
  );
}
