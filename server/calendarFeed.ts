// Calendario al que se suscriben Apple, Google u Outlook: así avisa el propio teléfono, aunque la app esté cerrada.
// Solo sale lo que lleva `calendarSync` y fecha. El enlace es la llave: quien lo tenga puede leerlo.
import crypto from 'node:crypto';
import { zonedParts } from './notifications.js';

/** Un mes, una semana, 2 días, 1 día y 12 horas antes (en minutos). */
export const STAGGERED_ALERTS = [43_200, 10_080, 2880, 1440, 720];
/** Lo que es para todo el día avisa como si fuera a las 9, no a medianoche. */
const MORNING = 9 * 60;

export interface FeedTask { id: string; payload: any }

/** ¿Sale en el calendario? Se ha pedido, tiene fecha y sigue pendiente. */
export const isCalendarTask = (task: any): boolean =>
  task?.calendarSync === true && !task.deleted_at && task.status !== 'completed' && Number.isFinite(Date.parse(task.dueDate));

const escape = (text: unknown) => String(text ?? '').replace(/[\\;,]/g, '\\$&').replace(/\r\n?|\n/g, '\\n');
const stamp = (date: Date) => date.toISOString().replace(/[-:]|\.\d{3}/g, '');

/** Líneas de 75 octetos como mucho (RFC 5545), sin partir una letra por la mitad. */
function fold(line: string): string {
  const bytes = Buffer.from(line);
  const parts: string[] = [];
  for (let start = 0; start < bytes.length;) {
    let end = Math.min(start + (parts.length ? 74 : 75), bytes.length);
    while ((bytes[end] & 0xc0) === 0x80) end--;
    parts.push(bytes.toString('utf8', start, end));
    start = end;
  }
  return parts.join('\r\n ');
}

function event({ id, payload: task }: FeedTask, timeZone: string, now: Date): string[] {
  const due = new Date(task.dueDate);
  const { hh, mm, dateKey } = zonedParts(due, timeZone);
  const minute = hh * 60 + mm;
  const alerts: any[] = Array.isArray(task.alerts) ? task.alerts : [];
  const times = alerts.filter((a) => a?.type === 'at_time' && /^\d{1,2}:\d{2}$/.test(a.time)).map((a) => a.time.split(':').map(Number));
  // Sin hora, la app guarda el día a las 12 en punto (o a medianoche, en los más antiguos).
  const allDay = !times.length && (minute === 0 || minute === 720);
  const before = alerts.filter((a) => a?.type === 'before' && a.offsetMinutes > 0).map((a) => Math.round(a.offsetMinutes));
  const onTime = times.length ? times.map(([h, m]) => minute - h * 60 - m) : [0];
  const title = escape(task.title || 'Recordatorio');
  return [
    'BEGIN:VEVENT',
    `UID:${escape(id)}@recordatorios`,
    `DTSTAMP:${stamp(now)}`,
    ...(allDay ? [`DTSTART;VALUE=DATE:${dateKey.replaceAll('-', '')}`] : [`DTSTART:${stamp(due)}`, 'DURATION:PT30M']),
    'TRANSP:TRANSPARENT',
    `SUMMARY:${title}`,
    ...(task.description ? [`DESCRIPTION:${escape(task.description)}`] : []),
    ...(task.priority === 'high' ? ['PRIORITY:1'] : []),
    ...[...new Set([...(before.length ? before : STAGGERED_ALERTS), ...onTime])].flatMap((minutes) => {
      const lead = minutes - (allDay ? MORNING : 0);
      return ['BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${title}`, `TRIGGER:${lead > 0 ? '-' : ''}PT${Math.abs(lead)}M`, 'END:VALARM'];
    }),
    'END:VEVENT',
  ];
}

export const buildCalendarFeed = (tasks: FeedTask[], timeZone: string, now = new Date()): string => [
  'BEGIN:VCALENDAR',
  'VERSION:2.0',
  'PRODID:-//Recordatorios//Calendario//ES',
  'METHOD:PUBLISH',
  'X-WR-CALNAME:Recordatorios',
  'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
  'X-PUBLISHED-TTL:PT1H',
  ...tasks.filter((task) => isCalendarTask(task.payload)).flatMap((task) => event(task, timeZone, now)),
  'END:VCALENDAR',
  '',
].map(fold).join('\r\n');

// Un calendario no manda la sesión, así que la dirección va firmada con el secreto del servidor. No se guarda nada:
// cambiar JWT_SECRET anula todos los enlaces.
const sign = (userId: string, secret: string) => crypto.createHmac('sha256', secret).update(`calendar-feed:${userId}`).digest();

export const calendarFeedToken = (userId: string, secret: string): string =>
  `${Buffer.from(userId).toString('base64url')}.${sign(userId, secret).toString('base64url')}`;

export function userIdFromCalendarFeedToken(token: string, secret: string): string | null {
  const [id, signature] = token.split('.').map((part) => Buffer.from(part, 'base64url'));
  if (!id?.length || !signature) return null;
  const userId = id.toString();
  const expected = sign(userId, secret);
  return signature.length === expected.length && crypto.timingSafeEqual(signature, expected) ? userId : null;
}
