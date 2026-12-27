import { getStartOfWeek } from '../services/TaskService';

export const MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
export const shortMonth = (index: number) => MONTHS[index].slice(0, 3);

/** «21–27 dic», o «28 dic – 3 ene» si cambia de mes. */
export function weekRange(start: Date): string {
  const end = new Date(start);
  end.setDate(start.getDate() + 6);
  return start.getMonth() === end.getMonth()
    ? `${start.getDate()}–${end.getDate()} ${shortMonth(end.getMonth()).toLowerCase()}`
    : `${start.getDate()} ${shortMonth(start.getMonth()).toLowerCase()} – ${end.getDate()} ${shortMonth(end.getMonth()).toLowerCase()}`;
}

/** El período de una frecuencia que contiene una fecha: «28 dic – 3 ene», «Diciembre», «2026». */
export function periodOf(cycleId: string, date: Date, weekStartsOn = 1): string {
  if (cycleId === 'cycle_year') return String(date.getFullYear());
  if (cycleId === 'cycle_month') return `${MONTHS[date.getMonth()]}${date.getFullYear() === new Date().getFullYear() ? '' : ` ${date.getFullYear()}`}`;
  if (cycleId === 'cycle_week') return weekRange(getStartOfWeek(date, weekStartsOn));
  return date.toDateString() === new Date().toDateString() ? 'Hoy' : `${date.getDate()} ${shortMonth(date.getMonth()).toLowerCase()}`;
}
