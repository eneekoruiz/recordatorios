// Feed ICS (iCalendar) de tareas con fecha: la PWA sigue siendo la fuente de
// verdad y el calendario del sistema (Apple/Google) da el aviso sólido con
// VALARM escalonados. Suscripción de solo lectura: Apple Calendar y Google
// Calendar la refrescan solos; no hay API pública de Apple Reminders para una
// PWA, así que esa sincronización va aparte (ver docs/calendario-apple.md).
//
// Opt-in por tarea: solo entra si payload.calendarSync === true. Si la tarea
// trae alerts propias se usan esas; si no, avisos escalonados por defecto
// (28 días, 7 días, 2 días, 1 día y 12 h antes, los que queden por delante).
import crypto from 'node:crypto';

export const DEFAULT_ALERT_OFFSETS_MINUTES = [40320, 10080, 2880, 1440, 720];

const esc = (s: unknown) =>
  String(s ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');

// RFC 5545: líneas de máximo 75 octetos, continuación con un espacio.
function fold(line: string): string {
  const bytes = Buffer.from(line, 'utf8');
  if (bytes.length <= 75) return line;
  const parts: string[] = [];
  let start = 0;
  let limit = 75;
  while (start < bytes.length) {
    let end = Math.min(start + limit, bytes.length);
    while (end > start && (bytes[end] & 0xc0) === 0x80) end--; // no partir UTF-8
    parts.push((parts.length ? ' ' : '') + bytes.subarray(start, end).toString('utf8'));
    start = end;
    limit = 74;
  }
  return parts.join('\r\n');
}

const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

export interface FeedTask {
  id: string;
  updatedAt?: Date | string;
  payload: any;
}

/** ¿Debe esta tarea salir en el calendario? Opt-in explícito y con fecha. */
export function isCalendarTask(payload: any): boolean {
  return Boolean(
    payload &&
      payload.calendarSync === true &&
      payload.dueDate &&
      !Number.isNaN(Date.parse(payload.dueDate)) &&
      payload.status !== 'completed',
  );
}

function alertOffsets(payload: any, due: Date, now: Date): number[] {
  const own = Array.isArray(payload.alerts)
    ? payload.alerts
        .map((a: any) => (a?.type === 'before' ? Number(a.offsetMinutes) : a?.type === 'at_time' ? 0 : NaN))
        .filter((n: number) => Number.isFinite(n) && n >= 0)
    : [];
  const offsets = own.length ? own : DEFAULT_ALERT_OFFSETS_MINUTES;
  // Solo avisos que aún quedan por delante: un VALARM en el pasado no avisa.
  return [...new Set<number>(offsets)].filter((m: number) => due.getTime() - m * 60000 > now.getTime());
}

export function buildCalendarFeed(tasks: FeedTask[], now = new Date()): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Recordatorios de Eneko//Calendario//ES',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Recordatorios',
    'X-PUBLISHED-TTL:PT1H',
  ];
  for (const task of tasks) {
    const p = task.payload;
    if (!isCalendarTask(p)) continue;
    const due = new Date(p.dueDate);
    const end = new Date(due.getTime() + 60 * 60000);
    lines.push(
      'BEGIN:VEVENT',
      `UID:${esc(task.id)}@recordatorios`,
      `DTSTAMP:${stamp(now)}`,
      `DTSTART:${stamp(due)}`,
      `DTEND:${stamp(end)}`,
      `SUMMARY:${esc(p.title || 'Recordatorio')}`,
    );
    if (p.description || p.notes) lines.push(`DESCRIPTION:${esc(p.description || p.notes)}`);
    if (p.priority === 'high') lines.push('PRIORITY:1');
    for (const minutes of alertOffsets(p, due, now)) {
      lines.push(
        'BEGIN:VALARM',
        'ACTION:DISPLAY',
        `DESCRIPTION:${esc(p.title || 'Recordatorio')}`,
        minutes === 0 ? 'TRIGGER:PT0M' : `TRIGGER:-PT${minutes}M`,
        'END:VALARM',
      );
    }
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

// Token del feed: HMAC del userId con el secreto del servidor. Los clientes de
// calendario no mandan cabecera de sesión, así que la URL lleva el secreto;
// no se guarda nada en base de datos y rotar JWT_SECRET lo revoca todo.
export function calendarFeedToken(userId: string, secret: string): string {
  const sig = crypto.createHmac('sha256', secret).update(`calendar-feed:${userId}`).digest('base64url');
  return `${Buffer.from(userId).toString('base64url')}.${sig}`;
}

export function userIdFromCalendarFeedToken(token: string, secret: string): string | null {
  const [encoded, sig] = String(token || '').split('.');
  if (!encoded || !sig) return null;
  let userId: string;
  try {
    userId = Buffer.from(encoded, 'base64url').toString('utf8');
  } catch {
    return null;
  }
  if (!userId) return null;
  const expected = calendarFeedToken(userId, secret).split('.')[1];
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b) ? userId : null;
}
