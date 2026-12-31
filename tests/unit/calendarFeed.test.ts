import { describe, expect, it } from 'vitest';
import {
  buildCalendarFeed,
  calendarFeedToken,
  userIdFromCalendarFeedToken,
} from '../../server/calendarFeed';

const now = new Date('2026-12-31T10:00:00Z');
const task = (payload: any, id = 't1') => ({ id, payload });

describe('feed ICS de calendario', () => {
  it('solo entran tareas con opt-in, fecha y sin completar', () => {
    const ics = buildCalendarFeed(
      [
        task({ title: 'Caduca DNI', dueDate: '2030-08-01T09:00:00Z', calendarSync: true }),
        task({ title: 'Sin opt-in', dueDate: '2030-08-01T09:00:00Z' }, 't2'),
        task({ title: 'Hecha', dueDate: '2030-08-01T09:00:00Z', calendarSync: true, status: 'completed' }, 't3'),
        task({ title: 'Sin fecha', calendarSync: true }, 't4'),
      ],
      now,
    );
    expect(ics).toContain('SUMMARY:Caduca DNI');
    expect(ics).not.toContain('Sin opt-in');
    expect(ics).not.toContain('Hecha');
    expect(ics).not.toContain('Sin fecha');
  });

  it('avisos escalonados por defecto, solo los que quedan por delante', () => {
    const ics = buildCalendarFeed(
      [task({ title: 'Examen', dueDate: '2027-01-08T09:00:00Z', calendarSync: true })],
      now,
    );
    // 28 días ya pasó; quedan 7 días, 2 días, 1 día y 12 h.
    expect(ics).not.toContain('TRIGGER:-PT40320M');
    for (const m of [10080, 2880, 1440, 720]) expect(ics).toContain(`TRIGGER:-PT${m}M`);
  });

  it('usa las alertas propias de la tarea si las trae', () => {
    const ics = buildCalendarFeed(
      [
        task({
          title: 'Robótica',
          dueDate: '2027-01-07T09:00:00Z',
          calendarSync: true,
          alerts: [
            { id: 'a', type: 'before', offsetMinutes: 1440 },
            { id: 'b', type: 'before', offsetMinutes: 720 },
          ],
        }),
      ],
      now,
    );
    expect(ics).toContain('TRIGGER:-PT1440M');
    expect(ics).not.toContain('TRIGGER:-PT10080M');
  });

  it('escapa texto y dobla líneas largas sin partir UTF-8', () => {
    const ics = buildCalendarFeed(
      [task({ title: `Revisión; anual, ${'á'.repeat(80)}`, dueDate: '2027-06-01T09:00:00Z', calendarSync: true })],
      now,
    );
    expect(ics).toContain('Revisión\\; anual\\,');
    for (const line of ics.split('\r\n')) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
  });

  it('token firmado: ida y vuelta, y rechazo si se toca', () => {
    const token = calendarFeedToken('user-1', 'secreto-de-prueba');
    expect(userIdFromCalendarFeedToken(token, 'secreto-de-prueba')).toBe('user-1');
    expect(userIdFromCalendarFeedToken(token, 'otro-secreto')).toBeNull();
    expect(userIdFromCalendarFeedToken(`${token}x`, 'secreto-de-prueba')).toBeNull();
    expect(userIdFromCalendarFeedToken('basura', 'secreto-de-prueba')).toBeNull();
  });
});
