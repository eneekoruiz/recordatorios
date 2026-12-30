import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import type express from 'express';

const pack = promisify(gzip);
const WORTH_IT = 8 * 1024;

/** Vercel cuenta lo que sale de cada función (10 GB al mes en el plan gratuito): lo grande sale comprimido. */
export const compressed: express.RequestHandler = (req, res, next) => {
  const json = res.json.bind(res);
  res.json = (body: unknown) => {
    const text = JSON.stringify(body);
    if (!text || text.length < WORTH_IT || !req.acceptsEncodings('gzip')) return json(body);
    void pack(text, { level: 4 }).then(
      (packed) => res.vary('Accept-Encoding').set('Content-Encoding', 'gzip').type('json').send(packed),
      () => json(body),
    );
    return res;
  };
  next();
};
