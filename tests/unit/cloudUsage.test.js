import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import jwt from 'jsonwebtoken';
import { createApp } from '../../server/app.js';
import { createUsage } from '../../server/usage.js';
import { createMemoryPrisma } from '../support/memoryPrisma.js';

const secret = 'test-secret-with-enough-length';
const MB = 1024 ** 2;
const VERCEL = Symbol.for('@vercel/request-context');
let prisma, asked, down, pushed, servers, memory, background;

/** Apunta cada consulta que llega a la base de datos y cuántas filas devuelve. Con `down`, falla como lo hace Neon parado. */
function watched(database) {
  for (const [model, delegate] of Object.entries(database)) {
    if (model.startsWith('_') || typeof delegate !== 'object') continue;
    for (const [method, run] of Object.entries(delegate)) {
      delegate[method] = async (...args) => {
        const failure = down?.();
        if (failure) throw failure;
        const result = await run.apply(delegate, args);
        asked.push({ what: `${model}.${method}`, rows: Array.isArray(result) ? result.length : 0 });
        return result;
      };
    }
  }
  return database;
}

/** Otra función del servidor, recién arrancada: con las demás solo comparte la memoria de Vercel. */
async function start() {
  const server = await new Promise((resolve) => { const s = createApp({ prisma, pushSender: async (sub, message) => pushed.push({ sub, message }) }).listen(0, () => resolve(s)); });
  servers.push(server);
  const base = `http://127.0.0.1:${server.address().port}`;
  return async (method, path, { token, body } = {}) => {
    const response = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) }, ...(body && { body: JSON.stringify(body) }) });
    return { status: response.status, headers: response.headers, ...(await response.json().catch(() => ({}))) };
  };
}

let call, token;
const now = () => new Date().toISOString();
const session = (id = 'ana', sv = 0) => jwt.sign({ id, email: `${id}@example.com`, sv }, secret, { expiresIn: '30d' });
const task = (id, extra = {}) => ({ id, title: `Tarea ${id}`, categoryId: 'casa', status: 'pending', version: 1, updated_at: now(), ...extra });
/** El servidor sigue trabajando un momento después de contestar: se espera a que acabe. */
const quiet = async () => { while (background.size) await Promise.all(background); };
const push = async (body, as = token) => {
  const answer = await call('POST', '/api/sync/push', { token: as, body });
  await quiet();
  return answer;
};
const pull = (query = {}, as = token) => call('GET', `/api/sync/pull?${new URLSearchParams({ lastToken: '0', docs: '0', ...query })}`, { token: as });
const titles = ({ tasks }) => tasks.map((t) => t.title).sort();

/** Pasa el tiempo, sin parar las conexiones. */
const wait = (minutes) => vi.setSystemTime(Date.now() + minutes * 60_000);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-10T10:00:00Z') });
  process.env.JWT_SECRET = secret;
  process.env.DB_MONTHLY_GB = '1';
  asked = []; pushed = []; servers = []; down = undefined;
  memory = new Map();
  background = new Set();
  const vercel = {
    cache: { get: async (key) => memory.get(key), set: async (key, value) => void memory.set(key, value) },
    waitUntil: (work) => { background.add(work); void work.finally(() => background.delete(work)); },
  };
  globalThis[VERCEL] = { get: () => vercel };
  prisma = watched(createMemoryPrisma());
  for (const id of ['ana', 'luis']) await prisma.user.create({ data: { id, email: `${id}@example.com`, password: 'unused' } });
  call = await start();
  token = session();
});
afterEach(async () => {
  await quiet();
  vi.useRealTimers();
  delete globalThis[VERCEL];
  delete process.env.DB_MONTHLY_GB;
  delete process.env.CRON_SECRET;
  for (const server of servers) { server.closeAllConnections(); server.close(); }
});

