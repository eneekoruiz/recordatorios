import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { ChartNoAxesColumn, Check, Dumbbell, FileText, Moon, Play, Plus, Repeat, Search, Sparkles, Sun, X } from 'lucide-react';
import { getAutoListIcon } from '../../constants/icons';
import { SMART_LISTS } from '../../constants/smartLists';
import { useModalFocus } from '../../hooks/useModalFocus';
import type { TaskItem } from '../../models/Task';
import { isTaskActuallyCompletedInCurrentPeriod } from '../../services/TaskService';
import { useAppStore } from '../../store/useAppStore';
import { useTemporalNavigationStore } from '../../store/useTemporalNavigationStore';
import { sendToAssistant } from '../../utils/aiAssistantInbox';
import { formatEuro } from '../../utils/format';
import { modShortcut } from '../../utils/platform';
import { ListMark } from '../layout/sidebar/ListRow';

interface SpotlightModalProps {
  isOpen?: boolean;
  onClose?: () => void;
  onSelectView: (view: string) => void;
  onEditTask?: (id: string) => void;
  onFocusTask?: (id: string) => void;
}

type Group = 'task' | 'list' | 'cycle' | 'place' | 'action';

interface CommandItem {
  id: string;
  group: Group;
  title: string;
  subtitle?: string;
  mark: ReactNode;
  shortcut?: string;
  keywords?: string;
  action: () => void;
  /** Acción secundaria (⌘↵): enfocar un recordatorio pendiente. */
  focus?: () => void;
  score: number;
}

const GROUP_LABEL: Record<Group, string> = { task: 'Recordatorios', list: 'Listas', cycle: 'Frecuencias', place: 'Ir a', action: 'Hacer' };
const PLACES = ['smart_today', 'smart_scheduled', 'smart_all', 'smart_flagged', 'smart_calendar'];
const HIDDEN_LISTS = ['user_preferences_smart_lists', 'user_preferences_cycle_visibility'];

