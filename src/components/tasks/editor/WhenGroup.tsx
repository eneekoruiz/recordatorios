import { useState } from 'react';
import { Bell, CalendarDays, CalendarPlus, CalendarRange, Clock, Plus, Repeat, Sun, X } from 'lucide-react';
import { useAppStore } from '../../../store/useAppStore';
import { getAccountSettings } from '../../../utils/accountSettings';
import { quickDays, withTime } from '../../../utils/dueTime';
import { formatRelativeDay } from '../../../utils/format';
import { dateInputValue, parseDateInputValue } from '../../../utils/inputGuards';
import { formatDuration } from '../../../utils/taskDuration';
import { alertAt, alertBefore, clockTimes, type TaskForm } from '../../../utils/taskForm';
import { Chips, ChipsRow, FormGroup, LinkRow, SelectRow, StepperRow, SwitchRow, type Choice } from '../../ui/FormRows';

const MOMENTS = [{ value: 'morning', label: 'Mañana' }, { value: 'afternoon', label: 'Tarde' }, { value: 'night', label: 'Noche' }] as const;
const EVERY = [2, 3, 5, 15];
const DAY = 1440;
const HEADS_UP = [{ value: 30, label: '30 min' }, { value: 60, label: '1 hora' }, { value: DAY, label: '1 día' }, { value: 3 * DAY, label: '3 días' }, { value: 15 * DAY, label: '15 días' }, { value: 30 * DAY, label: '1 mes' }];

const shortDay = (day: Date) => day.toLocaleDateString('es-ES', { day: 'numeric', month: 'short', ...(day.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) });

