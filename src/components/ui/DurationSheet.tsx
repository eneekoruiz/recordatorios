import { HapticService } from '../../services/HapticService';
import { getReservedFrequencyColor } from '../../constants/colors';
import { capitalize, plural } from '../../utils/format';
import { routinePeriodLabel, type RoutinePart } from '../../utils/routineBreakdown';
import { formatDuration, type TasksDurationSummary } from '../../utils/taskDuration';
import { FormGroup } from './FormRows';
import { FormSheet } from './FormSheet';
import { Meter } from './Meter';

interface DurationSheetProps {
  title: string;
  color?: string;
  pending: TasksDurationSummary;
  done?: TasksDurationSummary;
  /** Lo que aporta cada frecuencia, cuando se mezclan varias. */
  parts?: RoutinePart[] | null;
  pendingCount?: number;
  onStart?: () => void;
  onClose: () => void;
}

/** De dónde salen los minutos de una lista o de una sección. */
export function DurationSheet({ title, color, pending, done, parts, pendingCount, onStart, onClose }: DurationSheetProps) {
  const left = pending.activeMinutes;
  const finished = done?.activeMinutes || 0;
  const start = onStart && left > 0 && (() => { HapticService.selection(); onClose(); onStart(); });
  return (
    <FormSheet
      readOnly title={title} tint={color} cancelLabel="Cerrar" onClose={onClose}
      footer={start && <button type="button" className="btn-primary" onClick={start}>Empezar</button>}
    >
      <div className="form-group progress-card">
        <p><strong>{formatDuration(left)}</strong> por delante{pendingCount ? <span>{plural(pendingCount, 'pendiente')}</span> : null}</p>
        {finished > 0 && <><Meter share={finished / (finished + left)} color={color} /><p className="progress-note">Ya has dedicado {formatDuration(finished)}.</p></>}
        {pending.parallelTasksCount > 0 && (
          <p className="progress-note">
            {pending.parallelTasksCount === 1 ? 'Hay una cosa que va sola' : `Hay ${pending.parallelTasksCount} cosas que van solas`} durante {formatDuration(pending.parallelMinutes)} más: no te ocupa ese tiempo.
          </p>
        )}
      </div>
      {parts && parts.length > 1 && (
        <FormGroup title="Por frecuencia">
          {parts.map((part) => (
            <div key={part.periodicity} className="form-row is-stack progress-row">
              <span className="form-row-line">
                <span className="form-row-title">{capitalize(routinePeriodLabel(part.periodicity) || 'Sin frecuencia')}</span>
                <span className="form-row-value">{formatDuration(part.minutes) || '0 min'}</span>
              </span>
              <Meter share={left ? part.minutes / left : 0} color={part.periodicity === 'none' ? 'var(--ink-3)' : getReservedFrequencyColor(part.periodicity)} />
            </div>
          ))}
        </FormGroup>
      )}
    </FormSheet>
  );
}
