import express from 'express';
import cors from 'cors';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import dotenv from 'dotenv';

dotenv.config();

const app = express();
const prisma = new PrismaClient({});
const PORT = process.env.PORT || 3001;
const isProduction = process.env.NODE_ENV === 'production';

if (isProduction && !process.env.JWT_SECRET) {
  console.error('CRITICAL: JWT_SECRET environment variable is missing in production.');
}

const JWT_SECRET = process.env.JWT_SECRET || (isProduction ? '' : 'dev_only_recordatorios_jwt_secret');
const clients = new Map(); // userId -> Set of Response objects

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

const corsOrigins = process.env.CORS_ORIGIN
  ? process.env.CORS_ORIGIN.split(',').map((origin) => origin.trim()).filter(Boolean)
  : null;

app.use(cors({
  origin: corsOrigins && corsOrigins.length > 0 ? corsOrigins : true,
  credentials: true,
}));
app.use(express.json({ limit: '15mb' }));

// --- HELPERS ---
const parseDeletedAt = (raw) => {
  if (!raw) return null;
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

async function resolveScopedUpsertOps(model, items, userId) {
  if (!Array.isArray(items) || items.length === 0) return [];

  const dedupedById = new Map();
  for (const item of items) {
    if (item && typeof item.id === 'string' && item.id.trim().length > 0) {
      dedupedById.set(item.id, item);
    }
  }
  const validItems = Array.from(dedupedById.values());
  if (validItems.length === 0) return [];

  const rawIds = validItems.map((item) => item.id);
  const candidateIds = Array.from(new Set([
    ...rawIds,
    ...rawIds.map((id) => `${userId}::${id}`),
  ]));

  const existingRows = await model.findMany({
    where: { id: { in: candidateIds } },
    select: { id: true, userId: true },
  });
  const existingById = new Map(existingRows.map((row) => [row.id, row.userId]));

  return validItems.map((item) => {
    // Preserve legacy unscoped IDs belonging to the same user; scope all other records per userId
    // so built-in IDs (e.g. 'compras', 'cycle_day', preference IDs) never collide across users.
    const dbId = existingById.get(item.id) === userId ? item.id : `${userId}::${item.id}`;
    const delAt = parseDeletedAt(item.deleted_at);
    return model.upsert({
      where: { id: dbId },
      update: { payload: item, deletedAt: delAt },
      create: { id: dbId, userId, payload: item, deletedAt: delAt },
    });
  });
}

function hasConfiguredS3() {
  const endpoint = process.env.S3_ENDPOINT || '';
  const key = process.env.S3_ACCESS_KEY_ID || '';
  const secret = process.env.S3_SECRET_ACCESS_KEY || '';
  const bucket = process.env.S3_BUCKET_NAME || '';
  if (!endpoint || !key || !secret || !bucket) return false;
  if (endpoint.includes('<account_id>') || key.includes('tu-access-key') || secret.includes('tu-secret-key')) {
    return false;
  }
  return true;
}

// --- MIDDLEWARE ---
const authenticateToken = (req, res, next) => {
  if (!JWT_SECRET) {
    return res.status(500).json({ error: 'Configuración de seguridad incompleta en el servidor' });
  }

  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) return res.sendStatus(401);

  jwt.verify(token, JWT_SECRET, (err, user) => {
    if (err) return res.sendStatus(403);
    req.user = user;
    next();
  });
};

