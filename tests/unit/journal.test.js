import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import jwt from 'jsonwebtoken';
import { createApp } from '../../server/app.js';
import { OVERLAP_MS } from '../../server/db.js';
import { createUserBackupSnapshot, restoreUserBackupSnapshot } from '../../server/services/backupService.js';
import { createMemoryPrisma } from '../support/memoryPrisma.js';

const secret = 'test-secret-with-enough-length';
let server, base, prisma;

const auth = (owner) => ({ 'Content-Type': 'application/json', Authorization: `Bearer ${jwt.sign({ id: owner, email: `${owner}@example.com`, sv: 0 }, secret)}` });
const send = (entries, owner = 'ana') => fetch(`${base}/api/journal`, { method: 'POST', headers: auth(owner), body: JSON.stringify({ entries }) });
const save = async (entries, owner) => (await send(entries, owner)).json();
const read = async (query = {}, owner = 'ana') => (await fetch(`${base}/api/journal?${new URLSearchParams(query)}`, { headers: auth(owner) })).json();
const ids = ({ entries }) => entries.map((entry) => entry.id);
const talk = (id, day, text, extra = {}) => ({ id, kind: 'talk', at: `2026-12-${day}T10:00:00.000Z`, text, data: { role: 'user' }, updatedAt: `2026-12-${day}T10:00:00.000Z`, ...extra });

