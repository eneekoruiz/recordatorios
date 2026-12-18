import { useState, useEffect, useRef, useCallback, lazy, Suspense } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { X } from 'lucide-react';
import { Sidebar } from './components/layout/Sidebar';
import { MainContent } from './components/layout/MainContent';
import { WidgetDashboard } from './components/layout/WidgetDashboard';
import { TaskDrawer } from './components/tasks/TaskDrawer';
import { PromptModal } from './components/layout/PromptModal';
import { CommandPalette } from './components/layout/CommandPalette';
import { GeolocationService } from './services/GeolocationService';
import { NotificationService } from './services/NotificationService';
import { useAppStore } from './store/useAppStore';
import { useNavigation } from './hooks/useNavigation';
import { NavigationFrame } from './components/layout/NavigationFrame';
import { AuthScreen } from './components/auth/AuthScreen';
import { InstallPromptModal } from './components/layout/InstallPromptModal';
import { ShortcutsModal } from './components/layout/ShortcutsModal';
import { BottomShortcutBar } from './components/layout/BottomShortcutBar';
import { syncManager } from './sync/syncManager';
import { TaskSkeletonLoader } from './components/ui/TaskSkeletonLoader';
import { isSystemPreferenceList } from './utils/dateUtils';

const AnalyticsView = lazy(() =>
  import('./components/analytics/AnalyticsView').then((m) => ({ default: m.AnalyticsView }))
);
const UniversalImporter = lazy(() =>
  import('./components/views/UniversalImporter').then((m) => ({ default: m.UniversalImporter }))
);
const CalendarView = lazy(() =>
  import('./components/views/CalendarView').then((m) => ({ default: m.CalendarView }))
);
const ZenMode = lazy(() =>
  import('./components/tasks/ZenMode').then((m) => ({ default: m.ZenMode }))
);
const SharedListPreviewModal = lazy(() =>
  import('./components/layout/ShareListModal').then((m) => ({ default: m.SharedListPreviewModal }))
);

