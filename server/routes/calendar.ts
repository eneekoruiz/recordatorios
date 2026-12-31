import express from 'express';
import type { AppContext } from '../context.js';
import { buildCalendarFeed, calendarFeedToken, userIdFromCalendarFeedToken } from '../calendarFeed.js';

// Calendario: la PWA manda y el calendario del sistema avisa (ver
// docs/calendario-apple.md). GET /calendar/feed-url devuelve la URL de
// suscripción del usuario; GET /calendar/:token.ics sirve el feed ICS.
export function createCalendarRouter(context: AppContext) {
  const router = express.Router();
  const { prisma, authenticateToken, apiLimiter, publicLimiter, requireSecret } = context;

  router.get('/calendar/feed-url', apiLimiter, authenticateToken, (req: express.Request, res: express.Response) => {
    const secret = requireSecret(res);
    if (!secret) return;
    const token = calendarFeedToken(req.user!.id, secret);
    res.json({ path: `/api/calendar/${token}.ics` });
  });

  router.get('/calendar/:token.ics', publicLimiter, async (req: express.Request, res: express.Response) => {
    const secret = requireSecret(res);
    if (!secret) return;
    const userId = userIdFromCalendarFeedToken(String(req.params.token || ''), secret);
    if (!userId) return res.status(404).json({ error: 'Calendario no encontrado' });
    try {
      // ETag barato (conteo + última actualización) antes de traer payloads:
      // los clientes refrescan cada hora y no hay que quemar egress de Neon.
      const agg = await prisma.task.aggregate({
        where: { userId, deletedAt: null },
        _count: { _all: true },
        _max: { updatedAt: true },
      });
      const etag = `"cal-${agg._count._all}-${agg._max.updatedAt?.getTime() ?? 0}"`;
      res.setHeader('ETag', etag);
      res.setHeader('Cache-Control', 'private, max-age=900');
      if (req.headers['if-none-match'] === etag) return res.status(304).end();

      const tasks = await prisma.task.findMany({
        where: { userId, deletedAt: null },
        select: { id: true, payload: true, updatedAt: true },
      });
      res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
      res.send(buildCalendarFeed(tasks as any));
    } catch (err) {
      console.error('Calendar feed error:', err);
      res.status(500).json({ error: 'No se pudo generar el calendario' });
    }
  });

  return router;
}
