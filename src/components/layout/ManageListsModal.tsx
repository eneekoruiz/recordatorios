import { useMemo, useRef, useState } from 'react';
import { AnimatePresence, Reorder, useDragControls } from 'framer-motion';
import { ArrowUpDown, Check, Ellipsis, FolderPlus, GripVertical, Pencil, Pin, PinOff, Plus, Search, Trash2 } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { HapticService } from '../../services/HapticService';
import { confirmDialog } from '../ui/confirmDialog';
import { showUndoToast } from '../../utils/undoToast';
import { getAutoListIcon } from '../../constants/icons';
import { buildListCounts } from '../../utils/listCounts';
import type { CustomList } from '../../models/Task';
import { FormSheet } from '../ui/FormSheet';
import { FormGroup } from '../ui/FormRows';
import { MenuDivider, MenuItem, MenuOrder, MenuSurface } from '../ui/MenuSurface';
import { ListMark } from './sidebar/ListRow';

export interface ManageListsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onEditList?: (listId: string) => void;
  onCreateList?: (isFolder?: boolean) => void;
}

const plain = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Ordenar, fijar, personalizar y borrar listas, de una en una o varias a la vez. */
export function ManageListsModal({ isOpen, ...props }: ManageListsModalProps) {
  return <AnimatePresence>{isOpen && <ManageLists key="listas" {...props} />}</AnimatePresence>;
}

function ManageLists({ onClose, onEditList, onCreateList }: Omit<ManageListsModalProps, 'isOpen'>) {
  const lists = useAppStore((state) => state.lists);
  const tasks = useAppStore((state) => state.tasks);
  const cycles = useAppStore((state) => state.cycles);
  const listSections = useAppStore((state) => state.listSections);
  const [query, setQuery] = useState('');
  /** Las marcadas; null mientras no se está eligiendo. */
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const [menuId, setMenuId] = useState<string | null>(null);
  /** El orden mientras se arrastra; al soltar pasa a ser el de verdad. */
  const [draft, setDraft] = useState<string[] | null>(null);
  const anchor = useRef<HTMLButtonElement | null>(null);

  const active = useMemo(() => (lists || []).filter((l) => !l.deleted_at), [lists]);
  // Los mismos números que en la portada: el gimnasio cuenta la sesión de hoy, no todas las rutinas.
  const counts = useMemo(() => buildListCounts({ tasks, lists: lists || [], cycles, listSections, now: new Date() }), [tasks, lists, cycles, listSections]);

  const wanted = plain(query.trim());
  const ids = draft ?? active.map((l) => l.id);
  const shown = ids.map((id) => active.find((l) => l.id === id)).filter((l): l is CustomList => Boolean(l && (!wanted || plain(l.name).includes(wanted))));
  const inMenu = active.find((l) => l.id === menuId);
  const place = active.findIndex((l) => l.id === menuId);

  const leaveTo = (next: () => void) => () => { HapticService.selection(); onClose(); next(); };
  const move = (step: 1 | -1) => () => {
    const next = active.map((l) => l.id);
    next.splice(place + step, 0, ...next.splice(place, 1));
    HapticService.selection();
    useAppStore.getState().reorderLists(next);
  };
  const setPinned = (which: string[], isPinned: boolean) => { HapticService.selection(); which.forEach((id) => useAppStore.getState().updateList(id, { isPinned })); };
  const remove = async (which: string[]) => {
    const names = active.filter((l) => which.includes(l.id)).map((l) => l.name);
    const ok = await confirmDialog({
      title: names.length === 1 ? `¿Eliminar «${names[0]}»?` : `¿Eliminar ${names.length} listas?`,
      message: 'También se borra lo que tienen dentro. Puedes deshacerlo justo después.',
      confirmText: names.length === 1 ? 'Eliminar lista' : `Eliminar ${names.length} listas`,
      tone: 'danger',
    });
    if (!ok) return;
    const undo = which.map((id) => useAppStore.getState().removeList(id)?.undo);
    setPicked(null);
    showUndoToast(names.length === 1 ? `«${names[0]}» eliminada` : `${names.length} listas eliminadas`, () => undo.forEach((run) => run?.()));
  };

  const chosen = picked ? [...picked] : [];
  const allPinned = chosen.length > 0 && chosen.every((id) => active.find((l) => l.id === id)?.isPinned);

  return (
    <FormSheet
      title="Gestionar listas" testId="manage-lists-modal" onClose={onClose}
      cancelLabel={active.length ? (picked ? 'Cancelar' : 'Seleccionar') : null} onCancel={() => { HapticService.selection(); setPicked(picked ? null : new Set()); }}
      onConfirm={onClose} confirmLabel="Listo"
      header={active.length > 8 && (
        <label className="menu-search is-field">
          <Search size={17} aria-hidden="true" />
          <input type="search" value={query} placeholder="Buscar lista" aria-label="Buscar lista" autoComplete="off" onChange={(e) => setQuery(e.target.value)} />
        </label>
      )}
      footer={picked && (
        <div className="manage-bulk" role="toolbar" aria-label="Acciones para las listas elegidas">
          <button type="button" onClick={() => setPicked(chosen.length === shown.length ? new Set() : new Set(shown.map((l) => l.id)))}>{chosen.length === shown.length ? 'Ninguna' : 'Todas'}</button>
          <button type="button" disabled={!chosen.length} onClick={() => { setPinned(chosen, !allPinned); setPicked(null); }}>{allPinned ? 'Dejar de fijar' : 'Fijar'}</button>
          <button type="button" disabled={!chosen.length} className="is-danger" data-testid="manage-lists-bulk-delete-btn" onClick={() => { void remove(chosen); }}>{chosen.length ? `Eliminar ${chosen.length}` : 'Eliminar'}</button>
        </div>
      )}
    >
      {onCreateList && !picked && (
        <FormGroup>
          <button type="button" className="form-row is-action" data-testid="manage-lists-new-list-btn" onClick={leaveTo(() => onCreateList(false))}>
            <span className="form-row-icon"><Plus size={20} /></span><span className="form-row-text">Nueva lista</span>
          </button>
          <button type="button" className="form-row is-action" onClick={leaveTo(() => onCreateList(true))}>
            <span className="form-row-icon"><FolderPlus size={20} /></span><span className="form-row-text">Nueva carpeta</span>
          </button>
        </FormGroup>
      )}
      {shown.length > 0 ? (
        <Reorder.Group as="div" axis="y" className="form-group" values={shown.map((l) => l.id)} onReorder={setDraft}>
          {shown.map((list) => (
            <Row
              key={list.id} list={list} pending={counts.count(`list_${list.id}`)}
              picked={picked ? picked.has(list.id) : undefined}
              onPick={() => { HapticService.selection(); setPicked((was) => { const next = new Set(was); if (!next.delete(list.id)) next.add(list.id); return next; }); }}
              onOpen={onEditList && leaveTo(() => onEditList(list.id))}
              onMenu={(button) => { anchor.current = button; setMenuId(list.id); }}
              onDrop={wanted ? undefined : () => { if (draft) useAppStore.getState().reorderLists(draft); setDraft(null); }}
            />
          ))}
        </Reorder.Group>
      ) : <p className="menu-empty">{wanted ? 'Ninguna lista se llama así' : 'Todavía no tienes listas'}</p>}

      <MenuSurface open={Boolean(inMenu)} onClose={() => setMenuId(null)} asSheet anchorRef={anchor} label={`Opciones de «${inMenu?.name ?? ''}»`} title={inMenu?.name}>
        {inMenu && (
          <>
            {onEditList && <MenuItem icon={Pencil} onClick={() => { setMenuId(null); leaveTo(() => onEditList(inMenu.id))(); }}>Personalizar</MenuItem>}
            <MenuItem icon={inMenu.isPinned ? PinOff : Pin} onClick={() => { setPinned([inMenu.id], !inMenu.isPinned); setMenuId(null); }}>{inMenu.isPinned ? 'Dejar de fijar' : 'Fijar arriba'}</MenuItem>
            <MenuOrder icon={ArrowUpDown} onUp={place > 0 ? move(-1) : undefined} onDown={place < active.length - 1 ? move(1) : undefined}>Mover</MenuOrder>
            <MenuDivider />
            <MenuItem icon={Trash2} danger onClick={() => { setMenuId(null); void remove([inMenu.id]); }}>Eliminar</MenuItem>
          </>
        )}
      </MenuSurface>
    </FormSheet>
  );
}

