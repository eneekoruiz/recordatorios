import React, { useRef } from 'react';
import { ChevronLeft, CloudOff, MoreHorizontal, Play, RefreshCw } from 'lucide-react';
import type { TaskSortMode } from '../../../models/Task';
import type { CustomList } from '../../../models/Task';
import { HapticService } from '../../../services/HapticService';
import { useAppStore } from '../../../store/useAppStore';
import { syncManager } from '../../../sync/syncManager';
import { isGymList } from '../../../utils/specialLists';
import { MenuSurface } from '../../ui/MenuSurface';
import { ListMenu } from './ListMenu';

const SMART_COLORS: Record<string, string> = {
  'smart_today': 'var(--accent)',
  'smart_scheduled': 'var(--red)',
  'smart_all': 'var(--ink-2)',
  'smart_flagged': 'var(--orange)',
  'smart_completed': 'var(--ink-3)',
  'smart_overdue': 'var(--red)',
  'smart_calendar': '#5856d6'
};

interface MainGlassHeaderProps {
  isScrolled: boolean;
  isMobile?: boolean;
  onBackToSidebar?: () => void;
  isSmartView: boolean;
  isListView: boolean;
  isFolderView: boolean;
  currentView: string;
  currentList?: CustomList;
  title: string;
  isMenuOpen: boolean;
  setIsMenuOpen: (val: boolean) => void;
  resolvedShowCompleted: boolean;
  toggleShowCompleted: () => void;
  resolvedShowRest?: boolean;
  toggleShowRest?: () => void;
  sortBy: TaskSortMode;
  setSortBy: (val: TaskSortMode) => void;
  /** Ofrece «Orden de limpieza» (listas de limpieza). */
  canUseRoutineOrder?: boolean;
  updateList: (id: string, updates: Partial<CustomList>) => void;
  setIsListConfigOpen: (val: boolean) => void;
  onAddSection: () => void;
  onStartSequence?: () => void;
  showProminentStartButton?: boolean;
  startDuration?: string;
  completedCount?: number;
  isStartDisabled?: boolean;
  onExportIcs?: () => void;
  onExportPdf?: () => void;
  onOpenIntegrations?: () => void;
  onOpenGymRoutineModal?: () => void;
  cycleViewLayout?: 'sections' | 'mixed';
  onToggleCycleViewLayout?: (layout?: 'sections' | 'mixed') => void;
  onToggleSkipView?: () => void;
  allViewSkipped?: boolean;
  canSkipView?: boolean;
  viewSkipLabel?: string;
  onDuplicateList?: () => void;
  /** Color y título de las vistas que no son una lista (etiquetas, listas inteligentes). */
  accentColor?: string;
}

