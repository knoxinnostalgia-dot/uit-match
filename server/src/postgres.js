import pg from 'pg';
import { ownerConfig } from './owner-mail.js';
import { AsyncLocalStorage } from 'node:async_hooks';

// A short transaction per API call keeps visibility checks and writes together,
// including on a transaction pooler. Only the isolated preview uses this path.
const request = new AsyncLocalStorage();
let pool;
let owner = null;
export const ownerMailbox = () => owner;
export const usesPostgres = () => Boolean(pool);

export function previewOptions(env) {
  ownerConfig(env);
  const deny = () => { throw new Error('Private preview configuration is incomplete.'); };
  if (env.VERCEL !== '1' || env.VERCEL_ENV !== 'preview' || !env.VERCEL_PROJECT_ID ||
      env.VERCEL_PROJECT_ID !== env.UIT_PREVIEW_PROJECT || env.UIT_MAIL_ENABLED === 'true' ||
      !/^[a-z0-9-]+\.vercel\.app$/.test(env.VERCEL_URL || '') ||
      !/^[a-zA-Z0-9_-]{43,128}$/.test(env.UIT_PREVIEW_GATE || '')) deny();
  let url;
  try { url = new URL(env.UIT_PREVIEW_DATABASE_URL); } catch { deny(); }
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || url.username !== 'uit_preview_runtime' ||
      !url.password || url.pathname !== '/uit_match_preview' || (url.port && url.port !== '5432') ||
      !/^ep-[a-z0-9-]+-pooler\.(?:c\d+\.)?ap-southeast-1\.aws\.neon\.tech$/.test(url.hostname) ||
      url.hostname !== env.UIT_PREVIEW_DB_HOST) deny();
  // Do not let URL parameters or generic database settings override TLS.
  return { host: url.hostname, database: 'uit_match_preview', port: 5432, user: url.username,
    password: decodeURIComponent(url.password), ssl: { rejectUnauthorized: true }, enableChannelBinding: true };
}

function connect(options) {
  if (pool) throw Error('Storage already configured.');
  const types = new pg.TypeOverrides();
  types.setTypeParser(20, s => {
    const n = Number(s);
    if (!Number.isSafeInteger(n)) throw Error('Integer out of range.');
    return n;
  });
  pool = new pg.Pool({ ...options, types, max: 3, idleTimeoutMillis: 8000, allowExitOnIdle: true,
    connectionTimeoutMillis: 6000, application_name: 'uit-match-preview' });
  pool.on('error', () => console.error('Preview database connection closed.'));
}

export function initHostedStorage() {
  connect(previewOptions(process.env));
  owner = ownerConfig(process.env);
}

export function fixtureStorage(options, mailbox = null) {
  if (process.env.NODE_ENV !== 'test' || process.env.VERCEL || options.host !== '127.0.0.1' ||
      options.database !== 'uit_match_preview' || options.user !== 'uit_preview_runtime') {
    throw Error('Only an isolated loopback fixture is supported.');
  }
  connect(options);
  owner = mailbox;
  return () => pool.end();
}

export async function query(sql, args, mode) {
  const ctx = request.getStore();
  if (!ctx?.open) throw Error('Query outside request.');
  let count = 0;
  let text = sql.replace(/\?/g, () => '$' + ++count);
  if (count !== args.length) throw Error('Parameter count mismatch.');
  if (mode === 'run' && /^\s*INSERT INTO (users|matches|swipes|messages|date_plans|reports)\b/i.test(text)) {
    text += ' RETURNING id';
  }
  const result = await ctx.client.query(text, args);
  if (mode === 'get') return result.rows[0];
  if (mode === 'all') return result.rows;
  return { changes: result.rowCount, lastInsertRowid: result.rows[0]?.id };
}

// All API/media responses are bounded, single-body responses. Nothing in
// these routes streams. Release the body and cookies only after COMMIT.
export async function databaseRequest(req, res, next) {
  if (!pool) return next();
  const client = await pool.connect();
  const ctx = { client, open: true };
  const send = res.end;
  let discard = false;
  let timer;
  let abort;
  let body;
  try {
    await client.query("BEGIN; SET LOCAL search_path TO pg_catalog,uit_preview; SET LOCAL statement_timeout='6s'; SET LOCAL idle_in_transaction_session_timeout='12s'");
    // Small, synthetic-only pool. Serialize mutations across instances, allow
    // parallel readers. Some GETs mark messages read or reserve media bytes.
    const shared = ['GET','HEAD'].includes(req.method) && !/^\/(uploads\/|api\/(fate|matches\/[^/]+\/messages))/i.test(req.originalUrl);
    const lock = shared ? 'pg_advisory_xact_lock_shared' : 'pg_advisory_xact_lock';
    const check = await client.query('SELECT ' + lock + "(47826,1), current_user AS actor, current_database() AS db, (SELECT version FROM uit_preview.preview_identity WHERE singleton) AS version");
    const row = check.rows[0];
    if (row.actor !== 'uit_preview_runtime' || row.db !== 'uit_match_preview' || row.version !== (owner ? 2 : 1)) throw Error('Wrong database.');
    if (res.destroyed) throw Error('Client closed.');
    body = await new Promise((resolve, reject) => {
      abort = () => reject(Error('Client closed.'));
      timer = setTimeout(abort, 10000);
      res.once('close', abort);
      res.end = function (...args) { resolve(args); return res; };
      request.run(ctx, next);
    });
    ctx.open = false;
    const rollback = res.statusCode >= 500 || res.destroyed;
    const result = await client.query(rollback ? 'ROLLBACK' : 'COMMIT');
    if (rollback || result.command !== 'COMMIT') throw Error('Failed to commit.');
  } catch (err) {
    if (process.env.NODE_ENV === 'test' && err.code) console.error('PG request',err.code);
    ctx.open = false;
    discard = true;
    try { await client.query('ROLLBACK'); } catch { /* discard below */ }
    if (!res.headersSent) {
      for (const name of ['Set-Cookie', 'Content-Length', 'Content-Type', 'ETag']) res.removeHeader(name);
      res.status(503).type('application/json');
      body = [JSON.stringify({ error: 'Preview storage is temporarily unavailable.' })];
    }
  } finally {
    clearTimeout(timer);
    if (abort) res.off('close', abort);
    res.end = send;
    client.release(discard);
  }
  if (!res.destroyed && !res.writableEnded) send.apply(res, body);
}
