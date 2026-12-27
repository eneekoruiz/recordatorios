import type { TaskItem } from '../../../models/Task';
import { SoundService } from '../../../services/SoundService';
import { HapticService } from '../../../services/HapticService';
import { ConfettiService } from '../../../services/ConfettiService';
import { undoSetKeepingDataSafe } from '../../../utils/gymUndo';

interface TaskHabitCounterProps {
  task: TaskItem;
  effectiveCurrentCount: number;
  isEffectivelyDone: boolean;
  targetCount: number;
  onToggle: (id: string, forceReverse?: boolean) => void;
}

/** Lo que se hace por pasos: «3/8» suma uno al tocarlo; el − (o el clic derecho) lo quita. */
export function TaskHabitCounter({ task, effectiveCurrentCount, isEffectivelyDone, targetCount, onToggle }: TaskHabitCounterProps) {
  const name = task.title || 'hábito';
  // Si esa serie tenía peso apuntado hoy, se pregunta antes de borrarlo.
  const removeOne = () => {
    HapticService.selection();
    void undoSetKeepingDataSafe(task.id, effectiveCurrentCount, () => {
      SoundService.playUncomplete();
      onToggle(task.id, true);
    });
  };
  const addOne = () => {
    if (effectiveCurrentCount + 1 >= targetCount) {
      SoundService.playComplete();
      ConfettiService.fire({ count: 55 });
    } else {
      SoundService.playPop();
    }
    HapticService.selection();
    onToggle(task.id, false);
  };

  return (
    <div className="habit-stepper" data-done={isEffectivelyDone || undefined}>
      {effectiveCurrentCount > 0 && (
        <button type="button" className="habit-counter-minus hit-44" onClick={(e) => { e.stopPropagation(); removeOne(); }} title="Quitar una" aria-label={`Restar una repetición de «${name}»`}>
          −
        </button>
      )}
      <button
        type="button"
        className={`habit-counter hit-44${isEffectivelyDone ? ' is-done' : ''}`}
        onClick={(e) => { e.stopPropagation(); if (isEffectivelyDone) removeOne(); else addOne(); }}
        onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); removeOne(); }}
        title="Tocar para sumar una"
        aria-label={`${task.title || 'Hábito'}: ${effectiveCurrentCount} de ${task.targetCount}. Sumar una`}
      >
        {effectiveCurrentCount}<span aria-hidden="true">/</span>{task.targetCount}
      </button>
    </div>
  );
}
