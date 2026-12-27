import { useEffect, useRef, type CSSProperties, type ReactNode, type SyntheticEvent } from 'react';
import { createPortal } from 'react-dom';
import { motion, useDragControls } from 'framer-motion';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { useModalFocus } from '../../hooks/useModalFocus';
import { SheetNavBar } from './SheetNavBar';

/** Los gestos sobre la hoja no llegan a la fila que la abrió (en React suben por el árbol, no por la página). */
const stop = (e: SyntheticEvent) => e.stopPropagation();

interface FormSheetProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** Acción principal de la barra (a la derecha). Sin ella, la hoja se aplica al tocar una fila. */
  onConfirm?: () => void;
  confirmLabel?: string;
  confirmDisabled?: boolean;
  confirmTitle?: string;
  /** Texto del botón izquierdo; por defecto «Cancelar». Con null no hay botón. */
  cancelLabel?: string | null;
  /** Qué hace el botón izquierdo; por defecto cierra la hoja. */
  onCancel?: () => void;
  /** Color de lo que se edita (una lista): tiñe lo elegido. */
  tint?: string;
  /** Más ancha en el ordenador, para contenido que no es un formulario. */
  wide?: boolean;
  /** Fijo bajo la barra de título: una búsqueda, unas pestañas. */
  header?: ReactNode;
  /** Fijo abajo: la acción que decide. */
  footer?: ReactNode;
  /** Solo se lee: el cuerpo recibe el foco para poder recorrerlo con el teclado. */
  readOnly?: boolean;
  className?: string;
  testId?: string;
}

/**
 * El armazón de todas las hojas: desde abajo en el móvil (se cierra tirando de la cabecera) y centrada en el
 * ordenador. Mismo fondo, misma barra y mismas filas, se edite lo que se edite.
 */
export function FormSheet({
  title, onClose, children, onConfirm, confirmLabel, confirmDisabled, confirmTitle, cancelLabel, onCancel, tint, wide, header, footer, readOnly, className = '', testId,
}: FormSheetProps) {
  const sheetRef = useRef<HTMLDivElement>(null);
  const drag = useDragControls();
  const phone = useMediaQuery('(max-width: 768px)');
  useModalFocus(sheetRef, true, onClose);
  useEffect(() => {
    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = overflow; };
  }, []);

  return createPortal(
    <motion.div className="sheet-scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }} onClick={(e) => { e.stopPropagation(); onClose(); }} onPointerDown={stop} onTouchStart={stop} onContextMenu={stop}>
      <motion.div
        ref={sheetRef}
        className={`form-sheet${wide ? ' is-wide' : ''} ${className}`.trim()}
        style={tint ? { ['--tint' as string]: tint } as CSSProperties : undefined}
        role="dialog" aria-modal="true" aria-label={title} data-testid={testId}
        initial={phone ? { y: '100%' } : { opacity: 0, y: 18, scale: 0.98 }}
        animate={phone ? { y: 0 } : { opacity: 1, y: 0, scale: 1 }}
        exit={phone ? { y: '100%' } : { opacity: 0, y: 10, scale: 0.98 }}
        transition={{ type: 'spring', damping: 36, stiffness: 400 }}
        drag={phone ? 'y' : false} dragControls={drag} dragListener={false} dragConstraints={{ top: 0, bottom: 0 }} dragElastic={{ top: 0, bottom: 0.7 }}
        onDragEnd={(_, info) => { if (info.offset.y > 110 || info.velocity.y > 500) onClose(); }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-head" onPointerDown={(e) => { if (phone && !(e.target as Element).closest('button, input')) drag.start(e); }}>
          <span className="sheet-grabber" aria-hidden="true" />
          <SheetNavBar
            title={title} onCancel={cancelLabel === null ? undefined : onCancel ?? onClose} cancelLabel={cancelLabel ?? undefined}
            onConfirm={onConfirm} confirmLabel={confirmLabel} confirmDisabled={confirmDisabled} confirmTitle={confirmTitle}
          />
          {header}
        </div>
        <div className="form-sheet-body" tabIndex={readOnly ? 0 : undefined}>{children}</div>
        {footer && <div className="form-sheet-footer">{footer}</div>}
      </motion.div>
    </motion.div>,
    document.body,
  );
}
