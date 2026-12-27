import { useMemo, useState, type CSSProperties } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { BarChart3, Check, ChevronDown, ClipboardCheck, Copy, FileDown, Printer, Share } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { useNavigation } from '../../hooks/useNavigation';
import { HapticService } from '../../services/HapticService';
import { calculateGymExecutionStats } from '../../utils/gymStats';
import { MUSCLE_GROUP_LABELS } from '../../domain/listModules/gimnasioModule';
import { withoutUnusedRoutines } from '../../utils/gymExercises';
import {
  bestStreak, calculateCycleStreaks, calculateCyclesBreakdown, calculateListBreakdown, completionTimestamps, completionsByDay, currentStreak,
  generatePerformanceReportMarkdown, timeOfDayDistribution, totals, weeklySuccess, type CycleStatItem,
} from '../../utils/stats';
import { plural } from '../../utils/format';
import { getAutoListIcon } from '../../constants/icons';
import { WeeklyReviewModal } from '../review/WeeklyReviewModal';
import { ServicePage } from '../ui/ServicePage';
import { FormSheet } from '../ui/FormSheet';
import { FormGroup, LinkRow } from '../ui/FormRows';
import { Meter } from '../ui/Meter';
import { ListMark } from '../layout/sidebar/ListRow';
import { RoutineAnalytics } from './RoutineAnalytics';
import './Analytics.css';

interface AnalyticsViewProps {
  onBack?: () => void;
  onOpenTask?: (taskId: string) => void;
}

const MONTH = 30 * 24 * 60 * 60 * 1000;
const weekday = (ms: number) => {
  const label = new Date(ms).toLocaleDateString('es-ES', { weekday: 'short' }).replace('.', '');
  return label.charAt(0).toUpperCase() + label.slice(1);
};

/** Lo que falta para que acabe el período, solo cuando queda poco: la cuenta atrás de verdad importa al final. */
function closing(periodicity: CycleStatItem['periodicity'], now: Date): string | null {
  const left = periodicity === 'month' ? new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() - now.getDate()
    : periodicity === 'week' ? 7 - (now.getDay() || 7) : null;
  if (left === null || left > (periodicity === 'month' ? 5 : 2)) return null;
  return left === 0 ? 'Acaba hoy' : left === 1 ? 'Queda un día' : `Quedan ${left} días`;
}

