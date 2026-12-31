import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import jwt from 'jsonwebtoken';
import { createApp } from '../../server/app.js';
import { buildCalendarFeed, calendarFeedToken, userIdFromCalendarFeedToken } from '../../server/calendarFeed.js';
import { createMemoryPrisma } from '../support/memoryPrisma.js';

const now = new Date('2026-12-31T10:00:00Z');
const feed = (payload: any, id = 't1') => buildCalendarFeed([{ id, payload: { calendarSync: true, ...payload } }], 'Europe/Madrid', now);
const triggers = (ics: string) => [...ics.matchAll(/^TRIGGER:(.+)$/gm)].map((match) => match[1].trim());

describe('calendario del teléfono', () => {
  it('solo sale lo que se ha pedido, con fecha y sin hacer', () => {
    const dueDate = '2030-08-01T09:00:00Z';
    const ics = buildCalendarFeed([
      { id: '1', payload: { title: 'Caduca el DNI', dueDate, calendarSync: true } },
      { id: '2', payload: { title: 'Sin pedir', dueDate } },
      { id: '3', payload: { title: 'Hecha', dueDate, calendarSync: true, status: 'completed' } },
      { id: '4', payload: { title: 'Sin fecha', calendarSync: true } },
      { id: '5', payload: { title: 'Borrada', dueDate, calendarSync: true, deleted_at: dueDate } },
    ], 'Europe/Madrid', now);
    expect([...ics.matchAll(/^SUMMARY:(.+)\r$/gm)].map((match) => match[1])).toEqual(['Caduca el DNI']);
  });

  it('con hora: a su hora y con los avisos escalonados', () => {
    const ics = feed({ title: 'Examen', dueDate: '2027-02-08T08:00:00Z', alerts: [{ id: 'a', type: 'at_time', time: '09:00' }] });
    expect(ics).toContain('DTSTART:20270208T080000Z');
    expect(triggers(ics)).toEqual(['-PT43200M', '-PT10080M', '-PT2880M', '-PT1440M', '-PT720M', 'PT0M']);
  });

  it('con sus propios avisos, esos y ninguno más', () => {
    const alerts = [{ id: 'a', type: 'at_time', time: '09:00' }, { id: 'b', type: 'at_time', time: '18:30' }, { id: 'c', type: 'before', offsetMinutes: 60 }];
    expect(triggers(feed({ title: 'Robótica', dueDate: '2027-01-07T08:00:00Z', alerts }))).toEqual(['-PT60M', 'PT0M', 'PT570M']);
  });

  it('para todo el día: en su día según su zona, y avisa a las 9, nunca de madrugada', () => {
    const ics = feed({ title: 'Seguro', dueDate: '2027-01-08T11:00:00.000Z' }); // las 12:00 en Madrid
    expect(ics).toContain('DTSTART;VALUE=DATE:20270108');
    const hours = triggers(ics).map((trigger) => { const [, minus, minutes] = /^(-?)PT(\d+)M$/.exec(trigger)!; return ((((minus ? -1 : 1) * Number(minutes)) / 60) % 24 + 24) % 24; });
    expect(hours).toEqual([9, 9, 9, 9, 21, 9]);
    expect(buildCalendarFeed([{ id: '1', payload: { title: 'x', calendarSync: true, dueDate: '2027-01-07T23:00:00Z' } }], 'Europe/Madrid', now)).toContain('DTSTART;VALUE=DATE:20270108');
  });

  it('escapa el texto y parte las líneas largas sin romper una letra', () => {
    const title = `Revisión; anual, a\\b\n${'á😀'.repeat(60)}`;
    const ics = feed({ title, dueDate: '2027-06-01T09:00:00Z' });
    for (const line of ics.split('\r\n')) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
    expect(ics.replaceAll('\r\n ', '')).toContain(`SUMMARY:Revisión\\; anual\\, a\\\\b\\n${'á😀'.repeat(60)}\r\n`);
  });

  it('el enlace solo vale firmado por este servidor', () => {
    const token = calendarFeedToken('user-1', 'secreto-de-prueba');
    expect(userIdFromCalendarFeedToken(token, 'secreto-de-prueba')).toBe('user-1');
    const other = calendarFeedToken('user-2', 'secreto-de-prueba');
    for (const bad of [`${token}x`, 'basura', '', '.', `${other.split('.')[0]}.${token.split('.')[1]}`]) expect(userIdFromCalendarFeedToken(bad, 'secreto-de-prueba')).toBeNull();
    expect(userIdFromCalendarFeedToken(token, 'otro-secreto')).toBeNull();
  });
});

describe('la dirección del calendario', () => {
  const secret = 'test-secret-with-enough-length';
  let server: any, base = '', prisma: any;
  const session = (id: string) => ({ Authorization: `Bearer ${jwt.sign({ id, email: `${id}@example.com`, sv: 0 }, secret)}` });
  const link = async (id: string) => base + (await (await fetch(`${base}/api/calendar/feed-url`, { headers: session(id) })).json()).path;

  beforeAll(async () => {
    process.env.JWT_SECRET = secret;
    prisma = createMemoryPrisma();
    for (const id of ['ana', 'luis']) {
      await prisma.user.create({ data: { id, email: `${id}@example.com`, password: 'unused', preferences: { timeZone: 'Europe/Madrid' } } });
      await prisma.task.create({ data: { id: `${id}:dni`, userId: id, payload: { id: 'dni', title: `DNI de ${id}`, calendarSync: true, dueDate: '2030-08-01T10:00:00Z' }, updatedAt: now, deletedAt: null } });
    }
    await new Promise<void>((resolve) => { server = createApp({ prisma }).listen(0, resolve); });
    base = `http://127.0.0.1:${server.address().port}`;
  });
  afterAll(() => server?.close());

  it('se abre sin sesión y enseña solo lo de su dueño', async () => {
    const response = await fetch(await link('ana'));
    expect(response.headers.get('content-type')).toContain('text/calendar');
    const ics = await response.text();
    expect(ics).toContain('SUMMARY:DNI de ana');
    expect(ics).toContain('UID:dni@recordatorios');
    expect(ics).not.toContain('luis');
  });

  it('sin sesión no hay enlace, y uno inventado no existe', async () => {
    expect((await fetch(`${base}/api/calendar/feed-url`)).status).toBe(401);
    for (const token of ['basura', calendarFeedToken('ana', 'otro-secreto'), calendarFeedToken('nadie', secret)]) expect((await fetch(`${base}/api/calendar/${token}.ics`)).status).toBe(404);
  });

  it('si nada ha cambiado, contesta 304 sin tocar la base de datos', async () => {
    const url = await link('ana');
    const etag = (await fetch(url)).headers.get('etag');
    expect(etag).toBeTruthy();
    const reads: string[] = [];
    for (const model of ['task', 'user']) for (const method of ['findMany', 'findUnique', 'findFirst', 'aggregate']) {
      const original = prisma[model][method];
      if (original) prisma[model][method] = (...args: any[]) => { reads.push(`${model}.${method}`); return original.apply(prisma[model], args); };
    }
    // Los intermediarios que comprimen marcan la etiqueta como débil.
    for (const tag of [etag!, `W/${etag}`]) expect((await fetch(url, { headers: { 'If-None-Match': tag } })).status).toBe(304);
    expect(reads).toEqual([]);
  });
});