export const MainGlassHeader: React.FC<MainGlassHeaderProps> = ({
  isScrolled,
  isMobile = false,
  onBackToSidebar,
  isSmartView,
  isListView,
  isFolderView,
  currentView,
  currentList,
  title,
  isMenuOpen,
  setIsMenuOpen,
  resolvedShowCompleted,
  toggleShowCompleted,
  resolvedShowRest,
  toggleShowRest,
  sortBy,
  setSortBy,
  canUseRoutineOrder = false,
  updateList,
  setIsListConfigOpen,
  onAddSection,
  onStartSequence,
  showProminentStartButton = true,
  startDuration,
  completedCount,
  isStartDisabled = false,
  onExportIcs,
  onExportPdf,
  onOpenIntegrations,
  onOpenGymRoutineModal,
  cycleViewLayout = 'sections',
  onToggleCycleViewLayout,
  onToggleSkipView,
  allViewSkipped = false,
  canSkipView = false,
  viewSkipLabel,
  onDuplicateList,
  accentColor,
}) => {
  const syncStatus = useAppStore(state => state.syncStatus);
  const handleSyncClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    HapticService.selection();
    syncManager.syncNow();
  };

  const menuTriggerRef = useRef<HTMLButtonElement>(null);
  const listAccentColor = (isSmartView && SMART_COLORS[currentView]) || currentList?.color || accentColor || 'var(--accent)';

  const menu = (
    <ListMenu
      currentView={currentView} currentList={currentList} isListView={isListView}
      isGym={Boolean(isGymList(currentView, currentList))} accentColor={listAccentColor}
      resolvedShowCompleted={resolvedShowCompleted} toggleShowCompleted={toggleShowCompleted}
      resolvedShowRest={resolvedShowRest} toggleShowRest={toggleShowRest} completedCount={completedCount}
      sortBy={sortBy} setSortBy={setSortBy} canUseRoutineOrder={canUseRoutineOrder}
      updateList={updateList} setIsListConfigOpen={setIsListConfigOpen} onAddSection={onAddSection} onDuplicateList={onDuplicateList}
      onStartSequence={showProminentStartButton ? undefined : onStartSequence} onOpenGymRoutineModal={onOpenGymRoutineModal}
      cycleViewLayout={cycleViewLayout} onToggleCycleViewLayout={onToggleCycleViewLayout}
      onToggleSkipView={canSkipView ? onToggleSkipView : undefined} allViewSkipped={allViewSkipped} viewSkipLabel={viewSkipLabel || 'este período'}
      onExportIcs={onExportIcs} onExportPdf={onExportPdf} onOpenIntegrations={onOpenIntegrations}
      close={() => setIsMenuOpen(false)}
    />
  );

  const canOpenMenu = isListView || isFolderView || (isSmartView && currentView !== 'smart_calendar');

  return (
    <header className="topbar" data-scrolled={isScrolled || undefined}>
      {onBackToSidebar && (
        <button
          type="button"
          className="bar-btn"
          data-testid="content-back-btn"
          onClick={() => { HapticService.selection(); onBackToSidebar(); }}
          aria-label="Listas"
          title="Volver a las listas"
        >
          <ChevronLeft size={24} strokeWidth={2.2} aria-hidden="true" />
        </button>
      )}

      {/* El nombre pasa a la barra cuando el título grande se va con la lista. */}
      <span className="topbar-title" aria-hidden="true">{title}</span>

      <div className="topbar-actions">
        {/* La sincronización solo se cuenta cuando importa: sin conexión o con un fallo. */}
        {(syncStatus === 'error' || syncStatus === 'offline' || syncStatus === 'paused') && (
          <button type="button" className="sync-indicator-btn" data-state={syncStatus} onClick={handleSyncClick} title={syncStatus === 'error' ? 'No se pudo sincronizar. Toca para reintentar' : syncStatus === 'paused' ? 'La nube no responde. Los cambios se guardan aquí y se subirán solos' : 'Los cambios se guardan aquí y se envían al volver la conexión'}>
            {syncStatus === 'error' ? <RefreshCw size={14} strokeWidth={2.4} aria-hidden="true" /> : <CloudOff size={15} strokeWidth={2.2} aria-hidden="true" />}
            <span>{syncStatus === 'error' ? 'Reintentar' : syncStatus === 'paused' ? 'Nube en pausa' : 'Sin conexión'}</span>
          </button>
        )}
        {showProminentStartButton && (
          <button
            type="button"
            className="bar-start"
            disabled={isStartDisabled}
            onClick={() => {
              if (isStartDisabled || !onStartSequence) return;
              HapticService.selection();
              onStartSequence();
            }}
            title={isStartDisabled ? 'No queda nada pendiente' : `Hacer la lista paso a paso${startDuration && startDuration !== '0 min' ? ` · ${startDuration}` : ''}`}
            aria-label="Empezar lista"
          >
            <Play size={13} fill="currentColor" aria-hidden="true" />
            <span>Empezar</span>
          </button>
        )}
        {canOpenMenu && (
          <>
            <button
              ref={menuTriggerRef}
              type="button"
              className="bar-btn"
              onClick={() => setIsMenuOpen(!isMenuOpen)}
              title="Opciones de lista"
              aria-label="Opciones de lista"
              aria-haspopup="menu"
              aria-expanded={isMenuOpen}
            >
              <MoreHorizontal size={22} strokeWidth={2.2} aria-hidden="true" />
            </button>
            <MenuSurface open={isMenuOpen} onClose={() => setIsMenuOpen(false)} label="Opciones de lista" asSheet={isMobile} anchorRef={menuTriggerRef}>
              {menu}
            </MenuSurface>
          </>
        )}
      </div>
    </header>
  );
};
