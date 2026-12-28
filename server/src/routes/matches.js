import { Router } from 'express';
import { adult, blocked } from '../pool.js';
import { requireAuth, throttle } from '../auth.js';
import { computeCompatibility } from '../compatibility.js';
import { ACTIVITY_KEYS, BUDGET_ORDER, VENUES } from '../config.js';
import { currentCampusSlot, minutesUntil } from '../campusclock.js';
import { all, get, nowIso, run, transaction } from '../db.js';
import { suggestDateIdeas } from '../dateideas.js';
import { freeTimeFor, isValidCell, overlapCells } from '../freetime.js';
import { publicProfile } from '../util.js';

export const matchesRouter = Router();

/** Loads a match the caller is actually part of, or null. */
function loadMatch(matchId, userId) {
  const match = get(
    'SELECT * FROM matches WHERE id = ? AND (user_a = ? OR user_b = ?) AND closed_at IS NULL',
    Number(matchId),
    userId,
    userId,
  );
  if (!match || blocked(match.user_a, match.user_b)) return null;
  for (const id of [match.user_a, match.user_b]) {
    if (!adult(get('SELECT * FROM profiles WHERE user_id=?', id))) return null;
  }
  return { match, otherId: match.user_a === userId ? match.user_b : match.user_a };
}

function withMatch(req, res, handler) {
  const found = loadMatch(req.params.id, req.user.id);
  if (!found) return res.status(404).json({ error: 'Match not found.' });
  return handler(found.match, found.otherId);
}

function serializePlan(row, userId) {
  return {
    id: row.id,
    activity: row.activity,
    title: row.title,
    description: row.description,
    day: row.day,
    slot: row.slot,
    budget: row.budget,
    venue: row.venue,
    status: row.status,
    createdAt: row.created_at,
    respondedAt: row.responded_at,
    proposedByMe: row.proposed_by === userId,
  };
}

matchesRouter.get('/matches', requireAuth, (req, res) => {
  const rows = all(
    `SELECT m.id, m.created_at, m.user_a, m.user_b
     FROM matches m
     WHERE (m.user_a = ? OR m.user_b = ?) AND m.closed_at IS NULL
     ORDER BY m.created_at DESC`,
    req.user.id,
    req.user.id,
  );

  const matches = rows.filter(row => loadMatch(row.id, req.user.id)).map((row) => {
    const otherId = row.user_a === req.user.id ? row.user_b : row.user_a;
    const profileRow = get('SELECT * FROM profiles WHERE user_id = ?', otherId);
    const lastMessage = get(
      'SELECT body, sender_id, created_at FROM messages WHERE match_id = ? ORDER BY id DESC LIMIT 1',
      row.id,
    );
    const unread = get(
      'SELECT COUNT(*) AS n FROM messages WHERE match_id = ? AND sender_id != ? AND read_at IS NULL',
      row.id,
      req.user.id,
    );

    return {
      id: row.id,
      createdAt: row.created_at,
      profile: publicProfile(profileRow),
      freeTime: freeTimeFor(req.user.id, otherId, 'summary'),
      lastMessage: lastMessage
        ? { body: lastMessage.body, mine: lastMessage.sender_id === req.user.id, createdAt: lastMessage.created_at }
        : null,
      unread: Number(unread?.n ?? 0),
    };
  });

  res.json({ matches });
});