/** Qué día, a qué hora, con cuánta antelación avisa y cada cuánto se repite. */
export function WhenGroup({ form, set, postponed = 0 }: { form: TaskForm; set: (patch: Partial<TaskForm>) => void; postponed?: number }) {
  const cycles = useAppStore((state) => state.cycles);
  // Solo se ofrece con el calendario ya suscrito: aquí, o en otro dispositivo desde el que se haya mandado algo.
  const [linked] = useState(() => Boolean(getAccountSettings(useAppStore.getState().userId, 'calendar', { linked: false }).linked));
  const calendar = useAppStore((state) => linked || Object.values(state.tasks).some((task) => task.calendarSync));
  const [customDays, setCustomDays] = useState<number | null>(null);
  const [headsUpOpen, setHeadsUpOpen] = useState(false);
  const { dueDate, alerts } = form;
  const days: Choice<string>[] = quickDays().map(({ label, day }) => ({ value: dateInputValue(day), label }));
  const times = clockTimes(alerts);
  const before = alerts.filter((a) => a.type === 'before');

  const setDay = (day: Date) => set({ dueDate: withTime(day) });
  const addTime = () => {
    const last = times.at(-1)?.time;
    const soon = !dueDate || dueDate.toDateString() === new Date().toDateString();
    const hour = last ? Number(last.split(':')[0]) + 1 : soon ? new Date().getHours() + 1 : 9;
    // Sin día y sin repetirse a diario, una hora sola no avisaría nunca.
    set({ alerts: [...alerts, alertAt(`${String(hour % 24).padStart(2, '0')}:00`)], ...(dueDate || form.cycleId ? null : { dueDate: withTime(new Date()) }) });
  };

  const repeats: Choice<string>[] = [
    { value: '', label: 'Nunca' }, { value: 'cycle_day', label: 'Cada día' }, { value: 'cycle_week', label: 'Cada semana' }, { value: 'cycle_month', label: 'Cada mes' }, { value: 'cycle_year', label: 'Cada año' },
    ...EVERY.map((n) => ({ value: `cycle_cada_${n}_dias`, label: `Cada ${n} días` })),
  ];
  cycles.forEach((c) => { if (!c.deleted_at && !repeats.some((o) => o.value === c.id)) repeats.push({ value: c.id, label: c.name }); });
  repeats.push({ value: 'otro', label: 'Otros días…' });

  const repeat = (id: string) => {
    if (id === 'otro') { setCustomDays(4); return; }
    setCustomDays(null);
    set({ cycleId: id || undefined });
  };
  const repeatEvery = (days: number) => {
    setCustomDays(days);
    set({ cycleId: `cycle_cada_${days}_dias` });
  };
  const headsUp = HEADS_UP.filter((o) => o.value >= DAY || times.length > 0);
  before.forEach((a) => { if (a.offsetMinutes && !headsUp.some((o) => o.value === a.offsetMinutes)) headsUp.push({ value: a.offsetMinutes, label: a.label?.replace(/ antes$/, '') ?? formatDuration(a.offsetMinutes) }); });

  return (
    <FormGroup title="Cuándo" note={postponed > 3 ? `La has dejado para otro día ${postponed} veces. Igual ayuda partirla en pasos más pequeños.` : undefined}>
      <SwitchRow
        id="campo-date" icon={<CalendarDays />} iconColor="var(--red)" title="Fecha" sub={dueDate && formatRelativeDay(dueDate)}
        checked={Boolean(dueDate)} onChange={(on) => set(on ? { dueDate: withTime(new Date()) } : { dueDate: undefined, alerts: alerts.filter((a) => a.type !== 'before') })}
      />
      {dueDate && (
        <div className="form-row is-stack is-detail">
          <Chips label="Día" options={days} selected={[dateInputValue(dueDate)]} onToggle={(day) => setDay(parseDateInputValue(day)!)}>
            <label className="form-chip is-picker" data-on={!days.some((d) => d.value === dateInputValue(dueDate)) || undefined}>
              <CalendarRange size={16} aria-hidden="true" />{days.some((d) => d.value === dateInputValue(dueDate)) ? 'Otro día' : shortDay(dueDate)}
              <input
                type="date" id="drawer-date-input" value={dateInputValue(dueDate)} aria-label="Fecha del recordatorio"
                // Al teclear, el valor llega vacío o a medias: se conserva la fecha anterior.
                onChange={(e) => { const day = parseDateInputValue(e.target.value); if (day) setDay(day); }}
              />
            </label>
          </Chips>
        </div>
      )}
      <SwitchRow
        icon={<Clock />} iconColor="var(--accent)" title="Hora" sub={times.map((a) => a.time).join(' y ') || undefined}
        checked={times.length > 0} onChange={(on) => (on ? addTime() : set({ alerts: alerts.filter((a) => a.type !== 'at_time') }))}
      />
      {times.length > 0 && (
        <div className="form-row is-stack is-detail">
          <div className="form-times">
            {times.map((alert) => (
              <span key={alert.id}>
                <input type="time" value={alert.time} aria-label="Hora del aviso" onChange={(e) => e.target.value && set({ alerts: alerts.map((a) => (a.id === alert.id ? { ...a, time: e.target.value } : a)) })} />
                {times.length > 1 && <button type="button" aria-label={`Quitar las ${alert.time}`} onClick={() => set({ alerts: alerts.filter((a) => a.id !== alert.id) })}><X size={15} strokeWidth={2.4} /></button>}
              </span>
            ))}
            <button type="button" className="form-chip" onClick={addTime}><Plus size={15} strokeWidth={2.4} aria-hidden="true" />Otra hora</button>
          </div>
        </div>
      )}
      {!times.length && <ChipsRow id="campo-timeOfDay" icon={<Sun />} iconColor="var(--orange)" title="Momento del día" options={MOMENTS} value={form.timeOfDay} onChange={(timeOfDay) => set({ timeOfDay })} />}
      {dueDate && (
        <LinkRow icon={<Bell />} iconColor="var(--purple)" title="Avisar antes" open={headsUpOpen} onClick={() => setHeadsUpOpen(!headsUpOpen)} value={headsUp.filter((o) => before.some((a) => a.offsetMinutes === o.value)).map((o) => o.label).join(' y ') || 'No'} />
      )}
      {dueDate && headsUpOpen && (
        <div className="form-row is-stack is-detail">
          <Chips
            label="Avisar antes" options={headsUp} selected={before.map((a) => a.offsetMinutes)}
            onToggle={(minutes, on) => set({ alerts: on ? [...alerts, alertBefore(minutes, `${headsUp.find((o) => o.value === minutes)!.label} antes`)] : alerts.filter((a) => a.type !== 'before' || a.offsetMinutes !== minutes) })}
          />
        </div>
      )}
      {dueDate && calendar && (
        <SwitchRow
          id="campo-calendar" icon={<CalendarPlus />} iconColor="var(--red)" title="También en mi calendario"
          sub={form.calendarSync ? (before.length ? 'Con los avisos de arriba' : 'Avisa 1 mes, 1 semana, 2 días, 1 día y 12 horas antes') : undefined}
          checked={form.calendarSync} onChange={(calendarSync) => set({ calendarSync })}
        />
      )}
      <SelectRow id="campo-frequency" icon={<Repeat />} iconColor="var(--green)" title="Repetir" value={customDays ? 'otro' : form.cycleId ?? ''} options={customDays ? repeats.map((o) => (o.value === 'otro' ? { ...o, label: `Cada ${customDays} días` } : o)) : repeats} onChange={repeat} />
      {customDays !== null && <StepperRow title="Cada cuántos días" value={customDays} min={2} max={365} onChange={repeatEvery} />}
    </FormGroup>
  );
}
