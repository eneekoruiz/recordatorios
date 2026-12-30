import { PrismaClient } from '@prisma/client';
import dotenv from 'dotenv';
import { createApp, getJwtSecret } from './app.js';
import { ensureLateTables } from './services/schemaRepair.js';

dotenv.config();

const dbUrl = process.env.DATABASE_URL;
if (!dbUrl) console.warn('⚠️ DATABASE_URL no está configurada en las variables de entorno.');
if (!getJwtSecret()) console.error('❌ JWT_SECRET no está configurado: el login quedará deshabilitado en producción.');

const prisma = new PrismaClient(dbUrl ? { datasourceUrl: dbUrl } : undefined);
// Production missed three migrations: create those tables if they are not there yet, once something needs the database.
const app = createApp({ prisma, onFirstQuery: () => { if (dbUrl) void ensureLateTables(prisma); } });
const PORT = Number(process.env.PORT) || 3001;

if (!process.env.VERCEL) {
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`✅ Recordatorios Backend running on port ${PORT}`);
  });
}

export default app;