/** Cómo va todo: la semana, las rutinas, el historial y dónde y cuándo se hacen las cosas. */
export function AnalyticsView({ onBack, onOpenTask }: AnalyticsViewProps) {
  const { reset } = useNavigation();
  const tasks = useAppStore((state) => state.tasks);
  const cycles = useAppStore((state) => state.cycles);
  const listSections = useAppStore((state) => state.listSections);
  const lists = useAppStore((state) => state.lists);
  const customExercises = useAppStore((state) => state.customExercises);
  const [sheet, setSheet] = useState<'review' | 'export' | null>(null);
  /** La frecuencia desplegada, con lo que falta y lo que ya está. */
  const [open, setOpen] = useState<string | null>(null);

  const taskList = useMemo(() => Object.values(tasks), [tasks]);
  const gym = useMemo(() => calculateGymExecutionStats(taskList, lists, customExercises || []), [taskList, lists, customExercises]);
  const data = useMemo(() => {
    const since = Date.now() - MONTH;
    // Las rutinas de gimnasio que no están en uso no se le deben a nadie.
    const owed = withoutUnusedRoutines(taskList, lists, listSections);
    const byList = new Map<string, number>();
    for (const task of taskList) {
      if (task.deleted_at || task.categoryId === 'primeros_pasos') continue;
      const count = completionTimestamps(task).filter((at) => at >= since).length;
      if (count) byList.set(task.categoryId || 'inbox', (byList.get(task.categoryId || 'inbox') ?? 0) + count);
    }
    return {
      streak: currentStreak(taskList),
      best: bestStreak(taskList),
      week: weeklySuccess(taskList),
      days: completionsByDay(taskList),
      sum: totals(taskList),
      time: timeOfDayDistribution(taskList),
      routines: calculateCyclesBreakdown(owed, cycles, listSections, lists),
      streaks: calculateCycleStreaks(owed, cycles, listSections, lists),
      byList: [...byList].sort((a, b) => b[1] - a[1]).slice(0, 6),
    };
  }, [taskList, cycles, listSections, lists]);

  const { days, streak, best, week, sum, time, routines, streaks, byList } = data;
  const doneThisWeek = days.reduce((total, day) => total + day.count, 0);
  const busiest = Math.max(1, ...days.map((day) => day.count));
  const parts = [{ label: 'Por la mañana', count: time.morning }, { label: 'Por la tarde', count: time.afternoon }, { label: 'Por la noche', count: time.night }];
  const timed = time.morning + time.afternoon + time.night;
  const inUse = [routines.daily, routines.weekly, routines.monthly, routines.yearly].filter((item) => item.total > 0);
  /** Lo que se hizo en vez de lo que tocaba. */
  const swapped = new Map(gym.recentSubstitutions.map((change) => [change.performedExercise, change.plannedExercise]));
  const listName = (id?: string) => lists.find((l) => l.id === id)?.name ?? 'Bandeja de entrada';

  return (
    <ServicePage
      title="Estadísticas" icon={BarChart3} tint="#af52de" className="stats-page" onBack={() => (onBack ? onBack() : reset('HOME'))}
      actions={(
        <button type="button" className="bar-btn" aria-label="Exportar" title="Exportar" onClick={() => { HapticService.selection(); setSheet('export'); }}>
          <Share size={19} strokeWidth={2.1} aria-hidden="true" />
        </button>
      )}
      controls={(
        <button type="button" className="routine-chip" onClick={() => { HapticService.selection(); setSheet('review'); }}>
          <ClipboardCheck size={16} strokeWidth={2.2} aria-hidden="true" /> Revisión semanal
        </button>
      )}
    >
      <section className="form-group week-card" aria-label="Últimos 7 días">
        <p className="week-card-head">
          <strong>{doneThisWeek}</strong> {doneThisWeek === 1 ? 'hecho' : 'hechos'} en 7 días
          {week.missed > 0 && <span>{plural(week.missed, 'vencido')}</span>}
        </p>
        {doneThisWeek === 0 ? <p className="week-card-empty">Lo que vayas marcando aparecerá aquí, día a día.</p> : (
          <div className="week-plot" role="img" aria-label={days.map((day) => `${weekday(day.day)}: ${plural(day.count, 'hecho')}`).join(', ')}>
            {days.map((day, i) => (
              <div key={day.day} className="week-day" data-today={i === days.length - 1 || undefined}>
                <span className="week-track">
                  <span className="week-count">{day.count || ''}</span>
                  <span className="week-bar" style={{ '--share': day.count / busiest, '--i': i } as CSSProperties} data-empty={!day.count || undefined} />
                </span>
                <span className="week-name">{weekday(day.day)}</span>
              </div>
            ))}
          </div>
        )}
        <div className="stat-grid">
          <div><strong>{plural(streak, 'día')}</strong><span>de racha</span></div>
          <div><strong>{plural(best, 'día')}</strong><span>tu mejor racha</span></div>
          <div><strong>{sum.completed.toLocaleString('es-ES')}</strong><span>en total</span></div>
        </div>
      </section>

      {inUse.length > 0 && (
        <FormGroup title="Rutinas">
          {inUse.map((item) => {
            const isOpen = open === item.cycleId;
            const allDone = item.completed === item.total;
            const kept = item.periodicity === 'week' ? streaks.weeklyStreak : item.periodicity === 'month' ? streaks.monthlyStreak : 0;
            const sub = [
              item.pending > 0 && closing(item.periodicity, new Date()),
              kept > 1 && `${kept} ${item.periodicity === 'week' ? 'semanas seguidas' : 'meses seguidos'} al día`,
              (item.skipped ?? 0) > 0 && plural(item.skipped as number, 'omitida'),
            ].filter(Boolean).join(' · ');
            return (
              <div key={item.cycleId} className="routine-block">
                <button type="button" className="form-row is-stack progress-row" aria-expanded={isOpen} onClick={() => { HapticService.selection(); setOpen(isOpen ? null : item.cycleId); }}>
                  <span className="form-row-line">
                    <span className="form-row-text"><span className="form-row-title">{item.cycleName}</span>{sub && <span className="form-row-sub">{sub}</span>}</span>
                    <span className="form-row-value">{allDone ? 'Al día' : `${item.completed} de ${item.total}`}</span>
                    <ChevronDown size={17} className="routine-block-chevron" data-open={isOpen || undefined} aria-hidden="true" />
                  </span>
                  <Meter share={item.completed / item.total} color={item.color} />
                </button>
                <AnimatePresence initial={false}>
                  {isOpen && (
                    <motion.ul
                      className="routine-block-list" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.24, ease: [0.25, 0.8, 0.25, 1] }}
                    >
                      {[...item.pendingTasks.map((task) => ({ task, done: false })), ...item.completedTasks.map((task) => ({ task, done: true }))].map(({ task, done }) => (
                        <li key={task.id}>
                          <button type="button" disabled={!onOpenTask} onClick={() => onOpenTask?.(task.id)}>
                            <span className="routine-mark" data-done={done || undefined}>{done && <Check size={11} strokeWidth={3.6} aria-hidden="true" />}</span>
                            <span>{task.title}<span className="sr-only">{done ? ', hecho' : ', pendiente'}</span></span>
                            <small>{listName(task.categoryId)}</small>
                          </button>
                        </li>
                      ))}
                    </motion.ul>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
        </FormGroup>
      )}

      <RoutineAnalytics onOpenTask={onOpenTask} />

      {byList.length > 0 && (
        <FormGroup title="Dónde" note="Lo hecho en los últimos 30 días.">
          {byList.map(([id, count]) => {
            const list = lists.find((l) => l.id === id);
            return (
              <div key={id} className="form-row bar-row">
                <ListMark icon={getAutoListIcon(list?.icon ?? 'inbox', list?.name ?? 'Bandeja de entrada')} color={list?.color ?? '#0a84ff'} />
                <span className="form-row-text"><span className="form-row-title">{listName(id)}</span><Meter share={count / byList[0][1]} color={list?.color} /></span>
                <span className="form-row-value">{count}</span>
              </div>
            );
          })}
        </FormGroup>
      )}

      {timed > 0 && (
        <FormGroup title="Cuándo">
          {parts.map(({ label, count }) => (
            <div key={label} className="form-row bar-row">
              <span className="form-row-text"><span className="form-row-title">{label}</span><Meter share={count / timed} /></span>
              <span className="form-row-value">{Math.round((count / timed) * 100)} %</span>
            </div>
          ))}
        </FormGroup>
      )}

      {gym.totalExecutions > 0 && (
        <div data-testid="gym-real-stats-section">
          <FormGroup title="Gimnasio" note={[plural(gym.totalExecutions, 'ejercicio'), plural(gym.totalSets, 'serie'), gym.totalSubstitutions > 0 && plural(gym.totalSubstitutions, 'cambio')].filter(Boolean).join(', ') + '.'}>
            {gym.byExercise.slice(0, 8).map((exercise) => (
              <div key={exercise.exerciseName} className="form-row" data-testid="gym-stat-exercise-row">
                <span className="form-row-text">
                  <span className="form-row-title">{exercise.exerciseName}</span>
                  <span className="form-row-sub">{[MUSCLE_GROUP_LABELS[exercise.muscleGroup] || exercise.muscleGroup, swapped.get(exercise.exerciseName)].filter(Boolean).join(', en lugar de ')}</span>
                </span>
                <span className="form-row-value">{plural(exercise.setsCompleted, 'serie')}</span>
              </div>
            ))}
          </FormGroup>
        </div>
      )}

      <WeeklyReviewModal isOpen={sheet === 'review'} onClose={() => setSheet(null)} />
      <AnimatePresence>
        {sheet === 'export' && (
          <ExportSheet
            key="exportar" onClose={() => setSheet(null)}
            report={() => generatePerformanceReportMarkdown({
              streak, best, weekRate: week.rate, cyclesBreakdown: routines, cycleStreaks: streaks, timeDist: time, listBreakdown: calculateListBreakdown(taskList, lists),
            })}
          />
        )}
      </AnimatePresence>
    </ServicePage>
  );
}

function ExportSheet({ report, onClose }: { report: () => string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(report());
      HapticService.notification('success');
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      window.dispatchEvent(new CustomEvent('show-toast', { detail: 'No se ha podido copiar. Prueba a descargarlo.' }));
    }
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([report()], { type: 'text/markdown;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `estadisticas-${new Date().toISOString().slice(0, 10)}.md`;
    link.click();
    URL.revokeObjectURL(url);
    HapticService.impact('medium');
  };
  return (
    <FormSheet title="Exportar" onClose={onClose} onConfirm={onClose} confirmLabel="Listo" cancelLabel={null}>
      <FormGroup note="Un resumen en texto con tus rachas, tus rutinas y tus listas.">
        <LinkRow icon={copied ? <Check /> : <Copy />} iconColor={copied ? 'var(--green)' : undefined} title={copied ? 'Copiado' : 'Copiar'} onClick={() => { void copy(); }} />
        <LinkRow icon={<FileDown />} title="Descargar" onClick={download} />
        <LinkRow icon={<Printer />} title="Imprimir o guardar en PDF" onClick={() => { onClose(); setTimeout(() => window.print(), 320); }} />
      </FormGroup>
    </FormSheet>
  );
}
