import { keep, recall } from './shared.js';

/**
 * Cuánto lleva gastado este mes la base de datos. El plan gratuito de Neon la para hasta el mes siguiente al llegar a
 * cualquiera de sus dos topes, y no avisa: 5 GB de datos que salen de ella y 100 horas de cómputo, que son 400
 * encendida con el tamaño más pequeño. Es una cuenta aproximada, hecha aquí con lo que devuelve cada consulta.
 */
const AWAKE_SECONDS = 5 * 60; // Sin consultas, Neon se duerme a los cinco minutos.
const QUERY_OVERHEAD = 350;
const SETTLE_BYTES = 256 * 1024;
const SETTLE_MS = 60_000;
const REREAD_MS = 10 * 60_000;

export interface Usage {
  month: string;
  bytes: number;
  seconds: number;
  /** Sin topes conocidos (una base de datos propia) no hay nada que vigilar. */
  limits: { bytes: number; seconds: number } | null;
  /** De 0 a 1, lo más gastado de los dos. */
  share: number;
}

function monthlyLimits() {
  const gigabytes = Number(process.env.DB_MONTHLY_GB) || 0;
  const hours = Number(process.env.DB_MONTHLY_HOURS) || 0;
  if (!gigabytes && !hours && !/\.neon\.tech\b/.test(process.env.DATABASE_URL || '')) return null;
  return { bytes: (gigabytes || 5) * 1024 ** 3, seconds: (hours || 400) * 3600 };
}

/** `last`: cuándo fue la última consulta de todas las funciones. */
interface Total { month: string; bytes: number; seconds: number; last: number }

/** De una consulta a la siguiente sigue despierta, cinco minutos como mucho. */
const awakeBetween = (from: number, to: number) => Math.max(0, Math.min((to - from) / 1000, AWAKE_SECONDS));

export function createUsage(prisma: any) {
  const nothing = { bytes: 0, seconds: 0, first: 0, last: 0 };
  let pending = { ...nothing };
  let known: Total | null = null;
  let knownAt = 0;
  let settledAt = 0;

  const monthOf = (now: number) => new Date(now).toISOString().slice(0, 7);
  const key = (month: string, what: string) => `uso:${month}:${what}`;

  /** `ask`: si nadie recuerda el total, se le pregunta a la base de datos. */
  async function read(ask = false, now = Date.now()): Promise<Usage> {
    const month = monthOf(now);
    if (known?.month !== month || now - knownAt > REREAD_MS) {
      const shared = (await recall('uso')) as Total | undefined;
      known = shared?.month === month ? shared : known?.month === month ? known : null;
      knownAt = now;
      if (!known && ask && prisma?.rateLimit) {
        const rows: { key: string; count: number }[] = await prisma.rateLimit.findMany({ where: { key: { in: [key(month, 'kb'), key(month, 's')] } } }).catch(() => []);
        const count = (what: string) => rows.find((row) => row.key === key(month, what))?.count ?? 0;
        known = { month, bytes: count('kb') * 1024, seconds: count('s'), last: 0 };
      }
    }
    const bytes = (known?.bytes ?? 0) + pending.bytes;
    const seconds = (known?.seconds ?? 0) + pending.seconds;
    const limits = monthlyLimits();
    const share = limits ? Math.max(bytes / limits.bytes, seconds / limits.seconds) : 0;
    return { month, bytes, seconds, limits, share };
  }

  return {
    read,
    note(bytes: number, now = Date.now()) {
      pending.bytes += bytes + QUERY_OVERHEAD;
      if (pending.last) pending.seconds += awakeBetween(pending.last, now);
      pending.first ||= now;
      pending.last = now;
    },
    due: (now = Date.now()) => Boolean(prisma?.rateLimit && pending.last && monthlyLimits()) && (now - settledAt >= SETTLE_MS || pending.bytes >= SETTLE_BYTES),
    /** Lo apunta en la propia base de datos, aprovechando que ya está despierta. */
    async settle(now = Date.now()) {
      const month = monthOf(now);
      const spent = pending;
      pending = { ...nothing };
      settledAt = now;
      const last = ((await recall('uso')) as Total | undefined)?.last ?? 0;
      spent.seconds += awakeBetween(last, spent.first);
      // Las filas caducadas de esta tabla se borran solas: estas aguantan hasta que acaba el mes siguiente.
      const today = new Date(now);
      const resetAt = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 2, 1));
      const add = async (what: string, amount: number): Promise<number> => (await prisma.rateLimit.upsert({
        where: { key: key(month, what) },
        create: { key: key(month, what), count: amount, resetAt },
        update: { count: { increment: amount } },
        select: { count: true },
      })).count;
      try {
        const [kilobytes, seconds] = await Promise.all([add('kb', Math.ceil(spent.bytes / 1024)), add('s', Math.round(spent.seconds))]);
        known = { month, bytes: kilobytes * 1024, seconds, last: Math.max(last, spent.last) };
        knownAt = now;
        await keep('uso', known, 40 * 86_400);
      } catch {
        // No contesta: ya se apuntará con lo siguiente.
        pending.bytes += spent.bytes;
        pending.seconds += spent.seconds;
      }
    },
  };
}

export type UsageMeter = ReturnType<typeof createUsage>;
