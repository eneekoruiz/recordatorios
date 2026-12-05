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
      style={{
        margin: '8px 0 14px',
        padding: '12px 14px',
        borderRadius: 14,
        background: isMonthSaved
          ? 'color-mix(in srgb, #34c759 12%, var(--bg-card))'
          : 'color-mix(in srgb, #ff9500 12%, var(--bg-card))',
        border: `1px solid ${isMonthSaved ? 'rgba(52, 199, 89, 0.35)' : 'rgba(255, 149, 0, 0.38)'}`,
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: 1 }}>
          <div
            style={{
              width: 34,
              height: 34,
              borderRadius: 10,
              background: isMonthSaved ? '#34c759' : '#ff9500',
              color: '#ffffff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            {isMonthSaved ? <PartyPopper size={18} /> : <ShieldAlert size={18} />}
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 750, fontSize: '0.94rem', color: 'var(--text-primary)' }}>
              {isMonthSaved
                ? '¡Mes salvado! Has cumplido tus imprescindibles'
                : `Plan de Emergencia activo (${done}/${total} imprescindibles)`}
            </div>
            <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: 2 }}>
              {isMonthSaved
                ? 'Puedes descansar tranquilo o salir del modo emergencia cuando quieras.'
                : `Mostrando solo ${total} tareas mínimas esenciales (las otras ${Math.max(0, evaluation.monthlyTasks.length - total)} siguen guardadas).`}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <button
            type="button"
            data-testid="configure-essentials-btn"
            onClick={() => setConfiguring((prev) => !prev)}
            style={{
              minHeight: 34,
              padding: '5px 10px',
              borderRadius: 9,
              border: '1px solid var(--border-subtle)',
              background: 'var(--bg-surface)',
              color: 'var(--text-primary)',
              fontSize: '0.78rem',
              fontWeight: 650,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              cursor: 'pointer',
            }}
          >
            <SlidersHorizontal size={13} />
            <span>{configuring ? 'Cerrar selección' : 'Elegir imprescindibles'}</span>
          </button>

          <button
            type="button"
            data-testid="exit-emergency-plan-btn"
            onClick={onExitEmergency}
            style={{
              minHeight: 34,
              padding: '5px 10px',
              borderRadius: 9,
              border: 'none',
              background: 'var(--bg-elevated, rgba(142,142,147,0.16))',
              color: 'var(--text-primary)',
              fontSize: '0.78rem',
              fontWeight: 650,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              cursor: 'pointer',
            }}
          >
            <X size={13} />
            <span>Ver todas</span>
          </button>
        </div>
      </div>

      {/* Barra de progreso */}
      <div
        style={{
          height: 6,
          width: '100%',
          borderRadius: 999,
          background: 'rgba(142, 142, 147, 0.2)',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            height: '100%',
            width: `${progressPct}%`,
            borderRadius: 999,
            background: isMonthSaved ? '#34c759' : '#ff9500',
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
                style={{
                  padding: '5px 10px',
                  borderRadius: 999,
                  border: `1px solid ${isSelected ? '#ff9500' : 'var(--border-subtle)'}`,
                  background: isSelected ? 'rgba(255, 149, 0, 0.16)' : 'var(--bg-surface)',
                  color: 'var(--text-primary)',
                  fontSize: '0.78rem',
                  fontWeight: isSelected ? 700 : 500,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  cursor: 'pointer',
                }}
              >
                {isSelected && <Check size={12} color="#ff9500" />}
                <span>{t.title}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
