import express from 'express';
import {
  createUserBackupSnapshot,
  getUserBackupById,
  listUserBackups,
  restoreUserBackupSnapshot,
} from '../services/backupService.js';

export function createBackupsRouter(ctx: any) {
  const router = express.Router();
  const { prisma, authenticateToken, apiLimiter } = ctx;

  router.get('/backups', apiLimiter, authenticateToken, async (req: express.Request, res: express.Response) => {
    try {
      const backups = await listUserBackups(prisma, req.user!.id);
      res.json({ backups });
    } catch (error) {
      console.error('List backups error:', error);
      res.status(500).json({ error: 'No se pudieron consultar las copias de seguridad' });
    }
  });

  router.post('/backups', apiLimiter, authenticateToken, async (req: express.Request, res: express.Response) => {
    try {
      const summary =
        typeof req.body?.summary === 'string' && req.body.summary.trim()
          ? req.body.summary.trim().slice(0, 200)
          : 'Copia manual desde la app';
      const result = await createUserBackupSnapshot(prisma, req.user!.id, 'manual', { summary });
      if (!result.snapshot) {
        return res.status(503).json({ error: 'El almacenamiento de copias en la nube no está disponible todavía' });
      }
      res.status(201).json({ snapshot: result.snapshot });
    } catch (error) {
      console.error('Create backup error:', error);
      res.status(500).json({ error: 'No se pudo crear la copia de seguridad' });
    }
  });

  router.get('/backups/:id', apiLimiter, authenticateToken, async (req: express.Request, res: express.Response) => {
    try {
      const snapshot = await getUserBackupById(prisma, req.user!.id, String(req.params.id || ''));
      if (!snapshot) return res.status(404).json({ error: 'Copia de seguridad no encontrada' });
      res.json({ snapshot });
    } catch (error) {
      console.error('Get backup error:', error);
      res.status(500).json({ error: 'No se pudo descargar la copia de seguridad' });
    }
  });

  router.post('/backups/:id/restore', apiLimiter, authenticateToken, async (req: express.Request, res: express.Response) => {
    try {
      const mode = req.body?.mode === 'replace' ? 'replace' : 'additive';
      const result = await restoreUserBackupSnapshot(prisma, req.user!.id, String(req.params.id || ''), mode);
      res.json({ success: true, mode, ...result });
    } catch (error: any) {
      if (error?.status === 404) return res.status(404).json({ error: error.message });
      console.error('Restore backup error:', error);
      res.status(500).json({ error: 'No se pudo restaurar la copia de seguridad' });
    }
  });

  return router;
}
