import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronsUpDown, Flame } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { useNavigation } from '../../hooks/useNavigation';
import { calculateRoutinePeriod, getRoutinePeriods, type RoutineFrequency, type RoutineGroup } from '../../utils/routineAnalytics';
import { calculateSectionStreaks } from '../../utils/streaks';
import { withoutUnusedRoutines } from '../../utils/gymExercises';
import { plural } from '../../utils/format';
import { getAutoListIcon } from '../../constants/icons';
import { AppleSegmentedControl } from '../ui/AppleSegmentedControl';
import { LinkRow } from '../ui/FormRows';
import { ListMark } from '../layout/sidebar/ListRow';
import './RoutineAnalytics.css';

const frequencies: { value: RoutineFrequency; label: string; testId: string }[] = [
  { value: 'day', label: 'Día', testId: 'routine-frequency-day' }, { value: 'week', label: 'Semana', testId: 'routine-frequency-week' },
  { value: 'month', label: 'Mes', testId: 'routine-frequency-month' }, { value: 'year', label: 'Año', testId: 'routine-frequency-year' },
];
const statusLabels = { completed: 'Hecha', skipped: 'Omitida', pending: 'Pendiente', missed: 'Sin marcar', unknown: 'Sin datos' };
const dateValue = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
/** Solo lo que hay: «1 hecha · 3 pendientes», sin ceros. */
const countsText = (value: { completed: number; skipped: number; missed: number; pending: number; unknown: number }) => [
  value.completed && plural(value.completed, 'hecha'), value.skipped && plural(value.skipped, 'omitida'), value.missed && `${value.missed} sin marcar`,
  value.pending && plural(value.pending, 'pendiente'), value.unknown && `${value.unknown} sin datos`,
].filter(Boolean).join(' · ') || 'Nada';

