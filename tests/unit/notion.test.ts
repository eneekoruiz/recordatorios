import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../server/app.js';
import { notionId } from '../../server/services/notion.js';
import type { TaskItem } from '../../src/models/Task';
import { connectNotion, notionDate, notionRow, syncWithNotion, taskIdOf, type NotionRow } from '../../src/services/notion';
import { fakeNotion } from '../support/fakeNotion';
import { createMemoryPrisma } from '../support/memoryPrisma.js';

// El cliente y el servidor de verdad; solo Notion es de mentira.
const KEY = `ntn_${'a'.repeat(46)}`;
const realFetch = globalThis.fetch;
let server: any;
let base = '';
let token = '';
let notion: ReturnType<typeof fakeNotion>;

beforeAll(async () => {
  await new Promise<void>((resolve) => { server = createApp({ prisma: createMemoryPrisma() }).listen(0, () => resolve()); });
  base = `http://127.0.0.1:${server.address().port}`;
  vi.stubGlobal('fetch', (url: string, init: any) => {
    if (String(url).startsWith('https://api.notion.com/')) return notion.fetch(String(url), init);
    return realFetch(base + new URL(String(url), base).pathname, init);
  });
  const response = await fetch(`${base}/api/auth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'notion@ejemplo.com', password: 'Password123!' }) });
  token = (await response.json()).token;
});
afterAll(() => { vi.unstubAllGlobals(); server.close(); });
beforeEach(() => { notion = fakeNotion(KEY); });

const signal = new AbortController().signal;
const connect = (link: string, key = KEY) => connectNotion(key, link, token, signal);
const task = (over: Partial<TaskItem>): TaskItem => ({ id: 'a', user_id: 'u', type: 'task', title: 'Leche', status: 'pending', ...over }) as TaskItem;
const row = (over: Partial<TaskItem>, done = false, list = 'Compra') => notionRow(task(over), list, done, 'https://ejemplo.com');

/** Un teléfono con sus recordatorios: lo mismo que hace la pantalla con el almacén. */
function phone(rows: Record<string, NotionRow>) {
  const deleted: string[] = [];
  const ticked: [string, Date][] = [];
  const progress: string[] = [];
  return {
    rows, deleted, ticked, progress,
    send: (source: string) => syncWithNotion({
      key: KEY, source, token, signal,
      read: () => new Map(Object.entries(rows)),
      deleted: () => deleted,
      onTicked: (id, when) => { ticked.push([id, when]); rows[id] = { ...rows[id], done: true }; },
      onProgress: (sent, total) => progress.push(`${sent}/${total}`),
    }),
  };
}

describe('conectar con Notion', () => {
  it('con el enlace de una página crea la tabla dentro, y la segunda vez usa la misma', async () => {
    const page = notion.addPage();
    const first = await connect(`https://www.notion.so/casa/Mi-lista-de-face-${page}?pvs=4`);
    const second = await connect(page);
    expect(first).toEqual(second);
    expect(first.name).toBe('Recordatorios');
    expect(notion.tables.size).toBe(1);
    expect(Object.keys([...notion.tables.values()][0].columns)).toEqual(['Nombre', 'Hecho', 'Fecha', 'Prioridad', 'Lista', 'Notas', 'Recordatorio']);
  });

  it('en una tabla suya añade solo las columnas que faltan', async () => {
    const table = notion.addTable({ Tarea: { title: {} }, Hecho: { checkbox: {} }, Fecha: { rich_text: {} } }, 'Mis cosas');
    await connect(`https://www.notion.so/${table.id}?v=${'b'.repeat(32)}`);
    expect(table.columns.Fecha.type).toBe('rich_text');
    expect(Object.keys(table.columns)).toEqual(['Tarea', 'Hecho', 'Fecha', 'Prioridad', 'Lista', 'Notas', 'Recordatorio']);
  });

  it('dice qué falla: la clave, el enlace o el permiso', async () => {
    await expect(connect(notion.addPage(), `ntn_${'b'.repeat(46)}`)).rejects.toThrow('no acepta esa clave');
    await expect(connect(notion.addPage(), 'cualquier cosa')).rejects.toThrow('empieza por «ntn_»');
    await expect(connect('https://ejemplo.com/hola')).rejects.toThrow('no es de Notion');
    await expect(connect('c'.repeat(32))).rejects.toThrow('Conexiones');
  });

  it('sin sesión no se puede usar', async () => {
    const response = await fetch(`${base}/api/notion/connect`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    expect(response.status).toBe(401);
    expect(notion.calls).toEqual([]);
  });

  it('saca el identificador de cualquier forma de enlace', () => {
    const id = '1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d';
    for (const link of [id, '1a2b3c4d-5e6f-7a8b-9c0d-1e2f3a4b5c6d', `https://www.notion.so/${id}`, `https://www.notion.so/w/Cafe-bebe-${id}?v=${'0'.repeat(32)}#x`, ` https://w.notion.site/${id}/ `]) expect(notionId(link)).toBe(id);
    expect(notionId('https://www.notion.so/w/Sin-nada')).toBeNull();
  });
});

