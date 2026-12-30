import express from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import type { AppContext } from '../context.js';
import { fail, OVERLAP_MS } from '../db.js';
import { clientIdOf, isMissingTableError, MAX_ID_LENGTH, scopedId } from '../syncUtils.js';

/**
 * Diario: lo que va con fecha y no es una tarea (peso y medidas, ánimo, lo hablado con Helen…).
 * Cada entrada la escribe quien quiera (la app o Helen) con su `id`, y gana la de `updatedAt` más reciente.
 */
export const MAX_JOURNAL_BATCH = 200;
const MAX_PAGE = 500;
const MAX_TEXT = 4000;
const MAX_DATA_BYTES = 8 * 1024;
const MAX_ENTRIES_PER_USER = 100_000;

const KIND = '[a-z-]{1,30}';
const when = z.union([z.string().min(1).max(40), z.number()]).transform((value) => new Date(value)).pipe(z.date().min(new Date('1900-01-01')).max(new Date('9999-12-31')));

const entrySchema = z.object({
  id: z.string().min(1).max(MAX_ID_LENGTH),
  kind: z.string().regex(new RegExp(`^${KIND}$`)),
  at: when,
  // Lo que pase del tope se recorta (sin partir un emoji por la mitad): mejor una frase corta que perderla.
  text: z.string().nullish().transform((text) => (text ?? '').replaceAll('\0', '').slice(0, MAX_TEXT).replace(/[\uD800-\uDBFF]$/, '')),
  data: z.record(z.string(), z.unknown()).nullish().transform((data) => data ?? {}).refine((data) => {
    const json = JSON.stringify(data);
    return Buffer.byteLength(json) <= MAX_DATA_BYTES && !json.includes('\\u0000'); // PostgreSQL no admite el carácter nulo
  }),
  updatedAt: when,
  deleted: z.boolean().optional(),
});
const batchSchema = z.object({ entries: z.array(entrySchema).max(MAX_JOURNAL_BATCH) });
const querySchema = z.object({
  kind: z.string().regex(new RegExp(`^${KIND}(,${KIND}){0,19}$`)).optional(),
  since: z.coerce.number().int().min(0).max(8.64e15).optional(),
  from: when.optional(),
  to: when.optional(),
  q: z.string().optional(),
  limit: z.coerce.number().int().min(1).default(100),
});

export type JournalInput = z.infer<typeof entrySchema>;

const fold = (text: string) => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export const toClientEntry = (userId: string, row: any) => ({
  id: clientIdOf(userId, row.id),
  kind: row.kind,
  at: new Date(row.at).toISOString(),
  text: row.text,
  data: row.data,
  updatedAt: new Date(row.updatedAt).toISOString(),
  deleted: Boolean(row.deletedAt),
});

/** Guarda un lote de entradas válidas. Devuelve cuántas se quedan y las que ya eran más nuevas en el servidor. */
export async function saveJournalEntries(prisma: any, userId: string, incoming: JournalInput[], attempt = 0): Promise<{ saved: number; stale: ReturnType<typeof toClientEntry>[] }> {
  // Si la misma entrada viene dos veces, cuenta la más reciente.
  const entries = new Map<string, JournalInput>();
  for (const entry of incoming) {
    const previous = entries.get(entry.id);
    if (!previous || entry.updatedAt >= previous.updatedAt) entries.set(entry.id, entry);
  }
  const rows = await prisma.journalEntry.findMany({ where: { userId, id: { in: [...entries.keys()].map((id) => scopedId(userId, id)) } } });
  const known = new Map<string, any>(rows.map((row: any) => [clientIdOf(userId, row.id), row]));

  const now = Date.now();
  const toRow = (entry: JournalInput, index: number) => ({
    kind: entry.kind,
    at: entry.at,
    // De lo borrado solo queda la marca: ni el texto ni los datos.
    text: entry.deleted ? '' : entry.text,
    search: entry.deleted ? '' : fold(entry.text),
    data: (entry.deleted ? {} : entry.data) as any,
    updatedAt: entry.updatedAt,
    // Un milisegundo entre una y otra: `since` puede cortar un lote por la mitad sin saltarse ninguna.
    savedAt: new Date(now + index),
    deletedAt: entry.deleted ? entry.updatedAt : null,
  });
  const stale: ReturnType<typeof toClientEntry>[] = [];
  const created: any[] = [];
  const updated: any[] = [];
  [...entries.values()].forEach((entry, index) => {
    const row = known.get(entry.id);
    const id = scopedId(userId, entry.id);
    if (!row) created.push({ id, userId, ...toRow(entry, index) });
    else if (new Date(row.updatedAt) > entry.updatedAt) stale.push(toClientEntry(userId, row));
    else updated.push({ where: { id, userId, updatedAt: { lte: entry.updatedAt } }, data: toRow(entry, index) });
  });
  if (created.length > 0 && (await prisma.journalEntry.count({ where: { userId } })) + created.length > MAX_ENTRIES_PER_USER) {
    throw Object.assign(new Error('El diario está lleno.'), { status: 413 });
  }

  let saved = 0;
  try {
    const results: { count: number }[] = await prisma.$transaction([
      ...(created.length > 0 ? [prisma.journalEntry.createMany({ data: created })] : []),
      ...updated.map((change) => prisma.journalEntry.updateMany(change)),
    ]);
    saved = results.reduce((total, { count }) => total + count, 0);
  } catch (error: any) {
    if (error?.code !== 'P2002' || attempt >= 3) throw error;
  }
  // Alguien ha escrito a la vez alguna de estas entradas: se vuelve a mirar quién gana.
  if (saved < created.length + updated.length && attempt < 3) return saveJournalEntries(prisma, userId, incoming, attempt + 1);
  return { saved, stale };
}

