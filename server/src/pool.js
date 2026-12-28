import { all, get, pairKey } from './db.js';
import { GENDER_TO_PREFERENCE, calcAge, parseJsonArray } from './util.js';

export function adult(profile) {
  const age = calcAge(profile?.birthdate);
  return Boolean(profile?.is_complete && age >= 18 && age <= 80);
}

export function blocked(a, b) {
  return Boolean(get('SELECT 1 FROM blocks WHERE (blocker_id=? AND blocked_id=?) OR (blocker_id=? AND blocked_id=?)', a, b, b, a));
}

function accepts(profile, candidate) {
  const age = calcAge(candidate.birthdate);
  return age >= profile.min_age && age <= profile.max_age &&
    (profile.interested_in === 'everyone' || profile.interested_in === GENDER_TO_PREFERENCE[candidate.gender]);
}

function eligible(me, candidate, filters) {
  if (!adult(candidate) || !accepts(me, candidate) || !accepts(candidate, me)) return false;
  if ((filters.year || filters.semester || filters.major) && !candidate.campus_visible) return false;
  return (!filters.year || candidate.study_year === filters.year) &&
    (!filters.semester || candidate.study_semester === filters.semester) &&
    (!filters.major || candidate.major === filters.major) &&
    (!filters.interest || parseJsonArray(candidate.interests).includes(filters.interest)) &&
    (!filters.intention || candidate.intention === filters.intention);
}

// Daily picks, likes, photo loads and the swipe endpoint all re-check current visibility.
export function listEligibleRows(userId, me, { target, incoming = false } = {}) {
  if (!adult(me) || me.paused || !me.consented_at) return [];
  const filters = JSON.parse(me.filters);
  const rows = all(`SELECT p.* FROM profiles p JOIN users u ON u.id=p.user_id
    WHERE u.suspended_at IS NULL AND p.user_id != ? AND p.is_complete=1
      AND p.paused=0 AND p.consented_at IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM swipes s WHERE s.swiper_id=? AND s.target_id=p.user_id)
      AND NOT EXISTS (SELECT 1 FROM blocks b WHERE
        (b.blocker_id=? AND b.blocked_id=p.user_id) OR (b.blocker_id=p.user_id AND b.blocked_id=?))
      AND NOT EXISTS (SELECT 1 FROM matches m WHERE m.user_a=min(?,p.user_id) AND m.user_b=max(?,p.user_id))
      ${target !== undefined ? 'AND p.user_id=?' : ''}
      ${incoming ? "AND EXISTS (SELECT 1 FROM swipes s WHERE s.swiper_id=p.user_id AND s.target_id=? AND s.action IN ('like','superlike'))" : ''}
      ${target === undefined && !incoming ? 'ORDER BY RANDOM()' : ''}`,
    userId, userId, userId, userId, userId, userId,
    ...(target !== undefined ? [target] : []), ...(incoming ? [userId] : []));
  const found = [];
  for (const row of rows) {
    if (eligible(me, row, filters)) found.push(row);
    if (!incoming && found.length === 60) break;
  }
  return found;
}

export function canViewPhoto(viewer, owner) {
  if (viewer === owner) return true;
  const me = get('SELECT * FROM profiles WHERE user_id=?', viewer);
  if (!adult(me) || blocked(viewer, owner)) return false;
  if (get('SELECT 1 FROM matches WHERE user_a=? AND user_b=? AND closed_at IS NULL', ...pairKey(viewer, owner))) {
    return adult(get('SELECT * FROM profiles WHERE user_id=?', owner));
  }
  return listEligibleRows(viewer, me, { target: owner }).length > 0;
}

export function hashString(text) {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash);
}
