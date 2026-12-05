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

  return createPortal(
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 999996,
        background: 'rgba(0, 0, 0, 0.5)',
        backdropFilter: 'blur(8px)',
        WebkitBackdropFilter: 'blur(8px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
      onClick={onDismiss}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="emergency-motivation-title"
        data-testid="emergency-motivation-modal"
        data-emergency-stage={evaluation.stage}
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 440,
          borderRadius: 18,
          background: 'var(--bg-card, #1c1c1e)',
          border: '1px solid var(--border-subtle)',
          boxShadow: '0 24px 60px rgba(0, 0, 0, 0.35)',
          padding: 20,
          color: 'var(--text-primary)',
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div
              style={{
                width: 34,
                height: 34,
                borderRadius: 10,
                background: evaluation.stage === 3 ? 'rgba(255, 59, 48, 0.16)' : 'rgba(255, 149, 0, 0.16)',
                color: evaluation.stage === 3 ? '#ff3b30' : '#ff9500',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              {evaluation.stage === 3 ? <Flame size={18} /> : <AlertTriangle size={18} />}
            </div>
            <div>
              <span
                style={{
                  display: 'inline-block',
                  fontSize: '0.7rem',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  letterSpacing: '0.03em',
                  color: evaluation.stage === 3 ? '#ff3b30' : '#ff9500',
                }}
              >
                {stageBadge}
              </span>
              <h2 id="emergency-motivation-title" style={{ margin: '2px 0 0', fontSize: '1.05rem', fontWeight: 750 }}>
                {evaluation.title}
              </h2>
            </div>
          </div>
          <button
            type="button"
            aria-label="Cerrar aviso"
            onClick={onDismiss}
            style={{
              width: 32,
              height: 32,
              borderRadius: '50%',
              border: 'none',
              background: 'var(--bg-elevated, rgba(142,142,147,0.14))',
              color: 'var(--text-secondary)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <X size={16} />
          </button>
        </div>

        <p style={{ margin: 0, fontSize: '0.92rem', lineHeight: 1.48, color: 'var(--text-primary)' }}>
          {evaluation.message}
        </p>

        {evaluation.essentialTasks.length > 0 && (
          <div
            style={{
              borderRadius: 12,
              padding: '10px 12px',
              background: 'var(--bg-surface)',
              border: '1px solid var(--border-subtle)',
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
            }}
          >
            <div style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--text-secondary)' }}>
              Mínimos imprescindibles ({evaluation.essentialTasks.length}):
            </div>
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: '0.84rem', color: 'var(--text-primary)', display: 'flex', flexDirection: 'column', gap: 3 }}>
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
            style={{
              minHeight: 44,
              borderRadius: 12,
              border: 'none',
              background: '#ff9500',
              color: '#ffffff',
              fontWeight: 700,
              fontSize: '0.92rem',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              cursor: 'pointer',
            }}
          >
            <ShieldCheck size={18} />
            <span>Activar Plan de Emergencia ({evaluation.essentialTasks.length} claves)</span>
          </button>

          {firstSuggested && (
            <button
              type="button"
              onClick={() => onStartQuickTask(firstSuggested.id)}
              style={{
                minHeight: 40,
                borderRadius: 12,
                border: '1px solid var(--border-subtle)',
                background: 'var(--bg-surface)',
                color: 'var(--text-primary)',
                fontWeight: 650,
                fontSize: '0.86rem',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                cursor: 'pointer',
              }}
            >
              <Play size={14} />
              <span>Hacer una ahora: {firstSuggested.title}</span>
            </button>
          )}

          <button
            type="button"
            data-testid="dismiss-emergency-modal-btn"
            onClick={onDismiss}
            style={{
              minHeight: 36,
              borderRadius: 10,
              border: 'none',
              background: 'transparent',
              color: 'var(--text-secondary)',
              fontWeight: 600,
              fontSize: '0.84rem',
              cursor: 'pointer',
            }}
          >
            Ahora no, recuérdamelo más tarde
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
