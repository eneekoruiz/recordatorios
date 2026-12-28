import { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { HapticService } from '../../services/HapticService';
import type { GymRoutineSplit } from '../../utils/gymExercises';
import { FormGroup, RowLabel } from '../ui/FormRows';
import { GymRoutineDetailSheet } from './GymRoutineDetailSheet';
import { GYM_SPLIT_ORDER, getGymSplitDaysLabel, getGymSplitTagline, getGymSplitTitle } from './gymRoutineData';
import './gym-routines.css';

interface GymOtherRoutinesSectionProps {
  listId: string;
  currentSplit: GymRoutineSplit;
  onSwitchSplit: (newSplit: GymRoutineSplit) => void;
  onEditTask: (taskId: string) => void;
}

/** Al pie del gimnasio: las rutinas que no se usan. Cada una se abre completa y, desde ahí, se puede activar. */
export function GymOtherRoutinesSection({ listId, currentSplit, onSwitchSplit, onEditTask }: GymOtherRoutinesSectionProps) {
  const [openSplit, setOpenSplit] = useState<GymRoutineSplit | null>(null);
  const otherSplits = GYM_SPLIT_ORDER.filter(split => split !== currentSplit);
  if (otherSplits.length === 0) return null;

  return (
    <div className="gym-other" data-testid="gym-other-routines">
      <FormGroup title="Otras rutinas" note="Ábrela para ver sus días y ejercicios antes de usarla.">
        {otherSplits.map((split) => (
          <button key={split} type="button" className="form-row gym-other-row" data-testid={`gym-other-row-${split}`} onClick={() => { HapticService.selection(); setOpenSplit(split); }}>
            <RowLabel title={getGymSplitTitle(split)} sub={getGymSplitTagline(split)} />
            <span className="form-row-value">{getGymSplitDaysLabel(split)}</span>
            <ChevronRight size={17} className="form-row-chevron" aria-hidden="true" />
          </button>
        ))}
      </FormGroup>
      <GymRoutineDetailSheet
        split={openSplit}
        listId={listId}
        currentSplit={currentSplit}
        onClose={() => setOpenSplit(null)}
        onActivate={onSwitchSplit}
        onEditTask={onEditTask}
      />
    </div>
  );
}
