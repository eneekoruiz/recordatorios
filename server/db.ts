import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import type express from 'express';
import { currentMark, keep, later, recall, renewMark, seal, unseal } from './shared.js';
import { isMissingTableError } from './syncUtils.js';
import type { UsageMeter } from './usage.js';

/** Documentos que el asistente guarda aquí con forma de lista. No son listas de nadie. */
const DOCUMENT_PREFIX = 'user_preferences_';
const documentsOf = (userId: string) => ({ OR: [{ id: { startsWith: `${userId}:${DOCUMENT_PREFIX}` } }, { id: { startsWith: DOCUMENT_PREFIX } }] });

interface Kept {
  model: string;
  only?: (userId: string) => object;
  include?: object;
  /** De estas la app no sabe cuáles quedan, así que hay que decirle también las borradas. Son pocas. */
  withDeleted?: boolean;
}
/** Lo que una cuenta tiene en la app. */
const COLLECTIONS = {
  task: { model: 'task' },
  cycle: { model: 'cycle', withDeleted: true },
  list: { model: 'list', only: (userId: string) => ({ NOT: documentsOf(userId) }), include: { sharedLinks: { select: { id: true } } } },
  document: { model: 'list', only: documentsOf },
  listSection: { model: 'listSection' },
  customExercise: { model: 'customExercise' },
} satisfies Record<string, Kept>;
export type Collection = keyof typeof COLLECTIONS;
const kept = (name: Collection): Kept => COLLECTIONS[name];
const EVERYTHING = Object.keys(COLLECTIONS) as Collection[];

/** Lo que cambia lo que ve un dispositivo: escribirlo renueva la marca de la cuenta. */
const WATCHED = new Set(['task', 'cycle', 'list', 'listSection', 'customExercise', 'user', 'sharedLink', 'journalEntry']);
const READS = new Set(['findMany', 'findFirst', 'findUnique', 'findFirstOrThrow', 'findUniqueOrThrow', 'count', 'aggregate', 'groupBy']);
const MODELS = new Set(Object.values(Prisma.ModelName).map((name) => name[0].toLowerCase() + name.slice(1)));

/** Una escritura lleva la hora en que empezó y se ve cuando acaba: siempre se vuelve a mirar un poco hacia atrás. */
export const OVERLAP_MS = 60_000;
/** Una vez al día se lee todo de nuevo, por si algo hubiera cambiado sin dejar rastro. */
const COPY_MS = 24 * 3600_000;
/** Cuánto se recuerda lo borrado, para contárselo a los dispositivos que llevan ese tiempo sin preguntar. */
const DELETED_MS = 3 * 24 * 3600_000;
/** Con más cambios que esto encima, se hace una copia nueva. */
const MAX_CHANGED_BYTES = 128 * 1024;
const MAX_REMEMBERED = 30;

export interface Row { id: string; userId: string; payload: any; updatedAt: Date; deletedAt: Date | null; [column: string]: any }
export interface Account { id: string; email: string; preferences: any }

/** Lo que no está borrado y lo que se ha borrado desde `from`. No cambia: si hace falta, se hace otra. */
interface Copy { id: string; loadedAt: number; from: number; rows: Row[] }
/** Una cosa de la cuenta: de qué copia se parte y lo que ha cambiado después, leído hasta `at`. */
interface Part { copy: string; at: number; changed: Row[] }
/** Una cuenta tal como estaba cuando llevaba esa marca. */
interface State { mark: string | null; account: Account; parts: Record<Collection, Part> }

/** Lo que va haciendo cada petición: qué marca vio de cada cuenta, cómo la encontró, a quién ha escrito y qué está guardando. */
interface Work { marks: Map<string, Promise<string | null>>; states: Map<string, Promise<State | null>>; users: Set<string>; wrote: boolean; saving: Promise<unknown>[] }
const requests = new AsyncLocalStorage<Work>();
const newWork = (): Work => ({ marks: new Map(), states: new Map(), users: new Set(), wrote: false, saving: [] });

/** La marca de una cuenta. En una petición es siempre la primera que se vio, la de antes de leer nada. */
export function markOf(userId: string): Promise<string | null> {
  const marks = requests.getStore()?.marks;
  const mark = marks?.get(userId) ?? currentMark(userId);
  marks?.set(userId, mark);
  return mark;
}

