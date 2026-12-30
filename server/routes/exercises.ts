import crypto from 'node:crypto';
import express from 'express';
import type { AppContext } from '../context.js';
import { fail } from '../db.js';
import { clientIdOf, isMissingTableError, isValidClientId, parseDeletedAt, sanitizePayload, scopedId } from '../syncUtils.js';

export const ALLOWED_MUSCLE_GROUPS = new Set([
  'multiarticular',
  'espalda',
  'pecho',
  'pierna',
  'hombro',
  'biceps',
  'triceps',
  'core',
]);

function rowToClientExercise(userId: string, row: any) {
  const basePayload = row.payload && typeof row.payload === 'object' ? row.payload : {};
  const cid = clientIdOf(userId, row.id);
  return {
    ...basePayload,
    id: cid,
    user_id: userId,
    name: row.name,
    muscleGroup: row.muscleGroup,
    isCompound: Boolean(row.isCompound),
    equipment: row.equipment ?? basePayload.equipment ?? undefined,
    notes: row.notes ?? basePayload.notes ?? undefined,
    defaultSets: row.defaultSets ?? basePayload.defaultSets ?? undefined,
    defaultRestSec: row.defaultRestSec ?? basePayload.defaultRestSec ?? undefined,
    created_at: basePayload.created_at || (row.createdAt instanceof Date ? row.createdAt.toISOString() : new Date().toISOString()),
    updated_at: basePayload.updated_at || (row.updatedAt instanceof Date ? row.updatedAt.toISOString() : new Date().toISOString()),
    deleted_at: row.deletedAt ? (row.deletedAt instanceof Date ? row.deletedAt.toISOString() : String(row.deletedAt)) : undefined,
    version: typeof basePayload.version === 'number' ? basePayload.version : 1,
  };
}