matchesRouter.get('/matches/:id', requireAuth, (req, res) =>
  withMatch(req, res, (match, otherId) => {
    const meRow = get('SELECT * FROM profiles WHERE user_id = ?', req.user.id);
    const otherRow = get('SELECT * FROM profiles WHERE user_id = ?', otherId);

    // Matched, so the shared cells are fair game. Still only the intersection.
    const freeTime = freeTimeFor(req.user.id, otherId, 'detail');
    const compatibility = computeCompatibility(publicProfile(meRow), publicProfile(otherRow), freeTime);

    const sparks = all(
      `SELECT swiper_id, spark_note, spark_photo FROM swipes
       WHERE spark_note IS NOT NULL AND trim(spark_note) != ''
         AND ((swiper_id = ? AND target_id = ?) OR (swiper_id = ? AND target_id = ?))`,
      req.user.id,
      otherId,
      otherId,
      req.user.id,
    );

    const now = currentCampusSlot();
    let rightNow = null;
    if (now.slot) {
      const hit = (overlapCells(req.user.id, otherId) || []).find(
        (cell) => cell.day === now.dayIndex && cell.slot === now.slot.key,
      );
      if (hit) {
        rightNow = {
          slotLabel: hit.slotLabel,
          slotRange: hit.slotRange,
          endsInMinutes: minutesUntil(now.slot.end, now.minutes),
        };
      }
    }

    res.json({
      match: {
        id: match.id,
        createdAt: match.created_at,
        profile: publicProfile(otherRow),
        freeTime,
        compatibility,
        sparks: sparks.map((row) => ({
          fromMe: row.swiper_id === req.user.id,
          note: row.spark_note,
          photoIndex: row.spark_photo,
        })),
        rightNow,
        plans: all('SELECT * FROM date_plans WHERE match_id = ? ORDER BY id DESC', match.id).map((p) =>
          serializePlan(p, req.user.id),
        ),
      },
    });
  }),
);

matchesRouter.delete('/matches/:id', requireAuth, (req, res) =>
  withMatch(req, res, (match) => {
    run('UPDATE matches SET closed_at = ?, closed_by = ? WHERE id = ?', nowIso(), req.user.id, match.id);
    res.json({ ok: true });
  }),
);

// ---------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------

matchesRouter.get('/matches/:id/messages', requireAuth, (req, res) =>
  withMatch(req, res, (match) => {
    const after = Number(req.query.after || 0);
    const messages = all(
      'SELECT * FROM messages WHERE match_id = ? AND id > ? ORDER BY id ASC LIMIT 200',
      match.id,
      Number.isFinite(after) ? after : 0,
    );

    if (messages.length) run(
      'UPDATE messages SET read_at = ? WHERE match_id = ? AND sender_id != ? AND read_at IS NULL AND id <= ?',
      nowIso(),
      match.id,
      req.user.id,
      messages.at(-1).id,
    );

    res.json({
      messages: messages.map((m) => ({
        id: Number(m.id),
        body: m.body,
        mine: m.sender_id === req.user.id,
        createdAt: m.created_at,
      })),
    });
  }),
);

// Limit every route that can insert text into a conversation, including plan invitations.
function allowMessage(req, res, next) {
  const recent = get('SELECT COUNT(*) AS n FROM messages WHERE sender_id=? AND created_at>=?',
    req.user.id, new Date(Date.now() - 60000).toISOString());
  if (recent.n >= 30) {
    res.set('Retry-After', '60');
    return res.status(429).json({ error: 'Please wait a minute before sending more messages.' });
  }
  next();
}

matchesRouter.post('/matches/:id/messages', requireAuth, allowMessage, (req, res) =>
  withMatch(req, res, (match) => {
    const body = String(req.body?.body ?? '').trim();
    if (!body) return res.status(400).json({ error: 'Message is empty.' });
    if (body.length > 2000) return res.status(400).json({ error: 'Message is too long.' });

    const { lastInsertRowid } = run(
      'INSERT INTO messages (match_id, sender_id, body, created_at) VALUES (?, ?, ?, ?)',
      match.id,
      req.user.id,
      body,
      nowIso(),
    );

    const row = get('SELECT * FROM messages WHERE id = ?', lastInsertRowid);
    res.status(201).json({
      message: { id: row.id, body: row.body, mine: true, createdAt: row.created_at },
    });
  }),
);

// ---------------------------------------------------------------------------
// Free Time Match: Plan a Date
// ---------------------------------------------------------------------------

