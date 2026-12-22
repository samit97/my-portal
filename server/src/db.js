import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { KINDS, sqlType } from './kinds.js';

export const DATA_DIR = process.env.DATA_DIR || path.resolve('data');
fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
export const DB_FILE = path.join(DATA_DIR, 'portal.db');

export const db = new Database(DB_FILE);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');

db.exec(`
CREATE TABLE IF NOT EXISTS account (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  pw_hash TEXT NOT NULL,
  totp_secret TEXT,
  totp_on INTEGER NOT NULL DEFAULT 0,
  totp_last_step INTEGER NOT NULL DEFAULT 0,
  backup_codes TEXT NOT NULL DEFAULT '[]',
  pw_changed_at TEXT NOT NULL DEFAULT (datetime('now')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,           -- sha256 of the cookie token, never the token itself
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_seen TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL,
  remember INTEGER NOT NULL DEFAULT 1,
  stage TEXT NOT NULL DEFAULT 'full', -- 'full' or '2fa' (password ok, waiting for the code)
  user_agent TEXT,
  ip TEXT
);
CREATE TABLE IF NOT EXISTS login_attempts (
  at INTEGER NOT NULL,
  ip TEXT NOT NULL,
  ok INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS login_attempts_at ON login_attempts(at);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY,
  at TEXT NOT NULL DEFAULT (datetime('now')),
  event TEXT NOT NULL,
  ip TEXT,
  detail TEXT
);
`);

// One table per kind. New fields added to kinds.js appear as new columns on the next start (no manual migration).
for (const [kind, def] of Object.entries(KINDS)) {
  const cols = Object.entries(def.fields).map(([n, f]) => `"${n}" ${sqlType(f)}`).join(', ');
  db.exec(`CREATE TABLE IF NOT EXISTS "${kind}" (id INTEGER PRIMARY KEY, created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')), ${cols})`);
  const have = new Set(db.prepare(`PRAGMA table_info("${kind}")`).all().map((c) => c.name));
  for (const [n, f] of Object.entries(def.fields)) if (!have.has(n)) db.exec(`ALTER TABLE "${kind}" ADD COLUMN "${n}" ${sqlType(f)}`);
  if (def.unique) db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS "${kind}_${def.unique}_u" ON "${kind}"("${def.unique}")`);
}
db.exec(`CREATE INDEX IF NOT EXISTS notes_date ON notes(date)`);

export function getSetting(key, fallback = null) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  if (!row) return fallback;
  try { return JSON.parse(row.value); } catch { return fallback; }
}
export function setSetting(key, value) {
  db.prepare('INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, JSON.stringify(value));
}
export function audit(event, ip = null, detail = null) {
  db.prepare('INSERT INTO audit(event, ip, detail) VALUES (?, ?, ?)').run(event, ip, detail ? String(detail).slice(0, 500) : null);
  db.prepare("DELETE FROM audit WHERE at < datetime('now', '-365 days')").run();
}
