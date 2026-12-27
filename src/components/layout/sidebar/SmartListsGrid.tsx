import type { CSSProperties } from 'react';
import { Check, Pin } from 'lucide-react';
import { SMART_LISTS, SMART_LISTS_WITHOUT_COUNT } from '../../../constants/smartLists';
import { ListMark, taskDropTarget } from './ListRow';

interface SmartListsGridProps {
  /** En el móvil, «Hoy» tiene su propia tarjeta encima de estas. */
  withoutToday: boolean;
  smartListVisibility: Record<string, boolean>;
  pinnedSmartLists: string[];
  isEditMode: boolean;
  currentView: string;
  onSelectView: (view: string) => void;
  toggleSmartList: (id: string) => void;
  togglePinSmartList: (id: string) => void;
  getTaskCount: (id: string) => number;
}

/** Programados, Todos, Con marca, Calendario… En «Editar» se elige cuáles salen y cuáles van ancladas. */
export function SmartListsGrid({ withoutToday, smartListVisibility, pinnedSmartLists, isEditMode, currentView, onSelectView, toggleSmartList, togglePinSmartList, getTaskCount }: SmartListsGridProps) {
  const shown = SMART_LISTS.filter((list) => {
    if (pinnedSmartLists.includes(list.id)) return false;
    if (list.id === 'smart_today' && withoutToday && !isEditMode) return false;
    if (list.id === 'smart_primeros_pasos' && !getTaskCount(list.id) && !isEditMode) return false;
    return smartListVisibility[list.id] || isEditMode;
  });
  if (!shown.length) return null;
  return (
    <div className="home-tiles">
      {shown.map((list) => {
        const visible = Boolean(smartListVisibility[list.id]);
        const count = SMART_LISTS_WITHOUT_COUNT.has(list.id) ? 0 : getTaskCount(list.id);
        const canDrop = ['smart_today', 'smart_flagged', 'smart_completed'].includes(list.id);
        return (
          <div key={list.id} className="home-tile" data-hidden={isEditMode && !visible ? '' : undefined} style={{ '--tint': list.color } as CSSProperties} {...(canDrop ? taskDropTarget('smart', list.id) : null)}>
            <button
              type="button"
              className={`ios-smart-card${!isEditMode && currentView === list.id ? ' is-active' : ''}`}
              data-view-id={list.id}
              aria-pressed={isEditMode ? visible : undefined}
              aria-current={!isEditMode && currentView === list.id ? 'page' : undefined}
              onClick={() => (isEditMode ? toggleSmartList(list.id) : onSelectView(list.id))}
            >
              <ListMark icon={list.icon} color={list.color} />
              <h3>{list.name}</h3>
              {isEditMode
                ? <span className="pick-dot" data-on={visible || undefined} aria-hidden="true"><Check size={13} strokeWidth={3} /></span>
                : count > 0 && <span className="count">{count}</span>}
            </button>
            {isEditMode && visible && (
              <button type="button" className="tile-pin" aria-label={`Anclar «${list.name}» arriba`} title="Anclar arriba" onClick={() => togglePinSmartList(list.id)}><Pin size={16} /></button>
            )}
          </div>
        );
      })}
    </div>
  );
}
