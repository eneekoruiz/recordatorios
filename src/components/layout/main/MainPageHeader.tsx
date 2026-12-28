import { useState, type ReactNode } from 'react';
import { Check, ChevronDown, ChevronRight, Folder, House, Inbox, Layers, Plus, ShieldAlert, Sparkles, Star, Trash2, X } from 'lucide-react';
import { AnimatePresence } from 'framer-motion';
import { DurationSheet } from '../../ui/DurationSheet';
import { AppleSegmentedControl } from '../../ui/AppleSegmentedControl';
import { confirmDialog } from '../../ui/confirmDialog';
import { HapticService } from '../../../services/HapticService';
import { isCaducidadesList, isGoalsList, isGymList, isLifeLibraryList, isLimpiezaList, isQueHeHechoList, isShoppingList } from '../../../utils/specialLists';
import { GYM_SPLITS_CONFIG, type GymRoutineSplit } from '../../../utils/gymExercises';
import { useAppStore } from '../../../store/useAppStore';
import { deleteCycleWithUndo } from '../../../utils/undoToast';
import type { TaskItem, CustomCycle, CustomList, TaskSortMode } from '../../../models/Task';
import { formatSummaryDuration, type TasksDurationSummary } from '../../../utils/taskDuration';
import { formatEuro, formatLongDate } from '../../../utils/format';
import { onTint } from '../../../utils/tint';
import type { RoutinePart } from '../../../utils/routineBreakdown';
import { getAutoListIcon } from '../../../constants/icons';
import { ApplePeriodNavigator } from './ApplePeriodNavigator';
import { CycleStatusLine } from './CycleStatusLine';

export interface CycleBreakdownInfo {
  ownCount: number;
  accumulatedCount: number;
  ownDurationMinutes: number;
  accumulatedDurationMinutes: number;
  details?: { cycleId: string; cycleName: string; count: number; durationMinutes: number; color?: string }[];
}

interface MainPageHeaderProps {
  isMobile?: boolean;
  onBackToSidebar?: () => void;
  currentList?: CustomList;
  viewColor: string;
  CycleIcon: any;
  SmartIcon: any;
  isEditingCycle: boolean;
  currentCycle: CustomCycle | null | undefined;
  cycleEditName: string;
  setCycleEditName: (name: string) => void;
  updateCycle: (id: string, updates: any) => void;
  setIsEditingCycle: (editing: boolean) => void;
  getTitle: () => string;
  currentView: string;
  totalCost: number;
  completedCost?: number;
  totalDuration?: TasksDurationSummary;
  completedDuration?: TasksDurationSummary;
  activeVisibleCount: number;
  completedVisibleCount: number;
  cycleBreakdown?: CycleBreakdownInfo;
  /** Sin desglose por frecuencia: lo pendiente repartido en puntuales y frecuencias. */
  mixParts?: RoutinePart[] | null;
  setConfirmProps: (props: any) => void;
  setIsConfirmOpen: (open: boolean) => void;
  deleteCycle: (id: string) => void;
  sortBy: TaskSortMode;
  setSortBy: (sortBy: TaskSortMode) => void;
  /** Orden por defecto de esta vista: si es el activo, no se muestra ningún aviso de orden. */
  defaultSortBy?: TaskSortMode;
  lifeLogViewMode: 'people' | 'timeline';
  setLifeLogViewMode: (mode: 'people' | 'timeline') => void;
  handleOpenMonthlySummary: () => void;
  allTasksArray: TaskItem[];
  extractPeopleFromText: (text: string) => string[];
  selectedPersonFilter: string | null;
  setSelectedPersonFilter: (person: string | null) => void;
  flashbackMemories: TaskItem[];
  onEditTask?: (id: string) => void;
  caducidadesStats: any;
  onStartSequence?: () => void;
  cycleRoutineMode?: 'only_section' | 'full_routine';
  onToggleCycleRoutineMode?: (mode: 'only_section' | 'full_routine') => void;
  cycleViewLayout?: 'sections' | 'mixed';
  gymViewMode?: 'days' | 'muscle_groups';
  onToggleGymViewMode?: (mode: 'days' | 'muscle_groups') => void;
  supportsEmergencyMode?: boolean;
  isEmergencyModeActive?: boolean;
  onToggleEmergencyMode?: () => void;
  onToggleCycleViewLayout?: (layout?: 'sections' | 'mixed') => void;
  /** Por estancias: separar Diarias / Semanales / Mensuales dentro de cada estancia. */
  roomFreqSplit?: boolean;
  onToggleRoomFreqSplit?: () => void;
  onNavigateView?: (view: string) => void;
  onOpenGymRoutineModal?: () => void;
}

