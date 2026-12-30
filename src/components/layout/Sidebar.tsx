import { useEffect, useMemo, useRef, useState } from 'react';
import { Inbox, Plus, Rocket, Search, Trash2, User } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { useTemporalNavigationStore } from '../../store/useTemporalNavigationStore';
import { HapticService } from '../../services/HapticService';
import { QuickAddBar } from '../ui/QuickAddBar';
import { ListConfigModal } from './ListConfigModal';
import { CycleConfigModal } from './CycleConfigModal';
import { ManageListsModal } from './ManageListsModal';
import { isCaducidadesList, isQueHeHechoList } from '../../utils/specialLists';
import { buildListCounts } from '../../utils/listCounts';
import { calculateCycleRoutineStatus } from '../../utils/cycleRoutineStatus';
import { capitalize } from '../../utils/format';
import { getUserEmail } from '../../utils/userIdentity';
import { modShortcut } from '../../utils/platform';
import './Layout.css';

import { ListHierarchy } from './sidebar/ListHierarchy';
import { ListMark, ListRow, taskDropTarget } from './sidebar/ListRow';
import { ListRowMenu, type RowMenuTarget } from './sidebar/ListRowMenu';
import { HomeToday } from './sidebar/HomeToday';
import { PinnedListsSection } from './sidebar/PinnedListsSection';
import { SmartListsGrid } from './sidebar/SmartListsGrid';
import { CyclesListSection } from './sidebar/CyclesListSection';
import { TagsSection } from './sidebar/TagsSection';
import { AccountMenu } from './sidebar/AccountMenu';

interface SidebarProps {
  currentView: string;
  onSelectView: (view: string) => void;
  /** Abre el editor completo con lo ya escrito. */
  onOpenNewTask: (title?: string) => void;
  isMobile: boolean;
}

