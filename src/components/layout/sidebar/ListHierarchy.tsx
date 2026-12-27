import { useMemo, useRef, useState, type CSSProperties } from 'react';
import { ChevronRight, Folder, FolderOpen, GripVertical, MoreHorizontal } from 'lucide-react';
import type { PanInfo } from 'framer-motion';
import { useAppStore } from '../../../store/useAppStore';
import type { CustomList } from '../../../models/Task';
import { getAutoListIcon, getSuggestedListIconAndColor } from '../../../constants/icons';
import type { ListCounts } from '../../../utils/listCounts';
import { hasTaskDragPayload } from '../../../utils/sidebarDrop';
import { ListMark, ListRow, taskDropTarget } from './ListRow';
import type { RowMenuTarget } from './ListRowMenu';

interface ListHierarchyProps {
  lists: CustomList[];
  currentView: string;
  onSelectView: (view: string) => void;
  counts: ListCounts;
  isEditMode: boolean;
  isMobile: boolean;
  expanded: Record<string, boolean>;
  onExpand: (id: string, open: boolean) => void;
  onAddInside: (parentId: string) => void;
  onOpenMenu: (target: RowMenuTarget, el: HTMLElement) => void;
}

type Drop = { targetId: string; position: 'before' | 'after' | 'inside' };
interface Node { list: CustomList; depth: number; siblings: CustomList[]; hasChildren: boolean }

const HIDDEN = new Set(['user_preferences_smart_lists', 'primeros_pasos']);
const toast = (detail: string) => window.dispatchEvent(new CustomEvent('show-toast', { detail }));

/** Dos listas con el mismo nombre en el mismo sitio (restos de una sincronización): se enseña la que tiene cosas. */
function withoutTwins(lists: CustomList[], counts: ListCounts): CustomList[] {
  const kept = new Map<string, CustomList>();
  for (const list of new Map(lists.map((l) => [l.id, l])).values()) {
    const key = `${(list.name || '').trim().toLowerCase()}_${list.parentId || 'root'}`;
    const twin = kept.get(key);
    if (!twin || counts.count(list.id) > counts.count(twin.id)) kept.set(key, list);
  }
  return [...kept.values()];
}

