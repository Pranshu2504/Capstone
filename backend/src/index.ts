import path from 'node:path';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import morgan from 'morgan';
import multer from 'multer';

import { env } from './lib/env.js';
import { HttpError } from './lib/http.js';
import { prisma } from './lib/prisma.js';
import { seedDemoData } from './lib/seedData.js';
import { authRouter } from './routes/auth.js';
import { calendarRouter } from './routes/calendar.js';
import { discoverRouter } from './routes/discover.js';
import { fallbackProvider, mirrorRouter, primaryProvider } from './routes/mirror.js';
import { mirrorDataRouter } from './routes/mirrorData.js';
import { refreshScreensAfterWrite } from './mirror/refresh.js';
import { attachMirrorHub, MIRROR_WS_PATH } from './mirror/hub.js';
import { isSecretStable } from './mirror/identity.js';
import { outfitsRouter } from './routes/outfits.js';
import { recommendRouter } from './routes/recommend.js';
import { userRouter } from './routes/user.js';
import { voiceRouter } from './routes/voice.js';
import { fitRouter } from './routes/fit.js';
import { remindersRouter } from './routes/reminders.js';
import { lookPageRouter, sharesRouter } from './routes/shares.js';
import { startReminders } from './lib/reminders.js';
import { wardrobeRouter } from './routes/wardrobe.js';
import { apiRouter as tryOnRouter } from './tryon/routes/index.js';
import { env as tryOnEnv, isTryOnConfigured } from './tryon/config/env.js';
import { storageService } from './tryon/services/storage.service.js';
import { jobStore } from './tryon/services/jobStore.service.js';

const app = express();

app.set('trust proxy', 1); // Render terminates TLS at its proxy.
// 50mb: try-on accepts base64 data URIs for the person and garment images.
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));
app.use(morgan(env.nodeEnv === 'production' ? 'combined' : 'dev'));
// Pages served by this server itself (a friend answering a shared look): same
// origin, so they sit outside the cross-origin rules meant for the app.
app.use('/look', lookPageRouter);

app.use(
  cors({
    origin(origin, callback) {
      // Same-origin/curl requests send no Origin header.
      if (!origin) return callback(null, true);
      if (env.corsOrigins.includes('*') || env.corsOrigins.includes(origin)) {
        return callback(null, true);
      }
      // Allow any Vercel preview deployment of this project.
      if (/^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(origin)) return callback(null, true);
      return callback(new Error(`Origin ${origin} is not allowed by CORS`));
    },
    credentials: true,
  }),
);

/**
 * Which database this process is actually talking to — host and name only,
 * never credentials.
 *
 * Worth exposing because a dashboard showing the right DATABASE_URL and a
 * process using it are different things: Render applies env changes on the
 * next deploy, so a saved-but-not-redeployed service keeps serving the old
 * database while looking correctly configured. That cost an afternoon.
 */
function databaseIdentity(): { host: string; name: string } | null {
  try {
    const url = new URL(env.databaseUrl);
    return { host: url.hostname, name: url.pathname.replace(/^\//, '') };
  } catch {
    return null;
  }
}

app.get('/health', async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({
      ok: true,
      db: 'up',
      database: databaseIdentity(),
      env: env.nodeEnv,
      time: new Date().toISOString(),
    });
  } catch {
    res.status(503).json({ ok: false, db: 'down', database: databaseIdentity() });
  }
});

app.get('/', (_req, res) => {
  res.json({ name: 'zora-backend', version: 1, health: '/health', api: '/api' });
});

app.use('/api/auth', authRouter);
app.use('/api/voice', voiceRouter);
app.use('/api/fit', fitRouter);
app.use('/api/reminders', remindersRouter);
app.use('/api/shares', sharesRouter);
app.use('/api/user', userRouter);
// Writes that change what the mirror shows (laundry, plans, looks) reach it at once.
app.use(['/api/wardrobe', '/api/outfits', '/api/calendar', '/api/shares', '/api/reminders'], refreshScreensAfterWrite);
app.use('/api/wardrobe', wardrobeRouter);
app.use('/api/outfits', outfitsRouter);
app.use('/api/calendar', calendarRouter);
app.use('/api/recommend', recommendRouter);
app.use('/api/mirror', mirrorRouter);
app.use('/api/mirror', mirrorDataRouter);
app.use('/api', discoverRouter);

// Virtual try-on (FASHN). Ported from the standalone `ai/` service so a single
// deployment serves both halves of the API. Mounted last so its catch-all
// error handler cannot shadow the wardrobe routes.
app.use('/uploads', express.static(path.join(process.cwd(), 'uploads')));

if (tryOnEnv.PERSIST_OUTPUTS) {
  app.use(
    '/static',
    express.static(tryOnEnv.storage.root, { maxAge: '7d', index: false, dotfiles: 'ignore' }),
  );
}
app.use('/api', tryOnRouter);

