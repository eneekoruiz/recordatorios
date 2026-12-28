import { isGymList } from '../../utils/specialLists';
import { useEffect, useMemo, useRef, useState } from 'react';
import type React from 'react';
import { motion } from 'framer-motion';
import { ChevronLeft, ChevronRight, Repeat } from 'lucide-react';
import { ListMark } from '../layout/sidebar/ListRow';
import { TaskCheck } from '../tasks/card/TaskCheck';
import { FormGroup, SelectRow } from '../ui/FormRows';
import { getAutoListIcon } from '../../constants/icons';
import { getGymDayForDate } from '../../utils/weeklyPlan';
import { getTrainingDayPlan } from '../../utils/trainingDays';
import { useAppStore } from '../../store/useAppStore';
import { useCalendarStore } from '../../store/useCalendarStore';
import { buildCalendar, dayKey, monthWeeks, parseDayKey } from '../../utils/calendar';
import type { CalendarDay, CalendarItem, CalendarRound } from '../../utils/calendar';
import type { PeriodicityType } from '../../../shared/periodicity.js';
import type { TaskItem } from '../../models/Task';
import { FREQUENCY_RESERVED_COLORS } from '../../constants/colors';
import { WEEKDAY_NAMES } from '../../utils/routineDay';
import { capitalize, plural } from '../../utils/format';
import { isCompletedInCurrentPeriod } from '../../services/TaskService';
import { HapticService } from '../../services/HapticService';
import { loadMoodEntries, type MoodEntry } from '../mood/moodStorage';
import './CalendarView.css';

interface CalendarViewProps {
  onSelectView: (view: string) => void;
  onEditTask: (taskId: string) => void;
}

const WEEKDAY_LETTERS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
const WEEKDAY_SHORT = ['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'];
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];
const MOOD_FACES = ['', '😞', '😕', '😐', '😊', '😄'];
const ROUND_LABEL: Record<PeriodicityType, string> = { year: 'Anuales', month: 'Mensuales', week: 'Semanales', day: 'Diarias' };
const ROUND_VIEW: Record<PeriodicityType, string> = { year: 'cycle_year', month: 'cycle_month', week: 'cycle_week', day: 'cycle_day' };
const MAX_CHIPS = 3;
const DEFAULT_COLOR = '#007aff';
const OVERDUE_COLOR = '#ff3b30';

const monthName = (date: Date) => capitalize(date.toLocaleDateString('es-ES', { month: 'long' }));

function roundRule(periodicity: PeriodicityType, weeklyDay: number): string {
  const weekday = WEEKDAY_NAMES[weeklyDay];
  if (periodicity === 'day') return 'Cada día';
  if (periodicity === 'week') return `Cada ${weekday}`;
  if (periodicity === 'month') return `Primer ${weekday} del mes`;
  return `Primer ${weekday} de enero`;
}

function agendaTitle(date: Date, today: Date): { title: string; subtitle: string } {
  const days = Math.round((date.getTime() - today.getTime()) / 86_400_000);
  const sameYear = date.getFullYear() === today.getFullYear();
  const long = date.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', ...(sameYear ? {} : { year: 'numeric' }) });
  const relative = days === 0 ? 'Hoy' : days === 1 ? 'Mañana' : days === -1 ? 'Ayer' : null;
  if (relative) return { title: relative, subtitle: capitalize(long) };
  const [weekday, ...rest] = long.split(', ');
  return { title: capitalize(weekday), subtitle: rest.join(', ') };
}

