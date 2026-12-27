import { PinOff } from 'lucide-react';
import { getAutoListIcon } from '../../../constants/icons';
import { SMART_LISTS, SMART_LISTS_WITHOUT_COUNT } from '../../../constants/smartLists';
import type { CustomList } from '../../../models/Task';
import type { ListCounts } from '../../../utils/listCounts';
import { ListMark, ListRow, taskDropTarget } from './ListRow';
import type { RowMenuTarget } from './ListRowMenu';

interface PinnedListsSectionProps {
  pinnedSmartLists: string[];
  lists: CustomList[];
  smartListVisibility: Record<string, boolean>;
  isEditMode: boolean;
  currentView: string;
  onSelectView: (view: string) => void;
  onUnpinSmart: (id: string) => void;
  onUnpinList: (id: string) => void;
  counts: ListCounts;
  onOpenMenu: (target: RowMenuTarget, el: HTMLElement) => void;
}

/** Lo que se ha anclado, arriba del todo: con las mismas filas que el resto. */
export function PinnedListsSection({ pinnedSmartLists, lists, smartListVisibility, isEditMode, currentView, onSelectView, onUnpinSmart, onUnpinList, counts, onOpenMenu }: PinnedListsSectionProps) {
  const smart = pinnedSmartLists
    .map((id) => SMART_LISTS.find((s) => s.id === id))
    .filter((s): s is (typeof SMART_LISTS)[number] => Boolean(s))
    .filter((s) => (s.id !== 'smart_primeros_pasos' || counts.count(s.id) > 0) && (smartListVisibility[s.id] || isEditMode));
  const custom = lists.filter((l) => l.isPinned && l.id !== 'primeros_pasos');
  if (!smart.length && !custom.length) return null;
  const unpin = (name: string, action: () => void) => isEditMode && (
    <button type="button" className="row-icon-btn" aria-label={`Desanclar «${name}»`} title="Desanclar" onClick={(e) => { e.stopPropagation(); action(); }}><PinOff size={17} /></button>
  );
  return (
    <section className="home-section" aria-labelledby="home-pinned">
      <div className="home-heading"><h2 id="home-pinned">Ancladas</h2></div>
      <div className="home-card ios-list-block">
        {smart.map((s) => (
          <ListRow
            key={s.id} data-view-id={s.id} name={s.name} mark={<ListMark icon={s.icon} color={s.color} />}
            count={SMART_LISTS_WITHOUT_COUNT.has(s.id) ? 0 : counts.count(s.id)} active={currentView === s.id}
            onSelect={() => onSelectView(s.id)} onMenu={(el) => onOpenMenu({ kind: 'smart', id: s.id, name: s.name }, el)}
            {...(['smart_today', 'smart_flagged', 'smart_completed'].includes(s.id) ? taskDropTarget('smart', s.id) : null)}
          >{unpin(s.name, () => onUnpinSmart(s.id))}</ListRow>
        ))}
        {custom.map((l) => (
          <ListRow
            key={l.id} data-list-id={l.id} data-list-name={l.name} name={l.name} hint={counts.hint(l)}
            mark={<ListMark icon={getAutoListIcon(l.icon, l.name)} color={l.color || '#0a84ff'} />}
            count={l.isFolder ? 0 : counts.count(l.id)} active={currentView === `list_${l.id}`}
            onSelect={() => onSelectView(l.isFolder ? `folder_${l.id}` : `list_${l.id}`)} onMenu={(el) => onOpenMenu({ kind: 'list', list: l }, el)}
            {...(l.isFolder ? null : taskDropTarget('list', l.id))}
          >{unpin(l.name, () => onUnpinList(l.id))}</ListRow>
        ))}
      </div>
    </section>
  );
}
