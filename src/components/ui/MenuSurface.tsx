import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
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
  children: ReactNode;
}

/** El único armazón de los menús: mismo fondo, mismas esquinas, y se cierra tocando fuera o con Escape. */
export function MenuSurface({ open, onClose, label, asSheet, anchorRef, width = 280, className = '', testId, children }: MenuSurfaceProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ top: number; left: number; maxHeight: number } | null>(null);
  useModalFocus(ref, open && asSheet, onClose);

  useLayoutEffect(() => {
    if (!open || asSheet) return;
    const anchor = anchorRef.current?.getBoundingClientRect();
    if (!anchor) return;
    const top = anchor.bottom + 8;
    const below = window.innerHeight - top - 12;
    // Si debajo no cabe, sube lo justo para verse entero.
    const height = Math.min(ref.current?.scrollHeight ?? 320, window.innerHeight - 24);
    const y = height > below ? Math.max(12, window.innerHeight - 12 - height) : top;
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
      {open && (asSheet ? (
        <>
          <motion.div key="scrim" className="menu-scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} onClick={onClose} />
          <motion.div
            key="sheet" ref={ref} role="dialog" aria-modal="true" aria-label={label} data-testid={testId}
            className={`menu-sheet ios-bottom-sheet ${className}`.trim()}
            initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }} transition={{ type: 'spring', damping: 34, stiffness: 380 }}
            drag="y" dragConstraints={{ top: 0, bottom: 0 }} dragElastic={{ top: 0, bottom: 0.7 }} dragListener={false}
            onClick={(e) => e.stopPropagation()}
          >
            <span className="sheet-grabber" aria-hidden="true" />
            {children}
          </motion.div>
        </>
      ) : (
        <>
          <div key="shade" className="menu-shade" onClick={onClose} onContextMenu={(e) => { e.preventDefault(); onClose(); }} />
          <motion.div
            key="popover" ref={ref} aria-label={label} data-testid={testId}
            className={`menu-popover ios-dropdown-menu ${className}`.trim()}
            initial={{ opacity: 0, scale: 0.95, y: -6 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.97, y: -4 }}
            transition={{ type: 'spring', stiffness: 520, damping: 34 }}
            style={{ width, ...(place ?? { visibility: 'hidden' as const }), transformOrigin: 'top right' }}
            onClick={(e) => e.stopPropagation()}
          >
            {children}
          </motion.div>
        </>
      ))}
    </AnimatePresence>,
    document.body,
  );
}
