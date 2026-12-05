import React, { useState } from 'react';
import { Check, PartyPopper, ShieldAlert, SlidersHorizontal, X } from 'lucide-react';
import type { EmergencyEvaluation } from '../../../utils/emergencyPlan';

interface EmergencyModeBannerProps {
  evaluation: EmergencyEvaluation;
  onToggleEssential: (taskId: string) => void;
  onExitEmergency: () => void;
}

export const EmergencyModeBanner: React.FC<EmergencyModeBannerProps> = ({
  evaluation,
  onToggleEssential,
  onExitEmergency,
}) => {
  const [configuring, setConfiguring] = useState(false);

  const total = evaluation.essentialTasks.length;
  const done = evaluation.completedEssentials.length;
  const isMonthSaved = evaluation.stage === 5 || (total > 0 && done >= total);
  const progressPct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;

  return (
    <div
      data-testid="emergency-mode-banner"
      data-month-saved={isMonthSaved ? 'true' : 'false'}
      className={`apple-inline-banner ${isMonthSaved ? 'apple-inline-banner--success' : 'apple-inline-banner--amber'}`}
    >
      <div className="apple-inline-banner-row">
        <div className="apple-sheet-title-group" style={{ flex: 1 }}>
          <div
            className={`apple-sheet-badge-icon ${isMonthSaved ? '' : 'apple-sheet-badge-icon--amber'}`}
            style={isMonthSaved ? { background: 'color-mix(in oklab, var(--accent-green) 14%, transparent)', color: 'var(--accent-green)' } : undefined}
            aria-hidden="true"
          >
            {isMonthSaved ? <PartyPopper size={17} /> : <ShieldAlert size={17} />}
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: '0.94rem', color: 'var(--text-primary)', lineHeight: 1.25 }}>
              {isMonthSaved
                ? '¡Mes salvado! Has cumplido tus imprescindibles'
                : `Plan de Emergencia activo (${done}/${total} imprescindibles)`}
            </div>
            <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: 2, lineHeight: 1.35 }}>
              {isMonthSaved
                ? 'Puedes descansar o volver a la lista completa cuando quieras.'
                : `Mostrando solo ${total} tareas imprescindibles (las otras ${Math.max(0, evaluation.monthlyTasks.length - total)} siguen guardadas).`}
            </div>
          </div>
        </div>

        <div className="apple-inline-banner-actions">
          <button
            type="button"
            data-testid="configure-essentials-btn"
            onClick={() => setConfiguring((prev) => !prev)}
            className="apple-chip-btn"
          >
            <SlidersHorizontal size={13} />
            <span>{configuring ? 'Cerrar selección' : 'Elegir imprescindibles'}</span>
          </button>

          <button
            type="button"
            data-testid="exit-emergency-plan-btn"
            onClick={onExitEmergency}
            className="apple-chip-btn"
          >
            <X size={13} />
            <span>Ver todas</span>
          </button>
        </div>
      </div>

      {/* Barra de progreso */}
      <div
        role="progressbar"
        aria-label="Progreso del Plan de Emergencia"
        aria-valuenow={progressPct}
        aria-valuemin={0}
        aria-valuemax={100}
        style={{
          height: 6,
          width: '100%',
          borderRadius: 999,
          background: 'color-mix(in oklab, var(--text-secondary) 18%, transparent)',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            height: '100%',
            width: `${progressPct}%`,
            borderRadius: 999,
            background: isMonthSaved ? 'var(--accent-green)' : 'var(--accent-amber-bg, #b85d00)',
            transition: 'width 0.25s ease',
          }}
        />
      </div>

      {configuring && (
        <div
          style={{
            borderTop: '1px solid var(--border-subtle)',
            paddingTop: 10,
            display: 'flex',
            flexWrap: 'wrap',
            gap: 6,
          }}
        >
          {evaluation.monthlyTasks.map((t) => {
            const isSelected = evaluation.essentialTasks.some((e) => e.id === t.id);
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => onToggleEssential(t.id)}
                className={`apple-emergency-pill ${isSelected ? 'is-active' : ''}`}
                style={{ minHeight: 30, fontSize: '0.78rem', fontWeight: isSelected ? 650 : 500 }}
              >
                {isSelected && <Check size={12} />}
                <span>{t.title}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