export function createJournalRouter(context: AppContext) {
  const router = express.Router();
  const { prisma, authenticateToken } = context;
  // Aparte del resto de la API: subir un historial entero no gasta lo que necesita la sincronización.
  const journalLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 600, standardHeaders: true, legacyHeaders: false, message: { error: 'Demasiadas peticiones. Espera un momento.' } });

  router.post('/journal', journalLimiter, authenticateToken, async (req: express.Request, res: express.Response) => {
    const parsed = batchSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: `Entradas del diario no válidas (${parsed.error.issues[0]?.path.join('.') || 'entries'}).` });
    try {
      res.json(await saveJournalEntries(prisma, req.user!.id, parsed.data.entries));
    } catch (error: any) {
      if (isMissingTableError(error)) return res.status(503).json({ error: 'El diario aún se está preparando en el servidor.' });
      if (!error?.status) console.error('Journal save error:', error);
      fail(res, error, error?.status || 500, error?.status ? error.message : 'No se pudo guardar en el diario.');
    }
  });

  router.get('/journal', journalLimiter, authenticateToken, async (req: express.Request, res: express.Response) => {
    const parsed = querySchema.safeParse(req.query);
    if (!parsed.success) return res.status(400).json({ error: `Consulta del diario no válida (${parsed.error.issues[0]?.path.join('.')}).` });
    const userId = req.user!.id;
    const { kind, since, from, to, q } = parsed.data;
    const limit = Math.min(parsed.data.limit, MAX_PAGE);
    // Solo letras y números: así `%` y `_` no hacen de comodín y «74,5» se encuentra igual que «74.5».
    const words = fold((q || '').slice(0, 200)).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    // El mismo margen que /sync/pull: mejor repetir alguna entrada que saltarse la que se está guardando ahora.
    const serverTime = Date.now() - OVERLAP_MS;
    try {
      const rows = await prisma.journalEntry.findMany({
        where: {
          userId,
          ...(kind ? { kind: { in: kind.split(',') } } : {}),
          ...(from || to ? { at: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}),
          ...(since === undefined ? { deletedAt: null } : { savedAt: { gt: new Date(since) } }),
          ...(words.length > 0 ? { AND: words.map((word) => ({ search: { contains: word } })) } : {}),
        },
        orderBy: since === undefined ? { at: 'desc' } : { savedAt: 'asc' },
        take: limit,
      });
      res.json({
        entries: rows.map((row) => toClientEntry(userId, row)),
        // Con `since` y la página llena quedan más: la siguiente petición sigue desde la última devuelta.
        serverTime: since !== undefined && rows.length === limit ? rows[rows.length - 1].savedAt.getTime() - 1 : serverTime,
      });
    } catch (error) {
      if (isMissingTableError(error)) return res.json({ entries: [], serverTime: 0 });
      console.error('Journal read error:', error);
      fail(res, error, 500, 'No se pudo leer el diario.');
    }
  });

  return router;
}
