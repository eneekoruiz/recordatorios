import { useEffect, type RefObject } from 'react';
import { Copy, EyeOff, FolderPlus, IndentDecrease, IndentIncrease, Link2Off, Pencil, Pin, PinOff, Plus, Share2, Trash2 } from 'lucide-react';
import type { CustomList } from '../../../models/Task';
import { useAppStore } from '../../../store/useAppStore';
import { shareList, unshareList } from '../../../services/ShareService';
import { duplicateList } from '../../../utils/listActions';
import { showUndoToast } from '../../../utils/undoToast';
import { plural } from '../../../utils/format';
import { confirmDialog } from '../../ui/confirmDialog';
import { MenuDivider, MenuItem, MenuSurface } from '../../ui/MenuSurface';
import { getAutoListIcon } from '../../../constants/icons';
import { SMART_LISTS } from '../../../constants/smartLists';
import { ListMark } from './ListRow';

export type RowMenuTarget =
  | { kind: 'list'; list: CustomList; previous?: CustomList }
  | { kind: 'smart'; id: string; name: string };

interface ListRowMenuProps {
  target: RowMenuTarget | null;
  open: boolean;
  onClose: () => void;
  isMobile: boolean;
  anchorRef: RefObject<HTMLElement | null>;
  onEditList: (id: string) => void;
  onAddInside: (parentId: string, isFolder: boolean) => void;
  onNested: (parentId: string) => void;
  onSelectView: (view: string) => void;
}

const toast = (detail: string) => window.dispatchEvent(new CustomEvent('show-toast', { detail }));

/** Lo que se puede hacer con una lista sin entrar en ella. */
export function ListRowMenu({ target, open, onClose, isMobile, anchorRef, onEditList, onAddInside, onNested, onSelectView }: ListRowMenuProps) {
  const { updateList, togglePinSmartList, toggleSmartList } = useAppStore.getState();
  const run = (action: () => void) => () => { onClose(); action(); };
  // La fila se queda marcada mientras su menú está abierto.
  useEffect(() => {
    const row = open ? anchorRef.current : null;
    row?.setAttribute('data-menu', '');
    return () => row?.removeAttribute('data-menu');
  }, [open, anchorRef]);
  const list = target?.kind === 'list' ? target.list : null;
  const name = list?.name ?? (target?.kind === 'smart' ? target.name : '');
  const smart = target?.kind === 'smart' ? SMART_LISTS.find((s) => s.id === target.id) : undefined;

  const remove = async (l: CustomList) => {
    const what = l.isFolder ? 'la carpeta' : 'la lista';
    const ok = await confirmDialog({
      title: `Eliminar ${l.isFolder ? 'carpeta' : 'lista'}`,
      message: `Se eliminará ${what} «${l.name}»${l.isFolder ? ' con las listas que tiene dentro' : ''}. Sus recordatorios quedan 30 días en la papelera.`,
      confirmText: 'Eliminar',
    });
    if (!ok) return;
    const result = useAppStore.getState().removeList(l.id);
    showUndoToast(`«${l.name}» eliminada${result.tasks ? `, con ${plural(result.tasks, 'recordatorio')}` : ''}`, result.undo);
  };

  return (
    <MenuSurface open={open} onClose={onClose} label={`Opciones de ${name}`} asSheet={isMobile} anchorRef={anchorRef}
      title={<><ListMark icon={smart?.icon ?? getAutoListIcon(list?.isFolder ? 'folder' : list?.icon, name)} color={smart?.color ?? list?.color ?? '#0a84ff'} />{name}</>}
    >
      {target?.kind === 'smart' && (
        <>
          <MenuItem icon={PinOff} onClick={run(() => togglePinSmartList(target.id))}>Desanclar</MenuItem>
          <MenuItem icon={EyeOff} onClick={run(() => toggleSmartList(target.id))}>Ocultar</MenuItem>
        </>
      )}
      {list && (
        <>
          <MenuItem icon={Pencil} onClick={run(() => onEditList(list.id))}>{list.isFolder ? 'Editar carpeta' : 'Editar lista'}</MenuItem>
          <MenuItem icon={list.isPinned ? PinOff : Pin} onClick={run(() => updateList(list.id, { isPinned: !list.isPinned }))}>{list.isPinned ? 'Desanclar' : 'Anclar arriba'}</MenuItem>
          {!list.isFolder && (
            <MenuItem icon={Copy} onClick={run(() => { const id = duplicateList(list.id); if (id) onSelectView(`list_${id}`); })}>Duplicar lista</MenuItem>
          )}
          <MenuDivider />
          <MenuItem icon={Plus} onClick={run(() => onAddInside(list.id, false))}>Nueva lista dentro</MenuItem>
          {list.isFolder && <MenuItem icon={FolderPlus} onClick={run(() => onAddInside(list.id, true))}>Nueva carpeta dentro</MenuItem>}
          {target?.kind === 'list' && target.previous && (
            <MenuItem icon={IndentIncrease} onClick={run(() => { updateList(list.id, { parentId: target.previous!.id }); onNested(target.previous!.id); toast(`«${list.name}» está ahora dentro de «${target.previous!.name}»`); })}>
              Meter en «{target.previous.name}»
            </MenuItem>
          )}
          {list.parentId && (
            <MenuItem icon={IndentDecrease} onClick={run(() => {
              const parent = useAppStore.getState().lists.find((l) => l.id === list.parentId);
              updateList(list.id, { parentId: parent?.parentId });
              toast(`«${list.name}» ha salido de «${parent?.name ?? 'su carpeta'}»`);
            })}>Sacar fuera</MenuItem>
          )}
          {!list.isFolder && (
            <>
              <MenuDivider />
              <MenuItem icon={Share2} onClick={run(() => { void shareList(list.id, list.name); })}>Compartir enlace</MenuItem>
              {list.isShared && <MenuItem icon={Link2Off} onClick={run(() => { void unshareList(list.id, list.name); })}>Dejar de compartir</MenuItem>}
            </>
          )}
          <MenuDivider />
          <MenuItem icon={Trash2} danger onClick={run(() => { void remove(list); })}>{list.isFolder ? 'Eliminar carpeta' : 'Eliminar lista'}</MenuItem>
        </>
      )}
    </MenuSurface>
  );
}