function Row({ list, pending, picked, onPick, onOpen, onMenu, onDrop }: {
  list: CustomList; pending: number;
  /** Sin definir cuando no se está eligiendo. */
  picked?: boolean;
  onPick: () => void; onOpen?: () => void; onMenu: (button: HTMLButtonElement) => void; onDrop?: () => void;
}) {
  const controls = useDragControls();
  const about = [list.isFolder ? 'Carpeta' : pending ? plural(pending, 'pendiente', 'pendientes') : 'Nada pendiente', list.isPinned && 'fijada'].filter(Boolean).join(' · ');
  const choosing = picked !== undefined;
  return (
    <Reorder.Item
      as="div" value={list.id} className="form-row manage-row" data-testid={`manage-lists-item-${list.id}`}
      dragListener={false} dragControls={controls} onDragEnd={onDrop} whileDrag={{ scale: 1.02 }} transition={{ type: 'spring', damping: 40, stiffness: 600 }}
    >
      {choosing && <span className="manage-check" data-on={picked || undefined} aria-hidden="true">{picked && <Check size={14} strokeWidth={3.2} />}</span>}
      <ListMark icon={getAutoListIcon(list.icon, list.name)} color={list.color} />
      <button
        type="button" className="manage-open"
        {...(choosing ? { role: 'checkbox', 'aria-checked': picked, 'aria-label': `Elegir ${list.name}` } : { 'aria-label': `Personalizar ${list.name}` })}
        onClick={choosing ? onPick : onOpen}
      >
        <span className="form-row-title">{list.name}</span>
        <span className="form-row-sub">{about}</span>
      </button>
      {!choosing && (
        <>
          <button type="button" className="form-row-icon-btn" aria-label={`Opciones de ${list.name}`} aria-haspopup="dialog" onClick={(e) => onMenu(e.currentTarget)}><Ellipsis size={19} /></button>
          {onDrop && <span className="manage-grip" title="Arrastra para ordenar" aria-hidden="true" onPointerDown={(e) => { e.preventDefault(); controls.start(e); }}><GripVertical size={18} /></span>}
        </>
      )}
    </Reorder.Item>
  );
}