describe('preguntar si hay algo nuevo', () => {
  it('sin nada nuevo, contesta sin tocar la base de datos', async () => {
    await push({ tasks: [task('a')] });
    const { mark, serverTime } = await pull();
    asked = [];
    for (let i = 0; i < 5; i++) expect(await pull({ lastToken: serverTime, mark })).toMatchObject({ status: 200, unchanged: true, mark });
    expect(asked).toEqual([]);
  });

  it('lo que cambia en otro dispositivo llega en la siguiente pregunta, y nada más que eso', async () => {
    await push({ tasks: [task('a'), task('b')] });
    wait(5);
    const first = await pull();
    await push({ tasks: [task('a', { title: 'Cambiada', version: 2 })] });
    const next = await pull({ lastToken: first.serverTime, mark: first.mark });
    expect(next.unchanged).toBeUndefined();
    expect(titles(next)).toEqual(['Cambiada']);
    expect(next.activeTaskIds).toBeUndefined();
    expect(next.activeListIds).toBeUndefined();
    // Sin contadores de la cuenta entera: calcularlos en el pull incremental fue la fuga del #39.
    expect(next.snapshot).toEqual({ isFull: false });
    expect(next.mark).not.toBe(first.mark);
  });

  it('sin memoria compartida no hay marca que comparar: pide esperar cinco minutos', async () => {
    // Si la memoria compartida de Vercel no guarda, cada pregunta despierta a la base de datos.
    // El sondeo corto (20 s tras un cambio) solo es seguro con marca; sin ella, el servidor
    // tiene que frenar al cliente con `next`, o vuelve la fuga que agotó Neon.
    globalThis[VERCEL].get().cache.set = async () => { throw new Error('llena'); };
    await push({ tasks: [task('a')] });
    asked = [];
    const first = await pull();
    expect(first.mark).toBeNull();
    expect(first.next).toBeGreaterThanOrEqual(300);
    expect(asked.length).toBeGreaterThan(0); // esta pregunta sí ha tocado la base de datos
    const again = await pull({ lastToken: first.serverTime });
    expect(again.unchanged).toBeUndefined();
    expect(again.next).toBeGreaterThanOrEqual(300);
  });

  it('lo de una cuenta no se mezcla con lo de otra', async () => {
    await push({ tasks: [task('a')] });
    const { mark, serverTime } = await pull();
    await push({ tasks: [task('b')] }, session('luis'));
    expect((await pull({ lastToken: serverTime, mark })).unchanged).toBe(true);
    expect(titles(await pull({ mark }, session('luis')))).toEqual(['Tarea b']);
  });

  it('ni una sesión cerrada ni un token falso sacan nada', async () => {
    await push({ tasks: [task('a')] });
    const { mark } = await pull();
    expect((await pull({ mark }, jwt.sign({ id: 'ana', sv: 0 }, 'otro-secreto-cualquiera-largo'))).status).toBe(401);
    await prisma.user.update({ where: { id: 'ana' }, data: { password: '$2b$04$abcdefghijklmnopqrstuuW3Jj0cPSf0E0ZyHnS5n6v5o0m3m1n2G' } });
    const closed = await call('POST', '/api/auth/logout-all', { token });
    if (closed.status === 200) expect((await pull({ mark })).status).toBe(401);
    else {
      await prisma.user.update({ where: { id: 'ana' }, data: { preferences: { _security: { sessionVersion: 1 } } } });
      expect((await pull({ fresh: '1' })).status).toBe(200);
    }
  });

  it('sincronizar a mano mira de verdad la base de datos', async () => {
    await push({ tasks: [task('a')] });
    const { mark, serverTime } = await pull();
    // Alguien escribe directamente en la base de datos, sin pasar por el servidor.
    await prisma.task.create({ data: { id: 'ana:b', userId: 'ana', payload: task('b') } });
    expect((await pull({ lastToken: serverTime, mark })).unchanged).toBe(true);
    expect(titles(await pull())).toEqual(['Tarea a']);
    expect(titles(await pull({ fresh: '1' }))).toEqual(['Tarea a', 'Tarea b']);
    expect((await pull({ lastToken: serverTime, mark })).unchanged).toBeUndefined();
  });

  it('los documentos del asistente solo viajan a quien los pide', async () => {
    await push({ lists: [{ id: 'casa', name: 'Casa', updated_at: now() }, { id: 'user_preferences_helen_memoria', name: 'x', icon: 'x'.repeat(5000), updated_at: now() }] });
    expect((await pull()).lists.map((l) => l.id)).toEqual(['casa']);
    expect((await call('GET', '/api/sync/pull?lastToken=0', { token })).lists.map((l) => l.id).sort()).toEqual(['casa', 'user_preferences_helen_memoria']);
  });
});

