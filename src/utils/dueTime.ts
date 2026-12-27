import type { TaskItem } from '../models/Task';

const CLOCK = /^\d{1,2}:\d{2}$/;

/** El día con la hora dicha («18:30»). Sin hora se guarda a mediodía: así ningún huso horario lo cambia de día. */
export function withTime(date: Date, time?: string): Date {
  const [hours, minutes] = time && CLOCK.test(time) ? time.split(':').map(Number) : [12, 0];
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), hours, minutes);
}

/** Los días que más se eligen: hoy, mañana y, si no son esos mismos, el sábado y el lunes que vienen. */
export function quickDays(now = new Date()): { label: string; day: Date }[] {
  const at = (days: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, 12);
  const until = (weekday: number) => (weekday - now.getDay() + 7) % 7;
  const days = [{ label: 'Hoy', day: at(0) }, { label: 'Mañana', day: at(1) }];
  if (until(6) > 1) days.push({ label: 'Sábado', day: at(until(6)) });
  if (until(1) > 1) days.push({ label: 'Lunes', day: at(until(1)) });
  return days;
}

/** Una hora sin día («a las 18»): la próxima vez que el reloj la marque. */
export function nextAt(time: string, now = new Date()): Date {
  const next = withTime(now, time);
  if (next <= now) next.setDate(next.getDate() + 1);
  return next;
}

/** Hora del primer aviso a hora fija («09:30»), o null. */
export function firstAlertTime(task: Partial<TaskItem>): string | null {
  const times = (task.alerts || [])
    .filter((a) => a?.type === 'at_time' && typeof a.time === 'string' && CLOCK.test(a.time))
    .map((a) => a.time!.padStart(5, '0'))
    .sort();
  return times[0] || null;
}

/** La hora de un recordatorio con fecha, o null si es para todo el día (mediodía o medianoche en punto, sin aviso). */
export function dueTime(task: Partial<TaskItem>): string | null {
  const alert = firstAlertTime(task);
  if (alert || !task.dueDate) return alert;
  const due = new Date(task.dueDate);
  const minutes = due.getHours() * 60 + due.getMinutes();
  if (Number.isNaN(minutes) || minutes === 0 || minutes === 720) return null;
  return `${String(due.getHours()).padStart(2, '0')}:${String(due.getMinutes()).padStart(2, '0')}`;
}