matchesRouter.get('/matches/:id/date-ideas', requireAuth, (req, res) =>
  withMatch(req, res, (match, otherId) => {
    const activity = String(req.query.activity || 'coffee');
    if (!ACTIVITY_KEYS.includes(activity)) return res.status(400).json({ error: 'Unknown activity.' });

    const meRow = get('SELECT * FROM profiles WHERE user_id = ?', req.user.id);
    const otherRow = get('SELECT * FROM profiles WHERE user_id = ?', otherId);

    const freeTime = freeTimeFor(req.user.id, otherId, 'detail');
    const { sharedInterests } = computeCompatibility(publicProfile(meRow), publicProfile(otherRow), freeTime);

    const budget = req.query.budget && req.query.budget in BUDGET_ORDER ? req.query.budget : meRow.budget;
    const venue = VENUES.some((v) => v.key === req.query.venue) ? req.query.venue : meRow.venue_preference;

    res.json({
      ideas: suggestDateIdeas({
        activity,
        sharedInterests,
        overlapSlots: freeTime.slots,
        budget,
        venue,
      }),
      context: { sharedInterests, overlapCount: freeTime.overlapCount, budget, venue },
    });
  }),
);

matchesRouter.post('/matches/:id/plans', requireAuth, allowMessage, (req, res) =>
  withMatch(req, res, (match) => {
    const { activity, title, description = '', day = null, slot = null, budget = 'low', venue = 'campus' } =
      req.body || {};

    if (!ACTIVITY_KEYS.includes(activity)) return res.status(400).json({ error: 'Choose an activity.' });
    if (!String(title || '').trim()) return res.status(400).json({ error: 'Give the plan a title.' });
    if (day !== null && !isValidCell(Number(day), String(slot))) {
      return res.status(400).json({ error: 'Pick a valid day and time.' });
    }
    if (!Object.hasOwn(BUDGET_ORDER, budget)) return res.status(400).json({ error: 'Choose a valid budget.' });
    if (!VENUES.some((v) => v.key === venue)) return res.status(400).json({ error: 'Choose a valid venue.' });

    const { lastInsertRowid } = run(
      `INSERT INTO date_plans (match_id, proposed_by, activity, title, description, day, slot, budget, venue, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'proposed', ?)`,
      match.id,
      req.user.id,
      activity,
      String(title).trim().slice(0, 120),
      String(description).slice(0, 400),
      day === null ? null : Number(day),
      day === null ? null : String(slot),
      budget,
      venue,
      nowIso(),
    );

    // Drop a line into the conversation so the invite is visible in chat too.
    run(
      'INSERT INTO messages (match_id, sender_id, body, created_at) VALUES (?, ?, ?, ?)',
      match.id,
      req.user.id,
      `Suggested a plan: ${String(title).trim().slice(0, 120)}`,
      nowIso(),
    );

    const row = get('SELECT * FROM date_plans WHERE id = ?', lastInsertRowid);
    res.status(201).json({ plan: serializePlan(row, req.user.id) });
  }),
);

matchesRouter.post('/plans/:planId/respond', requireAuth, allowMessage, (req, res) => {
  const status = req.body?.status;
  if (!['accepted', 'declined'].includes(status)) return res.status(400).json({ error: 'Unknown response.' });

  const plan = get('SELECT * FROM date_plans WHERE id = ?', Number(req.params.planId));
  if (!plan) return res.status(404).json({ error: 'Plan not found.' });

  const found = loadMatch(plan.match_id, req.user.id);
  if (!found) return res.status(404).json({ error: 'Plan not found.' });
  if (plan.status !== 'proposed') return res.status(409).json({ error: 'This plan already has a response.' });
  if (plan.proposed_by === req.user.id) {
    return res.status(400).json({ error: 'Wait for them to respond to your plan.' });
  }

  run('UPDATE date_plans SET status = ?, responded_at = ? WHERE id = ?', status, nowIso(), plan.id);
  run(
    'INSERT INTO messages (match_id, sender_id, body, created_at) VALUES (?, ?, ?, ?)',
    plan.match_id,
    req.user.id,
    status === 'accepted' ? `Accepted: ${plan.title}` : `Cannot make it: ${plan.title}`,
    nowIso(),
  );

  res.json({ plan: serializePlan(get('SELECT * FROM date_plans WHERE id = ?', plan.id), req.user.id) });
});

