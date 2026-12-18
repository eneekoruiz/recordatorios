import { useMemo, useState, type FormEvent } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  CalendarDays,
  Check,
  Edit3,
  Play,
  Plus,
} from 'lucide-react';
import { useAppStore, isTaskCompleted } from '../../store/useAppStore';
import type { TaskItem } from '../../models/Task';
import {
  getLocalDateKey,
  isOverdueLocal,
  isSystemPreferenceList,
  normalizePriority,
  parseLocalDateInput,
} from '../../utils/dateUtils';

interface CalendarViewProps {
  onOpenZenMode?: (taskId: string) => void;
}

const WEEKDAY_LABELS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
const PRIORITY_ORDER: Record<string, number> = { high: 3, medium: 2, low: 1, none: 0 };

export function CalendarView({ onOpenZenMode }: CalendarViewProps) {
  const tasks = useAppStore((state) => state.tasks);
  const lists = useAppStore((state) => state.lists);
  const toggleTask = useAppStore((state) => state.toggleTask);
  const addTask = useAppStore((state) => state.addTask);

  const today = new Date();
  const todayKey = getLocalDateKey(today);

  const [viewDate, setViewDate] = useState(
    () => new Date(today.getFullYear(), today.getMonth(), 1)
  );
  const [selectedDateKey, setSelectedDateKey] = useState<string>(todayKey);
  const [quickTitle, setQuickTitle] = useState('');

  const listMap = useMemo(() => {
    const map = new Map<string, { name: string; color: string }>();
    for (const l of lists || []) {
      if (!l.deleted_at && !isSystemPreferenceList(l.id)) {
        map.set(l.id, { name: l.name, color: l.color });
      }
    }
    return map;
  }, [lists]);

  const tasksByDateKey = useMemo(() => {
    const grouped = new Map<string, TaskItem[]>();
    for (const t of Object.values(tasks || {})) {
      if (!t || t.deleted_at || !t.dueDate) continue;
      const key = getLocalDateKey(t.dueDate);
      if (!key) continue;
      const arr = grouped.get(key) || [];
      arr.push(t);
      grouped.set(key, arr);
    }

    for (const [key, arr] of grouped.entries()) {
      arr.sort((a, b) => {
        const compDiff = Number(isTaskCompleted(a)) - Number(isTaskCompleted(b));
        if (compDiff !== 0) return compDiff;
        return (
          PRIORITY_ORDER[normalizePriority(b.priority)] -
          PRIORITY_ORDER[normalizePriority(a.priority)]
        );
      });
      grouped.set(key, arr);
    }

    return grouped;
  }, [tasks]);

  const calendarCells = useMemo(() => {
    const year = viewDate.getFullYear();
    const month = viewDate.getMonth();
    const firstOfMonth = new Date(year, month, 1);
    const startOffset = (firstOfMonth.getDay() + 6) % 7; // Monday = 0
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const totalCells = Math.ceil((startOffset + daysInMonth) / 7) * 7;

    const cells: {
      date: Date;
      dateKey: string;
      dayNumber: number;
      inCurrentMonth: boolean;
    }[] = [];

    for (let i = 0; i < totalCells; i++) {
      const cellDate = new Date(year, month, 1 - startOffset + i, 12, 0, 0);
      cells.push({
        date: cellDate,
        dateKey: getLocalDateKey(cellDate),
        dayNumber: cellDate.getDate(),
        inCurrentMonth: cellDate.getMonth() === month,
      });
    }
    return cells;
  }, [viewDate]);

  const monthPendingCount = useMemo(() => {
    const prefix = `${viewDate.getFullYear()}-${String(viewDate.getMonth() + 1).padStart(2, '0')}-`;
    let count = 0;
    for (const [key, dayTasks] of tasksByDateKey.entries()) {
      if (key.startsWith(prefix)) {
        count += dayTasks.filter((t) => !isTaskCompleted(t)).length;
      }
    }
    return count;
  }, [tasksByDateKey, viewDate]);

  const monthTitle = useMemo(() => {
    const raw = viewDate.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
    return raw.charAt(0).toUpperCase() + raw.slice(1);
  }, [viewDate]);

  const selectedDateLabel = useMemo(() => {
    const parsed = parseLocalDateInput(selectedDateKey);
    if (!parsed) return selectedDateKey;
    const raw = parsed.toLocaleDateString('es-ES', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
    });
    return raw.charAt(0).toUpperCase() + raw.slice(1);
  }, [selectedDateKey]);

  const selectedTasks = tasksByDateKey.get(selectedDateKey) || [];

  const handleQuickAdd = (e: FormEvent) => {
    e.preventDefault();
    const title = quickTitle.trim();
    if (!title) return;
    const targetDate = parseLocalDateInput(selectedDateKey) || new Date();
    addTask({
      id: crypto.randomUUID(),
      title,
      type: 'task',
      status: 'pending',
      categoryId: 'inbox',
      dueDate: targetDate.toISOString(),
      created_at: new Date().toISOString(),
    });
    setQuickTitle('');
    window.dispatchEvent(
      new CustomEvent('show-toast', { detail: `Recordatorio añadido para el ${selectedDateLabel}` })
    );
  };

  return (
    <div
      style={{
        height: '100%',
        overflowY: 'auto',
        padding: '20px 20px 88px',
        maxWidth: 960,
        margin: '0 auto',
        display: 'flex',
        flexDirection: 'column',
        gap: 20,
      }}
    >
      {/* Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 12,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div
            style={{
              width: 42,
              height: 42,
              borderRadius: '50%',
              background: '#5856D6',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 6px 16px rgba(88, 86, 214, 0.32)',
              flexShrink: 0,
            }}
          >
            <CalendarDays size={21} color="white" />
          </div>
          <div>
            <h1
              style={{
                margin: 0,
                fontSize: '1.65rem',
                fontWeight: 750,
                letterSpacing: '-0.02em',
                color: 'var(--text-primary)',
              }}
            >
              {monthTitle}
            </h1>
            <span style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', fontWeight: 500 }}>
              {monthPendingCount === 0
                ? 'Sin pendientes programados este mes'
                : `${monthPendingCount} ${monthPendingCount === 1 ? 'tarea pendiente' : 'tareas pendientes'} este mes`}
            </span>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            type="button"
            className="icon-btn"
            aria-label="Mes anterior"
            onClick={() =>
              setViewDate((d) => new Date(d.getFullYear(), d.getMonth() - 1, 1))
            }
          >
            <ChevronLeft size={18} />
          </button>
          <button
            type="button"
            onClick={() => {
              const now = new Date();
              setViewDate(new Date(now.getFullYear(), now.getMonth(), 1));
              setSelectedDateKey(getLocalDateKey(now));
            }}
            style={{
              padding: '8px 14px',
              borderRadius: 999,
              border: '1px solid var(--border-subtle)',
              background: 'var(--bg-elevated)',
              color: 'var(--accent-primary)',
              fontSize: '0.84rem',
              fontWeight: 650,
              cursor: 'pointer',
            }}
          >
            Hoy
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label="Mes siguiente"
            onClick={() =>
              setViewDate((d) => new Date(d.getFullYear(), d.getMonth() + 1, 1))
            }
          >
            <ChevronRight size={18} />
          </button>
        </div>
      </div>

      {/* Month Grid */}
      <div
        style={{
          background: 'var(--bg-elevated)',
          border: '1px solid var(--border-subtle)',
          borderRadius: 22,
          padding: 16,
          boxShadow: 'var(--shadow-sm)',
        }}
      >
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(7, minmax(0, 1fr))',
            gap: 4,
            marginBottom: 8,
          }}
        >
          {WEEKDAY_LABELS.map((day) => (
            <div
              key={day}
              style={{
                textAlign: 'center',
                fontSize: '0.74rem',
                fontWeight: 700,
                color: 'var(--text-tertiary)',
                padding: '4px 0',
              }}
            >
              {day}
            </div>
          ))}
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(7, minmax(0, 1fr))',
            gap: 6,
          }}
        >
          {calendarCells.map((cell) => {
            const dayTasks = tasksByDateKey.get(cell.dateKey) || [];
            const pendingTasks = dayTasks.filter((t) => !isTaskCompleted(t));
            const isToday = cell.dateKey === todayKey;
            const isSelected = cell.dateKey === selectedDateKey;

            return (
              <button
                key={cell.dateKey}
                type="button"
                onClick={() => {
                  setSelectedDateKey(cell.dateKey);
                  if (!cell.inCurrentMonth) {
                    setViewDate(new Date(cell.date.getFullYear(), cell.date.getMonth(), 1));
                  }
                }}
                style={{
                  minHeight: 64,
                  padding: '8px 6px',
                  borderRadius: 14,
                  border: isSelected
                    ? '1.5px solid var(--accent-primary)'
                    : isToday
                      ? '1px solid var(--border-focus)'
                      : '1px solid transparent',
                  background: isSelected
                    ? 'var(--accent-primary)'
                    : isToday
                      ? 'var(--accent-glow)'
                      : 'transparent',
                  color: isSelected
                    ? 'white'
                    : cell.inCurrentMonth
                      ? 'var(--text-primary)'
                      : 'var(--text-tertiary)',
                  opacity: cell.inCurrentMonth ? 1 : 0.48,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                }}
              >
                <span
                  style={{
                    fontSize: '0.9rem',
                    fontWeight: isToday || isSelected ? 750 : 600,
                  }}
                >
                  {cell.dayNumber}
                </span>

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 3,
                    minHeight: 10,
                  }}
                >
                  {pendingTasks.slice(0, 3).map((t) => {
                    const overdue = isOverdueLocal(t.dueDate);
                    const listInfo = t.categoryId ? listMap.get(t.categoryId) : undefined;
                    const dotColor = isSelected
                      ? 'rgba(255,255,255,0.92)'
                      : overdue
                        ? 'var(--accent-red)'
                        : listInfo?.color || 'var(--accent-primary)';
                    return (
                      <span
                        key={t.id}
                        style={{
                          width: 6,
                          height: 6,
                          borderRadius: '50%',
                          background: dotColor,
                        }}
                      />
                    );
                  })}
                  {pendingTasks.length > 3 && (
                    <span
                      style={{
                        fontSize: '0.62rem',
                        fontWeight: 700,
                        color: isSelected ? 'white' : 'var(--text-secondary)',
                      }}
                    >
                      +{pendingTasks.length - 3}
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Selected Day Agenda */}
      <div
        style={{
          background: 'var(--bg-elevated)',
          border: '1px solid var(--border-subtle)',
          borderRadius: 22,
          padding: 18,
          boxShadow: 'var(--shadow-sm)',
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h2
            style={{
              margin: 0,
              fontSize: '1.1rem',
              fontWeight: 700,
              color: 'var(--text-primary)',
            }}
          >
            {selectedDateLabel}
          </h2>
          <span className="stat-chip">
            {selectedTasks.length}{' '}
            {selectedTasks.length === 1 ? 'recordatorio' : 'recordatorios'}
          </span>
        </div>

        {/* Inline Quick Add for selected day */}
        <form onSubmit={handleQuickAdd} style={{ display: 'flex', gap: 8 }}>
          <input
            type="text"
            value={quickTitle}
            onChange={(e) => setQuickTitle(e.target.value)}
            placeholder="Añadir recordatorio para este día..."
            style={{
              flex: 1,
              minHeight: 42,
              padding: '8px 14px',
              borderRadius: 12,
              border: '1px solid var(--border-subtle)',
              background: 'var(--bg-base)',
              color: 'var(--text-primary)',
              fontSize: '0.92rem',
              outline: 'none',
            }}
          />
          <button
            type="submit"
            disabled={!quickTitle.trim()}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '8px 16px',
              borderRadius: 12,
              border: 'none',
              background: 'var(--accent-primary)',
              color: 'white',
              fontWeight: 650,
              fontSize: '0.88rem',
              cursor: quickTitle.trim() ? 'pointer' : 'not-allowed',
              opacity: quickTitle.trim() ? 1 : 0.45,
            }}
          >
            <Plus size={16} /> Añadir
          </button>
        </form>

        {selectedTasks.length === 0 ? (
          <div
            style={{
              padding: '22px 12px',
              textAlign: 'center',
              color: 'var(--text-tertiary)',
              fontSize: '0.9rem',
            }}
          >
            No hay recordatorios programados para este día.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {selectedTasks.map((t) => {
              const completed = isTaskCompleted(t);
              const listInfo = t.categoryId ? listMap.get(t.categoryId) : undefined;
              const prio = normalizePriority(t.priority);
              return (
                <div
                  key={t.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 12,
                    padding: '10px 12px',
                    borderRadius: 14,
                    background: 'var(--bg-base)',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  <button
                    type="button"
                    aria-label={completed ? 'Marcar como pendiente' : 'Completar tarea'}
                    onClick={() => toggleTask(t.id)}
                    style={{
                      width: 24,
                      height: 24,
                      borderRadius: '50%',
                      border: completed ? 'none' : '1.5px solid var(--border-color)',
                      background: completed ? 'var(--accent-primary)' : 'transparent',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                      flexShrink: 0,
                    }}
                  >
                    {completed && <Check size={14} color="white" strokeWidth={3} />}
                  </button>

                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: '0.95rem',
                        fontWeight: 550,
                        color: completed ? 'var(--text-tertiary)' : 'var(--text-primary)',
                        textDecoration: completed ? 'line-through' : 'none',
                        wordBreak: 'break-word',
                      }}
                    >
                      {t.title}
                    </div>
                    <div className="task-meta-pills">
                      {listInfo && (
                        <span className="task-meta-pill">
                          <span
                            style={{
                              width: 7,
                              height: 7,
                              borderRadius: '50%',
                              background: listInfo.color,
                            }}
                          />
                          {listInfo.name}
                        </span>
                      )}
                      {prio !== 'none' && (
                        <span className={`priority-badge ${prio}`}>
                          {prio === 'high' ? '!!!' : prio === 'medium' ? '!!' : '!'}
                        </span>
                      )}
                    </div>
                  </div>

                  {!completed && onOpenZenMode && (
                    <button
                      type="button"
                      className="icon-btn"
                      title="Modo Enfoque Zen"
                      onClick={() => onOpenZenMode(t.id)}
                    >
                      <Play size={15} fill="currentColor" />
                    </button>
                  )}

                  <button
                    type="button"
                    className="icon-btn"
                    title="Editar recordatorio"
                    onClick={() =>
                      window.dispatchEvent(new CustomEvent('open-task-drawer', { detail: t.id }))
                    }
                  >
                    <Edit3 size={15} />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
