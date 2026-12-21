import React from 'react';
import { AlertTriangle, Flame, NotebookPen, Play, ShieldCheck } from 'lucide-react';
import type { EmergencyEvaluation } from '../../utils/emergencyPlan';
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

export const EmergencyMotivationModal: React.FC<EmergencyMotivationModalProps> = ({
  evaluation,
  isOpen,
  onActivateEmergency,
  onStartQuickTask,
  onDismiss,
  onSkipUntracked,
}) => {
  if (!isOpen || !evaluation || evaluation.stage < 1 || evaluation.stage > 3) return null;

  const firstSuggested = evaluation.pendingEssentials[0] || evaluation.pendingMonthly[0];
  const stageBadge =
    evaluation.stage === 3
      ? 'Último aviso del mes'
      : evaluation.stage === 2
        ? 'Empujón cercano'
        : 'Recordatorio suave';

  const isCriticalStage = evaluation.stage === 3;

  const tint = isCriticalStage ? 'var(--accent-red, #ff3b30)' : 'var(--accent-orange, #ff9500)';

  return (
    <FormSheet title={stageBadge} testId="emergency-motivation-modal" onClose={onDismiss} cancelLabel="Cerrar">
      <div className="form-group is-padded" data-emergency-stage={evaluation.stage}>
        <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
          <span className="form-row-icon" style={{ background: tint }} aria-hidden="true">
            {isCriticalStage ? <Flame size={16} /> : <AlertTriangle size={16} />}
          </span>
          <div style={{ minWidth: 0 }}>
            <h2 className="form-row-title" style={{ margin: 0, fontWeight: 650 }}>{evaluation.title}</h2>
            <p className="form-row-sub" style={{ margin: '4px 0 0', fontSize: '0.88rem', lineHeight: 1.45 }}>{evaluation.message}</p>
          </div>
        </div>
      </div>

      {evaluation.essentialTasks.length > 0 && (
        <div>
          <p className="form-group-label">Mínimos imprescindibles</p>
          <div className="form-group">
            {evaluation.essentialTasks.map((t) => (
              <div key={t.id} className="form-row" style={{ cursor: 'default', paddingLeft: 16 }}>
                <span className="form-row-text"><span className="form-row-title">{t.title}</span></span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="form-group">
        <button type="button" data-testid="activate-emergency-plan-btn" onClick={onActivateEmergency} className="form-row is-action" style={{ color: tint }}>
          <span className="form-row-icon" aria-hidden="true" style={{ color: tint }}><ShieldCheck size={18} /></span>
          <span className="form-row-text"><span className="form-row-title">Activar plan de emergencia</span></span>
        </button>
        {firstSuggested && (
          <button type="button" onClick={() => onStartQuickTask(firstSuggested.id)} className="form-row is-action">
            <span className="form-row-icon" aria-hidden="true"><Play size={16} /></span>
            <span className="form-row-text">
              <span className="form-row-title">Hacer una ahora</span>
              <span className="form-row-sub">{firstSuggested.title}</span>
            </span>
          </button>
        )}
        {onSkipUntracked && (
          <button type="button" data-testid="skip-untracked-emergency-btn" onClick={onSkipUntracked} className="form-row is-action">
            <span className="form-row-icon" aria-hidden="true"><NotebookPen size={16} /></span>
            <span className="form-row-text">
              <span className="form-row-title">Omitir: lo he hecho, pero no lo apunté</span>
              <span className="form-row-sub">Deja de contar los días anteriores y no vuelve a avisar este mes</span>
            </span>
          </button>
        )}
        <button type="button" data-testid="dismiss-emergency-modal-btn" onClick={onDismiss} className="form-row" style={{ color: 'var(--text-secondary)', paddingLeft: 16 }}>
          Ahora no, recuérdamelo más tarde
        </button>
      </div>
    </FormSheet>
  );
};