/** Da por viejo todo lo leído de una cuenta: lo siguiente que se le pida sale de la base de datos. */
export function startOver(userId: string) {
  const work = requests.getStore();
  work?.marks.set(userId, renewMark(userId));
  work?.states.delete(userId);
}

/** ¿Vale todavía lo que se leyó con esa marca? */
const still = (mark: string | null, seen: string | null) => mark !== null && mark === seen && !requests.getStore()?.wrote;

/**
 * Antes de contestar a quien ha escrito, renueva las marcas. Después, con la base de datos aún despierta, lee lo que
 * va a pedir el siguiente (`prepare`) y apunta lo gastado: así nadie tiene que volver a despertarla solo para leer.
 */
export const accounting = (usage: UsageMeter, prepare: (userId: string) => Promise<unknown>): express.RequestHandler => (req, res, next) => {
  const work = newWork();
  const end = res.end.bind(res) as (...args: unknown[]) => express.Response;
  res.end = ((...args: unknown[]) => {
    res.end = end as typeof res.end;
    if (work.wrote && req.user) work.users.add(req.user.id);
    const users = [...work.users];
    if (!users.length) {
      if (usage.due()) later(usage.settle());
      return end(...args);
    }
    const marked = Promise.all(users.map(renewMark));
    later(marked.then(() => Promise.all(users.map(prepare))).finally(() => (usage.due() ? usage.settle() : undefined)));
    void marked.finally(() => end(...args));
    return res;
  }) as typeof res.end;
  requests.run(work, next);
};

const isClosed = (error: any) => error?.code === 'P1017' || /kind: Closed|terminating connection/.test(error?.message ?? '');

/** La base de datos no contesta: parada por el tope del mes, dormida o sin red. */
export const isDatabaseDown = (error: any) =>
  error?.name === 'PrismaClientInitializationError' || ['P1001', 'P1002'].includes(error?.code) || isClosed(error) || /exceeded .*quota/i.test(error?.message ?? '');

/** Contesta a un fallo. Si es que la nube está parada, lo dice claro: la app espera y no insiste. */
export function fail(res: express.Response, error: unknown, status: number, message: string) {
  if (!isDatabaseDown(error)) return res.status(status).json({ error: message });
  res.setHeader('Retry-After', '300');
  return res.status(503).json({ error: 'La nube no responde ahora mismo. Vuelve a intentarlo más tarde.', code: 'db_down' });
}

const sizeOf = (value: unknown) => Buffer.byteLength(JSON.stringify(value) ?? '');

function remember<Value>(map: Map<string, Value>, key: string, value: Value) {
  map.delete(key);
  map.set(key, value);
  if (map.size > MAX_REMEMBERED) map.delete(map.keys().next().value!);
  return value;
}

const isActive = (row: Row) => !row.deletedAt;

function merge(rows: Row[], newer: Row[]): Row[] {
  if (!newer.length) return rows;
  const byId = new Map(rows.map((row) => [row.id, row]));
  for (const row of newer) byId.set(row.id, row);
  return [...byId.values()];
}

/** Lo que vuelve de la memoria compartida trae las fechas como texto. */
function revive(rows: any[]): Row[] {
  for (const row of rows) for (const column of ['createdAt', 'updatedAt', 'deletedAt']) if (row[column]) row[column] = new Date(row[column]);
  return rows;
}

const asksForAll = (args: any) =>
  typeof args?.where?.userId === 'string' && args.where.deletedAt === null && Object.keys(args).length === 1 && Object.keys(args.where).length === 2;

/**
 * El mismo Prisma, gastando menos: cuenta lo que baja, apunta quién ha escrito y recuerda cómo está cada cuenta, así
 * que solo le pide lo que ha cambiado (y nada, si la marca de la cuenta sigue siendo la misma).
 */
