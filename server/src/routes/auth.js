import { usesPostgres } from '../postgres.js';
import { Router } from 'express';
import { isOwner, checkCampusEmail, cookie, createSession, destroySession, digest, hashPassword, throttle,
  normalizeEmail, requireAuth, sessionUser, verifyPassword } from '../auth.js';
import { get, run } from '../db.js';
import { ownProfile } from '../util.js';
import { completeRegistration, beginVerification, confirmVerification, resendVerification } from '../verification.js';

export const authRouter = Router();
const asyncRoute = handler => (req, res, next) => Promise.resolve().then(() => handler(req, res)).catch(next);
const invalid = res => res.status(401).json({ error: 'Email or password is incorrect.' });
const mailbox = req => digest(normalizeEmail(req.body?.email).slice(0, 255));

authRouter.post(['/signup', '/login', '/verify', '/resend', '/complete'], throttle(30));
authRouter.post('/login', throttle(10, 10 * 60000, mailbox));
authRouter.post(['/signup', '/resend'], throttle(12, 10 * 60000));

async function loadMe(user) {
  const row = await get('SELECT * FROM profiles WHERE user_id = ?', user.id);
  return { user: { id: user.id, email: user.email, emailVerified: !usesPostgres(),
    moderator: await isOwner(user.id) },
    profile: ownProfile(row, user.email) };
}

async function startSession(req, res, user) {
  const old = cookie(req, 'uit_session');
  if (old) await run('DELETE FROM sessions WHERE token=?', digest(old));
  await createSession(user.id, res);
  res.json(await loadMe(user));
}

authRouter.post('/signup', asyncRoute(async (req, res) => {
  const check = checkCampusEmail(req.body?.email);
  if (!check.ok) return res.status(400).json({ error: check.error });
  if (Object.keys(req.body).some(key => key !== 'email')) return res.status(400).json({ error: 'Enter only your campus email first.' });
  return beginVerification(req, res, check.email, '');
}));

authRouter.post('/login', asyncRoute(async (req, res) => {
  const { email, password } = req.body || {};
  const check = checkCampusEmail(email);
  if (!check.ok || typeof password !== 'string' || password.length > 1024) return invalid(res);
  const user = await get('SELECT * FROM users WHERE email=?', check.email);
  if (!user || user.suspended_at) {
    await hashPassword(password);
    return invalid(res);
  }
  if (!await verifyPassword(password, user.password_hash)) return invalid(res);
  const saved = await get('SELECT * FROM users WHERE id=? AND email=? AND password_hash=? AND suspended_at IS NULL',
    user.id, user.email, user.password_hash);
  if (!saved) return invalid(res);
  if (!saved.email_verified_at) return beginVerification(req, res, saved.email, saved.password_hash, saved.id);
  await startSession(req, res, saved);
}));

authRouter.post('/resend', asyncRoute(resendVerification));
authRouter.post('/verify', asyncRoute(async (req, res) => {
  const user = await confirmVerification(req, res);
  if (!user) return res.status(400).json({ error: 'That code is incorrect or has expired. Try again or request a new code.' });
  if (user.passwordRequired || user.signInRequired) return res.json(user);
  await startSession(req, res, user);
}));

authRouter.post('/complete', asyncRoute(async (req, res) => {
  const user = await completeRegistration(req, res);
  if (!user?.id || res.headersSent) return;
  await startSession(req, res, user);
}));

authRouter.post('/logout', requireAuth, async (req, res) => {
  await destroySession(req.token, res);
  res.json({ ok: true });
});

authRouter.get('/session', async (req, res) => {
  const user = await sessionUser(req);
  if (!user) return res.sendStatus(204);
  res.json(await loadMe(user));
});
authRouter.get('/me', requireAuth, async (req, res) => res.json(await loadMe(req.user)));
