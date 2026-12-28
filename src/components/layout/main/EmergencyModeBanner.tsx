import { useState } from 'react';
import { HapticService } from '../../../services/HapticService';
import type { EmergencyEvaluation } from '../../../utils/emergencyPlan';
import { plural } from '../../../utils/format';
import { Chips } from '../../ui/FormRows';
import { Meter } from '../../ui/Meter';

interface EmergencyModeBannerProps {
  evaluation: EmergencyEvaluation;
  onToggleEssential: (taskId: string) => void;
  onExitEmergency: () => void;
}

/** Plan de emergencia en marcha: cuántas imprescindibles van y cómo volver a la lista entera. */
export function EmergencyModeBanner({ evaluation, onToggleEssential, onExitEmergency }: EmergencyModeBannerProps) {
  const [choosing, setChoosing] = useState(false);
  const total = evaluation.essentialTasks.length;
  const done = evaluation.completedEssentials.length;
  const others = evaluation.monthlyTasks.length - total;
  const saved = evaluation.stage === 5 || (total > 0 && done >= total);
  return (
    <section className="list-progress" data-testid="emergency-mode-banner" data-month-saved={saved} aria-label="Plan de emergencia">
      {saved
        ? <p><strong>Mes salvado</strong> Lo imprescindible ya está hecho.</p>
        : <p><strong>{done} de {total}</strong> imprescindibles{others > 0 && <span>{others === 1 ? 'La otra espera' : `Las otras ${others} esperan`}</span>}</p>}
      <Meter share={total ? done / total : 0} color={saved ? 'var(--green)' : undefined} />
      {choosing && (
        <Chips
          label="Tareas imprescindibles"
          options={evaluation.monthlyTasks.map((t) => ({ value: t.id, label: t.title }))}
          selected={evaluation.essentialTasks.map((t) => t.id)}
          onToggle={(id) => onToggleEssential(id)}
        />
      )}
      <div className="list-progress-actions">
        <button type="button" data-testid="configure-essentials-btn" aria-expanded={choosing} onClick={() => { HapticService.selection(); setChoosing(!choosing); }}>{choosing ? 'Listo' : 'Elegir cuáles'}</button>
        <button type="button" data-testid="exit-emergency-plan-btn" onClick={onExitEmergency}>Ver {others > 0 ? plural(evaluation.monthlyTasks.length, 'tarea') : 'todas'}</button>
      </div>
    </section>
  );
}
