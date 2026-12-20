import React, { useState, useEffect, useRef } from 'react';
import { isTaskDurationDisabled } from '../../../utils/taskDuration';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence, useDragControls } from 'framer-motion';
import { 
  CheckCircle, Info, IndentIncrease, IndentDecrease, Calendar, 
  AlertCircle, Flag, FolderInput, LayoutList, Copy, Play, Trash2, 
  ChevronRight, ArrowLeft, Sun, CalendarDays, Clock, CalendarX, Edit3,
  ArrowUp, ArrowDown, ChevronDown, SlidersHorizontal, Coins, RotateCcw,
  CheckSquare, Mail, SkipForward, Bot, ShieldAlert
} from 'lucide-react';
import type { TaskItem } from '../../../models/Task';
import { useAppStore } from '../../../store/useAppStore';
import { HapticService } from '../../../services/HapticService';
import { SoundService } from '../../../services/SoundService';
import { SpotlightBackdrop, type SpotlightRect } from '../../ui/SpotlightBackdrop';
import { formatEuro } from '../../../utils/format';
import { useFitMenuInViewport } from '../../../hooks/useFitMenuInViewport';
import { IntegrationService } from '../../../services/IntegrationService';
import { focusOnMount } from '../../../utils/focusOnMount';
import { formatSectionTitle } from '../../../utils/sectionRoutine';
import { buildAllMoveDestinations } from '../../../utils/taskMove';

export interface TaskContextMenuProps {
  task: TaskItem;
  isOpen: boolean;
  onClose: () => void;
  position: { x: number; y: number; maxHeight: number };
  /** Rectángulo de la tarjeta que abrió el menú, para mantenerla nítida sobre el telón. */
  triggerRect?: SpotlightRect | null;
  /** La tarjeta en sí: el hueco nítido la sigue si la lista se desplaza. */
  getTriggerElement?: () => HTMLElement | null;
  onEdit: (id: string, initialFocus?: string) => void;
  nestTask: (taskId: string, parentId?: string) => void;
  previousTaskId?: string;
  setIsDeleteConfirmOpen: (open: boolean) => void;
  onOpenZenMode?: (id: string) => void;
  onToggle: (id: string, forceReverse?: boolean, isRolledOver?: boolean) => void;
  isCompleted: boolean;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
  /** Solo si la lista admite duración (rutinas): empezar esta tarea sola, como una sección o una lista. */
  onStartTask?: () => void;
  onToggleSelect?: () => void;
  onSkipTask?: () => void;
  isSkipped?: boolean;
}