describe('bajarlo todo', () => {
  const many = Array.from({ length: 40 }, (_, i) => task(`t${i}`));
  /** Las lecturas que hace el servidor para tener la cuenta al día; la escritura mira aparte lo que va a cambiar. */
  const rowsRead = () => asked.filter(({ what }) => what === 'task.findMany').at(-1)?.rows;

  it('tras una escritura solo lee lo que ha cambiado, y quien pregunta después no despierta a nadie', async () => {
    await push({ tasks: many });
    wait(60);
    await push({ tasks: [task('nueva')] });
    wait(60);
    asked = [];
    await push({ tasks: [task('t1', { title: 'Otra', version: 2 }), task('t2', { version: 2, deleted_at: now() })] });
    expect(rowsRead()).toBe(3); // las dos de ahora y la última de antes, por si acaso

    const other = await start();
    asked = [];
    const everything = await pull();
    for (const ask of [call, other]) {
      expect((await ask('GET', '/api/sync/pull?lastToken=0', { token })).tasks).toHaveLength(40);
      expect((await ask('GET', '/api/helen/sync', { token })).tasks).toHaveLength(40);
      const recent = await ask('GET', `/api/sync/pull?lastToken=${Date.now() - 1000}`, { token });
      expect(recent.tasks.map((t) => t.id).sort()).toEqual(['t1', 't2']);
      expect(recent.tasks.find((t) => t.id === 't2').deleted_at).toBeTruthy();
    }
    expect(asked).toEqual([]);
    expect(everything.tasks).toHaveLength(40);
    expect(everything.activeTaskIds).toHaveLength(40);
    expect(everything.snapshot.counts.tasks).toBe(40);
    expect(titles(everything)).toEqual(expect.arrayContaining(['Otra', 'Tarea nueva']));
    expect(everything.tasks.some((t) => t.id === 't2')).toBe(false);
  });

  it('si la cuenta no cuadra, lo vuelve a leer entero', async () => {
    await push({ tasks: many });
    wait(60);
    prisma._stores.tasks.rows.splice(0, 5); // filas borradas de verdad, sin dejar rastro
    await push({ tasks: [task('nueva')] });
    expect((await pull()).tasks).toHaveLength(36);
  });

  it('con muchos cambios encima hace una copia nueva, y sale lo mismo', async () => {
    await push({ tasks: many });
    for (let round = 2; round < 5; round++) {
      wait(60);
      await push({ tasks: many.map((t) => ({ ...t, title: `Vuelta ${round}`, notes: 'x'.repeat(2000), version: round, updated_at: now() })) });
    }
    const other = await start();
    asked = [];
    const { tasks } = await other('GET', '/api/sync/pull?lastToken=0', { token });
    expect(new Set(tasks.map((t) => t.title))).toEqual(new Set(['Vuelta 4']));
    expect(asked).toEqual([]);
  });

  it('/api/health dice si la memoria compartida guarda de verdad', async () => {
    expect((await call('GET', '/api/health')).features.sharedMemory).toBe(true);
    globalThis[VERCEL].get().cache.set = async () => { throw new Error('llena'); };
    expect((await call('GET', '/api/health')).features.sharedMemory).toBe(false);
  });

  it('si la memoria compartida se ha vaciado, lo vuelve a leer', async () => {
    await push({ tasks: many });
    const other = await start();
    memory.clear();
    expect((await other('GET', '/api/sync/pull?lastToken=0', { token })).tasks).toHaveLength(40);
    expect((await pull()).tasks).toHaveLength(40);
  });

  it('un dispositivo que llevaba semanas apagado también se entera de lo que se borró', async () => {
    await push({ tasks: many });
    const weeksAgo = Date.now() - 20 * 86400_000;
    const old = prisma._stores.tasks.rows.find((row) => row.id === 'ana:t3');
    Object.assign(old, { deletedAt: new Date(weeksAgo), updatedAt: new Date(weeksAgo), payload: { ...old.payload, deleted_at: new Date(weeksAgo).toISOString() } });
    call = await start();
    memory.clear();
    const { tasks } = await pull({ lastToken: weeksAgo - 1000 });
    expect(tasks.find((t) => t.id === 't3')?.deleted_at).toBeTruthy();
  });

  it('lo grande sale comprimido', async () => {
    await push({ tasks: many.map((t) => ({ ...t, notes: 'Una nota cualquiera. '.repeat(20) })) });
    const base = `http://127.0.0.1:${servers[0].address().port}`;
    const ask = (encoding) => fetch(`${base}/api/sync/pull?lastToken=0`, { headers: { Authorization: `Bearer ${token}`, 'Accept-Encoding': encoding } });
    const [packed, plain] = [await ask('gzip'), await ask('identity')];
    expect([packed.headers.get('content-encoding'), plain.headers.get('content-encoding')]).toEqual(['gzip', null]);
    expect(Number(packed.headers.get('content-length'))).toBeLessThan(Number(plain.headers.get('content-length')) / 3);
    expect((await packed.json()).tasks).toEqual((await plain.json()).tasks);
  });
});

describe('borrar para siempre', () => {
  it('llega a los demás dispositivos sin lo que decía, y no resucita', async () => {
    await push({ tasks: [task('a', { notes: 'privado', version: 3 })] });
    const { serverTime, mark } = await pull();
    await push({ tasks: [task('a', { version: 3, _hard_delete: true })] });
    const { tasks } = await pull({ lastToken: serverTime, mark });
    expect(tasks).toEqual([{ id: 'a', version: 4, updated_at: expect.any(String), deleted_at: expect.any(String) }]);
    await push({ tasks: [task('a', { version: 3 })] }); // un dispositivo que llevaba días apagado
    expect((await pull()).tasks).toEqual([]);
  });
});

