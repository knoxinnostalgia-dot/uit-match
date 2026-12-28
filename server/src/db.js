import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { DATA_DIR, DB_PATH, UPLOADS_DIR } from './config.js';
import { initHostedStorage, usesPostgres, query } from './postgres.js';

export const nowIso = () => new Date().toISOString();
const toNumber = value => typeof value === 'bigint' ? Number(value) : value;
let db;
export const usesBlob = () => Boolean(process.env.BLOB_STORE_ID ||
  Object.keys(process.env).some(k => k.endsWith('BLOB_READ_WRITE_TOKEN') && process.env[k]));
export const persistenceMode = () => usesPostgres() ? 'postgres' : 'local';

export async function initDb() {
  if (usesBlob()) throw Error('Legacy snapshot storage is disabled.');
  if (process.env.VERCEL || process.env.VERCEL_ENV || process.env.UIT_PREVIEW_DATABASE_URL) {
    initHostedStorage();
    return;
  }
  if (usesPostgres() || db) return;
  if (DB_PATH !== ':memory:') {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }
  db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON');
  applySchema();
}

export function run(sql, ...params) {
  if (usesPostgres()) return query(sql, params, 'run');
  const result = db.prepare(sql).run(...params);
  return { changes: toNumber(result.changes), lastInsertRowid: toNumber(result.lastInsertRowid) };
}

export function get(sql, ...params) {
  return usesPostgres() ? query(sql, params, 'get') : db.prepare(sql).get(...params);
}

export function all(sql, ...params) {
  return usesPostgres() ? query(sql, params, 'all') : db.prepare(sql).all(...params);
}

/** Matches are stored with the lower user id first so a pair can only exist once. */
export function pairKey(a, b) {
  return a < b ? [a, b] : [b, a];
}

function applySchema() {
  db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  email          TEXT NOT NULL UNIQUE,
  password_hash  TEXT NOT NULL,
  created_at     TEXT NOT NULL,
  last_active_at TEXT
);