function App() {
  // ── All hooks FIRST (before any conditional returns) ──────────────
  const token = useAppStore((state) => state.token);
  const theme = useAppStore((state) => state.theme);
  const accentColor = useAppStore((state) => state.accentColor);
  const density = useAppStore((state) => state.density);
  const hasHydrated = useAppStore((state) => state.hasHydrated);
  const hasGeoTasks = useAppStore((state) =>
    Object.values(state.tasks).some(
      (t) => t.status === 'pending' && !t.deleted_at && Boolean(t.location)
    )
  );

  const [currentView, setCurrentView] = useState('cycle_day');
  const [isMobile, setIsMobile] = useState(window.innerWidth <= 768);
  const isMobileRef = useRef(isMobile);
  const [mobileView, setMobileView] = useState<'sidebar' | 'content'>('sidebar');
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [defaultSectionId, setDefaultSectionId] = useState<string | undefined>(undefined);
  const [zenModeTaskId, setZenModeTaskId] = useState<string | null>(null);
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);
  const [pendingShareToken, setPendingShareToken] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('share');
  });

  useEffect(() => {
    isMobileRef.current = isMobile;
  }, [isMobile]);

  // Apply manual or system theme, accent palette, and density attributes
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'system') {
      root.removeAttribute('data-theme');
    } else {
      root.setAttribute('data-theme', theme);
    }
    root.setAttribute('data-accent', accentColor || 'blue');
    root.setAttribute('data-density', density || 'comfortable');
  }, [theme, accentColor, density]);

  // Clean ?share= query string once authenticated so reloads don't re-open modal
  useEffect(() => {
    if (token && pendingShareToken) {
      const url = new URL(window.location.href);
      if (url.searchParams.has('share')) {
        url.searchParams.delete('share');
        window.history.replaceState({}, '', url.pathname + url.search);
      }
    }
  }, [token, pendingShareToken]);

  // IndexedDB fallback hydration guard
  useEffect(() => {
    if (hasHydrated) return;
    const hydrationGuard = window.setTimeout(() => {
      useAppStore.getState().setHasHydrated(true);
    }, 600);
    return () => window.clearTimeout(hydrationGuard);
  }, [hasHydrated]);

  const navStack = useNavigation((state) => state.stack);
  const navView = useNavigation((state) => state.currentView());
  const { push: navPush, pop: navPop, reset: navReset } = useNavigation();
  const [globalToast, setGlobalToast] = useState<string | null>(null);
  const toastTimeoutRef = useRef<number | null>(null);

  useEffect(() => {
    const handleToast = (e: Event) => {
      const msg = (e as CustomEvent<string>).detail;
      if (!msg) return;
      if (toastTimeoutRef.current !== null) {
        window.clearTimeout(toastTimeoutRef.current);
      }
      setGlobalToast(msg);
      toastTimeoutRef.current = window.setTimeout(() => {
        setGlobalToast(null);
        toastTimeoutRef.current = null;
      }, 3500);
    };
    window.addEventListener('show-toast', handleToast);
    return () => {
      window.removeEventListener('show-toast', handleToast);
      if (toastTimeoutRef.current !== null) {
        window.clearTimeout(toastTimeoutRef.current);
      }
    };
  }, []);

  // ── Resize listener ──────────────────────────────────────────────
  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth <= 768);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // ── Geolocation / Geofencing (only restarts when geo-task presence changes) ──
  useEffect(() => {
    const geoService = GeolocationService.getInstance();
    if (!hasGeoTasks) {
      geoService.stopGeofencing();
      return;
    }

    geoService.startGeofencing(() =>
      Object.values(useAppStore.getState().tasks).filter(
        (t) => t.status === 'pending' && !t.deleted_at && Boolean(t.location)
      )
    );

    return () => {
      geoService.stopGeofencing();
    };
  }, [hasGeoTasks]);

  // ── Notification Scheduler ───────────────────────────────────────
  useEffect(() => {
    if (!token) return;
    const notifService = NotificationService.getInstance();
    notifService.startScheduler(
      () => Object.values(useAppStore.getState().tasks),
      () => useAppStore.getState().cycles
    );
    return () => notifService.stopScheduler();
  }, [token]);

  // ── Default lists initialization & Data Hygiene (after IDB hydration) ──
  useEffect(() => {
    if (!hasHydrated) return;
    const state = useAppStore.getState();
    const realLists = (state.lists || []).filter(
      (l) => !l.deleted_at && !isSystemPreferenceList(l.id)
    );
    if (realLists.length === 0) {
      const initial = [
        { id: 'compras', name: 'Compras', color: '#ff9500', icon: 'cart' },
        { id: 'care', name: 'Care', color: '#af52de', icon: 'heart' },
        { id: 'quehaceres', name: 'Quehaceres', color: '#34c759', icon: 'list' },
        { id: 'limpieza', name: 'Limpieza', color: '#0a84ff', icon: 'water' },
      ];
      initial.forEach((l) => useAppStore.getState().addList(l));
    }
    useAppStore.getState().cleanupDataHygiene();
  }, [hasHydrated]);

  // ── Sync Manager lifecycle and listeners ──────────────────────────
  useEffect(() => {
    if (!token) return;
    syncManager.start();

    const handleFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        syncManager.syncNow();
      }
    };

    window.addEventListener('focus', handleFocusOrVisible);
    document.addEventListener('visibilitychange', handleFocusOrVisible);

    return () => {
      window.removeEventListener('focus', handleFocusOrVisible);
      document.removeEventListener('visibilitychange', handleFocusOrVisible);
      syncManager.stop();
    };
  }, [token]);

  // ── Helpers ──────────────────────────────────────────────────────
  const handleSelectView = useCallback(
    (view: string) => {
      if (view === 'DATA' || view === 'BRAIN_DUMP') {
        setCurrentView('DATA');
        navReset('UNIVERSAL_IMPORTER');
      } else if (view === 'ANALYTICS') {
        setCurrentView('ANALYTICS');
        navReset('ANALYTICS');
      } else if (view === 'CALENDAR') {
        setCurrentView('CALENDAR');
        navReset('CALENDAR');
      } else {
        setCurrentView(view);
        navReset('HOME');
      }
      if (isMobileRef.current) setMobileView('content');
    },
    [navReset]
  );

  const handleBack = () => {
    if (navView !== 'HOME') {
      navReset('HOME');
      if (isMobile) setMobileView('sidebar');
    } else if (navStack.length > 1) {
      navPop();
      if (isMobile) setMobileView('sidebar');
    } else if (isMobile) {
      setMobileView('sidebar');
    }
  };

  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      const active = document.activeElement;
      const isInputActive =
        active &&
        (active.tagName === 'INPUT' ||
          active.tagName === 'TEXTAREA' ||
          active.tagName === 'SELECT' ||
          active.getAttribute('contenteditable') === 'true');
      if (isInputActive) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === '?' || (e.shiftKey && e.key === '/')) {
        e.preventDefault();
        setIsShortcutsOpen((prev) => !prev);
        return;
      }
      if (e.key === '/') {
        e.preventDefault();
        window.dispatchEvent(new Event('open-command-palette'));
        return;
      }
      if (e.key.toLowerCase() === 'n') {
        e.preventDefault();
        setEditingTaskId(null);
        setDefaultSectionId(undefined);
        setIsDrawerOpen(true);
        return;
      }
      if (e.key.toLowerCase() === 'z') {
        e.preventDefault();
        const topTask = useAppStore.getState().getSmartSortTasks()[0];
        if (topTask) {
          setZenModeTaskId(topTask.id);
        } else {
          window.dispatchEvent(
            new CustomEvent('show-toast', { detail: 'No hay tareas pendientes para Modo Zen' })
          );
        }
        return;
      }
      if (e.key === '1') {
        e.preventDefault();
        handleSelectView('cycle_day');
      } else if (e.key === '2') {
        e.preventDefault();
        handleSelectView('cycle_week');
      } else if (e.key === '3') {
        e.preventDefault();
        handleSelectView('smart_all');
      } else if (e.key === '4') {
        e.preventDefault();
        handleSelectView('list_inbox');
      } else if (e.key === '5') {
        e.preventDefault();
        handleSelectView('ANALYTICS');
      } else if (e.key === '6') {
        e.preventDefault();
        handleSelectView('DATA');
      } else if (e.key === '7') {
        e.preventDefault();
        handleSelectView('CALENDAR');
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [handleSelectView]);

  useEffect(() => {
    const handleOpenShortcuts = () => setIsShortcutsOpen(true);
    const handleOpenNewTask = () => {
      setEditingTaskId(null);
      setDefaultSectionId(undefined);
      setIsDrawerOpen(true);
    };
    const handleOpenTaskDrawer = (e: Event) => {
      const taskId = (e as CustomEvent<string>).detail;
      if (taskId) {
        setEditingTaskId(taskId);
        setDefaultSectionId(undefined);
        setIsDrawerOpen(true);
      }
    };

    window.addEventListener('open-shortcuts-modal', handleOpenShortcuts);
    window.addEventListener('open-new-task-drawer', handleOpenNewTask);
    window.addEventListener('open-task-drawer', handleOpenTaskDrawer);
    return () => {
      window.removeEventListener('open-shortcuts-modal', handleOpenShortcuts);
      window.removeEventListener('open-new-task-drawer', handleOpenNewTask);
      window.removeEventListener('open-task-drawer', handleOpenTaskDrawer);
    };
  }, []);

  // ── Conditional returns (AFTER all hooks) ────────────────────────
  if (!hasHydrated) {
    return (
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          height: '100vh',
          width: '100vw',
          background: 'var(--bg-base)',
        }}
      >
        <TaskSkeletonLoader />
      </div>
    );
  }

  if (!token) {
    return <AuthScreen onSuccess={() => {}} />;
  }

  const urlParams = new URLSearchParams(window.location.search);
  const isWidgetMode = urlParams.get('widget') === 'true';

  if (isWidgetMode) {
    return (
      <div style={{ background: 'transparent', height: '100vh', width: '100%' }}>
        <WidgetDashboard />
      </div>
    );
  }

  // ── Main render ──────────────────────────────────────────────────
  return (
    <div className={`app-container ${isMobile ? `mobile-${mobileView}` : ''}`}>
      <div className="sidebar-container">
        <Sidebar currentView={currentView} onSelectView={handleSelectView} />
      </div>

      <div className="main-container">
        <NavigationFrame
          isMobile={isMobile}
          canGoBack={navView !== 'HOME' || (isMobile && mobileView === 'content')}
          onBack={handleBack}
          viewKey={navView}
          backLabel={navStack.length > 1 ? 'Volver' : 'Listas'}
        >
          {navView === 'HOME' && (
            <MainContent
              currentView={currentView}
              onOpenNewTask={(sectionId) => {
                setEditingTaskId(null);
                setDefaultSectionId(sectionId);
                setIsDrawerOpen(true);
              }}
              onOpenZenMode={(taskId) => setZenModeTaskId(taskId)}
              onEditTask={(taskId) => {
                setEditingTaskId(taskId);
                setIsDrawerOpen(true);
              }}
              onBackToSidebar={() => setMobileView('sidebar')}
              isMobile={isMobile}
            />
          )}
          {navView === 'UNIVERSAL_IMPORTER' && (
            <Suspense fallback={<TaskSkeletonLoader />}>
              <UniversalImporter />
            </Suspense>
          )}
          {navView === 'ANALYTICS' && (
            <Suspense fallback={<TaskSkeletonLoader />}>
              <AnalyticsView />
            </Suspense>
          )}
          {navView === 'CALENDAR' && (
            <Suspense fallback={<TaskSkeletonLoader />}>
              <CalendarView onOpenZenMode={(taskId) => setZenModeTaskId(taskId)} />
            </Suspense>
          )}
        </NavigationFrame>
      </div>

      <TaskDrawer
        isOpen={isDrawerOpen}
        onClose={() => {
          setIsDrawerOpen(false);
          setEditingTaskId(null);
          setDefaultSectionId(undefined);
        }}
        defaultCategoryId={
          currentView.startsWith('list_') ? currentView.replace('list_', '') : undefined
        }
        defaultSectionId={defaultSectionId}
        taskId={editingTaskId || undefined}
      />

      <PromptModal />

      {zenModeTaskId && (
        <Suspense fallback={null}>
          <ZenMode taskId={zenModeTaskId} onClose={() => setZenModeTaskId(null)} />
        </Suspense>
      )}

      <CommandPalette
        onSelectView={(view) => {
          if (view === 'DATA' || view === 'BRAIN_DUMP') {
            setCurrentView('DATA');
            navPush('UNIVERSAL_IMPORTER');
            if (isMobile) setMobileView('content');
          } else if (view === 'ANALYTICS') {
            setCurrentView('ANALYTICS');
            navPush('ANALYTICS');
            if (isMobile) setMobileView('content');
          } else if (view === 'CALENDAR') {
            setCurrentView('CALENDAR');
            navPush('CALENDAR');
            if (isMobile) setMobileView('content');
          } else {
            setCurrentView(view);
            navReset('HOME');
            if (isMobile) setMobileView('content');
          }
        }}
        onOpenZenMode={(taskId) => setZenModeTaskId(taskId)}
      />
      <InstallPromptModal />
      <ShortcutsModal isOpen={isShortcutsOpen} onClose={() => setIsShortcutsOpen(false)} />
      <BottomShortcutBar />

      {pendingShareToken && (
        <Suspense fallback={null}>
          <SharedListPreviewModal
            token={pendingShareToken}
            onClose={() => setPendingShareToken(null)}
            onImported={(newListId) => {
              setPendingShareToken(null);
              handleSelectView(`list_${newListId}`);
            }}
          />
        </Suspense>
      )}

      {globalToast &&
        createPortal(
          <AnimatePresence>
            <motion.div
              className="premium-toast"
              role="status"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                justifyContent: 'space-between',
                minWidth: 260,
                boxSizing: 'border-box',
              }}
              initial={{ opacity: 0, y: 16, x: '-50%' }}
              animate={{ opacity: 1, y: 0, x: '-50%' }}
              exit={{ opacity: 0, y: 16, x: '-50%' }}
              transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
              drag="x"
              dragConstraints={{ left: -100, right: 100 }}
              onDragEnd={(_, info) => {
                if (Math.abs(info.offset.x) > 50) setGlobalToast(null);
              }}
            >
              <span>{globalToast}</span>
              <button
                onClick={() => setGlobalToast(null)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--text-tertiary)',
                  cursor: 'pointer',
                  display: 'flex',
                  padding: 4,
                }}
                title="Cerrar"
              >
                <X size={16} />
              </button>
            </motion.div>
          </AnimatePresence>,
          document.body
        )}
    </div>
  );
}

export default App;