// ---------------------------------------------------------------------------
// Safety
// ---------------------------------------------------------------------------

matchesRouter.post('/blocks', requireAuth, (req, res) => {
  const blockedId = Number(req.body?.userId);
  if (!Number.isInteger(blockedId) || blockedId === req.user.id || !get('SELECT 1 FROM profiles WHERE user_id=?', blockedId)) {
    return res.status(400).json({ error: 'Invalid profile.' });
  }

  transaction(() => {
    run(
    'INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING',
    req.user.id,
    blockedId,
    nowIso(),
  );

  const [a, b] = req.user.id < blockedId ? [req.user.id, blockedId] : [blockedId, req.user.id];
  run('UPDATE matches SET closed_at = ?, closed_by = ? WHERE user_a = ? AND user_b = ?', nowIso(), req.user.id, a, b);
  });

  res.json({ ok: true });
});

matchesRouter.post('/reports', requireAuth, throttle(6), (req, res) => {
  const reportedId = Number(req.body?.userId);
  const reason = String(req.body?.reason || '').trim();
  if (!Number.isInteger(reportedId) || !reason || reportedId === req.user.id || !get('SELECT 1 FROM profiles WHERE user_id=?', reportedId)) return res.status(400).json({ error: 'Tell us what happened.' });

  run(
    'INSERT INTO reports (reporter_id, reported_id, reason, details, created_at) VALUES (?, ?, ?, ?, ?)',
    req.user.id,
    reportedId,
    reason.slice(0, 80),
    String(req.body?.details || '').slice(0, 1000),
    nowIso(),
  );

  res.json({ ok: true });
});
// Provisioned by a trusted operator after review. No domain-based, first-user
// or request-body path grants moderator access.
function requireModerator(req, res, next) {
  if (!get('SELECT 1 FROM moderators WHERE user_id=?', req.user.id)) {
    return res.status(403).json({ error: 'Moderator access required.' });
  }
  next();
}

matchesRouter.get('/moderation', requireAuth, requireModerator, (req, res) => {
  const reports = all(`SELECT r.id, r.reason, r.details, r.created_at AS createdAt,
    p.display_name AS subject FROM reports r JOIN profiles p ON p.user_id=r.reported_id
    WHERE r.status='open' AND r.reported_id<>? AND r.reporter_id<>? ORDER BY r.id LIMIT 50`,
    req.user.id, req.user.id);
  res.json({ reports });
});

matchesRouter.post('/moderation/:id', requireAuth, requireModerator, (req, res) => {
  const decision = req.body?.decision;
  if (!['dismissed', 'suspended'].includes(decision)) return res.status(400).json({ error: 'Choose a review outcome.' });
  const report = get("SELECT * FROM reports WHERE id=? AND status='open' AND reported_id<>? AND reporter_id<>?",
    Number(req.params.id), req.user.id, req.user.id);
  if (!report) return res.status(404).json({ error: 'Report unavailable.' });
  transaction(() => {
    const now = nowIso();
    run('UPDATE reports SET status=?, reviewed_at=?, reviewed_by=? WHERE id=?', decision, now, req.user.id, report.id);
    if (decision === 'suspended') {
      const id = report.reported_id;
      run('UPDATE users SET suspended_at=? WHERE id=?', now, id);
      run('DELETE FROM sessions WHERE user_id=?', id);
      run('UPDATE profiles SET paused=1 WHERE user_id=?', id);
      run('UPDATE matches SET closed_at=? WHERE (user_a=? OR user_b=?) AND closed_at IS NULL', now, id, id);
    }
  });
  res.json({ ok: true });
});
