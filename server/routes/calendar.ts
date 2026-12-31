import express from 'express';
import rateLimit from 'express-rate-limit';
import type { AppContext } from '../context.js';
import { buildCalendarFeed, calendarFeedToken, userIdFromCalendarFeedToken } from '../calendarFeed.js';
import { fail, markOf } from '../db.js';
import { safeTimeZone } from '../notifications.js';
import { clientIdOf } from '../syncUtils.js';

/** La dirección para suscribirse (con sesión) y el calendario que hay detrás (sin ella). */
export function createCalendarRouter({ all, account, authenticateToken, requireSecret }: AppContext) {
  const router = express.Router();
  const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 300, standardHeaders: true, legacyHeaders: false, message: { error: 'Demasiadas peticiones. Espera un momento.' } });

  router.get('/calendar/feed-url', limiter, authenticateToken, (req: express.Request, res: express.Response) => {
    const secret = requireSecret(res);
    if (secret) res.json({ path: `/api/calendar/${calendarFeedToken(req.user!.id, secret)}.ics` });
  });

  router.get('/calendar/:token.ics', limiter, async (req: express.Request, res: express.Response) => {
    const secret = requireSecret(res);
    if (!secret) return;
    const userId = userIdFromCalendarFeedToken(String(req.params.token), secret);
    try {
      const user = userId && await account(userId);
      if (!user) return res.status(404).json({ error: 'Calendario no encontrado' });
      // Pregunta cada hora, haya cambios o no: si no los hay, se contesta sin despertar a la base de datos.
      const mark = await markOf(user.id);
      const etag = mark && `"${mark}"`;
      if (etag) res.setHeader('ETag', etag);
      res.setHeader('Cache-Control', 'private, max-age=900');
      if (etag && req.headers['if-none-match']?.replace(/^W\//, '') === etag) return res.status(304).end();
      const { timeZone, timezone } = (user.preferences ?? {}) as Record<string, string>;
      const tasks = new Map((await all('task', user.id)).filter((row) => !row.deletedAt).map((row) => [clientIdOf(user.id, row.id), row.payload]));
      res.type('text/calendar').send(buildCalendarFeed([...tasks].map(([id, payload]) => ({ id, payload })), safeTimeZone(timeZone || timezone)));
    } catch (error) {
      fail(res, error, 500, 'No se pudo generar el calendario');
    }
  });

  return router;
}