export function thrifty<Client extends object>(database: Client, { usage, secret, onFirstQuery }: { usage: UsageMeter; secret: () => string | null; onFirstQuery?: () => void }) {
  const client = database as any;
  const copies = new Map<string, Copy>();
  const states = new Map<string, State>();
  let started = false;

  /** Tras dormirse Neon, la primera consulta puede encontrarse la conexión cerrada: se repite una vez. */
  async function run<Result>(query: () => Promise<Result>): Promise<Result> {
    if (!started) {
      started = true;
      onFirstQuery?.();
    }
    try {
      return await query();
    } catch (error) {
      if (!isClosed(error)) throw error;
      return query();
    }
  }

  async function ask(model: string, method: string, args: unknown): Promise<any> {
    const result = await run(() => client[model][method](args));
    usage.note(sizeOf(result));
    return result;
  }

  // Lo que ya se leyó, a la vista de las demás funciones: una recién arrancada no tiene que volver a pedirlo.
  const recallSealed = async (key: string): Promise<any> => {
    const password = secret();
    return password ? unseal(await recall(key), password) : undefined;
  };
  const keepSealed = (key: string, value: unknown) => {
    const password = secret();
    if (!password) return;
    const saving = keep(key, seal(value, password), COPY_MS / 1000);
    requests.getStore()?.saving.push(saving);
    later(saving);
  };

  const queryFor = (name: Collection, userId: string, where: object) => {
    const { only, include } = kept(name);
    return { where: { userId, AND: [where, only?.(userId) ?? {}] }, ...(include && { include }) };
  };
  /** Una tabla que aún no se ha creado es una tabla vacía. */
  const ifMissing = <Nothing>(nothing: Nothing) => (error: unknown): Nothing => {
    if (isMissingTableError(error)) return nothing;
    throw error;
  };
  const find = (name: Collection, userId: string, where: object): Promise<Row[]> =>
    ask(COLLECTIONS[name].model, 'findMany', queryFor(name, userId, where)).catch(ifMissing<Row[]>([]));
  const countActive = (name: Collection, userId: string): Promise<number> =>
    ask(COLLECTIONS[name].model, 'count', { where: queryFor(name, userId, { deletedAt: null }).where }).catch(ifMissing(0));

  async function copyOf(key: string, id: string): Promise<Copy | undefined> {
    const here = copies.get(key);
    if (here?.id === id) return here;
    const found: Copy | undefined = await recallSealed(`copia:${key}:${id}`);
    return found && remember(copies, key, { ...found, rows: revive(found.rows) });
  }

  function newCopy(key: string, content: Omit<Copy, 'id'>): string {
    const copy = { ...content, id: randomUUID() };
    keepSealed(`copia:${key}:${copy.id}`, copy);
    return remember(copies, key, copy).id;
  }

  /** Lee lo que haya cambiado desde la última vez. Si no se sabe, o las cuentas no salen, lo lee todo. */
  async function readPart(name: Collection, userId: string, previous?: Part): Promise<Part> {
    const key = `${name}:${userId}`;
    const copy = previous && (await copyOf(key, previous.copy));
    if (previous && copy && Date.now() - copy.loadedAt < COPY_MS) {
      // Dos intentos: algo escrito entre la lectura y la cuenta no obliga a leerlo todo otra vez.
      for (let attempt = 0; attempt < 2; attempt++) {
        const at = Date.now();
        const [news, count] = await Promise.all([find(name, userId, { updatedAt: { gt: new Date(previous.at - OVERLAP_MS) } }), countActive(name, userId)]);
        const changed = merge(previous.changed, news);
        const rows = merge(copy.rows, changed);
        if (rows.filter(isActive).length !== count) continue;
        return sizeOf(changed) < MAX_CHANGED_BYTES ? { copy: copy.id, at, changed } : { copy: newCopy(key, { ...copy, rows }), at, changed: [] };
      }
    }
    const at = Date.now();
    const from = kept(name).withDeleted ? 0 : at - DELETED_MS;
    const rows = await find(name, userId, { OR: [{ deletedAt: null }, { updatedAt: { gt: new Date(from) } }] });
    return { copy: newCopy(key, { loadedAt: at, from, rows }), at, changed: [] };
  }

  async function findState(userId: string): Promise<State | null> {
    const mark = await markOf(userId);
    const here = states.get(userId);
    if (here && still(mark, here.mark)) return here;
    const shared: State | undefined = await recallSealed(`cuenta:${userId}`);
    if (shared) for (const name of EVERYTHING) revive(shared.parts[name].changed);
    if (shared && still(mark, shared.mark)) return remember(states, userId, shared);

    const previous = shared ?? here;
    const [account, ...parts]: [Account | null, ...Part[]] = await Promise.all([
      ask('user', 'findUnique', { where: { id: userId }, select: { id: true, email: true, preferences: true } }),
      ...EVERYTHING.map((name) => readPart(name, userId, previous?.parts[name])),
    ]);
    if (!account) return null;
    const state: State = { mark, account, parts: Object.fromEntries(EVERYTHING.map((name, i) => [name, parts[i]])) as State['parts'] };
    keepSealed(`cuenta:${userId}`, state);
    return remember(states, userId, state);
  }

  /** Cómo está la cuenta. Una petición la ve siempre igual, salvo que escriba algo. */
  function stateOf(userId: string): Promise<State | null> {
    const known = requests.getStore()?.states;
    const state = known?.get(userId) ?? findState(userId);
    known?.set(userId, state);
    return state;
  }

  async function rowsOf(name: Collection, userId: string): Promise<{ from: number; rows: Row[] }> {
    const state = await stateOf(userId);
    if (!state) return { from: 0, rows: [] };
    const key = `${name}:${userId}`;
    let copy = await copyOf(key, state.parts[name].copy);
    if (!copy) {
      // La memoria compartida no promete conservar nada: lo que falte se vuelve a leer.
      state.parts[name] = await readPart(name, userId);
      keepSealed(`cuenta:${userId}`, state);
      copy = (await copyOf(key, state.parts[name].copy))!;
    }
    return { from: copy.from, rows: merge(copy.rows, state.parts[name].changed) };
  }

  /** Todo lo que tiene la cuenta. Quien lo pide puede cambiarlo: es suyo. */
  async function all(name: Collection, userId: string): Promise<Row[]> {
    const { rows } = await rowsOf(name, userId);
    return structuredClone(kept(name).withDeleted ? rows : rows.filter(isActive));
  }

  /** Lo cambiado desde una fecha, borrados incluidos. */
  async function changes(name: Collection, userId: string, since: number): Promise<Row[]> {
    const { from, rows } = await rowsOf(name, userId);
    if (since < from) return find(name, userId, { updatedAt: { gt: new Date(since) } });
    return structuredClone(rows.filter((row) => row.updatedAt.getTime() > since));
  }

  const account = async (id: string): Promise<Account | null> => structuredClone((await stateOf(id))?.account ?? null);
  /** Lee lo nuevo de una cuenta y lo deja a la vista de todos. */
  async function prepare(userId: string) {
    const work = newWork();
    await requests.run(work, () => stateOf(userId));
    await Promise.all(work.saving);
  }

  /** Como las promesas de Prisma, no empieza hasta que alguien la espera: así puede ir dentro de una transacción. */
  function write(model: string, method: string, args: any) {
    const query = () => {
      const work = requests.getStore();
      if (work && WATCHED.has(model)) {
        work.wrote = true;
        const owner = model === 'user' ? args?.where?.id : args?.where?.userId ?? args?.data?.userId ?? args?.create?.userId;
        if (typeof owner === 'string') work.users.add(owner);
      }
      return client[model][method](args);
    };
    const once = async () => {
      const result = await run(query);
      usage.note(sizeOf(result));
      requests.getStore()?.states.clear();
      return result;
    };
    return {
      query,
      then: (done: any, failed: any) => once().then(done, failed),
      catch: (failed: any) => once().catch(failed),
      finally: (after: any) => once().finally(after),
    };
  }

  async function transaction(work: any, options?: unknown) {
    if (!Array.isArray(work)) return client.$transaction(work, options);
    const results: unknown[] = await run(() => client.$transaction(work.map((op) => op.query()), options));
    for (const result of results) usage.note(sizeOf(result));
    requests.getStore()?.states.clear();
    return results;
  }

  const delegate = (model: string) => new Proxy({}, {
    get(_target, method: string) {
      if (typeof client[model][method] !== 'function') return client[model][method];
      if (!READS.has(method)) return (args?: any) => write(model, method, args);
      return async (args?: any) => {
        if (method !== 'findMany' || !(model in COLLECTIONS) || !asksForAll(args)) return ask(model, method, args);
        const rows = await all(model as Collection, args.where.userId);
        for (const row of rows) delete row.sharedLinks;
        return rows.filter(isActive);
      };
    },
  });
  const delegates = new Map<string, unknown>();

  const prisma = new Proxy(database, {
    get(target, key: string) {
      const value = (target as any)[key];
      if (key === '$transaction') return transaction;
      if (value && MODELS.has(key)) return delegates.get(key) ?? remember(delegates, key, delegate(key));
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  return { prisma, all, changes, account, prepare };
}
