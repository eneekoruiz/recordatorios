import React, { useRef } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Flame, Play, ShieldCheck, X } from 'lucide-react';
import type { EmergencyEvaluation } from '../../utils/emergencyPlan';
import { useModalFocus } from '../../hooks/useModalFocus';

interface EmergencyMotivationModalProps {
  evaluation: EmergencyEvaluation | null;
  isOpen: boolean;
  onActivateEmergency: () => void;
  onStartQuickTask: (taskId: string) => void;
  onDismiss: () => void;
}

export const EmergencyMotivationModal: React.FC<EmergencyMotivationModalProps> = ({
  evaluation,
  isOpen,
  onActivateEmergency,
  onStartQuickTask,
  onDismiss,
}) => {
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalFocus(dialogRef, isOpen, onDismiss);

  if (!isOpen || !evaluation || evaluation.stage < 1 || evaluation.stage > 3) return null;

  const firstSuggested = evaluation.pendingEssentials[0] || evaluation.pendingMonthly[0];
  const stageBadge =
    evaluation.stage === 3
      ? 'Último aviso del mes'
      : evaluation.stage === 2
        ? 'Empujón cercano'
        : 'Recordatorio suave';

  const isCriticalStage = evaluation.stage === 3;

  return createPortal(
    <div className="apple-sheet-backdrop" onClick={onDismiss}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="emergency-motivation-title"
        data-testid="emergency-motivation-modal"
        data-emergency-stage={evaluation.stage}
        onClick={(e) => e.stopPropagation()}
        className="apple-sheet-card apple-sheet-card--compact"
      >
        <div className="apple-sheet-header apple-sheet-header--bare">
          <div className="apple-sheet-title-group">
            <div
              className={`apple-sheet-badge-icon ${isCriticalStage ? 'apple-sheet-badge-icon--danger' : 'apple-sheet-badge-icon--amber'}`}
              aria-hidden="true"
            >
              {isCriticalStage ? <Flame size={18} /> : <AlertTriangle size={18} />}
            </div>
            <div style={{ minWidth: 0 }}>
              <span
                className={`apple-sheet-kicker ${isCriticalStage ? 'apple-sheet-kicker--danger' : 'apple-sheet-kicker--amber'}`}
              >
                {stageBadge}
              </span>
              <h2 id="emergency-motivation-title" className="apple-sheet-title" style={{ marginTop: 2 }}>
                {evaluation.title}
              </h2>
            </div>
          </div>
          <button
            type="button"
            aria-label="Cerrar aviso"
            onClick={onDismiss}
            className="apple-sheet-close"
          >
            <X size={16} />
          </button>
        </div>

        <p style={{ margin: 0, fontSize: '0.92rem', lineHeight: 1.5, color: 'var(--text-primary)' }}>
          {evaluation.message}
        </p>

        {evaluation.essentialTasks.length > 0 && (
          <div className="apple-essentials-list">
            <div style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--text-secondary)' }}>
              Mínimos imprescindibles ({evaluation.essentialTasks.length}):
            </div>
            <ul style={{ margin: 0, paddingInlineStart: 18, fontSize: '0.84rem', color: 'var(--text-primary)', display: 'flex', flexDirection: 'column', gap: 3 }}>
              {evaluation.essentialTasks.map((t) => (
                <li key={t.id}>{t.title}</li>
              ))}
            </ul>
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 2 }}>
          <button
            type="button"
            data-testid="activate-emergency-plan-btn"
            onClick={onActivateEmergency}
            className="apple-btn apple-btn--amber apple-btn--full"
          >
            <ShieldCheck size={18} />
            <span>Activar Plan de Emergencia ({evaluation.essentialTasks.length} claves)</span>
          </button>

          {firstSuggested && (
            <button
              type="button"
              onClick={() => onStartQuickTask(firstSuggested.id)}
              className="apple-btn apple-btn--secondary apple-btn--full"
            >
              <Play size={14} />
              <span>Hacer una ahora: {firstSuggested.title}</span>
            </button>
          )}

          <button
            type="button"
            data-testid="dismiss-emergency-modal-btn"
            onClick={onDismiss}
            className="apple-btn apple-btn--ghost apple-btn--full"
          >
            Ahora no, recuérdamelo más tarde
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
