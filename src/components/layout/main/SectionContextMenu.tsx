import { useState, type RefObject } from 'react';
import { ArrowDownAZ, ArrowUpDown, CalendarDays, CheckCheck, Copy, Eraser, FolderInput, FolderPlus, ListOrdered, Pencil, Play, Plus, RotateCcw, SignalHigh, SkipForward, Trash2 } from 'lucide-react';
import { useMediaQuery } from '../../../hooks/useMediaQuery';
import type { ListSection } from '../../../models/Task';
import { HapticService } from '../../../services/HapticService';
import { DestinationList } from '../../ui/DestinationList';
import { MenuDivider, MenuItem, MenuOrder, MenuPage, MenuSurface, MenuTile, MenuTiles } from '../../ui/MenuSurface';

export interface SectionMenuState {
  open: boolean;
  sectionId?: string;
  sectionName?: string;
  sectionTaskIds?: string[];
  color?: string;
  category?: string;
  /** La cabecera que abrió el menú. */
  row?: HTMLElement | null;
}

export interface SectionContextMenuProps {
  menu: SectionMenuState;
  onClose: () => void;
  taskCount: number;
  pendingCount: number;
  /** «hoy», «esta semana»… si la sección se repite. */
  period?: string;
  allSkipped: boolean;
  sections: ListSection[];
  currentListId?: string;
  onStart?: () => void;
  onToggleAll: () => void;
  onToggleSkip: () => void;
  onAddTask?: () => void;
  onSort: (by: 'priority' | 'dueDate' | 'title') => void;
  onMoveTasks: (listId: string, sectionId?: string) => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  onRename?: () => void;
  onDuplicate?: () => void;
  onAddNested?: () => void;
  onEmpty: () => void;
  onDelete?: () => void;
}

/** El menú de una sección: hacerla, ordenarla y mover lo que tiene. */
export function SectionContextMenu({ menu, onClose, ...actions }: SectionContextMenuProps) {
  const phone = useMediaQuery('(max-width: 768px)');
  // El ancla cambia con cada sección: un objeto con la forma de una ref, para el armazón común.
  const anchor: RefObject<HTMLElement | null> = { current: menu.row ?? null };
  return (
    <MenuSurface open={menu.open} onClose={onClose} label={`Opciones de ${menu.sectionName ?? 'la sección'}`} asSheet={phone} anchorRef={anchor} spotlight width={276}>
      <SectionActions onClose={onClose} {...actions} />
    </MenuSurface>
  );
}

function SectionActions({
  onClose, taskCount, pendingCount, period, allSkipped, sections, currentListId, onStart, onToggleAll, onToggleSkip, onAddTask, onSort, onMoveTasks, onMoveUp, onMoveDown, onRename, onDuplicate, onAddNested, onEmpty, onDelete,
}: Omit<SectionContextMenuProps, 'menu'>) {
  const [page, setPage] = useState<'main' | 'sort' | 'move'>('main');
  const act = (run: () => void) => () => { HapticService.selection(); onClose(); run(); };
  const back = () => setPage('main');

  if (page === 'sort') {
    return (
      <MenuPage title="Ordenar por" onBack={back}>
        <MenuItem icon={SignalHigh} onClick={act(() => onSort('priority'))}>Prioridad</MenuItem>
        <MenuItem icon={CalendarDays} onClick={act(() => onSort('dueDate'))}>Fecha</MenuItem>
        <MenuItem icon={ArrowDownAZ} onClick={act(() => onSort('title'))}>Nombre</MenuItem>
      </MenuPage>
    );
  }
  if (page === 'move') {
    return (
      <MenuPage title="Mover todo a" onBack={back}>
        <DestinationList sections={sections} currentListId={currentListId} withSections onPick={(to) => act(() => onMoveTasks(to.listId ?? currentListId ?? 'inbox', to.sectionId ?? undefined))()} />
      </MenuPage>
    );
  }
  const done = taskCount > 0 && pendingCount === 0;
  return (
    <>
      <MenuTiles>
        {onStart && pendingCount > 0 && <MenuTile icon={Play} tone="accent" onClick={act(onStart)}>Empezar</MenuTile>}
        {taskCount > 0 && <MenuTile icon={done ? RotateCcw : CheckCheck} tone={done ? undefined : 'green'} aria-label={done ? 'Desmarcar todo' : pendingCount === 1 ? 'Completar la pendiente' : `Completar las ${pendingCount} pendientes`} onClick={act(onToggleAll)}>{done ? 'Desmarcar' : 'Todo hecho'}</MenuTile>}
        {taskCount > 0 && period && <MenuTile icon={allSkipped ? RotateCcw : SkipForward} aria-label={allSkipped ? 'Deshacer omisión' : `Omitir ${period}`} onClick={act(onToggleSkip)}>{allSkipped ? 'Recuperar' : 'Omitir'}</MenuTile>}
        {onAddTask && <MenuTile icon={Plus} aria-label="Añadir recordatorio aquí" onClick={act(onAddTask)}>Añadir</MenuTile>}
      </MenuTiles>
      {taskCount > 1 && <MenuItem icon={ListOrdered} opens onClick={() => setPage('sort')}>Ordenar por</MenuItem>}
      {taskCount > 0 && <MenuItem icon={FolderInput} opens onClick={() => setPage('move')}>Mover todo a</MenuItem>}
      {(onMoveUp || onMoveDown) && <MenuOrder icon={ArrowUpDown} onUp={onMoveUp && act(onMoveUp)} onDown={onMoveDown && act(onMoveDown)}>Mover sección</MenuOrder>}
      {(onRename || onDuplicate || onAddNested) && <MenuDivider />}
      {onRename && <MenuItem icon={Pencil} onClick={act(onRename)}>Cambiar nombre</MenuItem>}
      {onAddNested && <MenuItem icon={FolderPlus} onClick={act(onAddNested)}>Añadir subsección</MenuItem>}
      {onDuplicate && <MenuItem icon={Copy} onClick={act(onDuplicate)}>Duplicar sección</MenuItem>}
      {(taskCount > 0 || onDelete) && <MenuDivider />}
      {taskCount > 0 && <MenuItem icon={Eraser} danger onClick={act(onEmpty)}>Vaciar sección</MenuItem>}
      {onDelete && <MenuItem icon={Trash2} danger onClick={act(onDelete)}>Eliminar sección</MenuItem>}
    </>
  );
}
