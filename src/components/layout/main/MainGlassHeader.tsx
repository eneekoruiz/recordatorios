import React from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ChevronLeft, MoreHorizontal, Play, RefreshCw } from 'lucide-react';
import type { TaskSortMode } from '../../../models/Task';
import type { CustomList } from '../../../models/Task';
import { HapticService } from '../../../services/HapticService';
import { useAppStore } from '../../../store/useAppStore';
import { syncManager } from '../../../sync/syncManager';
import { isGymList } from '../../../utils/specialLists';
import { ListMenu } from './ListMenu';
import { useRef as useSheetRef } from "react";
import { useModalFocus } from "../../../hooks/useModalFocus";

const SMART_COLORS: Record<string, string> = {
  'smart_today': 'var(--accent-blue)',
  'smart_scheduled': 'var(--accent-red)',
  'smart_all': 'var(--text-secondary)',
  'smart_flagged': 'var(--accent-orange)',
  'smart_completed': 'var(--text-tertiary)',
  'smart_overdue': 'var(--accent-red)',
  'smart_calendar': '#5856d6'
};

interface MainGlassHeaderProps {
  isScrolled: boolean;
  scrollTop?: number;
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
  scrollTop,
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

    const focusSheetRef = useSheetRef<HTMLDivElement>(null);
    const menuTriggerRef = useSheetRef<HTMLButtonElement>(null);
    useModalFocus(focusSheetRef, isMobile && isMenuOpen, () => setIsMenuOpen(false));
    // Escritorio: el desplegable se cierra con Escape y devuelve el foco al «···» (antes se quedaba
    // abierto, con una capa invisible encima de la página que bloqueaba los clics).
    React.useEffect(() => {
      if (isMobile || !isMenuOpen) return;
      const onKeyDown = (event: KeyboardEvent) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        setIsMenuOpen(false);
        menuTriggerRef.current?.focus({ preventScroll: true });
      };
      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
    }, [isMobile, isMenuOpen, setIsMenuOpen, menuTriggerRef]);
  const listAccentColor = (isSmartView && SMART_COLORS[currentView]) || currentList?.color || accentColor || 'var(--accent-blue, #007AFF)';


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

  const isGlassActive = scrollTop !== undefined ? scrollTop > 36 : isScrolled;
  const glassProgress = scrollTop !== undefined
    ? Math.min(1, Math.max(0, (scrollTop - 36) / 28))
    : (isScrolled ? 1 : 0);

  return (
    <header
      className="glass-header"
      style={{
        position: 'relative',
        flexShrink: 0,
        paddingTop: 'calc(env(safe-area-inset-top, 0px) + 12px)',
        paddingBottom: '12px',
        paddingLeft: '16px',
        paddingRight: '16px',
        minHeight: 'calc(env(safe-area-inset-top, 0px) + 56px)',
        display: 'flex',
        flexDirection: 'column',
        width: '100%',
        alignItems: 'stretch',
        justifyContent: 'center',
        zIndex: 1000,
        boxSizing: 'border-box',
        background: isGlassActive ? 'var(--bg-surface-glass)' : 'transparent',
        borderBottom: isGlassActive ? '0.5px solid var(--border-subtle)' : '0.5px solid transparent',
        backdropFilter: isGlassActive ? 'blur(20px) saturate(180%)' : 'none',
        WebkitBackdropFilter: isGlassActive ? 'blur(20px) saturate(180%)' : 'none',
        transition: 'background-color 0.2s ease, border-color 0.2s ease'
      }}
    >
      {/* Top row: back button + title + actions */}
      <div style={{ display: 'flex', width: '100%', alignItems: 'center', justifyContent: 'space-between' }}>
      {/* Left: Back button ("Atrás para más listas") */}
      {onBackToSidebar ? (
        <button
          type="button"
          onClick={() => {
            HapticService.selection();
            onBackToSidebar();
          }}
          className="back-btn-ios"
          data-testid="content-back-btn"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 3,
            background: 'transparent',
            border: 'none',
            color: 'var(--accent-primary, #0a84ff)',
            fontWeight: 500,
            fontSize: '1.02rem',
            cursor: 'pointer',
            padding: '4px 8px 4px 0',
            WebkitTapHighlightColor: 'transparent',
            flexShrink: 0,
            zIndex: 10,
            transition: 'opacity 0.15s ease'
          }}
          title="Atrás para más listas"
        >
          <ChevronLeft size={22} strokeWidth={2.4} />
          <span>Listas</span>
        </button>
      ) : (
        <div style={{ minWidth: 24, flexShrink: 0 }} />
      )}

      {/* Dynamic List Title on Top Bar (visible when scrolled) */}
      <div style={{
        flex: 1,
        minWidth: 0,
        textAlign: 'center',
        fontWeight: 600,
        fontSize: '1rem',
        color: listAccentColor,
        opacity: glassProgress,
        transform: `translateY(${Math.max(0, 4 * (1 - glassProgress))}px)`,
        filter: glassProgress < 0.95 ? `blur(${Math.max(0, 1.5 * (1 - glassProgress))}px)` : 'none',
        transition: 'opacity 0.08s ease-out, transform 0.08s ease-out, filter 0.08s ease-out',
        pointerEvents: glassProgress > 0.5 ? 'auto' : 'none',
        whiteSpace: 'nowrap',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        padding: '0 8px',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6
      }}>
        <span>{title}</span>
      </div>

      {/* Right: Actions unified in the top line */}
      <div className="header-actions" style={{ display: 'flex', gap: '8px', alignItems: 'center', marginLeft: 'auto', flexWrap: 'nowrap', flexShrink: 0, justifyContent: 'flex-end', position: 'relative' }}>
        {/* Empezar secuencia inmediata (prominente solo en listas de rutinas/acción) */}
        {showProminentStartButton && (
          <button
            type="button"
            className={`apple-nav-start-btn${isGlassActive ? ' is-compact' : ''}`}
            disabled={isStartDisabled}
            onClick={() => {
              if (isStartDisabled || !onStartSequence) return;
              HapticService.selection();
              onStartSequence();
            }}
            title={isStartDisabled ? "No hay recordatorios pendientes para empezar" : `Empezar la lista en modo enfoque${startDuration && startDuration !== '0 min' ? ` · ${startDuration}` : ''}`}
            aria-label="Empezar lista"
            style={{
              ['--start-color' as string]: listAccentColor || '#007aff',
              height: 34,
              // Con el título ya en la barra, «Empezar» se queda en el icono: gana sitio para nombres largos.
              padding: isGlassActive ? 0 : '0 14px',
              width: isGlassActive ? 34 : undefined,
              justifyContent: 'center',
              borderRadius: 999,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              background: listAccentColor ? `color-mix(in srgb, ${listAccentColor} 14%, transparent)` : 'rgba(0, 122, 255, 0.12)',
              border: `1px solid ${listAccentColor ? `color-mix(in srgb, ${listAccentColor} 30%, transparent)` : 'rgba(0, 122, 255, 0.25)'}`,
              cursor: isStartDisabled ? 'default' : 'pointer',
              opacity: isStartDisabled ? 0.45 : 1,
              color: listAccentColor,
              fontWeight: 600,
              fontSize: 'var(--type-subhead)',
              whiteSpace: 'nowrap',
              boxShadow: isStartDisabled ? 'none' : '0 1px 3px rgba(0,0,0,0.04)',
              transition: 'background-color 0.18s cubic-bezier(0.16, 1, 0.3, 1), border-color 0.18s cubic-bezier(0.16, 1, 0.3, 1), color 0.18s cubic-bezier(0.16, 1, 0.3, 1), fill 0.18s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.18s cubic-bezier(0.16, 1, 0.3, 1), transform 0.18s cubic-bezier(0.16, 1, 0.3, 1), box-shadow 0.18s cubic-bezier(0.16, 1, 0.3, 1)'
            }}
          >
            <Play size={12} fill="currentColor" style={{ flexShrink: 0 }} />
            <span className={isGlassActive ? 'sr-only' : undefined}>Empezar</span>
          </button>
        )}

        {/* Opciones de lista */}
        {(isListView || (isSmartView && currentView !== 'smart_calendar') || isFolderView) && (
          <div style={{ position: 'relative' }}>
            {/* Indicador de sincronización en tiempo real */}
            <button
              type="button"
              className="icon-btn sync-indicator-btn hit-44"
              onClick={handleSyncClick}
              title={
                syncStatus === "syncing" ? "Sincronizando con la nube..." :
                syncStatus === "offline" ? "Sin conexión (cambios guardados en local)" :
                syncStatus === "error" ? "Error al sincronizar. Toca para reintentar" :
                "Sincronizado con la nube. Toca para forzar sincronización"
              }
              aria-label={`Estado de sincronización: ${syncStatus}. Toca para sincronizar.`}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
                padding: "4px 8px",
                height: 32,
                borderRadius: 16,
                background: "var(--bg-elevated)",
                border: "1px solid var(--border-subtle)",
                cursor: "pointer",
                // El texto en el color de etiqueta (contraste AA); el estado lo dice el color del icono.
                color: "var(--text-primary)",
                fontSize: "0.75rem",
                fontWeight: 600,
                marginRight: 6
              }}
            >
              <RefreshCw
                size={12}
                strokeWidth={2.4}
                color={syncStatus === "error" ? "var(--accent-red, #ff453a)" : syncStatus === "offline" ? "var(--accent-orange, #ff9f0a)" : syncStatus === "syncing" ? "var(--accent-blue, #2997ff)" : "var(--accent-green, #30d158)"}
                style={{
                  animation: syncStatus === "syncing" ? "spin-anim 1s linear infinite" : "none"
                }}
              />
              <span style={{ fontSize: "0.75rem" }}>
                {syncStatus === "syncing" ? "Sync..." : syncStatus === "offline" ? "Offline" : syncStatus === "error" ? "Reintentar" : "Nube"}
              </span>
            </button>
            <button
              ref={menuTriggerRef}
              type="button"
              className="icon-btn apple-nav-action-btn"
              onClick={() => setIsMenuOpen(!isMenuOpen)}
              title="Opciones de lista"
              aria-label="Opciones de lista"
              aria-haspopup="menu"
              aria-expanded={isMenuOpen}
              style={{
                width: 32,
                height: 32,
                borderRadius: '50%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border-subtle)',
                cursor: 'pointer',
                color: 'var(--accent-primary)',
                transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, fill 0.15s ease, opacity 0.15s ease, transform 0.15s ease, box-shadow 0.15s ease'
              }}
            >
              <MoreHorizontal size={18} strokeWidth={2.2} />
            </button>
            {/* En móvil el portal va por fuera: AnimatePresence descarta los portales como
                hijos y el menú no llegaba a pintarse. */}
            {isMobile ? (
              createPortal(
                <AnimatePresence>
                  {isMenuOpen && (
                    <>
                      <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: 0.2 }}
                        style={{
                          position: 'fixed',
                          inset: 0,
                          zIndex: 9998,
                          background: 'rgba(0, 0, 0, 0.45)',
                          backdropFilter: 'blur(10px)',
                          WebkitBackdropFilter: 'blur(10px)'
                        }}
                        onClick={() => setIsMenuOpen(false)}
                      />
                      <motion.div
                        role="dialog"
                        aria-label="Opciones de lista"
                        className="ios-bottom-sheet"
                        initial={{ y: '100%' }}
                        animate={{ y: 0 }}
                        exit={{ y: '100%' }}
                        transition={{ type: 'spring', damping: 28, stiffness: 350 }}
                        style={{
                          position: 'fixed',
                          bottom: 0,
                          left: 0,
                          right: 0,
                          zIndex: 9999,
                          background: 'var(--glass-fill, var(--bg-material, rgba(255, 255, 255, 0.88)))',
                          backdropFilter: 'blur(40px) saturate(180%)',
                          WebkitBackdropFilter: 'blur(40px) saturate(180%)',
                          borderTop: '1px solid var(--border-subtle)',
                          borderRadius: '24px 24px 0 0',
                          boxShadow: '0 -10px 40px rgba(0,0,0,0.18)',
                          padding: '12px 16px calc(24px + env(safe-area-inset-bottom, 0px)) 16px',
                          maxHeight: '82dvh',
                          overflowY: 'auto',
                          overscrollBehavior: 'contain',
                          WebkitOverflowScrolling: 'touch'
                        }}
                        onClick={(e) => e.stopPropagation()} ref={focusSheetRef} aria-modal="true"
                      >
                        <div style={{
                          width: 36,
                          height: 5,
                          borderRadius: 3,
                          background: 'var(--border-strong, rgba(0,0,0,0.22))',
                          margin: '0 auto 16px auto'
                        }} />
                        {menu}

                        <button
                          type="button"
                          onClick={() => {
                            HapticService.selection();
                            setIsMenuOpen(false);
                          }}
                          style={{
                            marginTop: 14,
                            width: '100%',
                            minHeight: 46,
                            borderRadius: 14,
                            background: 'var(--bg-elevated, rgba(0,0,0,0.06))',
                            border: '1px solid var(--border-subtle)',
                            color: 'var(--accent-primary)',
                            fontSize: '0.98rem',
                            fontWeight: 600,
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center'
                          }}
                        >
                          Cerrar
                        </button>
                      </motion.div>
                    </>
                  )}
                </AnimatePresence>,
                document.body
              )
            ) : (
              <AnimatePresence>
                {isMenuOpen && (
                  <>
                    <motion.div
                      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                      style={{ position: 'fixed', inset: 0, zIndex: 180, background: 'transparent' }}
                      onClick={() => setIsMenuOpen(false)}
                    />
                    <motion.div
                      className="ios-dropdown-menu"
                      initial={{ opacity: 0, scale: 0.95, y: -4, transformOrigin: 'top right' }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.95, y: -4 }}
                      transition={{ type: 'spring', stiffness: 500, damping: 30 }}
                      style={{
                        position: 'absolute',
                        right: 0,
                        top: '100%',
                        marginTop: 8,
                        zIndex: 200,
                        minWidth: 245,
                        background: 'var(--glass-fill, var(--bg-material, rgba(255,255,255,0.85)))',
                        backdropFilter: 'blur(30px) saturate(180%)',
                        WebkitBackdropFilter: 'blur(30px) saturate(180%)',
                        border: '1px solid var(--glass-stroke, var(--border-subtle))',
                        boxShadow: '0 10px 32px rgba(0,0,0,0.12), 0 2px 8px rgba(0,0,0,0.04)',
                        borderRadius: 14,
                        padding: 6,
                        maxHeight: 'calc(100dvh - 120px)',
                        overflowY: 'auto',
                        overscrollBehavior: 'contain',
                        WebkitOverflowScrolling: 'touch',
                        scrollbarWidth: 'none'
                      }}
                      onClick={(e) => e.stopPropagation()}
                      onWheel={(e) => e.stopPropagation()}
                    >
                      {menu}
                    </motion.div>
                  </>
                )}
              </AnimatePresence>
            )}
          </div>
        )}
      </div>
      </div>
      {/* Second row: frequency segmented control — only when scrolled and in a non-daily cycle */}
    </header>
  );
};