describe('enviar a Notion', () => {
  const ready = async () => {
    const { source } = await connect(notion.addPage());
    const table = [...notion.tables.values()][0];
    return { source, rows: () => [...table.rows.values()].filter((one: any) => !one.trashed) as any[], table };
  };

  it('crea cada recordatorio con sus datos y no repite nada al volver a enviar', async () => {
    const { source, rows } = await ready();
    const mine = phone({
      a: row({ priority: 'high', description: 'Dos litros', dueDate: new Date(2026, 11, 28, 12).toISOString() }, false, 'Compra, casa'),
      b: row({ id: 'b', title: 'Pan' }, true),
    });
    expect(await mine.send(source)).toEqual({ sent: 2, ticked: 0 });
    expect(rows()[0].values).toMatchObject({
      Nombre: { title: [{ text: { content: 'Leche' } }] }, Hecho: { checkbox: false }, Fecha: { date: { start: '2026-12-28' } },
      Prioridad: { select: { name: 'Alta' } }, Lista: { select: { name: 'Compra  casa' } }, Notas: { rich_text: [{ text: { content: 'Dos litros' } }] }, Recordatorio: { url: 'https://ejemplo.com/?task=a' },
    });
    expect(rows()[1].values.Hecho).toEqual({ checkbox: true });

    notion.calls.length = 0;
    expect(await mine.send(source)).toEqual({ sent: 0, ticked: 0 });
    expect(notion.calls).toEqual(['GET /users/me', 'POST /data_sources/:id/query']);
  });

  it('actualiza solo lo que ha cambiado', async () => {
    const { source, rows } = await ready();
    const mine = phone({ a: row({}), b: row({ id: 'b', title: 'Pan' }) });
    await mine.send(source);
    mine.rows.b = row({ id: 'b', title: 'Pan integral' });
    notion.calls.length = 0;
    expect((await mine.send(source)).sent).toBe(1);
    expect(notion.calls.filter((one) => one.includes('/pages'))).toEqual(['PATCH /pages/:id']);
    expect(rows().map((one) => one.values.Nombre.title[0].text.content)).toEqual(['Leche', 'Pan integral']);
  });

  it('lo marcado a mano en Notion se marca aquí, con su fecha, y una sola vez', async () => {
    const { source, rows } = await ready();
    const mine = phone({ a: row({}) });
    await mine.send(source);
    notion.editByHand(rows()[0], { Hecho: { checkbox: true } }, '2026-12-27T09:00:00.000Z');
    expect((await mine.send(source)).ticked).toBe(1);
    expect(mine.ticked).toEqual([['a', new Date('2026-12-27T09:00:00.000Z')]]);

    // Una rutina que vuelve a estar pendiente: manda la aplicación, no la marca de la semana pasada.
    mine.rows.a = row({});
    expect(await mine.send(source)).toEqual({ sent: 1, ticked: 0 });
    expect(rows()[0].values.Hecho).toEqual({ checkbox: false });
  });

  it('lo borrado aquí va a la papelera de Notion, y lo que no es suyo no se toca', async () => {
    const { source, rows, table } = await ready();
    const mine = phone({ a: row({}), b: row({ id: 'b', title: 'Pan' }) });
    await mine.send(source);
    table.rows.set('f'.repeat(32), { id: 'f'.repeat(32), by: 'persona', at: '', values: { Nombre: { title: [{ text: { content: 'Escrita a mano' } }] } } });
    delete mine.rows.a;
    mine.deleted.push('a');
    await mine.send(source);
    expect(rows().map((one) => one.values.Nombre.title[0].text.content)).toEqual(['Pan', 'Escrita a mano']);
  });

  it('una lista larga va por tandas, y espera cuando Notion lo pide', async () => {
    const { source, rows } = await ready();
    const mine = phone(Object.fromEntries(Array.from({ length: 125 }, (_, i) => [`t${i}`, row({ id: `t${i}`, title: `Cosa ${i}` })])));
    notion.slowDown(3);
    expect((await mine.send(source)).sent).toBe(125);
    expect(mine.progress.slice(0, 2)).toEqual(['0/125', '10/125']);
    expect(rows()).toHaveLength(125);
    expect((await mine.send(source)).sent).toBe(0);
  });

  it('respeta las columnas que ha cambiado', async () => {
    const { source, rows, table } = await ready();
    delete table.columns.Notas;
    table.columns.Prioridad = { type: 'rich_text', rich_text: {} };
    await phone({ a: row({ priority: 'low', description: 'x' }) }).send(source);
    expect(Object.keys(rows()[0].values)).toEqual(['Nombre', 'Hecho', 'Fecha', 'Lista', 'Recordatorio']);
  });
});

describe('lo que se lleva cada fila', () => {
  it('la fecha va sin hora, o con la hora y el huso de aquí', () => {
    expect(notionDate({})).toBeNull();
    expect(notionDate({ dueDate: new Date(2026, 0, 5, 12).toISOString() })).toBe('2026-01-05');
    const timed = notionDate({ dueDate: new Date(2026, 0, 5, 18, 30).toISOString() })!;
    expect(timed).toMatch(/^2026-01-05T18:30:00[+-]\d{2}:\d{2}$/);
    expect(new Date(timed).getTime()).toBe(new Date(2026, 0, 5, 18, 30).getTime());
  });

  it('el enlace vuelve a su recordatorio, venga del dominio que venga', () => {
    expect(taskIdOf(row({ id: 'x/ñ 1' }).link)).toBe('x/ñ 1');
    expect(taskIdOf('no es un enlace')).toBeNull();
  });
});
