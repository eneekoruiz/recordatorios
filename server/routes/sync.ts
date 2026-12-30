import express from 'express';
import jwt from 'jsonwebtoken';
import { getJwtSecret } from '../app.js';
import type { AppContext } from '../context.js';
import { fail, markOf, OVERLAP_MS, startOver, type Collection } from '../db.js';
import { preferencesEqualsFilter, publicPreferences, stripSecurity } from '../security.js';
import { clientIdOf, isMissingTableError, isValidClientId, parseDeletedAt, sanitizePayload, scopedId, shouldApplyIncoming, toClientPayload, tombstone } from '../syncUtils.js';
import { createUserBackupSnapshot } from '../services/backupService.js';


export function createSyncRouter(context: AppContext) {
  const router = express.Router();
  const { 
    prisma, all, changes, account, clients, requireSecret, authenticateToken, claimedSession,
    apiLimiter, publicLimiter, MAX_ITEMS_PER_COLLECTION
  } = context;

  // --- SYNC ---
  const collections = [
    { key: 'tasks', model: 'task' },
    { key: 'cycles', model: 'cycle' },
    { key: 'lists', model: 'list' },
    { key: 'listSections', model: 'listSection' },
  ];

  async function mergePreferencesWithCas(userId: string, incoming: Record<string, unknown>) {
    const incomingRawAt = (incoming as any).updated_at ? new Date((incoming as any).updated_at).getTime() : Date.now();
    const incomingAt = Number.isFinite(incomingRawAt) ? incomingRawAt : Date.now();
    for (let attempt = 0; attempt < 4; attempt++) {
      const existing = await prisma.user.findUnique({ where: { id: userId }, select: { preferences: true } });
      if (!existing) return false;
      const oldPreferences = existing.preferences && typeof existing.preferences === 'object' && !Array.isArray(existing.preferences)
        ? existing.preferences as Record<string, unknown>
        : {};
      const rawOldAt = oldPreferences.updated_at ? new Date(String(oldPreferences.updated_at)).getTime() : 0;
      const oldAt = Number.isFinite(rawOldAt) ? rawOldAt : 0;
      if (incomingAt < oldAt) return false;
      const merged = { ...oldPreferences, ...incoming };
      if (JSON.stringify(merged).length > 50_000) {
        const error: any = new Error('Preferencias demasiado grandes');
        error.status = 413;
        throw error;
      }
      const result = await prisma.user.updateMany({
        where: { id: userId, preferences: preferencesEqualsFilter(existing.preferences) },
        data: { preferences: merged as any },
      });
      if (result.count === 1) return true;
    }
    const error: any = new Error('Las preferencias cambiaron durante la sincronización. Reintenta.');
    error.status = 409;
    throw error;
  }

  /**
   * Prepara las escrituras de una colección respetando propiedad y LWW.
   * Devuelve las operaciones Prisma y los payloads del servidor que ganaron al entrante.
   */
  async function planCollectionWrites(modelName: "task" | "cycle" | "list" | "listSection", userId: string, rawItems: any) {
    const delegate = prisma[modelName] as any;
    const items = (Array.isArray(rawItems) ? rawItems : []).filter(
      (it) => it && typeof it === 'object' && isValidClientId(it.id)
    );
    if (items.length === 0) return { ops: [], stale: [], activeDeletions: 0 };
    if (items.length > MAX_ITEMS_PER_COLLECTION) {
      const err: any = new Error('Demasiados elementos en una sola petición');
      err.status = 413;
      throw err;
    }

    // Deduplicar elementos dentro del mismo lote por clientId asegurando que gane la versión más reciente según LWW
    const deduplicatedMap = new Map<string, any>();
    for (const item of items) {
      const prev = deduplicatedMap.get(item.id);
      if (!prev) {
        deduplicatedMap.set(item.id, item);
      } else {
        const prevPayload = sanitizePayload(prev);
        const currPayload = sanitizePayload(item);
        if (shouldApplyIncoming(currPayload, prevPayload)) {
          deduplicatedMap.set(item.id, item);
        }
      }
    }
    const deduplicatedItems = Array.from(deduplicatedMap.values());

    const clientIds = deduplicatedItems.map((i) => i.id);
    const existingRows = await delegate.findMany({
      where: { userId, id: { in: [...clientIds, ...clientIds.map((id) => scopedId(userId, id))] } },
      select: { id: true, payload: true, deletedAt: true },
    });
    const byClientId = new Map();
    for (const row of existingRows) {
      const cid = clientIdOf(userId, row.id);
      // Si coexistieran fila heredada y fila con ámbito, preferimos la de ámbito.
      if (!byClientId.has(cid) || row.id !== cid) byClientId.set(cid, row);
    }

    const ops = [];
    const stale = [];
    let activeDeletions = 0;
    for (const item of deduplicatedItems) {
      const payload = sanitizePayload(item);
      const deletedAt = parseDeletedAt(payload.deleted_at);
      const existing = byClientId.get(item.id);
      if (existing) {
        if (payload._hard_delete) {
          if (!shouldApplyIncoming(payload, existing.payload)) {
            stale.push(toClientPayload(userId, existing));
            continue;
          }
          if (!existing.deletedAt) activeDeletions += 1;
          const now = new Date();
          ops.push(delegate.update({ where: { id: existing.id }, data: { payload: tombstone(item.id, payload.version, now), deletedAt: now }, select: { id: true } }));
          byClientId.delete(item.id);
          continue;
        }
        if (!shouldApplyIncoming(payload, existing.payload)) {
          stale.push(toClientPayload(userId, existing));
          continue;
        }
        if (!existing.deletedAt && deletedAt) activeDeletions += 1;
        ops.push(delegate.update({ where: { id: existing.id }, data: { payload, deletedAt }, select: { id: true } }));
        byClientId.set(item.id, { id: existing.id, payload, deletedAt });
      } else {
        if (payload._hard_delete) continue;
        const id = scopedId(userId, item.id);
        ops.push(
          delegate.upsert({
            where: { id },
            update: { payload, deletedAt },
            create: { id, userId, payload, deletedAt },
            select: { id: true },
          })
        );
        byClientId.set(item.id, { id, payload, deletedAt });
      }
    }
    return { ops, stale, activeDeletions };
  }

  const ALLOWED_EX_GROUPS = new Set(['multiarticular', 'espalda', 'pecho', 'pierna', 'hombro', 'biceps', 'triceps', 'core']);

  async function planCustomExerciseWrites(userId: string, rawItems: any) {
    const items = (Array.isArray(rawItems) ? rawItems : []).filter(
      (it) => it && typeof it === 'object' && isValidClientId(it.id)
    );
    if (items.length === 0) return { ops: [], stale: [], activeDeletions: 0 };
    if (items.length > MAX_ITEMS_PER_COLLECTION) {
      const err: any = new Error('Demasiados ejercicios personalizados en una sola petición');
      err.status = 413;
      throw err;
    }
    const clientIds = items.map((i) => i.id);
    const existingRows = await prisma.customExercise.findMany({
      where: { userId, id: { in: [...clientIds, ...clientIds.map((id) => scopedId(userId, id))] } },
      select: { id: true, payload: true, deletedAt: true },
    });
    const byClientId = new Map<string, any>();
    for (const row of existingRows) {
      const cid = clientIdOf(userId, row.id);
      if (!byClientId.has(cid) || row.id !== cid) byClientId.set(cid, row);
    }

    const ops: any[] = [];
    const stale: any[] = [];
    for (const item of items) {
      const name = typeof item.name === 'string' ? item.name.trim().slice(0, 100) : '';
      const rawGroup = typeof item.muscleGroup === 'string' ? item.muscleGroup.trim().toLowerCase() : '';
      if (!name || !ALLOWED_EX_GROUPS.has(rawGroup)) continue;
      const payload = sanitizePayload(item);
      const deletedAt = parseDeletedAt(payload.deleted_at);
      const cols = {
        name,
        muscleGroup: rawGroup,
        isCompound: Boolean(item.isCompound) || rawGroup === 'multiarticular',
        equipment: typeof item.equipment === 'string' && item.equipment.trim() ? item.equipment.trim().slice(0, 80) : null,
        notes: typeof item.notes === 'string' && item.notes.trim() ? item.notes.trim().slice(0, 400) : null,
        defaultSets: typeof item.defaultSets === 'number' && Number.isFinite(item.defaultSets) ? Math.round(item.defaultSets) : null,
        defaultRestSec: typeof item.defaultRestSec === 'number' && Number.isFinite(item.defaultRestSec) ? Math.round(item.defaultRestSec) : null,
        payload,
        deletedAt,
      };
      const existing = byClientId.get(item.id);
      if (existing) {
        if (!shouldApplyIncoming(payload, existing.payload || {})) {
          stale.push(toClientPayload(userId, existing));
          continue;
        }
        ops.push(prisma.customExercise.update({ where: { id: existing.id }, data: cols, select: { id: true } }));
        byClientId.set(item.id, { id: existing.id, payload, deletedAt });
      } else {
        if (deletedAt) continue;
        const id = scopedId(userId, item.id);
        ops.push(
          prisma.customExercise.upsert({
            where: { id },
            update: cols,
            create: { id, userId, ...cols },
            select: { id: true },
          })
        );
        byClientId.set(item.id, { id, payload, deletedAt });
      }
    }
    return { ops, stale };
  }

  router.post('/sync/push', apiLimiter, authenticateToken, async (req: express.Request, res: express.Response) => {
    const userId = req.user!.id;
    try {
      // Escudo pre-borrado masivo (ejecutado ANTES de construir cualquier operación de escritura):
      // si este push trae >=5 borrados de tareas activas o >=2 de listas activas, congelamos el estado íntegro previo.
      const incomingTasks = Array.isArray(req.body?.tasks) ? req.body.tasks : [];
      const incomingLists = Array.isArray(req.body?.lists) ? req.body.lists : [];
      const candidateTaskDeletes = incomingTasks
        .filter((it: any) => it && typeof it === 'object' && isValidClientId(it.id) && (it._hard_delete || parseDeletedAt(it.deleted_at)))
        .map((it: any) => it.id);
      const candidateListDeletes = incomingLists
        .filter((it: any) => it && typeof it === 'object' && isValidClientId(it.id) && (it._hard_delete || parseDeletedAt(it.deleted_at)))
        .map((it: any) => it.id);

      if (candidateTaskDeletes.length >= 5 || candidateListDeletes.length >= 2) {
        try {
          const [activeTaskMatches, activeListMatches] = await Promise.all([
            candidateTaskDeletes.length >= 5
              ? prisma.task.findMany({
                  where: {
                    userId,
                    deletedAt: null,
                    id: { in: [...candidateTaskDeletes, ...candidateTaskDeletes.map((id: string) => scopedId(userId, id))] },
                  },
                  select: { id: true },
                })
              : [],
            candidateListDeletes.length >= 2
              ? prisma.list.findMany({
                  where: {
                    userId,
                    deletedAt: null,
                    id: { in: [...candidateListDeletes, ...candidateListDeletes.map((id: string) => scopedId(userId, id))] },
                  },
                  select: { id: true },
                })
              : [],
          ]);
          if (activeTaskMatches.length >= 5 || activeListMatches.length >= 2) {
            await createUserBackupSnapshot(prisma, userId, 'pre_mass_delete', {
              summary: `Escudo automático previo a borrado (${activeTaskMatches.length} tareas, ${activeListMatches.length} listas)`,
            });
          }
        } catch (backupErr) {
          console.error('Pre-mass-delete snapshot warning:', backupErr);
        }
      }

      const transaction: any[] = [];
      const stale: Record<string, any> = {};
      let preferenceCompareIndex = -1;
      let incomingPreferences: Record<string, unknown> | undefined;
      for (const { key, model } of collections) {
        const plan = await planCollectionWrites(model as any, userId, req.body?.[key]);
        transaction.push(...plan.ops);
        if (plan.stale.length) stale[key] = plan.stale;
      }
      if (Array.isArray(req.body?.customExercises)) {
        try {
          const exPlan = await planCustomExerciseWrites(userId, req.body.customExercises);
          transaction.push(...exPlan.ops);
          if (exPlan.stale.length) stale.customExercises = exPlan.stale;
        } catch (err) {
          if (!isMissingTableError(err)) throw err;
        }
      }

      // El cliente nunca escribe los datos de seguridad (2FA, versión de sesión…): se descartan.
      const preferences = req.body?.preferences && typeof req.body.preferences === 'object' && !Array.isArray(req.body.preferences)
        ? stripSecurity(req.body.preferences)
        : undefined;
      if (preferences) {
        if (JSON.stringify(preferences).length > 50_000) {
          return res.status(413).json({ error: 'Preferencias demasiado grandes' });
        }
        const existing = await prisma.user.findUnique({ where: { id: userId }, select: { preferences: true } });
        const oldPreferences = existing?.preferences && typeof existing.preferences === 'object' && !Array.isArray(existing.preferences)
          ? existing.preferences as Record<string, unknown>
          : {};
        const rawOldAt = oldPreferences.updated_at ? new Date(String(oldPreferences.updated_at)).getTime() : 0;
        const oldAt = Number.isFinite(rawOldAt) ? rawOldAt : 0;
        const rawIncomingAt = (preferences as any).updated_at ? new Date((preferences as any).updated_at).getTime() : Date.now();
        const incomingAt = Number.isFinite(rawIncomingAt) ? rawIncomingAt : Date.now();
        if (incomingAt >= oldAt && existing) {
          const merged = { ...oldPreferences, ...preferences };
          if (JSON.stringify(merged).length > 50_000) {
            return res.status(413).json({ error: 'Preferencias demasiado grandes' });
          }
          incomingPreferences = preferences;
          preferenceCompareIndex = transaction.length;
          transaction.push(prisma.user.updateMany({
            where: { id: userId, preferences: preferencesEqualsFilter(existing.preferences) },
            data: { preferences: merged },
          }));
        }
      }

      if (transaction.length > 0) {
        const results = await prisma.$transaction(transaction);
        if (preferenceCompareIndex >= 0 && (results[preferenceCompareIndex] as any)?.count === 0 && incomingPreferences) {
          await mergePreferencesWithCas(userId, incomingPreferences);
        }
      }
      res.json({ success: true, applied: transaction.length, stale });

      const userClients = clients.get(userId);
      if (userClients && transaction.length > 0) {
        for (const client of userClients) client.write('data: check_sync\n\n');
      }
    } catch (error: any) {
      console.error('Push error:', error);
      fail(res, error, error.status || 500, error.status ? error.message : 'Error sincronizando datos');
    }
  });

  /**
   * Lo normal es que no haya nada nuevo. Quien trae la marca de su última descarga (`mark`) y sigue siendo la de la
   * cuenta se va con esa respuesta, sin despertar a la base de datos. `fresh=1` (sincronizar a mano) siempre la mira.
   */
  const nothingNew = async (req: express.Request, res: express.Response, next: express.NextFunction): Promise<void> => {
    const mark = typeof req.query.mark === 'string' ? req.query.mark : '';
    const session = mark && req.query.fresh !== '1' ? claimedSession(req) : null;
    if (session?.fresh && (await markOf(session.id)) === mark) res.json({ unchanged: true, mark });
    else next();
  };

  router.get('/sync/pull', apiLimiter, nothingNew, authenticateToken, async (req: express.Request, res: express.Response) => {
    const userId = req.user!.id;
    if (req.query.fresh === '1') startOver(userId);
    const rawToken = Number.parseInt(String(req.query.lastToken || '0'), 10);
    const lastToken = Number.isFinite(rawToken) && rawToken > 0 ? rawToken : 0;
    const isFull = lastToken === 0;
    // Preferimos reenviar algún registro (LWW lo hace inocuo) antes que perder el que se está guardando ahora.
    const serverTime = Date.now() - OVERLAP_MS;

    try {
      const rowsOf = (collection: Collection) => (isFull ? all(collection, userId) : changes(collection, userId, lastToken));
      const mark = await markOf(userId);
      const [owner, tasks, cycles, ownLists, documents, listSections, customExercises] = await Promise.all([
        account(userId),
        rowsOf('task'),
        rowsOf('cycle'),
        rowsOf('list'),
        // La app no usa los documentos del asistente (`docs=0`), y pesan más que todo lo demás.
        req.query.docs === '0' ? [] : rowsOf('document'),
        rowsOf('listSection'),
        rowsOf('customExercise'),
      ]);
      const lists = [...ownLists, ...documents];

      const toClient = (rows: any[]) => rows.map((r: any) => toClientPayload(userId, r));
      const toClientExercise = (rows: any[]) => rows.map((r: any) => ({
        ...toClientPayload(userId, r),
        name: r.name,
        muscleGroup: r.muscleGroup,
        isCompound: Boolean(r.isCompound),
        equipment: r.equipment ?? undefined,
        notes: r.notes ?? undefined,
        defaultSets: r.defaultSets ?? undefined,
        defaultRestSec: r.defaultRestSec ?? undefined,
      }));
      const toIds = (rows: any[]) => rows.map((r: any) => clientIdOf(userId, r.id));
      // Qué hay en total solo se dice en la descarga completa: lo borrado ya llega con lo que ha cambiado.
      const listTaskCounts: Record<string, number> = {};
      for (const r of isFull ? tasks : []) {
        const pl = r.payload && typeof r.payload === 'object' ? r.payload : null;
        if (!pl || pl.deleted_at) continue;
        const cat = typeof pl.categoryId === 'string' && pl.categoryId
          ? pl.categoryId
          : (typeof pl.category_id === 'string' && pl.category_id ? pl.category_id : null);
        if (cat) listTaskCounts[cat] = (listTaskCounts[cat] || 0) + 1;
      }

      res.json({
        tasks: toClient(tasks),
        cycles: toClient(cycles),
        lists: toClient(lists),
        listSections: toClient(listSections),
        customExercises: toClientExercise(customExercises),
        ...(isFull && {
          activeTaskIds: toIds(tasks),
          activeListIds: toIds(lists),
          activeSectionIds: toIds(listSections),
          activeCustomExerciseIds: toIds(customExercises),
        }),
        preferences: publicPreferences(owner?.preferences),
        serverTime,
        mark,
        // Sin una marca que comparar, cada pregunta despierta a la base de datos: que sean pocas.
        ...(mark === null && { next: 300 }),
        snapshot: isFull
          ? { isFull, counts: { tasks: tasks.length, lists: lists.length, listSections: listSections.length }, listTaskCounts }
          : { isFull },
      });
    } catch (error: any) {
      console.error('Pull error:', error);
      fail(res, error, 500, 'Error obteniendo datos');
    }
  });

  // Tiempo real por SSE. En Vercel (funciones efímeras) no es viable mantener conexiones
  // abiertas ni compartir memoria entre instancias: respondemos 204 y el cliente se queda
  // con el sondeo periódico + sincronización al volver a la pestaña.
  // El EventSource no puede mandar cabeceras, y poner el token de sesión (30 días) en la URL lo
  // dejaría en logs y proxies. En su lugar, el cliente pide un ticket de 60 s y un solo propósito.
  const onlyWithRealtime: express.RequestHandler = (_req, res, next) => (process.env.VERCEL ? void res.status(204).end() : next());
  router.post('/sync/live-ticket', onlyWithRealtime, apiLimiter, authenticateToken, (req: express.Request, res: express.Response) => {
    const secret = requireSecret(res);
    if (!secret) return;
    const ticket = jwt.sign({ sub: req.user!.id, purpose: 'live' }, secret, { expiresIn: '60s', algorithm: 'HS256' });
    res.json({ ticket });
  });

  router.get('/sync/live', publicLimiter, async (req: express.Request, res: express.Response) => {
    if (process.env.VERCEL) return res.status(204).end();
    const secret = getJwtSecret();
    const ticket = typeof req.query.ticket === 'string' ? req.query.ticket : null;
    if (!ticket || !secret) return res.sendStatus(401);

    let userId;
    try {
      const payload = jwt.verify(ticket, secret, { algorithms: ['HS256'] });
      if (typeof payload === 'string' || payload?.purpose !== 'live' || !(payload as any).sub) return res.sendStatus(401);
      const user = await prisma.user.findUnique({ where: { id: String((payload as any).sub) }, select: { id: true } });
      if (!user) return res.sendStatus(401);
      userId = user.id;
    } catch {
      return res.sendStatus(401);
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    res.write('data: connected\n\n');

    if (!clients.has(userId)) clients.set(userId, new Set());
    clients.get(userId)!.add(res);

    const heartbeat = setInterval(() => res.write(': ping\n\n'), 20000);
    req.on('close', () => {
      clearInterval(heartbeat);
      const set = clients.get(userId);
      if (set) {
        set.delete(res);
        if (set.size === 0) clients.delete(userId);
      }
    });
  });


  return router;
}