beforeAll(async () => {
  process.env.JWT_SECRET = secret;
  prisma = createMemoryPrisma();
  for (const id of ['ana', 'luis']) await prisma.user.create({ data: { id, email: `${id}@example.com`, password: 'unused' } });
  await new Promise((resolve) => { server = createApp({ prisma }).listen(0, resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
});
afterAll(() => server?.close());
beforeEach(() => { prisma._stores.journalEntries.rows.length = 0; });

describe('diario', () => {
  it('guarda y devuelve las entradas, lo más reciente primero', async () => {
    expect(await save([talk('a', '01', 'Hola'), talk('b', '03', 'Adiós')])).toEqual({ saved: 2, stale: [] });
    const { entries, serverTime } = await read();
    expect(entries.map((entry) => entry.id)).toEqual(['b', 'a']);
    expect(entries[1]).toEqual({ id: 'a', kind: 'talk', at: '2026-12-01T10:00:00.000Z', text: 'Hola', data: { role: 'user' }, updatedAt: '2026-12-01T10:00:00.000Z', deleted: false });
    expect(Math.abs(Date.now() - OVERLAP_MS - serverTime)).toBeLessThan(10_000);
    expect(prisma._stores.journalEntries.rows[0].id).toBe('ana:a');
  });

  it('gana la de updatedAt más reciente y devuelve en stale la que ya era más nueva', async () => {
    await save([talk('a', '05', 'nueva')]);
    const old = await save([talk('a', '02', 'vieja')]);
    expect(old.saved).toBe(0);
    expect(old.stale.map((entry) => entry.text)).toEqual(['nueva']);
    expect(await save([talk('a', '06', 'última'), talk('a', '04', 'repetida')])).toEqual({ saved: 1, stale: [] });
    expect((await read()).entries.map((entry) => entry.text)).toEqual(['última']);
  });

  it('repetir el mismo envío no cambia nada', async () => {
    await save([talk('a', '01', 'Hola')]);
    expect(await save([talk('a', '01', 'Hola')])).toEqual({ saved: 1, stale: [] });
    expect((await read()).entries).toHaveLength(1);
  });

  it('dos escrituras a la vez de la misma entrada: queda la más reciente', async () => {
    await Promise.all([save([talk('a', '02', 'vieja')]), save([talk('a', '05', 'nueva')]), save([talk('a', '03', 'media')])]);
    expect((await read()).entries.map((entry) => entry.text)).toEqual(['nueva']);
  });

  it('nadie ve ni pisa lo de otra cuenta, aunque el id sea el mismo', async () => {
    await save([talk('a', '01', 'de Ana')]);
    await save([talk('a', '09', 'de Luis')], 'luis');
    await save([{ ...talk('a', '10', ''), deleted: true }], 'luis');
    expect((await read()).entries.map((entry) => entry.text)).toEqual(['de Ana']);
    expect((await read({ q: 'ana' }, 'luis')).entries).toEqual([]);
    expect((await fetch(`${base}/api/journal`)).status).toBe(401);
  });

  it('busca todas las palabras, con y sin acentos', async () => {
    await save([talk('a', '01', 'Fui al dentista con Íñigo'), talk('b', '02', 'Cita con el DENTISTA'), talk('c', '03', 'Peso 74,5 kg')]);
    expect(ids(await read({ q: 'dentista' }))).toEqual(['b', 'a']);
    expect(ids(await read({ q: 'inigo dentísta' }))).toEqual(['a']);
    expect(ids(await read({ q: '74.5' }))).toEqual(['c']);
    expect(ids(await read({ q: 'dentista mecánico' }))).toEqual([]);
  });

  it('filtra por tipo y por fechas, y respeta el límite', async () => {
    await save([talk('a', '01', 'uno'), talk('b', '02', 'dos'), talk('c', '03', 'tres'), { ...talk('m', '02', ''), kind: 'mood' }, { ...talk('p', '04', ''), kind: 'body' }]);
    expect(ids(await read({ kind: 'body,mood' }))).toEqual(['p', 'm']);
    expect(ids(await read({ kind: 'talk', from: '2026-12-02T00:00:00.000Z', to: '2026-12-02T23:59:59+01:00' }))).toEqual(['b']);
    expect(ids(await read({ limit: 2 }))).toEqual(['p', 'c']);
  });

  it('lo borrado solo sale con since, y sin su contenido', async () => {
    await save([talk('a', '01', 'secreto')]);
    await save([{ ...talk('a', '02', 'secreto'), deleted: true }]);
    expect((await read()).entries).toEqual([]);
    expect((await read({ q: 'secreto' })).entries).toEqual([]);
    expect((await read({ since: 0 })).entries).toEqual([expect.objectContaining({ id: 'a', deleted: true, text: '', data: {} })]);
    await save([talk('a', '03', 'vuelve')]);
    expect(ids(await read())).toEqual(['a']);
  });

  it('since reparte por cuándo llegó al servidor, no por la fecha que trae', async () => {
    const { serverTime } = await read({ since: 0 });
    await save([talk('sin-conexion', '01', 'apuntada hace semanas')]);
    expect(ids(await read({ since: serverTime }))).toEqual(['sin-conexion']);
    expect(ids(await read({ since: Date.now() + 60_000 }))).toEqual([]);
  });

  it('con más cambios que el límite, serverTime sigue por donde se quedó', async () => {
    await save(Array.from({ length: 7 }, (_, i) => talk(`t${i}`, '01', `frase ${i}`)));
    const seen = new Set();
    let since = 0;
    for (let page = 0; page < 10; page++) {
      const { entries, serverTime } = await read({ since, limit: 3 });
      entries.forEach((entry) => seen.add(entry.id));
      since = serverTime;
      if (entries.length < 3) break;
    }
    expect(seen.size).toBe(7);
  });

  it('rechaza el lote entero si algo no cuadra', async () => {
    const good = talk('a', '01', 'vale');
    const bad = [{ kind: 'Talk' }, { kind: 'x'.repeat(31) }, { at: 'ayer' }, { updatedAt: undefined }, { id: '' }, { data: { x: 'y'.repeat(9000) } }, { data: [1] }];
    for (const patch of bad) expect((await send([good, { ...good, id: 'b', ...patch }])).status).toBe(400);
    expect((await send(Array.from({ length: 201 }, (_, i) => ({ ...good, id: `n${i}` })))).status).toBe(400);
    expect((await send('nada')).status).toBe(400);
    expect((await read()).entries).toEqual([]);
    for (const query of ['kind=TALK', 'since=ayer', 'from=ayer', 'limit=0']) {
      expect((await fetch(`${base}/api/journal?${query}`, { headers: auth('ana') })).status).toBe(400);
    }
  });

  it('recorta el texto a 4.000 caracteres', async () => {
    await save([talk('a', '01', 'a'.repeat(3999) + '😀 y más')]);
    expect((await read()).entries[0].text).toBe('a'.repeat(3999));
  });

  it('no pasa de 100.000 entradas por usuario, pero deja cambiar las que hay', async () => {
    await save([talk('a', '01', 'primera')]);
    const row = prisma._stores.journalEntries.rows[0];
    for (let i = 1; i < 100_000; i++) prisma._stores.journalEntries.rows.push({ ...row, id: `ana:r${i}` });
    expect((await send([talk('nueva', '02', 'no cabe')])).status).toBe(413);
    expect(await save([talk('a', '02', 'cambiada')])).toEqual({ saved: 1, stale: [] });
  });

  it('si la tabla aún no existe, lee vacío y pide reintentar al guardar', async () => {
    const real = prisma.journalEntry.findMany;
    prisma.journalEntry.findMany = async () => { throw Object.assign(new Error('missing'), { code: 'P2021' }); };
    try {
      expect(await read()).toEqual({ entries: [], serverTime: 0 });
      expect((await send([talk('a', '01', 'x')])).status).toBe(503);
    } finally {
      prisma.journalEntry.findMany = real;
    }
  });

  it('las copias de seguridad llevan peso y ánimo, no lo hablado, y devuelven lo borrado', async () => {
    const body = { id: 'body_1', kind: 'body', at: '2026-12-01T12:00:00.000Z', text: 'Peso 74 kg', data: { id: 'body_1', date: '2026-12-01', weight: 74 }, updatedAt: '2026-12-01T12:00:00.000Z' };
    const mood = { id: 'mood-2026-12-01', kind: 'mood', at: body.at, data: { date: '2026-12-01', score: 4 }, updatedAt: body.updatedAt };
    await save([body, mood, talk('a', '01', 'hablado')]);
    const { snapshot } = await createUserBackupSnapshot(prisma, 'ana', 'manual');
    const { payload } = await prisma.userBackupSnapshot.findUnique({ where: { id: snapshot.id } });
    expect(payload.journal.map((entry) => entry.id).sort()).toEqual(['body_1', 'mood-2026-12-01']);

    await save([{ ...body, updatedAt: '2026-12-05T12:00:00.000Z', deleted: true }, { ...mood, data: { date: '2026-12-01', score: 2 }, updatedAt: '2026-12-05T12:00:00.000Z' }]);
    expect((await restoreUserBackupSnapshot(prisma, 'ana', snapshot.id)).restoredJournal).toBe(1);
    const { entries } = await read({ kind: 'body,mood' });
    expect(entries.map((entry) => entry.data.weight ?? entry.data.score).sort()).toEqual([2, 74]);
  });
});
