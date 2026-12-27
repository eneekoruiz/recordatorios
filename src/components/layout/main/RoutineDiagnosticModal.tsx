import { AnimatePresence } from 'framer-motion';
import { useAppStore } from '../../../store/useAppStore';
import type { CycleRoutineStatus } from '../../../utils/cycleRoutineStatus';
import type { CustomCycle } from '../../../models/Task';
import { periodOf } from '../../../utils/periodNames';
import { FormSheet } from '../../ui/FormSheet';
import { FormGroup } from '../../ui/FormRows';
import { Meter } from '../../ui/Meter';

interface RoutineDiagnosticModalProps {
  isOpen: boolean;
  onClose: () => void;
  status: CycleRoutineStatus;
  currentCycle: CustomCycle;
  cycleRoutineMode: 'only_section' | 'full_routine';
  viewColor: string;
  referenceDate: Date;
}

/** Cómo va una frecuencia: lo hecho, lo que falta y, con la rutina completa, cada una de las que incluye. */
export function RoutineDiagnosticModal({ isOpen, onClose, status, currentCycle, cycleRoutineMode, viewColor, referenceDate }: RoutineDiagnosticModalProps) {
  const weekStartsOn = useAppStore((state) => state.weeklyTasksDay ?? 1);
  const share = status.totalGoal ? status.totalCompleted / status.totalGoal : 0;
  const parts = [
    { id: status.ownCycleId, name: status.ownCycleName, done: status.ownCompleted, total: status.ownTotal, color: viewColor },
    ...(cycleRoutineMode === 'full_routine' ? status.otherBreakdown.map((o) => ({ id: o.cycleId, name: o.name, done: o.completed, total: o.total, color: o.color || 'var(--accent)' })) : []),
  ].filter((part) => part.total > 0);

  return (
    <AnimatePresence>
      {isOpen && (
        <FormSheet key="detalle" readOnly title={status.ownCycleName} tint={viewColor} onClose={onClose} onConfirm={onClose} confirmLabel="Listo" cancelLabel={null} testId="routine-diagnostic-modal">
          <div className="form-group progress-card">
            <p><strong>{status.totalCompleted}</strong> de {status.totalGoal}<span>{periodOf(currentCycle.id, referenceDate, weekStartsOn)}</span></p>
            <Meter share={share} color={viewColor} />
            <p className="progress-note">{status.headline}</p>
          </div>
          {parts.length > 1 && (
            <FormGroup title="Por frecuencia">
              {parts.map((part) => (
                <div key={part.id} className="form-row is-stack progress-row">
                  <span className="form-row-line"><span className="form-row-title">{part.name}</span><span className="form-row-value">{part.done === part.total ? 'Al día' : `${part.done} de ${part.total}`}</span></span>
                  <Meter share={part.done / part.total} color={part.color} />
                </div>
              ))}
            </FormGroup>
          )}
        </FormSheet>
      )}
    </AnimatePresence>
  );
}
