import crypto from 'node:crypto';
import { gunzipSync, gzipSync } from 'node:zlib';

/**
 * Memoria que comparten todas las funciones del servidor (la caché de ejecución de Vercel). Lo que se contesta desde
 * aquí no despierta a la base de datos. Puede vaciarse en cualquier momento: nada vive solo aquí.
 */
interface Shared {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown, options?: { ttl?: number; name?: string }): Promise<unknown>;
}

// Fuera de Vercel hay un solo proceso: su memoria ya es la de todos.
const kept = new Map<string, { value: unknown; until: number }>();
const oneProcess: Shared = {
  async get(key) {
    const found = kept.get(key);
    if (found && found.until > Date.now()) return found.value;
    kept.delete(key);
    return undefined;
  },
  async set(key, value, { ttl = 3600 } = {}) {
    if (kept.size > 2000) for (const [name, { until }] of kept) if (until <= Date.now()) kept.delete(name);
    kept.set(key, { value, until: Date.now() + ttl * 1000 });
  },
};

/** Una aplicación que empieza no hereda lo de otra: puede ir con otra base de datos. */
export const startEmpty = () => kept.clear();

const vercel = () => (globalThis as any)[Symbol.for('@vercel/request-context')]?.get?.();

/** La misma que da `getCache` de @vercel/functions. En Vercel, si falta, cada función solo se ve a sí misma: null. */
const memory = (): Shared | null => vercel()?.cache ?? (process.env.VERCEL ? null : oneProcess);

// Lo recordado de una base de datos no vale para otra (al cambiar de proyecto en Neon, por ejemplo).
const nameOf = (key: string) => `v1:${crypto.createHash('sha256').update(process.env.DATABASE_URL ?? '').digest('hex').slice(0, 8)}:${key}`;

/** Está para ir más rápido: si un día tarda, se sigue sin ella. */
const PATIENCE_MS = 1500;
function inTime<Result>(work: Promise<Result>): Promise<Result> {
  let timer: NodeJS.Timeout;
  const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('La memoria compartida no contesta')), PATIENCE_MS); });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

export async function recall(key: string): Promise<unknown> {
  try {
    const shared = memory();
    return (shared && (await inTime(shared.get(nameOf(key))))) ?? undefined;
  } catch {
    return undefined;
  }
}

/** ¿Ha quedado guardado a la vista de las demás funciones? */
export async function keep(key: string, value: unknown, seconds: number): Promise<boolean> {
  try {
    const shared = memory();
    if (shared) await inTime(shared.set(nameOf(key), value, { ttl: seconds, name: 'recordatorios' }));
    return Boolean(shared);
  } catch {
    return false;
  }
}

/** ¿Guarda y devuelve lo que se le da? Sin ella, cada función pregunta a la base de datos por su cuenta. */
export async function memoryWorks(): Promise<boolean> {
  const probe = crypto.randomUUID();
  return (await keep('prueba', probe, 60)) && (await recall('prueba')) === probe;
}

/** Trabajo que puede acabar después de contestar: Vercel congela la función en cuanto sale la respuesta. */
export function later(work: Promise<unknown>) {
  const quiet = work.catch(() => undefined);
  vercel()?.waitUntil?.(quiet);
}

/**
 * Cada cuenta lleva una marca que cambia con cada escritura. Quien pregunta «¿hay algo nuevo?» trae la última que vio
 * y, si sigue siendo la misma, se le contesta sin mirar la base de datos. Caduca por si alguna escritura no la cambió.
 */
const MARK_SECONDS = 3 * 3600;

export async function renewMark(userId: string): Promise<string | null> {
  const mark = crypto.randomUUID();
  for (let attempt = 0; attempt < 2; attempt += 1) if (await keep(`marca:${userId}`, mark, MARK_SECONDS)) return mark;
  return null;
}

/** Hay que pedirla antes de leer: lo que se escriba mientras tanto deja una marca vieja a quien la lleva. */
export async function currentMark(userId: string): Promise<string | null> {
  const known = await recall(`marca:${userId}`);
  return typeof known === 'string' ? known : renewMark(userId);
}

/** ¿Es la primera vez en `seconds`? Para que lo automático no se repita más de la cuenta. */
export async function firstIn(name: string, seconds: number): Promise<boolean> {
  if (await recall(`turno:${name}`)) return false;
  await keep(`turno:${name}`, true, seconds);
  return true;
}

// Lo que es de alguien se guarda comprimido y cifrado con el secreto del servidor.
const keyFrom = (secret: string) => Buffer.from(crypto.hkdfSync('sha256', secret, '', 'shared-copy', 32));

export function seal(value: unknown, secret: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyFrom(secret), iv);
  const body = Buffer.concat([cipher.update(gzipSync(JSON.stringify(value))), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
}

export function unseal(text: unknown, secret: string): unknown {
  if (typeof text !== 'string') return undefined;
  try {
    const raw = Buffer.from(text, 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', keyFrom(secret), raw.subarray(0, 12), { authTagLength: 16 });
    decipher.setAuthTag(raw.subarray(12, 28));
    return JSON.parse(gunzipSync(Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()])).toString('utf8'));
  } catch {
    return undefined;
  }
}