export function TaskContextMenu({
  task,
  isOpen,
  onClose,
  position,
  triggerRect,
  getTriggerElement,
  onEdit,
  nestTask,
  previousTaskId,
  setIsDeleteConfirmOpen,
  onOpenZenMode,
  onToggle,
  isCompleted,
  onMoveUp,
  onMoveDown,
  canMoveUp,
  canMoveDown,
  onStartTask,
  onToggleSelect,
  onSkipTask,
  isSkipped
}: TaskContextMenuProps) {
  const updateTask = useAppStore(state => state.updateTask);
  const isMobile = typeof window !== 'undefined' && window.innerWidth <= 768;
  const sheetRef = useRef<HTMLDivElement>(null);
  // En el móvil solo se arrastra la hoja desde su asa: si arrastrara todo el cuerpo, el gesto vertical
  // le quitaba el desplazamiento al contenido y «Más opciones» no se podía recorrer.
  const dragControls = useDragControls();
  // Escritorio: con su altura real, el menú cabe siempre (debajo, encima o pegado al borde).
  useFitMenuInViewport(sheetRef, triggerRect, isOpen && !isMobile);

  // Escape cierra el menú (antes el fondo invisible seguía bloqueando los clics).
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <>
          <SpotlightBackdrop
            rect={triggerRect ?? null}
            getTarget={getTriggerElement}
            sheetRef={isMobile ? sheetRef : undefined}
            onClose={onClose}
            onWheel={onClose}
            radius={12}
            padding={0}
          />

          {/* Floating Popover Container / Mobile Bottom Action Sheet */}
          <motion.div
            ref={sheetRef}
            className="ios-dropdown-menu"
            initial={isMobile ? { y: '100%' } : { opacity: 0, scale: 0.95, y: -4 }}
            animate={isMobile ? { y: 0 } : { opacity: 1, scale: 1, y: 0 }}
            exit={isMobile ? { y: '100%' } : { opacity: 0, scale: 0.95, y: -4 }}
            transition={{ type: 'spring', damping: 28, stiffness: 450 }}
            drag={isMobile ? "y" : false}
            dragListener={false}
            dragControls={dragControls}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0.05, bottom: 0.7 }}
            onDragEnd={isMobile ? (_e, info) => {
              if (info.offset.y > 80 || info.velocity.y > 400) {
                onClose();
              }
            } : undefined}
            style={isMobile ? {
              position: 'fixed',
              left: 0,
              right: 0,
              bottom: 0,
              zIndex: 999995,
              background: 'var(--bg-material, rgba(255,255,255,0.85))',
              backdropFilter: 'blur(30px) saturate(180%)',
              WebkitBackdropFilter: 'blur(30px) saturate(180%)',
              borderTop: '1px solid var(--border-subtle, rgba(0,0,0,0.12))',
              borderRadius: '20px 20px 0 0',
              padding: '12px 16px max(24px, env(safe-area-inset-bottom))',
              boxShadow: '0 -10px 40px rgba(0,0,0,0.3)',
              display: 'flex',
              flexDirection: 'column',
              // dvh: la altura visible real en iOS (con vh la hoja pasaba por debajo de la barra de Safari y
              // tapaba la fila de arriba); siempre queda un hueco para ver a qué tarea se refiere.
              maxHeight: 'min(78dvh, calc(100dvh - 120px))',
              overflowY: 'auto',
              overflowX: 'hidden',
              boxSizing: 'border-box',
              overscrollBehavior: 'contain',
              WebkitOverflowScrolling: 'touch',
            } : {
              position: 'fixed',
              zIndex: 999995,
              top: position.y,
              left: Math.max(12, Math.min(position.x, window.innerWidth - 265)),
              width: 250,
              minWidth: 240,
              background: 'var(--bg-material, rgba(255,255,255,0.85))',
              backdropFilter: 'blur(30px) saturate(180%)',
              WebkitBackdropFilter: 'blur(30px) saturate(180%)',
              borderRadius: '14px',
              boxShadow: '0 10px 32px rgba(0,0,0,0.18), 0 2px 8px rgba(0,0,0,0.06)',
              border: '1px solid var(--border-subtle, rgba(0,0,0,0.08))',
              padding: 6,
              display: 'flex',
              flexDirection: 'column',
              gap: 2,
              maxHeight: `${position.maxHeight}px`,
              overflowY: 'auto',
              overflowX: 'hidden',
              boxSizing: 'border-box',
              overscrollBehavior: 'contain',
              WebkitOverflowScrolling: 'touch',
              scrollbarWidth: 'none',
            }}
            onClick={e => e.stopPropagation()}
          >
            {isMobile && (
              <div
                onPointerDown={(e) => dragControls.start(e)}
                style={{ touchAction: 'none', padding: '4px 0 12px', margin: '-4px 0 0', flexShrink: 0, cursor: 'grab' }}
                aria-hidden="true"
              >
                <div style={{ width: 36, height: 5, borderRadius: 3, background: 'var(--border-subtle, rgba(142, 142, 147, 0.4))', margin: '0 auto' }} />
              </div>
            )}
            {isMobile && (
              <div style={{ padding: '0 8px 8px', fontSize: '0.82rem', color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flexShrink: 0 }}>
                {task.title}
              </div>
            )}
            <MenuActions 
              task={task} 
              setContextMenuOpen={(open) => { if (!open) onClose(); }} 
              onEdit={onEdit} 
              nestTask={nestTask} 
              previousTaskId={previousTaskId} 
              setIsDeleteConfirmOpen={setIsDeleteConfirmOpen} 
              updateTask={updateTask} 
              onOpenZenMode={onOpenZenMode}
              onToggle={onToggle}
              isCompleted={isCompleted}
              onMoveUp={onMoveUp}
              onMoveDown={onMoveDown}
              canMoveUp={canMoveUp}
              canMoveDown={canMoveDown}
              onStartTask={onStartTask}
              onToggleSelect={onToggleSelect}
              onSkipTask={onSkipTask}
              isSkipped={isSkipped}
            />
          </motion.div>
        </>
      )}
    </AnimatePresence>,
    document.body
  );
}

interface MenuActionsProps {
  task: TaskItem;
  setContextMenuOpen: (open: boolean) => void;
  onEdit: (id: string, initialFocus?: string) => void;
  nestTask: (taskId: string, parentId?: string) => void;
  previousTaskId?: string;
  setIsDeleteConfirmOpen: (open: boolean) => void;
  updateTask: (id: string, updates: Partial<TaskItem>) => void;
  onOpenZenMode?: (id: string) => void;
  onToggle: (id: string, forceReverse?: boolean, isRolledOver?: boolean) => void;
  isCompleted: boolean;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
  onStartTask?: () => void;
  onToggleSelect?: () => void;
  onSkipTask?: () => void;
  isSkipped?: boolean;
}

