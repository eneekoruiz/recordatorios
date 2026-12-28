import express from 'express';
import type { AppContext } from '../context.js';
import { connect, NotionError, notionId, rows, send, type NotionRow } from '../services/notion.js';

const KEY = /^(ntn|secret)_[A-Za-z0-9]{20,200}$/;
const DAY = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2})?$/;
/** Más que esto en una sola petición podría pasarse del tiempo que tiene el servidor. */
const MAX_PER_REQUEST = 20;

const str = (value: unknown, max: number) => (typeof value === 'string' ? value.slice(0, max) : '');

function readRow(raw: any): (NotionRow & { page?: string }) | null {
  const title = str(raw?.title, 2000).trim();
  const link = str(raw?.link, 500);
  if (!title || !/^https?:\/\//.test(link)) return null;
  return {
    title, link, done: raw.done === true, notes: str(raw.notes, 2000), list: str(raw.list, 100),
    priority: str(raw.priority, 20) || null,
    date: DAY.test(raw.date) ? raw.date : null,
    page: notionId(str(raw.page, 60)) ?? undefined,
  };
}

export function createNotionRouter({ apiLimiter, authenticateToken }: AppContext) {
  const router = express.Router();
  const route = (path: string, work: (key: string, body: any) => Promise<unknown>) =>
    router.post(path, apiLimiter, authenticateToken, async (req: express.Request, res: express.Response) => {
      const key = str(req.body?.key, 300).trim();
      if (!KEY.test(key)) return res.status(422).json({ error: 'Esa clave no parece de Notion: empieza por «ntn_».' });
      try {
        res.json(await work(key, req.body));
      } catch (error) {
        // Nunca un 401: para la aplicación significaría que ha caducado su propia sesión.
        if (error instanceof NotionError) return res.status(error.status < 500 ? 422 : 502).json({ error: error.message });
        console.error('Error al hablar con Notion:', error);
        res.status(500).json({ error: 'No se pudo completar. Inténtalo dentro de un momento.' });
      }
    });
  const sourceOf = (body: any) => {
    const source = notionId(str(body?.source, 60));
    if (!source) throw new NotionError('Vuelve a conectar Notion con el enlace de tu página.', 400);
    return source;
  };

  route('/notion/connect', (key, body) => connect(key, str(body.link, 1000)));
  route('/notion/rows', async (key, body) => ({ rows: await rows(key, sourceOf(body)) }));
  route('/notion/send', async (key, body) => {
    const put = (Array.isArray(body.put) ? body.put : []).map(readRow).filter((row: unknown) => row !== null);
    const remove = (Array.isArray(body.remove) ? body.remove : []).map((page: unknown) => notionId(str(page, 60))).filter(Boolean);
    if (put.length + remove.length > MAX_PER_REQUEST) throw new NotionError('Son demasiados de una vez.', 400);
    await send(key, sourceOf(body), put, remove);
    return { ok: true };
  });
  return router;
}