export function createExercisesRouter(context: AppContext) {
  const router = express.Router();
  const { prisma, authenticateToken, apiLimiter } = context;

  router.get('/exercises/custom', apiLimiter, authenticateToken, async (req: express.Request, res: express.Response) => {
    const userId = req.user!.id;
    const rawGroup = typeof req.query.muscleGroup === 'string' ? req.query.muscleGroup.trim().toLowerCase() : '';
    try {
      const where: Record<string, any> = { userId, deletedAt: null };
      if (rawGroup) {
        if (!ALLOWED_MUSCLE_GROUPS.has(rawGroup)) {
          return res.status(400).json({ error: 'Grupo muscular no válido.' });
        }
        where.muscleGroup = rawGroup;
      }
      const rows = await prisma.customExercise.findMany({ where });
      const exercises = rows
        .map((row: any) => rowToClientExercise(userId, row))
        .sort((a: any, b: any) => a.name.localeCompare(b.name, 'es'));
      res.json({ exercises });
    } catch (error) {
      if (isMissingTableError(error)) {
        return res.json({ exercises: [] });
      }
      console.error('Error fetching custom exercises:', error);
      fail(res, error, 500, 'No se pudieron recuperar los ejercicios personalizados.');
    }
  });

  router.post('/exercises/custom', apiLimiter, authenticateToken, async (req: express.Request, res: express.Response) => {
    const userId = req.user!.id;
    const rawName = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const rawGroup = typeof req.body?.muscleGroup === 'string' ? req.body.muscleGroup.trim().toLowerCase() : '';
    if (rawName.length < 2 || rawName.length > 100) {
      return res.status(400).json({ error: 'El nombre del ejercicio debe tener entre 2 y 100 caracteres.' });
    }
    if (!ALLOWED_MUSCLE_GROUPS.has(rawGroup)) {
      return res.status(400).json({ error: 'Grupo muscular no válido.' });
    }

    const rawId = typeof req.body?.id === 'string' && isValidClientId(req.body.id)
      ? req.body.id
      : `custom_ex_${crypto.randomUUID()}`;
    const isCompound = Boolean(req.body?.isCompound) || rawGroup === 'multiarticular';
    const equipment = typeof req.body?.equipment === 'string' && req.body.equipment.trim() ? req.body.equipment.trim().slice(0, 80) : null;
    const notes = typeof req.body?.notes === 'string' && req.body.notes.trim() ? req.body.notes.trim().slice(0, 400) : null;
    const defaultSets = typeof req.body?.defaultSets === 'number' && Number.isFinite(req.body.defaultSets)
      ? Math.max(1, Math.min(12, Math.round(req.body.defaultSets)))
      : null;
    const defaultRestSec = typeof req.body?.defaultRestSec === 'number' && Number.isFinite(req.body.defaultRestSec)
      ? Math.max(15, Math.min(600, Math.round(req.body.defaultRestSec)))
      : null;
    const nowIso = new Date().toISOString();
    const version = typeof req.body?.version === 'number' && req.body.version > 0 ? Math.round(req.body.version) : 1;

    const payload = sanitizePayload({
      id: rawId,
      user_id: userId,
      name: rawName,
      muscleGroup: rawGroup,
      isCompound,
      equipment: equipment ?? undefined,
      notes: notes ?? undefined,
      defaultSets: defaultSets ?? undefined,
      defaultRestSec: defaultRestSec ?? undefined,
      created_at: typeof req.body?.created_at === 'string' ? req.body.created_at : nowIso,
      updated_at: nowIso,
      deleted_at: parseDeletedAt(req.body?.deleted_at)?.toISOString() ?? undefined,
      version,
    });

    try {
      const id = scopedId(userId, rawId);
      const saved = await prisma.customExercise.upsert({
        where: { id },
        update: {
          name: rawName,
          muscleGroup: rawGroup,
          isCompound,
          equipment,
          notes,
          defaultSets,
          defaultRestSec,
          payload,
          deletedAt: null,
        },
        create: {
          id,
          userId,
          name: rawName,
          muscleGroup: rawGroup,
          isCompound,
          equipment,
          notes,
          defaultSets,
          defaultRestSec,
          payload,
          deletedAt: null,
        },
      });
      res.status(201).json({ exercise: rowToClientExercise(userId, saved) });
    } catch (error) {
      if (isMissingTableError(error)) {
        return res.status(503).json({ error: 'El catálogo de ejercicios personalizados aún se está inicializando en el servidor.' });
      }
      console.error('Error saving custom exercise:', error);
      fail(res, error, 500, 'No se pudo guardar el ejercicio personalizado.');
    }
  });

  router.delete('/exercises/custom/:id', apiLimiter, authenticateToken, async (req: express.Request, res: express.Response) => {
    const userId = req.user!.id;
    const rawId = String(req.params.id || '');
    if (!isValidClientId(rawId)) {
      return res.status(400).json({ error: 'Identificador inválido.' });
    }
    try {
      const dbId = scopedId(userId, rawId);
      const existing = await prisma.customExercise.findFirst({ where: { id: dbId, userId } });
      if (!existing) {
        return res.status(404).json({ error: 'Ejercicio no encontrado.' });
      }
      const deletedAt = new Date();
      const basePayload = existing.payload && typeof existing.payload === 'object' ? existing.payload : {};
      await prisma.customExercise.update({
        where: { id: dbId },
        data: {
          deletedAt,
          payload: {
            ...basePayload,
            deleted_at: deletedAt.toISOString(),
            updated_at: deletedAt.toISOString(),
            version: (typeof (basePayload as any).version === 'number' ? (basePayload as any).version : 1) + 1,
          },
        },
      });
      res.json({ success: true, id: rawId });
    } catch (error) {
      if (isMissingTableError(error)) {
        return res.status(503).json({ error: 'El catálogo de ejercicios personalizados aún se está inicializando en el servidor.' });
      }
      console.error('Error deleting custom exercise:', error);
      fail(res, error, 500, 'No se pudo eliminar el ejercicio personalizado.');
    }
  });

  return router;
}
