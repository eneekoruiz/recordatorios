import { useState, type RefObject } from 'react';
import {
  ArrowUpDown, Bot, CalendarDays, CalendarPlus, Check, CheckSquare, Copy, Ellipsis, Euro, Flag, FolderInput, IndentDecrease, IndentIncrease,
  Info, Mail, Play, RotateCcw, ShieldCheck, SignalHigh, SkipForward, Sun, Sunrise, Target, Timer, Trash2,
} from 'lucide-react';
import { useMediaQuery } from '../../../hooks/useMediaQuery';
import type { TaskItem } from '../../../models/Task';
import { HapticService } from '../../../services/HapticService';
import { IntegrationService } from '../../../services/IntegrationService';
import { SoundService } from '../../../services/SoundService';
import { useAppStore } from '../../../store/useAppStore';
import { dueTime, quickDays, withTime } from '../../../utils/dueTime';
import { formatEuro, formatRelativeDay } from '../../../utils/format';
import { doesListSupportDuration, getListType } from '../../../utils/specialLists';
import { formatDuration, isTaskDurationDisabled } from '../../../utils/taskDuration';
import { notify } from '../../ui/confirmDialog';
import { DestinationList } from '../../ui/DestinationList';
import { MenuDivider, MenuItem, MenuOrder, MenuPage, MenuSurface, MenuTile, MenuTiles } from '../../ui/MenuSurface';

export interface TaskContextMenuProps {
  task: TaskItem;
  isOpen: boolean;
  onClose: () => void;
  /** La fila que lo abrió. */
  rowRef: RefObject<HTMLElement | null>;
  onEdit: (id: string, initialFocus?: string) => void;
  nestTask: (taskId: string, parentId?: string) => void;
  previousTaskId?: string;
  onDelete: () => void;
  onFocusTask?: (id: string) => void;
  onToggle: () => void;
  isCompleted: boolean;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  /** Solo si la lista admite duración (rutinas): empezar esta tarea sola, como una sección o una lista. */
  onStartTask?: () => void;
  onToggleSelect?: () => void;
  onSkipTask?: () => void;
  isSkipped?: boolean;
}

type Page = 'main' | 'date' | 'priority' | 'duration' | 'move' | 'more';
const PRIORITY = { none: 'Ninguna', low: 'Baja', medium: 'Media', high: 'Alta' } as const;
const MINUTES = [5, 10, 15, 30, 45, 60];

/** Todo lo que se puede hacer con un recordatorio: lo de siempre, arriba; lo demás, en páginas cortas. */
export function TaskContextMenu({ isOpen, onClose, rowRef, task, ...actions }: TaskContextMenuProps) {
  const phone = useMediaQuery('(max-width: 768px)');
  return (
    <MenuSurface open={isOpen} onClose={onClose} label={`Opciones de «${task.title}»`} asSheet={phone} anchorRef={rowRef} spotlight width={276}>
      <TaskActions task={task} onClose={onClose} {...actions} />
    </MenuSurface>
  );
}

