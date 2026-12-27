import { useMemo, useState } from 'react';
import { Folder, Search } from 'lucide-react';
import type { ListSection } from '../../models/Task';
import { useAppStore } from '../../store/useAppStore';
import { getAutoListIcon } from '../../constants/icons';
import { formatSectionTitle, humanizeInternalName } from '../../utils/sectionRoutine';
import { buildAllMoveDestinations } from '../../utils/taskMove';
import { ListMark } from '../layout/sidebar/ListRow';

export interface Destination { listId?: string; sectionId: string | null; cycleId?: string | null }

interface DestinationListProps {
  sections: ListSection[];
  currentListId?: string;
  /** Con secciones, cada lista enseña las suyas debajo. */
  withSections?: boolean;
  onPick: (destination: Destination) => void;
}

const plain = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Adónde va: tus listas y, si se pide, sus secciones. La misma para un recordatorio, una sección o varios a la vez. */
export function DestinationList({ sections, currentListId, withSections = false, onPick }: DestinationListProps) {
  const lists = useAppStore((state) => state.lists);
  const [query, setQuery] = useState('');
  const groups = useMemo(() => buildAllMoveDestinations(lists || [], sections, currentListId), [lists, sections, currentListId]);
  const wanted = plain(query.trim());
  const shown = groups
    .map((group) => {
      const all = !wanted || plain(group.listName).includes(wanted);
      return { ...group, sections: withSections ? group.sections.filter((s) => all || plain(s.label).includes(wanted)) : [], all };
    })
    .filter((group) => group.all || group.sections.length > 0);

  return (
    <>
      {groups.length > 7 && (
        <label className="menu-search">
          <Search size={17} aria-hidden="true" />
          <input type="search" value={query} placeholder="Buscar lista" aria-label="Buscar lista" autoComplete="off" onChange={(e) => setQuery(e.target.value)} />
        </label>
      )}
      {withSections && !wanted && (
        <button type="button" className="ios-dropdown-item" onClick={() => onPick({ sectionId: null, cycleId: null })}>
          <Folder size={19} /><span className="menu-item-label">Sin sección</span>
        </button>
      )}
      {shown.map((group) => {
        const list = lists.find((l) => l.id === group.listId);
        const mark = <ListMark icon={getAutoListIcon(group.listId === 'inbox' ? 'inbox' : list?.icon, group.listName)} color={group.listColor} small />;
        if (!withSections || group.sections.length === 0) {
          return (
            <button key={group.listId} type="button" className="ios-dropdown-item" onClick={() => onPick({ listId: group.listId, sectionId: null })}>
              {mark}<span className="menu-item-label">{group.listName}</span>
            </button>
          );
        }
        return (
          <div key={group.listId} className="menu-group" role="group" aria-label={group.listName}>
            <button type="button" className="ios-dropdown-item" onClick={() => onPick({ listId: group.listId, sectionId: null })}>
              {mark}<span className="menu-item-label"><strong>{group.listName}</strong></span>
            </button>
            {group.sections.map((section) => (
              <button key={section.key} type="button" className="ios-dropdown-item is-nested" data-depth={section.isChild ? 2 : 1} onClick={() => onPick({ listId: group.listId, sectionId: section.sectionId, cycleId: section.cycleId })}>
                <span className="menu-item-label">{humanizeInternalName(formatSectionTitle(section.label))}</span>
              </button>
            ))}
          </div>
        );
      })}
      {shown.length === 0 && <p className="menu-empty">Ninguna lista se llama así</p>}
    </>
  );
}