describe('con la base de datos parada', () => {
  const quota = () => Object.assign(new Error('Your project has exceeded the data transfer quota. Upgrade your plan to increase limits.'), { name: 'PrismaClientInitializationError' });

  it('lo dice claro, para que la app espere, y sigue contestando si no hay nada nuevo', async () => {
    await push({ tasks: [task('a')] });
    const { mark, serverTime } = await pull();
    down = quota;
    const failed = await push({ tasks: [task('b')] });
    expect(failed).toMatchObject({ status: 503, code: 'db_down', error: expect.stringContaining('nube') });
    expect(failed.headers.get('retry-after')).toBe('300');
    expect(await call('POST', '/api/auth/login', { body: { email: 'ana@example.com', password: 'Password123!' } })).toMatchObject({ status: 503, code: 'db_down' });
    expect((await call('GET', '/api/usage', { token })).status).toBe(200);
    down = undefined;
    expect((await pull({ lastToken: serverTime, mark })).status).toBe(200);
  });

  it('si la conexión se había cerrado al dormirse, lo intenta otra vez', async () => {
    let failures = 1;
    down = () => (failures-- > 0 ? Object.assign(new Error('Server has closed the connection.'), { code: 'P1017' }) : undefined);
    expect((await push({ tasks: [task('a')] })).status).toBe(200);
    down = undefined;
    expect(titles(await pull())).toEqual(['Tarea a']);
  });
});

describe('cuánto se lleva gastado este mes', () => {
  const day = Date.UTC(2026, 11, 10, 12);

  it('suma lo que sale de la base de datos y los ratos que está encendida, entre todas las funciones', async () => {
    const [one, other] = [createUsage(prisma), createUsage(prisma)];
    one.note(100 * MB, day);
    other.note(50 * MB, day + 60_000);
    await one.settle(day);
    await other.settle(day + 60_000);
    one.note(1000, day + 60 * 60_000);
    await one.settle(day + 60 * 60_000);
    const { month, bytes, seconds, limits, share } = await other.read(true, day + 90 * 60_000);
    expect(month).toBe('2026-12');
    expect(Math.round(bytes / MB)).toBe(150);
    // Cada consulta la deja despierta cinco minutos, y la segunda llegó a los sesenta segundos de la primera.
    expect(seconds).toBe(300 + 60 + 300);
    expect(limits).toEqual({ bytes: 1024 * MB, seconds: 400 * 3600 });
    expect(share).toBeCloseTo(150 / 1024, 2);
  });

  it('empieza de cero cada mes, y sin memoria compartida se lo pregunta a la base de datos', async () => {
    const usage = createUsage(prisma);
    usage.note(10 * MB, day);
    await usage.settle(day);
    expect(prisma._stores.limits.rows.every((row) => row.resetAt.getTime() === Date.UTC(2027, 1, 1))).toBe(true);
    memory.clear();
    expect(Math.round((await createUsage(prisma).read(true, day)).bytes / MB)).toBe(10);
    expect((await createUsage(prisma).read(true, Date.UTC(2027, 0, 2))).bytes).toBe(0);
  });

  it('con una base de datos propia no hay tope que vigilar', async () => {
    delete process.env.DB_MONTHLY_GB;
    const usage = createUsage(prisma);
    usage.note(10 * MB, day);
    expect(usage.due()).toBe(false);
    expect(await usage.read(true, day)).toMatchObject({ limits: null, share: 0 });
  });

  it('al 70 % avisa una sola vez en el mes, y solo a quien montó la app', async () => {
    process.env.CRON_SECRET = 'cron-secret';
    await prisma.pushSubscription.create({ data: { id: 'p1', userId: 'ana', endpoint: 'https://fcm.googleapis.com/ana', keys: {} } });
    await prisma.pushSubscription.create({ data: { id: 'p2', userId: 'luis', endpoint: 'https://fcm.googleapis.com/luis', keys: {} } });
    prisma._stores.users.rows[1].createdAt = new Date(Date.now() + 1000);
    const usage = createUsage(prisma);
    usage.note(750 * MB);
    await usage.settle();
    const warned = () => pushed.filter(({ message }) => /nube/.test(message.title)).map(({ sub, message }) => [sub.endpoint, message.title]);
    for (let i = 0; i < 2; i++) expect((await call('GET', '/api/cron/notify', { token: 'cron-secret' })).status).toBe(200);
    expect(warned()).toEqual([['https://fcm.googleapis.com/ana', 'La nube va por el 73 % del mes']]);
  });
});
