import { useMemo, useState, type RefObject } from 'react';
import { Search } from 'lucide-react';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import type { TaskItem } from '../../models/Task';
import { useAppStore } from '../../store/useAppStore';
import { MenuSurface } from './MenuSurface';

const plain = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Elegir un recordatorio entre los que hay: se busca escribiendo. */
export function TaskPicker({ open, onClose, tasks, onPick, anchorRef, title, empty = 'No hay ninguno que elegir' }: { open: boolean; onClose: () => void; tasks: TaskItem[]; onPick: (id: string) => void; anchorRef: RefObject<HTMLElement | null>; title: string; empty?: string }) {
  const phone = useMediaQuery('(max-width: 768px)');
  const lists = useAppStore((state) => state.lists);
  const [query, setQuery] = useState('');
  const shown = useMemo(() => {
    const wanted = plain(query.trim());
    return tasks.filter((t) => t.title && (!wanted || plain(t.title).includes(wanted))).slice(0, 40);
  }, [query, tasks]);
  return (
    <MenuSurface open={open} onClose={onClose} asSheet={phone} anchorRef={anchorRef} width={340} label={title} title={title}>
      {tasks.length > 7 && (
        <label className="menu-search">
          <Search size={17} aria-hidden="true" />
          <input type="search" value={query} placeholder="Buscar recordatorio" aria-label="Buscar recordatorio" autoComplete="off" onChange={(e) => setQuery(e.target.value)} />
        </label>
      )}
      {shown.map((task) => (
        <button key={task.id} type="button" className="ios-dropdown-item" onClick={() => onPick(task.id)}>
          <span className="menu-item-label">{task.title}</span>
          <span className="menu-item-detail">{lists.find((l) => l.id === task.categoryId)?.name}</span>
        </button>
      ))}
      {!shown.length && <p className="menu-empty">{query ? 'Ninguno se llama así' : empty}</p>}
    </MenuSurface>
  );
}
