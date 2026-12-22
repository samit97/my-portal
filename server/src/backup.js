/**
 * Safe copy of the live database (SQLite online backup), kept 14 days.
 *   docker compose exec -T portal node src/backup.js
 * Writes /data/backups/portal-YYYY-MM-DD_HHMM.db
 */
import fs from 'node:fs';
import path from 'node:path';
import { db, DATA_DIR } from './db.js';

const dir = path.join(DATA_DIR, 'backups');
fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
const stamp = new Date().toISOString().slice(0, 16).replace('T', '_').replace(':', '');
const file = path.join(dir, `portal-${stamp}.db`);
await db.backup(file);
fs.chmodSync(file, 0o600);
const keepDays = Number(process.env.BACKUP_KEEP_DAYS || 14);
for (const f of fs.readdirSync(dir)) {
  const p = path.join(dir, f);
  if (f.startsWith('portal-') && Date.now() - fs.statSync(p).mtimeMs > keepDays * 86400_000) fs.unlinkSync(p);
}
console.log(`Backup written: ${file} (${(fs.statSync(file).size / 1024).toFixed(0)} KB)`);