function TaskActions({
  task, onClose, onEdit, nestTask, previousTaskId, onDelete, onFocusTask, onToggle, isCompleted, onMoveUp, onMoveDown, onStartTask, onToggleSelect, onSkipTask, isSkipped,
}: Omit<TaskContextMenuProps, 'isOpen' | 'rowRef'>) {
  const [page, setPage] = useState<Page>('main');
  const list = useAppStore((state) => state.lists.find((l) => l.id === task.categoryId));
  const sections = useAppStore((state) => state.listSections);
  const previous = useAppStore((state) => (previousTaskId ? state.tasks[previousTaskId]?.title : undefined));
  const parent = useAppStore((state) => (task.parentId ? state.tasks[task.parentId]?.title : undefined));
  const store = useAppStore.getState();

  const act = (run: () => void) => () => { onClose(); run(); };
  const update = (patch: Partial<TaskItem>) => act(() => { HapticService.selection(); store.updateTask(task.id, patch); });
  const back = () => setPage('main');

  if (task.deleted_at) {
    return (
      <>
        <MenuItem icon={RotateCcw} onClick={act(() => { HapticService.notification('success'); SoundService.playUncomplete(); store.restoreTask(task.id); })}>Restaurar</MenuItem>
        <MenuItem icon={Trash2} danger onClick={act(onDelete)}>Eliminar para siempre</MenuItem>
      </>
    );
  }

  const time = dueTime(task) ?? undefined;
  const due = task.dueDate ? new Date(task.dueDate) : null;
  const days = quickDays();
  const setDay = (day: Date) => update({ dueDate: withTime(day, time).toISOString() });

  if (page === 'date') {
    return (
      <MenuPage title="Fecha" onBack={back}>
        {days.map(({ label, day }) => (
          <MenuItem key={label} onClick={setDay(day)} detail={due?.toDateString() === day.toDateString() ? <Check size={18} strokeWidth={2.4} className="list-menu-check" /> : day.toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric' })}>{label}</MenuItem>
        ))}
        <MenuDivider />
        <MenuItem icon={CalendarDays} onClick={act(() => onEdit(task.id, 'date'))}>Elegir día y hora</MenuItem>
        {due && <MenuItem icon={Trash2} danger onClick={update({ dueDate: undefined, alerts: task.alerts?.filter((a) => a.type !== 'before') })}>Quitar fecha</MenuItem>}
      </MenuPage>
    );
  }
  if (page === 'priority') {
    return (
      <MenuPage title="Prioridad" onBack={back}>
        {(Object.keys(PRIORITY) as (keyof typeof PRIORITY)[]).map((key) => (
          <MenuItem key={key} onClick={update({ priority: key === 'none' ? undefined : key })} detail={(task.priority ?? 'none') === key ? <Check size={18} strokeWidth={2.4} className="list-menu-check" /> : undefined}>{PRIORITY[key]}</MenuItem>
        ))}
      </MenuPage>
    );
  }
  const uncounted = isTaskDurationDisabled(task);
  if (page === 'duration') {
    return (
      <MenuPage title="Duración" onBack={back}>
        {[{ label: 'Automática', value: undefined }, { label: 'No cuenta', value: 0 }, ...MINUTES.map((m) => ({ label: formatDuration(m), value: m as number | undefined }))].map(({ label, value }) => (
          <MenuItem key={label} onClick={update({ duration: value, disableDuration: undefined })} detail={(uncounted ? 0 : task.duration) === value ? <Check size={18} strokeWidth={2.4} className="list-menu-check" /> : undefined}>{label}</MenuItem>
        ))}
        <MenuDivider />
        <MenuItem icon={Timer} onClick={act(() => onEdit(task.id, 'duration'))}>Otra duración</MenuItem>
      </MenuPage>
    );
  }
  if (page === 'move') {
    return (
      <MenuPage title="Mover a" onBack={back}>
        <DestinationList
          sections={sections} currentListId={task.categoryId} withSections
          onPick={(to) => {
            onClose();
            HapticService.impact('medium');
            store.moveTaskToDestination(task.id, { listId: to.listId ?? task.categoryId, sectionId: to.sectionId, cycleId: to.cycleId });
            const target = to.listId === 'inbox' ? 'la bandeja de entrada' : store.lists.find((l) => l.id === to.listId)?.name;
            if (to.listId && to.listId !== task.categoryId && target) notify(`Movido a ${target}`);
          }}
        />
      </MenuPage>
    );
  }
  if (page === 'more') {
    const byAI = task.completedBy === 'ai';
    return (
      <MenuPage title="Más opciones" onBack={back}>
        {(onMoveUp || onMoveDown) && <MenuOrder icon={ArrowUpDown} onUp={onMoveUp && act(onMoveUp)} onDown={onMoveDown && act(onMoveDown)}>Mover</MenuOrder>}
        {task.parentId
          ? <MenuItem icon={IndentDecrease} onClick={act(() => nestTask(task.id, undefined))}>{parent ? `Sacar de «${parent}»` : 'Sacar fuera'}</MenuItem>
          : previousTaskId && <MenuItem icon={IndentIncrease} onClick={act(() => nestTask(task.id, previousTaskId))}>{previous ? `Meter dentro de «${previous}»` : 'Meter dentro del anterior'}</MenuItem>}
        {onFocusTask && !onStartTask && !isCompleted && <MenuItem icon={Target} onClick={act(() => onFocusTask(task.id))}>Concentrarme en esto</MenuItem>}
        <MenuItem icon={ShieldCheck} checked={Boolean(task.isEssential)} onClick={() => { HapticService.selection(); store.toggleTaskEssential(task.id); }}>Imprescindible</MenuItem>
        <MenuItem
          icon={Bot} checked={byAI}
          onClick={act(() => {
            store.updateTask(task.id, byAI ? { completedBy: 'user' } : { completedBy: 'ai', status: 'completed', completed_at: new Date().toISOString() });
            if (!byAI) { SoundService.playComplete(); HapticService.notification('success'); }
            notify(byAI ? 'Apuntado como hecho por ti' : 'Apuntado como hecho por la IA');
          })}
        >La hizo la IA</MenuItem>
        <MenuDivider />
        <MenuItem icon={CalendarPlus} onClick={act(() => window.open(IntegrationService.generateGoogleCalendarUrl(task), '_blank'))}>Añadir a Google Calendar</MenuItem>
        <MenuItem icon={Mail} onClick={act(() => window.open(IntegrationService.generateGmailSearchUrl(task.title), '_blank'))}>Buscar en Gmail</MenuItem>
      </MenuPage>
    );
  }

  const soon = due && due.setHours(0, 0, 0, 0) <= new Date().setHours(0, 0, 0, 0);
  const next = soon ? days[1] : days[0];
  const showDuration = doesListSupportDuration(getListType(list, task.categoryId)) || Boolean(task.duration);
  const showPrice = Boolean(list?.isFinancial || task.price !== undefined) || getListType(list, task.categoryId) === 'shopping';
  return (
    <>
      <MenuTiles>
        <MenuTile icon={isCompleted ? RotateCcw : Check} tone={isCompleted ? undefined : 'green'} aria-label={isCompleted ? 'Marcar como pendiente' : 'Marcar como completado'} onClick={act(onToggle)}>{isCompleted ? 'Pendiente' : 'Hecho'}</MenuTile>
        {onSkipTask
          ? <MenuTile icon={isSkipped ? RotateCcw : SkipForward} aria-label={isSkipped ? 'Deshacer omisión' : 'Omitir esta vez'} onClick={act(onSkipTask)}>{isSkipped ? 'Recuperar' : 'Omitir'}</MenuTile>
          : <MenuTile icon={soon ? Sunrise : Sun} onClick={setDay(next.day)}>{next.label}</MenuTile>}
        <MenuTile icon={Flag} tone={task.flagged ? 'orange' : undefined} aria-pressed={Boolean(task.flagged)} onClick={update({ flagged: !task.flagged })}>Marca</MenuTile>
        <MenuTile icon={Info} aria-label="Editar recordatorio" onClick={act(() => onEdit(task.id))}>Detalles</MenuTile>
      </MenuTiles>
      {onStartTask && !isCompleted && <MenuItem icon={Play} onClick={act(onStartTask)}>Empezar</MenuItem>}
      <MenuItem icon={CalendarDays} opens detail={due ? formatRelativeDay(new Date(task.dueDate!)) : undefined} onClick={() => setPage('date')}>Fecha</MenuItem>
      <MenuItem icon={SignalHigh} opens detail={task.priority && task.priority !== 'none' ? PRIORITY[task.priority] : undefined} onClick={() => setPage('priority')}>Prioridad</MenuItem>
      {showDuration && <MenuItem icon={Timer} opens detail={uncounted ? 'No cuenta' : task.duration ? formatDuration(task.duration) : 'Automática'} onClick={() => setPage('duration')}>Duración</MenuItem>}
      {showPrice && <MenuItem icon={Euro} detail={task.price ? formatEuro(task.price) : undefined} onClick={act(() => onEdit(task.id, 'price'))}>Precio</MenuItem>}
      <MenuDivider />
      <MenuItem icon={FolderInput} opens onClick={() => setPage('move')}>Mover a otra lista</MenuItem>
      {onToggleSelect && <MenuItem icon={CheckSquare} onClick={act(onToggleSelect)}>Seleccionar varios</MenuItem>}
      <MenuItem icon={Copy} onClick={act(() => { const now = new Date().toISOString(); store.addTask({ ...task, id: crypto.randomUUID(), title: `${task.title} (copia)`, status: 'pending', created_at: now, updated_at: now }); })}>Duplicar</MenuItem>
      <MenuItem icon={Ellipsis} opens onClick={() => setPage('more')}>Más opciones</MenuItem>
      <MenuDivider />
      <MenuItem icon={Trash2} danger onClick={act(onDelete)}>Eliminar</MenuItem>
    </>
  );
}
