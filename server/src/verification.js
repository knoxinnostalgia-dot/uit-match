import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { hashPassword, cookie, cookieName, cookieOptions, digest, checkCampusEmail } from './auth.js';
import { ceiling, reserve, exhausted } from './limits.js';
import { get, run, transaction, nowIso } from './db.js';

const TTL = 10 * 60_000;
const WINDOW = 30 * 60_000;
const MAX_TRIES = 5;
const options = { ...cookieOptions, path: '/api/auth' };
const proof = (key, code) => createHmac('sha256', key).update(code).digest('hex');
const unavailable = res => res.status(503).json({
  error: 'This account needs a first-time email check. Mail delivery isn’t configured or is temporarily unavailable.',
  code: 'DELIVERY_UNAVAILABLE',
});

function mailSettings() {
  const { UIT_MAIL_ENABLED, SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM } = process.env;
  const port = Number(SMTP_PORT || 465);
  if (UIT_MAIL_ENABLED !== 'true' || !SMTP_HOST || !SMTP_USER || !SMTP_PASS ||
      !/^[^\s@,<>]+@[^\s@,<>]+$/.test(SMTP_FROM ?? '') || ![465, 587].includes(port)) return null;
  return { host: SMTP_HOST, port, secure: port === 465, requireTLS: true,
    tls: { minVersion: 'TLSv1.2', rejectUnauthorized: true }, auth: { user: SMTP_USER, pass: SMTP_PASS },
    connectionTimeout: 5000, greetingTimeout: 5000, socketTimeout: 8000,
    disableUrlAccess: true, disableFileAccess: true };
}

export function deliveryReady(app) {
  return process.env.NODE_ENV === 'test' ? typeof app.locals.testMailbox === 'function' : Boolean(mailSettings());
}

async function deliver(app, email, code) {
  if (process.env.NODE_ENV === 'test') {
    if (!email.endsWith('@campus.invalid')) throw new Error('Test mailbox required.');
    return app.locals.testMailbox(email, code);
  }
  const config = mailSettings();
  if (!config) throw new Error('Delivery unavailable.');
  const { default: nodemailer } = await import('nodemailer');
  const transport = nodemailer.createTransport(config);
  const receipt = await transport.sendMail({
    from: { name: 'UIT Match', address: process.env.SMTP_FROM },
    to: { address: email }, subject: 'Verify your campus email',
    text: `Your UIT Match code is ${code}. Enter it in the same browser within 10 minutes. Never share this code. If you did not request this, ignore the message.`,
  });
  if (!receipt.accepted?.length) throw new Error('Delivery declined.');
}

// Per-mailbox limits are persisted. Address hashes expire after the window.
// Failed attempts never invalidate another browser's proof.
function reserveDelivery(email, now) {
  const key = digest(email);
  run('DELETE FROM delivery_limits WHERE started_at <= ? AND last_at <= ?', now - WINDOW, now - 60000);
  const limit = get('SELECT * FROM delivery_limits WHERE mailbox=?', key);
  if (limit) {
    const wait = Math.max(limit.last_at + 60000, limit.sends >= 4 ? limit.started_at + WINDOW : 0) - now;
    if (wait > 0) return Math.ceil(wait / 1000);
  }
  if (!limit || limit.started_at <= now - WINDOW) {
    run('INSERT OR REPLACE INTO delivery_limits(mailbox,last_at,started_at,sends) VALUES(?,?,?,1)', key, now, now);
  } else run('UPDATE delivery_limits SET sends=sends+1,last_at=? WHERE mailbox=?', now, key);
  return 0;
}

export async function beginVerification(req, res, email, passwordHash, existingId = null) {
  if (!deliveryReady(req.app)) return unavailable(res);
  if (!existingId && get('SELECT COUNT(*) AS n FROM users').n >= ceiling('accounts')) return exhausted(res);
  const now = Date.now();
  const key = randomBytes(32).toString('base64url');
  const code = String(randomInt(0, 100_000_000)).padStart(8, '0');
  const old = cookie(req, 'uit_pending');
  const id = digest(key);
  const wait = transaction(() => {
    run('DELETE FROM email_challenges WHERE expires_at<=?', now);
    const delay = reserveDelivery(email, now);
    if (delay) return delay;
    if (!reserve('email')) return -1;
    run(`INSERT INTO email_challenges(id,email,password_hash,existing_id,code_hash,expires_at)
         VALUES(?,?,?,?,?,?)`, id, email, passwordHash, existingId, proof(key, code), now + TTL);
    return 0;
  });
  if (wait < 0) return exhausted(res);
  if (wait) {
    res.set('Retry-After', String(wait));
    return res.status(429).json({ error: 'Please wait before requesting another code.' });
  }
  try {
    // Use the same response shape for a signup on an existing address.
    // A duplicate can neither replace a password nor start a session.
    await deliver(req.app, email, code);
  } catch {
    run('DELETE FROM email_challenges WHERE id=?', id);
    return unavailable(res);
  }
  if (old) run('DELETE FROM email_challenges WHERE id=?', digest(old));
  res.cookie(cookieName('uit_pending'), key, { ...options, maxAge: TTL });
  return res.status(202).json({ verificationRequired: true, resendAfter: 60 });
}

