interface SheetNavBarProps {
  title: string;
  /** Sin él, la barra solo muestra la acción principal (p. ej. «Listo» en paneles informativos). */
  onCancel?: () => void;
  /** Sin acción principal, la barra solo muestra «Cancelar» y el título (p. ej. selectores que se aplican al tocar). */
  onConfirm?: () => void;
  confirmLabel?: string;
  confirmDisabled?: boolean;
  cancelLabel?: string;
  /** Texto de ayuda del botón principal. */
  confirmTitle?: string;
}

/** Barra de las hojas: «Cancelar» a la izquierda, el título en el centro y la acción a la derecha, siempre a la vista. */
export function SheetNavBar({ title, onCancel, onConfirm, confirmLabel = 'Listo', confirmDisabled, cancelLabel = 'Cancelar', confirmTitle }: SheetNavBarProps) {
  return (
    <div className="sheet-navbar">
      {onCancel ? <button type="button" className="sheet-navbar-btn" onClick={onCancel}>{cancelLabel}</button> : <span />}
      <h3 className="sheet-navbar-title">{title}</h3>
      {onConfirm ? <button type="button" className="sheet-navbar-btn is-primary" onClick={onConfirm} disabled={confirmDisabled} title={confirmTitle}>{confirmLabel}</button> : <span />}
    </div>
  );
}