/** La pantalla de listas: qué día es, qué toca, y todo lo demás a un toque. En el ordenador, la columna de la izquierda. */
export function Sidebar({ currentView, onSelectView, onOpenNewTask, isMobile }: SidebarProps) {
  const today = useTemporalNavigationStore((state) => state.today);
  const lists = useAppStore((state) => state.lists);
  const cycles = useAppStore((state) => state.cycles);
  const listSections = useAppStore((state) => state.listSections);
  const tasks = useAppStore((state) => state.tasks);
  const smartListVisibility = useAppStore((state) => state.smartListVisibility);
  const pinnedSmartLists = useAppStore((state) => state.pinnedSmartLists) || [];
  const cycleVisibility = useAppStore((state) => state.cycleVisibility);
  const globalCyclesEnabled = useAppStore((state) => state.globalCyclesEnabled);
  const syncStatus = useAppStore((state) => state.syncStatus);
  const displayName = useAppStore((state) => state.displayName);
  const isGuest = useAppStore((state) => !state.token || state.token.startsWith('local_offline'));
  const { toggleSmartList, togglePinSmartList, toggleCycleVisibility, updateList } = useAppStore.getState();

  const counts = useMemo(() => buildListCounts({ tasks, lists: lists || [], cycles, listSections, now: new Date(today) }), [tasks, lists, cycles, listSections, today]);
  const dailyLeft = useMemo(() => {
    const day = cycles.find((c) => c.id === 'cycle_day');
    return day ? calculateCycleRoutineStatus({ tasks, cycles, listSections, lists, currentCycle: day, cycleRoutineMode: 'only_section' }).ownPending : 0;
  }, [tasks, cycles, listSections, lists]);

  const [isEditMode, setIsEditMode] = useState(false);
  const [isEditCyclesMode, setIsEditCyclesMode] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const expand = (id: string, open: boolean) => setExpanded((now) => ({ ...now, [id]: open }));

  // Hoja de crear o editar una lista.
  const [config, setConfig] = useState<{ open: boolean; listId?: string; parentId?: string; folder?: boolean }>({ open: false });
  const editList = (listId: string) => setConfig({ open: true, listId });
  const addList = (parentId?: string, folder = false) => { if (parentId) expand(parentId, true); setConfig({ open: true, parentId, folder }); };
  const [isCycleModalOpen, setIsCycleModalOpen] = useState(false);
  const [isManageListsOpen, setIsManageListsOpen] = useState(false);
  useEffect(() => {
    const open = () => setIsManageListsOpen(true);
    window.addEventListener('open-manage-lists-modal', open);
    return () => window.removeEventListener('open-manage-lists-modal', open);
  }, []);

  // Menú de una fila (mantener pulsada o clic derecho). Se conserva a quién pertenece mientras se cierra.
  const [rowMenu, setRowMenu] = useState<{ open: boolean; target: RowMenuTarget | null }>({ open: false, target: null });
  const rowAnchor = useRef<HTMLElement | null>(null);
  const openRowMenu = (target: RowMenuTarget, el: HTMLElement) => { rowAnchor.current = el; setRowMenu({ open: true, target }); };

  const [isAccountOpen, setIsAccountOpen] = useState(false);
  const accountRef = useRef<HTMLButtonElement>(null);
  // Al cambiar de vista se cierra el menú de la cuenta (se ajusta durante el render).
  const [viewAtOpen, setViewAtOpen] = useState(currentView);
  if (viewAtOpen !== currentView) { setViewAtOpen(currentView); setIsAccountOpen(false); }

  // En el móvil esta pantalla y la lista no se ven a la vez: aquí no hay nada elegido.
  const activeView = isMobile ? '' : currentView;
  const date = new Date(today);
  const initial = (displayName || getUserEmail() || '').trim().charAt(0).toUpperCase();
  const hasOnboarding = lists.some((l) => l.id === 'primeros_pasos' && !l.isPinned) && !pinnedSmartLists.includes('smart_primeros_pasos') && (counts.count('smart_primeros_pasos') > 0 || isEditMode);
  // Caducidades y «Qué he hecho» vienen de serie: sin nada dentro no ocupan sitio.
  const visibleLists = (lists || []).filter((l) => isEditMode || !(isCaducidadesList(l.id, l) || isQueHeHechoList(l.id, l)) || counts.count(l.id) > 0 || l.isPinned);
  const trashed = useMemo(() => Object.values(tasks || {}).filter((t) => t.deleted_at).length, [tasks]);

  return (
    <aside className="sidebar" aria-label="Listas">
      <header className="sidebar-header" data-scrolled={isScrolled || undefined}>
        <div className="home-date">
          <h2>{capitalize(date.toLocaleDateString('es-ES', { weekday: 'long' }))}</h2>
          <p>{date.toLocaleDateString('es-ES', { day: 'numeric', month: 'long' })}</p>
        </div>
        <button
          type="button" className="bar-btn" data-testid="sidebar-search-btn" title={`Buscar (${modShortcut('K')})`} aria-label="Buscar"
          onClick={() => { HapticService.selection(); window.dispatchEvent(new CustomEvent('open-command-palette')); }}
        ><Search size={19} strokeWidth={2.2} /></button>
        <button
          ref={accountRef} type="button" className="bar-btn user-profile-trigger" data-testid="user-profile-trigger" title={displayName || (isGuest ? 'Sin cuenta' : getUserEmail())}
          aria-label="Cuenta y ajustes" aria-haspopup="dialog" aria-expanded={isAccountOpen}
          onClick={() => { HapticService.selection(); setIsAccountOpen((open) => !open); }}
        >
          {initial || <User size={19} strokeWidth={2.2} aria-hidden="true" />}
          {/* Sincronizado es lo normal y no se dice; solo se avisa si algo falla. */}
          {(syncStatus === 'error' || syncStatus === 'offline' || syncStatus === 'paused') && !isGuest && <span className="account-dot" data-state={syncStatus} aria-hidden="true" />}
        </button>
      </header>
      <AccountMenu isOpen={isAccountOpen} onClose={() => setIsAccountOpen(false)} anchorRef={accountRef} isMobile={isMobile} onOpenManageLists={() => setIsManageListsOpen(true)} onSelectView={onSelectView} />

      <div className="sidebar-content sidebar-scroll-area" onScroll={(e) => setIsScrolled(e.currentTarget.scrollTop > 6)}>
        <PinnedListsSection
          pinnedSmartLists={pinnedSmartLists} lists={lists} smartListVisibility={smartListVisibility} isEditMode={isEditMode} currentView={activeView} onSelectView={onSelectView}
          onUnpinSmart={togglePinSmartList} onUnpinList={(id) => updateList(id, { isPinned: false })} counts={counts} onOpenMenu={openRowMenu}
        />
        {isMobile && !isEditMode && smartListVisibility.smart_today && !pinnedSmartLists.includes('smart_today') && (
          <HomeToday tasks={counts.dueToday} lists={lists} dailyLeft={dailyLeft} onOpen={onSelectView} />
        )}
        <SmartListsGrid
          withoutToday={isMobile} smartListVisibility={smartListVisibility} pinnedSmartLists={pinnedSmartLists} isEditMode={isEditMode} currentView={activeView} onSelectView={onSelectView}
          toggleSmartList={toggleSmartList} togglePinSmartList={togglePinSmartList} getTaskCount={counts.count}
        />

        <section className="home-section my-lists" aria-labelledby="home-lists">
          <div className="home-heading">
            <h2 id="home-lists">Mis listas</h2>
            <button type="button" className="home-text-btn" aria-pressed={isEditMode} onClick={() => { HapticService.selection(); setIsEditMode(!isEditMode); }}>{isEditMode ? 'Hecho' : 'Editar'}</button>
            <button type="button" className="home-add" title="Añadir lista" aria-label="Añadir lista" onClick={() => { HapticService.selection(); addList(); }}><Plus size={18} strokeWidth={2.4} /></button>
          </div>
          <div className="home-card ios-list-block">
            {hasOnboarding && (
              <ListRow
                mark={<ListMark icon={Rocket} color="#ff2d55" />} name="Primeros pasos" count={counts.count('smart_primeros_pasos')}
                active={activeView === 'smart_primeros_pasos' || activeView === 'list_primeros_pasos'} onSelect={() => onSelectView('smart_primeros_pasos')}
              >
                {isEditMode && <button type="button" className="row-icon-btn is-danger" aria-label="Quitar «Primeros pasos»" title="Quitar" onClick={(e) => { e.stopPropagation(); useAppStore.getState().dismissOnboarding(); }}><Trash2 size={17} /></button>}
              </ListRow>
            )}
            <ListRow
              mark={<ListMark icon={Inbox} color="#0a84ff" />} name="Bandeja de entrada" count={counts.count('inbox')} active={activeView === 'list_inbox'}
              onSelect={() => onSelectView('list_inbox')} {...taskDropTarget('list', 'inbox')}
            />
            <ListHierarchy
              lists={visibleLists} currentView={activeView} onSelectView={onSelectView} counts={counts} isEditMode={isEditMode} isMobile={isMobile}
              expanded={expanded} onExpand={expand} onAddInside={(id) => addList(id)} onOpenMenu={openRowMenu}
            />
          </div>
        </section>

        <TagsSection currentView={activeView} onSelectView={onSelectView} />
        <CyclesListSection
          globalCyclesEnabled={globalCyclesEnabled} cycles={cycles} cycleVisibility={cycleVisibility} isEditCyclesMode={isEditCyclesMode} setIsEditCyclesMode={setIsEditCyclesMode}
          currentView={activeView} onSelectView={onSelectView} toggleCycleVisibility={toggleCycleVisibility} setIsCycleModalOpen={setIsCycleModalOpen} tasks={tasks}
        />

        <div className="home-card ios-list-block home-trash">
          <ListRow mark={<ListMark icon={Trash2} color="#8e8e93" />} name="Papelera" count={trashed} active={activeView === 'TRASH'} onSelect={() => onSelectView('TRASH')} {...taskDropTarget('trash', 'trash')} />
        </div>
      </div>

      {/* En el ordenador la lista ya tiene la suya a la vista. */}
      {isMobile && <div className="dock"><QuickAddBar currentView="smart_home" onExpandDrawer={onOpenNewTask} /></div>}

      <ListRowMenu
        target={rowMenu.target} open={rowMenu.open} onClose={() => setRowMenu((now) => ({ ...now, open: false }))} isMobile={isMobile} anchorRef={rowAnchor}
        onEditList={editList} onAddInside={addList} onNested={(id) => expand(id, true)} onSelectView={onSelectView}
      />
      <ListConfigModal
        isOpen={config.open} onClose={() => setConfig((now) => ({ ...now, open: false }))} listId={config.listId} parentId={config.parentId} defaultIsFolder={Boolean(config.folder)}
        onCreated={(id) => onSelectView(`list_${id}`)}
      />
      <ManageListsModal isOpen={isManageListsOpen} onClose={() => setIsManageListsOpen(false)} onEditList={editList} onCreateList={(isFolder) => addList(undefined, Boolean(isFolder))} />
      <CycleConfigModal isOpen={isCycleModalOpen} onClose={() => setIsCycleModalOpen(false)} onSuccess={(id) => { setIsCycleModalOpen(false); onSelectView(id); }} />
    </aside>
  );
}