const SORT_LABEL: Partial<Record<TaskSortMode, string>> = {
  dueDate: 'Por fecha', priority: 'Por prioridad', title: 'De la A a la Z', title_desc: 'De la Z a la A', routine: 'Orden de limpieza', createdAt: 'Por fecha de creación',
};
const BASE_CYCLES = ['cycle_day', 'cycle_week', 'cycle_month', 'cycle_year'];
/** Qué trae de más «Rutina completa» en cada frecuencia. */
const INCLUDED: Record<string, string> = { cycle_week: 'las diarias', cycle_month: 'las semanales y diarias', cycle_year: 'las mensuales, semanales y diarias' };

/** Cómo se cuenta lo que hay en cada tipo de lista: «8 pendientes», «7 por comprar», «12 ejercicios». */
function countWord(view: string, list: CustomList | undefined, count: number): string {
  const many = count !== 1;
  if (isShoppingList(view, list)) return 'por comprar';
  if (isGymList(view, list)) return many ? 'ejercicios' : 'ejercicio';
  if (isQueHeHechoList(view, list)) return many ? 'recuerdos' : 'recuerdo';
  if (list && isGoalsList(list.id, list)) return many ? 'propósitos' : 'propósito';
  if (isLifeLibraryList(view, list)) return many ? 'títulos' : 'título';
  if (view === 'smart_completed') return many ? 'hechos' : 'hecho';
  return many ? 'pendientes' : 'pendiente';
}