// --- AUTHENTICATION ---
app.post('/api/auth/register', async (req, res) => {
  try {
    if (!JWT_SECRET) {
      return res.status(500).json({ error: 'Configuración de seguridad incompleta en el servidor' });
    }

    const normalizedEmail = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    if (!normalizedEmail || !password) {
      return res.status(400).json({ error: 'Faltan credenciales' });
    }
    if (!EMAIL_REGEX.test(normalizedEmail)) {
      return res.status(400).json({ error: 'El correo electrónico no tiene un formato válido' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'La contraseña debe tener al menos 6 caracteres' });
    }

    const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (existing) return res.status(400).json({ error: 'El email ya está registrado' });

    const hashedPassword = await bcrypt.hash(password, 10);
    const user = await prisma.user.create({
      data: { email: normalizedEmail, password: hashedPassword },
    });

    const token = jwt.sign({ id: user.id, email: user.email }, JWT_SECRET, { expiresIn: '30d' });
    res.json({ token, user: { id: user.id, email: user.email } });
  } catch (error) {
    console.error('Register error:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    if (!JWT_SECRET) {
      return res.status(500).json({ error: 'Configuración de seguridad incompleta en el servidor' });
    }

    const normalizedEmail = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    if (!normalizedEmail || !password) {
      return res.status(400).json({ error: 'Usuario o contraseña incorrectos' });
    }

    const user = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (!user || !user.password) {
      return res.status(400).json({ error: 'Usuario o contraseña incorrectos' });
    }

    let validPassword = false;

    // Migración silenciosa: Si la contraseña no es un hash de bcrypt (no empieza por $2)
    if (!user.password.startsWith('$2')) {
      validPassword = password === user.password;
      if (validPassword) {
        const newHash = await bcrypt.hash(password, 10);
        await prisma.user.update({ where: { id: user.id }, data: { password: newHash } });
      }
    } else {
      try {
        validPassword = await bcrypt.compare(password, String(user.password));
      } catch (err) {
        console.error('Bcrypt error:', err);
        return res.status(400).json({ error: 'Usuario o contraseña incorrectos' });
      }
    }

    if (!validPassword) {
      return res.status(400).json({ error: 'Usuario o contraseña incorrectos' });
    }

    const token = jwt.sign({ id: user.id, email: user.email }, JWT_SECRET, { expiresIn: '30d' });
    res.json({ token, user: { id: user.id, email: user.email } });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

app.get('/api/auth/me', authenticateToken, (req, res) => {
  res.json({ user: { id: req.user.id, email: req.user.email } });
});

// --- SYNC ---
app.post('/api/sync/push', authenticateToken, async (req, res) => {
  const { tasks, cycles, lists, listSections } = req.body || {};
  const userId = req.user.id;

  try {
    const [taskOps, cycleOps, listOps, sectionOps] = await Promise.all([
      resolveScopedUpsertOps(prisma.task, tasks, userId),
      resolveScopedUpsertOps(prisma.cycle, cycles, userId),
      resolveScopedUpsertOps(prisma.list, lists, userId),
      resolveScopedUpsertOps(prisma.listSection, listSections, userId),
    ]);

    const transaction = [...taskOps, ...cycleOps, ...listOps, ...sectionOps];
    if (transaction.length > 0) {
      await prisma.$transaction(transaction);
    }

    res.json({ success: true });

    // Broadcast check_sync to other active devices of this user
    const userClients = clients.get(userId);
    if (userClients) {
      for (const client of userClients) {
        try {
          client.write('data: check_sync\n\n');
        } catch {
          // Ignore broken pipe; close event will clean up
        }
      }
    }
  } catch (error) {
    console.error('Push error:', error);
    res.status(500).json({ error: 'Error sincronizando datos' });
  }
});

app.get('/api/sync/pull', authenticateToken, async (req, res) => {
  const userId = req.user.id;
  const parsedToken = Number.parseInt(String(req.query.lastToken || '0'), 10);
  const lastDate = new Date(Number.isFinite(parsedToken) && parsedToken > 0 ? parsedToken : 0);

  try {
    const [tasks, cycles, lists, listSections] = await Promise.all([
      prisma.task.findMany({ where: { userId, updatedAt: { gt: lastDate } } }),
      prisma.cycle.findMany({ where: { userId, updatedAt: { gt: lastDate } } }),
      prisma.list.findMany({ where: { userId, updatedAt: { gt: lastDate } } }),
      prisma.listSection.findMany({ where: { userId, updatedAt: { gt: lastDate } } }),
    ]);

    res.json({
      tasks: tasks.map((t) => t.payload),
      cycles: cycles.map((c) => c.payload),
      lists: lists.map((l) => l.payload),
      listSections: listSections.map((s) => s.payload),
      serverTime: Date.now(),
    });
  } catch (error) {
    console.error('Pull error:', error);
    res.status(500).json({ error: 'Error obteniendo datos' });
  }
});

app.get('/api/sync/live', (req, res) => {
  if (!JWT_SECRET) {
    return res.sendStatus(500);
  }

  const authHeader = req.headers['authorization'];
  const headerToken = authHeader && authHeader.split(' ')[1];
  const token = headerToken || (typeof req.query.token === 'string' ? req.query.token : '');
  if (!token) return res.sendStatus(401);

  try {
    const user = jwt.verify(token, JWT_SECRET);
    const userId = user.id;

    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    });

    res.write('data: connected\n\n');

    if (!clients.has(userId)) {
      clients.set(userId, new Set());
    }
    clients.get(userId).add(res);

    const heartbeat = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(heartbeat);
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(heartbeat);
      const userClients = clients.get(userId);
      if (userClients) {
        userClients.delete(res);
        if (userClients.size === 0) {
          clients.delete(userId);
        }
      }
    });
  } catch (error) {
    console.error('SSE connection error:', error);
    res.sendStatus(403);
  }
});

