import React from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ChevronLeft, MoreHorizontal, Check, RefreshCw, Settings, FolderPlus, Play, Calendar, Printer, Share2, Dumbbell, Sparkles, Layers, ListOrdered, SkipForward, RotateCcw } from 'lucide-react';
import type { TaskSortMode } from '../../../models/Task';
import type { CustomList } from '../../../models/Task';
import { HapticService } from '../../../services/HapticService';
import { useAppStore } from '../../../store/useAppStore';
import { syncManager } from '../../../sync/syncManager';
import { getListType, LIST_TYPE_CONFIG } from '../../../utils/specialLists';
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
  gymSeriesLayout?: 'grouped' | 'detailed';
  onToggleGymSeriesLayout?: (layout?: 'grouped' | 'detailed') => void;
  onToggleCycleViewLayout?: (layout?: 'sections' | 'mixed') => void;
  onToggleSkipView?: () => void;
  allViewSkipped?: boolean;
  canSkipView?: boolean;
  viewSkipLabel?: string;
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
  gymSeriesLayout = 'grouped',
  onToggleGymSeriesLayout,
  onToggleSkipView,
  allViewSkipped = false,
  canSkipView = false,
  viewSkipLabel,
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
  const listAccentColor = isSmartView
    ? (SMART_COLORS[currentView] || 'var(--accent-blue, #007AFF)')
    : (currentList?.color || 'var(--accent-blue, #007AFF)');

  const isGymList = Boolean(currentList?.id === 'gym-routine' || currentList?.name?.toLowerCase().includes('gimnasio'));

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
        color: isSmartView ? SMART_COLORS[currentView] : currentList ? currentList.color : 'var(--text-primary)',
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
                color: syncStatus === "error" ? "var(--accent-red, #ff453a)" : syncStatus === "offline" ? "var(--accent-orange, #ff9f0a)" : syncStatus === "syncing" ? "var(--accent-blue, #2997ff)" : "var(--accent-green, #30d158)",
                fontSize: "0.75rem",
                fontWeight: 600,
                marginRight: 6
              }}
            >
              <RefreshCw
                size={12}
                strokeWidth={2.4}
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
                        {isListView && (
                          <button
                            type="button"
                            className="ios-dropdown-item"
                            onClick={() => { HapticService.selection(); setIsMenuOpen(false); onAddSection(); }}
                            style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 44 }}
                            aria-label="Añadir sección de raíz"
                          >
                            <FolderPlus size={16} color="var(--accent-primary)" />
                            <span style={{ whiteSpace: 'nowrap', color: 'var(--text-primary)', fontSize: '0.95rem', fontWeight: 500 }}>Nueva sección</span>
                          </button>
                        )}
                        {/* «Empezar» ya está en la barra cuando es la acción principal: aquí solo si no lo está. */}
                        {onStartSequence && !showProminentStartButton && (
                          <>
                            <button
                              type="button"
                              className="ios-dropdown-item"
                              onClick={() => {
                                HapticService.selection();
                                setIsMenuOpen(false);
                                onStartSequence();
                              }}
                              style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 44 }}
                            >
                              <Play size={16} color={listAccentColor} fill={listAccentColor} />
                              <span style={{ whiteSpace: 'nowrap', color: 'var(--text-primary)', fontSize: '0.95rem', fontWeight: 500 }}>Empezar lista</span>
                            </button>
                            <div className="ios-dropdown-divider" style={{ height: 1, background: 'var(--border-subtle)', margin: '6px 0' }} />
                          </>
                        )}

                        <button
                          type="button"
                          className="ios-dropdown-item"
                          onClick={() => { toggleShowCompleted(); setIsMenuOpen(false); }}
                          style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', minHeight: 44 }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                            <Check
                              size={17}
                              color="var(--accent-primary)"
                              style={{ opacity: resolvedShowCompleted ? 1 : 0, transition: 'opacity 0.15s ease' }}
                            />
                            <span style={{ fontSize: '0.95rem', fontWeight: 500 }}>{resolvedShowCompleted ? 'Ocultar completados' : 'Mostrar completados'}</span>
                          </div>
                          {completedCount !== undefined && completedCount > 0 && (
                            <span style={{
                              fontSize: '0.82rem',
                              fontWeight: 600,
                              color: 'var(--text-tertiary)',
                              background: 'var(--bg-hover, rgba(0,0,0,0.05))',
                              padding: '2px 8px',
                              borderRadius: 999,
                              fontVariantNumeric: 'tabular-nums'
                            }}>
                              {completedCount}
                            </span>
                          )}
                        </button>
                        {isGymList && toggleShowRest && (
                          <button
                            type="button"
                            className="ios-dropdown-item"
                            onClick={() => { toggleShowRest(); setIsMenuOpen(false); }}
                            style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', minHeight: 44 }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                              <Check
                                size={17}
                                color="var(--accent-primary)"
                                style={{ opacity: resolvedShowRest ? 1 : 0, transition: 'opacity 0.15s ease' }}
                              />
                              <span style={{ fontSize: '0.95rem', fontWeight: 500 }}>{resolvedShowRest ? 'Ocultar descansos' : 'Mostrar descansos'}</span>
                            </div>
                          </button>
                        )}
                        {isGymList && onOpenGymRoutineModal && (
                          <button
                            type="button"
                            className="ios-dropdown-item"
                            onClick={() => {
                              HapticService.selection();
                              setIsMenuOpen(false);
                              onOpenGymRoutineModal();
                            }}
                            style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 44, width: '100%' }}
                          >
                            <Dumbbell size={17} color="var(--accent-orange, #ff9500)" />
                            <span style={{ fontSize: '0.95rem', fontWeight: 500, color: 'var(--text-primary)' }}>Gestionar rutina y split...</span>
                          </button>
                        )}
                        {isGymList && onToggleGymSeriesLayout && (
                          <>
                            <div style={{ padding: "8px 12px 4px", fontSize: "0.8rem", fontWeight: 600, color: "var(--text-tertiary)" }}>
                              Series en pantalla
                            </div>
                            <button
                              type="button"
                              className="ios-dropdown-item"
                              onClick={() => { onToggleGymSeriesLayout("grouped"); setIsMenuOpen(false); }}
                              aria-pressed={gymSeriesLayout === "grouped"}
                              style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", minHeight: 44 }}
                            >
                              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                                <Layers size={17} color="var(--accent-primary)" />
                                <span style={{ fontSize: "0.95rem", fontWeight: 500 }}>Agrupado (por ejercicio)</span>
                              </div>
                              {gymSeriesLayout === "grouped" && <Check size={16} color="var(--accent-primary)" />}
                            </button>
                            <button
                              type="button"
                              className="ios-dropdown-item"
                              onClick={() => { onToggleGymSeriesLayout("detailed"); setIsMenuOpen(false); }}
                              aria-pressed={gymSeriesLayout === "detailed"}
                              style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", minHeight: 44 }}
                            >
                              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                                <ListOrdered size={17} color="var(--accent-primary)" />
                                <span style={{ fontSize: "0.95rem", fontWeight: 500 }}>Por series y descansos</span>
                              </div>
                              {gymSeriesLayout === "detailed" && <Check size={16} color="var(--accent-primary)" />}
                            </button>
                          </>
                        )}

                        <div className="ios-dropdown-divider" style={{ height: 1, background: 'var(--border-subtle)', margin: '6px 0' }} />

                        {onToggleCycleViewLayout && (
                          <>
                            <div style={{ padding: '8px 12px 4px', fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-tertiary)' }}>
                              Organización
                            </div>
                            <button
                              type="button"
                              className="ios-dropdown-item"
                              aria-pressed={cycleViewLayout === 'sections'}
                              onClick={() => { onToggleCycleViewLayout('sections'); setIsMenuOpen(false); }}
                              style={{ justifyContent: 'space-between', minHeight: 44, fontSize: '0.95rem' }}
                            >
                              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                                <Layers size={16} color="var(--text-secondary)" />
                                <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 1 }}>
                                  <span>Por secciones</span>
                                  <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>Mantener las cabeceras de sección</span>
                                </span>
                              </div>
                              {cycleViewLayout === 'sections' && <Check size={16} color="var(--accent-primary)" />}
                            </button>
                            <button
                              type="button"
                              className="ios-dropdown-item"
                              aria-pressed={cycleViewLayout === 'mixed'}
                              onClick={() => { onToggleCycleViewLayout('mixed'); setIsMenuOpen(false); }}
                              style={{ justifyContent: 'space-between', minHeight: 44, fontSize: '0.95rem' }}
                            >
                              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                                <Sparkles size={16} color="var(--text-secondary)" />
                                <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 1 }}>
                                  <span>Todas seguidas</span>
                                  <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>Intercalar tareas de distintas frecuencias</span>
                                </span>
                              </div>
                              {cycleViewLayout === 'mixed' && <Check size={16} color="var(--accent-primary)" />}
                            </button>
                          </>
                        )}

                        <div style={{ padding: '8px 12px 4px', fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-tertiary)' }}>
                          Ordenar por
                        </div>

                        {canUseRoutineOrder && (
                          <button
                            type="button"
                            className="ios-dropdown-item"
                            onClick={() => { HapticService.selection(); setSortBy('routine'); setIsMenuOpen(false); }}
                            style={{ justifyContent: 'space-between', minHeight: 44, fontSize: '0.95rem' }}
                          >
                            <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 1 }}>
                              <span>Orden de limpieza</span>
                              <span style={{ fontSize: '0.78rem', color: 'var(--text-tertiary)' }}>Ventilar primero, suelos y basura al final</span>
                            </span>
                            {sortBy === 'routine' && <Check size={16} color="var(--accent-primary)" />}
                          </button>
                        )}

                        <button
                          type="button"
                          className="ios-dropdown-item"
                          onClick={() => { HapticService.selection(); setSortBy('manual'); setIsMenuOpen(false); }}
                          style={{ justifyContent: 'space-between', minHeight: 44, fontSize: '0.95rem' }}
                        >
                          <span>Mi orden</span>
                          {sortBy === 'manual' && <Check size={16} color="var(--accent-primary)" />}
                        </button>

                        <button
                          type="button"
                          className="ios-dropdown-item"
                          onClick={() => { HapticService.selection(); setSortBy('dueDate'); setIsMenuOpen(false); }}
                          style={{ justifyContent: 'space-between', minHeight: 44, fontSize: '0.95rem' }}
                        >
                          <span>Fecha de vencimiento</span>
                          {sortBy === 'dueDate' && <Check size={16} color="var(--accent-primary)" />}
                        </button>

                        <button
                          type="button"
                          className="ios-dropdown-item"
                          onClick={() => { HapticService.selection(); setSortBy('priority'); setIsMenuOpen(false); }}
                          style={{ justifyContent: 'space-between', minHeight: 44, fontSize: '0.95rem' }}
                        >
                          <span>Prioridad</span>
                          {sortBy === 'priority' && <Check size={16} color="var(--accent-primary)" />}
                        </button>

                        <button
                          type="button"
                          className="ios-dropdown-item"
                          onClick={() => { HapticService.selection(); setSortBy('title'); setIsMenuOpen(false); }}
                          style={{ justifyContent: 'space-between', minHeight: 44, fontSize: '0.95rem' }}
                        >
                          <span>Título (A-Z)</span>
                          {sortBy === 'title' && <Check size={16} color="var(--accent-primary)" />}
                        </button>

                        <button
                          type="button"
                          className="ios-dropdown-item"
                          onClick={() => { HapticService.selection(); setSortBy('createdAt'); setIsMenuOpen(false); }}
                          style={{ justifyContent: 'space-between', minHeight: 44, fontSize: '0.95rem' }}
                        >
                          <span>Fecha de creación</span>
                          {sortBy === 'createdAt' && <Check size={16} color="var(--accent-primary)" />}
                        </button>

                        {isListView && currentList && (
                          <>
                            <div className="ios-dropdown-divider" style={{ height: 1, background: 'var(--border-subtle)', margin: '6px 0' }} />
                            <button
                              type="button"
                              className="ios-dropdown-item"
                              onClick={() => { updateList(currentList.id, { isFinancial: !currentList.isFinancial }); setIsMenuOpen(false); }}
                              style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', minHeight: 44, fontSize: '0.95rem' }}
                            >
                              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                                <Check size={16} color="var(--accent-primary)" style={{ opacity: currentList.isFinancial ? 1 : 0 }} />
                                <span style={{ whiteSpace: 'nowrap' }}>Modo financiero</span>
                              </div>
                            </button>
                            <button
                              type="button"
                              className="ios-dropdown-item"
                              onClick={() => {
                                const nextVal = currentList.autoEstimateDuration === false ? true : false;
                                updateList(currentList.id, { autoEstimateDuration: nextVal });
                                setIsMenuOpen(false);
                              }}
                              style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', minHeight: 44, fontSize: '0.95rem' }}
                            >
                              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                                <Check size={16} color="var(--accent-primary)" style={{ opacity: currentList.autoEstimateDuration !== false ? 1 : 0 }} />
                                <span style={{ whiteSpace: 'nowrap' }}>Estimar duración automática</span>
                              </div>
                            </button>
                            <button
                              type="button"
                              className="ios-dropdown-item"
                              onClick={() => { setIsListConfigOpen(true); setIsMenuOpen(false); }}
                              style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', minHeight: 44, fontSize: '0.95rem' }}
                            >
                              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                                <Settings size={16} color="var(--text-secondary)" />
                                <span style={{ whiteSpace: 'nowrap' }}>Personalizar lista</span>
                              </div>
                              <span style={{
                                fontSize: '0.74rem',
                                fontWeight: 600,
                                color: LIST_TYPE_CONFIG[getListType(currentList, currentView)].color,
                                background: 'var(--bg-hover, rgba(0,0,0,0.04))',
                                padding: '2px 8px',
                                borderRadius: 6
                              }}>
                                {LIST_TYPE_CONFIG[getListType(currentList, currentView)].badgeLabel}
                              </span>
                            </button>
                          </>
                        )}

                        {(onExportIcs || onExportPdf || onOpenIntegrations) && (
                          <>
                            <div className="ios-dropdown-divider" style={{ height: 1, background: 'var(--border-subtle)', margin: '6px 0' }} />
                            {onOpenIntegrations && (
                              <button
                                type="button"
                                className="ios-dropdown-item"
                                onClick={() => {
                                  HapticService.selection();
                                  setIsMenuOpen(false);
                                  onOpenIntegrations();
                                }}
                                style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 44, fontSize: '0.95rem' }}
                              >
                                <Share2 size={16} color="var(--accent-purple, #af52de)" />
                                <span>Vincular e Integraciones...</span>
                              </button>
                            )}
                            {onExportIcs && (
                              <button
                                type="button"
                                className="ios-dropdown-item"
                                onClick={() => {
                                  HapticService.selection();
                                  setIsMenuOpen(false);
                                  onExportIcs();
                                }}
                                style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 44, fontSize: '0.95rem' }}
                              >
                                <Calendar size={16} color="var(--accent-primary)" />
                                <span>Exportar a iCalendar (.ics)</span>
                              </button>
                            )}
                            {onExportPdf && (
                              <button
                                type="button"
                                className="ios-dropdown-item"
                                onClick={() => {
                                  HapticService.selection();
                                  setIsMenuOpen(false);
                                  onExportPdf();
                                }}
                                style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 44, fontSize: '0.95rem' }}
                              >
                                <Printer size={16} color="#ff9500" />
                                <span>Imprimir / Exportar a PDF</span>
                              </button>
                            )}
                          </>
                        )}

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
                      {isListView && (
                        <button
                          type="button"
                          className="ios-dropdown-item"
                          onClick={() => { HapticService.selection(); setIsMenuOpen(false); onAddSection(); }}
                          style={{ display: 'flex', alignItems: 'center', gap: 10 }}
                          aria-label="Añadir sección de raíz"
                        >
                          <FolderPlus size={15} color="var(--accent-primary)" />
                          <span style={{ whiteSpace: 'nowrap', color: 'var(--text-primary)' }}>Nueva sección</span>
                        </button>
                      )}
                      {onStartSequence && !showProminentStartButton && (
                        <>
                          <button
                            className="ios-dropdown-item"
                            onClick={() => {
                              HapticService.selection();
                              setIsMenuOpen(false);
                              onStartSequence();
                            }}
                            style={{ display: 'flex', alignItems: 'center', gap: 10 }}
                          >
                            <Play size={14} color={listAccentColor} fill={listAccentColor} />
                            <span style={{ whiteSpace: 'nowrap', color: 'var(--text-primary)' }}>Empezar lista</span>
                          </button>
                          <div className="ios-dropdown-divider" style={{ height: 1, background: 'var(--border-subtle)', margin: '4px 0' }} />
                        </>
                      )}

                      <button
                        className="ios-dropdown-item"
                        onClick={() => { toggleShowCompleted(); setIsMenuOpen(false); }}
                        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <Check
                            size={15}
                            color="var(--accent-primary)"
                            style={{ opacity: resolvedShowCompleted ? 1 : 0, transition: 'opacity 0.15s ease' }}
                          />
                          <span>{resolvedShowCompleted ? 'Ocultar completados' : 'Mostrar completados'}</span>
                        </div>
                        {completedCount !== undefined && completedCount > 0 && (
                          <span style={{
                            fontSize: '0.78rem',
                            fontWeight: 600,
                            color: 'var(--text-tertiary)',
                            background: 'var(--bg-hover, rgba(0,0,0,0.05))',
                            padding: '1.5px 7px',
                            borderRadius: 999,
                            fontVariantNumeric: 'tabular-nums'
                          }}>
                            {completedCount}
                          </span>
                        )}
                      </button>
                      {isGymList && toggleShowRest && (
                        <button
                          className="ios-dropdown-item"
                          onClick={() => { toggleShowRest(); setIsMenuOpen(false); }}
                          style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                            <Check
                              size={15}
                              color="var(--accent-primary)"
                              style={{ opacity: resolvedShowRest ? 1 : 0, transition: 'opacity 0.15s ease' }}
                            />
                            <span>{resolvedShowRest ? 'Ocultar descansos' : 'Mostrar descansos'}</span>
                          </div>
                        </button>
                      )}
                      {isGymList && onOpenGymRoutineModal && (
                        <button
                          type="button"
                          className="ios-dropdown-item"
                          onClick={() => {
                            HapticService.selection();
                            setIsMenuOpen(false);
                            onOpenGymRoutineModal();
                          }}
                          style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%' }}
                        >
                          <Dumbbell size={15} color="var(--accent-orange, #ff9500)" />
                          <span>Gestionar rutina y split...</span>
                        </button>
                      )}
                      {isGymList && onToggleGymSeriesLayout && (
                        <>
                          <div style={{ padding: "6px 12px 2px", fontSize: "0.75rem", fontWeight: 600, color: "var(--text-tertiary)" }}>
                            Series en pantalla
                          </div>
                          <button
                            type="button"
                            className="ios-dropdown-item"
                            onClick={() => { onToggleGymSeriesLayout("grouped"); setIsMenuOpen(false); }}
                            aria-pressed={gymSeriesLayout === "grouped"}
                            style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%" }}
                          >
                            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                              <Layers size={15} color="var(--accent-primary)" />
                              <span>Agrupado (por ejercicio)</span>
                            </div>
                            {gymSeriesLayout === "grouped" && <Check size={15} color="var(--accent-primary)" />}
                          </button>
                          <button
                            type="button"
                            className="ios-dropdown-item"
                            onClick={() => { onToggleGymSeriesLayout("detailed"); setIsMenuOpen(false); }}
                            aria-pressed={gymSeriesLayout === "detailed"}
                            style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%" }}
                          >
                            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                              <ListOrdered size={15} color="var(--accent-primary)" />
                              <span>Por series y descansos</span>
                            </div>
                            {gymSeriesLayout === "detailed" && <Check size={15} color="var(--accent-primary)" />}
                          </button>
                        </>
                      )}

                      <div className="ios-dropdown-divider" style={{ height: 1, background: 'var(--border-subtle)', margin: '4px 0' }} />

                      <div style={{ padding: '6px 12px', fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-tertiary)', }}>
                        Ordenar por
                      </div>

                      <button
                        className="ios-dropdown-item"
                        onClick={() => { HapticService.selection(); setSortBy('manual'); setIsMenuOpen(false); }}
                        style={{ justifyContent: 'space-between' }}
                      >
                        <span>Mi orden</span>
                        {sortBy === 'manual' && <Check size={14} color="var(--accent-primary)" />}
                      </button>

                      <button
                        className="ios-dropdown-item"
                        onClick={() => { HapticService.selection(); setSortBy('dueDate'); setIsMenuOpen(false); }}
                        style={{ justifyContent: 'space-between' }}
                      >
                        <span>Fecha de vencimiento</span>
                        {sortBy === 'dueDate' && <Check size={14} color="var(--accent-primary)" />}
                      </button>

                      <button
                        className="ios-dropdown-item"
                        onClick={() => { HapticService.selection(); setSortBy('priority'); setIsMenuOpen(false); }}
                        style={{ justifyContent: 'space-between' }}
                      >
                        <span>Prioridad</span>
                        {sortBy === 'priority' && <Check size={14} color="var(--accent-primary)" />}
                      </button>

                      <button
                        className="ios-dropdown-item"
                        onClick={() => { HapticService.selection(); setSortBy('title'); setIsMenuOpen(false); }}
                        style={{ justifyContent: 'space-between' }}
                      >
                        <span>Título (A-Z)</span>
                        {sortBy === 'title' && <Check size={14} color="var(--accent-primary)" />}
                      </button>

                      <button
                        className="ios-dropdown-item"
                        onClick={() => { HapticService.selection(); setSortBy('createdAt'); setIsMenuOpen(false); }}
                        style={{ justifyContent: 'space-between' }}
                      >
                        <span>Fecha de creación</span>
                        {sortBy === 'createdAt' && <Check size={14} color="var(--accent-primary)" />}
                      </button>

                      {isListView && currentList && (
                        <>
                          <div className="ios-dropdown-divider" style={{ height: 1, background: 'var(--border-subtle)', margin: '4px 0' }} />
                          <button
                            className="ios-dropdown-item"
                            onClick={() => { updateList(currentList.id, { isFinancial: !currentList.isFinancial }); setIsMenuOpen(false); }}
                            style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                              <Check size={14} color="var(--accent-primary)" style={{ opacity: currentList.isFinancial ? 1 : 0 }} />
                              <span style={{ whiteSpace: 'nowrap' }}>Modo financiero</span>
                            </div>
                          </button>
                          <button
                            className="ios-dropdown-item"
                            onClick={() => {
                              const nextVal = currentList.autoEstimateDuration === false ? true : false;
                              updateList(currentList.id, { autoEstimateDuration: nextVal });
                              setIsMenuOpen(false);
                            }}
                            style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                              <Check size={14} color="var(--accent-primary)" style={{ opacity: currentList.autoEstimateDuration !== false ? 1 : 0 }} />
                              <span style={{ whiteSpace: 'nowrap' }}>Estimar duración automática</span>
                            </div>
                          </button>
                          <button
                            className="ios-dropdown-item"
                            onClick={() => { setIsListConfigOpen(true); setIsMenuOpen(false); }}
                            style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                              <Settings size={15} color="var(--text-secondary)" />
                              <span style={{ whiteSpace: 'nowrap' }}>Personalizar lista</span>
                            </div>
                            <span style={{
                              fontSize: '0.72rem',
                              fontWeight: 600,
                              color: LIST_TYPE_CONFIG[getListType(currentList, currentView)].color,
                              background: 'var(--bg-hover, rgba(0,0,0,0.04))',
                              padding: '1px 6px',
                              borderRadius: 6
                            }}>
                              {LIST_TYPE_CONFIG[getListType(currentList, currentView)].badgeLabel}
                            </span>
                          </button>
                        </>
                      )}

                      {canSkipView && onToggleSkipView && (
                        <>
                          <div className="ios-dropdown-divider" style={{ height: 1, background: 'var(--border-subtle)', margin: '4px 0' }} />
                          <button
                            type="button"
                            className="ios-dropdown-item"
                            onClick={() => {
                              HapticService.impact('medium');
                              setIsMenuOpen(false);
                              onToggleSkipView();
                            }}
                            style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                              {allViewSkipped ? (
                                <>
                                  <RotateCcw size={15} color="#FF9500" />
                                  <span style={{ color: '#FF9500' }}>Deshacer omisión de {viewSkipLabel || 'la lista'}</span>
                                </>
                              ) : (
                                <>
                                  <SkipForward size={15} color="#FF9500" />
                                  <span>Omitir pendientes de {viewSkipLabel || 'este período'}</span>
                                </>
                              )}
                            </div>
                          </button>
                        </>
                      )}

                      {(onExportIcs || onExportPdf || onOpenIntegrations) && (
                        <>
                          <div className="ios-dropdown-divider" style={{ height: 1, background: 'var(--border-subtle)', margin: '4px 0' }} />
                          {onOpenIntegrations && (
                            <button
                              className="ios-dropdown-item"
                              onClick={() => {
                                HapticService.selection();
                                setIsMenuOpen(false);
                                onOpenIntegrations();
                              }}
                              style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%' }}
                            >
                              <Share2 size={14} color="var(--accent-purple, #af52de)" />
                              <span style={{ whiteSpace: 'nowrap' }}>Vincular e Integraciones...</span>
                            </button>
                          )}
                          {onExportIcs && (
                            <button
                              className="ios-dropdown-item"
                              onClick={() => {
                                HapticService.selection();
                                setIsMenuOpen(false);
                                onExportIcs();
                              }}
                              style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%' }}
                            >
                              <Calendar size={14} color="var(--accent-primary)" />
                              <span style={{ whiteSpace: 'nowrap' }}>Exportar a iCalendar (.ics)</span>
                            </button>
                          )}
                          {onExportPdf && (
                            <button
                              className="ios-dropdown-item"
                              onClick={() => {
                                HapticService.selection();
                                setIsMenuOpen(false);
                                onExportPdf();
                              }}
                              style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%' }}
                            >
                              <Printer size={14} color="#ff9500" />
                              <span style={{ whiteSpace: 'nowrap' }}>Imprimir / Exportar a PDF</span>
                            </button>
                          )}
                        </>
                      )}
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