export function CalendarView({ onSelectView, onEditTask }: CalendarViewProps) {
  const tasks = useAppStore((s) => s.tasks);
  const lists = useAppStore((s) => s.lists);
  const listSections = useAppStore((s) => s.listSections);
  const cycles = useAppStore((s) => s.cycles);
  const toggleTask = useAppStore((s) => s.toggleTask);
  const weeklyDay = useAppStore((s) => s.weeklyTasksDay);
  const setWeeklyTasksDay = useAppStore((s) => s.setWeeklyTasksDay);
  const selectedKey = useCalendarStore((s) => s.selectedDay);
  const setSelectedDay = useCalendarStore((s) => s.setSelectedDay);

  // «Hoy» se recalcula si la app sigue abierta al cambiar de día.
  const [todayKey, setTodayKey] = useState(() => dayKey(new Date()));
  useEffect(() => {
    const tick = () => setTodayKey(dayKey(new Date()));
    const timer = window.setInterval(tick, 60_000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);
  const today = useMemo(() => parseDayKey(todayKey), [todayKey]);

  // Al salir se olvida el día elegido: el calendario siempre abre en hoy.
  useEffect(() => () => setSelectedDay(null), [setSelectedDay]);

  const selected = selectedKey ? parseDayKey(selectedKey) : today;
  const currentSelectedKey = dayKey(selected);
  const [visible, setVisible] = useState(() => ({ year: selected.getFullYear(), month: selected.getMonth() }));
  const [direction, setDirection] = useState(0);
  const [moodEntries, setMoodEntries] = useState<Record<string, MoodEntry>>(() => loadMoodEntries());

  useEffect(() => {
    const handleSaved = () => setMoodEntries(loadMoodEntries());
    window.addEventListener('mood-entry-saved', handleSaved);
    return () => window.removeEventListener('mood-entry-saved', handleSaved);
  }, []);

  const weeks = useMemo(() => monthWeeks(visible.year, visible.month), [visible.year, visible.month]);
  const calendar = useMemo(() => {
    const first = weeks[0][0];
    const last = weeks[weeks.length - 1][6];
    // `today` cambia al pasar la medianoche: con él cambian las rondas y los vencidos.
    return buildCalendar(Object.values(tasks), { from: first, to: last, now: today, weeklyDay, lists, sections: listSections, cycles });
  }, [tasks, lists, listSections, cycles, weeklyDay, weeks, today]);

  const listColor = (task: TaskItem) => lists.find((l) => l.id === task.categoryId)?.color || DEFAULT_COLOR;
  const listName = (task: TaskItem) => lists.find((l) => l.id === task.categoryId)?.name || 'Recordatorios';

  const gymList = lists.find((l) => isGymList(l.id, l));
  const gymSections = listSections.filter((s) => s.listId === gymList?.id);
  const gymToday = useMemo(() => {
    const plan = getTrainingDayPlan(gymList?.id, listSections, Object.values(tasks), undefined, undefined, gymList?.activeRoutineSplit || undefined);
    return plan && { sectionId: plan.currentId, doneToday: plan.status[plan.currentId] === 'done_today' };
  }, [gymList?.id, gymList?.activeRoutineSplit, listSections, tasks, today]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Qué toca en el gimnasio ese día, si hay lista de gimnasio. */
  const gymPlan = (date: Date) => (gymList ? getGymDayForDate(date, gymList.activeRoutineSplit || 'torso_pierna_4d', gymSections, Object.values(tasks), gymToday) : null);

  const select = (date: Date) => {
    if (date.getFullYear() !== visible.year || date.getMonth() !== visible.month) {
      const forward = date > new Date(visible.year, visible.month, 1);
      setDirection(forward ? 1 : -1);
      setVisible({ year: date.getFullYear(), month: date.getMonth() });
    }
    const key = dayKey(date);
    setSelectedDay(key === todayKey ? null : key);
  };

  const showMonth = (offset: number) => {
    HapticService.selection();
    const target = new Date(visible.year, visible.month + offset, 1);
    const isCurrentMonth = target.getFullYear() === today.getFullYear() && target.getMonth() === today.getMonth();
    setDirection(offset);
    setVisible({ year: target.getFullYear(), month: target.getMonth() });
    setSelectedDay(isCurrentMonth ? null : dayKey(target));
  };

  const goToday = () => {
    HapticService.selection();
    select(today);
  };

  const gridRef = useRef<HTMLDivElement>(null);
  const focusPending = useRef(false);
  useEffect(() => {
    if (!focusPending.current) return;
    focusPending.current = false;
    gridRef.current?.querySelector<HTMLButtonElement>(`[data-day="${currentSelectedKey}"]`)?.focus();
  }, [currentSelectedKey, visible]);

  const onGridKeyDown = (event: React.KeyboardEvent) => {
    const moves: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    let next: Date | null = null;
    if (event.key in moves) next = new Date(selected.getFullYear(), selected.getMonth(), selected.getDate() + moves[event.key]);
    else if (event.key === 'PageUp') next = new Date(selected.getFullYear(), selected.getMonth() - 1, 1);
    else if (event.key === 'PageDown') next = new Date(selected.getFullYear(), selected.getMonth() + 1, 1);
    else if (event.key === 'Home') next = new Date(selected.getFullYear(), selected.getMonth(), selected.getDate() - ((selected.getDay() + 6) % 7));
    else if (event.key === 'End') next = new Date(selected.getFullYear(), selected.getMonth(), selected.getDate() + (6 - ((selected.getDay() + 6) % 7)));
    if (!next) return;
    event.preventDefault();
    focusPending.current = true;
    select(next);
  };

  // Deslizar el mes con el dedo, como en Calendario.
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const onPointerDown = (event: React.PointerEvent) => {
    swipe.current = event.pointerType === 'touch' ? { x: event.clientX, y: event.clientY } : null;
  };
  const onPointerUp = (event: React.PointerEvent) => {
    const start = swipe.current;
    swipe.current = null;
    if (!start) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.abs(dx) > 56 && Math.abs(dx) > Math.abs(dy) * 1.5) showMonth(dx < 0 ? 1 : -1);
  };

  const selectedDay: CalendarDay = calendar.get(currentSelectedKey) || { items: [], rounds: [] };
  const isPastDay = selected < today;
  const { title, subtitle } = agendaTitle(selected, today);
  const isShowingToday = currentSelectedKey === todayKey && visible.year === today.getFullYear() && visible.month === today.getMonth();
  const monthLabel = `${monthName(new Date(visible.year, visible.month, 1))} de ${visible.year}`;

  const dayLabel = (date: Date, info: CalendarDay | undefined) => {
    const base = capitalize(date.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' }));
    const parts: string[] = [];
    const plan = gymPlan(date);
    if (plan && !plan.isRest) parts.push(`gimnasio, ${plan.title}`);
    const pending = info?.items.filter((i) => !i.done).length || 0;
    if (pending) parts.push(pending === 1 ? '1 recordatorio' : `${pending} recordatorios`);
    const rounds = (info?.rounds || []).filter((r) => r.periodicity !== 'day').map((r) => ROUND_LABEL[r.periodicity].toLowerCase());
    if (rounds.length) parts.push(`tocan las ${rounds.join(' y las ')}`);
    return parts.length ? `${base}: ${parts.join(', ')}` : base;
  };

  /** Un punto por cada cosa distinta que hay ese día, con el color de su lista: lo vencido, primero. */
  const markers = (info: CalendarDay | undefined, date: Date): string[] => {
    const pending = (info?.items ?? []).filter((item) => !item.done);
    const round = info?.rounds.find((r) => r.periodicity !== 'day');
    const plan = gymPlan(date);
    return [...new Set([
      ...pending.filter((item) => item.overdue).map(() => OVERDUE_COLOR),
      ...pending.filter((item) => !item.overdue).map((item) => listColor(item.task)),
      ...(round ? [FREQUENCY_RESERVED_COLORS[round.periodicity]] : []),
      ...(plan && !plan.isRest ? [gymList!.color || DEFAULT_COLOR] : []),
    ])].slice(0, 3);
  };
  type Chip = { key: string; label: string; color: string; done?: boolean };
  const chips = (info: CalendarDay | undefined, date?: Date): { shown: Chip[]; more: number } => {
    const all: Chip[] = [];
    if (info) {
      all.push(
        ...info.rounds.filter((r) => r.periodicity !== 'day').map((r) => ({ key: r.periodicity, label: ROUND_LABEL[r.periodicity], color: FREQUENCY_RESERVED_COLORS[r.periodicity] })),
        ...info.items.map((i) => ({ key: i.key, label: i.task.title || 'Recordatorio', color: i.overdue ? OVERDUE_COLOR : listColor(i.task), done: i.done }))
      );
    }
    const plan = date ? gymPlan(date) : null;
    if (plan && !plan.isRest) all.push({ key: `gym-${dayKey(date!)}`, label: plan.title.replace(/^Tren (?=\S)/, ''), color: gymList!.color || DEFAULT_COLOR });
    return { shown: all.slice(0, MAX_CHIPS), more: Math.max(0, all.length - MAX_CHIPS) };
  };
  const renderRound = (round: CalendarRound) => (
    <button key={round.periodicity} type="button" className="form-row cal-row" onClick={() => onSelectView(ROUND_VIEW[round.periodicity])}>
      <span className="form-row-icon cal-mark" style={{ color: FREQUENCY_RESERVED_COLORS[round.periodicity] }} aria-hidden="true"><Repeat strokeWidth={2.2} /></span>
      <span className="form-row-text">
        <span className="form-row-title">{ROUND_LABEL[round.periodicity]}</span>
        <span className="form-row-sub">{roundRule(round.periodicity, weeklyDay)}</span>
      </span>
      <span className="form-row-value" aria-label={`${round.pending} pendientes`}>{round.pending}</span>
      <ChevronRight size={17} className="form-row-chevron" aria-hidden="true" />
    </button>
  );

  const renderItem = (item: CalendarItem) => {
    const { task, done, overdue } = item;
    const about = [item.kind === 'renewal' && 'Renovación prevista', overdue && 'Vencido', listName(task), item.time].filter(Boolean).join(' · ');
    return (
      <div key={item.key} className="form-row cal-item" data-done={done || undefined} data-overdue={overdue || undefined} style={{ '--tint': listColor(task) } as React.CSSProperties}>
        {item.kind === 'renewal'
          ? <span className="form-row-icon cal-mark" style={{ color: listColor(task) }} aria-hidden="true"><Repeat strokeWidth={2.2} /></span>
          : <TaskCheck state={done ? 'done' : 'todo'} label={done ? `Marcar «${task.title}» como pendiente` : `Completar «${task.title}»`} onPress={() => { HapticService.selection(); toggleTask(task.id); }} />}
        <button type="button" className="manage-open" onClick={() => onEditTask(task.id)}>
          <span className="form-row-title">{task.title || 'Recordatorio'}</span>
          <span className="form-row-sub">{about}</span>
        </button>
      </div>
    );
  };

  const plan = gymPlan(selected);
  const renderGym = () => {
    if (!plan || !gymList) return null;
    const exercises = Object.values(tasks).filter((t) => !t.deleted_at && plan.sectionId && t.sectionId === plan.sectionId && !t.isRest && !t.id.startsWith('task_gym_rest_'));
    const done = exercises.filter((t) => isCompletedInCurrentPeriod(t, cycles, listSections, lists, selected)).length;
    const about = plan.isRest ? 'Hoy no toca entrenar' : done ? `${done} de ${plural(exercises.length, 'ejercicio')}` : plan.meta || plural(exercises.length, 'ejercicio');
    return (
      <button type="button" className="form-row cal-row" data-testid="cal-weekly-plan" onClick={() => { HapticService.selection(); onSelectView(gymList.id); }}>
        <ListMark icon={getAutoListIcon(gymList.icon, gymList.name)} color={gymList.color} small />
        <span className="form-row-text">
          <span className="form-row-title">{plan.isRest ? 'Descanso' : plan.title}</span>
          <span className="form-row-sub">{plan.isRest && currentSelectedKey !== todayKey ? 'No toca entrenar' : about}</span>
        </span>
        <ChevronRight size={17} className="form-row-chevron" aria-hidden="true" />
      </button>
    );
  };
  const mood = moodEntries[currentSelectedKey];
  const rounds = isPastDay ? [] : selectedDay.rounds;
  const isEmpty = !rounds.length && !selectedDay.items.length && !plan;

  return (
    <div className="cal"><div className="cal-layout">
      <section className="form-group cal-month" aria-label="Calendario">
        <header className="cal-head">
          <h2 className="cal-title" aria-live="polite">
            <strong>{monthName(new Date(visible.year, visible.month, 1))}</strong> {visible.year}
          </h2>
          <button type="button" className="form-chip cal-today-btn" onClick={goToday} disabled={isShowingToday}>Hoy</button>
          <button type="button" className="cal-nav-btn" onClick={() => showMonth(-1)} aria-label="Mes anterior"><ChevronLeft size={22} strokeWidth={2.2} /></button>
          <button type="button" className="cal-nav-btn" onClick={() => showMonth(1)} aria-label="Mes siguiente"><ChevronRight size={22} strokeWidth={2.2} /></button>
        </header>

        <div className="cal-weekdays" aria-hidden="true">
          {WEEKDAY_LETTERS.map((letter, i) => (
            <span key={letter + i} className={i >= 5 ? 'is-weekend' : undefined}>
              <span className="cal-wd-letter">{letter}</span>
              <span className="cal-wd-short">{WEEKDAY_SHORT[i]}</span>
            </span>
          ))}
        </div>

        <motion.div
          key={`${visible.year}-${visible.month}`}
          ref={gridRef}
          className="cal-grid"
          role="group"
          aria-label={monthLabel}
          initial={direction ? { opacity: 0, x: direction * 28 } : false}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
          onKeyDown={onGridKeyDown}
          onPointerDown={onPointerDown}
          onPointerUp={onPointerUp}
          onPointerCancel={() => { swipe.current = null; }}
        >
          {weeks.flat().map((date) => {
            const key = dayKey(date);
            const info = calendar.get(key);
            const isSelected = key === currentSelectedKey;
            const isToday = key === todayKey;
            const { shown, more } = chips(info, date);
            const className = [
              'cal-day',
              date.getMonth() !== visible.month && 'is-outside',
              isToday && 'is-today',
              isSelected && 'is-selected',
              WEEK_ORDER.indexOf(date.getDay()) >= 5 && 'is-weekend',
            ].filter(Boolean).join(' ');
            return (
              <button
                key={key}
                type="button"
                data-day={key}
                className={className}
                aria-pressed={isSelected}
                aria-current={isToday ? 'date' : undefined}
                aria-label={dayLabel(date, info)}
                tabIndex={isSelected ? 0 : -1}
                onClick={() => { HapticService.selection(); select(date); }}
              >
                <span className="cal-num">{date.getDate()}</span>
                <span className="cal-dots" aria-hidden="true">
                  {markers(info, date).map((color) => <span key={color} style={{ '--dot': color } as React.CSSProperties} />)}
                </span>
                <span className="cal-chips" aria-hidden="true">
                  {shown.map((chip) => (
                    <span key={chip.key} className={`cal-chip${chip.done ? ' is-done' : ''}`} style={{ '--chip-color': chip.color } as React.CSSProperties}>{chip.label}</span>
                  ))}
                  {more > 0 && <span className="cal-chip-more">{more} más</span>}
                </span>
              </button>
            );
          })}
        </motion.div>
      </section>

      <section className="cal-agenda form-stack" aria-label={`${title}, ${subtitle}`}>
        <div>
          <header className="cal-agenda-head" aria-live="polite">
            <h3>{title}</h3>
            <p>{subtitle}</p>
          </header>
          <div className="form-group">
            {isEmpty && <p className="form-row cal-empty">{isPastDay ? 'Nada ese día' : 'Nada previsto. Escribe abajo para añadir algo a este día.'}</p>}
            {selectedDay.items.map(renderItem)}
            {renderGym()}
            {rounds.map(renderRound)}
            {mood && (
              <div className="form-row">
                <span className="form-row-icon cal-mood" aria-hidden="true">{MOOD_FACES[mood.score]}</span>
                <span className="form-row-text">
                  <span className="form-row-title">{mood.label}</span>
                  {mood.factors?.length > 0 && <span className="form-row-sub">{mood.factors.join(' · ')}</span>}
                </span>
                <span className="form-row-value">{new Date(mood.loggedAt).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}</span>
              </div>
            )}
          </div>
        </div>
        <FormGroup note={`Las mensuales tocan el primer ${WEEKDAY_NAMES[weeklyDay]} de cada mes y las anuales, el primero de enero.`}>
          <SelectRow title="Día de las semanales" value={weeklyDay} onChange={setWeeklyTasksDay} options={WEEK_ORDER.map((day) => ({ value: day, label: capitalize(WEEKDAY_NAMES[day]) }))} />
        </FormGroup>
      </section>
    </div></div>
  );
}
