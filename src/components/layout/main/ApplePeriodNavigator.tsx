import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { useTemporalNavigationStore, type TemporalGranularity } from '../../../store/useTemporalNavigationStore';
import { useAppStore } from '../../../store/useAppStore';
import { getStartOfWeek } from '../../../services/TaskService';
import { HapticService } from '../../../services/HapticService';
import type { PeriodicityType } from '../../../utils/sectionRoutine';
import { AppleSegmentedControl } from '../../ui/AppleSegmentedControl';
import { MenuSurface } from '../../ui/MenuSurface';

const MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const short = (index: number) => MONTHS[index].slice(0, 3);
const DAYS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const GRANULARITIES: { value: TemporalGranularity; label: string; testId: string }[] = [
  { value: 'day', label: 'Día', testId: 'apple-granularity-day' },
  { value: 'week', label: 'Semana', testId: 'apple-granularity-week' },
  { value: 'month', label: 'Mes', testId: 'apple-granularity-month' },
  { value: 'year', label: 'Año', testId: 'apple-granularity-year' },
];
const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** «21–27 dic», o «28 dic – 3 ene» si cambia de mes. */
function weekRange(start: Date): string {
  const end = new Date(start);
  end.setDate(start.getDate() + 6);
  return start.getMonth() === end.getMonth()
    ? `${start.getDate()}–${end.getDate()} ${short(end.getMonth()).toLowerCase()}`
    : `${start.getDate()} ${short(start.getMonth()).toLowerCase()} – ${end.getDate()} ${short(end.getMonth()).toLowerCase()}`;
}

