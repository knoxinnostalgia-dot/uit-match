import { get, run } from './db.js';

// Local application guardrails. A provider can meter other traffic and read
// overhead too, so these are intentionally independent of provider billing.
const caps = {
  email: 40, message: 2500, swipe: 8000, upload: 120, mediaBytes: 25_000_000,
  photoBytes: 64_000_000, accounts: 300,
};

export function ceiling(metric) {
  const value = Number(process.env['UIT_LIMIT_' + metric.toUpperCase()] ?? caps[metric]);
  return Number.isSafeInteger(value) && value >= 0 ? Math.min(value, caps[metric]) : 0;
}

// An atomic upsert keeps a failed reservation from incrementing the counter.
export function reserve(metric, quantity = 1) {
  const max = ceiling(metric);
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > max) return false;
  const key = new Date().toISOString().slice(0, 10);
  return run(`INSERT INTO app_usage(metric,window_key,used) VALUES(?,?,?)
    ON CONFLICT(metric) DO UPDATE SET window_key=excluded.window_key,
      used=CASE WHEN window_key=excluded.window_key THEN used+excluded.used ELSE excluded.used END
    WHERE window_key<>excluded.window_key OR used+excluded.used<=?`, metric, key, quantity, max).changes === 1;
}

export function exhausted(res) {
  return res.status(429).json({ error: 'This service has reached its limit. Please try again later.', code: 'CAPACITY' });
}

export function budget(metric) {
  return (_req, res, next) => reserve(metric) ? next() : exhausted(res);
}

export function fitsPhoto(image) {
  const bytes = get('SELECT COALESCE(SUM(length(image)), 0) AS n FROM private_photos').n;
  return bytes + image.byteLength <= ceiling('photoBytes');
}
