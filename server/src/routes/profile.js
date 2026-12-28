import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import sharp from 'sharp';
import { requireAuth, mediaViewer, throttle, verifyPassword, destroySession } from '../auth.js';
import { MAX_PHOTOS, MAX_UPLOAD_BYTES, MAX_WEEKLY_CELLS, UPLOADS_DIR } from '../config.js';
import { get, nowIso, run, transaction, usesBlob } from '../db.js';
import { getOwnAvailability, replaceAvailability, isValidCell } from '../freetime.js';
import { ownProfile, parseJsonArray, validateProfile, calcAge } from '../util.js';
import { budget, exhausted, fitsPhoto, reserve } from '../limits.js';
import { canViewPhoto } from '../pool.js';

export const profileRouter = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 0 } });

function readProfile(userId) {
  return get('SELECT * FROM profiles WHERE user_id = ?', userId);
}

profileRouter.get('/me', requireAuth, (req, res) => {
  res.json({ profile: ownProfile(readProfile(req.user.id), req.user.email) });
});

profileRouter.put('/me', requireAuth, throttle(40), (req, res) => {
  const existing = readProfile(req.user.id);
  const input = req.body || {};
  const hasAge = input.minAge !== undefined || input.maxAge !== undefined;
  const { errors, fields } = validateProfile(hasAge && existing
    ? { minAge: existing.min_age, maxAge: existing.max_age, ...input } : input, { partial: Boolean(existing) });
  if (errors.length) return res.status(400).json({ error: errors[0], errors });
  if (existing && fields.birthdate && fields.birthdate !== existing.birthdate) {
    return res.status(400).json({ error: 'Birthdate cannot be changed here.' });
  }
  if (fields.paused === 0 && !existing?.consented_at && !fields.consented_at) {
    return res.status(400).json({ error: 'Confirm your display name and choose to join discovery.' });
  }
  if (calcAge(fields.birthdate ?? existing?.birthdate) < 18) return res.status(403).json({ error: 'Adults only.' });
  fields.updated_at = nowIso();
  fields.is_complete = 1;
  // Column names come exclusively from the fixed server-side field list.
  if (!existing) {
    fields.free_time_enabled = 0;
    const columns = Object.keys(fields);
    run(`INSERT INTO profiles (user_id,${columns.join(',')}) VALUES (?,${columns.map(() => '?').join(',')})`,
      req.user.id, ...Object.values(fields));
  } else {
    run(`UPDATE profiles SET ${Object.keys(fields).map(key => key + '=?').join(',')} WHERE user_id=?`,
      ...Object.values(fields), req.user.id);
  }
  res.json({ profile: ownProfile(readProfile(req.user.id), req.user.email) });
});

async function sanitize(buffer) {
  const image = sharp(buffer, { limitInputPixels: 20_000_000, failOn: 'warning' });
  const info = await image.metadata();
  if (!['jpeg', 'png', 'webp'].includes(info.format) || (info.pages ?? 1) !== 1) throw new Error('Unsupported photo');
  // Bake orientation, discard location/EXIF, and never serve user-supplied bytes.
  return image.rotate().resize(1440, 1440, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 85 }).toBuffer();
}

export async function servePhoto(req, res, next) {
  try {
    const viewer = mediaViewer(req);
    const file = req.params.file;
    if (!viewer || !/^[\w-]+\.(png|jpe?g|webp)$/i.test(file)) return res.sendStatus(404);
    const url = '/uploads/' + file;
    const stored = get('SELECT owner_id FROM private_photos WHERE url=?', url);
    const owner = stored?.owner_id ?? get('SELECT user_id FROM profiles, json_each(photos) WHERE json_each.value=?', url)?.user_id;
    if (!owner || !canViewPhoto(viewer, owner)) return res.sendStatus(404);
    res.set({ 'Cache-Control': 'private, no-store', 'Cross-Origin-Resource-Policy': 'same-origin', 'X-Content-Type-Options': 'nosniff' });
    const image = stored ? get('SELECT image FROM private_photos WHERE url=?', url).image
      : await sanitize(await fs.readFile(path.join(UPLOADS_DIR, file)));
    if (!reserve('mediaBytes', image.byteLength)) return exhausted(res);
    res.type('image/webp').send(Buffer.from(image));
  } catch (err) {
    if (err.code === 'ENOENT') return res.sendStatus(404);
    next(err);
  }
}

