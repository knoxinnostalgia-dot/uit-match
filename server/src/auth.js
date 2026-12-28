import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { ALLOWED_EMAIL_DOMAINS, SESSION_TTL_DAYS } from './config.js';
import { get, nowIso, run } from './db.js';

const scrypt = promisify(crypto.scrypt);
const KEY_LEN = 64;

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const key = await scrypt(password, salt, KEY_LEN);
  return `scrypt:${salt}:${key.toString('hex')}`;
}

export async function verifyPassword(password, stored) {
  const [scheme, salt, expectedHex] = String(stored).split(':');
  if (scheme !== 'scrypt' || !salt || !expectedHex) return false;
  const expected = Buffer.from(expectedHex, 'hex');
  const actual = await scrypt(password, salt, expected.length);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

export function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

/** Domain eligibility only. This does not verify control of a mailbox. */
export function checkCampusEmail(email) {
  const normalized = normalizeEmail(email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
    return { ok: false, error: 'Enter a valid email address.' };
  }
  const domain = normalized.split('@')[1];
  if (!ALLOWED_EMAIL_DOMAINS.includes(domain)) {
    return {
      ok: false,
      error: `Only University of Information Technology accounts can join. Use your @${ALLOWED_EMAIL_DOMAINS[0]} address.`,
    };
  }
  return { ok: true, email: normalized };
}

const digest = value => crypto.createHash('sha256').update(value).digest('hex');
const cookieOptions = {
  httpOnly: true, sameSite: 'strict', path: '/uploads', secure: Boolean(process.env.VERCEL || process.env.NODE_ENV === 'production'),
};

// Revocable sessions. Browser image requests receive an independent, read-only
// credential scoped to /uploads. It is never accepted by the JSON API.
export function createSession(userId, res) {
  const token = crypto.randomBytes(32).toString('base64url');
  const media = crypto.randomBytes(32).toString('base64url');
  const maxAge = SESSION_TTL_DAYS * 86400_000;
  run('DELETE FROM sessions WHERE expires_at <= ?', nowIso());
  run('INSERT INTO sessions (token, user_id, created_at, expires_at, media_key) VALUES (?, ?, ?, ?, ?)',
    digest(token), userId, nowIso(), new Date(Date.now() + maxAge).toISOString(), digest(media));
  res.cookie('uit_media', media, { ...cookieOptions, maxAge });
  return token;
}

export function destroySession(token, res) {
  run('DELETE FROM sessions WHERE token = ?', digest(token));
  res.clearCookie('uit_media', cookieOptions);
}

export function requireAuth(req, res, next) {
  const token = req.get('authorization')?.match(/^Bearer ([\w-]+)$/)?.[1];
  const user = token && get(`SELECT u.id, u.email, u.created_at FROM users u JOIN sessions s ON s.user_id = u.id
    WHERE s.token = ? AND s.expires_at > ? AND u.suspended_at IS NULL`, digest(token), nowIso());
  if (!user) return res.status(401).json({ error: 'Sign in to continue.' });
  req.user = user;
  req.token = token;
  next();
}

export function mediaViewer(req) {
  const media = req.headers.cookie?.match(/(?:^|;\s*)uit_media=([\w-]+)/)?.[1];
  if (!media) return null;
  return get(`SELECT u.id FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.media_key = ? AND s.expires_at > ? AND u.suspended_at IS NULL`, digest(media), nowIso())?.id;
}

// Single-process burst protection for expensive sign-in and upload work.
export function throttle(limit, ms = 60000) {
  const attempts = new Map();
  return function (req, res, next) {
    const key = req.user?.id ?? req.ip;
    const now = Date.now();
    for (const [id, entry] of attempts) if (entry.until <= now) attempts.delete(id);
    const entry = attempts.get(key) || { count: 0, until: now + ms };
    attempts.set(key, entry);
    if (++entry.count > limit) {
      res.set('Retry-After', String(Math.ceil((entry.until - now) / 1000)));
      return res.status(429).json({ error: 'Please wait a moment before trying again.' });
    }
    next();
  };
}