CREATE TABLE IF NOT EXISTS profiles (
  user_id       INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  display_name  TEXT NOT NULL,
  birthdate     TEXT NOT NULL,
  gender        TEXT NOT NULL,
  interested_in TEXT NOT NULL,
  major         TEXT,
  study_year    INTEGER,
  study_semester INTEGER,
  bio           TEXT NOT NULL DEFAULT '',
  interests     TEXT NOT NULL DEFAULT '[]',
  photos        TEXT NOT NULL DEFAULT '[]',
  min_age       INTEGER NOT NULL DEFAULT 18,
  max_age       INTEGER NOT NULL DEFAULT 30,
  is_complete   INTEGER NOT NULL DEFAULT 0,
  updated_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token      TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

-- The challenge key is random and lives only in a short-lived HttpOnly cookie.
CREATE TABLE IF NOT EXISTS app_usage (
  metric TEXT PRIMARY KEY,
  window_key TEXT NOT NULL,
  used INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS email_challenges (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  existing_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  tries INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_challenge_expiry ON email_challenges(expires_at);
CREATE TABLE IF NOT EXISTS delivery_limits (
  mailbox TEXT PRIMARY KEY,
  last_at INTEGER NOT NULL,
  started_at INTEGER NOT NULL,
  sends INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS swipes (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  swiper_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  action     TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (swiper_id, target_id)
);

CREATE TABLE IF NOT EXISTS matches (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_a     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_b     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  closed_at  TEXT,
  closed_by  INTEGER,
  UNIQUE (user_a, user_b)
);

CREATE TABLE IF NOT EXISTS messages (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  match_id   INTEGER NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  sender_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body       TEXT NOT NULL,
  created_at TEXT NOT NULL,
  read_at    TEXT
);

CREATE TABLE IF NOT EXISTS blocks (
  blocker_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (blocker_id, blocked_id)
);

CREATE TABLE IF NOT EXISTS reports (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  reporter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reported_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason      TEXT NOT NULL,
  details     TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL
);

-- Free Time Match: one row per weekly slot a student marks themselves free.
-- Stored separately from profiles because it is the most privacy-sensitive data
-- in the app and must never be joined into a public profile payload.
CREATE TABLE IF NOT EXISTS availability (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day     INTEGER NOT NULL,
  slot    TEXT NOT NULL,
  PRIMARY KEY (user_id, day, slot)
);

-- Free Time Match: a date proposed by one matched student to the other.
CREATE TABLE IF NOT EXISTS date_plans (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  match_id     INTEGER NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  proposed_by  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  activity     TEXT NOT NULL,
  title        TEXT NOT NULL,
  description  TEXT NOT NULL DEFAULT '',
  day          INTEGER,
  slot         TEXT,
  budget       TEXT NOT NULL DEFAULT 'low',
  venue        TEXT NOT NULL DEFAULT 'campus',
  status       TEXT NOT NULL DEFAULT 'proposed',
  created_at   TEXT NOT NULL,
  responded_at TEXT
);

CREATE TABLE IF NOT EXISTS private_photos (
  url TEXT PRIMARY KEY,
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  image BLOB NOT NULL
);
CREATE TABLE IF NOT EXISTS moderators (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  approved_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_swipes_target ON swipes (target_id, action);
CREATE INDEX IF NOT EXISTS idx_messages_match ON messages (match_id, id);
CREATE INDEX IF NOT EXISTS idx_matches_users ON matches (user_a, user_b);
CREATE INDEX IF NOT EXISTS idx_availability_slot ON availability (day, slot);
CREATE INDEX IF NOT EXISTS idx_date_plans_match ON date_plans (match_id, id);

CREATE TABLE IF NOT EXISTS daily_fate (
  user_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date_key  TEXT NOT NULL,
  target_id INTEGER NOT NULL,
  PRIMARY KEY (user_id, date_key)
);
`);

/** Additive migration so an existing database picks up new columns without being rebuilt. */
function ensureColumn(table, column, definition) {
  const columns = all(`PRAGMA table_info(${table})`);
  if (!columns.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

// Free Time Match settings live alongside the rest of a student's preferences.
ensureColumn('profiles', 'free_time_enabled', 'INTEGER NOT NULL DEFAULT 1');
ensureColumn('profiles', 'budget', "TEXT NOT NULL DEFAULT 'low'");
ensureColumn('profiles', 'venue_preference', "TEXT NOT NULL DEFAULT 'either'");
ensureColumn('profiles', 'study_semester', 'INTEGER');
ensureColumn('swipes', 'spark_note', 'TEXT');
ensureColumn('swipes', 'spark_photo', 'INTEGER');

ensureColumn('profiles', 'prompts', "TEXT NOT NULL DEFAULT '[]'");
ensureColumn('profiles', 'intention', 'TEXT');
ensureColumn('profiles', 'campus_visible', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('profiles', 'paused', 'INTEGER NOT NULL DEFAULT 1');
ensureColumn('profiles', 'consented_at', 'TEXT');
ensureColumn('profiles', 'filters', "TEXT NOT NULL DEFAULT '{}'");
ensureColumn('users', 'suspended_at', 'TEXT');
ensureColumn('users', 'email_verified_at', 'TEXT');
ensureColumn('date_plans', 'client_id', 'TEXT');
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_plan_request ON date_plans(proposed_by,client_id)');
ensureColumn('messages', 'client_id', 'TEXT');
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_message_request ON messages(sender_id,client_id)');
db.exec('CREATE INDEX IF NOT EXISTS idx_unread ON messages(match_id,sender_id) WHERE read_at IS NULL');
db.exec('CREATE INDEX IF NOT EXISTS idx_matches_b ON matches(user_b, closed_at)');
db.exec('CREATE INDEX IF NOT EXISTS idx_blocked ON blocks(blocked_id,blocker_id)');
ensureColumn('sessions', 'media_key', 'TEXT');
ensureColumn('reports', 'status', "TEXT NOT NULL DEFAULT 'open'");
ensureColumn('reports', 'reviewed_at', 'TEXT');
ensureColumn('reports', 'reviewed_by', 'INTEGER');
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_media ON sessions(media_key)');
db.exec('CREATE INDEX IF NOT EXISTS idx_messages_rate ON messages(sender_id, created_at)');
}

export async function transaction(work) {
  // PostgreSQL already holds a transaction covering the entire request.
  if (usesPostgres()) return work();
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = await work();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
