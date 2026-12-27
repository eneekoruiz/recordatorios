import { useMemo, useState, type ReactNode } from 'react';
import { useAppStore } from '../../../store/useAppStore';
import { useTemporalNavigationStore } from '../../../store/useTemporalNavigationStore';
import { RoutineDiagnosticModal } from './RoutineDiagnosticModal';
import { calculateCycleRoutineStatus } from '../../../utils/cycleRoutineStatus';
import { HapticService } from '../../../services/HapticService';
import type { CustomCycle } from '../../../models/Task';

interface CycleStatusLineProps {
  currentCycle: CustomCycle;
  cycleRoutineMode: 'only_section' | 'full_routine';
  viewColor: string;
  isMobile?: boolean;
  /** Duración de la vista: va detrás del progreso, en la misma línea. */
  durationNode?: ReactNode;
}

/** «3 de 8 hechas · 25 min» bajo el título de una frecuencia. Tocar el progreso enseña el detalle. */
export function CycleStatusLine({ currentCycle, cycleRoutineMode, viewColor, isMobile = false, durationNode }: CycleStatusLineProps) {
  const [detailOpen, setDetailOpen] = useState(false);
  const tasks = useAppStore((state) => state.tasks);
  const cycles = useAppStore((state) => state.cycles);
  const listSections = useAppStore((state) => state.listSections);
  const lists = useAppStore((state) => state.lists);
  const temporalDate = useTemporalNavigationStore((state) => state.temporalDate);
  const referenceDate = useMemo(() => (temporalDate ? new Date(temporalDate) : new Date()), [temporalDate]);
  const status = useMemo(
    () => calculateCycleRoutineStatus({ tasks, cycles, listSections, lists, currentCycle, cycleRoutineMode, referenceDate }),
    [tasks, cycles, listSections, lists, currentCycle, cycleRoutineMode, referenceDate],
  );

  const progress = status.statusState === 'all_done' ? 'Todo al día' : `${status.totalCompleted} de ${status.totalGoal} hechas`;
  const exception = status.statusState === 'own_done_accumulated_pending' || status.statusState === 'accumulated_done_own_pending';
  return (
    <div className="page-sub cycle-strip-meta">
      {status.totalGoal > 0 && (
        <button
          type="button"
          data-testid="cycle-status-pill-btn"
          className={`page-sub-btn${status.isAllDone ? ' is-done' : ''}`}
          onClick={() => { HapticService.selection(); setDetailOpen(true); }}
          title="Ver el detalle de la rutina"
          aria-label={`${progress}. Ver el detalle de la rutina`}
          aria-description={status.headline}
        >
          <span data-testid="cycle-status-badge">{progress}</span>
        </button>
      )}
      {durationNode}
      {exception && <span data-testid="cycle-status-headline">{status.headline}</span>}
      <RoutineDiagnosticModal
        isOpen={detailOpen}
        onClose={() => setDetailOpen(false)}
        status={status}
        currentCycle={currentCycle}
        cycleRoutineMode={cycleRoutineMode}
        viewColor={viewColor}
        referenceDate={referenceDate}
        isMobile={isMobile}
      />
    </div>
  );
}
