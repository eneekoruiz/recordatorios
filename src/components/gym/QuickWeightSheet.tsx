import { useState } from 'react';
import type { TaskItem } from '../../models/Task';
import { HapticService } from '../../services/HapticService';
import { suggestLoad } from '../../utils/gymProgression';
import { taskName } from '../../utils/taskName';
import { getLastSessionWeightAndReps } from '../../utils/weightHistory';
import { FormSheet } from '../ui/FormSheet';
import { Stepper } from '../ui/Stepper';

interface QuickWeightSheetProps {
  task: TaskItem;
  tint?: string;
  onConfirm: (weightKg: number, reps?: number) => void;
  onSkip: () => void;
  onClose: () => void;
}

/** Al marcar una serie: con cuánto peso y cuántas repeticiones. Propone lo de la última vez; sin historial, nada. */
export function QuickWeightSheet({ task, tint, onConfirm, onSkip, onClose }: QuickWeightSheetProps) {
  const set = (task.currentCount || 0) + 1;
  const last = getLastSessionWeightAndReps(task, set) ?? task.weightLogs?.at(-1);
  const tip = suggestLoad(task);
  const [kilos, setKilos] = useState(last?.weightKg ?? tip.weightKg);
  const [reps, setReps] = useState(last?.reps ?? tip.reps);
  const save = () => {
    if (!kilos) return;
    HapticService.notification('success');
    onConfirm(kilos, reps || undefined);
  };
  return (
    <FormSheet
      title={taskName(task)} tint={tint} onClose={onClose}
      footer={(
        <div className="sheet-actions">
          <button type="submit" form="quick-weight" className="btn-primary" disabled={!kilos}>Guardar</button>
          <button type="button" className="btn-quiet" onClick={onSkip}>Completar sin apuntar el peso</button>
        </div>
      )}
    >
      <form id="quick-weight" className="quick-weight" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <p>{(task.targetCount || 1) > 1 ? `Serie ${Math.min(set, task.targetCount!)} de ${task.targetCount}. ` : ''}{tip.reason}</p>
        <Stepper label="Kilos" value={kilos} onChange={setKilos} step={2.5} />
        <Stepper label="Repeticiones" value={reps} onChange={setReps} min={1} max={999} />
      </form>
    </FormSheet>
  );
}