app.use((_req, res) => {
  res.status(404).json({ error: 'Route not found' });
});

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message, details: err.details });
  }
  // Upload problems are the client's to fix, with a message that says how.
  if (err instanceof multer.MulterError) {
    const tooBig = err.code === 'LIMIT_FILE_SIZE';
    return res.status(tooBig ? 413 : 400).json({
      error: tooBig ? 'That photo is too large — use one under 10 MB.' : err.code === 'LIMIT_FILE_COUNT' ? 'Up to 8 photos at a time.' : err.message,
    });
  }
  if (err instanceof Error && /^Expected an image/.test(err.message)) {
    return res.status(415).json({ error: err.message });
  }
  const bodyError = err as { type?: string; status?: number };
  if (bodyError?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Malformed JSON body.' });
  if (bodyError?.type === 'entity.too.large') return res.status(413).json({ error: 'Request body too large.' });
  // A blocked origin is a client problem, not a server fault.
  if (err instanceof Error && err.message.includes('not allowed by CORS')) {
    return res.status(403).json({ error: err.message });
  }
  console.error('[unhandled]', err);
  const message = err instanceof Error ? err.message : 'Internal server error';
  res.status(500).json({
    error: env.nodeEnv === 'production' ? 'Internal server error' : message,
  });
});

/**
 * Seeds the demo data when the database has no demo user yet.
 *
 * Render's free tier provides no Shell, so `npm run db:seed` is not reachable
 * on a fresh deploy. Seeding here keeps a new environment self-provisioning.
 * It only ever runs against an empty database, so it cannot clobber real data.
 * Set AUTO_SEED=false to opt out.
 */
/**
 * Keeps Row Level Security on for every table in `public`. Supabase serves
 * those tables over its REST API to anyone holding the app's publishable key;
 * RLS with no policies closes that, and the backend (table owner) is unaffected.
 * Runs at every start so a table added by a later migration is covered too.
 */
async function ensureRowLevelSecurity(): Promise<void> {
  try {
    const open = await prisma.$queryRaw<{ relname: string }[]>`
      SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r' AND NOT c.relrowsecurity`;
    for (const { relname } of open) {
      await prisma.$executeRawUnsafe(`ALTER TABLE public."${relname.replace(/"/g, '""')}" ENABLE ROW LEVEL SECURITY`);
    }
    if (open.length) console.log(`[db] Row Level Security enabled on: ${open.map((t) => t.relname).join(', ')}`);
  } catch (err) {
    console.warn('[db] could not check Row Level Security:', err instanceof Error ? err.message : err);
  }
}

async function ensureSeeded(): Promise<void> {
  if (process.env.AUTO_SEED === 'false') return;

  try {
    const existing = await prisma.user.findUnique({
      where: { handle: env.demoUserHandle },
      select: { id: true },
    });
    if (existing) return;

    console.log(`No demo user found — seeding ${env.demoUserHandle}...`);
    await seedDemoData(prisma);
  } catch (err) {
    // Never block startup on seeding; /health stays honest either way.
    console.error('[seed] Auto-seed failed:', err instanceof Error ? err.message : err);
  }
}

/**
 * Startup work the standalone try-on service did in its own entrypoint: create
 * the upload/output directories, and start the sweeper that evicts expired jobs
 * from the in-memory store. Without the first, every upload fails with ENOENT;
 * without the second, the job map grows without bound.
 */
async function initTryOn(): Promise<void> {
  try {
    await storageService.init();
    jobStore.startSweeper();
  } catch (err) {
    console.error('[tryon] Initialisation failed:', err instanceof Error ? err.message : err);
  }
}

/**
 * Stops the free instance going to sleep.
 *
 * Render suspends a free web service after ~15 minutes without inbound
 * traffic, and the next request then waits ~25s for a cold boot — long
 * enough that the browser gives up and shows "Failed to fetch". Calling our
 * own public URL on a shorter cycle keeps the instance in service.
 *
 * RENDER_EXTERNAL_URL is set by Render, so this does nothing locally.
 *
 * Note this consumes free instance-hours continuously: the free allowance is
 * shared across services, so keeping this one awake means not also keeping a
 * second one awake.
 */
function startKeepAlive(): void {
  const url = process.env.RENDER_EXTERNAL_URL;
  if (!url || process.env.KEEP_AWAKE === 'false') return;

  const INTERVAL_MS = 10 * 60 * 1000; // Comfortably inside the ~15min idle window.
  setInterval(() => {
    fetch(`${url}/health`).catch(() => {
      // A missed ping is harmless; the next one is ten minutes away.
    });
  }, INTERVAL_MS).unref();

  console.log(`  Keep-alive: pinging ${url}/health every 10 minutes`);
}

const server = app.listen(env.port, () => {
  startReminders();
  console.log(`ZORA API listening on http://localhost:${env.port}`);
  console.log(`  CORS origins: ${env.corsOrigins.join(', ')}`);
  console.log(
    `  Try-on: ${isTryOnConfigured ? `enabled (${tryOnEnv.FASHN_DEFAULT_MODEL})` : 'disabled — set FASHN_API_KEY'}`,
  );
  console.log(
    `  Mirror: ws ${MIRROR_WS_PATH} · live try-on ${primaryProvider ? `${primaryProvider}${fallbackProvider ? ` (fallback ${fallbackProvider})` : ''}` : 'disabled — set IKAWN_API_KEY or DECART_API_KEY'}` +
      (isSecretStable ? '' : ' · MIRROR_SECRET unset, pairing codes reset on restart'),
  );
  void ensureSeeded();
  void ensureRowLevelSecurity();
  void initTryOn();
  startKeepAlive();
});

// Phone ↔ mirror relay, sharing the HTTP port so Render needs nothing extra.
attachMirrorHub(server);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    server.close(() => {
      void prisma.$disconnect().then(() => process.exit(0));
    });
  });
}

export { app };
