import { useRef, useState, type RefObject } from 'react';
import { motion } from 'framer-motion';
import { CircleCheck, FolderInput, IndentIncrease, LayoutList, Trash2 } from 'lucide-react';
import type { ListSection, TaskItem } from '../../models/Task';
import { useAppStore } from '../../store/useAppStore';
import { HapticService } from '../../services/HapticService';
import { SoundService } from '../../services/SoundService';
import { showUndoToast } from '../../utils/undoToast';
import { plural } from '../../utils/format';
import { confirmDialog } from '../ui/confirmDialog';
import { DestinationList, type Destination } from '../ui/DestinationList';
import { MenuItem, MenuSurface } from '../ui/MenuSurface';

interface BatchTaskActionsBarProps {
  selectedTaskIds: Set<string>;
  onClearSelection: () => void;
  listSections: ListSection[];
  tasks: Record<string, TaskItem>;
  currentListId?: string;
}

type Panel = 'list' | 'section' | 'nest';

/** Con varios elegidos, la barra de abajo pasa a decir qué hacer con ellos. */
export function BatchTaskActionsBar({ selectedTaskIds, onClearSelection, listSections, tasks, currentListId }: BatchTaskActionsBarProps) {
  const [panel, setPanel] = useState<Panel | null>(null);
  const anchor = useRef<HTMLButtonElement>(null) as RefObject<HTMLButtonElement | null>;
  const ids = [...selectedTaskIds].filter((id) => tasks[id]);
  const count = selectedTaskIds.size;
  const close = () => setPanel(null);
  const done = (message?: string) => { HapticService.notification('success'); setPanel(null); onClearSelection(); if (message) window.dispatchEvent(new CustomEvent('show-toast', { detail: message })); };

  const move = ({ listId, sectionId, cycleId }: Destination) => {
    const { moveTaskToDestination, lists } = useAppStore.getState();
    ids.forEach((id) => moveTaskToDestination(id, { listId, sectionId, cycleId }));
    const name = lists.find((l) => l.id === listId)?.name;
    done(name ? `${plural(ids.length, 'recordatorio')} en «${name}»` : undefined);
  };
  const nestIn = (parentId: string) => { ids.forEach((id) => useAppStore.getState().nestTask(id, parentId)); done(); };
  const toggle = () => {
    SoundService.playComplete();
    ids.forEach((id) => useAppStore.getState().toggleTask(id, tasks[id].status === 'completed'));
    done();
  };
  const remove = async () => {
    const ok = await confirmDialog({
      title: `¿Eliminar ${plural(ids.length, 'recordatorio')}?`,
      message: 'Quedan 30 días en la papelera, por si te arrepientes.',
      confirmText: 'Eliminar',
    });
    if (!ok) return;
    ids.forEach((id) => useAppStore.getState().deleteTask(id));
    if (ids.length) showUndoToast(ids.length === 1 ? `«${tasks[ids[0]].title}» eliminado` : `${ids.length} recordatorios eliminados`, () => ids.forEach((id) => useAppStore.getState().restoreTask(id)));
    done();
  };
  const open = (next: Panel) => (e: React.MouseEvent<HTMLButtonElement>) => { anchor.current = e.currentTarget; setPanel(next); };
  const parents = panel === 'nest' ? Object.values(tasks).filter((t) => t && !t.deleted_at && !selectedTaskIds.has(t.id) && !t.parentId && (!currentListId || t.categoryId === currentListId)) : [];

  return (
    <motion.div className="batch" role="toolbar" aria-label="Acciones para lo seleccionado" initial={{ y: 60, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ type: 'spring', damping: 28, stiffness: 380 }}>
      <div className="batch-head">
        <span aria-live="polite">{count ? plural(count, 'seleccionado') : 'Toca los que quieras'}</span>
        <button type="button" onClick={onClearSelection} aria-label="Cancelar selección">Cancelar</button>
      </div>
      <div className="batch-actions">
        <button type="button" disabled={!count} aria-label="Mover todos a otra lista" onClick={open('list')}><FolderInput size={20} />Lista</button>
        <button type="button" disabled={!count} aria-label="Mover todos a otra sección" onClick={open('section')}><LayoutList size={20} />Sección</button>
        <button type="button" disabled={!count} aria-label="Meter todos dentro de otro recordatorio" onClick={open('nest')}><IndentIncrease size={20} />Dentro de</button>
        <button type="button" disabled={!count} aria-label="Completar los seleccionados" onClick={toggle}><CircleCheck size={20} />Hecho</button>
        <button type="button" disabled={!count} className="is-danger" aria-label="Eliminar los seleccionados" onClick={() => { void remove(); }}><Trash2 size={20} />Eliminar</button>
      </div>
      <MenuSurface open={panel === 'list'} onClose={close} asSheet anchorRef={anchor} label="Mover selección a una lista" title={`Mover ${plural(count, 'recordatorio')}`}>
        <DestinationList sections={listSections} currentListId={currentListId} onPick={move} />
      </MenuSurface>
      <MenuSurface open={panel === 'section'} onClose={close} asSheet anchorRef={anchor} label="Mover selección a una sección" title={`Mover ${plural(count, 'recordatorio')}`}>
        <DestinationList sections={listSections} currentListId={currentListId} withSections onPick={move} />
      </MenuSurface>
      <MenuSurface open={panel === 'nest'} onClose={close} asSheet anchorRef={anchor} label="Meter la selección dentro de un recordatorio" title="Meter dentro de">
        {parents.map((task) => <MenuItem key={task.id} onClick={() => nestIn(task.id)}>{task.title || 'Sin título'}</MenuItem>)}
        {!parents.length && <p className="menu-empty">No hay otro recordatorio aquí donde meterlos</p>}
      </MenuSurface>
    </motion.div>
  );
}