function MenuActions({
  task,
  setContextMenuOpen,
  onEdit,
  nestTask,
  previousTaskId,
  setIsDeleteConfirmOpen,
  updateTask,
  onOpenZenMode,
  onToggle,
  isCompleted,
  onMoveUp,
  onMoveDown,
  canMoveUp,
  canMoveDown,
  onStartTask,
  onToggleSelect,
  onSkipTask,
  isSkipped
}: MenuActionsProps) {
  const addTask = useAppStore(state => state.addTask);
  const restoreTask = useAppStore(state => state.restoreTask);
  const lists = useAppStore(state => state.lists);
  const listSections = useAppStore(state => state.listSections);
  const moveTaskToDestination = useAppStore(state => state.moveTaskToDestination);

  const [currentSubmenu, setCurrentSubmenu] = useState<'main' | 'move_list' | 'move_section' | 'due_date' | 'priority' | 'price' | 'duration'>('main');
  const [sectionSearch, setSectionSearch] = useState('');
  const [showMoreActions, setShowMoreActions] = useState(false);
  const moreActionsBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (showMoreActions && moreActionsBtnRef.current) {
      const timer = setTimeout(() => {
        moreActionsBtnRef.current?.scrollIntoView({
          behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
          block: 'start',
        });
      }, 50);
      return () => clearTimeout(timer);
    }
  }, [showMoreActions]);

  const allDestinationGroups = React.useMemo(
    () => buildAllMoveDestinations(lists || [], listSections || [], task.categoryId),
    [lists, listSections, task.categoryId]
  );

  const taskList = lists?.find(l => l.id === task.categoryId);
  const isFinancialMode = Boolean(
    taskList?.isFinancial ||
    taskList?.id === 'compra' ||
    taskList?.name?.toLowerCase().includes('compra') ||
    task.price !== undefined
  );

  const clearDragArtifacts = () => {
    if (typeof document !== 'undefined') {
      document.querySelectorAll('[data-drag-over-pos], [data-touch-drag-over], [data-task-drop-section], [data-section-drag-over]').forEach(el => {
        el.removeAttribute('data-drag-over-pos');
        el.removeAttribute('data-touch-drag-over');
        el.removeAttribute('data-task-drop-section');
        el.removeAttribute('data-section-drag-over');
      });
    }
  };

  // Submenu: Mover a lista
  if (currentSubmenu === 'move_list') {
    const targetLists = allDestinationGroups;
    return (
      <div style={{ display: 'flex', flexDirection: 'column' }}>
        <SubmenuHeader title="Trasladar a lista" onBack={() => setCurrentSubmenu('main')} />
        <div className="ios-dropdown-divider" />
        <div style={{ maxHeight: 280, overflowY: 'auto', padding: '4px 0' }}>
          {targetLists.map(group => {
            const isCurrent = (task.categoryId || 'inbox') === group.listId;
            return (
              <button
                key={group.listId}
                type="button"
                className="ios-dropdown-item"
                onClick={() => {
                  moveTaskToDestination(task.id, { listId: group.listId, sectionId: null });
                  clearDragArtifacts();
                  setContextMenuOpen(false);
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  width: '100%',
                  color: isCurrent ? 'var(--accent-primary)' : 'var(--text-primary)',
                  fontWeight: isCurrent ? 600 : 500,
                }}
              >
                <span style={{ width: 10, height: 10, borderRadius: '50%', background: group.listColor, flexShrink: 0 }} />
                <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{group.listName}</span>
                {isCurrent && <CheckCircle size={15} color="var(--accent-primary)" />}
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  // Submenu: Trasladar a sección (apertura completa: lista actual + cualquier otra lista y frecuencias)
  if (currentSubmenu === 'move_section') {
    const query = sectionSearch.trim().toLowerCase();
    const totalChoices = allDestinationGroups.reduce((sum, g) => sum + g.sections.length, 0);
    return (
      <div style={{ display: 'flex', flexDirection: 'column' }}>
        <SubmenuHeader title="Trasladar a sección" onBack={() => { setSectionSearch(''); setCurrentSubmenu('main'); }} />
        <div className="ios-dropdown-divider" />
        {totalChoices > 8 && (
          <div style={{ padding: '6px 8px 4px' }}>
            <input
              type="search"
              value={sectionSearch}
              onChange={(e) => setSectionSearch(e.target.value)}
              placeholder="Buscar lista o sección..."
              aria-label="Buscar lista o sección"
              style={{
                width: '100%',
                boxSizing: 'border-box',
                padding: '6px 10px',
                borderRadius: 8,
                border: '1px solid var(--border-subtle)',
                background: 'var(--bg-surface, var(--bg-base))',
                color: 'var(--text-primary)',
                fontSize: '0.84rem',
              }}
            />
          </div>
        )}
        <div style={{ maxHeight: 300, overflowY: 'auto', padding: '4px 0' }}>
          {!query && (
            <button
              type="button"
              className="ios-dropdown-item"
              onClick={() => {
                moveTaskToDestination(task.id, { listId: task.categoryId || 'inbox', sectionId: null, cycleId: null });
                clearDragArtifacts();
                setContextMenuOpen(false);
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                width: '100%',
                color: !task.sectionId && !task.cycle_id ? 'var(--accent-primary)' : 'var(--text-primary)',
                fontWeight: !task.sectionId && !task.cycle_id ? 600 : 500,
              }}
            >
              <span>Sin sección (en esta lista)</span>
              {!task.sectionId && !task.cycle_id && <CheckCircle size={15} color="var(--accent-primary)" />}
            </button>
          )}
          {allDestinationGroups.map(group => {
            const listMatches = !query || group.listName.toLowerCase().includes(query);
            const matchingSecs = group.sections.filter(
              sec => listMatches || sec.label.toLowerCase().includes(query) || (sec.parentName || '').toLowerCase().includes(query)
            );
            if (matchingSecs.length === 0 && !listMatches) return null;
            return (
              <div key={group.listId} style={{ paddingTop: 4 }}>
                <div style={{
                  padding: '4px 10px 2px',
                  fontSize: '0.72rem',
                  fontWeight: 700,
                  color: 'var(--text-tertiary)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                }}>
                  <span style={{ width: 7, height: 7, borderRadius: '50%', background: group.listColor, flexShrink: 0 }} />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {group.listName}{group.isCurrentList ? ' (actual)' : ''}
                  </span>
                </div>
                {matchingSecs.map(sec => {
                  const isCurrent = Boolean(
                    (sec.sectionId && task.sectionId === sec.sectionId) ||
                    (sec.isVirtualFrequency && sec.cycleId && (task.categoryId || 'inbox') === group.listId && task.cycle_id === sec.cycleId)
                  );
                  return (
                    <button
                      key={sec.key}
                      type="button"
                      className="ios-dropdown-item"
                      onClick={() => {
                        moveTaskToDestination(task.id, {
                          listId: group.listId,
                          sectionId: sec.sectionId,
                          cycleId: sec.cycleId,
                        });
                        clearDragArtifacts();
                        setContextMenuOpen(false);
                      }}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        width: '100%',
                        paddingLeft: sec.isChild ? '22px' : '12px',
                        color: isCurrent ? 'var(--accent-primary)' : 'var(--text-primary)',
                        fontWeight: isCurrent ? 600 : sec.isChild ? 450 : 550,
                      }}
                    >
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'flex', alignItems: 'center', gap: 4 }}>
                        {sec.isChild && <span style={{ opacity: 0.45, fontSize: '0.85em' }}>└</span>}
                        <span>{formatSectionTitle(sec.label)}</span>
                        {sec.parentName && <span style={{ fontSize: '0.75rem', opacity: 0.55, marginLeft: 4 }}>({formatSectionTitle(sec.parentName)})</span>}
                      </span>
                      {isCurrent && <CheckCircle size={15} color="var(--accent-primary)" />}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // Submenu: Fecha límite
  if (currentSubmenu === 'due_date') {
    const handleSetDueDate = (iso?: string) => {
      updateTask(task.id, { dueDate: iso });
      setContextMenuOpen(false);
    };

    return (
      <div style={{ display: 'flex', flexDirection: 'column' }}>
        <SubmenuHeader title="Fecha límite" onBack={() => setCurrentSubmenu('main')} />
        <div className="ios-dropdown-divider" />
        <div style={{ padding: '4px 0' }}>
          <ActionRow 
            icon={<Sun size={16} color="#007aff" />} 
            label="Hoy" 
            sublabel="18:00"
            onClick={() => {
              const d = new Date(); d.setHours(18, 0, 0, 0);
              handleSetDueDate(d.toISOString());
            }} 
          />
          <ActionRow 
            icon={<Calendar size={16} color="#ff9500" />} 
            label="Mañana" 
            sublabel="09:00"
            onClick={() => {
              const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0);
              handleSetDueDate(d.toISOString());
            }} 
          />
          <ActionRow 
            icon={<CalendarDays size={16} color="#5856d6" />} 
            label="Este fin de semana" 
            sublabel="Sábado 10:00"
            onClick={() => {
              const d = new Date();
              const day = d.getDay();
              const diff = day === 6 ? 7 : (6 - day);
              d.setDate(d.getDate() + diff); d.setHours(10, 0, 0, 0);
              handleSetDueDate(d.toISOString());
            }} 
          />
          <ActionRow 
            icon={<Clock size={16} color="#34c759" />} 
            label="Próxima semana" 
            sublabel="Lunes 09:00"
            onClick={() => {
              const d = new Date();
              const day = d.getDay();
              const diff = (day === 0 ? 1 : 8 - day);
              d.setDate(d.getDate() + diff); d.setHours(9, 0, 0, 0);
              handleSetDueDate(d.toISOString());
            }} 
          />
          {task.dueDate && (
            <>
              <div className="ios-dropdown-divider" />
              <ActionRow 
                icon={<CalendarX size={16} color="var(--accent-red)" />} 
                label="Sin fecha límite" 
                labelColor="var(--accent-red)"
                onClick={() => handleSetDueDate(undefined)} 
              />
            </>
          )}
          <div className="ios-dropdown-divider" />
          <ActionRow 
            icon={<Edit3 size={16} color="var(--accent-primary)" />} 
            label="Personalizar fecha..." 
            onClick={() => {
              setContextMenuOpen(false);
              onEdit(task.id);
            }} 
          />
        </div>
      </div>
    );
  }

  // Submenu: Prioridad
  if (currentSubmenu === 'priority') {
    const priorities: { value: 'none' | 'low' | 'medium' | 'high'; label: string; marks: string; color: string }[] = [
      { value: 'none', label: 'Ninguna', marks: '', color: 'var(--text-primary)' },
      { value: 'low', label: 'Baja', marks: '!', color: '#34c759' },
      { value: 'medium', label: 'Media', marks: '!!', color: '#ff9500' },
      { value: 'high', label: 'Alta (Urgente)', marks: '!!!', color: '#ff3b30' },
    ];

    return (
      <div style={{ display: 'flex', flexDirection: 'column' }}>
        <SubmenuHeader title="Prioridad" onBack={() => setCurrentSubmenu('main')} />
        <div className="ios-dropdown-divider" />
        <div style={{ padding: '4px 0' }}>
          {priorities.map(p => {
            const isCurrent = (task.priority || 'none') === p.value;
            return (
              <button
                key={p.value}
                type="button"
                className="ios-dropdown-item"
                onClick={() => {
                  updateTask(task.id, { priority: p.value });
                  setContextMenuOpen(false);
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  width: '100%',
                  color: isCurrent ? 'var(--accent-primary)' : 'var(--text-primary)',
                  fontWeight: isCurrent ? 600 : 500,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  {p.marks && <span style={{ fontWeight: 800, color: p.color, width: 22 }}>{p.marks}</span>}
                  <span>{p.label}</span>
                </div>
                {isCurrent && <CheckCircle size={15} color="var(--accent-primary)" />}
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  // Submenu: Precio / Coste
  if (currentSubmenu === 'price') {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: '4px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '4px 8px 4px' }}>
          <button 
            type="button"
            onClick={() => setCurrentSubmenu('main')}
            style={{ display: 'flex', alignItems: 'center', gap: 4, background: 'transparent', border: 'none', color: 'var(--accent-primary)', cursor: 'pointer', fontSize: '0.85rem', fontWeight: 600, padding: 0 }}
          >
            <ArrowLeft size={16} /> Volver
          </button>
          <span style={{ flex: 1, textAlign: 'center', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)', marginRight: 20 }}>
            Precio / Coste
          </span>
        </div>
        <div className="ios-dropdown-divider" />
        
        {/* Input numérico directo */}
        <div style={{ padding: '6px 8px', display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', flex: 1 }}>Importe (€):</span>
          <input
            type="number"
            step="0.01"
            min="0"
            ref={focusOnMount}
            placeholder="0.00"
            defaultValue={task.price !== undefined ? task.price : ''}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                const val = parseFloat((e.target as HTMLInputElement).value);
                updateTask(task.id, { price: !isNaN(val) && val > 0 ? val : undefined });
                setContextMenuOpen(false);
              }
            }}
            onBlur={(e) => {
              const val = parseFloat(e.target.value);
              updateTask(task.id, { price: !isNaN(val) && val > 0 ? val : undefined });
            }}
            style={{
              width: 90,
              padding: '5px 8px',
              borderRadius: 8,
              border: '1px solid var(--border-subtle)',
              background: 'var(--bg-surface)',
              color: 'var(--text-primary)',
              fontSize: '0.92rem',
              fontWeight: 600,
              textAlign: 'right'
            }}
          />
        </div>

        {/* Botones rápidos de importes */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6, padding: '0 8px 6px' }}>
          {[10, 20, 50, 100].map(amt => (
            <button
              key={amt}
              type="button"
              onClick={() => {
                updateTask(task.id, { price: amt });
                setContextMenuOpen(false);
              }}
              className="ios-dropdown-item"
              style={{
                justifyContent: 'center',
                padding: '6px 0',
                borderRadius: 8,
                background: task.price === amt ? 'rgba(0, 122, 255, 0.15)' : 'var(--bg-hover, rgba(0,0,0,0.04))',
                color: task.price === amt ? 'var(--accent-primary)' : 'var(--text-primary)',
                fontWeight: 600,
                fontSize: '0.82rem',
                border: '1px solid var(--border-subtle)'
              }}
            >
              {amt} €
            </button>
          ))}
        </div>

        {task.price !== undefined && task.price > 0 && (
          <button
            type="button"
            onClick={() => {
              updateTask(task.id, { price: undefined });
              setContextMenuOpen(false);
            }}
            className="ios-dropdown-item"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--accent-red, #ff3b30)',
              fontSize: '0.82rem',
              fontWeight: 500,
              padding: '6px 8px'
            }}
          >
            Quitar precio
          </button>
        )}
      </div>
    );
  }

  // Vista Principal
  // Si la tarea está en la papelera, menú limpio con Restaurar y Eliminar definitivamente
  if (task.deleted_at) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column' }}>
        <ActionRow 
          icon={<RotateCcw size={16} color="var(--accent-primary, #007aff)" />} 
          label="Restaurar recordatorio" 
          onClick={() => {
            setContextMenuOpen(false);
            HapticService.notification('success');
            SoundService.playUncomplete();
            restoreTask(task.id);
          }} 
        />
        <div className="ios-dropdown-divider" />
        <ActionRow 
          icon={<Trash2 size={16} color="#ff3b30" />} 
          label="Eliminar definitivamente" 
          labelColor="#ff3b30" 
          onClick={() => {
            setContextMenuOpen(false);
            setIsDeleteConfirmOpen(true);
          }} 
        />
      </div>
    );
  }

  // Submenu: Duración
  if (currentSubmenu === 'duration') {
    const isDurationDisabled = isTaskDurationDisabled(task);

    return (
      <div style={{ display: 'flex', flexDirection: 'column' }}>
        <SubmenuHeader title="Duración" onBack={() => setCurrentSubmenu('main')} />
        <div className="ios-dropdown-divider" />
        <div style={{ padding: '4px 0' }}>
          {/* Opción rápida: Desactivar o Activar duración */}
          <ActionRow 
            icon={<Clock size={16} color={isDurationDisabled ? 'var(--text-tertiary)' : '#ff3b30'} />} 
            label={isDurationDisabled ? "Activar duración" : "Desactivar duración"}
            subtitle={isDurationDisabled ? "Permitir estimar o asignar minutos" : "No estimar ni sumar tiempo"}
            onClick={() => {
              setContextMenuOpen(false);
              if (isDurationDisabled) {
                updateTask(task.id, { disableDuration: undefined, duration: undefined });
              } else {
                updateTask(task.id, { disableDuration: undefined, duration: 0 });
              }
              HapticService.selection();
            }} 
          />

          <div className="ios-dropdown-divider" />

          <div style={{ padding: '6px 12px 2px', fontSize: '0.72rem', fontWeight: 600, color: 'var(--text-tertiary)', }}>
            Preajustes rápidos
          </div>

          {[5, 10, 15, 25, 30, 45, 60].map(mins => {
            const isSelected = !isDurationDisabled && task.duration === mins;
            return (
              <ActionRow
                key={mins}
                icon={<Clock size={16} color={isSelected ? 'var(--accent-primary)' : 'var(--text-secondary)'} />}
                label={`${mins} minutos`}
                trailing={isSelected ? <CheckCircle size={15} color="var(--accent-primary)" /> : undefined}
                onClick={() => {
                  setContextMenuOpen(false);
                  updateTask(task.id, { disableDuration: undefined, duration: mins });
                  HapticService.selection();
                }}
              />
            );
          })}

          <div className="ios-dropdown-divider" />
          <ActionRow 
            icon={<Edit3 size={16} color="var(--accent-primary)" />} 
            label="Personalizar temporizador..." 
            onClick={() => {
              setContextMenuOpen(false);
              onEdit(task.id, 'duration');
            }} 
          />
        </div>
      </div>
    );
  }

  const isUrgent = task.priority === 'high';

  return (
    <>
      {/* 1. Marcar como completado */}
      <ActionRow 
        icon={<CheckCircle size={16} />} 
        label={isCompleted ? "Marcar como pendiente" : "Marcar como completado"} 
        onClick={() => { 
          setContextMenuOpen(false); 
          onToggle(task.id, undefined, task._isRolledOver); 
        }} 
      />

      {/* Omitir este período */}
      {onSkipTask && (
        <ActionRow 
          icon={<SkipForward size={16} color={isSkipped ? 'var(--text-tertiary)' : '#ff9500'} />} 
          label={isSkipped ? "Deshacer omisión" : "Omitir este período"} 
          sublabel={task.consecutiveSkipCount && task.consecutiveSkipCount > 0 ? `Llevas ${task.consecutiveSkipCount} omitida${task.consecutiveSkipCount > 1 ? 's' : ''} seguida${task.consecutiveSkipCount > 1 ? 's' : ''}` : undefined}
          onClick={() => { 
            setContextMenuOpen(false); 
            onSkipTask(); 
          }} 
        />
      )}

      <div className="ios-dropdown-divider" />

      {/* Marcar o cambiar autoría de ejecución: Usuario vs IA */}
      <ActionRow 
        icon={<Bot size={16} color="var(--accent-purple, #af52de)" />} 
        label={task.completedBy === 'ai' ? "Cambiar a hecha por ti (manual)" : "Marcar como realizada por la IA"} 
        subtitle={task.completedBy === 'ai' ? "Registrada como completada por la IA" : "Registra que esta tarea la hizo o adelantó la IA"}
        onClick={() => { 
          setContextMenuOpen(false); 
          if (task.completedBy === 'ai') {
            updateTask(task.id, { completedBy: 'user' });
            window.dispatchEvent(new CustomEvent('show-toast', { detail: 'Registrada como completada manualmente por ti' }));
          } else {
            updateTask(task.id, { 
              completedBy: 'ai', 
              status: 'completed', 
              completed_at: new Date().toISOString() 
            });
            SoundService.playComplete();
            HapticService.notification('success');
            window.dispatchEvent(new CustomEvent('show-toast', { detail: '🤖 Tarea marcada como realizada por la IA' }));
          }
        }} 
      />

      <div className="ios-dropdown-divider" />

      {/* 2. Editar recordatorio (Panel de metadatos) */}
      <ActionRow
        icon={<Info size={16} />}
        label="Editar recordatorio"
        onClick={() => {
          setContextMenuOpen(false);
          onEdit(task.id);
        }}
      />

      {/* Empezar esta tarea sola (solo en listas con duración: rutinas) */}
      {onStartTask && !isCompleted && (
        <ActionRow
          icon={<Play size={16} fill="var(--accent-primary)" color="var(--accent-primary)" />}
          label="Empezar"
          onClick={() => {
            setContextMenuOpen(false);
            onStartTask();
          }}
        />
      )}

      {/* Seleccionar recordatorios */}
      {onToggleSelect && (
        <ActionRow
          icon={<CheckSquare size={16} color="var(--accent-primary)" />}
          label="Seleccionar..."
          onClick={() => {
            setContextMenuOpen(false);
            onToggleSelect();
          }}
        />
      )}

      <div className="ios-dropdown-divider" />

      {/* 3. Fecha límite */}
      <ActionRow 
        icon={<Calendar size={16} />} 
        label="Fecha límite"
        sublabel={task.dueDate ? new Date(task.dueDate).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }) : undefined}
        trailing={<ChevronRight size={14} color="var(--text-tertiary)" />}
        onClick={() => setCurrentSubmenu('due_date')} 
      />

      {/* 4. Marcar como urgente / Prioridad */}
      <ActionRow 
        icon={<AlertCircle size={16} color={isUrgent ? '#ff3b30' : undefined} />} 
        label={isUrgent ? "Quitar urgencia" : "Marcar como urgente"}
        trailing={<ChevronRight size={14} color="var(--text-tertiary)" />}
        onClick={() => setCurrentSubmenu('priority')} 
      />

      {/* 5. Precio / Coste (solo si la lista es de compra, está en modo financiero o la tarea ya tiene precio) */}
      {isFinancialMode && (
        <ActionRow 
          icon={<Coins size={16} />} 
          label="Precio / Coste"
          sublabel={task.price !== undefined && task.price > 0 ? formatEuro(task.price) : undefined}
          trailing={<ChevronRight size={14} color="var(--text-tertiary)" />}
          onClick={() => setCurrentSubmenu('price')} 
        />
      )}

      {/* 6. Con marca */}
      <ActionRow 
        icon={<Flag size={16} color={task.flagged ? '#ff9500' : undefined} fill={task.flagged ? '#ff9500' : 'none'} />} 
        label={task.flagged ? "Quitar marca" : "Con marca"} 
        onClick={() => { 
          setContextMenuOpen(false); 
          updateTask(task.id, { flagged: !task.flagged }); 
        }} 
      />

      {/* 7. Duración */}
      <ActionRow 
        icon={<Clock size={16} color={isTaskDurationDisabled(task) ? 'var(--text-tertiary)' : 'var(--accent-primary)'} />} 
        label="Duración"
        sublabel={isTaskDurationDisabled(task) ? "Desactivada" : (typeof task.duration === 'number' && task.duration > 0 ? `${task.duration} min` : "Auto")}
        trailing={<ChevronRight size={14} color="var(--text-tertiary)" />}
        onClick={() => setCurrentSubmenu('duration')} 
      />

      {/* «Anular sangría» está una sola vez, en «Más opciones», junto a «Sangrar». */}
      <div className="ios-dropdown-divider" />

      {/* Botón desplegable: Más opciones... */}
      <button
        ref={moreActionsBtnRef}
        type="button"
        className="ios-dropdown-item"
        onClick={() => {
          HapticService.selection();
          setShowMoreActions(prev => !prev);
        }}
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          width: '100%',
          background: showMoreActions ? 'var(--bg-hover)' : 'transparent',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <SlidersHorizontal size={16} />
          <span>{showMoreActions ? 'Menos opciones' : 'Más opciones...'}</span>
        </div>
        <ChevronDown size={14} style={{ transform: showMoreActions ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s', color: 'var(--text-tertiary)' }} />
      </button>

      {showMoreActions && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2, padding: '2px 0' }}>
          {/* Reordenación manual rápida: Mover arriba / Mover abajo */}
          {(onMoveUp || onMoveDown) && (
            <div style={{ display: 'flex', gap: 6, padding: '4px 6px' }}>
              <button
                type="button"
                disabled={!canMoveUp}
                onClick={() => {
                  setContextMenuOpen(false);
                  onMoveUp?.();
                }}
                className="ios-dropdown-item"
                style={{
                  flex: 1,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 5,
                  padding: '6px 8px',
                  borderRadius: 8,
                  background: canMoveUp ? 'var(--bg-hover, rgba(0,0,0,0.06))' : 'transparent',
                  color: canMoveUp ? 'var(--text-primary)' : 'var(--text-tertiary)',
                  border: '1px solid var(--border-subtle)',
                  fontSize: '0.80rem',
                  fontWeight: 600,
                  cursor: canMoveUp ? 'pointer' : 'default',
                  opacity: canMoveUp ? 1 : 0.4,
                  minHeight: 34,
                }}
                title="Subir posición en la lista"
              >
                <ArrowUp size={13} strokeWidth={2.5} />
                <span>Mover arriba</span>
              </button>
              <button
                type="button"
                disabled={!canMoveDown}
                onClick={() => {
                  setContextMenuOpen(false);
                  onMoveDown?.();
                }}
                className="ios-dropdown-item"
                style={{
                  flex: 1,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 5,
                  padding: '6px 8px',
                  borderRadius: 8,
                  background: canMoveDown ? 'var(--bg-hover, rgba(0,0,0,0.06))' : 'transparent',
                  color: canMoveDown ? 'var(--text-primary)' : 'var(--text-tertiary)',
                  border: '1px solid var(--border-subtle)',
                  fontSize: '0.80rem',
                  fontWeight: 600,
                  cursor: canMoveDown ? 'pointer' : 'default',
                  opacity: canMoveDown ? 1 : 0.4,
                  minHeight: 34,
                }}
                title="Bajar posición en la lista"
              >
                <ArrowDown size={13} strokeWidth={2.5} />
                <span>Mover abajo</span>
              </button>
            </div>
          )}

          {/* Sangrar / Anular sangría de recordatorio */}
          {task.parentId ? (
            <ActionRow 
              icon={<IndentDecrease size={16} color="var(--accent-primary)" />} 
              label="Anular sangría" 
              subtitle="Convertir en principal"
              onClick={() => { 
                setContextMenuOpen(false); 
                nestTask(task.id, undefined); 
              }} 
            />
          ) : previousTaskId ? (
            <ActionRow 
              icon={<IndentIncrease size={16} color="var(--accent-primary)" />} 
              label="Sangrar recordatorio" 
              sublabel="Hacer subtarea"
              onClick={() => { 
                setContextMenuOpen(false); 
                nestTask(task.id, previousTaskId); 
              }} 
            />
          ) : null}

          {/* Trasladar a lista */}
          <ActionRow 
            icon={<FolderInput size={16} />} 
            label="Trasladar a lista..." 
            trailing={<ChevronRight size={14} color="var(--text-tertiary)" />}
            onClick={() => setCurrentSubmenu('move_list')} 
          />

          {/* Trasladar a sección (siempre disponible con todas las listas y frecuencias) */}
          <ActionRow 
            icon={<LayoutList size={16} />} 
            label="Trasladar a sección..." 
            trailing={<ChevronRight size={14} color="var(--text-tertiary)" />}
            onClick={() => setCurrentSubmenu('move_section')} 
          />

          {/* Duplicar */}
          <ActionRow 
            icon={<Copy size={16} />} 
            label="Duplicar" 
            onClick={() => { 
              addTask({ 
                ...task, 
                id: crypto.randomUUID(), 
                title: `${task.title} (copia)`, 
                created_at: new Date().toISOString(), 
                updated_at: new Date().toISOString(),
                status: 'pending'
              }); 
              setContextMenuOpen(false); 
            }} 
          />

          {/* Imprescindible para Plan de Emergencia */}
          <ActionRow
            icon={<ShieldAlert size={16} color={task.isEssential ? '#ff9500' : undefined} />}
            label={task.isEssential ? 'Quitar de imprescindibles' : 'Marcar como imprescindible'}
            sublabel="Plan de Emergencia"
            onClick={() => {
              useAppStore.getState().toggleTaskEssential(task.id);
              setContextMenuOpen(false);
            }}
          />

          {/* Modo Enfoque Zen (opcional) */}
          {onOpenZenMode && (
            <ActionRow 
              icon={<Play size={16} color="var(--accent-primary)" fill="var(--accent-primary)" />} 
              label="Modo Enfoque Zen" 
              onClick={() => { setContextMenuOpen(false); onOpenZenMode(task.id); }} 
            />
          )}

          {/* Integración Google Calendar */}
          <ActionRow 
            icon={<Calendar size={16} color="var(--accent-primary)" />} 
            label="Añadir a Google Calendar" 
            onClick={() => { 
              setContextMenuOpen(false); 
              const url = IntegrationService.generateGoogleCalendarUrl(task);
              window.open(url, '_blank');
            }} 
          />

          {/* Integración Gmail */}
          <ActionRow 
            icon={<Mail size={16} color="#ea4335" />} 
            label="Buscar en Gmail" 
            onClick={() => { 
              setContextMenuOpen(false); 
              const url = IntegrationService.generateGmailSearchUrl(task.title);
              window.open(url, '_blank');
            }} 
          />
        </div>
      )}

      <div className="ios-dropdown-divider" />

      {/* 6. Eliminar recordatorio */}
      <ActionRow 
        icon={<Trash2 size={16} color="#ff3b30" />} 
        label="Eliminar recordatorio" 
        labelColor="#ff3b30" 
        onClick={() => { setContextMenuOpen(false); setIsDeleteConfirmOpen(true); }} 
      />
    </>
  );
}

/** Cabecera reutilizable de submenú: botón "Volver" + título centrado. */
function SubmenuHeader({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '4px 6px 6px' }}>
      <button
        type="button"
        onClick={onBack}
        aria-label="Volver al menú anterior"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 4,
          background: 'transparent',
          border: 'none',
          color: 'var(--accent-primary)',
          cursor: 'pointer',
          fontSize: '0.88rem',
          fontWeight: 600,
          padding: '4px 6px',
          borderRadius: 6
        }}
      >
        <ArrowLeft size={16} /> Volver
      </button>
      <span style={{ flex: 1, textAlign: 'center', fontSize: '0.86rem', fontWeight: 600, color: 'var(--text-secondary)', marginRight: 24 }}>
        {title}
      </span>
    </div>
  );
}

function ActionRow({
  icon, label, subtitle, sublabel, trailing, onClick, labelColor, disabled
}: {
  icon: React.ReactNode;
  label: string;
  /** Segunda línea en gris bajo el nombre (qué hace), como en los menús de iOS. */
  subtitle?: string;
  /** Valor actual a la derecha (p. ej. «3,50 €»). */
  sublabel?: string;
  trailing?: React.ReactNode;
  onClick: () => void;
  labelColor?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className={`ios-dropdown-item ${labelColor ? 'danger' : ''}`}
      onClick={disabled ? undefined : onClick}
      disabled={disabled}
      style={{
        width: '100%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.38 : 1,
        pointerEvents: disabled ? 'none' : 'auto',
        gap: 10,
        boxSizing: 'border-box'
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: 1 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 16, flexShrink: 0 }}>
          {icon}
        </div>
        <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
          <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{label}</span>
          {subtitle && (
            <span style={{ fontSize: '0.78rem', color: 'var(--text-tertiary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', marginTop: 1 }}>
              {subtitle}
            </span>
          )}
        </span>
      </div>
      {(sublabel || trailing) && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0, marginLeft: 'auto' }}>
          {sublabel && (
            <span style={{ fontSize: '0.8rem', color: 'var(--text-tertiary)', whiteSpace: 'nowrap' }}>
              {sublabel}
            </span>
          )}
          {trailing}
        </div>
      )}
    </button>
  );
}
