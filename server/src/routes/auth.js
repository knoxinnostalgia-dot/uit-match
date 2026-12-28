import { Router } from 'express';
import {
  checkCampusEmail,
  createSession,
  destroySession,
  hashPassword,
  throttle,
  normalizeEmail,
  requireAuth,
  verifyPassword,
} from '../auth.js';
import { get, nowIso, persistAccounts, run } from '../db.js';
import { ownProfile } from '../util.js';

export const authRouter = Router();
authRouter.post(['/signup', '/login'], throttle(20));
const asyncRoute = handler => (req, res, next) => handler(req, res).catch(next);

function loadMe(userId, email) {
  const profileRow = get('SELECT * FROM profiles WHERE user_id = ?', userId);
  return { user: { id: userId, email, moderator: Boolean(get('SELECT 1 FROM moderators WHERE user_id = ?', userId)) },
    profile: ownProfile(profileRow, email) };
}

authRouter.post('/signup', asyncRoute(async (req, res) => {
  const { password, adult } = req.body || {};
  if (adult !== true) return res.status(400).json({ error: 'Confirm that you are 18 or older.' });
  const check = checkCampusEmail(req.body?.email);
  if (!check.ok) return res.status(400).json({ error: check.error });

  if (typeof password !== 'string' || password.length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters.' });
  }

  const existing = get('SELECT id FROM users WHERE email = ?', check.email);
  if (existing) return res.status(409).json({ error: 'That email is already registered. Try signing in.' });

  const passwordHash = await hashPassword(password);
  if (get("SELECT id FROM users WHERE email = ?", check.email)) return res.status(409).json({ error: "Email already in use." });
  run(
    'INSERT INTO users (email, password_hash, created_at) VALUES (?, ?, ?)',
    check.email,
    passwordHash,
    nowIso(),
  );
  try {
    await persistAccounts();
  } catch (err) {
    return res.status(err.status || 503).json({ error: err.message || 'Could not save your account. Please try again.' });
  }
  const created = get('SELECT id, email FROM users WHERE email = ?', check.email);
  if (!created) {
    return res.status(503).json({ error: 'Could not save your account. Please try again.' });
  }
  const token = createSession(created.id, res);
  res.status(201).json({ token, ...loadMe(created.id, created.email) });
}));

authRouter.post('/login', asyncRoute(async (req, res) => {
  const email = normalizeEmail(req.body?.email);
  const password = req.body?.password;

  const user = get('SELECT * FROM users WHERE email = ?', email);
  if (!user || user.suspended_at) {
    return res.status(401).json({
      error: 'Email or password is incorrect.',
    });
  }
  const ok = typeof password === 'string' && (await verifyPassword(password, user.password_hash));
  if (!ok) return res.status(401).json({ error: 'Email or password is incorrect.' });

  try {
    await persistAccounts();
  } catch (err) {
    return res.status(err.status || 503).json({ error: err.message || 'Could not save your account. Please try again.' });
  }
  const saved = get('SELECT id, email FROM users WHERE email = ? AND id = ? AND suspended_at IS NULL', email, user.id);
  if (!saved) {
    return res.status(503).json({ error: 'Could not save your account. Please try again.' });
  }
  const token = createSession(saved.id, res);
  res.json({ token, ...loadMe(saved.id, saved.email) });
}));

authRouter.post('/logout', requireAuth, (req, res) => {
  destroySession(req.token, res);
  res.json({ ok: true });
});

authRouter.get('/me', requireAuth, (req, res) => {
  res.json(loadMe(req.user.id, req.user.email));
});
