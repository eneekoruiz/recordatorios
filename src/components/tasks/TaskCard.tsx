import React, { useState, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { motion, useMotionValue, useTransform, AnimatePresence, useMotionValueEvent } from 'framer-motion';
import {
  CheckCircle,
  Trash2,
  Lock,
  Link2,
  Flag,
  MapPin,
  MoreHorizontal,
  Repeat,
  Edit3,
  ChevronDown,
  Copy,
  FolderOpen,
  IndentIncrease,
  IndentDecrease,
  X,
  Play,
  RotateCcw,
  GripVertical,
  Check,
  Calendar,
  Clock,
} from 'lucide-react';
import type { SnoozePreset, TaskItem } from '../../models/Task';
import { useAppStore, isTaskCompleted } from '../../store/useAppStore';
import { isCompletedInCurrentPeriod } from '../../services/TaskService';
import { SoundService } from '../../services/SoundService';
import { ConfirmModal } from '../ui/ConfirmModal';
import {
  formatCurrency,
  formatRelativeDueDate,
  getSnoozeDate,
  isOverdueLocal,
  isSameLocalDay,
  isSystemPreferenceList,
  normalizePriority,
} from '../../utils/dateUtils';

interface TaskCardProps {
  task: TaskItem;
  virtualStyle: React.CSSProperties;
  onToggle: (id: string, forceReverse?: boolean) => void;
  onDelete: (id: string) => void;
  onOpenZenMode?: (id: string) => void;
  onEdit: (id: string) => void;
  index?: number;
  showListName?: boolean;
  isFirstInSection?: boolean;
  isLastInSection?: boolean;
  previousTaskId?: string;
  hasChildren?: boolean;
  childCount?: number;
  completedChildCount?: number;
  isExpanded?: boolean;
  onToggleExpand?: () => void;
  indent?: number;
  isMobile?: boolean;
  isBlocked?: boolean;
  isTrashView?: boolean;
  onRestore?: (id: string) => void;
  onPermanentDelete?: (id: string) => void;
  isSelectionMode?: boolean;
  isSelected?: boolean;
  onToggleSelect?: (id: string) => void;
  canReorder?: boolean;
  onDragReorderStart?: (id: string) => void;
  onDragReorderOver?: (id: string) => void;
  onDragReorderDrop?: (id: string) => void;
  isDragTarget?: boolean;
}

const SWIPE_COMPLETE_THRESHOLD = 65;
const SWIPE_DELETE_THRESHOLD = -65;

export const TaskCard = React.memo(function TaskCard({
  task,
  virtualStyle,
  onToggle,
  onDelete,
  onOpenZenMode,
  onEdit,
  showListName = true,
  isFirstInSection,
  isLastInSection,
  previousTaskId,
  hasChildren,
  childCount = 0,
  completedChildCount = 0,
  isExpanded,
  onToggleExpand,
  indent = 0,
  isMobile = false,
  isBlocked = false,
  isTrashView = false,
  onRestore,
  onPermanentDelete,
  isSelectionMode = false,
  isSelected = false,
  onToggleSelect,
  canReorder = false,
  onDragReorderStart,
  onDragReorderOver,
  onDragReorderDrop,
  isDragTarget = false,
}: TaskCardProps) {
  const cycles = useAppStore((state) => state.cycles);
  const nestTask = useAppStore((state) => state.nestTask);
  const lists = useAppStore((state) => state.lists);
  const updateTask = useAppStore((state) => state.updateTask);
  const currency = useAppStore((state) => state.currency);

  const taskCycle = cycles.find((c) => c.id === task.cycle_id && !c.deleted_at);
  const taskList = lists?.find((l) => l.id === task.categoryId && !l.deleted_at && !isSystemPreferenceList(l.id));
  const normalizedPriority = normalizePriority(task.priority);

  const [contextMenuOpen, setContextMenuOpen] = useState(false);
  const [contextMenuPosition, setContextMenuPosition] = useState({ x: 0, y: 0 });
  const [isLightboxOpen, setIsLightboxOpen] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [isDeleteConfirmOpen, setIsDeleteConfirmOpen] = useState(false);
  const [isPermDeleteConfirmOpen, setIsPermDeleteConfirmOpen] = useState(false);
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [editTitle, setEditTitle] = useState(task.title || '');
  const [isEditingNote, setIsEditingNote] = useState(false);
  const [editNote, setEditNote] = useState(task.description || '');

  const longPressTimer = useRef<number | null>(null);
  const touchStartX = useRef<number>(0);
  const touchStartY = useRef<number>(0);
  const hasCrossedLeftThreshold = useRef(false);
  const hasCrossedRightThreshold = useRef(false);
  const cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!contextMenuOpen) return;
    const handleScroll = (e: Event) => {
      if (e.target instanceof HTMLElement && e.target.closest('.ios-dropdown-menu')) return;
      setContextMenuOpen(false);
    };
    window.addEventListener('scroll', handleScroll, true);
    return () => window.removeEventListener('scroll', handleScroll, true);
  }, [contextMenuOpen]);

  useEffect(() => {
    if (!isEditingTitle) setEditTitle(task.title || '');
    if (!isEditingNote) setEditNote(task.description || '');
  }, [task.title, task.description, isEditingTitle, isEditingNote]);

  const handleTitleSubmit = () => {
    setIsEditingTitle(false);
    if (editTitle.trim() && editTitle.trim() !== task.title) {
      updateTask(task.id, { title: editTitle.trim() });
    }
  };

  const handleNoteSubmit = () => {
    setIsEditingNote(false);
    if (editNote.trim() !== (task.description || '')) {
      updateTask(task.id, { description: editNote.trim() });
    }
  };

  const isCompletedPeriod = isCompletedInCurrentPeriod(task, cycles);

  // --- SWIPE ---
  const x = useMotionValue(0);
  const leftBgOpacity = useTransform(x, [0, 40, 80], [0, 0.7, 1]);
  const rightBgOpacity = useTransform(x, [0, -40, -80], [0, 0.7, 1]);
  const leftIconScale = useTransform(x, [20, 80], [0.6, 1]);
  const rightIconScale = useTransform(x, [-20, -80], [0.6, 1]);
  const leftIconX = useTransform(x, [0, 100], [-30, 10]);
  const rightIconX = useTransform(x, [0, -100], [30, -10]);

  useMotionValueEvent(x, 'change', (latest) => {
    if (latest > SWIPE_COMPLETE_THRESHOLD) {
      if (!hasCrossedLeftThreshold.current) {
        if (typeof navigator !== 'undefined' && 'vibrate' in navigator && navigator.vibrate) navigator.vibrate(5);
        hasCrossedLeftThreshold.current = true;
      }
    } else {
      hasCrossedLeftThreshold.current = false;
    }

    if (latest < SWIPE_DELETE_THRESHOLD) {
      if (!hasCrossedRightThreshold.current) {
        if (typeof navigator !== 'undefined' && 'vibrate' in navigator && navigator.vibrate) navigator.vibrate(5);
        hasCrossedRightThreshold.current = true;
      }
    } else {
      hasCrossedRightThreshold.current = false;
    }
  });

  const handleSwipeEnd = useCallback(
    (offsetX: number) => {
      if (isTrashView || isSelectionMode) return;
      if (offsetX > SWIPE_COMPLETE_THRESHOLD && !isBlocked) {
        if (typeof navigator !== 'undefined' && 'vibrate' in navigator && navigator.vibrate) {
          navigator.vibrate([5, 50, 5]);
        }
        if (!isCompletedPeriod) SoundService.playComplete();
        else SoundService.playUncomplete();
        onToggle(task.id, isCompletedPeriod);
      } else if (offsetX < SWIPE_DELETE_THRESHOLD) {
        if (typeof navigator !== 'undefined' && 'vibrate' in navigator && navigator.vibrate) {
          navigator.vibrate([5, 50, 5]);
        }
        setIsDeleteConfirmOpen(true);
      }
    },
    [isTrashView, isSelectionMode, isBlocked, isCompletedPeriod, onToggle, task.id]
  );

  const totalAlerts = task.alerts?.length || 0;
  const completedAlertsCount = task.completedAlerts?.length || 0;
  const isPartial = totalAlerts > 1 && completedAlertsCount > 0 && completedAlertsCount < totalAlerts;
  const percentage = totalAlerts > 1 ? (completedAlertsCount / totalAlerts) * 100 : 0;

  return (
    <div
      className="task-item-wrapper"
      style={{
        ...virtualStyle,
        position: 'relative',
        margin: 0,
        boxSizing: 'border-box',
        outline: isDragTarget ? '2px dashed var(--accent-primary)' : undefined,
        borderRadius: isDragTarget ? 10 : undefined,
      }}
      onDragOver={
        canReorder
          ? (e) => {
              e.preventDefault();
              onDragReorderOver?.(task.id);
            }
          : undefined
      }
      onDrop={
        canReorder
          ? (e) => {
              e.preventDefault();
              onDragReorderDrop?.(task.id);
            }
          : undefined
      }
      onPointerDown={(e) => {
        if (e.pointerType === 'mouse' || isTrashView || isSelectionMode) return;
        touchStartX.current = e.clientX;
        touchStartY.current = e.clientY;
        if (longPressTimer.current) window.clearTimeout(longPressTimer.current);
        longPressTimer.current = window.setTimeout(() => {
          if (typeof navigator !== 'undefined' && 'vibrate' in navigator && navigator.vibrate) navigator.vibrate([10]);
          setContextMenuPosition({ x: touchStartX.current, y: touchStartY.current });
          setContextMenuOpen(true);
        }, 400);
      }}
      onPointerMove={(e) => {
        if (!longPressTimer.current) return;
        const dx = Math.abs(e.clientX - touchStartX.current);
        const dy = Math.abs(e.clientY - touchStartY.current);
        if (dx > 10 || dy > 10) {
          window.clearTimeout(longPressTimer.current);
          longPressTimer.current = null;
        }
      }}
      onPointerUp={() => {
        if (longPressTimer.current) {
          window.clearTimeout(longPressTimer.current);
          longPressTimer.current = null;
        }
      }}
      onPointerCancel={() => {
        if (longPressTimer.current) {
          window.clearTimeout(longPressTimer.current);
          longPressTimer.current = null;
        }
      }}
      onContextMenu={(e) => {
        if (isTrashView || isSelectionMode) return;
        e.preventDefault();
        setContextMenuPosition({ x: e.clientX, y: e.clientY });
        setContextMenuOpen(true);
      }}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      {/* Fixed swipe action backgrounds */}
      {!isTrashView && !isSelectionMode && (
        <>
          <motion.div
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              bottom: 0,
              width: '50%',
              background: isCompletedPeriod ? 'var(--accent-orange)' : 'var(--accent-green)',
              display: 'flex',
              alignItems: 'center',
              paddingLeft: 24,
              opacity: leftBgOpacity,
              zIndex: 0,
              overflow: 'hidden',
            }}
          >
            <motion.div style={{ scale: leftIconScale, x: leftIconX }}>
              <CheckCircle color="white" size={26} style={{ opacity: isCompletedPeriod ? 0.9 : 1 }} />
            </motion.div>
          </motion.div>

          <motion.div
            style={{
              position: 'absolute',
              top: 0,
              right: 0,
              bottom: 0,
              width: '50%',
              background: 'var(--accent-red)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'flex-end',
              paddingRight: 24,
              opacity: rightBgOpacity,
              zIndex: 0,
              overflow: 'hidden',
            }}
          >
            <motion.div style={{ scale: rightIconScale, x: rightIconX }}>
              <Trash2 color="white" size={26} />
            </motion.div>
          </motion.div>
        </>
      )}

      {/* Main card */}
      <motion.div
        ref={cardRef}
        className="task-card-body"
        drag={!isTrashView && !isSelectionMode ? 'x' : false}
        dragSnapToOrigin
        dragConstraints={{ left: -140, right: 140 }}
        dragElastic={0.25}
        dragTransition={{ bounceStiffness: 500, bounceDamping: 35 }}
        onDragEnd={(_, info) => handleSwipeEnd(info.offset.x)}
        onClick={() => {
          if (isSelectionMode) {
            onToggleSelect?.(task.id);
          }
        }}
        animate={{
          scale: contextMenuOpen ? 0.96 : 1,
          boxShadow: contextMenuOpen ? '0 16px 40px rgba(0,0,0,0.2)' : 'none',
          borderRadius: contextMenuOpen ? 12 : isFirstInSection ? 10 : isLastInSection ? 10 : 0,
        }}
        transition={{ type: 'spring', damping: 25, stiffness: 400 }}
        style={{
          x: !isTrashView && !isSelectionMode ? x : 0,
          position: 'relative',
          zIndex: contextMenuOpen ? 99999 : 1,
          minHeight: 52,
          display: 'flex',
          alignItems: 'center',
          padding: `10px 16px 10px ${16 + indent}px`,
          margin: 0,
          width: '100%',
          boxSizing: 'border-box',
          background: isSelected ? 'var(--accent-glow)' : 'var(--bg-elevated)',
          borderTopLeftRadius: isFirstInSection ? 10 : 0,
          borderTopRightRadius: isFirstInSection ? 10 : 0,
          borderBottomLeftRadius: isLastInSection ? 10 : 0,
          borderBottomRightRadius: isLastInSection ? 10 : 0,
          borderBottom: 'none',
          opacity: isBlocked ? 0.55 : 1,
          pointerEvents: 'auto',
          touchAction: 'pan-y',
          cursor: isSelectionMode ? 'pointer' : 'default',
        }}
      >
        {normalizedPriority !== 'none' && !isCompletedPeriod && (
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              left: 3,
              top: 8,
              bottom: 8,
              width: 3,
              borderRadius: 999,
              background:
                normalizedPriority === 'high'
                  ? 'var(--accent-red)'
                  : normalizedPriority === 'medium'
                    ? 'var(--accent-orange)'
                    : 'var(--accent-blue)',
            }}
          />
        )}
        {!isLastInSection && !contextMenuOpen && (
          <div
            style={{
              position: 'absolute',
              bottom: 0,
              left: `${48 + indent}px`,
              right: 0,
              height: '0.5px',
              background: 'var(--border-subtle, rgba(0,0,0,0.06))',
              zIndex: 0,
            }}
          />
        )}

        {/* Drag Reorder Handle (desktop manual sort) */}
        {canReorder && !isMobile && !isSelectionMode && !isTrashView && (
          <div
            draggable
            onPointerDown={(e) => e.stopPropagation()}
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData('text/plain', task.id);
              onDragReorderStart?.(task.id);
            }}
            title="Arrastrar para reordenar"
            style={{
              cursor: 'grab',
              color: 'var(--text-tertiary)',
              opacity: isHovered ? 0.85 : 0.25,
              padding: '4px 4px 4px 0',
              display: 'flex',
              alignItems: 'center',
              flexShrink: 0,
              transition: 'opacity 0.15s ease',
            }}
          >
            <GripVertical size={15} />
          </div>
        )}

        {/* Checkbox / Selection Checkbox */}
        {isSelectionMode ? (
          <button
            type="button"
            aria-label={isSelected ? 'Deseleccionar tarea' : 'Seleccionar tarea'}
            onClick={(e) => {
              e.stopPropagation();
              onToggleSelect?.(task.id);
            }}
            style={{
              width: 36,
              height: 36,
              marginRight: 6,
              background: 'transparent',
              border: 'none',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <div
              style={{
                width: 22,
                height: 22,
                borderRadius: 7,
                border: isSelected ? 'none' : '1.5px solid var(--border-color)',
                background: isSelected ? 'var(--accent-primary)' : 'transparent',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {isSelected && <Check size={14} color="white" strokeWidth={3} />}
            </div>
          </button>
        ) : !isTrashView ? (
          <motion.button
            whileTap={{ scale: 0.82 }}
            whileHover={{ scale: 1.05 }}
            aria-label={isCompletedPeriod ? 'Marcar como pendiente' : 'Completar tarea'}
            disabled={isBlocked}
            onClick={(e: React.MouseEvent) => {
              e.stopPropagation();
              if (isBlocked) return;
              if (typeof navigator !== 'undefined' && 'vibrate' in navigator && navigator.vibrate) navigator.vibrate([8]);
              if (!isCompletedPeriod && !isPartial) SoundService.playComplete();
              else SoundService.playUncomplete();
              onToggle(task.id, isCompletedPeriod || isPartial);
            }}
            style={{
              width: 44,
              height: 44,
              padding: 11,
              background: 'transparent',
              border: 'none',
              marginRight: 2,
              cursor: isBlocked ? 'default' : 'pointer',
              flexShrink: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              position: 'relative',
              WebkitTapHighlightColor: 'transparent',
              outline: 'none',
            }}
          >
            {isPartial && !isCompletedPeriod && (
              <div
                style={{
                  position: 'absolute',
                  width: 22,
                  height: 22,
                  borderRadius: '50%',
                  background: `conic-gradient(var(--accent-primary) ${percentage}%, var(--border-subtle) ${percentage}%)`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <div style={{ width: 18, height: 18, background: 'var(--bg-elevated)', borderRadius: '50%' }} />
              </div>
            )}
            <div
              style={{
                width: 22,
                height: 22,
                borderRadius: '50%',
                border: isCompletedPeriod ? 'none' : '1.5px solid var(--border-color)',
                background: isCompletedPeriod ? 'var(--accent-primary)' : 'transparent',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                transition: 'background-color 0.18s ease, border-color 0.18s ease',
                boxShadow: isCompletedPeriod ? '0 2px 6px rgba(0,0,0,0.15)' : 'none',
              }}
            >
              <svg viewBox="0 0 24 24" width={14} height={14} style={{ overflow: 'visible' }}>
                <motion.path
                  d="M5 12L10 17L19 7"
                  stroke="white"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fill="none"
                  initial={{ pathLength: 0, opacity: 0 }}
                  animate={{
                    pathLength: isCompletedPeriod ? 1 : 0,
                    opacity: isCompletedPeriod ? 1 : 0,
                  }}
                  transition={{ duration: 0.3, ease: 'easeOut' }}
                />
              </svg>
            </div>
          </motion.button>
        ) : (
          <div style={{ width: 12, flexShrink: 0 }} />
        )}

        {/* Content */}
        <div style={{ flex: 1, minWidth: 0, padding: '2px 0', boxSizing: 'border-box' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            {isBlocked && <Lock size={15} color="var(--accent-red)" />}
            {normalizedPriority !== 'none' && (
              <span className={`priority-badge ${normalizedPriority}`}>
                {normalizedPriority === 'low' ? '!' : normalizedPriority === 'medium' ? '!!' : '!!!'}
              </span>
            )}
            {isEditingTitle && !isTrashView && !isSelectionMode ? (
              <motion.input
                value={editTitle}
                autoFocus
                onChange={(e) => setEditTitle(e.target.value)}
                onBlur={handleTitleSubmit}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === 'Enter') e.currentTarget.blur();
                }}
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
                onPointerDownCapture={(e) => e.stopPropagation()}
                onPaste={(e) => {
                  const pasted = e.clipboardData.getData('text');
                  if (pasted.includes('\n')) {
                    e.preventDefault();
                    const lines = pasted
                      .split('\n')
                      .map((l) => l.trim())
                      .filter(Boolean);
                    if (lines.length > 0) {
                      setEditTitle(lines[0]);
                      const { addTask } = useAppStore.getState();
                      lines.slice(1).forEach((line) => {
                        addTask({
                          id: crypto.randomUUID(),
                          title: line,
                          categoryId: task.categoryId,
                          type: 'task',
                          status: 'pending',
                          created_at: new Date().toISOString(),
                        });
                      });
                    }
                  }
                }}
                style={{
                  fontSize: '1rem',
                  fontWeight: 500,
                  width: '100%',
                  border: 'none',
                  background: 'transparent',
                  outline: 'none',
                  color: 'var(--text-primary)',
                  padding: 0,
                  lineHeight: '1.4',
                  boxSizing: 'border-box',
                }}
              />
            ) : (
              <motion.span
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    e.currentTarget.click();
                  }
                }}
                onClick={(e) => {
                  if (isSelectionMode || isTrashView) return;
                  e.stopPropagation();
                  setIsEditingTitle(true);
                }}
                className={`task-title ${isCompletedPeriod ? 'completed' : ''}`}
                style={{
                  color: isCompletedPeriod ? 'var(--text-tertiary)' : 'var(--text-primary)',
                  fontWeight: 400,
                  fontSize: '1.05rem',
                  lineHeight: '1.4',
                  whiteSpace: 'normal',
                  wordBreak: 'break-word',
                  overflow: 'visible',
                  cursor: isTrashView || isSelectionMode ? 'inherit' : 'text',
                }}
              >
                {task.title.split(/(https?:\/\/[^\s]+)/g).map((part, i) =>
                  part.match(/^https?:\/\//) ? (
                    <a
                      key={i}
                      href={part}
                      target="_blank"
                      rel="noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      style={{ color: 'var(--accent-primary)', textDecoration: 'underline' }}
                    >
                      {part}
                    </a>
                  ) : (
                    part
                  )
                )}
              </motion.span>
            )}
            {task.flagged && <Flag size={13} color="var(--accent-orange)" fill="var(--accent-orange)" />}
            {task.locationName && <MapPin size={13} color="var(--accent-blue)" />}
          </div>

          {/* Note */}
          {!isTrashView && (task.description || isEditingNote || isEditingTitle) && (
            <div style={{ marginTop: 2 }}>
              {isEditingNote ? (
                <textarea
                  ref={(el) => {
                    if (el && isEditingNote) {
                      setTimeout(() => el.focus(), 50);
                    }
                  }}
                  value={editNote}
                  autoFocus
                  placeholder="Añadir nota..."
                  onChange={(e) => setEditNote(e.target.value)}
                  onBlur={handleNoteSubmit}
                  onKeyDown={(e) => e.stopPropagation()}
                  onClick={(e) => e.stopPropagation()}
                  onPointerDown={(e) => e.stopPropagation()}
                  onPointerDownCapture={(e) => e.stopPropagation()}
                  onFocus={(e) => {
                    const val = e.target.value;
                    e.target.value = '';
                    e.target.value = val;
                  }}
                  style={{
                    fontSize: '0.85rem',
                    width: '100%',
                    border: 'none',
                    background: 'transparent',
                    outline: 'none',
                    color: 'var(--text-secondary)',
                    padding: 0,
                    resize: 'none',
                    minHeight: 36,
                  }}
                />
              ) : (
                <span
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setIsEditingNote(true);
                    }
                  }}
                  onClick={(e) => {
                    if (isSelectionMode) return;
                    e.stopPropagation();
                    setIsEditingNote(true);
                  }}
                  onPointerDownCapture={(e) => {
                    if (!isSelectionMode) e.stopPropagation();
                  }}
                  style={{
                    fontSize: '0.85rem',
                    lineHeight: '1.4',
                    color: task.description ? 'var(--text-secondary)' : 'var(--text-tertiary)',
                    opacity: task.description ? 1 : isHovered || isEditingTitle ? 0.8 : 0.4,
                    wordBreak: 'break-word',
                    cursor: isSelectionMode ? 'pointer' : 'text',
                    display: 'block',
                    minHeight: task.description || (!isTaskCompleted(task) && !isCompletedPeriod) ? 22 : 0,
                    padding: task.description || (!isTaskCompleted(task) && !isCompletedPeriod) ? '2px 0' : 0,
                    boxSizing: 'border-box',
                  }}
                >
                  {task.description ? (
                    task.description.split(/(https?:\/\/[^\s]+)/g).map((part, i) =>
                      part.match(/^https?:\/\//) ? (
                        <a
                          key={i}
                          href={part}
                          target="_blank"
                          rel="noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          style={{ color: 'var(--accent-primary)', textDecoration: 'underline' }}
                        >
                          {part}
                        </a>
                      ) : (
                        part
                      )
                    )
                  ) : !isTaskCompleted(task) && !isCompletedPeriod ? (
                    'Añadir nota...'
                  ) : (
                    ''
                  )}
                </span>
              )}
            </div>
          )}

          {/* Meta row (Semantic Micro-Pills) */}
          {(() => {
            const atTimeAlerts = (task.alerts || []).filter((a) => a.type === 'at_time' && Boolean(a.time));
            const hasFinance = Boolean(task.isDetailed && typeof task.price === 'number' && task.price > 0);
            const hasMeta = Boolean(
              (showListName && taskList) ||
                task.dueDate ||
                taskCycle ||
                atTimeAlerts.length > 0 ||
                hasFinance ||
                isBlocked
            );
            if (!hasMeta) return null;

            const relativeDue = task.dueDate ? formatRelativeDueDate(task.dueDate) : '';
            const isOverdueDue = Boolean(task.dueDate && !isCompletedPeriod && isOverdueLocal(task.dueDate));
            const isTodayDue = Boolean(
              task.dueDate && !isCompletedPeriod && !isOverdueDue && isSameLocalDay(task.dueDate, new Date())
            );

            return (
              <div className="task-meta-pills">
                {showListName && taskList && (
                  <span className="task-meta-pill">
                    <span
                      style={{
                        width: 7,
                        height: 7,
                        borderRadius: '50%',
                        background: taskList.color || 'var(--accent-primary)',
                        flexShrink: 0,
                      }}
                    />
                    {taskList.name}
                  </span>
                )}

                {relativeDue && (
                  <span
                    className={`task-meta-pill ${isOverdueDue ? 'overdue' : isTodayDue ? 'today' : ''}`}
                  >
                    <Calendar size={11} />
                    {relativeDue}
                  </span>
                )}

                {atTimeAlerts.map((alert) => {
                  const fired = Boolean(task.completedAlerts?.includes(alert.id));
                  return (
                    <span
                      key={alert.id}
                      className={`task-meta-pill alert ${fired ? 'alert-done' : ''}`}
                    >
                      <Clock size={11} />
                      {alert.time}
                    </span>
                  );
                })}

                {taskCycle && (
                  <span className="task-meta-pill">
                    <Repeat size={11} />
                    {taskCycle.name}
                  </span>
                )}

                {hasFinance && typeof task.price === 'number' && (
                  <span className="task-meta-pill finance">
                    {formatCurrency(task.price * (task.quantity || 1), currency)}
                    {(task.quantity || 1) > 1 ? ` ×${task.quantity}` : ''}
                    {task.brand ? ` · ${task.brand}` : ''}
                  </span>
                )}

                {isBlocked && (
                  <span className="task-meta-pill blocked">
                    <Lock size={11} />
                    Bloqueada
                  </span>
                )}
              </div>
            );
          })()}

          {/* Image Attachment Thumbnail */}
          {task.image && (
            <div style={{ marginTop: 8 }}>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsLightboxOpen(true);
                }}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: 4,
                  paddingRight: 10,
                  borderRadius: 10,
                  border: '1px solid var(--border-subtle)',
                  background: 'var(--bg-hover)',
                  cursor: 'pointer',
                }}
              >
                <img
                  src={task.image}
                  alt="Adjunto"
                  style={{ width: 32, height: 32, borderRadius: 7, objectFit: 'cover' }}
                />
                <span style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                  Ver imagen
                </span>
              </button>
            </div>
          )}

          {/* Rich Link Preview */}
          {task.url && (
            <a
              href={task.url}
              target="_blank"
              rel="noreferrer"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                textDecoration: 'none',
                color: 'var(--text-primary)',
                marginTop: 8,
                padding: '8px 12px',
                borderRadius: '12px',
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border-subtle)',
                boxShadow: '0 1px 2px rgba(0,0,0,0.02)',
                boxSizing: 'border-box',
                maxWidth: '100%',
                overflow: 'hidden',
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <div
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 8,
                  background: 'var(--bg-hover)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <Link2 size={16} color="var(--accent-primary)" />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0, overflow: 'hidden' }}>
                <span
                  style={{
                    fontSize: '0.9rem',
                    fontWeight: 600,
                    color: 'var(--accent-primary)',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {task.url}
                </span>
                <span
                  style={{
                    fontSize: '0.75rem',
                    color: 'var(--text-tertiary)',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {(() => {
                    try {
                      return new URL(task.url).hostname.replace('www.', '');
                    } catch {
                      return 'Enlace web';
                    }
                  })()}
                </span>
              </div>
            </a>
          )}
        </div>

        {/* Subtask Chevron + Progress Pill */}
        {hasChildren && childCount > 0 && !isTrashView && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleExpand?.();
            }}
            style={{
              background: 'var(--bg-hover)',
              border: '1px solid var(--border-subtle)',
              borderRadius: 999,
              cursor: 'pointer',
              padding: '4px 8px',
              display: 'flex',
              alignItems: 'center',
              gap: 4,
              color: 'var(--text-secondary)',
              fontWeight: 600,
              fontSize: '0.75rem',
              minHeight: 28,
              WebkitTapHighlightColor: 'transparent',
              flexShrink: 0,
              marginRight: 4,
            }}
            title={isExpanded ? 'Contraer subtareas' : 'Expandir subtareas'}
          >
            <span>
              {completedChildCount}/{childCount}
            </span>
            <motion.div
              style={{ display: 'flex', alignItems: 'center' }}
              animate={{ rotate: isExpanded ? 0 : -90 }}
              transition={{ type: 'spring', damping: 20, stiffness: 300 }}
            >
              <ChevronDown size={15} />
            </motion.div>
          </button>
        )}

        {/* Trash View Actions */}
        {isTrashView && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onRestore?.(task.id);
              }}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                padding: '6px 10px',
                borderRadius: 10,
                border: '1px solid var(--border-subtle)',
                background: 'var(--bg-hover)',
                color: 'var(--accent-primary)',
                fontSize: '0.8rem',
                fontWeight: 600,
                cursor: 'pointer',
              }}
              title="Restaurar tarea"
            >
              <RotateCcw size={14} /> Restaurar
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setIsPermDeleteConfirmOpen(true);
              }}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                padding: '6px 10px',
                borderRadius: 10,
                border: 'none',
                background: 'rgba(255, 59, 48, 0.14)',
                color: 'var(--accent-red)',
                fontSize: '0.8rem',
                fontWeight: 600,
                cursor: 'pointer',
              }}
              title="Eliminar definitivamente"
            >
              <Trash2 size={14} />
            </button>
          </div>
        )}

        {/* Quick Zen Focus Button (Desktop Hover) */}
        {!isTrashView && !isSelectionMode && !isBlocked && onOpenZenMode && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenZenMode(task.id);
            }}
            title="Iniciar Modo Enfoque Zen"
            aria-label="Modo Enfoque Zen"
            style={{
              width: 34,
              height: 34,
              borderRadius: '50%',
              display: isMobile ? 'none' : 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: 'var(--accent-glow)',
              border: 'none',
              color: 'var(--accent-primary)',
              cursor: 'pointer',
              opacity: isHovered ? 1 : 0,
              pointerEvents: isHovered ? 'auto' : 'none',
              transition: 'opacity 0.18s ease',
              flexShrink: 0,
            }}
          >
            <Play size={14} fill="currentColor" />
          </button>
        )}

        {/* More button */}
        {!isTrashView && !isSelectionMode && !isBlocked && (
          <button
            type="button"
            className="task-more-btn"
            onClick={(e) => {
              e.stopPropagation();
              const rect = e.currentTarget.getBoundingClientRect();
              setContextMenuPosition({ x: rect.right, y: rect.bottom });
              setContextMenuOpen(true);
            }}
            aria-label="Más opciones"
            style={{
              width: 40,
              height: 40,
              display: isMobile ? 'none' : 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              opacity: isHovered || contextMenuOpen ? 1 : 0,
              transition: 'opacity 0.2s ease',
              WebkitTapHighlightColor: 'transparent',
            }}
          >
            <MoreHorizontal size={18} color="var(--text-tertiary)" />
          </button>
        )}
      </motion.div>

      {/* Context Menu */}
      {createPortal(
        <AnimatePresence>
          {contextMenuOpen && (
            <>
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18 }}
                style={{ position: 'fixed', inset: 0, zIndex: 99998, background: 'rgba(0,0,0,0.05)' }}
                onClick={() => setContextMenuOpen(false)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setContextMenuOpen(false);
                }}
              />

              <motion.div
                initial={{ opacity: 0, scale: 0.85, y: -10 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: -5 }}
                transition={{ type: 'spring', damping: 25, stiffness: 450 }}
                className="ios-dropdown-menu"
                style={{
                  position: 'fixed',
                  zIndex: 99999,
                  top: Math.max(
                    12,
                    Math.min(contextMenuPosition.y, typeof window !== 'undefined' ? window.innerHeight - 460 : 260)
                  ),
                  left: Math.max(
                    12,
                    Math.min(contextMenuPosition.x, typeof window !== 'undefined' ? window.innerWidth - 230 : 100)
                  ),
                  width: 220,
                  padding: '8px 0',
                  display: 'flex',
                  flexDirection: 'column',
                }}
                onClick={(e) => e.stopPropagation()}
              >
                <MenuActions
                  task={task}
                  setContextMenuOpen={setContextMenuOpen}
                  onEdit={onEdit}
                  onOpenZenMode={onOpenZenMode}
                  nestTask={nestTask}
                  previousTaskId={previousTaskId}
                  setIsDeleteConfirmOpen={setIsDeleteConfirmOpen}
                  updateTask={updateTask}
                />
              </motion.div>
            </>
          )}
        </AnimatePresence>,
        document.body
      )}

      {/* Lightbox Modal for Task Image */}
      {isLightboxOpen &&
        task.image &&
        createPortal(
          <div
            onClick={() => setIsLightboxOpen(false)}
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 100005,
              background: 'rgba(0, 0, 0, 0.85)',
              backdropFilter: 'blur(10px)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 24,
            }}
          >
            <button
              type="button"
              onClick={() => setIsLightboxOpen(false)}
              aria-label="Cerrar imagen"
              style={{
                position: 'absolute',
                top: 20,
                right: 20,
                width: 44,
                height: 44,
                borderRadius: '50%',
                background: 'rgba(255,255,255,0.16)',
                border: 'none',
                color: 'white',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <X size={22} />
            </button>
            <img
              src={task.image}
              alt={task.title}
              onClick={(e) => e.stopPropagation()}
              style={{
                maxWidth: '90vw',
                maxHeight: '85vh',
                borderRadius: 16,
                boxShadow: '0 24px 60px rgba(0,0,0,0.6)',
                objectFit: 'contain',
              }}
            />
          </div>,
          document.body
        )}

      <ConfirmModal
        isOpen={isDeleteConfirmOpen}
        title="Eliminar recordatorio"
        message={`"${task.title}" se moverá a la papelera.`}
        confirmText="Eliminar"
        onCancel={() => setIsDeleteConfirmOpen(false)}
        onConfirm={() => {
          setIsDeleteConfirmOpen(false);
          SoundService.playDelete();
          onDelete(task.id);
        }}
      />

      <ConfirmModal
        isOpen={isPermDeleteConfirmOpen}
        title="Eliminar definitivamente"
        message={`"${task.title}" se borrará permanentemente y no se podrá recuperar.`}
        confirmText="Borrar para siempre"
        onCancel={() => setIsPermDeleteConfirmOpen(false)}
        onConfirm={() => {
          setIsPermDeleteConfirmOpen(false);
          SoundService.playDelete();
          onPermanentDelete?.(task.id);
        }}
      />
    </div>
  );
});

