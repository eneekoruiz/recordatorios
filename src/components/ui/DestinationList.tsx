import { useMemo, useState } from 'react';
import { Check, Folder, Plus, Search } from 'lucide-react';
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
  /** Para elegir el sitio de un recordatorio: marca el actual, deja crear una sección y solo enseña las que existen. */
  onCreateSection?: (listId: string, name: string) => void;
  currentSectionId?: string;
}

const plain = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Adónde va: tus listas y, si se pide, sus secciones. La misma para un recordatorio, una sección o varios a la vez. */
export function DestinationList({ sections, currentListId, withSections = false, onPick, onCreateSection, currentSectionId }: DestinationListProps) {
  const lists = useAppStore((state) => state.lists);
  const [query, setQuery] = useState('');
  const [sectionName, setSectionName] = useState('');
  const groups = useMemo(() => buildAllMoveDestinations(lists || [], sections, currentListId), [lists, sections, currentListId]);
  const wanted = plain(query.trim());
  const shown = groups
    .map((group) => {
      const all = !wanted || plain(group.listName).includes(wanted);
      return { ...group, sections: withSections ? group.sections.filter((s) => (all || plain(s.label).includes(wanted)) && (!onCreateSection || s.sectionId)) : [], all };
    })
    .filter((group) => group.all || group.sections.length > 0);

  const here = (listId: string, sectionId?: string | null) => onCreateSection && listId === currentListId && (sectionId || undefined) === currentSectionId && <Check size={18} strokeWidth={2.4} className="list-menu-check" aria-label="Aquí está ahora" />;

  return (
    <>
      {groups.length > 7 && (
        <label className="menu-search">
          <Search size={17} aria-hidden="true" />
          <input type="search" value={query} placeholder="Buscar lista" aria-label="Buscar lista" autoComplete="off" onChange={(e) => setQuery(e.target.value)} />
        </label>
      )}
      {withSections && !wanted && !onCreateSection && (
        <button type="button" className="ios-dropdown-item" onClick={() => onPick({ sectionId: null, cycleId: null })}>
          <Folder size={19} /><span className="menu-item-label">Sin sección</span>
        </button>
      )}
      {shown.map((group) => {
        const list = lists.find((l) => l.id === group.listId);
        const mark = <ListMark icon={getAutoListIcon(group.listId === 'inbox' ? 'inbox' : list?.icon, group.listName)} color={group.listColor} small />;
        const canCreate = Boolean(onCreateSection && withSections && !wanted && group.listId === currentListId && group.listId !== 'inbox');
        if (!withSections || (group.sections.length === 0 && !canCreate)) {
          return (
            <button key={group.listId} type="button" className="ios-dropdown-item" onClick={() => onPick({ listId: group.listId, sectionId: null })}>
              {mark}<span className="menu-item-label">{group.listName}</span>{here(group.listId)}
            </button>
          );
        }
        return (
          <div key={group.listId} className="menu-group" role="group" aria-label={group.listName}>
            <button type="button" className="ios-dropdown-item" onClick={() => onPick({ listId: group.listId, sectionId: null })}>
              {mark}<span className="menu-item-label"><strong>{group.listName}</strong></span>{here(group.listId)}
            </button>
            {group.sections.map((section) => (
              <button key={section.key} type="button" className="ios-dropdown-item is-nested" data-depth={section.isChild ? 2 : 1} onClick={() => onPick({ listId: group.listId, sectionId: section.sectionId, cycleId: section.cycleId })}>
                <span className="menu-item-label">{humanizeInternalName(formatSectionTitle(section.label))}</span>{here(group.listId, section.sectionId)}
              </button>
            ))}
            {canCreate && (
              <form className="ios-dropdown-item is-nested menu-new" onSubmit={(e) => { e.preventDefault(); if (sectionName.trim()) onCreateSection!(group.listId, sectionName.trim()); }}>
                <input value={sectionName} placeholder="Nueva sección" aria-label={`Nueva sección en ${group.listName}`} enterKeyHint="done" autoComplete="off" onChange={(e) => setSectionName(e.target.value)} />
                {sectionName.trim() && <button type="submit" aria-label="Crear sección"><Plus size={19} strokeWidth={2.4} /></button>}
              </form>
            )}
          </div>
        );
      })}
      {shown.length === 0 && <p className="menu-empty">Ninguna lista se llama así</p>}
    </>
  );
}