/** «‹ Hoy, 27 dic ›»: moverse a otro día, semana, mes o año de una vista de frecuencia. */
export function ApplePeriodNavigator({ defaultPeriodicity = 'month', isMobile = false }: { defaultPeriodicity?: PeriodicityType | null; isMobile?: boolean }) {
  const { temporalDate, granularity, setTemporalDate, setGranularity, resetToNow, stepPeriod, isCurrentRealTime } = useTemporalNavigationStore();
  const weekStartsOn = useAppStore((state) => state.weeklyTasksDay ?? 1);
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  // Cada vista empieza en su propia medida: Semanal por semanas, Anual por años…
  useEffect(() => {
    if (!defaultPeriodicity) return;
    setGranularity(defaultPeriodicity === 'year' || defaultPeriodicity === 'week' || defaultPeriodicity === 'day' ? defaultPeriodicity : 'month');
  }, [defaultPeriodicity, setGranularity]);

  const by: TemporalGranularity = granularity || (defaultPeriodicity as TemporalGranularity) || 'month';
  const active = useMemo(() => (temporalDate ? new Date(temporalDate) : new Date()), [temporalDate]);
  const isNow = isCurrentRealTime(by);
  const now = new Date();

  const label = by === 'year' ? `${active.getFullYear()}`
    : by === 'month' ? (active.getFullYear() === now.getFullYear() ? MONTHS[active.getMonth()] : `${MONTHS[active.getMonth()]} ${active.getFullYear()}`)
      : by === 'week' ? weekRange(getStartOfWeek(active, weekStartsOn))
        : `${isNow ? 'Hoy' : DAYS[active.getDay()]}, ${active.getDate()} ${short(active.getMonth()).toLowerCase()}${active.getFullYear() === now.getFullYear() ? '' : ` ${active.getFullYear()}`}`;

  const go = (date: Date) => { HapticService.selection(); setTemporalDate(date); };
  const step = (direction: -1 | 1) => { HapticService.selection(); stepPeriod(direction, by); };
  const reset = () => { HapticService.notification('success'); resetToNow(); setOpen(false); };
  const shifted = (days: number, from = active) => { const d = new Date(from); d.setDate(d.getDate() + days); return d; };
  const yearShift = (years: number) => { const d = new Date(active); d.setFullYear(d.getFullYear() + years); return d; };

  return (
    <>
      <div className="period-nav" data-testid="apple-period-navigator" data-past={!isNow || undefined}>
        <button type="button" className="period-step" data-testid="apple-period-prev-btn" onClick={() => step(-1)} aria-label="Período anterior" title="Período anterior">
          <ChevronLeft size={18} strokeWidth={2.3} aria-hidden="true" />
        </button>
        <button ref={triggerRef} type="button" className="period-label" data-testid="apple-period-trigger-btn" aria-haspopup="dialog" aria-expanded={open} onClick={() => { HapticService.selection(); setOpen(!open); }} title="Ir a otra fecha" aria-label={`${label}. Ir a otra fecha`}>
          {label}
          <ChevronDown size={14} strokeWidth={2.5} aria-hidden="true" />
        </button>
        <button type="button" className="period-step" data-testid="apple-period-next-btn" onClick={() => step(1)} aria-label="Período siguiente" title="Período siguiente">
          <ChevronRight size={18} strokeWidth={2.3} aria-hidden="true" />
        </button>
      </div>
      {!isNow && (
        <button type="button" className="routine-chip is-on" data-testid="apple-period-reset-quick-btn" onClick={reset}>Volver a hoy</button>
      )}

      <MenuSurface open={open} onClose={() => setOpen(false)} label="Ir a otra fecha" asSheet={isMobile} anchorRef={triggerRef} width={332} className="period-picker" testId="apple-period-picker-popover">
        <AppleSegmentedControl<TemporalGranularity> fullWidth ariaLabel="Moverse por" options={GRANULARITIES} value={by} onChange={setGranularity} />

        {by === 'year' && (
          <div className="period-grid" data-cols="3">
            {[-3, -2, -1, 0, 1, 2].map((offset) => {
              const year = now.getFullYear() + offset;
              return (
                <button key={year} type="button" data-testid={`apple-year-btn-${year}`} aria-pressed={year === active.getFullYear()} data-now={offset === 0 || undefined} onClick={() => go(yearShift(year - active.getFullYear()))}>{year}</button>
              );
            })}
          </div>
        )}

        {by === 'month' && (
          <>
            <div className="period-year">
              <button type="button" className="period-step" aria-label="Año anterior" onClick={() => go(yearShift(-1))}><ChevronLeft size={18} strokeWidth={2.3} /></button>
              <strong>{active.getFullYear()}</strong>
              <button type="button" className="period-step" aria-label="Año siguiente" onClick={() => go(yearShift(1))}><ChevronRight size={18} strokeWidth={2.3} /></button>
            </div>
            <div className="period-grid" data-cols="4">
              {MONTHS.map((name, index) => (
                <button
                  key={name} type="button" data-testid={`apple-month-btn-${index}`} aria-label={name}
                  aria-pressed={index === active.getMonth()} data-now={(index === now.getMonth() && active.getFullYear() === now.getFullYear()) || undefined}
                  onClick={() => go(new Date(active.getFullYear(), index, 1))}
                >
                  {short(index)}
                </button>
              ))}
            </div>
          </>
        )}

        {by === 'week' && (
          <div className="period-rows">
            {[-2, -1, 0, 1, 2].map((offset) => {
              const start = getStartOfWeek(shifted(offset * 7), weekStartsOn);
              const current = sameDay(start, getStartOfWeek(now, weekStartsOn));
              return (
                <button key={offset} type="button" aria-pressed={offset === 0} onClick={() => go(shifted(offset * 7))}>
                  <span>{weekRange(start)}</span>
                  {current && <span>Esta semana</span>}
                </button>
              );
            })}
          </div>
        )}

        {by === 'day' && (
          <>
            <div className="period-grid" data-cols="3">
              {[-1, 0, 1].map((offset) => (
                <button key={offset} type="button" aria-pressed={sameDay(active, shifted(offset, now))} onClick={() => (offset === 0 ? resetToNow() : go(shifted(offset, now)))}>
                  {offset === -1 ? 'Ayer' : offset === 0 ? 'Hoy' : 'Mañana'}
                </button>
              ))}
            </div>
            <label className="period-date">
              <span>Otro día</span>
              <input
                type="date" data-testid="apple-period-date-input" value={isoDay(active)}
                onChange={(e) => {
                  if (!e.target.value) return;
                  const [y, m, d] = e.target.value.split('-').map(Number);
                  go(new Date(y, m - 1, d));
                }}
              />
            </label>
          </>
        )}

        <div className="period-foot">
          {isNow ? <span /> : <button type="button" onClick={reset}>Volver a hoy</button>}
          <button type="button" className="is-primary" onClick={() => setOpen(false)}>Listo</button>
        </div>
      </MenuSurface>
    </>
  );
}
