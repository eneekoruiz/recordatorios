import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import jwt from 'jsonwebtoken';
import { createApp } from '../../server/app.js';
import { createMemoryPrisma } from '../support/memoryPrisma.js';

const secret = 'test-secret-with-enough-length';
let server, base, prisma;

const post = (path, body, token) =>
  fetch(base + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body ?? {}),
  });
const register = async (email) => (await post('/api/auth/register', { email, password: 'Password123!' })).json();
const redeem = (code) => post('/api/auth/handoff/redeem', { code });

beforeAll(async () => {
  process.env.JWT_SECRET = secret;
  process.env.BCRYPT_COST = '4';
  prisma = createMemoryPrisma();
  await new Promise((resolve) => { server = createApp({ prisma }).listen(0, resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
});
afterAll(() => server?.close());

describe('pase para abrir la app dentro de Helen', () => {
  it('se canjea por la misma respuesta que el login, para la cuenta que lo pidió', async () => {
    const ana = await register('ana.pase@example.com');
    await register('luis.pase@example.com');
    const made = await post('/api/auth/handoff', undefined, ana.token);
    expect(made.status).toBe(200);
    const { code } = await made.json();
    const { exp, iat, purpose } = jwt.decode(code);
    expect([exp - iat, purpose]).toEqual([60, 'handoff']);

    const session = await (await redeem(code)).json();
    expect(session.user).toEqual({ id: ana.user.id, email: 'ana.pase@example.com' });
    const pull = await fetch(base + '/api/sync/pull', { headers: { Authorization: `Bearer ${session.token}` } });
    expect(pull.status).toBe(200);
  });

  it('sin sesión no hay pase', async () => {
    expect((await post('/api/auth/handoff')).status).toBe(401);
  });

  it('el pase no vale como sesión en ninguna otra ruta', async () => {
    const { token } = await register('sesion.pase@example.com');
    const { code } = await (await post('/api/auth/handoff', undefined, token)).json();
    for (const path of ['/api/sync/pull', '/api/journal', '/api/auth/security', '/api/helen/status']) {
      expect((await fetch(base + path, { headers: { Authorization: `Bearer ${code}` } })).status).toBe(401);
    }
    expect((await post('/api/auth/handoff', undefined, code)).status).toBe(401);
  });

  it('caducado, manipulado, con otro propósito o con un token de sesión: 401', async () => {
    const { token, user } = await register('malo.pase@example.com');
    const pass = (claims, key = secret) => jwt.sign({ sub: user.id, sv: 0, purpose: 'handoff', ...claims }, key, { algorithm: 'HS256' });
    const past = Math.floor(Date.now() / 1000) - 1;
    const invalid = [pass({ exp: past }), pass({}, 'another-secret-with-enough-length'), pass({ purpose: 'live' }), pass({ sub: 'nadie' }), token, '', undefined, { a: 1 }];
    for (const code of invalid) expect((await redeem(code)).status).toBe(401);
    expect((await redeem(pass({}))).status).toBe(200);
  });

  it('cerrar todas las sesiones anula también los pases pendientes', async () => {
    const { token } = await register('cierre.pase@example.com');
    const { code } = await (await post('/api/auth/handoff', undefined, token)).json();
    expect((await post('/api/auth/logout-all', {}, token)).status).toBe(200);
    expect((await redeem(code)).status).toBe(401);
  });

  it('tiene límite de intentos por IP', async () => {
    let status = 0;
    for (let i = 0; i < 70 && status !== 429; i++) ({ status } = await redeem('no-es-un-pase'));
    expect(status).toBe(429);
  });
});