/** Tus listas y carpetas. Se ordenan arrastrando; hacia la derecha, se meten dentro de otra. */
export function ListHierarchy({ lists, currentView, onSelectView, counts, isEditMode, isMobile, expanded, onExpand, onAddInside, onOpenMenu }: ListHierarchyProps) {
  const updateList = useAppStore((state) => state.updateList);
  const reorderLists = useAppStore((state) => state.reorderLists);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [drop, setDrop] = useState<Drop | null>(null);
  const dropRef = useRef<Drop | null>(null);
  const point = (next: Drop | null) => { dropRef.current = next; setDrop(next); };

  const unique = useMemo(() => withoutTwins(lists, counts), [lists, counts]);
  const levelOf = (parentId?: string) => unique
    .filter((l) => (parentId ? l.parentId === parentId : !l.parentId) && !HIDDEN.has(l.id) && !l.isPinned)
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const nodes: Node[] = [];
  const walk = (parentId: string | undefined, depth: number) => {
    const siblings = levelOf(parentId);
    for (const list of siblings) {
      const hasChildren = depth < 6 && unique.some((l) => l.parentId === list.id && !l.isPinned);
      nodes.push({ list, depth, siblings, hasChildren });
      if (hasChildren && expanded[list.id]) walk(list.id, depth + 1);
    }
  };
  walk(undefined, 0);

  const onDrag = (list: CustomList, info: PanInfo) => {
    const scroller = document.querySelector<HTMLElement>('.sidebar-scroll-area');
    const box = scroller?.getBoundingClientRect();
    if (scroller && box) {
      if (info.point.y < box.top + 60) scroller.scrollTop -= 10;
      else if (info.point.y > box.bottom - 60) scroller.scrollTop += 10;
    }
    const row = document.elementsFromPoint(info.point.x, info.point.y)
      .find((el) => !el.closest(`[data-list-id="${list.id}"]`))?.closest('[data-list-id]');
    const targetId = row?.getAttribute('data-list-id');
    if (row && targetId) {
      const rect = row.getBoundingClientRect();
      // Meter dentro pide un gesto claro hacia la derecha; si no, la mitad de arriba es «antes» y la de abajo «después».
      point({ targetId, position: info.offset.x > 36 ? 'inside' : (info.point.y - rect.top) / rect.height < 0.5 ? 'before' : 'after' });
      return;
    }
    const last = [...document.querySelectorAll<HTMLElement>('.my-lists [data-list-id]')].filter((r) => r.dataset.listId !== list.id).pop();
    point(last && info.point.y > last.getBoundingClientRect().bottom ? { targetId: last.dataset.listId!, position: 'after' } : null);
  };

  const onDragEnd = (node: Node, info: PanInfo) => {
    const { list, siblings } = node;
    const target = dropRef.current;
    setDraggingId(null);
    point(null);
    const over = target && lists.find((l) => l.id === target.targetId);
    if (target && over) {
      for (let up: CustomList | undefined = over; up?.parentId; up = lists.find((l) => l.id === up!.parentId)) if (up.parentId === list.id) return;
      if (target.position === 'inside') {
        updateList(list.id, { parentId: over.id });
        onExpand(over.id, true);
        toast(`«${list.name}» está ahora dentro de «${over.name}»`);
        return;
      }
      const order = levelOf(over.parentId).filter((l) => l.id !== list.id);
      order.splice(order.findIndex((l) => l.id === over.id) + (target.position === 'after' ? 1 : 0), 0, list);
      reorderLists(order.map((l) => l.id), over.parentId);
      return;
    }
    if (Math.abs(info.offset.x) <= 40 || Math.abs(info.offset.y) >= 40) return;
    const previous = siblings[siblings.indexOf(list) - 1];
    if (info.offset.x > 0 && previous) {
      updateList(list.id, { parentId: previous.id });
      onExpand(previous.id, true);
      toast(`«${list.name}» está ahora dentro de «${previous.name}»`);
    } else if (info.offset.x < 0 && list.parentId) {
      const parent = lists.find((l) => l.id === list.parentId);
      updateList(list.id, { parentId: parent?.parentId });
      toast(`«${list.name}» ha salido de «${parent?.name ?? 'su carpeta'}»`);
    }
  };

  return nodes.map((node) => {
    const { list, depth, siblings, hasChildren } = node;
    const isOpen = Boolean(expanded[list.id]);
    const suggested = getSuggestedListIconAndColor(list.name);
    const icon = list.isFolder ? (isOpen ? FolderOpen : Folder) : getAutoListIcon(list.icon, list.name);
    const menu: RowMenuTarget = { kind: 'list', list, previous: siblings[siblings.indexOf(list) - 1] };
    const canOpen = hasChildren || list.isFolder;
    return (
      <div key={list.id} className="list-node" data-dragging={draggingId === list.id || undefined} style={{ '--depth': depth } as CSSProperties}>
        <ListRow
          data-list-id={list.id} data-list-name={list.name} data-nested={depth > 0 || undefined}
          data-drop={drop?.targetId === list.id ? drop.position : undefined}
          mark={<ListMark icon={icon} color={list.color || suggested?.color || '#0a84ff'} small={depth > 0} />}
          name={list.name} hint={counts.hint(list) ?? (list.isShared ? { text: 'Compartida' } : null)}
          count={list.isFolder ? 0 : counts.count(list.id)}
          active={currentView === `list_${list.id}` || currentView === `folder_${list.id}`}
          onSelect={() => { if (isEditMode) { onOpenMenu(menu, document.querySelector<HTMLElement>(`.my-lists [data-list-id="${list.id}"]`)!); return; } if (list.isFolder) onExpand(list.id, !isOpen); onSelectView(`${list.isFolder ? 'folder' : 'list'}_${list.id}`); }}
          onMenu={(el) => onOpenMenu(menu, el)}
          {...(list.isFolder
            ? { onDragOver: (e: React.DragEvent) => { if (!hasTaskDragPayload(e)) return; e.preventDefault(); if (!isOpen) onExpand(list.id, true); } }
            : taskDropTarget('list', list.id))}
          drag={!isMobile || isEditMode} dragSnapToOrigin
          onDragStart={() => setDraggingId(list.id)} onDrag={(_, info) => onDrag(list, info)} onDragEnd={(_, info) => onDragEnd(node, info)}
        >
          {(isEditMode || !isMobile) && (
            <button type="button" className={`row-icon-btn${isEditMode ? '' : ' on-hover'}`} title={`Opciones de «${list.name}»`} aria-label={`Opciones de «${list.name}»`} onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => { e.stopPropagation(); onOpenMenu(menu, e.currentTarget.closest<HTMLElement>('.list-row')!); }}><MoreHorizontal size={17} /></button>
          )}
          {canOpen && (
            <button type="button" className="row-icon-btn folder-toggle" data-open={isOpen || undefined} aria-expanded={isOpen} title={isOpen ? 'Plegar' : 'Desplegar'} aria-label={`${isOpen ? 'Plegar' : 'Desplegar'} «${list.name}»`}
              onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); onExpand(list.id, !isOpen); }}><ChevronRight size={17} /></button>
          )}
          {isEditMode && <span className="row-grip" aria-hidden="true"><GripVertical size={18} /></span>}
        </ListRow>
        {list.isFolder && isOpen && !hasChildren && (
          <button type="button" className="folder-empty" onClick={() => onAddInside(list.id)}>Carpeta vacía. <span>Crear una lista dentro</span></button>
        )}
      </div>
    );
  });
}