profileRouter.post('/photos', requireAuth, throttle(10), budget('upload'), upload.single('photo'), async (req, res, next) => {
  if (!req.file) return res.status(400).json({ error: 'No image received.' });
  let image;
  try {
    image = await sanitize(req.file.buffer);
  } catch {
    return res.status(400).json({ error: 'Choose a valid still JPEG, PNG or WebP up to 20 megapixels.' });
  }
  try {
    const profile = readProfile(req.user.id);
    if (!profile) return res.status(409).json({ error: 'Create a profile first.' });
    const photos = parseJsonArray(profile.photos);
    if (photos.length >= MAX_PHOTOS) return res.status(400).json({ error: `You can have up to ${MAX_PHOTOS} photos.` });
    if (!fitsPhoto(image)) return exhausted(res);
    const url = '/uploads/' + crypto.randomUUID() + '.webp';
    photos.push(url);
    transaction(() => {
      run('INSERT INTO private_photos(url,owner_id,image) VALUES(?,?,?)', url, req.user.id, image);
      run('UPDATE profiles SET photos=?, updated_at=? WHERE user_id=?', JSON.stringify(photos), nowIso(), req.user.id);
    });
    res.status(201).json({ url, photos });
  } catch (err) { next(err); }
});

profileRouter.delete('/photos', requireAuth, (req, res) => {
  const { url } = req.body || {};
  const original = parseJsonArray(readProfile(req.user.id)?.photos);
  if (!original.includes(url)) return res.sendStatus(404);
  const photos = original.filter(p => p !== url);
  transaction(() => {
    run('DELETE FROM private_photos WHERE owner_id=? AND url=?', req.user.id, url);
    run('UPDATE profiles SET photos=?, updated_at=? WHERE user_id=?', JSON.stringify(photos), nowIso(), req.user.id);
  });
  res.json({ photos });
});

profileRouter.delete('/me', requireAuth, throttle(5), async (req, res, next) => {
  try {
    if (usesBlob()) return res.status(503).json({ error: 'Deletion requires coordinated removal from the remote account store.' });
    const { password } = req.body || {};
    const user = get('SELECT password_hash FROM users WHERE id=?', req.user.id);
    if (typeof password !== 'string' || password.length > 1024 || !await verifyPassword(password, user.password_hash)) {
      return res.status(403).json({ error: 'Enter your current password to delete your account.' });
    }
    transaction(() => {
      destroySession(req.token, res);
      run('DELETE FROM daily_fate WHERE target_id=?', req.user.id);
      run('DELETE FROM email_challenges WHERE email=?', req.user.email);
      run('DELETE FROM users WHERE id=?', req.user.id);
    });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// ---------------------------------------------------------------------------
// Free Time Match: a student's own weekly timetable.
// There is deliberately no endpoint that returns anyone else's cells.
// ---------------------------------------------------------------------------

profileRouter.get('/availability', requireAuth, (req, res) => {
  const profile = readProfile(req.user.id);
  res.json({
    cells: getOwnAvailability(req.user.id),
    enabled: Boolean(profile?.free_time_enabled),
    budget: profile?.budget ?? 'low',
    venuePreference: profile?.venue_preference ?? 'either',
  });
});

profileRouter.put('/availability', requireAuth, throttle(12), (req, res) => {
  const profile = readProfile(req.user.id);
  if (!profile) return res.status(400).json({ error: 'Finish your profile first.' });

  const { cells, enabled, budget, venuePreference } = req.body || {};

  if (cells !== undefined) {
    if (!Array.isArray(cells)) return res.status(400).json({ error: 'Availability must be a list of time slots.' });
    if (cells.length > MAX_WEEKLY_CELLS) return res.status(400).json({ error: 'That is more slots than a week has.' });
    if (cells.some(c => !isValidCell(c?.day, c?.slot))) return res.status(400).json({ error: 'Invalid time slot.' });
  }

  const settings = {};
  if (enabled !== undefined) settings.freeTimeEnabled = enabled;
  if (budget !== undefined) settings.budget = budget;
  if (venuePreference !== undefined) settings.venuePreference = venuePreference;

  if (Object.keys(settings).length) {
    const { errors, fields } = validateProfile(settings, { partial: true });
    if (errors.length) return res.status(400).json({ error: errors[0], errors });

    const entries = Object.entries(fields);
    const setClause = entries.map(([column]) => `${column} = ?`).join(', ');
    run(
      `UPDATE profiles SET ${setClause}, updated_at = ? WHERE user_id = ?`,
      ...entries.map(([, value]) => value),
      nowIso(),
      req.user.id,
    );
  }

  if (cells) replaceAvailability(req.user.id, cells);
  const updated = readProfile(req.user.id);
  res.json({
    cells: getOwnAvailability(req.user.id),
    enabled: Boolean(updated.free_time_enabled),
    budget: updated.budget,
    venuePreference: updated.venue_preference,
  });
});