function pending(req) {
  const key = cookie(req, 'uit_pending');
  const row = key && get('SELECT * FROM email_challenges WHERE id=? AND expires_at>? AND tries<? AND length(code_hash)>0',
    digest(key), Date.now(), MAX_TRIES);
  return row && checkCampusEmail(row.email).ok ? { key, row } : null;
}

export function resendVerification(req, res) {
  const challenge = pending(req);
  if (!challenge) return res.status(400).json({ error: 'Start again to get a new code.', code: 'EXPIRED' });
  const { email, password_hash, existing_id } = challenge.row;
  return beginVerification(req, res, email, password_hash, existing_id);
}

export function confirmVerification(req, res) {
  const grant = randomBytes(32).toString('base64url');
  const verified = transaction(() => {
    const challenge = pending(req);
    if (!challenge) return null;
    const { key, row } = challenge;
    const code = req.body?.code;
    if (typeof code !== 'string' || !/^\d{8}$/.test(code) ||
        !timingSafeEqual(Buffer.from(row.code_hash, 'hex'), Buffer.from(proof(key, code), 'hex'))) {
      run('UPDATE email_challenges SET tries=tries+1 WHERE id=?', row.id);
      return null;
    }
    const current = get('SELECT * FROM users WHERE email=?', row.email);
    let id;
    const now = nowIso();
    if (row.existing_id !== null) {
      // An old account must prove BOTH its password and mailbox. No account
      // takeover through an independent email-only link or a pending signup.
      if (!current || current.id !== row.existing_id || current.suspended_at || current.email_verified_at ||
          current.password_hash !== row.password_hash) return null;
      id = current.id;
      run('DELETE FROM sessions WHERE user_id=?', id);
      run('UPDATE users SET email_verified_at=? WHERE id=?', now, id);
    } else {
      if (current) {
        run('DELETE FROM email_challenges WHERE id=?', row.id);
        return { signInRequired: true };
      }
      // Exchange the proof for a new, short-lived registration cookie.
      run('DELETE FROM email_challenges WHERE email=?', row.email);
      run(`INSERT INTO email_challenges(id, email, password_hash, code_hash, expires_at)
        VALUES(?,?,'','',?)`, digest(grant), row.email, Date.now() + TTL);
      return { passwordRequired: true };
    }
    run('DELETE FROM email_challenges WHERE email=?', row.email);
    return { id, email: row.email };
  });
  if (verified) res.clearCookie(cookieName('uit_pending'), options);
  if (verified?.passwordRequired) res.cookie(cookieName('uit_setup'), grant, { ...options, maxAge: TTL });
  return verified;
}

export async function completeRegistration(req, res) {
  const { password, adult } = req.body || {};
  if (adult !== true) return res.status(400).json({ error: 'Confirm that you are 18 or older.' });
  if (typeof password !== 'string' || password.length < 8 || password.length > 256) {
    return res.status(400).json({ error: 'Use a password with 8 to 256 characters.' });
  }
  const key = cookie(req, 'uit_setup');
  const check = checkCampusEmail(req.body?.email);
  const valid = () => key && check.ok && get(`SELECT 1 FROM email_challenges
    WHERE id=? AND email=? AND existing_id IS NULL AND code_hash='' AND expires_at>?`, digest(key), check.email, Date.now());
  const expired = () => res.status(400).json({ error: 'Start again to verify your email.', code: 'EXPIRED' });
  if (!valid()) return expired();
  const hash = await hashPassword(password);
  const id = transaction(() => {
    if (!valid() || get('SELECT id FROM users WHERE email=?', check.email)) return null;
    if (get('SELECT COUNT(*) AS n FROM users').n >= ceiling('accounts')) return -1;
    const now = nowIso();
    const result = run('INSERT INTO users(email,password_hash,created_at,email_verified_at) VALUES(?,?,?,?)',
      check.email, hash, now, now);
    run('DELETE FROM email_challenges WHERE email=?', check.email);
    return result.lastInsertRowid;
  });
  if (id === -1) return exhausted(res);
  if (!id) return expired();
  res.clearCookie(cookieName('uit_setup'), options);
  return { id, email: check.email };
}
