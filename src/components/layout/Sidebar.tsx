import { useState, useRef, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronRight,
  ChevronDown,
  Plus,
  Check,
  LogOut,
  BarChart,
  Trash2,
  Download,
  MoreHorizontal,
  Inbox,
  Pin,
  PinOff,
  Edit3,
  Settings,
  Volume2,
  HelpCircle,
  Folder,
  FolderOpen,
  FolderPlus,
  IndentIncrease,
  IndentDecrease,
  Cloud,
  CloudOff,
  RefreshCw,
  AlertCircle,
  Sun,
  Moon,
  Monitor,
  Bell,
  CalendarDays,
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useAppStore, isTaskCompleted } from '../../store/useAppStore';
import { isCompletedInCurrentPeriod } from '../../services/TaskService';
import { SoundService } from '../../services/SoundService';
import { NotificationService } from '../../services/NotificationService';
import { syncManager } from '../../sync/syncManager';
import { getCycleIcon, getListIcon } from '../../constants/icons';
import { ListConfigModal } from './ListConfigModal';
import { CycleConfigModal } from './CycleConfigModal';
import { ConfirmModal } from '../ui/ConfirmModal';
import { SMART_LISTS } from '../../constants/smartLists';
import type { AccentColor, CurrencyCode, CustomList, DensityMode, ThemeMode } from '../../models/Task';
import {
  getUserProfileInfo,
  isFutureLocal,
  isOverdueLocal,
  isSameLocalDay,
  isSystemPreferenceList,
} from '../../utils/dateUtils';
import './Layout.css';

interface SidebarProps {
  currentView: string;
  onSelectView: (view: string) => void;
}

interface ListHierarchyProps {
  lists: CustomList[];
  currentView: string;
  onSelectView: (view: string) => void;
  onAddSublist: (parentId: string, isFolder?: boolean) => void;
  onEditList: (listId: string) => void;
  onRequestDeleteList: (list: CustomList) => void;
  getTaskCount: (listId: string) => number;
  parentId?: string;
  depth?: number;
  isEditMode?: boolean;
}

