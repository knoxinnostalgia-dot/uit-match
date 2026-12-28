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
  const normalized = typeof email === 'string' ? normalizeEmail(email) : '';
  // Accept one simple campus mailbox, never an address list or a display-name header.
  if (normalized.length > 254 || normalized.includes('..') ||
      !/^[a-z0-9_+-](?:[a-z0-9._+-]{0,62}[a-z0-9_+-])?@[a-z0-9.-]+\.[a-z]{2,}$/.test(normalized)) {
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

export const digest = value => crypto.createHash('sha256').update(value).digest('hex');
export const cookieOptions = {
  httpOnly: true, sameSite: 'strict', path: '/api', secure: Boolean(process.env.VERCEL || process.env.NODE_ENV === 'production'),
};
const mediaOptions = { ...cookieOptions, path: '/uploads' };

// Local fixture sessions use a separate namespace even on the same hostname.
export function cookieName(name) {
  return process.env.NODE_ENV === 'test' && process.env.DB_PATH === ':memory:' && process.env.UIT_PREVIEW === '1'
    ? 'demo_' + name : name;
}

export function cookie(req, name) {
  name = cookieName(name);
  const part = req.headers.cookie?.split(/;\s*/).find(item => item.startsWith(name + '='));
  const value = part?.slice(name.length + 1);
  return value && /^[\w-]{43}$/.test(value) ? value : null;
}

// Revocable sessions. Browser image requests receive an independent, read-only
// credential scoped to /uploads. It is never accepted by the JSON API.
export function createSession(userId, res) {
  const token = crypto.randomBytes(32).toString('base64url');
  const media = crypto.randomBytes(32).toString('base64url');
  const maxAge = SESSION_TTL_DAYS * 86400_000;
  run('DELETE FROM sessions WHERE expires_at <= ?', nowIso());
  run('INSERT INTO sessions (token, user_id, created_at, expires_at, media_key) VALUES (?, ?, ?, ?, ?)',
    digest(token), userId, nowIso(), new Date(Date.now() + maxAge).toISOString(), digest(media));
  res.cookie(cookieName('uit_media'), media, { ...mediaOptions, maxAge });
  res.cookie(cookieName('uit_session'), token, { ...cookieOptions, maxAge });
}

export function destroySession(token, res) {
  run('DELETE FROM sessions WHERE token = ?', digest(token));
  res.clearCookie(cookieName('uit_media'), mediaOptions);
  res.clearCookie(cookieName('uit_session'), cookieOptions);
}

export function sessionUser(req) {
  const token = cookie(req, 'uit_session');
  if (!token) return null;
  const user = get(`SELECT u.id, u.email, u.created_at FROM users u JOIN sessions s ON s.user_id = u.id
    WHERE s.token = ? AND s.expires_at > ? AND u.suspended_at IS NULL AND u.email_verified_at IS NOT NULL`,
    digest(token), nowIso());
  return user && checkCampusEmail(user.email).ok ? user : null;
}

export function requireAuth(req, res, next) {
  const user = sessionUser(req);
  // If the active cookie changed in another tab, never execute the old tab's
  // queued actions (or return a new account's data) under the new identity.
  if (!user || req.get('X-UIT-Viewer') !== String(user.id)) {
    return res.status(401).json({ error: 'Sign in to continue.', code: 'SESSION_ENDED' });
  }
  req.user = user;
  req.token = cookie(req, 'uit_session');
  next();
}

export function mediaViewer(req) {
  const media = cookie(req, 'uit_media');
  if (!media) return null;
  const user = get(`SELECT u.id, u.email FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.media_key = ? AND s.expires_at > ? AND u.suspended_at IS NULL AND u.email_verified_at IS NOT NULL`,
    digest(media), nowIso());
  return user && checkCampusEmail(user.email).ok ? user.id : null;
}

// Both an out-of-band owner choice AND a reviewed role record are required.
// Never infer privilege from an email address or registration order.
export function isOwner(id) {
  return process.env.UIT_OWNER_ID === String(id) &&
    Boolean(get("SELECT 1 FROM moderators WHERE user_id=? AND approved_at IS NOT NULL AND approved_at<>''", id));
}

// Single-process burst protection for expensive sign-in and upload work.
export function throttle(limit, ms = 60000, identify = req => req.user?.id ?? req.ip) {
  const attempts = new Map();
  return function (req, res, next) {
    const key = identify(req);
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