/** Minúsculas y sin tildes: «telefono» encuentra «Teléfono». */
const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** 0 empieza igual · 1 empieza una palabra · 2 contiene · 3 solo en el detalle · -1 no coincide. */
function matchScore(q: string, title: string, extra = ''): number {
  if (!q) return 0;
  const t = fold(title);
  if (t.startsWith(q)) return 0;
  if (new RegExp(`(^|[\\s·/(-])${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(t)) return 1;
  if (t.includes(q)) return 2;
  if (extra && fold(extra).includes(q)) return 3;
  return -1;
}

export function SpotlightModal({ isOpen, onClose, onSelectView, onEditTask, onFocusTask }: SpotlightModalProps) {
  const [internalOpen, setInternalOpen] = useState(false);
  const isModalOpen = isOpen !== undefined ? isOpen : internalOpen;

  const handleClose = useCallback(() => {
    setInternalOpen(false);
    onClose?.();
  }, [onClose]);

  const [query, setQuery] = useState('');
  const focusSheetRef = useRef<HTMLDivElement>(null);
  useModalFocus(focusSheetRef, isModalOpen, handleClose);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listContainerRef = useRef<HTMLDivElement>(null);

  const tasks = useAppStore(state => state.tasks);
  const lists = useAppStore(state => state.lists);
  const cycles = useAppStore(state => state.cycles);
  const sections = useAppStore(state => state.listSections);
  const today = useTemporalNavigationStore(state => state.today);
  const theme = useAppStore(state => state.theme);
  const setTheme = useAppStore(state => state.setTheme);

  useEffect(() => {
    const handleToggle = () => setInternalOpen(prev => !prev);
    const handleOpen = () => setInternalOpen(true);
    window.addEventListener('open-command-palette', handleToggle);
    window.addEventListener('open-spotlight', handleOpen);
    return () => {
      window.removeEventListener('open-command-palette', handleToggle);
      window.removeEventListener('open-spotlight', handleOpen);
    };
  }, []);

  // Al abrir: búsqueda limpia (se ajusta durante el render) y foco en el campo.
  const [wasOpen, setWasOpen] = useState(isModalOpen);
  if (isModalOpen !== wasOpen) {
    setWasOpen(isModalOpen);
    if (isModalOpen) {
      setQuery('');
      setSelectedIndex(0);
    }
  }
  useEffect(() => {
    if (!isModalOpen) return;
    // Foco al campo de búsqueda, salvo que ya se haya movido dentro del buscador (Tab a «Cancelar»…):
    // si no, un Intro rápido en «Cancelar» caía en el campo y ejecutaba el primer resultado.
    const timer = window.setTimeout(() => {
      const active = document.activeElement;
      const sheet = focusSheetRef.current;
      if (active !== sheet && sheet?.contains(active)) return;
      inputRef.current?.focus({ preventScroll: true });
    }, 50);
    return () => window.clearTimeout(timer);
  }, [isModalOpen]);

  const items = useMemo<CommandItem[]>(() => {
    const q = fold(query.trim());
    const go = (view: string) => () => { onSelectView(view); handleClose(); };

    const close = (then: () => void) => () => { handleClose(); then(); };
    const glyph = (icon: ReactNode, color: string) => <span className="spotlight-glyph" style={{ color }}>{icon}</span>;

    const commands: Omit<CommandItem, 'score'>[] = [
      ...SMART_LISTS.filter((l) => PLACES.includes(l.id)).map((l): Omit<CommandItem, 'score'> => ({
        id: l.id, group: 'place', title: l.name, keywords: 'ir a', mark: <ListMark icon={l.icon} color={l.color} small />, action: go(l.id),
      })),
      { id: 'TRAINING', group: 'place', title: 'Entrenamiento', keywords: 'ir a gimnasio fuerza rutina series pesas gym', mark: <ListMark icon={Dumbbell} color="#ff6b35" small />, action: go('TRAINING') },
      { id: 'ANALYTICS', group: 'place', title: 'Estadísticas', keywords: 'ir a métricas progreso racha', mark: <ListMark icon={ChartNoAxesColumn} color="#34a853" small />, action: go('ANALYTICS') },
      { id: 'action_new_task', group: 'action', title: 'Nuevo recordatorio', shortcut: 'N', keywords: 'crear añadir tarea', mark: glyph(<Plus />, 'var(--accent)'), action: close(() => window.dispatchEvent(new CustomEvent('open-new-task-drawer'))) },
      { id: 'action_ai', group: 'action', title: 'Preguntar al asistente', shortcut: modShortcut('J'), keywords: 'ia inteligencia artificial chat', mark: glyph(<Sparkles />, 'var(--accent)'), action: close(() => window.dispatchEvent(new CustomEvent('open-ai-assistant'))) },
      { id: 'action_importer', group: 'action', title: 'Importar notas o una lista', keywords: 'pegar volcado datos copia exportar', mark: glyph(<FileText />, 'var(--accent)'), action: go('DATA') },
      {
        id: 'action_theme', group: 'action', title: theme === 'dark' ? 'Usar aspecto claro' : 'Usar aspecto oscuro', keywords: 'modo tema claro oscuro',
        mark: glyph(theme === 'dark' ? <Sun /> : <Moon />, 'var(--accent)'),
        action: close(() => {
          const next = theme === 'dark' ? 'light' : 'dark';
          setTheme(next);
          localStorage.setItem('user_explicit_theme', next);
        }),
      },
    ];
    const found: CommandItem[] = commands.map((c) => ({ ...c, score: matchScore(q, c.title, c.keywords) })).filter((c) => c.score >= 0);

    if (q) {
      (Object.values(tasks || {}) as TaskItem[])
        .filter((t) => !t.deleted_at && t.title)
        .map((task) => ({ task, score: matchScore(q, task.title, task.description || '') }))
        .filter((m) => m.score >= 0)
        .map((m) => ({ ...m, completed: isTaskActuallyCompletedInCurrentPeriod(m.task, cycles, sections, lists, new Date(today)) }))
        .sort((a, b) => a.score - b.score || Number(a.completed) - Number(b.completed))
        .slice(0, 12)
        .forEach(({ task, score, completed }) => {
          const list = lists?.find((l) => l.id === task.categoryId);
          const color = list?.color || 'var(--accent)';
          const price = Number(task.price);
          found.push({
            id: `task_${task.id}`, group: 'task', title: task.title, score,
            subtitle: [completed ? 'Completada' : '', list?.name || 'Bandeja de entrada', price > 0 ? formatEuro(price) : ''].filter(Boolean).join(' · '),
            mark: <span className={`spotlight-check${completed ? ' is-done' : ''}`} style={{ borderColor: color, background: completed ? color : undefined }}>{completed && <Check size={11} strokeWidth={3.5} />}</span>,
            action: () => {
              if (task.categoryId) onSelectView(`list_${task.categoryId}`);
              onEditTask?.(task.id);
              handleClose();
            },
            focus: !completed && onFocusTask ? () => { onFocusTask(task.id); handleClose(); } : undefined,
          });
        });
      for (const list of lists || []) {
        if (list.deleted_at || HIDDEN_LISTS.includes(list.id)) continue;
        const score = matchScore(q, list.name || '');
        if (score >= 0) found.push({ id: `list_${list.id}`, group: 'list', title: list.name, score, mark: <ListMark icon={getAutoListIcon(list.icon, list.name)} color={list.color || '#0068d6'} small />, action: go(`list_${list.id}`) });
      }
      for (const cycle of cycles || []) {
        if (cycle.deleted_at) continue;
        const score = matchScore(q, cycle.name || '');
        if (score >= 0) found.push({ id: `cycle_${cycle.id}`, group: 'cycle', title: cycle.name, score, mark: <ListMark icon={Repeat} color={cycle.color || '#ff9500'} small />, action: go(cycle.id) });
      }
    }

    // Dentro de cada grupo, primero lo más parecido.
    const order: Group[] = ['task', 'list', 'cycle', 'place', 'action'];
    return order.flatMap((g) => found.filter((r) => r.group === g).sort((a, b) => a.score - b.score));
  }, [query, tasks, lists, cycles, sections, today, theme, onSelectView, onEditTask, onFocusTask, setTheme, handleClose]);

  const activeIndex = Math.max(0, Math.min(selectedIndex, items.length - 1));
  const selected = items[activeIndex];

  useLayoutEffect(() => {
    if (!isModalOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target !== inputRef.current && e.target !== listContainerRef.current) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex(activeIndex + 1 < items.length ? activeIndex + 1 : 0);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex(activeIndex > 0 ? activeIndex - 1 : Math.max(0, items.length - 1));
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const item = items[activeIndex];
        if (!item) return;
        if ((e.metaKey || e.ctrlKey) && item.focus) item.focus();
        else item.action();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        handleClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isModalOpen, items, activeIndex, handleClose]);

  useEffect(() => {
    const el = listContainerRef.current?.querySelector<HTMLElement>(`[data-idx="${activeIndex}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, items]);

  if (!isModalOpen) return null;

  const text = query.trim();
  const groups = [...new Set(items.map((item) => item.group))];

  return createPortal(
    <AnimatePresence>
      <div className="spotlight-overlay" onClick={handleClose}>
        <motion.div
          className="spotlight-panel" role="dialog" aria-modal="true" aria-label="Buscar" ref={focusSheetRef} onClick={(e) => e.stopPropagation()}
          initial={{ opacity: 0, scale: 0.98, y: -8 }} animate={{ opacity: 1, scale: 1, y: 0 }} transition={{ type: 'spring', damping: 32, stiffness: 480 }}
        >
          <div className="spotlight-field">
            <label className="menu-search">
              <Search size={18} aria-hidden="true" />
              <input
                ref={inputRef} type="text" value={query} onChange={(e) => { setQuery(e.target.value); setSelectedIndex(0); }}
                placeholder="Buscar" aria-label="Buscar" aria-describedby="spotlight-selection" enterKeyHint="go" autoComplete="off" spellCheck={false}
              />
              {query && (
                <button type="button" className="spotlight-clear" aria-label="Borrar búsqueda" onClick={() => { setQuery(''); inputRef.current?.focus(); }}>
                  <X size={12} strokeWidth={3} aria-hidden="true" />
                </button>
              )}
            </label>
            <button type="button" className="spotlight-cancel" onClick={handleClose}>Cancelar</button>
          </div>

          <div id="spotlight-selection" className="sr-only" role="status" aria-atomic="true">
            {text && (selected ? `${items.length} resultados. ${activeIndex + 1}: ${selected.title}${selected.subtitle ? `. ${selected.subtitle}` : ''}` : 'Sin resultados')}
          </div>
          <div ref={listContainerRef} className="spotlight-results" role="group" aria-label="Resultados" tabIndex={0}>
            {!items.length && <p className="spotlight-empty">Nada con «{text}»</p>}
            {groups.map((group) => (
              <section key={group}>
                <h2 className="spotlight-section">{GROUP_LABEL[group]}</h2>
                <ul className="spotlight-rows">
                  {items.map((item, idx) => item.group === group && (
                    <li key={item.id} data-idx={idx} className={`spotlight-row${idx === activeIndex ? ' is-selected' : ''}`} onMouseMove={() => { if (idx !== activeIndex) setSelectedIndex(idx); }}>
                      <button type="button" className="spotlight-result-main" onClick={item.action}>
                        {item.mark}
                        <span className="spotlight-text">
                          <span className="spotlight-title">{item.title}</span>
                          {item.subtitle && <span className="spotlight-subtitle">{item.subtitle}</span>}
                        </span>
                        {item.shortcut && <kbd className="kbd">{item.shortcut}</kbd>}
                      </button>
                      {item.focus && (
                        <button type="button" className="spotlight-focus" title={`Enfocar (${modShortcut('↵')})`} aria-label={`Enfocar «${item.title}»`} onClick={item.focus}>
                          <Play size={15} fill="currentColor" aria-hidden="true" />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            ))}
            {text && !items.some((item) => item.group === 'task') && (
              <ul className="spotlight-rows is-new">
                <li className="spotlight-row"><button type="button" className="spotlight-result-main" onClick={() => { handleClose(); window.dispatchEvent(new CustomEvent('open-new-task-drawer', { detail: text })); }}><span className="spotlight-glyph"><Plus /></span><span className="spotlight-title">Añadir «{text}»</span></button></li>
                <li className="spotlight-row"><button type="button" className="spotlight-result-main" onClick={() => { handleClose(); sendToAssistant({ text }); }}><span className="spotlight-glyph"><Sparkles /></span><span className="spotlight-title">Preguntárselo al asistente</span></button></li>
              </ul>
            )}
          </div>
        </motion.div>
      </div>
    </AnimatePresence>,
    document.body,
  );
}
