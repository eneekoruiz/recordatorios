import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { hasTaskDragPayload, extractDraggedTaskId, handleSidebarTaskDrop } from '../../utils/sidebarDrop';
import { 
  Plus,
  Trash2,
  MoreHorizontal,
  Inbox,
  Rocket,
  Search,
  X, User } from 'lucide-react';
import { motion } from 'framer-motion';
import { useAppStore, isTaskCompleted } from '../../store/useAppStore';
import { useTemporalNavigationStore } from '../../store/useTemporalNavigationStore';
import { isCompletedInCurrentPeriod } from '../../services/TaskService';
import { SoundService } from '../../services/SoundService';
import { HapticService } from '../../services/HapticService';
import { HomeAskBar } from './HomeAskBar';
import { ListConfigModal } from './ListConfigModal';
import { CycleConfigModal } from './CycleConfigModal';
import { ManageListsModal } from './ManageListsModal';
import { AppLogo } from '../ui/AppLogo';
import { isQueHeHechoList, isCaducidadesList, isGymList } from '../../utils/specialLists';
import { getTrainingDayPlan } from '../../utils/trainingDays';
import './Layout.css';

// Modular sidebar subcomponents
import { ListHierarchy } from './sidebar/ListHierarchy';
import { PinnedListsSection } from './sidebar/PinnedListsSection';
import { SmartListsGrid } from './sidebar/SmartListsGrid';
import { CyclesListSection } from './sidebar/CyclesListSection';
import { withoutUnusedRoutines } from '../../utils/gymExercises';
import { TagsSection } from './sidebar/TagsSection';
import { matchesSmartFilter } from '../../utils/listOptions';
import { UserProfileDropdown } from './sidebar/UserProfileDropdown';
import { getUserEmail } from '../../utils/userIdentity';
import { modShortcut } from '../../utils/platform';

interface SidebarProps {
  currentView: string;
  onSelectView: (view: string) => void;
}