// Sub-componente para jerarquía infinita
const ListHierarchy = ({
  lists,
  currentView,
  onSelectView,
  onAddSublist,
  onEditList,
  onRequestDeleteList,
  getTaskCount,
  parentId = undefined,
  depth = 0,
  isEditMode = false,
}: ListHierarchyProps) => {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [activeMenuId, setActiveMenuId] = useState<string | null>(null);
  const [menuCoords, setMenuCoords] = useState<{ top: number; left: number } | null>(null);
  const [draggingListId, setDraggingListId] = useState<string | null>(null);
  const updateList = useAppStore((state) => state.updateList);

  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pointerStartRef = useRef<{ x: number; y: number } | null>(null);
  const wasLongPressedRef = useRef(false);

  useEffect(() => {
    if (!activeMenuId) return;
    const handleScroll = (e: Event) => {
      if (e.target instanceof HTMLElement && e.target.closest('.ios-dropdown-menu')) {
        return;
      }
      setActiveMenuId(null);
      setMenuCoords(null);
    };
    window.addEventListener('scroll', handleScroll, true);
    window.addEventListener('close-list-menus', handleScroll);
    return () => {
      window.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('close-list-menus', handleScroll);
    };
  }, [activeMenuId]);

  const uniqueLists: CustomList[] = Array.from(
    new Map<string, CustomList>((lists || []).map((l) => [l.id, l])).values()
  ).filter((l) => !l.deleted_at && !isSystemPreferenceList(l.id));

  const currentLevelLists = uniqueLists.filter((l) => l.parentId === parentId);
  if (currentLevelLists.length === 0) return null;

  return (
    <div style={{ marginLeft: depth > 0 ? 16 : 0 }}>
      {currentLevelLists.map((list, index) => {
        const hasChildren = uniqueLists.some((l) => l.parentId === list.id);
        const isExpanded = expanded[list.id] !== undefined ? expanded[list.id] : true;
        const isActive = !list.isFolder && currentView === `list_${list.id}`;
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
          width: '100%',
        };

        return (
          <div key={list.id} style={{ position: 'relative' }}>
            <motion.div
              data-list-id={list.id}
              data-list-name={list.name}
              className={`ios-list-item ${isActive ? 'active' : ''}`}
              drag={draggingListId === list.id || isEditMode}
              dragSnapToOrigin={true}
              whileDrag={{
                scale: 1.02,
                zIndex: 100,
                boxShadow: '0 8px 24px rgba(0,0,0,0.3)',
                backgroundColor: 'var(--bg-elevated, #2c2c2e)',
              }}
              animate={{
                scale: activeMenuId === list.id ? 0.96 : 1,
                zIndex: activeMenuId === list.id ? 99999 : 'auto',
                boxShadow: activeMenuId === list.id ? '0 16px 40px rgba(0,0,0,0.2)' : 'none',
                borderRadius: activeMenuId === list.id ? 12 : 0,
              }}
              transition={{ type: 'spring', damping: 25, stiffness: 450 }}
              onDragStart={() => {
                if (longPressTimerRef.current) {
                  clearTimeout(longPressTimerRef.current);
                  longPressTimerRef.current = null;
                }
              }}
              onDragEnd={(e, info) => {
                setDraggingListId(null);
                const targetEl = e.currentTarget as HTMLElement;
                const oldVisibility = targetEl.style.visibility;
                targetEl.style.visibility = 'hidden';
                const dropTarget = document.elementFromPoint(info.point.x, info.point.y);
                targetEl.style.visibility = oldVisibility;

                if (dropTarget) {
                  const targetRow = dropTarget.closest('[data-list-id]') as HTMLElement;
                  if (targetRow) {
                    const targetId = targetRow.getAttribute('data-list-id');
                    if (targetId && targetId !== list.id) {
                      let isDescendant = false;
                      let curr = uniqueLists.find((l) => l.id === targetId);
                      while (curr && curr.parentId) {
                        if (curr.parentId === list.id) {
                          isDescendant = true;
                          break;
                        }
                        curr = uniqueLists.find((l) => l.id === curr!.parentId);
                      }
                      if (!isDescendant) {
                        updateList(list.id, { parentId: targetId });
                        setExpanded((prev) => ({ ...prev, [targetId]: true }));
                        window.dispatchEvent(
                          new CustomEvent('show-toast', {
                            detail: `Anidado en "${targetRow.getAttribute('data-list-name') || targetId}"`,
                          })
                        );
                        return;
                      }
                    }
                  }
                }

                if (Math.abs(info.offset.x) > 40 && Math.abs(info.offset.y) < 40) {
                  if (info.offset.x > 40 && index > 0) {
                    const prevSibling = currentLevelLists[index - 1];
                    updateList(list.id, { parentId: prevSibling.id });
                    setExpanded((prev) => ({ ...prev, [prevSibling.id]: true }));
                    window.dispatchEvent(
                      new CustomEvent('show-toast', { detail: `Anidado bajo "${prevSibling.name}"` })
                    );
                  } else if (info.offset.x < -40 && list.parentId) {
                    const parentList = uniqueLists.find((l) => l.id === list.parentId);
                    updateList(list.id, { parentId: parentList?.parentId });
                    window.dispatchEvent(
                      new CustomEvent('show-toast', { detail: 'Lista movida de nivel' })
                    );
                  }
                }
              }}
              onClick={() => {
                if (wasLongPressedRef.current) {
                  wasLongPressedRef.current = false;
                  return;
                }
                if (list.isFolder) {
                  setExpanded((p) => ({ ...p, [list.id]: !isExpanded }));
                  onSelectView(`folder_${list.id}`);
                } else {
                  onSelectView(`list_${list.id}`);
                }
              }}
              onPointerDown={(e) => {
                if (e.button !== 0 && e.button !== undefined) return;
                pointerStartRef.current = { x: e.clientX, y: e.clientY };
                wasLongPressedRef.current = false;
                if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
                longPressTimerRef.current = setTimeout(() => {
                  wasLongPressedRef.current = true;
                  if (navigator.vibrate) {
                    try {
                      navigator.vibrate([10]);
                    } catch {
                      // ignore
                    }
                  }
                  if (activeMenuId === list.id) {
                    setActiveMenuId(null);
                    setMenuCoords(null);
                  } else {
                    const el = document.querySelector(`[data-list-id="${list.id}"]`);
                    const rect = el
                      ? el.getBoundingClientRect()
                      : { bottom: pointerStartRef.current!.y, left: pointerStartRef.current!.x };
                    setMenuCoords({
                      top: rect.bottom,
                      left: rect.left,
                    });
                    setActiveMenuId(list.id);
                  }
                }, 300);
              }}
              onPointerMove={(e) => {
                if (!pointerStartRef.current || !longPressTimerRef.current) return;
                const dx = Math.abs(e.clientX - pointerStartRef.current.x);
                const dy = Math.abs(e.clientY - pointerStartRef.current.y);
                if (dx > 10 || dy > 10) {
                  clearTimeout(longPressTimerRef.current);
                  longPressTimerRef.current = null;
                }
              }}
              onPointerUp={() => {
                setDraggingListId(null);
                if (longPressTimerRef.current) {
                  clearTimeout(longPressTimerRef.current);
                  longPressTimerRef.current = null;
                }
              }}
              onPointerCancel={() => {
                setDraggingListId(null);
                if (longPressTimerRef.current) {
                  clearTimeout(longPressTimerRef.current);
                  longPressTimerRef.current = null;
                }
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (longPressTimerRef.current) {
                  clearTimeout(longPressTimerRef.current);
                  longPressTimerRef.current = null;
                }
                wasLongPressedRef.current = true;
                setMenuCoords({
                  top: e.clientY,
                  left: e.clientX,
                });
                setActiveMenuId(list.id);
              }}
              style={{ position: 'relative', transition: 'background-color 150ms ease', cursor: 'grab' }}
            >
              {list.isFolder ? (
                isExpanded ? (
                  <FolderOpen
                    size={depth > 0 ? 14 : 18}
                    color={list.color}
                    style={{ marginRight: depth > 0 ? 8 : 10, flexShrink: 0 }}
                  />
                ) : (
                  <Folder
                    size={depth > 0 ? 14 : 18}
                    color={list.color}
                    style={{ marginRight: depth > 0 ? 8 : 10, flexShrink: 0 }}
                  />
                )
              ) : (
                (() => {
                  const ListIcon = getListIcon(list.icon, false);
                  return (
                    <div
                      className="list-icon"
                      style={{
                        backgroundColor: list.color,
                        width: depth > 0 ? 22 : 28,
                        height: depth > 0 ? 22 : 28,
                        marginRight: depth > 0 ? 8 : 12,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                        boxShadow: `0 2px 6px ${list.color}38`,
                      }}
                    >
                      <ListIcon size={depth > 0 ? 12 : 14} color="white" />
                    </div>
                  );
                })()
              )}
              <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0 }}>
                <span
                  className="title"
                  style={{
                    color: isActive ? 'var(--accent-primary)' : 'var(--text-primary)',
                    fontSize: depth > 0 ? '0.9rem' : undefined,
                  }}
                >
                  {list.name}
                </span>
              </div>

              {!list.isFolder && <span className="count">{getTaskCount(list.id) || 0}</span>}

              {hasChildren || list.isFolder ? (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setExpanded((p) => ({ ...p, [list.id]: !isExpanded }));
                  }}
                  onPointerDown={(e) => e.stopPropagation()}
                  style={{
                    background: 'none',
                    border: 'none',
                    padding: 4,
                    cursor: 'pointer',
                    color: 'var(--text-tertiary)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    marginLeft: 4,
                  }}
                  title={isExpanded ? 'Contraer' : 'Expandir'}
                >
                  {isExpanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                </button>
              ) : (
                <div
                  style={{
                    marginLeft: 4,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: 4,
                    color: 'var(--text-tertiary)',
                    opacity: 0.5,
                  }}
                >
                  <ChevronRight size={16} />
                </div>
              )}

              <button
                className="list-action-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  if (activeMenuId === list.id) {
                    setActiveMenuId(null);
                    setMenuCoords(null);
                  } else {
                    const rect = e.currentTarget.getBoundingClientRect();
                    setMenuCoords({
                      top: rect.bottom,
                      left: rect.left - 120,
                    });
                    setActiveMenuId(list.id);
                  }
                }}
                onPointerDown={(e) => e.stopPropagation()}
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'var(--text-tertiary)',
                  cursor: 'pointer',
                  padding: 4,
                  marginLeft: 4,
                }}
                title="Acciones"
              >
                <MoreHorizontal size={14} />
              </button>

              {activeMenuId === list.id &&
                menuCoords &&
                createPortal(
                  <>
                    <div
                      style={{ position: 'fixed', inset: 0, zIndex: 99998, background: 'transparent' }}
                      onClick={(e) => {
                        e.stopPropagation();
                        setActiveMenuId(null);
                        setMenuCoords(null);
                      }}
                    />
                    <motion.div
                      initial={isMobile ? { y: '100%' } : { opacity: 0, scale: 0.85, y: -10 }}
                      animate={isMobile ? { y: 0 } : { opacity: 1, scale: 1, y: 0 }}
                      exit={isMobile ? { y: '100%' } : { opacity: 0, scale: 0.95, y: -5 }}
                      transition={{ type: 'spring', damping: 25, stiffness: 450 }}
                      className={isMobile ? undefined : 'ios-dropdown-menu'}
                      style={
                        isMobile
                          ? {
                              position: 'fixed',
                              left: 0,
                              right: 0,
                              bottom: 0,
                              zIndex: 99999,
                              background: 'var(--bg-elevated, #1c1c1e)',
                              borderTop: '1px solid var(--border-subtle, rgba(255,255,255,0.1))',
                              borderRadius: '20px 20px 0 0',
                              padding: '16px 16px max(24px, env(safe-area-inset-bottom))',
                              boxShadow: '0 -10px 40px rgba(0,0,0,0.5)',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: 8,
                              maxHeight: '80vh',
                              overflowY: 'auto',
                            }
                          : {
                              position: 'fixed',
                              top: Math.min(menuCoords.top + 4, window.innerHeight - 400),
                              left: Math.max(12, Math.min(menuCoords.left, window.innerWidth - 220)),
                              zIndex: 99999,
                              width: 220,
                              background: 'var(--bg-material, rgba(255,255,255,0.75))',
                              backdropFilter: 'blur(30px) saturate(180%)',
                              WebkitBackdropFilter: 'blur(30px) saturate(180%)',
                              borderRadius: '14px',
                              boxShadow: '0 8px 32px rgba(0,0,0,0.12), 0 2px 8px rgba(0,0,0,0.04)',
                              border: '1px solid rgba(255,255,255,0.2)',
                              padding: '8px 0',
                              display: 'flex',
                              flexDirection: 'column',
                            }
                      }
                      onClick={(e) => e.stopPropagation()}
                    >
                      {isMobile && (
                        <div
                          style={{
                            width: 36,
                            height: 4,
                            borderRadius: 2,
                            background: 'var(--border-subtle, rgba(255,255,255,0.2))',
                            margin: '0 auto 12px',
                            flexShrink: 0,
                          }}
                        />
                      )}
                      <button
                        className="ios-dropdown-item"
                        onClick={() => {
                          setActiveMenuId(null);
                          setMenuCoords(null);
                          updateList(list.id, { isPinned: !list.isPinned });
                        }}
                        style={
                          isMobile
                            ? mobileItemStyle
                            : {
                                display: 'flex',
                                alignItems: 'center',
                                gap: 8,
                                padding: '8px 12px',
                                background: 'transparent',
                                border: 'none',
                                color: 'var(--text-primary)',
                                textAlign: 'left',
                                cursor: 'pointer',
                                borderRadius: 6,
                                fontSize: '0.85rem',
                                width: '100%',
                              }
                        }
                      >
                        {list.isPinned ? <PinOff size={14} /> : <Pin size={14} />}
                        {list.isPinned ? 'Desanclar' : 'Anclar'}
                      </button>
                      <button
                        className="ios-dropdown-item"
                        onClick={() => {
                          setActiveMenuId(null);
                          setMenuCoords(null);
                          setExpanded((prev) => ({ ...prev, [list.id]: true }));
                          onAddSublist(list.id, false);
                        }}
                        style={isMobile ? mobileItemStyle : undefined}
                      >
                        <Plus size={16} /> Nueva lista anidada
                      </button>
                      <button
                        className="ios-dropdown-item"
                        onClick={() => {
                          setActiveMenuId(null);
                          setMenuCoords(null);
                          setExpanded((prev) => ({ ...prev, [list.id]: true }));
                          onAddSublist(list.id, true);
                        }}
                        style={isMobile ? mobileItemStyle : undefined}
                      >
                        <FolderPlus size={16} /> Nueva carpeta anidada
                      </button>
                      {index > 0 && (
                        <button
                          className="ios-dropdown-item"
                          onClick={() => {
                            const prevSibling = currentLevelLists[index - 1];
                            updateList(list.id, { parentId: prevSibling.id });
                            setExpanded((prev) => ({ ...prev, [prevSibling.id]: true }));
                            window.dispatchEvent(
                              new CustomEvent('show-toast', { detail: `Sangrado bajo "${prevSibling.name}"` })
                            );
                            setActiveMenuId(null);
                            setMenuCoords(null);
                          }}
                          style={isMobile ? mobileItemStyle : undefined}
                        >
                          <IndentIncrease size={16} /> Sangrar (Anidar en anterior)
                        </button>
                      )}
                      {list.parentId && (
                        <button
                          className="ios-dropdown-item"
                          onClick={() => {
                            const parentList = uniqueLists.find((l) => l.id === list.parentId);
                            updateList(list.id, { parentId: parentList?.parentId });
                            window.dispatchEvent(
                              new CustomEvent('show-toast', { detail: 'Des-sangrado (Nivel subido)' })
                            );
                            setActiveMenuId(null);
                            setMenuCoords(null);
                          }}
                          style={isMobile ? mobileItemStyle : undefined}
                        >
                          <IndentDecrease size={16} /> Des-sangrar (Subir de nivel)
                        </button>
                      )}
                      <button
                        className="ios-dropdown-item"
                        onClick={() => {
                          setActiveMenuId(null);
                          setMenuCoords(null);
                          onEditList(list.id);
                        }}
                        style={isMobile ? mobileItemStyle : undefined}
                      >
                        <Edit3 size={16} /> Editar {list.isFolder ? 'Carpeta' : 'Lista'}
                      </button>
                      <div
                        className="ios-dropdown-divider"
                        style={
                          isMobile
                            ? { margin: '4px 0', borderTop: '1px solid var(--border-subtle, rgba(255,255,255,0.1))' }
                            : undefined
                        }
                      />
                      <button
                        className="ios-dropdown-item danger"
                        onClick={() => {
                          setActiveMenuId(null);
                          setMenuCoords(null);
                          onRequestDeleteList(list);
                        }}
                        style={isMobile ? { ...mobileItemStyle, color: 'var(--accent-danger, #ff3b30)' } : undefined}
                      >
                        <Trash2 size={16} /> Eliminar {list.isFolder ? 'Carpeta' : 'Lista'}
                      </button>
                    </motion.div>
                  </>,
                  document.body
                )}
            </motion.div>

            {hasChildren && isExpanded && (
              <ListHierarchy
                lists={lists}
                currentView={currentView}
                onSelectView={onSelectView}
                onAddSublist={onAddSublist}
                onEditList={onEditList}
                onRequestDeleteList={onRequestDeleteList}
                getTaskCount={getTaskCount}
                parentId={list.id}
                depth={depth + 1}
                isEditMode={isEditMode}
              />
            )}
          </div>
        );
      })}
    </div>
  );
};

