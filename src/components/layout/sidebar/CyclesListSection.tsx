import React from 'react';
import { Check, Plus, Trash2 } from 'lucide-react';
import { useAppStore } from '../../../store/useAppStore';
import { deleteCycleWithUndo } from '../../../utils/undoToast';
import { calculateCycleRoutineStatus } from '../../../utils/cycleRoutineStatus';
import { confirmDialog } from '../../ui/confirmDialog';
import { getCycleIcon } from '../../../constants/icons';
import { taskDropTarget } from './ListRow';
import type { CustomCycle, TaskItem } from '../../../models/Task';
import { FREQUENCY_RESERVED_COLORS } from '../../../constants/colors';

interface CyclesListSectionProps {
  globalCyclesEnabled?: boolean;
  cycles: CustomCycle[];
  cycleVisibility: Record<string, boolean>;
  isEditCyclesMode: boolean;
  setIsEditCyclesMode: (val: boolean) => void;
  currentView: string;
  onSelectView: (view: string) => void;
  toggleCycleVisibility: (id: string) => void;
  setIsCycleModalOpen: (open: boolean) => void;
  tasks: Record<string, TaskItem>;
}

const CORE_CYCLES: { id: string; name: string; daysValue: number; isPinned: boolean; icon: string; color: string }[] = [
  { id: 'cycle_day', name: 'Diario', daysValue: 1, isPinned: true, icon: 'sun', color: FREQUENCY_RESERVED_COLORS.day },
  { id: 'cycle_week', name: 'Semanal', daysValue: 7, isPinned: true, icon: 'calendar', color: FREQUENCY_RESERVED_COLORS.week },
  { id: 'cycle_month', name: 'Mensual', daysValue: 30, isPinned: true, icon: 'moon', color: FREQUENCY_RESERVED_COLORS.month },
  { id: 'cycle_year', name: 'Anual', daysValue: 365, isPinned: true, icon: 'globe', color: FREQUENCY_RESERVED_COLORS.year },
];

const isCanonicalCore = (id: string) => CORE_CYCLES.some((c) => c.id === id);
const CORE_NAMES = new Set(['diario', 'diaria', 'semanal', 'mensual', 'anual']);
const CORE_DAYS = new Set([1, 7, 30, 365]);

const getCycleColor = (cycle: CustomCycle): string => {
  if (cycle.id === 'cycle_day') return FREQUENCY_RESERVED_COLORS.day;
  if (cycle.id === 'cycle_week') return FREQUENCY_RESERVED_COLORS.week;
  if (cycle.id === 'cycle_month') return FREQUENCY_RESERVED_COLORS.month;
  if (cycle.id === 'cycle_year') return FREQUENCY_RESERVED_COLORS.year;
  return (cycle as any).color || FREQUENCY_RESERVED_COLORS.day;
};