export function Sidebar({ currentView, onSelectView }: SidebarProps) {
  const today = useTemporalNavigationStore(state => state.today);
  const lists = useAppStore((state) => state.lists);
  const cycles = useAppStore((state) => state.cycles);
  const listSections = useAppStore((state) => state.listSections);
  const smartListVisibility = useAppStore((state) => state.smartListVisibility);
  const pinnedSmartLists = useAppStore((state) => state.pinnedSmartLists) || [];
  const toggleSmartList = useAppStore((state) => state.toggleSmartList);
  const togglePinSmartList = useAppStore((state) => state.togglePinSmartList);
  const dismissOnboarding = useAppStore((state) => state.dismissOnboarding);
  const tasks = useAppStore((state) => state.tasks);
  const cycleVisibility = useAppStore((state) => state.cycleVisibility);
  const toggleCycleVisibility = useAppStore((state) => state.toggleCycleVisibility);
  const globalCyclesEnabled = useAppStore((state) => state.globalCyclesEnabled);
  const syncStatus = useAppStore((state) => state.syncStatus);
  const lastSyncedAt = useAppStore((state) => state.lastSyncedAt);
  const theme = useAppStore((state) => state.theme) || 'light';
  const toggleTheme = useAppStore((state) => state.toggleTheme);
  const [hapticEnabled, setHapticEnabled] = useState(() => HapticService.enabled);
  
  const [activeMenuId, setActiveMenuId] = useState<string | null>(null);
  const [menuCoords, setMenuCoords] = useState<{ top: number; left: number } | null>(null);
  const isMobile = typeof window !== 'undefined' && window.innerWidth <= 768;
  const mobileItemStyle = {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    padding: '12px 16px',
    minHeight: 48,
    fontSize: '1rem',
    background: 'transparent',
    border: 'none',
    color: 'var(--text-primary)',
    textAlign: 'left' as const,
    cursor: 'pointer',
    borderRadius: 10,
    width: '100%'
  };
  
  const getTaskCount = (listId: string) => {
    const all = Object.values(tasks || {}).filter(t => !t.deleted_at);
    const isDone = (t: any) => isTaskCompleted(t) || isCompletedInCurrentPeriod(t, cycles, listSections, lists, new Date(today));
    const active = all.filter(t => !isDone(t));
    const todayStr = new Date().toDateString();
    
    switch (listId) {
      case 'smart_primeros_pasos':
        return active.filter(t => t.categoryId === 'primeros_pasos').length;
      case 'smart_today': 
        return active.filter(t => t.dueDate && new Date(t.dueDate).toDateString() === todayStr).length;
      case 'smart_scheduled': 
        return active.filter(t => t.dueDate && new Date(t.dueDate) > new Date()).length;
      case 'smart_all': 
        return withoutUnusedRoutines(active, lists, listSections).filter(t => t.categoryId !== 'primeros_pasos').length;
      case 'smart_flagged': 
        return active.filter(t => Boolean(t.flagged || (t.priority && t.priority !== 'none'))).length;
      case 'smart_completed': 
        return all.filter(t => isDone(t)).length;
      case 'smart_training':
      case 'smart_calendar':
        return 0; // el calendario no es una lista: no muestra recuento
      case 'smart_overdue': {
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        return active.filter(t => {
          if (!t.dueDate) return false;
          const d = new Date(t.dueDate);
          d.setHours(0, 0, 0, 0);
          return !isNaN(d.getTime()) && d < today;
        }).length;
      }
      default: {
        const cleanListId = listId.replace('list_', '').replace('folder_', '');
        const targetList = lists?.find(l => l.id === cleanListId);
        if (targetList?.smartFilter) return active.filter(t => matchesSmartFilter(t, targetList.smartFilter!)).length;
        const isQueHeHecho = isQueHeHechoList(cleanListId, targetList);
        const shouldCountAll = isQueHeHecho || Boolean(targetList?.showCompleted);
        const taskPool = shouldCountAll ? all : active;
          if (isQueHeHecho) return taskPool.filter(t => t.categoryId === 'que_he_hecho' || t.categoryId === cleanListId).length;
        // Gimnasio por días: lo que queda de la sesión de hoy, como en su cabecera (no la suma de todas las rutinas).
        if (targetList && isGymList(cleanListId, targetList)) {
          const plan = getTrainingDayPlan(targetList.id, listSections, all);
          if (plan) {
            const parentOf = new Map(listSections.filter(sec => sec.parentId).map(sec => [sec.id, sec.parentId as string]));
            const rootOf = (id?: string) => { let cur = id; for (let i = 0; cur && parentOf.has(cur) && i < 10; i++) cur = parentOf.get(cur); return cur; };
            const today = new Set([plan.currentId, ...plan.sharedSectionIds]);
            return active.filter(t => t.categoryId === targetList.id && !t.parentId && !t.isRest && today.has(rootOf(t.sectionId) || '')).length;
          }
        }

        const descendantListIds = new Set<string>([cleanListId]);
        const queue = [cleanListId];
        while (queue.length > 0) {
          const currId = queue.shift()!;
          const children = lists?.filter(l => l.parentId === currId) || [];
          children.forEach(c => {
            descendantListIds.add(c.id);
            queue.push(c.id);
          });
        }
        return taskPool.filter(t => {
          if (t.categoryId === 'primeros_pasos') return false;
          const catId = t.categoryId || (t as any).category_id;
          return catId && descendantListIds.has(catId);
        }).length;
      }
    }
  };

  const isGuest = useAppStore((state) => !state.token || state.token.startsWith('local_offline'));
  const displayName = useAppStore((state) => state.displayName);
  const user = {
    name: displayName || (isGuest ? 'Sin cuenta' : 'Tu cuenta'),
    email: isGuest ? 'Datos solo en este dispositivo' : getUserEmail(),
  };
  // Inicial del avatar: la del nombre si lo hay; si no, la del email.
  const avatarInitial = (displayName || getUserEmail() || '').trim().charAt(0).toUpperCase();

  const [isEditMode, setIsEditMode] = useState(false);
  const [isEditCyclesMode, setIsEditCyclesMode] = useState(false);
  
  const [isListConfigOpen, setIsListConfigOpen] = useState(false);
  const [isCycleModalOpen, setIsCycleModalOpen] = useState(false);
  const [editingListId, setEditingListId] = useState<string | undefined>(undefined);
  const [parentListId, setParentListId] = useState<string | undefined>(undefined);
  const [isNewFolderDefault, setIsNewFolderDefault] = useState(false);

  const [isManageListsOpen, setIsManageListsOpen] = useState(false);

  useEffect(() => {
    const handleOpen = () => setIsManageListsOpen(true);
    window.addEventListener('open-manage-lists-modal', handleOpen);
    return () => window.removeEventListener('open-manage-lists-modal', handleOpen);
  }, []);

  const [isProfileOpen, setIsProfileOpen] = useState(false);
  // Posición del menú de perfil: se mide al abrirlo (no se leen refs al renderizar).
  const [profileAnchor, setProfileAnchor] = useState<DOMRect | null>(null);
  const [isSearchExpanded, setIsSearchExpanded] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(SoundService.enabled);

  // Al cambiar de vista se cierra el menú de perfil (se ajusta durante el render).
  const [profileView, setProfileView] = useState(currentView);
  if (profileView !== currentView) {
    setProfileView(currentView);
    setIsProfileOpen(false);
  }

  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsSearchExpanded(false);
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, []);

  const handleAddList = () => {
    setEditingListId(undefined);
    setParentListId(undefined);
    setIsNewFolderDefault(false);
    setIsListConfigOpen(true);
  };

  return (
    <aside className="sidebar" onScroll={() => window.dispatchEvent(new Event('close-list-menus'))}>
      {/* 1 & 2. STICKY HEADER: COLLAPSIBLE CIRCULAR SEARCH + USER PROFILE */}
      <div className="sidebar-header" style={{ display: 'flex', flexDirection: 'row', flexWrap: 'nowrap', alignItems: 'center', justifyContent: 'space-between', gap: 6, padding: '14px 14px 10px', width: '100%', boxSizing: 'border-box' }}>
        {!isSearchExpanded ? (
          <>
            {/* Header Title / Logo */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0, flex: 1, overflow: 'hidden' }}>
              <AppLogo size={24} />
              <span style={{ fontSize: '1.20rem', fontWeight: 700, color: 'var(--text-primary)', letterSpacing: '-0.02em', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                Recordatorios
              </span>
            </div>

            {/* Actions: Editar + Circular Search Button + Profile Button */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
              <button
                type="button"
                className="apple-nav-text-btn"
                onClick={() => { HapticService.selection(); setIsEditMode(!isEditMode); }}
                aria-pressed={isEditMode}
                style={{
                  background: 'transparent',
                  border: 'none',
                  padding: '4px 4px',
                  minHeight: 32,
                  color: 'var(--accent-primary)',
                  fontSize: '0.96rem',
                  fontWeight: isEditMode ? 600 : 400,
                  cursor: 'pointer'
                }}
              >
                {isEditMode ? 'Hecho' : 'Editar'}
              </button>
              <button
                type="button"
                data-testid="sidebar-search-btn"
                onClick={() => {
                  HapticService.selection();
                  setIsSearchExpanded(true);
                }}
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: '50%',
                  background: 'var(--bg-elevated)',
                  border: '1px solid var(--border-subtle)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  color: 'var(--text-secondary)',
                  transition: 'background-color 0.18s ease, border-color 0.18s ease, color 0.18s ease, fill 0.18s ease, opacity 0.18s ease, transform 0.18s ease, box-shadow 0.18s ease',
                  overflow: 'hidden'
                }}
                title={`Buscar (${modShortcut('K')})`}
                aria-label="Buscar"
              >
                <Search size={15} style={{ flexShrink: 0 }} />
              </button>

              <div 
                className="user-profile-trigger"
                data-testid="user-profile-trigger"
                role="button"
                tabIndex={0}
                aria-haspopup="menu"
                aria-expanded={isProfileOpen}
                onClick={(e) => {
                  e.stopPropagation();
                  setProfileAnchor(e.currentTarget.getBoundingClientRect());
                  setIsProfileOpen((prev) => !prev);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    e.stopPropagation();
                    setProfileAnchor(e.currentTarget.getBoundingClientRect());
                    setIsProfileOpen((prev) => !prev);
                  }
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  cursor: 'pointer',
                  position: 'relative',
                  flexShrink: 0,
                  borderRadius: '50%',
                  padding: 1
                }}
                title={`${user.name} (${user.email})`}
              >
                <div style={{ position: 'relative' }}>
                  <div className="avatar" style={{
                    width: 32,
                    height: 32,
                    borderRadius: '50%',
                    background: 'var(--accent-blue)',
                    color: '#ffffff',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontWeight: 700,
                    fontSize: '0.82rem',
                    boxShadow: '0 2px 8px rgba(0,0,0,0.12)'
                  }}>
                    {avatarInitial || <User size={17} strokeWidth={2.4} aria-hidden="true" />}
                  </div>
                  {/* Sync status micro-dot */}
                  <span style={{
                    position: 'absolute',
                    bottom: -1,
                    right: -1,
                    width: 8,
                    height: 8,
                    borderRadius: '50%',
                    background: syncStatus === 'synced' ? '#34c759' : syncStatus === 'syncing' ? '#0a84ff' : syncStatus === 'error' ? '#ff3b30' : '#8e8e93',
                    border: '2px solid var(--bg-base)'
                  }} />
                </div>
              </div>
            </div>
          </>
        ) : (
          /* EXPANDED INLINE SEARCH BAR */
          <div style={{ display: 'flex', alignItems: 'center', width: '100%', gap: 8, animation: 'fadeIn 0.2s ease-out' }}>
            <div 
              data-testid="sidebar-search-expanded-bar"
              style={{
                flex: 1,
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border-subtle)',
                borderRadius: 10,
                padding: '6px 12px',
                cursor: 'pointer'
              }}
              onClick={() => {
                window.dispatchEvent(new CustomEvent('open-command-palette'));
                setIsSearchExpanded(false);
              }}
            >
              <Search size={15} color="var(--text-tertiary)" style={{ flexShrink: 0 }} />
              <span style={{ flex: 1, fontSize: '0.88rem', color: 'var(--text-tertiary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                Buscar...
              </span>
              <kbd style={{
                fontSize: '0.7rem',
                fontWeight: 650,
                color: 'var(--text-tertiary)',
                background: 'var(--bg-card)',
                padding: '2px 5px',
                borderRadius: 4,
                border: '1px solid var(--border-subtle)',
                flexShrink: 0
              }}>{modShortcut('K')}</kbd>
            </div>

            <button
              type="button"
              data-testid="sidebar-search-close-btn"
              onClick={(e) => {
                e.stopPropagation();
                setIsSearchExpanded(false);
              }}
              style={{
                width: 34,
                height: 34,
                borderRadius: '50%',
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border-subtle)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                color: 'var(--text-secondary)',
                flexShrink: 0
              }}
              title="Cerrar búsqueda"
            >
              <X size={15} />
            </button>
          </div>
        )}
      </div>

      {/* USER PROFILE DROPDOWN */}
      <UserProfileDropdown
        isOpen={isProfileOpen}
        onClose={() => setIsProfileOpen(false)}
        anchorRect={profileAnchor}
        user={user}
        syncStatus={syncStatus}
        lastSyncedAt={lastSyncedAt}
        soundEnabled={soundEnabled}
        setSoundEnabled={setSoundEnabled}
        hapticEnabled={hapticEnabled}
        setHapticEnabled={setHapticEnabled}
        theme={theme}
        toggleTheme={toggleTheme}
        setIsListConfigOpen={setIsListConfigOpen}
        setIsEditMode={setIsEditMode}
        onOpenManageLists={() => setIsManageListsOpen(true)}
        onSelectView={onSelectView}
      />

      {/* 3. SCROLLABLE AREA */}
      <div 
        className="sidebar-content sidebar-scroll-area" 
        onScroll={() => window.dispatchEvent(new Event('close-list-menus'))}
        style={{ 
          flex: 1, 
          overflowY: 'auto', 
          overflowX: 'hidden',
          WebkitOverflowScrolling: 'touch',
          overscrollBehaviorY: 'auto',
          display: 'flex', 
          flexDirection: 'column' 
        }}
      >
        {/* ANCLADAS (PINNED LISTS SECTION) */}
        <PinnedListsSection
          pinnedSmartLists={pinnedSmartLists}
          lists={lists}
          smartListVisibility={smartListVisibility}
          isEditMode={isEditMode}
          currentView={currentView}
          onSelectView={onSelectView}
          togglePinSmartList={togglePinSmartList}
          getTaskCount={getTaskCount}
          onOpenListConfig={(id) => { setEditingListId(id); setParentListId(undefined); setIsListConfigOpen(true); }}
        />

        {/* SMART LISTS GRID */}
        <SmartListsGrid
          smartListVisibility={smartListVisibility}
          pinnedSmartLists={pinnedSmartLists}
          isEditMode={isEditMode}
          setIsEditMode={setIsEditMode}
          currentView={currentView}
          onSelectView={onSelectView}
          toggleSmartList={toggleSmartList}
          togglePinSmartList={togglePinSmartList}
          getTaskCount={getTaskCount}
        />

        {/* MIS LISTAS */}
        <div className="categories-section" style={{ flexShrink: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 0 8px 0' }}>
            <span style={{ fontSize: '1.15rem', fontWeight: 700, color: 'var(--text-primary)', letterSpacing: '-0.01em' }}>Mis listas</span>
            <button
              type="button"
              onClick={() => {
                HapticService.selection();
                handleAddList();
              }}
              style={{
                background: 'transparent',
                border: 'none',
                color: 'var(--accent-primary)',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                cursor: 'pointer',
                padding: '4px 8px',
                borderRadius: 8,
                fontSize: '0.88rem',
                fontWeight: 600,
                transition: 'opacity 0.15s ease'
              }}
              title="Crear nueva lista"
              aria-label="Añadir lista"
            >
              <Plus size={16} strokeWidth={2.4} />
              <span>Añadir lista</span>
            </button>
          </div>
          <div className="ios-list-block">
            {/* 🚀 Primeros Pasos (Banner distinguido en la parte superior) */}
            {lists?.some(l => l.id === 'primeros_pasos') && (getTaskCount('smart_primeros_pasos') > 0 || isEditMode) && !pinnedSmartLists.includes('smart_primeros_pasos') && !lists.some(l => l.id === 'primeros_pasos' && l.isPinned) && (
              <motion.div 
                className={`ios-list-item ${currentView === 'smart_primeros_pasos' || currentView === 'list_primeros_pasos' ? 'active' : ''}`}
                onClick={() => onSelectView('smart_primeros_pasos')}
                style={{ transition: 'background-color 150ms ease' }}
              >
                <div className="list-icon" style={{ backgroundColor: '#ff2d55', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <Rocket size={17} color="white" strokeWidth={2.2} />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0 }}>
                  <span className="title" style={{ fontWeight: 600, fontSize: '1.05rem', color: 'var(--text-primary)' }}>Primeros pasos</span>
                </div>
                <span className="count">
                  {getTaskCount('smart_primeros_pasos')}
                </span>
                
                {!isMobile && <button 
                  type="button"
                  className="list-action-btn desktop-only-action"
                  onClick={(e) => { 
                    e.stopPropagation(); 
                    if (activeMenuId === 'primeros_pasos') {
                      setActiveMenuId(null);
                      setMenuCoords(null);
                    } else {
                      const rect = e.currentTarget.getBoundingClientRect();
                      setMenuCoords({
                        top: rect.bottom,
                        left: rect.left - 120
                      });
                      setActiveMenuId('primeros_pasos');
                    }
                  }}
                  onPointerDown={(e) => e.stopPropagation()}
                  style={{ background: 'none', border: 'none', color: 'var(--text-tertiary)', cursor: 'pointer', padding: 4, marginLeft: 4 }}
                  title="Opciones de Guía"
                >
                  <MoreHorizontal size={14} />
                </button>}
              </motion.div>
            )}
            {lists?.some(l => l.id === 'primeros_pasos') && (getTaskCount('smart_primeros_pasos') > 0 || isEditMode) && !pinnedSmartLists.includes('smart_primeros_pasos') && !lists.some(l => l.id === 'primeros_pasos' && l.isPinned) && (
              <div
                className="list-separator-line"
                aria-hidden="true"
                style={{ marginLeft: 56 }}
              />
            )}

            {/* Portal flotante para menú de Primeros Pasos */}
            {activeMenuId === 'primeros_pasos' && menuCoords && createPortal(
              <>
                <div 
                  style={{ 
                    position: 'fixed', 
                    inset: 0, 
                    zIndex: 99998, 
                    background: isMobile ? 'var(--scrim)' : 'transparent',
                    transition: 'background-color 0.2s ease, border-color 0.2s ease, color 0.2s ease, fill 0.2s ease, opacity 0.2s ease, transform 0.2s ease, box-shadow 0.2s ease'
                  }} 
                  onClick={(e) => { e.stopPropagation(); setActiveMenuId(null); setMenuCoords(null); }} 
                />
                <motion.div 
                  initial={isMobile ? { y: '100%' } : { opacity: 0, scale: 0.85, y: -10 }}
                  animate={isMobile ? { y: 0 } : { opacity: 1, scale: 1, y: 0 }}
                  exit={isMobile ? { y: '100%' } : { opacity: 0, scale: 0.95, y: -5 }}
                  transition={{ type: 'spring', damping: 25, stiffness: 450 }}
                  className={isMobile ? undefined : "ios-dropdown-menu"}
                  style={isMobile ? { 
                    position: 'fixed', left: 0, right: 0, bottom: 0, zIndex: 99999,
                    background: 'var(--bg-elevated, #1c1c1e)',
                    borderTop: '1px solid var(--border-subtle, rgba(255,255,255,0.1))',
                    borderRadius: '20px 20px 0 0', padding: '16px 16px max(24px, env(safe-area-inset-bottom))',
                    boxShadow: '0 -10px 40px rgba(0,0,0,0.5)', display: 'flex', flexDirection: 'column', gap: 8
                  } : { 
                    position: 'fixed',
                    top: Math.min(menuCoords.top + 4, window.innerHeight - 200),
                    left: Math.max(12, Math.min(menuCoords.left, window.innerWidth - 220)),
                    zIndex: 99999, width: 220,
                    background: 'var(--bg-material, rgba(255,255,255,0.75))',
                    backdropFilter: 'blur(30px) saturate(180%)',
                    WebkitBackdropFilter: 'blur(30px) saturate(180%)',
                    borderRadius: '14px',
                    boxShadow: '0 8px 32px rgba(0,0,0,0.12), 0 2px 8px rgba(0,0,0,0.04)',
                    border: '1px solid rgba(255,255,255,0.2)', padding: '8px 0',
                    display: 'flex', flexDirection: 'column'
                  }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <button 
                    type="button"
                    className="ios-dropdown-item danger"
                    onClick={() => {
                      setActiveMenuId(null);
                      setMenuCoords(null);
                      dismissOnboarding();
                      onSelectView('list_inbox');
                    }}
                    style={isMobile ? mobileItemStyle : { display: 'flex', alignItems: 'center', gap: 8, padding: '10px 14px', background: 'transparent', border: 'none', color: '#ff3b30', textAlign: 'left', cursor: 'pointer', borderRadius: 6, fontSize: '0.88rem', fontWeight: 600, width: '100%' }}
                    onMouseEnter={(e) => e.currentTarget.style.background = 'rgba(255,59,48,0.1)'}
                    onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
                  >
                    <Trash2 size={16} color="#ff3b30" /> Saltar primeros pasos
                  </button>
                </motion.div>
              </>,
              document.body
            )}

            {/* Bandeja de entrada */}
            <motion.div 
              className={`ios-list-item ${currentView === 'list_inbox' ? 'active' : ''}`}
              data-task-drop-type="list"
              data-task-drop-id="inbox"
              onDragOver={(e) => {
                if (hasTaskDragPayload(e)) {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  e.currentTarget.classList.add('sidebar-task-drop-over');
                }
              }}
              onDragLeave={(e) => e.currentTarget.classList.remove('sidebar-task-drop-over')}
              onDrop={(e) => {
                e.currentTarget.classList.remove('sidebar-task-drop-over');
                const taskId = extractDraggedTaskId(e);
                if (taskId) {
                  e.preventDefault();
                  e.stopPropagation();
                  handleSidebarTaskDrop(taskId, 'list', 'inbox');
                }
              }}
              onClick={() => onSelectView('list_inbox')}
              style={{ transition: 'background-color 150ms ease' }}
            >
              <div className="list-icon" style={{ backgroundColor: '#0a84ff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Inbox size={17} color="white" strokeWidth={2.2} />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0 }}>
                <span className="title" style={{ fontSize: '1.05rem', fontWeight: currentView === 'list_inbox' ? 600 : 500, color: currentView === 'list_inbox' ? 'var(--accent-primary)' : 'var(--text-primary)' }}>Bandeja de entrada</span>
              </div>
              <span className="count">
                {Object.values(tasks || {}).filter(t => {
                  if (t.deleted_at || isTaskCompleted(t) || isCompletedInCurrentPeriod(t, cycles, listSections, lists)) return false;
                  const catId = t.categoryId || (t as any).category_id;
                  return catId === 'inbox' || !catId;
                }).length}
              </span>
            </motion.div>
            <div 
              className="list-separator-line"
              aria-hidden="true" 
              style={{ marginLeft: 56 }} 
            />

            {(() => {
              const visibleLists = (lists || []).filter(l => {
                if (isEditMode) return true;
                const isTemplate = ['caducidades', 'que_he_hecho', 'primeros_pasos'].includes(l.id) ||
                  isCaducidadesList(l.id, l) ||
                  isQueHeHechoList(l.id, l) ||
                  l.specialType === 'caducidades' || l.specialType === 'que_he_hecho' ||
                  l.listType === 'caducidades' || l.listType === 'que_he_hecho';
                if (isTemplate) {
                  return getTaskCount(l.id) > 0 || l.isPinned;
                }
                return true;
              });
              return (
                <ListHierarchy 
                  lists={visibleLists} 
                  currentView={currentView} 
                  onSelectView={onSelectView} 
                  getTaskCount={getTaskCount}
                  onAddSublist={(pId: string, isF?: boolean) => { setEditingListId(undefined); setParentListId(pId); setIsNewFolderDefault(!!isF); setIsListConfigOpen(true); }} 
                  onEditList={(listId: string) => { setEditingListId(listId); setParentListId(undefined); setIsListConfigOpen(true); }}
                  isEditMode={isEditMode}
                  activeMenuId={activeMenuId}
                  setActiveMenuId={setActiveMenuId}
                  menuCoords={menuCoords}
                  setMenuCoords={setMenuCoords}
                />
              );
            })()}
          </div>
        </div>

        {/* LISTAS INTELIGENTES DE FRECUENCIA / CICLOS */}
        <TagsSection currentView={currentView} onSelectView={onSelectView} />
        <CyclesListSection
          globalCyclesEnabled={globalCyclesEnabled}
          cycles={cycles}
          cycleVisibility={cycleVisibility}
          isEditCyclesMode={isEditCyclesMode}
          setIsEditCyclesMode={setIsEditCyclesMode}
          currentView={currentView}
          onSelectView={onSelectView}
          toggleCycleVisibility={toggleCycleVisibility}
          setIsCycleModalOpen={setIsCycleModalOpen}
          tasks={tasks}
        />

        {/* PAPELERA (Al final de la barra lateral) */}
        <div style={{ marginTop: 'var(--space-16)', marginBottom: 'var(--space-24)' }}>
          <div className="ios-list-block">
            <motion.div 
              className={`ios-list-item ${currentView === 'TRASH' ? 'active' : ''}`}
              data-task-drop-type="trash"
              data-task-drop-id="trash"
              onDragOver={(e) => {
                if (hasTaskDragPayload(e)) {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  e.currentTarget.classList.add('sidebar-task-drop-over');
                }
              }}
              onDragLeave={(e) => e.currentTarget.classList.remove('sidebar-task-drop-over')}
              onDrop={(e) => {
                e.currentTarget.classList.remove('sidebar-task-drop-over');
                const taskId = extractDraggedTaskId(e);
                if (taskId) {
                  e.preventDefault();
                  e.stopPropagation();
                  handleSidebarTaskDrop(taskId, 'trash', 'trash');
                }
              }}
              onClick={() => onSelectView('TRASH')}
              style={{ transition: 'background-color 150ms ease' }}
            >
              <div className="list-icon" style={{ backgroundColor: '#8e8e93', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Trash2 size={17} color="white" strokeWidth={2.2} />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0 }}>
                <span className="title" style={{ fontSize: '1.05rem', fontWeight: currentView === 'TRASH' ? 600 : 500, color: currentView === 'TRASH' ? 'var(--accent-primary)' : 'var(--text-primary)' }}>Papelera</span>
              </div>
              <span className="count">
                {Object.values(tasks || {}).filter(t => t.deleted_at).length}
              </span>
            </motion.div>
          </div>
        </div>
      </div>

      {/* 4. BARRA INFERIOR: ACCESO DIRECTO A HABLAR CON LA IA (Solo en móvil para no duplicar en escritorio) */}
      {isMobile && (
        <div className="sidebar-bottom-toolbar" style={{ justifyContent: 'center' }}>
          <HomeAskBar />
        </div>
      )}
      
      {/* MODALS (OUTSIDE SCROLL) */}
      <ListConfigModal 
        isOpen={isListConfigOpen} 
        onClose={() => setIsListConfigOpen(false)} 
        listId={editingListId} 
        parentId={parentListId} 
        defaultIsFolder={isNewFolderDefault}
        onCreated={(id) => onSelectView(`list_${id}`)}
      />
      <ManageListsModal
        isOpen={isManageListsOpen}
        onClose={() => setIsManageListsOpen(false)}
        onEditList={(listId) => {
          setEditingListId(listId);
          setParentListId(undefined);
          setIsNewFolderDefault(false);
          setIsListConfigOpen(true);
        }}
        onCreateList={(isFolder) => {
          setEditingListId(undefined);
          setParentListId(undefined);
          setIsNewFolderDefault(!!isFolder);
          setIsListConfigOpen(true);
        }}
      />
      <CycleConfigModal 
        isOpen={isCycleModalOpen}
        onClose={() => setIsCycleModalOpen(false)}
        onSuccess={(id) => {
          setIsCycleModalOpen(false);
          onSelectView(id);
        }}
      />
    </aside>
  );
}