function MenuActions({
  task,
  setContextMenuOpen,
  onEdit,
  onOpenZenMode,
  nestTask,
  previousTaskId,
  setIsDeleteConfirmOpen,
  updateTask,
}: any) {
  const addTask = useAppStore((state) => state.addTask);
  const lists = useAppStore((state) => state.lists);
  const [showMoveSubmenu, setShowMoveSubmenu] = useState(false);

  const visibleMoveLists = (lists || []).filter(
    (l) => !l.deleted_at && !isSystemPreferenceList(l.id) && !l.isFolder
  );

  if (showMoveSubmenu) {
    return (
      <>
        <button
          onClick={() => setShowMoveSubmenu(false)}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            padding: '8px 14px',
            width: '100%',
            border: 'none',
            background: 'transparent',
            cursor: 'pointer',
            fontWeight: 600,
            color: 'var(--accent-primary)',
          }}
        >
          ← Volver
        </button>
        <div style={{ height: 1, background: 'var(--border-subtle)', margin: '4px 16px' }} />
        <button
          onClick={() => {
            updateTask(task.id, { categoryId: 'inbox', sectionId: undefined });
            setContextMenuOpen(false);
            setShowMoveSubmenu(false);
          }}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '10px 16px',
            width: '100%',
            border: 'none',
            background: 'transparent',
            cursor: 'pointer',
            color: 'var(--text-primary)',
            textAlign: 'left',
          }}
        >
          <span style={{ width: 12, height: 12, borderRadius: '50%', background: '#0a84ff', flexShrink: 0 }} />
          <span>Bandeja de entrada</span>
        </button>
        {visibleMoveLists.map((list) => (
          <button
            key={list.id}
            onClick={() => {
              updateTask(task.id, { categoryId: list.id, sectionId: undefined });
              setContextMenuOpen(false);
              setShowMoveSubmenu(false);
            }}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              padding: '10px 16px',
              width: '100%',
              border: 'none',
              background: 'transparent',
              cursor: 'pointer',
              color: 'var(--text-primary)',
              textAlign: 'left',
            }}
          >
            <span
              style={{
                width: 12,
                height: 12,
                borderRadius: '50%',
                background: list.color || 'var(--accent-primary)',
                flexShrink: 0,
              }}
            />
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{list.name}</span>
          </button>
        ))}
      </>
    );
  }

  return (
    <>
      <ActionRow
        icon={<Edit3 size={18} />}
        label="Editar"
        onClick={() => {
          setContextMenuOpen(false);
          onEdit(task.id);
        }}
      />
      {onOpenZenMode && (
        <ActionRow
          icon={<Play size={18} color="var(--accent-primary)" />}
          label="Modo Enfoque Zen"
          onClick={() => {
            setContextMenuOpen(false);
            onOpenZenMode(task.id);
          }}
        />
      )}

      {/* 1-Click Quick Snooze */}
      <div style={{ padding: '6px 14px 8px' }}>
        <div
          style={{
            fontSize: '0.68rem',
            fontWeight: 700,
            color: 'var(--text-tertiary)',
            letterSpacing: '0.06em',
            textTransform: 'uppercase',
            marginBottom: 6,
          }}
        >
          Posponer
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 5 }}>
          {(
            [
              { id: 'today', label: 'Hoy' },
              { id: 'tomorrow', label: 'Mañana' },
              { id: 'weekend', label: 'Fin sem.' },
              { id: 'next_week', label: 'Próx. sem.' },
            ] as { id: SnoozePreset; label: string }[]
          ).map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => {
                const nextIso = getSnoozeDate(preset.id).toISOString();
                updateTask(task.id, { dueDate: nextIso });
                setContextMenuOpen(false);
                window.dispatchEvent(
                  new CustomEvent('show-toast', { detail: `Pospuesta para ${preset.label}` })
                );
              }}
              style={{
                padding: '5px 8px',
                borderRadius: 8,
                border: '1px solid var(--border-subtle)',
                background: 'var(--bg-hover)',
                color: 'var(--text-primary)',
                fontSize: '0.76rem',
                fontWeight: 600,
                cursor: 'pointer',
                textAlign: 'center',
              }}
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>
      <ActionRow
        icon={<Copy size={18} />}
        label="Duplicar"
        onClick={() => {
          addTask({
            ...task,
            id: crypto.randomUUID(),
            title: `${task.title} (copia)`,
            status: 'pending',
            completed_at: undefined,
            completedAlerts: [],
            completionHistory: [],
            created_at: new Date().toISOString(),
          });
          setContextMenuOpen(false);
        }}
      />
      <ActionRow icon={<FolderOpen size={18} />} label="Mover a lista" onClick={() => setShowMoveSubmenu(true)} />

      <div style={{ height: 1, background: 'var(--border-subtle)', margin: '4px 16px' }} />

      {previousTaskId && !task.parentId && (
        <ActionRow
          icon={<IndentIncrease size={18} />}
          label="Sangrar"
          onClick={() => {
            setContextMenuOpen(false);
            nestTask(task.id, previousTaskId);
          }}
        />
      )}
      {task.parentId && (
        <ActionRow
          icon={<IndentDecrease size={18} />}
          label="Extraer"
          onClick={() => {
            setContextMenuOpen(false);
            nestTask(task.id, undefined);
          }}
        />
      )}

      <div style={{ height: 1, background: 'var(--border-subtle)', margin: '4px 16px' }} />

      <ActionRow
        icon={<Flag size={18} />}
        label={task.flagged ? 'Quitar flag' : 'Marcar con flag'}
        onClick={() => {
          setContextMenuOpen(false);
          updateTask(task.id, { flagged: !task.flagged });
        }}
      />

      <div style={{ height: 1, background: 'var(--border-subtle)', margin: '4px 16px' }} />

      <ActionRow
        icon={<Trash2 size={18} color="var(--accent-red)" />}
        label="Eliminar"
        labelColor="var(--accent-red)"
        onClick={() => {
          setContextMenuOpen(false);
          setIsDeleteConfirmOpen(true);
        }}
      />
    </>
  );
}

function ActionRow({
  icon,
  label,
  onClick,
  labelColor,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  labelColor?: string;
}) {
  return (
    <motion.button
      whileTap={{ scale: 0.96, backgroundColor: 'rgba(0,0,0,0.06)' }}
      transition={{ type: 'spring', damping: 25, stiffness: 450 }}
      onClick={onClick}
      style={{
        width: '100%',
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        padding: '0 16px',
        background: 'none',
        border: 'none',
        cursor: 'pointer',
        textAlign: 'left',
        WebkitTapHighlightColor: 'transparent',
        height: 44,
        color: labelColor || 'var(--text-primary)',
        fontSize: '0.92rem',
        fontWeight: 500,
      }}
    >
      {icon}
      <span>{label}</span>
    </motion.button>
  );
}
