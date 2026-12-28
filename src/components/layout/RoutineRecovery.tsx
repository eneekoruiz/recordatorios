import { useRef, useState } from 'react';
import { ChartNoAxesColumn, List, MoreHorizontal, Play, SkipForward } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { useNavigation } from '../../hooks/useNavigation';
import { buildRoutineRecovery, type RoutineRecoveryGroup } from '../../utils/routineRecovery';
import { showUndoToast } from '../../utils/undoToast';
import { formatDuration } from '../../utils/taskDuration';
import { FormGroup, RowLabel } from '../ui/FormRows';
import { MenuItem, MenuSurface } from '../ui/MenuSurface';

interface RoutineRecoveryProps {
  groups: RoutineRecoveryGroup[];
  /** Abre la tarea en modo foco (empezar ya). */
  onStartTask?: (taskId: string) => void;
  /** Alternativa sin modo foco: abre el editor de la tarea. */
  onOpenTask?: (taskId: string) => void;
  onSelectView?: (view: string) => void;
}

// En móvil, una sugerencia basta para dar un siguiente paso sin tapar las tareas de hoy.
const visibleCount = () => (typeof window !== 'undefined' && window.innerWidth <= 560 ? 1 : 2);
const pastPeriod = (group: RoutineRecoveryGroup) => group.frequency === 'week' ? 'la semana pasada' : 'el mes pasado';
const dateValue = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

/** «Para retomar»: tocar una fila empieza la tarea más breve de esa sección; lo demás, en su menú. El texto describe el dato, no a la persona. */
export function RoutineRecovery({ groups, onStartTask, onOpenTask, onSelectView }: RoutineRecoveryProps) {
  const [expanded, setExpanded] = useState(false);
  if (!groups.length) return null;
  const limit = visibleCount();
  const visible = expanded ? groups : groups.slice(0, limit);

  const omit = (group: RoutineRecoveryGroup) => {
    // Relee los datos vivos: no omite una tarea marcada desde que se pintó.
    const state = useAppStore.getState();
    const live = buildRoutineRecovery(Object.values(state.tasks), state.cycles, state.listSections, state.lists);
    const selected = live.find(item => item.id === group.id);
    if (!selected) return;
    const ids = selected.tasks.map(task => task.id);
    for (const id of ids) state.skipTask(id, false, group.periodStart);
    showUndoToast(`${group.label}: ${pastPeriod(group)} omitida`, () => {
      const latest = useAppStore.getState();
      for (const id of ids) latest.skipTask(id, true, group.periodStart);
    });
  };

  const start = (group: RoutineRecoveryGroup) => {
    if (onStartTask) onStartTask(group.candidate.id);
    else if (onOpenTask) onOpenTask(group.candidate.id);
    else onSelectView?.(`list_${group.listId}`);
  };

  const showHistory = (group: RoutineRecoveryGroup) => {
    useNavigation.getState().setRoutineAnalyticsFocus({
      frequency: group.frequency,
      reference: dateValue(group.periodStart),
      groupId: JSON.stringify([group.listId, group.sectionId || null]),
    });
    onSelectView?.('ANALYTICS');
  };

  return (
    <div className="recovery" data-testid="routine-recovery">
      <FormGroup
        title="Para retomar"
        action={groups.length > limit && <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? 'Menos' : `${groups.length - limit} más`}</button>}
      >
        {visible.map((group) => (
          <RecoveryRow key={group.id} group={group} onStart={() => start(group)} onOmit={() => omit(group)} onOpen={onSelectView && (() => onSelectView(`list_${group.listId}`))} onHistory={onSelectView && (() => showHistory(group))} />
        ))}
      </FormGroup>
    </div>
  );
}

function RecoveryRow({ group, onStart, onOmit, onOpen, onHistory }: { group: RoutineRecoveryGroup; onStart: () => void; onOmit: () => void; onOpen?: () => void; onHistory?: () => void }) {
  const [menu, setMenu] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const phone = useMediaQuery('(max-width: 768px)');
  const pick = (action: () => void) => () => { setMenu(false); action(); };
  const { title, duration = 0 } = group.candidate;
  // El nombre de la sección basta (la lista solo si no hay sección); el número exacto va en el nombre accesible.
  const place = group.label.split(' · ').pop() || group.label;
  return (
    <div className="form-row" data-testid="recovery-group" data-frequency={group.frequency} data-list-id={group.listId} data-section-id={group.sectionId}>
      <button
        type="button" className="recovery-start" onClick={onStart}
        aria-label={`Empezar por «${title}»${duration ? `, ${formatDuration(duration)}` : ''}. ${group.label}: ${group.tasks.length} sin marcar ${pastPeriod(group)}`}
      >
        <RowLabel icon={<Play fill="currentColor" />} iconColor="var(--tint)" title={title} sub={`${place}, ${group.frequency === 'week' ? 'de la semana pasada' : 'del mes pasado'}${duration ? ` · ${formatDuration(duration)}` : ''}`} />
      </button>
      <button ref={anchor} type="button" className="form-row-icon-btn" aria-haspopup="dialog" aria-expanded={menu} aria-label={`Más opciones para ${group.label}`} onClick={() => setMenu(!menu)}>
        <MoreHorizontal size={19} aria-hidden="true" />
      </button>
      <MenuSurface open={menu} onClose={() => setMenu(false)} asSheet={phone} anchorRef={anchor} width={250} label={group.label} title={place}>
        {onOpen && <MenuItem icon={List} onClick={pick(onOpen)}>Ir a la sección</MenuItem>}
        {onHistory && <MenuItem icon={ChartNoAxesColumn} onClick={pick(onHistory)}>Ver historial</MenuItem>}
        <MenuItem icon={SkipForward} onClick={pick(onOmit)}>Omitir {pastPeriod(group)}</MenuItem>
      </MenuSurface>
    </div>
  );
}