export function RoutineAnalytics({ onOpenTask }: { onOpenTask?: (taskId: string) => void }) {
  const focus = useNavigation(state => state.routineAnalyticsFocus);
  const setFocus = useNavigation(state => state.setRoutineAnalyticsFocus);
  const allTasks = useAppStore(state => state.tasks);
  const cycles = useAppStore(state => state.cycles);
  const sections = useAppStore(state => state.listSections);
  const lists = useAppStore(state => state.lists);
  // Las rutinas de gimnasio que no están en uso no cuentan: nadie las tiene pendientes.
  const tasks = useMemo(() => withoutUnusedRoutines(Object.values(allTasks), lists, sections), [allTasks, lists, sections]);
  const [frequency, setFrequency] = useState<RoutineFrequency>(focus?.frequency ?? 'week');
  const [reference, setReference] = useState(() => focus?.reference ?? dateValue(new Date()));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [groupFilter, setGroupFilter] = useState(focus?.groupId ?? 'all');
  const [announcement, setAnnouncement] = useState('');
  const [now, setNow] = useState(() => new Date());
  const panelRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!focus) return;
    const { frequency: f, reference: r, groupId: g } = focus;
    queueMicrotask(() => {
      setFrequency(f);
      setReference(r);
      setGroupFilter(g);
      setSelectedId(null);
      setFocus(null);
      panelRef.current?.scrollIntoView({ block: 'start' });
    });
  }, [focus, setFocus]);
  useEffect(() => {
    const refresh = () => setNow(new Date());
    const timer = window.setInterval(refresh, 60_000);
    document.addEventListener('visibilitychange', refresh);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', refresh); };
  }, []);
  const anchor = useMemo(() => new Date(`${reference}T12:00:00`), [reference]);
  const periods = useMemo(() => getRoutinePeriods(frequency, anchor), [frequency, anchor]);
  const history = useMemo(() => periods.map(period => ({
    ...period,
    summary: calculateRoutinePeriod(tasks, frequency, period.start, cycles, sections, lists, now),
  })), [tasks, frequency, periods, cycles, sections, lists, now]);
  const allGroups = useMemo(() => {
    const groups = new Map<string, RoutineGroup>();
    for (const period of history) for (const group of period.summary.groups) groups.set(group.id, group);
    // Keep a chosen section selectable when it has no tasks in another frequency.
    for (const item of frequencies) {
      for (const group of calculateRoutinePeriod(tasks, item.value, now, cycles, sections, lists, now).groups) groups.set(group.id, group);
    }
    return [...groups.values()].sort((a, b) => `${a.listName} ${a.name}`.localeCompare(`${b.listName} ${b.name}`, 'es'));
  }, [history, tasks, cycles, sections, lists, now]);
  // Rachas vivas por sección y frecuencia (2 periodos o más). Se calculan sobre «ahora», no sobre la
  // fecha de referencia del historial.
  const streaks = useMemo(() => calculateSectionStreaks(tasks, cycles, sections, lists, now), [tasks, cycles, sections, lists, now]);
  const selected = history.find(period => period.id === selectedId)
    ?? history.find(period => anchor >= period.start && anchor < period.end) ?? history[history.length - 1];
  const visibleGroups = (selected?.summary.groups ?? []).filter(group => groupFilter === 'all' || group.id === groupFilter);

  const changeReference = (value: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(new Date(`${value}T12:00:00`).getTime())) return;
    setReference(value);
    setSelectedId(null);
    setAnnouncement('');
  };
  const moveReference = (direction: number) => {
    const next = new Date(anchor);
    if (frequency === 'day') { next.setDate(1); next.setMonth(next.getMonth() + direction); }
    else if (frequency === 'week') next.setDate(next.getDate() + direction * 7);
    else { next.setDate(1); next.setFullYear(next.getFullYear() + direction); }
    changeReference(dateValue(next));
  };
  const updateSection = (groupId: string, restore: boolean) => {
    if (!selected || selected.start > new Date()) return;
    // Re-read live data: repeated clicks cannot add duplicate omissions or touch
    // another section, frequency, or period while React catches up.
    const state = useAppStore.getState();
    const group = calculateRoutinePeriod(Object.values(state.tasks), frequency, selected.start, state.cycles, state.listSections, state.lists)
      .groups.find(item => item.id === groupId);
    if (!group) return;
    const affected = group.tasks.filter(item => restore ? item.status === 'skipped' : item.status === 'pending' || item.status === 'missed');
    const now = new Date();
    const timestamp = now >= selected.start && now < selected.end ? now : new Date(selected.start.getTime() + 12 * 60 * 60 * 1000);
    for (const { task } of affected) state.skipTask(task.id, restore, timestamp);
    setAnnouncement(`${group.listName} · ${group.name}: ${affected.length} ${restore ? 'omisiones restauradas' : 'tareas omitidas'} en ${selected.label}.`);
  };

  const isNow = anchor.toDateString() === now.toDateString();
  return (
    <section ref={panelRef} className="routine-analytics form-stack" data-testid="routine-analytics" aria-labelledby="routine-history-title">
      {streaks.length > 0 && (
        <section className="form-section" aria-labelledby="routine-streaks-title">
          <h4 id="routine-streaks-title" className="form-group-label">Rachas</h4>
          <div className="form-group">
            {streaks.slice(0, 5).map(streak => (
              <button key={streak.id} type="button" className="form-row" data-testid="routine-streak"
                aria-label={`${streak.label}: ${streak.count} ${streak.unit} seguidas. Ver su historial`}
                onClick={() => {
                  setFrequency(streak.frequency);
                  setGroupFilter(JSON.stringify([streak.listId, streak.sectionId || null]));
                  setReference(dateValue(new Date()));
                  setSelectedId(null);
                }}>
                <span className="form-row-text">{streak.label}</span>
                <span className="form-row-value routine-streak"><Flame size={15} aria-hidden="true" />{streak.count} {streak.unit}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      <section className="form-section">
        <h4 id="routine-history-title" className="form-group-label">
          Historial
          {!isNow && <button type="button" onClick={() => changeReference(dateValue(new Date()))}>Hoy</button>}
        </h4>
        <div className="form-group routine-card">
          <AppleSegmentedControl fullWidth ariaLabel="Frecuencia de las rutinas" options={frequencies} value={frequency}
            onChange={value => { setFrequency(value); setSelectedId(null); setAnnouncement(''); }} />
          <div className="routine-tools">
            <div className="period-nav">
              <button type="button" className="period-step" aria-label="Período anterior" onClick={() => moveReference(-1)}><ChevronLeft size={18} strokeWidth={2.3} aria-hidden="true" /></button>
              <input type="date" aria-label="Ir a una fecha" data-testid="routine-reference" value={reference} onChange={event => changeReference(event.target.value)} />
              <button type="button" className="period-step" aria-label="Período siguiente" onClick={() => moveReference(1)}><ChevronRight size={18} strokeWidth={2.3} aria-hidden="true" /></button>
            </div>
            <label className="routine-filter">
              <select aria-label="Lista y sección" data-testid="routine-section-filter" value={groupFilter} onChange={event => setGroupFilter(event.target.value)}>
                <option value="all">Todas las listas</option>
                {allGroups.map(group => <option key={group.id} value={group.id}>{group.listName} · {group.name}</option>)}
              </select>
              <ChevronsUpDown size={15} aria-hidden="true" />
            </label>
          </div>

          <div className={`routine-periods routine-periods--${frequency}`} role="group" aria-label="Historial por período">
            {frequency === 'day' && <>{['L', 'M', 'X', 'J', 'V', 'S', 'D'].map((day, index) => <span key={index} className="routine-weekday" aria-hidden="true">{day}</span>)}
              {Array.from({ length: (periods[0].start.getDay() + 6) % 7 }, (_, index) => <span key={`spacer-${index}`} aria-hidden="true" />)}</>}
            {history.map((period, index) => {
              const groups = period.summary.groups.filter(group => groupFilter === 'all' || group.id === groupFilter);
              const counts = groups.reduce((sum, group) => ({ total: sum.total + group.total, completed: sum.completed + group.completed, skipped: sum.skipped + group.skipped,
                missed: sum.missed + group.missed,
                pending: sum.pending + group.pending, unknown: sum.unknown + group.unknown }), { total: 0, completed: 0, skipped: 0, missed: 0, pending: 0, unknown: 0 });
              const label = frequency === 'day' ? String(period.start.getDate())
                // Semanas: el mes solo cuando cambia («31 ago · 7 sept · 14 · 21»), si no las etiquetas se pisan.
                : frequency === 'week' ? (index === 0 || history[index - 1].start.getMonth() !== period.start.getMonth()
                  ? period.start.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }).replace('.', '')
                  : String(period.start.getDate()))
                  : frequency === 'month' ? period.start.toLocaleDateString('es-ES', { month: 'short' }).replace('.', '')
                    : String(period.start.getFullYear());
              // Una barra por período con los cuatro estados por separado (hechas, omitidas, sin
              // marcar, pendientes): de un vistazo se ve qué fue decisión y qué quedó sin hacer.
              const segments = (['completed', 'skipped', 'missed', 'pending'] as const).filter(key => counts[key] > 0);
              const known = counts.total - counts.unknown;
              return <button type="button" key={period.id} data-testid="routine-period" data-period-start={dateValue(period.start)}
                aria-pressed={selected?.id === period.id} aria-label={`${period.label}: ${counts.total ? countsText(counts) : 'sin rutinas'}`}
                onClick={() => { setSelectedId(period.id); setAnnouncement(''); }}>
                {frequency !== 'day' && <span className="routine-period-value">{known > 0 ? `${counts.completed}/${known}` : '–'}</span>}
                <span className="routine-bar" aria-hidden="true">
                  {known > 0 && segments.map(key => <span key={key} className={`routine-bar-seg routine-bar-seg--${key}`} style={{ flexGrow: counts[key] }} />)}
                </span>
                <span className="routine-period-label">{label}</span>
              </button>;
            })}
          </div>
          <ul className="routine-legend" aria-label="Leyenda">
            <li><span className="routine-bar-seg--completed" />Hechas</li>
            <li><span className="routine-bar-seg--skipped" />Omitidas</li>
            <li><span className="routine-bar-seg--missed" />Sin marcar</li>
            <li><span className="routine-bar-seg--pending" />Pendientes</li>
          </ul>
        </div>
      </section>

      <section className="form-section">
        <h4 className="form-group-label">{selected?.label}</h4>
        {!visibleGroups.length ? <p className="form-group-footer">No hay rutinas en este período.</p> : (
          <div className="form-group">
            {visibleGroups.map(group => {
              const list = lists.find(item => item.id === group.listId);
              const suggestion = group.tasks.filter(item => item.status === 'pending')
                .sort((a, b) => (a.task.duration || Infinity) - (b.task.duration || Infinity))[0]?.task;
              return <details className="routine-group" key={group.id} data-testid="routine-group" data-list-id={group.listId} data-section-id={group.sectionId ?? ''}>
                <summary className="form-row">
                  <ListMark icon={getAutoListIcon(list?.icon ?? 'inbox', group.listName)} color={list?.color ?? '#0a84ff'} />
                  <span className="form-row-text">
                    <span className="form-row-title">{group.sectionId ? group.name : group.listName}</span>
                    <span className="form-row-sub" data-testid="routine-group-summary">{group.sectionId ? `${group.listName} · ` : ''}{countsText(group)}</span>
                  </span>
                  <ChevronDown size={17} className="routine-block-chevron" aria-hidden="true" />
                </summary>
                <div className="routine-group-body">
                  <ul>{group.tasks.map(({ task, status }) => <li key={task.id} data-testid="routine-task" data-task-id={task.id} data-status={status} data-automatic={status === 'missed'}>
                    <span>{task.title}</span><span className={`routine-status routine-status--${status}`}>{statusLabels[status]}</span>
                  </li>)}</ul>
                  {suggestion && onOpenTask && <LinkRow title={`Empieza por «${suggestion.title}»`} sub={suggestion.duration ? `Es lo más corto: ${suggestion.duration} min` : undefined} onClick={() => onOpenTask(suggestion.id)} />}
                  {(group.pending + group.missed > 0 || group.skipped > 0) && <div className="routine-group-actions">
                    {group.pending + group.missed > 0 && <button type="button" className="form-chip" onClick={() => updateSection(group.id, false)}>Omitir sección</button>}
                    {group.skipped > 0 && <button type="button" className="form-chip" onClick={() => updateSection(group.id, true)}>Restaurar omitidas</button>}
                    <p>Solo en este período. Lo hecho se conserva.</p>
                  </div>}
                </div>
              </details>;
            })}
          </div>
        )}
      </section>
      <p className="sr-only" role="status" aria-live="polite">{announcement}</p>
    </section>
  );
}