export function Sidebar({ currentView, onSelectView }: SidebarProps) {
  const lists = useAppStore((state) => state.lists);
  const cycles = useAppStore((state) => state.cycles);
  const listSections = useAppStore((state) => state.listSections);
  const smartListVisibility = useAppStore((state) => state.smartListVisibility);
  const toggleSmartList = useAppStore((state) => state.toggleSmartList);
  const tasks = useAppStore((state) => state.tasks);
  const cycleVisibility = useAppStore((state) => state.cycleVisibility);
  const toggleCycleVisibility = useAppStore((state) => state.toggleCycleVisibility);
  const globalCyclesEnabled = useAppStore((state) => state.globalCyclesEnabled);
  const toggleGlobalCycles = useAppStore((state) => state.toggleGlobalCycles);
  const removeList = useAppStore((state) => state.removeList);

  const userEmail = useAppStore((state) => state.userEmail);
  const theme = useAppStore((state) => state.theme);
  const setTheme = useAppStore((state) => state.setTheme);
  const currency = useAppStore((state) => state.currency);
  const setCurrency = useAppStore((state) => state.setCurrency);
  const accentColor = useAppStore((state) => state.accentColor);
  const setAccentColor = useAppStore((state) => state.setAccentColor);
  const density = useAppStore((state) => state.density);
  const setDensity = useAppStore((state) => state.setDensity);
  const syncStatus = useAppStore((state) => state.syncStatus);
  const lastSyncedAt = useAppStore((state) => state.lastSyncedAt);

  const activeCycles = useMemo(() => cycles.filter((c) => !c.deleted_at), [cycles]);

  const dirtyCount = useMemo(() => {
    let count = 0;
    for (const t of Object.values(tasks || {})) if (t._is_dirty) count += 1;
    for (const c of cycles || []) if (c._is_dirty) count += 1;
    for (const l of lists || []) if (l._is_dirty) count += 1;
    for (const s of listSections || []) if (s._is_dirty) count += 1;
    return count;
  }, [tasks, cycles, lists, listSections]);

  const getTaskCount = (listId: string) => {
    const all = Object.values(tasks || {}).filter((t) => !t.deleted_at);
    const active = all.filter((t) => !isTaskCompleted(t));
    const now = new Date();

    switch (listId) {
      case 'smart_today':
        return active.filter((t) => isSameLocalDay(t.dueDate, now)).length;
      case 'smart_scheduled':
        return active.filter((t) => isFutureLocal(t.dueDate)).length;
      case 'smart_all':
        return active.length;
      case 'smart_flagged':
        return active.filter((t) => Boolean(t.flagged)).length;
      case 'smart_completed':
        return all.filter((t) => isTaskCompleted(t)).length;
      case 'smart_overdue':
        return active.filter((t) => isOverdueLocal(t.dueDate)).length;
      default:
        return 0;
    }
  };

  const user = getUserProfileInfo(userEmail);
  const userProfileRef = useRef<HTMLDivElement>(null);

  const [isEditMode, setIsEditMode] = useState(false);
  const [isEditCyclesMode, setIsEditCyclesMode] = useState(false);
  const [isListConfigOpen, setIsListConfigOpen] = useState(false);
  const [isCycleModalOpen, setIsCycleModalOpen] = useState(false);
  const [editingListId, setEditingListId] = useState<string | undefined>(undefined);
  const [parentListId, setParentListId] = useState<string | undefined>(undefined);
  const [isNewFolderDefault, setIsNewFolderDefault] = useState(false);
  const [listToDelete, setListToDelete] = useState<CustomList | null>(null);

  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(SoundService.enabled);
  const [notifPerm, setNotifPerm] = useState<NotificationPermission | 'unsupported'>(() =>
    NotificationService.getInstance().getPermissionState()
  );

  useEffect(() => {
    setIsProfileOpen(false);
  }, [currentView]);

  const handleAddList = () => {
    setEditingListId(undefined);
    setParentListId(undefined);
    setIsNewFolderDefault(false);
    setIsListConfigOpen(true);
  };

  const visibleCustomLists = useMemo(
    () =>
      Array.from(new Map((lists || []).map((l) => [l.id, l])).values()).filter(
        (l) => !l.deleted_at && !isSystemPreferenceList(l.id)
      ),
    [lists]
  );

  const pinnedLists = useMemo(
    () => visibleCustomLists.filter((l) => l.isPinned),
    [visibleCustomLists]
  );

  const renderSyncPill = () => {
    let icon = <Cloud size={13} color="var(--accent-green)" />;
    let label = 'Sincronizado';
    let accent = 'var(--text-secondary)';

    if (syncStatus === 'syncing') {
      icon = <RefreshCw size={13} color="var(--accent-primary)" />;
      label = 'Sincronizando...';
      accent = 'var(--accent-primary)';
    } else if (syncStatus === 'offline') {
      icon = <CloudOff size={13} color="var(--accent-orange)" />;
      label = dirtyCount > 0 ? `Offline · ${dirtyCount} pendientes` : 'Modo Offline';
      accent = 'var(--accent-orange)';
    } else if (syncStatus === 'error') {
      icon = <AlertCircle size={13} color="var(--accent-red)" />;
      label = 'Error de sync · Reintentar';
      accent = 'var(--accent-red)';
    } else if (dirtyCount > 0) {
      icon = <RefreshCw size={13} color="var(--accent-primary)" />;
      label = `${dirtyCount} cambios pendientes`;
      accent = 'var(--accent-primary)';
    } else if (lastSyncedAt) {
      const timeStr = new Date(lastSyncedAt).toLocaleTimeString('es-ES', {
        hour: '2-digit',
        minute: '2-digit',
      });
      label = `Sincronizado · ${timeStr}`;
    }

    return (
      <button
        type="button"
        onClick={() => syncManager.syncNow()}
        title="Pulsar para sincronizar ahora"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 6,
          width: '100%',
          padding: '6px 10px',
          borderRadius: 10,
          border: '1px solid var(--border-subtle)',
          background: 'var(--bg-hover)',
          color: accent,
          fontSize: '0.76rem',
          fontWeight: 600,
          cursor: 'pointer',
          transition: 'all 0.15s ease',
        }}
      >
        {icon}
        <span>{label}</span>
      </button>
    );
  };

  return (
    <aside className="sidebar" onScroll={() => window.dispatchEvent(new Event('close-list-menus'))}>
      {/* 1 & 2. STICKY HEADER: USER PROFILE + SEARCH BAR + SYNC PILL */}
      <div className="sidebar-header">
        <div
          ref={userProfileRef}
          className="user-profile"
          onClick={(e) => {
            e.stopPropagation();
            setNotifPerm(NotificationService.getInstance().getPermissionState());
            setIsProfileOpen((prev) => !prev);
          }}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 'var(--space-12)',
            cursor: 'pointer',
            position: 'relative',
            padding: 'var(--space-8) var(--space-4)',
            borderRadius: 'var(--radius-md)',
            transition: 'background 0.2s',
            zIndex: 100,
          }}
        >
          <div
            className="avatar"
            style={{
              width: 36,
              height: 36,
              borderRadius: 'var(--radius-full)',
              background: 'linear-gradient(135deg, var(--accent-primary), var(--accent-purple))',
              color: 'white',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontWeight: 700,
              fontSize: '1.15rem',
              boxShadow: 'var(--shadow-sm)',
            }}
          >
            {user.initial}
          </div>
          <div className="user-info" style={{ flex: 1 }}>
            <h2
              style={{
                fontSize: '1rem',
                fontWeight: 600,
                color: 'var(--text-primary)',
                margin: 0,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {user.displayName}
            </h2>
            <span
              style={{
                fontSize: '0.78rem',
                color: 'var(--text-secondary)',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {user.email}
            </span>
          </div>
          <ChevronDown
            size={16}
            color="var(--text-tertiary)"
            style={{ transform: isProfileOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }}
          />

          {isProfileOpen &&
            typeof document !== 'undefined' &&
            createPortal(
              <AnimatePresence>
                <motion.div
                  key="sidebar-backdrop"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  style={{ position: 'fixed', inset: 0, zIndex: 99998 }}
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsProfileOpen(false);
                  }}
                />
                <motion.div
                  key="sidebar-dropdown"
                  initial={{ opacity: 0, scale: 0.95, y: -10 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.95, y: -10 }}
                  transition={{ duration: 0.15 }}
                  className="ios-dropdown-menu"
                  style={{
                    position: 'fixed',
                    top: (userProfileRef.current?.getBoundingClientRect().bottom || 60) + 8,
                    left: userProfileRef.current?.getBoundingClientRect().left || 16,
                    width: Math.max(userProfileRef.current?.getBoundingClientRect().width || 260, 260),
                    zIndex: 99999,
                  }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <div
                    className="ios-dropdown-item"
                    onClick={(e) => {
                      e.stopPropagation();
                      localStorage.removeItem('pwa_prompt_dismissed');
                      window.dispatchEvent(new Event('open-install-modal'));
                      setIsProfileOpen(false);
                    }}
                  >
                    <Download size={16} /> Instalar como App
                  </div>
                  <div
                    className="ios-dropdown-item"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectView('DATA');
                      setIsProfileOpen(false);
                    }}
                  >
                    <Folder size={16} /> Importar / Exportar
                  </div>
                  <div
                    className="ios-dropdown-item"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectView('CALENDAR');
                      setIsProfileOpen(false);
                    }}
                  >
                    <CalendarDays size={16} /> Agenda / Calendario
                  </div>
                  <div
                    className="ios-dropdown-item"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectView('ANALYTICS');
                      setIsProfileOpen(false);
                    }}
                  >
                    <BarChart size={16} /> Estadísticas
                  </div>

                  {/* Theme Switcher */}
                  <div style={{ padding: '6px 10px' }}>
                    <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-tertiary)', marginBottom: 6, textTransform: 'uppercase' }}>
                      Apariencia
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 4, background: 'var(--bg-hover)', padding: 3, borderRadius: 10 }}>
                      {(
                        [
                          { id: 'system', label: 'Auto', Icon: Monitor },
                          { id: 'light', label: 'Claro', Icon: Sun },
                          { id: 'dark', label: 'Oscuro', Icon: Moon },
                        ] as { id: ThemeMode; label: string; Icon: typeof Sun }[]
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setTheme(opt.id);
                          }}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: 4,
                            padding: '5px 4px',
                            borderRadius: 7,
                            border: 'none',
                            fontSize: '0.75rem',
                            fontWeight: 600,
                            cursor: 'pointer',
                            background: theme === opt.id ? 'var(--accent-primary)' : 'transparent',
                            color: theme === opt.id ? 'white' : 'var(--text-secondary)',
                          }}
                        >
                          <opt.Icon size={12} /> {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Accent Color Swatches */}
                  <div style={{ padding: '4px 10px 6px' }}>
                    <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-tertiary)', marginBottom: 6, textTransform: 'uppercase' }}>
                      Color de acento
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, padding: '2px 2px' }}>
                      {(
                        [
                          { id: 'blue', hex: '#007AFF', label: 'Azul' },
                          { id: 'indigo', hex: '#5856D6', label: 'Índigo' },
                          { id: 'emerald', hex: '#10B981', label: 'Esmeralda' },
                          { id: 'amber', hex: '#F59E0B', label: 'Ámbar' },
                          { id: 'rose', hex: '#F43F5E', label: 'Rosa' },
                          { id: 'slate', hex: '#64748B', label: 'Pizarra' },
                        ] as { id: AccentColor; hex: string; label: string }[]
                      ).map((swatch) => {
                        const active = accentColor === swatch.id;
                        return (
                          <button
                            key={swatch.id}
                            type="button"
                            title={swatch.label}
                            aria-label={`Color de acento ${swatch.label}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setAccentColor(swatch.id);
                            }}
                            style={{
                              width: 24,
                              height: 24,
                              borderRadius: '50%',
                              background: swatch.hex,
                              border: active ? '2px solid white' : '2px solid transparent',
                              outline: active ? `2px solid ${swatch.hex}` : 'none',
                              outlineOffset: 1,
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              padding: 0,
                            }}
                          >
                            {active && <Check size={12} color="white" strokeWidth={3} />}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Density Switcher */}
                  <div style={{ padding: '4px 10px 6px' }}>
                    <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-tertiary)', marginBottom: 6, textTransform: 'uppercase' }}>
                      Densidad
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 4, background: 'var(--bg-hover)', padding: 3, borderRadius: 10 }}>
                      {(
                        [
                          { id: 'comfortable', label: 'Cómodo' },
                          { id: 'compact', label: 'Compacto' },
                        ] as { id: DensityMode; label: string }[]
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setDensity(opt.id);
                          }}
                          style={{
                            padding: '5px 4px',
                            borderRadius: 7,
                            border: 'none',
                            fontSize: '0.75rem',
                            fontWeight: 600,
                            cursor: 'pointer',
                            background: density === opt.id ? 'var(--accent-primary)' : 'transparent',
                            color: density === opt.id ? 'white' : 'var(--text-secondary)',
                          }}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Currency Switcher */}
                  <div style={{ padding: '4px 10px 6px' }}>
                    <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-tertiary)', marginBottom: 6, textTransform: 'uppercase' }}>
                      Moneda Financiera
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 4, background: 'var(--bg-hover)', padding: 3, borderRadius: 10 }}>
                      {(
                        [
                          { code: 'EUR', label: '€ EUR' },
                          { code: 'USD', label: '$ USD' },
                          { code: 'GBP', label: '£ GBP' },
                        ] as { code: CurrencyCode; label: string }[]
                      ).map((c) => (
                        <button
                          key={c.code}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setCurrency(c.code);
                          }}
                          style={{
                            padding: '5px 4px',
                            borderRadius: 7,
                            border: 'none',
                            fontSize: '0.75rem',
                            fontWeight: 600,
                            cursor: 'pointer',
                            background: currency === c.code ? 'var(--accent-primary)' : 'transparent',
                            color: currency === c.code ? 'white' : 'var(--text-secondary)',
                          }}
                        >
                          {c.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="ios-dropdown-divider" />

                  <div
                    className="ios-dropdown-item"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleGlobalCycles();
                    }}
                    style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', cursor: 'pointer' }}
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                      <Settings size={16} /> Ciclos Temporales
                    </span>
                    <div
                      style={{
                        width: '36px',
                        height: '22px',
                        borderRadius: '11px',
                        background: globalCyclesEnabled ? 'var(--accent-primary)' : 'rgba(120,120,128,0.3)',
                        position: 'relative',
                        transition: 'background-color 0.2s ease',
                        flexShrink: 0,
                      }}
                    >
                      <div
                        style={{
                          width: '18px',
                          height: '18px',
                          borderRadius: '50%',
                          background: '#ffffff',
                          position: 'absolute',
                          top: '2px',
                          left: globalCyclesEnabled ? '16px' : '2px',
                          transition: 'left 0.2s cubic-bezier(0.34, 1.56, 0.64, 1)',
                          boxShadow: '0 2px 4px rgba(0,0,0,0.2)',
                        }}
                      />
                    </div>
                  </div>

                  <div
                    className="ios-dropdown-item"
                    onClick={(e) => {
                      e.stopPropagation();
                      const next = SoundService.toggleSound();
                      setSoundEnabled(next);
                    }}
                    style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', cursor: 'pointer' }}
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                      <Volume2 size={16} /> Sonidos Acústicos
                    </span>
                    <div
                      style={{
                        width: '36px',
                        height: '22px',
                        borderRadius: '11px',
                        background: soundEnabled ? 'var(--accent-primary)' : 'rgba(120,120,128,0.3)',
                        position: 'relative',
                        transition: 'background-color 0.2s ease',
                        flexShrink: 0,
                      }}
                    >
                      <div
                        style={{
                          width: '18px',
                          height: '18px',
                          borderRadius: '50%',
                          background: '#ffffff',
                          position: 'absolute',
                          top: '2px',
                          left: soundEnabled ? '16px' : '2px',
                          transition: 'left 0.2s cubic-bezier(0.34, 1.56, 0.64, 1)',
                          boxShadow: '0 2px 4px rgba(0,0,0,0.2)',
                        }}
                      />
                    </div>
                  </div>

                  <div
                    className="ios-dropdown-item"
                    onClick={async (e) => {
                      e.stopPropagation();
                      const granted = await NotificationService.getInstance().requestPermissions();
                      const nextState = NotificationService.getInstance().getPermissionState();
                      setNotifPerm(nextState);
                      window.dispatchEvent(
                        new CustomEvent('show-toast', {
                          detail: granted
                            ? '🔔 Notificaciones activadas'
                            : nextState === 'denied'
                              ? 'Notificaciones bloqueadas en la configuración del navegador'
                              : 'Notificaciones no disponibles',
                        })
                      );
                    }}
                    style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', cursor: 'pointer' }}
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                      <Bell size={16} /> Notificaciones
                    </span>
                    <span
                      style={{
                        fontSize: '0.72rem',
                        fontWeight: 700,
                        padding: '2px 7px',
                        borderRadius: 999,
                        background:
                          notifPerm === 'granted'
                            ? 'rgba(52, 199, 89, 0.16)'
                            : notifPerm === 'denied'
                              ? 'rgba(255, 59, 48, 0.16)'
                              : 'var(--bg-hover)',
                        color:
                          notifPerm === 'granted'
                            ? 'var(--accent-green)'
                            : notifPerm === 'denied'
                              ? 'var(--accent-red)'
                              : 'var(--text-secondary)',
                      }}
                    >
                      {notifPerm === 'granted'
                        ? 'Activas'
                        : notifPerm === 'denied'
                          ? 'Bloqueadas'
                          : notifPerm === 'unsupported'
                            ? 'N/A'
                            : 'Activar'}
                    </span>
                  </div>

                  <div
                    className="ios-dropdown-item"
                    onClick={(e) => {
                      e.stopPropagation();
                      window.dispatchEvent(new Event('open-shortcuts-modal'));
                      setIsProfileOpen(false);
                    }}
                    style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', cursor: 'pointer' }}
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                      <HelpCircle size={16} /> Atajos de Teclado
                    </span>
                    <kbd
                      style={{
                        background: 'var(--bg-elevated)',
                        border: '1px solid var(--border-color)',
                        borderRadius: 4,
                        padding: '2px 6px',
                        fontSize: '0.75rem',
                        fontWeight: 600,
                      }}
                    >
                      ?
                    </kbd>
                  </div>
                  <div className="ios-dropdown-divider" />
                  <div
                    className="ios-dropdown-item danger"
                    onClick={() => {
                      useAppStore.getState().logout();
                      setIsProfileOpen(false);
                    }}
                  >
                    <LogOut size={16} /> Cerrar Sesión
                  </div>
                </motion.div>
              </AnimatePresence>,
              document.body
            )}
        </div>

        {/* Search Bar */}
        <div className="search-bar">
          <input
            type="text"
            placeholder="Buscar (Ctrl + K)"
            onFocus={(e) => {
              window.dispatchEvent(new Event('open-command-palette'));
              e.target.blur();
            }}
          />
        </div>

        {/* Sync Status Pill */}
        {renderSyncPill()}
      </div>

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
          flexDirection: 'column',
        }}
      >
        {/* SMART LISTS GRID */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            padding: '0 var(--space-12)',
            marginBottom: 'var(--space-8)',
          }}
        >
          <span className="section-header" style={{ margin: 0, padding: 0, marginLeft: 12 }}>
            Listas inteligentes
          </span>
          <button
            onClick={() => setIsEditMode(!isEditMode)}
            style={{
              background: 'transparent',
              border: 'none',
              color: isEditMode ? 'var(--accent-primary)' : 'var(--text-tertiary)',
              fontSize: '0.85rem',
              cursor: 'pointer',
            }}
          >
            {isEditMode ? 'Hecho' : 'Editar'}
          </button>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
            gap: 'var(--space-8)',
            padding: '0 var(--space-12)',
            marginBottom: 'var(--space-16)',
          }}
        >
          {SMART_LISTS.filter((list) => smartListVisibility[list.id] || isEditMode).length === 0 ? (
            <div
              style={{
                gridColumn: '1 / -1',
                textAlign: 'center',
                padding: 'var(--space-16) 0',
                color: 'var(--text-tertiary)',
                fontSize: '0.85rem',
              }}
            >
              No tienes listas inteligentes seleccionadas
            </div>
          ) : (
            SMART_LISTS.map((list) => {
              if (!smartListVisibility[list.id] && !isEditMode) return null;
              const Icon = list.icon;
              const count = getTaskCount(list.id);

              return (
                <motion.div
                  key={list.id}
                  layoutId={'smart-card-' + list.id}
                  className="ios-smart-card"
                  onClick={() => {
                    if (isEditMode) {
                      toggleSmartList(list.id);
                    } else {
                      onSelectView(list.id);
                    }
                  }}
                  style={{
                    opacity: isEditMode && !smartListVisibility[list.id] ? 0.5 : 1,
                    transition: 'background-color 150ms ease, opacity 150ms ease',
                  }}
                >
                  {isEditMode && (
                    <div style={{ position: 'absolute', top: 12, right: 12, zIndex: 10 }}>
                      <div
                        style={{
                          width: 20,
                          height: 20,
                          borderRadius: '50%',
                          border: smartListVisibility[list.id] ? 'none' : '1px solid var(--border-focus)',
                          background: smartListVisibility[list.id] ? 'var(--accent-primary)' : 'transparent',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          boxShadow: smartListVisibility[list.id] ? '0 0 10px var(--accent-glow)' : 'none',
                        }}
                      >
                        {smartListVisibility[list.id] && <Check size={12} color="white" />}
                      </div>
                    </div>
                  )}
                  <motion.div
                    layoutId={'smart-icon-' + list.id}
                    className="icon-circle"
                    style={{
                      backgroundColor: list.color,
                      boxShadow: `0 4px 12px ${list.color}40`,
                      border: 'none',
                    }}
                  >
                    <Icon size={18} color="white" />
                  </motion.div>
                  {!isEditMode && (
                    <span
                      className="count"
                      style={{
                        fontSize: count >= 100 ? '1.4rem' : count >= 10 ? '1.7rem' : '2rem',
                      }}
                    >
                      {count}
                    </span>
                  )}
                  <h3>{list.name}</h3>
                </motion.div>
              );
            })
          )}
        </div>

        {/* LISTAS ANCLADAS */}
        {pinnedLists.length > 0 && (
          <>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                padding: '0 var(--space-12)',
                marginBottom: 'var(--space-8)',
              }}
            >
              <span className="section-header" style={{ margin: 0, padding: 0 }}>
                ANCLADAS
              </span>
            </div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                gap: 'var(--space-8)',
                padding: '0 var(--space-12)',
                marginBottom: 'var(--space-16)',
              }}
            >
              {pinnedLists.map((list) => {
                const isActive = currentView === `list_${list.id}`;
                const count = Object.values(tasks || {}).filter(
                  (t) =>
                    !t.deleted_at &&
                    !isTaskCompleted(t) &&
                    (t.categoryId === list.id || (t as { category_id?: string }).category_id === list.id)
                ).length;
                const countFontSize = count >= 100 ? '1.4rem' : count >= 10 ? '1.7rem' : '2rem';
                return (
                  <motion.div
                    key={list.id}
                    layoutId={'smart-card-' + list.id}
                    className="ios-smart-card"
                    onClick={() => onSelectView(list.isFolder ? `folder_${list.id}` : `list_${list.id}`)}
                    style={{
                      boxShadow: isActive ? '0 0 0 2px var(--accent-primary)' : undefined,
                      transition: 'background-color 150ms ease, box-shadow 150ms ease',
                    }}
                  >
                    <motion.div
                      layoutId={'smart-icon-' + list.id}
                      className="icon-circle"
                      style={{
                        backgroundColor: list.color,
                        boxShadow: `0 4px 12px ${list.color}40`,
                        border: 'none',
                      }}
                    >
                      {(() => {
                        const PinnedIcon = getListIcon(list.icon, list.isFolder);
                        return <PinnedIcon size={18} color="white" />;
                      })()}
                    </motion.div>
                    <span className="count" style={{ fontSize: countFontSize }}>
                      {count}
                    </span>
                    <h3>{list.name}</h3>
                  </motion.div>
                );
              })}
            </div>
          </>
        )}

        {/* MIS LISTAS */}
        <div className="categories-section" style={{ flexShrink: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 12px 8px 16px' }}>
            <span style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--text-primary)', letterSpacing: '-0.01em' }}>
              Mis listas
            </span>
            <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
              <button className="btn-icon" style={{ padding: 4, cursor: 'pointer' }} title="Añadir lista" onClick={handleAddList}>
                <Plus size={16} color="var(--accent-primary)" />
              </button>
            </div>
          </div>
          <div className="ios-list-block">
            <motion.div
              className={`ios-list-item ${currentView === 'list_inbox' ? 'active' : ''}`}
              onClick={() => onSelectView('list_inbox')}
              style={{ transition: 'background-color 150ms ease' }}
            >
              <div className="list-icon" style={{ backgroundColor: '#0a84ff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Inbox size={12} color="white" />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0 }}>
                <span className="title" style={{ color: currentView === 'list_inbox' ? 'var(--accent-primary)' : 'var(--text-primary)' }}>
                  Bandeja de entrada
                </span>
              </div>
              <span className="count">
                {
                  Object.values(tasks || {}).filter((t) => {
                    if (t.deleted_at || isTaskCompleted(t)) return false;
                    const catId = t.categoryId || (t as { category_id?: string }).category_id;
                    return catId === 'inbox' || !catId;
                  }).length
                }
              </span>
            </motion.div>

            <motion.div
              className={`ios-list-item ${currentView === 'CALENDAR' ? 'active' : ''}`}
              onClick={() => onSelectView('CALENDAR')}
              style={{ transition: 'background-color 150ms ease' }}
            >
              <div className="list-icon" style={{ backgroundColor: '#5856D6', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <CalendarDays size={12} color="white" />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0 }}>
                <span className="title" style={{ color: currentView === 'CALENDAR' ? 'var(--accent-primary)' : 'var(--text-primary)' }}>
                  Agenda / Calendario
                </span>
              </div>
              <span className="count">
                {
                  Object.values(tasks || {}).filter(
                    (t) => !t.deleted_at && !isTaskCompleted(t) && Boolean(t.dueDate)
                  ).length
                }
              </span>
            </motion.div>

            <ListHierarchy
              lists={lists}
              currentView={currentView}
              onSelectView={onSelectView}
              getTaskCount={(id: string) =>
                Object.values(tasks || {}).filter(
                  (t) =>
                    !t.deleted_at &&
                    !isTaskCompleted(t) &&
                    (t.categoryId === id || (t as { category_id?: string }).category_id === id)
                ).length
              }
              onAddSublist={(pId: string, isF?: boolean) => {
                setEditingListId(undefined);
                setParentListId(pId);
                setIsNewFolderDefault(Boolean(isF));
                setIsListConfigOpen(true);
              }}
              onEditList={(listId: string) => {
                setEditingListId(listId);
                setParentListId(undefined);
                setIsListConfigOpen(true);
              }}
              onRequestDeleteList={(list) => setListToDelete(list)}
              isEditMode={isEditMode}
            />

            <motion.div
              className={`ios-list-item ${currentView === 'TRASH' ? 'active' : ''}`}
              onClick={() => onSelectView('TRASH')}
              style={{ transition: 'background-color 150ms ease' }}
            >
              <div className="list-icon" style={{ backgroundColor: '#8e8e93', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Trash2 size={12} color="white" />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0 }}>
                <span className="title" style={{ color: currentView === 'TRASH' ? 'var(--accent-primary)' : 'var(--text-primary)' }}>
                  Papelera
                </span>
              </div>
              <span className="count">{Object.values(tasks || {}).filter((t) => t.deleted_at).length}</span>
            </motion.div>
          </div>
        </div>

        {/* CICLOS TEMPORALES */}
        {globalCyclesEnabled && (
          <div style={{ marginTop: 'var(--space-16)' }}>
            <div className="section-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span>Ciclos temporales</span>
              <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                {isEditCyclesMode &&
                  (() => {
                    const allVisible = activeCycles.every((c) => cycleVisibility[c.id]);
                    return (
                      <div
                        onClick={(e) => {
                          e.stopPropagation();
                          const nextVisibility: Record<string, boolean> = {};
                          activeCycles.forEach((c) => {
                            nextVisibility[c.id] = !allVisible;
                          });
                          useAppStore.setState({ cycleVisibility: nextVisibility });
                        }}
                        style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}
                        title={allVisible ? 'Ocultar todos los ciclos' : 'Mostrar todos los ciclos'}
                      >
                        <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', fontWeight: 500 }}>Todos</span>
                        <div
                          style={{
                            width: '32px',
                            height: '18px',
                            borderRadius: '9px',
                            background: allVisible ? 'var(--accent-primary)' : 'rgba(120,120,128,0.3)',
                            position: 'relative',
                            transition: 'background-color 0.2s ease',
                            flexShrink: 0,
                          }}
                        >
                          <div
                            style={{
                              width: '14px',
                              height: '14px',
                              borderRadius: '50%',
                              background: '#ffffff',
                              position: 'absolute',
                              top: '2px',
                              left: allVisible ? '16px' : '2px',
                              transition: 'left 0.2s cubic-bezier(0.34, 1.56, 0.64, 1)',
                              boxShadow: '0 1px 3px rgba(0,0,0,0.2)',
                            }}
                          />
                        </div>
                      </div>
                    );
                  })()}
                <button
                  onClick={() => setIsEditCyclesMode(!isEditCyclesMode)}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: isEditCyclesMode ? 'var(--accent-primary)' : 'var(--text-tertiary)',
                    fontSize: '0.85rem',
                    cursor: 'pointer',
                  }}
                >
                  {isEditCyclesMode ? 'Hecho' : 'Editar'}
                </button>
                <button
                  className="btn-icon"
                  style={{ padding: 4, cursor: 'pointer' }}
                  title="Nuevo Ciclo"
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsCycleModalOpen(true);
                  }}
                >
                  <Plus size={14} color="var(--text-tertiary)" />
                </button>
              </div>
            </div>

            {activeCycles.filter((c) => c.isPinned && (cycleVisibility[c.id] || isEditCyclesMode)).length === 0 && (
              <div style={{ padding: '8px 12px', color: 'var(--text-tertiary)', fontSize: '0.82rem', fontStyle: 'italic' }}>
                No hay ciclos visibles. Edita para activarlos.
              </div>
            )}

            <div className="ios-list-block">
              {Array.from(new Map(activeCycles.map((c) => [c.id, c])).values())
                .filter((c) => c.isPinned)
                .map((cycle) => {
                  const isVisible = Boolean(cycleVisibility[cycle.id]);
                  const Icon = getCycleIcon(cycle.icon);
                  const isActive = currentView === cycle.id;
                  const taskCount = Object.values(tasks || {}).filter(
                    (t) =>
                      !t.deleted_at &&
                      !isTaskCompleted(t) &&
                      t.cycle_id === cycle.id &&
                      !isCompletedInCurrentPeriod(t, activeCycles)
                  ).length;

                  if (!isVisible && !isEditCyclesMode) return null;

                  return (
                    <motion.div
                      key={cycle.id}
                      className={`ios-list-item ${isActive ? 'active' : ''}`}
                      style={{
                        position: 'relative',
                        opacity: isEditCyclesMode && !isVisible ? 0.5 : 1,
                        transition: 'background-color 150ms ease',
                      }}
                    >
                      <div
                        style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}
                        onClick={() => {
                          if (!isEditCyclesMode) {
                            onSelectView(cycle.id);
                          } else {
                            toggleCycleVisibility(cycle.id);
                          }
                        }}
                      >
                        <div className="list-icon" style={{ backgroundColor: '#8e8e93', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          <Icon size={12} color="white" />
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0 }}>
                          <span className="title" style={{ color: isActive ? 'var(--accent-primary)' : 'var(--text-primary)' }}>
                            {cycle.name}
                          </span>
                        </div>
                        {!isEditCyclesMode && <span className="count">{taskCount}</span>}
                      </div>
                      {isEditCyclesMode && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleCycleVisibility(cycle.id);
                          }}
                          title={isVisible ? 'Desactivar ciclo' : 'Activar ciclo'}
                          style={{
                            background: 'none',
                            border: 'none',
                            cursor: 'pointer',
                            color: isVisible ? 'var(--accent-primary)' : 'var(--text-tertiary)',
                            padding: 4,
                            marginLeft: 4,
                          }}
                        >
                          {isVisible ? <Check size={14} /> : <Plus size={14} />}
                        </button>
                      )}
                    </motion.div>
                  );
                })}
            </div>
          </div>
        )}
      </div>

      {/* MODALS */}
      <ListConfigModal
        isOpen={isListConfigOpen}
        onClose={() => setIsListConfigOpen(false)}
        listId={editingListId}
        parentId={parentListId}
        defaultIsFolder={isNewFolderDefault}
      />
      <CycleConfigModal
        isOpen={isCycleModalOpen}
        onClose={() => setIsCycleModalOpen(false)}
        onSuccess={(id) => {
          setIsCycleModalOpen(false);
          onSelectView(id);
        }}
      />
      <ConfirmModal
        isOpen={Boolean(listToDelete)}
        title={`Eliminar ${listToDelete?.isFolder ? 'Carpeta' : 'Lista'}`}
        message={`¿Seguro que quieres borrar "${listToDelete?.name || ''}"? Sus tareas pasarán a Bandeja de entrada.`}
        confirmText="Eliminar"
        onCancel={() => setListToDelete(null)}
        onConfirm={() => {
          if (listToDelete) {
            removeList(listToDelete.id);
            if (currentView === `list_${listToDelete.id}` || currentView === `folder_${listToDelete.id}`) {
              onSelectView('list_inbox');
            }
          }
          setListToDelete(null);
        }}
      />
    </aside>
  );
}
