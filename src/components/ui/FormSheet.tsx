import { useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';
import { SheetNavBar } from './SheetNavBar';
import { useModalFocus } from '../../hooks/useModalFocus';

interface FormSheetProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** Acción principal de la barra (a la derecha). Sin ella, la hoja se aplica al tocar una fila. */
  onConfirm?: () => void;
  confirmLabel?: string;
  confirmDisabled?: boolean;
  /** Texto del botón izquierdo; por defecto «Cancelar». */
  cancelLabel?: string;
  /** Qué hace el botón izquierdo; por defecto cierra la hoja. */
  onCancel?: () => void;
  tint?: string;
  className?: string;
  testId?: string;
}

/**
 * Hoja de la app: el mismo armazón para todos los paneles (fondo con desenfoque, hoja inferior en
 * el móvil y tarjeta centrada en escritorio, barra «Cancelar · Título · Acción», grupos de filas).
 * Así cada panel nuevo se ve y se comporta igual que los demás sin repetir estilos sueltos.
 */
export function FormSheet({
  title, onClose, children, onConfirm, confirmLabel, confirmDisabled, cancelLabel, onCancel, tint, className = '', testId,
}: FormSheetProps) {
  const sheetRef = useRef<HTMLDivElement>(null);
  useModalFocus(sheetRef, true, onClose);
  return createPortal(
    <div className="prompt-overlay list-config-overlay" onClick={onClose}>
      <motion.div
        ref={sheetRef}
        className={`form-sheet app-form-sheet ${className}`.trim()}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-testid={testId}
        initial={{ opacity: 0, y: 28 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 28 }}
        transition={{ type: 'spring', damping: 32, stiffness: 420 }}
        onClick={(e) => e.stopPropagation()}
      >
        <SheetNavBar
          title={title}
          onCancel={onCancel ?? onClose}
          cancelLabel={cancelLabel}
          onConfirm={onConfirm}
          confirmLabel={confirmLabel}
          confirmDisabled={confirmDisabled}
          tint={tint}
        />
        <div className="form-sheet-body">{children}</div>
      </motion.div>
    </div>,
    document.body,
  );
}