export const CyclesListSection: React.FC<CyclesListSectionProps> = ({
  cycles,
  cycleVisibility,
  isEditCyclesMode,
  setIsEditCyclesMode,
  currentView,
  onSelectView,
  toggleCycleVisibility,
  setIsCycleModalOpen,
  tasks
}) => {
  const { allCycles, duplicateCycleIdsKey } = React.useMemo(() => {
    const byId = new Map<string, CustomCycle>(CORE_CYCLES.map((c) => [c.id, { ...c } as CustomCycle]));
    const duplicates: string[] = [];
    for (const c of cycles || []) {
      if (!c?.id || c.deleted_at) continue;
      if (isCanonicalCore(c.id)) byId.set(c.id, { ...byId.get(c.id), ...c, color: getCycleColor(c), isPinned: c.isPinned ?? true });
      // Una copia de Diario, Semanal, Mensual o Anual con otro id sobra: se une a la buena.
      else if (CORE_NAMES.has((c.name || '').trim().toLowerCase()) || CORE_DAYS.has(Number(c.daysValue))) duplicates.push(c.id);
      else byId.set(c.id, { ...c, isPinned: c.isPinned ?? true });
    }
    return {
      allCycles: [...byId.values()].sort((x, y) => (x.daysValue || 0) - (y.daysValue || 0)),
      duplicateCycleIdsKey: duplicates.join(','),
    };
  }, [cycles]);
  const listSections = useAppStore(state => state.listSections);
  const lists = useAppStore(state => state.lists);
  const deleteCycle = useAppStore(state => state.deleteCycle);

  React.useEffect(() => {
    if (!duplicateCycleIdsKey) return;
    const ids = duplicateCycleIdsKey.split(',');
    useAppStore.setState(state => {
      const nextCycles = state.cycles.filter(c => !ids.includes(c.id));
      const updatedTasks = { ...state.tasks };
      let tasksChanged = false;
      Object.entries(updatedTasks).forEach(([taskId, task]) => {
        if (task.cycle_id && ids.includes(task.cycle_id)) {
          const oldCycle = state.cycles.find(c => c.id === task.cycle_id);
          const norm = (oldCycle?.name || '').trim().toLowerCase();
          const days = Number(oldCycle?.daysValue);
          let canonical = 'cycle_day';
          if (norm === 'semanal' || days === 7) canonical = 'cycle_week';
          else if (norm === 'mensual' || days === 30) canonical = 'cycle_month';
          else if (norm === 'anual' || days === 365) canonical = 'cycle_year';

          updatedTasks[taskId] = { ...task, cycle_id: canonical, _is_dirty: true };
          tasksChanged = true;
        }
      });
      return {
        cycles: nextCycles,
        tasks: tasksChanged ? updatedTasks : state.tasks
      };
    });
  }, [duplicateCycleIdsKey]);

  // Quien empezó eligiendo sus listas ve una frecuencia cuando algo la usa, no cuatro filas a cero.
  const hideUnused = useAppStore(state => state.accountSetup === 'chosen');
  const usedCycleIds = React.useMemo(() => new Set(Object.values(tasks || {}).filter(t => !t.deleted_at && t.cycle_id).map(t => t.cycle_id)), [tasks]);

  const progress = React.useMemo(() => new Map(allCycles.map((cycle) => {
    const { ownTotal, ownCompleted } = calculateCycleRoutineStatus({ tasks, cycles: allCycles, listSections, lists, currentCycle: cycle, cycleRoutineMode: 'only_section' });
    return [cycle.id, { total: ownTotal, done: ownCompleted }];
  })), [allCycles, tasks, listSections, lists]);

  const isCycleVisible = (c: CustomCycle) => {
    if (cycleVisibility[c.id] === false) return false;
    if (hideUnused && isCanonicalCore(c.id) && !usedCycleIds.has(c.id)) return false;
    if (['cycle_day', 'cycle_week', 'cycle_month', 'cycle_year'].includes(c.id)) return true;
    return c.isPinned !== false;
  };

  const visibleCycles = allCycles.filter(c => isCycleVisible(c) || isEditCyclesMode);

  if (!visibleCycles.length) return null;

  const remove = async (cycle: CustomCycle) => {
    const ok = await confirmDialog({
      title: 'Eliminar frecuencia',
      message: `Se eliminará «${cycle.name}». Sus recordatorios se quedan, sin repetirse.`,
      confirmText: 'Eliminar',
      tone: 'danger',
    });
    if (!ok) return;
    deleteCycleWithUndo({
      getCycleName: () => cycle.name,
      getTaskIds: () => Object.values(useAppStore.getState().tasks).filter((t) => t.cycle_id === cycle.id && !t.deleted_at).map((t) => t.id),
      remove: () => deleteCycle(cycle.id),
      restore: () => useAppStore.getState().restoreCycle(cycle.id),
      relink: (id) => useAppStore.getState().updateTask(id, { cycle_id: cycle.id }),
    });
    if (currentView === cycle.id) onSelectView('smart_today');
  };

  return (
    <section className="home-section" aria-labelledby="home-cycles">
      <div className="home-heading">
        <h2 id="home-cycles">Frecuencia</h2>
        <button type="button" className="home-text-btn" aria-label={isEditCyclesMode ? 'Hecho' : 'Editar frecuencias'} onClick={() => setIsEditCyclesMode(!isEditCyclesMode)}>{isEditCyclesMode ? 'Hecho' : 'Editar'}</button>
        <button type="button" className="home-add" title="Nueva Frecuencia" aria-label="Nueva frecuencia" onClick={() => setIsCycleModalOpen(true)}><Plus size={18} strokeWidth={2.4} /></button>
      </div>
      <div className="cycle-tiles">
        {visibleCycles.map((cycle) => {
          const isVisible = cycleVisibility[cycle.id] !== false;
          const Icon = getCycleIcon(cycle.icon);
          const { total, done } = progress.get(cycle.id)!;
          const complete = total > 0 && done === total;
          const active = !isEditCyclesMode && currentView === cycle.id;
          return (
            <div
              key={cycle.id} className={`ios-list-item cycle-tile${active ? ' active' : ''}`} data-view-id={cycle.id} data-testid={`cycle-item-${cycle.id}`}
              data-hidden={isEditCyclesMode && !isVisible ? '' : undefined} style={{ '--tint': getCycleColor(cycle) } as React.CSSProperties} {...taskDropTarget('cycle', cycle.id)}
            >
              <button type="button" className="cycle-tile-main" aria-current={active ? 'page' : undefined} aria-pressed={isEditCyclesMode ? isVisible : undefined}
                onClick={() => (isEditCyclesMode ? toggleCycleVisibility(cycle.id) : onSelectView(cycle.id))}>
                {/* El anillo se llena con lo hecho este día, esta semana, este mes… */}
                <span className="cycle-ring" aria-hidden="true">
                  <svg viewBox="0 0 40 40">
                    <circle cx="20" cy="20" r="17.5" />
                    {done > 0 && <circle className="cycle-ring-fill" cx="20" cy="20" r="17.5" pathLength={100} strokeDasharray={`${(done / total) * 100} 100`} />}
                  </svg>
                  {complete ? <Check size={17} strokeWidth={3} /> : <Icon size={17} strokeWidth={2.2} />}
                </span>
                <span className="cycle-tile-text">
                  <span className="title">{cycle.name}</span>
                  <small>{isEditCyclesMode ? (isVisible ? 'Se ve' : 'Oculta') : total === 0 ? 'Vacía' : complete ? 'Todo hecho' : done === 0 ? `${total} por hacer` : `${done} de ${total}`}</small>
                </span>
              </button>
              {isEditCyclesMode && !isCanonicalCore(cycle.id) && (
                <button type="button" className="row-icon-btn is-danger" title="Eliminar frecuencia personalizada" aria-label={`Eliminar «${cycle.name}»`} onClick={() => { void remove(cycle); }}><Trash2 size={17} /></button>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
};