// --- SHARE ---
app.post('/api/share/generate', authenticateToken, async (req, res) => {
  const { listId } = req.body || {};
  const userId = req.user.id;
  if (!listId || typeof listId !== 'string') {
    return res.status(400).json({ error: 'Falta el identificador de la lista' });
  }

  try {
    const list = await prisma.list.findFirst({
      where: {
        userId,
        id: { in: [listId, `${userId}::${listId}`] },
        deletedAt: null,
      },
    });
    if (!list) return res.status(403).json({ error: 'No tienes permiso para compartir esta lista' });

    const link = await prisma.sharedLink.create({ data: { listId: list.id } });
    res.json({ token: link.id });
  } catch (err) {
    console.error('Share generate error:', err);
    res.status(500).json({ error: 'Error generating link' });
  }
});

app.get('/api/share/:token', authenticateToken, async (req, res) => {
  const { token } = req.params;
  try {
    const link = await prisma.sharedLink.findUnique({ where: { id: token }, include: { list: true } });
    if (!link || !link.list || link.list.deletedAt) {
      return res.status(404).json({ error: 'Link no encontrado' });
    }

    const logicalListId =
      link.list.payload && typeof link.list.payload === 'object' && link.list.payload.id
        ? link.list.payload.id
        : link.listId;

    const [allTasks, allSections] = await Promise.all([
      prisma.task.findMany({ where: { userId: link.list.userId, deletedAt: null } }),
      prisma.listSection.findMany({ where: { userId: link.list.userId, deletedAt: null } }),
    ]);

    const tasks = allTasks
      .filter((t) => t.payload && (
        t.payload.categoryId === logicalListId ||
        t.payload.category_id === logicalListId ||
        t.payload.listId === logicalListId
      ))
      .map((t) => t.payload);

    const sections = allSections
      .filter((s) => s.payload && s.payload.listId === logicalListId)
      .map((s) => s.payload);

    res.json({ list: link.list.payload, tasks, sections });
  } catch (err) {
    console.error('Get shared list error:', err);
    res.status(500).json({ error: 'Error getting shared list' });
  }
});

// --- UPLOAD (S3/R2 optional with inline fallback) ---
app.post('/api/upload', authenticateToken, async (req, res) => {
  try {
    const { dataUrl, filename, contentType } = req.body || {};
    if (typeof dataUrl !== 'string') {
      return res.status(400).json({ error: 'Archivo inválido' });
    }

    const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/);
    if (!match) {
      return res.status(400).json({ error: 'Formato de imagen no válido' });
    }

    const mime = ALLOWED_IMAGE_TYPES.has(contentType) ? contentType : match[1];
    if (!ALLOWED_IMAGE_TYPES.has(mime)) {
      return res.status(400).json({ error: 'Tipo de imagen no permitido (usa JPG, PNG, WebP o GIF)' });
    }

    const buffer = Buffer.from(match[2], 'base64');
    if (buffer.length > MAX_UPLOAD_BYTES) {
      return res.status(413).json({ error: 'La imagen supera el límite máximo de 5 MB' });
    }

    if (!hasConfiguredS3()) {
      return res.json({ url: dataUrl, storage: 'inline' });
    }

    const s3 = new S3Client({
      region: process.env.S3_REGION || 'auto',
      endpoint: process.env.S3_ENDPOINT,
      credentials: {
        accessKeyId: process.env.S3_ACCESS_KEY_ID,
        secretAccessKey: process.env.S3_SECRET_ACCESS_KEY,
      },
    });

    const extMap = {
      'image/jpeg': 'jpg',
      'image/png': 'png',
      'image/webp': 'webp',
      'image/gif': 'gif',
    };
    const ext = extMap[mime] || 'webp';
    const safeName = String(filename || `image.${ext}`).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 64);
    const objectKey = `uploads/${req.user.id}/${Date.now()}-${safeName}`;

    await s3.send(new PutObjectCommand({
      Bucket: process.env.S3_BUCKET_NAME,
      Key: objectKey,
      Body: buffer,
      ContentType: mime,
    }));

    const publicBase = (
      process.env.S3_PUBLIC_DOMAIN ||
      `${process.env.S3_ENDPOINT}/${process.env.S3_BUCKET_NAME}`
    ).replace(/\/+$/, '');

    return res.json({ url: `${publicBase}/${objectKey}`, storage: 's3' });
  } catch (err) {
    console.error('Upload error:', err);
    return res.status(500).json({ error: 'Error subiendo imagen' });
  }
});

// START
if (process.env.NODE_ENV !== 'production') {
  app.listen(PORT, () => {
    console.log(`✅ Recordatorios Backend running on port ${PORT}`);
  });
}

export default app;
