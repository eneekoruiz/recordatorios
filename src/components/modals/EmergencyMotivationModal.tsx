import { NotebookPen, Play, ShieldCheck } from 'lucide-react';
import type { EmergencyEvaluation } from '../../utils/emergencyPlan';
import { FormGroup, LinkRow, RowLabel } from '../ui/FormRows';
import { FormSheet } from '../ui/FormSheet';

interface EmergencyMotivationModalProps {
  evaluation: EmergencyEvaluation | null;
  isOpen: boolean;
  onActivateEmergency: () => void;
  onStartQuickTask: (taskId: string) => void;
  onDismiss: () => void;
  /** «Lo hice, pero no lo apunté»: no cuenta los días anteriores y no vuelve a avisar este mes. */
  onSkipUntracked?: () => void;
}

/** Fin de mes y la limpieza sin hacer: un plan con lo mínimo, una sola tarea o dejarlo para luego. */
export function EmergencyMotivationModal({ evaluation, isOpen, onActivateEmergency, onStartQuickTask, onDismiss, onSkipUntracked }: EmergencyMotivationModalProps) {
  if (!isOpen || !evaluation || evaluation.stage < 1 || evaluation.stage > 3) return null;
  const first = evaluation.pendingEssentials[0] || evaluation.pendingMonthly[0];
  return (
    <FormSheet
      title="Plan de emergencia" testId="emergency-motivation-modal" onClose={onDismiss} cancelLabel="Ahora no"
      footer={<button type="button" className="btn-primary" data-testid="activate-emergency-plan-btn" onClick={onActivateEmergency}><ShieldCheck size={18} aria-hidden="true" /> Hacer solo lo imprescindible</button>}
    >
      <div className="sheet-lead" data-emergency-stage={evaluation.stage}>
        <h2>{evaluation.title}</h2>
        <p>{evaluation.message}</p>
      </div>
      {evaluation.essentialTasks.length > 0 && (
        <FormGroup title="Lo imprescindible">
          {evaluation.essentialTasks.map((t) => <div key={t.id} className="form-row"><RowLabel title={t.title} /></div>)}
        </FormGroup>
      )}
      <FormGroup>
        {first && <LinkRow icon={<Play />} iconColor="var(--accent)" title="Hacer una ahora" sub={first.title} onClick={() => onStartQuickTask(first.id)} />}
        {onSkipUntracked && (
          <button type="button" className="form-row" data-testid="skip-untracked-emergency-btn" onClick={onSkipUntracked}>
            <RowLabel icon={<NotebookPen />} title="Ya lo hice, pero no lo apunté" sub="No vuelve a avisar este mes" />
          </button>
        )}
      </FormGroup>
    </FormSheet>
  );
}