export function MainPageHeader({
  isMobile = false,
  onBackToSidebar,
  onNavigateView,
  currentList,
  viewColor,
  CycleIcon,
  SmartIcon,
  isEditingCycle,
  currentCycle,
  cycleEditName,
  setCycleEditName,
  updateCycle,
  setIsEditingCycle,
  getTitle,
  currentView,
  totalCost,
  completedCost = 0,
  totalDuration,
  completedDuration,
  activeVisibleCount,
  completedVisibleCount,
  cycleBreakdown,
  mixParts,
  setConfirmProps,
  setIsConfirmOpen,
  deleteCycle,
  sortBy,
  setSortBy,
  defaultSortBy = 'manual',
  lifeLogViewMode,
  setLifeLogViewMode,
  handleOpenMonthlySummary,
  allTasksArray,
  extractPeopleFromText,
  selectedPersonFilter,
  setSelectedPersonFilter,
  flashbackMemories,
  onEditTask,
  caducidadesStats,
  onStartSequence,
  cycleRoutineMode = 'only_section',
  onToggleCycleRoutineMode,
  cycleViewLayout = 'sections',
  onToggleCycleViewLayout,
  gymViewMode = 'days',
  onToggleGymViewMode,
  supportsEmergencyMode = false,
  isEmergencyModeActive = false,
  onToggleEmergencyMode,
  roomFreqSplit = false,
  onToggleRoomFreqSplit,
  onOpenGymRoutineModal,
}: MainPageHeaderProps) {
  const updateList = useAppStore((state) => state.updateList);
  const [listEditName, setListEditName] = useState<string | null>(null);
  const [isDurationCardOpen, setIsDurationCardOpen] = useState(false);

  const title = getTitle();
  const isTrash = currentView === 'TRASH';
  const isCleaning = isLimpiezaList(currentView, currentList);
  const isExpiries = isCaducidadesList(currentView, currentList);
  const isJournal = isQueHeHechoList(currentView, currentList);
  const isGym = isGymList(currentView, currentList);
  const canRename = Boolean(currentList && !currentList.isFolder);

  // El icono de la lista, en su color: el mismo que se ve en la portada.
  const Icon = CycleIcon ?? SmartIcon ?? (isTrash ? Trash2 : currentView === 'list_inbox' || !currentList ? Inbox : currentList.isFolder ? Folder : getAutoListIcon(currentList.icon, currentList.name));

  const minutes = totalDuration?.activeMinutes ?? 0;
  const canOpenDuration = Boolean((cycleBreakdown?.details?.length ?? 0) > 1 || (mixParts && mixParts.length > 1));
  const durationNode = minutes > 0 && !isExpiries && !isShoppingList(currentView, currentList) ? (
    canOpenDuration ? (
      <button type="button" className="page-sub-btn section-head-duration" onClick={() => { HapticService.selection(); setIsDurationCardOpen(true); }} title="Ver en qué se va el tiempo" aria-label={`${formatSummaryDuration(minutes)}. Ver desglose de tiempo`}>
        {formatSummaryDuration(minutes)}
      </button>
    ) : <span className="section-head-duration">{formatSummaryDuration(minutes)}</span>
  ) : null;

  const renameInput = (value: string, change: (v: string) => void, commit: () => void) => (
    <input
      type="text" className="view-title-input" aria-label="Nombre" value={value} autoFocus
      onChange={(e) => change(e.target.value)} onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') { setListEditName(null); setIsEditingCycle(false); }
      }}
    />
  );
  const startRename = () => {
    if (!canRename || !currentList) return;
    HapticService.selection();
    setListEditName(currentList.name);
  };

  const deletedCount = isTrash ? allTasksArray.filter((t) => t.deleted_at).length : 0;
  const parts: ReactNode[] = [];
  if (isTrash) {
    parts.push(<span key="trash">{deletedCount === 0 ? 'No hay nada borrado' : `${deletedCount} ${deletedCount === 1 ? 'borrado' : 'borrados'}`}</span>, deletedCount > 0 && <span key="keep">se eliminan a los 30 días</span>);
  } else if (isExpiries && caducidadesStats) {
    const { cards, subs, subCosts, critical } = caducidadesStats;
    parts.push(
      cards > 0 && <span key="cards">{cards} {cards === 1 ? 'tarjeta' : 'tarjetas'}</span>,
      subs > 0 && <span key="subs">{subs} {subs === 1 ? 'suscripción' : 'suscripciones'}</span>,
      subCosts?.count > 0 && <span key="cost" className="cad-summary-cost">{subCosts.formattedMonthly} al mes</span>,
      critical > 0 && <span key="critical" className="is-overdue">{critical} por vencer</span>,
    );
  } else {
    if (currentView === 'smart_today') parts.push(<span key="date" className="page-date">{formatLongDate(new Date())}</span>);
    if (activeVisibleCount > 0) {
      parts.push(<span key="count"><span className="apple-large-counter">{activeVisibleCount}</span> {countWord(currentView, currentList, activeVisibleCount)}</span>);
    } else if (completedVisibleCount > 0) parts.push(<span key="count">Todo hecho</span>);
    parts.push(durationNode && <span key="duration">{durationNode}</span>);
    if (totalCost > 0) {
      // Con presupuesto, lo ya gastado se ve en su tarjeta.
      const paid = completedCost > 0 && !currentList?.monthlyBudget;
      parts.push(<span key="price" title={paid ? `Ya pagado: ${formatEuro(completedCost)}` : undefined}>{formatEuro(totalCost)}{paid && ` de ${formatEuro(totalCost + completedCost)}`}</span>);
    }
    if (isGym && onOpenGymRoutineModal) {
      parts.push(
        <button key="split" type="button" className="page-sub-btn" onClick={() => { HapticService.selection(); onOpenGymRoutineModal(); }} title="Cambiar de rutina">
          {GYM_SPLITS_CONFIG[(currentList?.activeRoutineSplit as GymRoutineSplit) || 'torso_pierna_4d']?.name || 'Rutina activa'}
          <ChevronDown size={14} strokeWidth={2.4} aria-hidden="true" />
        </button>,
      );
    }
  }
  const shownParts = parts.filter(Boolean);

  const chip = ({ on, icon, label, ...rest }: { on?: boolean; icon?: ReactNode; label: ReactNode; onClick: () => void; title?: string; 'data-testid'?: string; 'aria-pressed'?: boolean; className?: string }) => (
    <button key={String(label)} type="button" {...rest} className={`routine-chip${on ? ' is-on' : ''}${rest.className ? ` ${rest.className}` : ''}`} onClick={() => { HapticService.selection(); rest.onClick(); }}>
      {icon}<span>{label}</span>
    </button>
  );
  const freqSplitChip = onToggleRoomFreqSplit && chip({
    on: roomFreqSplit, label: 'Separar frecuencias', 'aria-pressed': roomFreqSplit, 'data-testid': 'room-freq-split-btn', onClick: onToggleRoomFreqSplit,
    title: roomFreqSplit ? 'Mezclar las frecuencias en cada estancia' : 'Separar diarias, semanales y mensuales en cada estancia',
  });

  const controls: ReactNode[] = [];
  if (currentCycle) {
    controls.push(<ApplePeriodNavigator key="period" defaultPeriodicity={(BASE_CYCLES.includes(currentCycle.id) ? currentCycle.id.slice(6) : 'month') as 'day' | 'week' | 'month' | 'year'} isMobile={isMobile} />);
    if (currentCycle.id !== 'cycle_day' && onToggleCycleRoutineMode) {
      const on = cycleRoutineMode === 'full_routine';
      const included = INCLUDED[currentCycle.id] ?? 'las de frecuencia más corta';
      controls.push(
        <button key="full" type="button" className="routine-chip-btn" aria-pressed={on} aria-label={`Rutina completa: incluir ${included}`} title={`Incluir también ${included}`} onClick={() => { HapticService.selection(); onToggleCycleRoutineMode(on ? 'only_section' : 'full_routine'); }}>
          <span className={`routine-chip${on ? ' is-on' : ''}`}>
            {on ? <Check size={14} strokeWidth={2.8} aria-hidden="true" /> : <Plus size={14} strokeWidth={2.5} aria-hidden="true" />}
            <span>Rutina completa</span>
          </span>
        </button>,
      );
    }
    if (onToggleCycleViewLayout) {
      const mixed = cycleViewLayout === 'mixed';
      // Un solo botón redondo: al pulsarlo cambia de modo.
      controls.push(
        <button key="layout" type="button" data-testid="cycle-layout-toggle-btn" className="routine-chip-btn" aria-pressed={mixed} aria-label={mixed ? 'Todas seguidas. Pulsa para verlas por secciones' : 'Por secciones. Pulsa para verlas todas seguidas'} title={mixed ? 'Separarlas por secciones' : 'Verlas todas seguidas, en el mejor orden'} onClick={() => { HapticService.selection(); onToggleCycleViewLayout(mixed ? 'sections' : 'mixed'); }}>
          <span className={`routine-chip${mixed ? ' is-on' : ''}`}>
            {mixed ? <Sparkles size={14} strokeWidth={2.2} aria-hidden="true" /> : <Layers size={14} strokeWidth={2.2} aria-hidden="true" />}
            <span>{mixed ? 'Todas seguidas' : 'Por secciones'}</span>
          </span>
        </button>,
      );
      if (!mixed && cycleRoutineMode === 'full_routine') controls.push(freqSplitChip);
    }
    if (!BASE_CYCLES.includes(currentCycle.id)) {
      const { id, name } = currentCycle;
      controls.push(chip({
        label: 'Eliminar frecuencia', className: 'is-danger',
        onClick: () => {
          setConfirmProps({
            title: 'Eliminar frecuencia',
            message: `¿Eliminar la frecuencia «${name}»? Los recordatorios no se borran, solo dejan de repetirse.`,
            confirmText: 'Eliminar',
            onConfirm: () => {
              deleteCycleWithUndo({
                getCycleName: () => name,
                getTaskIds: () => Object.values(useAppStore.getState().tasks).filter((t) => t.cycle_id === id && !t.deleted_at).map((t) => t.id),
                remove: () => deleteCycle(id),
                restore: () => useAppStore.getState().restoreCycle(id),
                relink: (taskId) => useAppStore.getState().updateTask(taskId, { cycle_id: id }),
              });
              onNavigateView?.('smart_today');
              onBackToSidebar?.();
            },
          });
          setIsConfirmOpen(true);
        },
      }));
    }
  }
  if (isGym && onToggleGymViewMode) {
    controls.push(
      <div key="gym" data-testid="gym-view-mode-control">
        <AppleSegmentedControl<'days' | 'muscle_groups'>
          ariaLabel="Cómo ordenar los ejercicios" value={gymViewMode} onChange={onToggleGymViewMode}
          options={[{ value: 'days', label: 'Por días' }, { value: 'muscle_groups', label: 'Por grupo muscular' }]}
        />
      </div>,
    );
  }
  if (isCleaning && onToggleCycleViewLayout) {
    const rooms = cycleViewLayout === 'mixed';
    controls.push(chip({
      on: rooms, icon: <House size={15} strokeWidth={2.2} aria-hidden="true" />, label: 'Por estancias', 'aria-pressed': rooms, 'data-testid': 'limpieza-layout-toggle-btn',
      title: rooms ? 'Ver por frecuencias' : 'Ver por estancias, todo seguido', onClick: () => onToggleCycleViewLayout(rooms ? 'sections' : 'mixed'),
    }));
    if (rooms) controls.push(freqSplitChip);
  }
  if (supportsEmergencyMode && onToggleEmergencyMode) {
    controls.push(chip({
      on: isEmergencyModeActive, className: 'is-warm', icon: <ShieldAlert size={15} strokeWidth={2.2} aria-hidden="true" />, 'aria-pressed': isEmergencyModeActive, 'data-testid': 'emergency-mode-toggle-btn',
      label: isEmergencyModeActive ? 'Solo lo imprescindible' : 'Plan de emergencia', title: 'Dejar solo lo imprescindible cuando no da tiempo a todo', onClick: onToggleEmergencyMode,
    }));
  }
  if (isTrash && deletedCount > 0) {
    controls.push(chip({
      label: 'Vaciar papelera', className: 'is-danger', icon: <Trash2 size={15} strokeWidth={2.2} aria-hidden="true" />,
      onClick: async () => {
        const ok = await confirmDialog({ title: 'Vaciar papelera', message: 'Todo lo borrado se eliminará para siempre. No se puede deshacer.', confirmText: 'Vaciar papelera', tone: 'danger' });
        if (!ok) return;
        useAppStore.getState().emptyTrash();
        HapticService.notification('success');
      },
    }));
  }
  if (isJournal) {
    controls.push(
      <AppleSegmentedControl<'people' | 'timeline'>
        key="journal" ariaLabel="Cómo ver los recuerdos" value={lifeLogViewMode} onChange={setLifeLogViewMode}
        options={[{ value: 'people', label: 'Por personas' }, { value: 'timeline', label: 'Línea de tiempo' }]}
      />,
      chip({ label: 'Resumen del mes', icon: <Sparkles size={15} strokeWidth={2.2} aria-hidden="true" />, 'data-testid': 'monthly-summary-btn', title: 'Un resumen del mes escrito por el asistente', onClick: handleOpenMonthlySummary }),
    );
  }
  // Tu propio orden (arrastrando) no se anuncia; el elegido en el menú sí, con su X para quitarlo.
  if (sortBy !== defaultSortBy && sortBy !== 'manual') {
    const back = defaultSortBy === 'routine' ? 'Volver al orden de limpieza' : 'Volver a mi orden';
    controls.push(
      <button key="sort" type="button" className="routine-chip is-on" title={back} aria-label={`${SORT_LABEL[sortBy] ?? 'Ordenado'}. ${back}`} onClick={() => { HapticService.selection(); setSortBy(defaultSortBy); }}>
        <span>{SORT_LABEL[sortBy] ?? 'Ordenado'}</span><X size={14} strokeWidth={2.5} aria-hidden="true" />
      </button>,
    );
  }
  const shownControls = controls.filter(Boolean);

  const people = isJournal && lifeLogViewMode === 'people'
    ? [...new Set(allTasksArray.filter((t) => !t.deleted_at && (t.categoryId === 'que_he_hecho' || (t as { category_id?: string }).category_id === 'que_he_hecho'))
      .flatMap((t) => (t.people?.length ? t.people : extractPeopleFromText(`${t.title || ''} ${t.description || ''}`))))].filter(Boolean)
    : [];
  const memory = isJournal ? flashbackMemories[0] : undefined;

  return (
    <>
      <header className="content-header" data-testid={currentCycle ? 'cycle-routine-status-card' : undefined}>
        <div className="page-head">
          <span className="page-icon" style={{ color: onTint(viewColor) }} aria-hidden="true"><Icon size={26} strokeWidth={2.1} color="currentColor" /></span>
          <div className="page-head-text">
            <h1 className="view-title" data-long={title.length > 16 || undefined}>
              {isEditingCycle && currentCycle ? renameInput(cycleEditName, setCycleEditName, () => {
                if (cycleEditName.trim()) updateCycle(currentCycle.id, { name: cycleEditName.trim() });
                setIsEditingCycle(false);
              }) : listEditName !== null && currentList ? renameInput(listEditName, setListEditName, () => {
                const name = listEditName.trim();
                if (name && name !== currentList.name) updateList(currentList.id, { name });
                setListEditName(null);
              }) : (
                <span
                  onClick={startRename}
                  onDoubleClick={() => { if (currentCycle) { setCycleEditName(currentCycle.name); setIsEditingCycle(true); } }}
                  data-editable={canRename || undefined}
                  title={currentCycle ? 'Doble clic para cambiar el nombre' : canRename ? 'Toca para cambiar el nombre' : undefined}
                >
                  {title}
                </span>
              )}
            </h1>
            {currentCycle ? (
              <CycleStatusLine currentCycle={currentCycle} cycleRoutineMode={cycleRoutineMode} viewColor={viewColor} durationNode={durationNode} />
            ) : shownParts.length > 0 && (
              <div className={`page-sub list-duration-meta${isExpiries ? ' cad-summary' : ''}`} aria-live="polite" aria-atomic="true">{shownParts}</div>
            )}
          </div>
        </div>

        {shownControls.length > 0 && <div className="page-controls">{shownControls}</div>}

        {people.length > 0 && (
          <div className="page-controls is-scroll" role="group" aria-label="Filtrar por persona">
            {chip({ on: selectedPersonFilter === null, label: 'Todos', 'aria-pressed': selectedPersonFilter === null, onClick: () => setSelectedPersonFilter(null) })}
            {people.map((person) => chip({ on: selectedPersonFilter === person, label: person, 'aria-pressed': selectedPersonFilter === person, onClick: () => setSelectedPersonFilter(selectedPersonFilter === person ? null : person) }))}
          </div>
        )}

        {memory && (
          <button type="button" className="page-note" data-testid="flashback-banner" onClick={() => onEditTask?.(memory.id)}>
            <Star size={20} strokeWidth={2} aria-hidden="true" />
            <span>
              <strong>Un día como hoy: {memory.title}</strong>
              {memory.people && memory.people.length > 0 && <small>Con {memory.people.join(', ')}</small>}
            </span>
            <ChevronRight size={18} strokeWidth={2.2} aria-hidden="true" />
          </button>
        )}
      </header>

      <AnimatePresence>
        {isDurationCardOpen && canOpenDuration && totalDuration && minutes > 0 && (
          <DurationSheet
            title={title} color={viewColor} pending={totalDuration} done={completedDuration} parts={mixParts} pendingCount={activeVisibleCount}
            onStart={onStartSequence} onClose={() => setIsDurationCardOpen(false)}
          />
        )}
      </AnimatePresence>
    </>
  );
}
