import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import {
  ACTIVITIES,
  ALLOWED_EMAIL_DOMAINS,
  BUDGETS,
  DAYS,
  INTEREST_EMOJI,
  INTEREST_TAGS,
  MAJORS,
  MAX_PHOTOS,
  PORT,
  ROOT_DIR,
  SLOTS,
  STUDY_SEMESTERS,
  STUDY_YEARS,
  INTENTIONS,
  PROMPTS,
  VENUES,
} from './config.js';
import { initDb, persistenceMode } from './db.js';
import { databaseRequest, usesPostgres, ownerMailbox } from './postgres.js';
import { deliveryReady } from './verification.js';
import { authRouter } from './routes/auth.js';
import { discoverRouter } from './routes/discover.js';
import { matchesRouter } from './routes/matches.js';
import { magicRouter } from './routes/magic.js';
import { profileRouter, servePhoto } from './routes/profile.js';

const app = express();

app.disable('x-powered-by');
app.disable('etag');
app.use((_req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
    'Content-Security-Policy': "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; worker-src 'self' blob:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  });
  next();
});
app.use(['/api', '/uploads'], (req, res, next) => {
  res.set({ 'Cache-Control': 'private, no-store', 'Cross-Origin-Resource-Policy': 'same-origin' });
  if (req.get('Sec-Fetch-Site') === 'cross-site') return res.sendStatus(403);
  next();
});
app.use('/api', (req, res, next) => {
  // A custom header on mutations (including multipart) forces a preflight
  // from other origins. This app never enables cross-origin credential sharing.
  if (!['GET', 'HEAD'].includes(req.method) && req.get('X-UIT-Request') !== '1') {
    return res.status(403).json({ error: 'Use the UIT Match app to continue.' });
  }
  next();
});
app.use(express.json({ limit: '32kb' }));

app.use(['/api', '/uploads'], databaseRequest);

app.get('/uploads/:file', servePhoto);
app.use('/uploads', (_req, res) => res.sendStatus(404));

app.get('/api/health', (_req, res) => res.json({ ok: true, persistence: persistenceMode() }));

/** Everything the client needs to render pickers, kept in one place. */
app.get('/api/meta', (_req, res) => {
  res.json({
    synthetic: usesPostgres(),
    ownerMail: Boolean(ownerMailbox()),
    emailDelivery: deliveryReady(app),
    preview: app.locals.preview === true,
    majors: MAJORS,
    intentions: INTENTIONS,
    prompts: PROMPTS,
    studyYears: STUDY_YEARS,
    studySemesters: STUDY_SEMESTERS,
    interests: INTEREST_TAGS,
    interestEmoji: INTEREST_EMOJI,
    days: DAYS,
    slots: SLOTS,
    activities: ACTIVITIES,
    budgets: BUDGETS,
    venues: VENUES,
    allowedEmailDomains: ALLOWED_EMAIL_DOMAINS,
    maxPhotos: MAX_PHOTOS,
  });
});

app.use('/api/auth', authRouter);
app.use('/api/profile', profileRouter);
app.use('/api', magicRouter);
app.use('/api', discoverRouter);
app.use('/api', matchesRouter);

app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found.' }));

// Serve the built frontend when it exists, so `npm run build && npm start` works.
const distDir = path.resolve(ROOT_DIR, '..', 'web', 'dist');
if (!process.env.VERCEL && !usesPostgres() && fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('/{*path}', (_req, res) => res.sendFile(path.join(distDir, 'index.html')));
}

app.use((err, _req, res, _next) => {
  const status = err.status || (err.code === 'LIMIT_FILE_SIZE' ? 413 : err.name === 'MulterError' ? 400 : 500);
  if (status >= 500) console.error('Request failed', status,
    process.env.NODE_ENV === 'test' && /^[0-9A-Z]{5}$/.test(err.code || '') ? err.code : '');
  const error = err.code === 'LIMIT_FILE_SIZE' ? 'Choose a photo smaller than 4 MB.'
    : status === 413 ? 'That request is too large.'
    : status >= 500 ? 'Something went wrong. Please try again.' : 'Check your request and try again.';
  res.status(status).json({ error });
});

await initDb();

export default app;

if (!process.env.VERCEL && process.env.NODE_ENV !== 'test') {
  app.listen(PORT, process.env.HOST || '127.0.0.1', () => {
    console.log(`UIT Match API listening on http://localhost:${PORT}`);
    console.log(`Campus domains: ${ALLOWED_EMAIL_DOMAINS.join(', ')}`);
  });
}
