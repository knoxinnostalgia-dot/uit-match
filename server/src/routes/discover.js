import { Router } from 'express';
import { requireAuth, throttle } from '../auth.js';
import { computeCompatibility } from '../compatibility.js';
import { all, get, nowIso, pairKey, run, transaction } from '../db.js';
import { freeTimeFor } from '../freetime.js';
import { listEligibleRows } from '../pool.js';
import { budget } from '../limits.js';
import { publicProfile } from '../util.js';

export const discoverRouter = Router();

const DECK_SIZE = 20;
const REWIND_MS = 10 * 60 * 1000;

async function requireOwnProfile(req, res) {
  const profile = await get('SELECT * FROM profiles WHERE user_id = ?', req.user.id);
  if (!profile || !profile.is_complete) {
    res.status(409).json({ error: 'Finish your profile before browsing.', code: 'PROFILE_INCOMPLETE' });
    return null;
  }
  return profile;
}

async function dropSparkMessages(matchId, userA, userB) {
  const already = await get(`SELECT 1 AS ok FROM messages WHERE match_id = ? AND body LIKE '✦%'`, matchId);
  if (already) return;

  const rows = await all(
    `SELECT swiper_id, spark_note FROM swipes
     WHERE spark_note IS NOT NULL AND trim(spark_note) != ''
       AND ((swiper_id = ? AND target_id = ?) OR (swiper_id = ? AND target_id = ?))`,
    userA,
    userB,
    userB,
    userA,
  );
  for (const row of rows) {
    await run(
      'INSERT INTO messages (match_id, sender_id, body, created_at) VALUES (?, ?, ?, ?)',
      matchId,
      row.swiper_id,
      `✦ Spark: ${row.spark_note}`,
      nowIso(),
    );
  }
}

discoverRouter.get('/discover', requireAuth, async (req, res) => {
  const me = await requireOwnProfile(req, res);
  if (!me) return;

  const viewer = publicProfile(me);
  const rows = await listEligibleRows(req.user.id, me);

  const cards = [];
  for (const row of rows) {
    const candidate = publicProfile(row);
    const freeTime = await freeTimeFor(req.user.id, row.user_id, 'summary');
    const compatibility = computeCompatibility(viewer, candidate, freeTime);
    cards.push({ ...candidate, likesMe: false, freeTime, compatibility });
  }
  cards.sort((a, b) => b.compatibility.score - a.compatibility.score);
  cards.splice(DECK_SIZE);

  res.json({ cards });
});

discoverRouter.post('/swipes/rewind', requireAuth, throttle(12), async (req, res) => {
  const me = await requireOwnProfile(req, res);
  if (!me) return;

  const last = await get('SELECT * FROM swipes WHERE swiper_id = ? ORDER BY id DESC LIMIT 1', req.user.id);
  if (!last || last.action !== 'pass') {
    return res.status(400).json({ error: 'You can only rewind a pass.' });
  }
  if (Date.now() - new Date(last.created_at).getTime() > REWIND_MS) {
    return res.status(400).json({ error: 'That pass is too old to rewind.' });
  }

  await run('DELETE FROM swipes WHERE id = ?', last.id);
  res.json({ ok: true, restoredId: last.target_id });
});

discoverRouter.post('/swipes', requireAuth, throttle(60), budget('swipe'), async (req, res) => {
  const me = await requireOwnProfile(req, res);
  if (!me) return;

  const targetId = Number(req.body?.targetId);
  const action = req.body?.action;


  if (!['like', 'pass', 'superlike'].includes(action)) {
    return res.status(400).json({ error: 'Unknown swipe action.' });
  }
  if (!Number.isInteger(targetId) || targetId === req.user.id) {
    return res.status(400).json({ error: 'Invalid profile.' });
  }

  const [target] = await listEligibleRows(req.user.id, me, { target: targetId });
  if (!target) return res.status(404).json({ error: 'That profile is no longer available.' });
  const card = publicProfile(target);
  const { sparkPhoto, sparkPrompt } = req.body;
  if ((sparkPrompt != null && sparkPhoto != null) ||
      (req.body.sparkNote != null && (typeof req.body.sparkNote !== 'string' || req.body.sparkNote.length > 120))) {
    return res.status(400).json({ error: 'Choose one highlight and keep your note under 120 characters.' });
  }
  let sparkNote = req.body.sparkNote?.trim() || null;
  if (sparkPrompt != null) {
    if (!Number.isInteger(sparkPrompt) || !card.prompts[sparkPrompt]) return res.status(400).json({ error: 'That prompt is unavailable.' });
    sparkNote = 'Liked your answer to “' + card.prompts[sparkPrompt].question + '”' + (sparkNote ? ': ' + sparkNote : '');
  } else if (sparkPhoto != null) {
    if (!Number.isInteger(sparkPhoto) || !card.photos[sparkPhoto]) return res.status(400).json({ error: 'That photo is unavailable.' });
    sparkNote ||= 'Liked your photo';
  }
  const match = await transaction(async () => {
    const inserted = await run(
      `INSERT INTO swipes (swiper_id, target_id, action, created_at, spark_note, spark_photo)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (swiper_id, target_id) DO NOTHING`,
      req.user.id,
      targetId,
      action,
      nowIso(),
      action === 'pass' ? null : sparkNote,
      action === 'pass' ? null : sparkPhoto ?? null,
    );

    if (!inserted.changes || action === 'pass') return null;

    const reciprocal = await get(
      `SELECT 1 FROM swipes WHERE swiper_id = ? AND target_id = ? AND action IN ('like', 'superlike')`,
      targetId,
      req.user.id,
    );
    if (!reciprocal) return null;

    const [userA, userB] = pairKey(req.user.id, targetId);
    await run(
      `INSERT INTO matches (user_a, user_b, created_at) VALUES (?, ?, ?)
       ON CONFLICT (user_a, user_b) DO NOTHING`,
      userA,
      userB,
      nowIso(),
    );
    const match = await get('SELECT * FROM matches WHERE user_a = ? AND user_b = ?', userA, userB);
    if (match.closed_at) return null;
    await dropSparkMessages(match.id, req.user.id, targetId);

    return match;
  });
  if (!match) return res.json({ match: null });
  const sparkRows = await all(
    `SELECT swiper_id, spark_note, spark_photo FROM swipes
     WHERE spark_note IS NOT NULL AND trim(spark_note) != ''
       AND ((swiper_id = ? AND target_id = ?) OR (swiper_id = ? AND target_id = ?))`,
    req.user.id,
    targetId,
    targetId,
    req.user.id,
  );

  res.json({
    match: {
      id: match.id,
      createdAt: match.created_at,
      profile: publicProfile(target),
      freeTime: await freeTimeFor(req.user.id, targetId, 'detail'),
      sparks: sparkRows.map((row) => ({
        fromMe: row.swiper_id === req.user.id,
        note: row.spark_note,
        photoIndex: row.spark_photo,
      })),
    },
  });
});
