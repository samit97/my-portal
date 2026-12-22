import express from 'express';
import dns from 'node:dns/promises';
import net from 'node:net';
import { db, getSetting, setSetting, audit } from './db.js';
import { KINDS, clean } from './kinds.js';
import { parseCsv, mapRows, RowMatcher, settleDeadline } from './sheets.js';
import { account } from './auth.js';

export const api = express.Router();
const httpError = (status, message) => Object.assign(new Error(message), { status });
const kindOf = (k) => { if (!Object.hasOwn(KINDS, k)) throw httpError(404, 'Unknown list.'); return k; };
const today = () => localDay(new Date());
/** Dates are the owner's local dates (TZ in .env, e.g. Asia/Kolkata). */
function localDay(d) {
  const tz = process.env.TZ || 'UTC';
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
const addDays = (day, n) => { const d = new Date(day + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const boolOut = (kind, row) => {
  if (!row) return row;
  for (const [n, f] of Object.entries(KINDS[kind].fields)) if (f.type === 'bool') row[n] = !!row[n];
  return row;
};

// ---------------------------------------------------------------- generic lists
api.get('/k/:kind', (req, res) => {
  const kind = kindOf(req.params.kind);
  const def = KINDS[kind];
  const where = [];
  const args = [];
  const q = String(req.query.q || '').trim();
  if (q) { where.push('(' + def.search.map((f) => `"${f}" LIKE ?`).join(' OR ') + ')'); def.search.forEach(() => args.push(`%${q}%`)); }
  for (const [n, f] of Object.entries(def.fields)) {
    const v = req.query[n];
    if (typeof v === 'string' && v !== '' && (f.type === 'choice' || f.type === 'bool' || f.type === 'month')) {
      where.push(`"${n}" = ?`); args.push(f.type === 'bool' ? (v === 'true' ? 1 : 0) : v);
    }
  }
  if (typeof req.query.from === 'string' && def.fields.date) { where.push('date >= ?'); args.push(req.query.from); }
  if (typeof req.query.to === 'string' && def.fields.date) { where.push('date <= ?'); args.push(req.query.to); }
  const limit = Math.min(Number(req.query.limit) || 2000, 5000);
  const rows = db.prepare(`SELECT * FROM "${kind}" ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${def.order} LIMIT ${limit}`).all(...args);
  res.json(rows.map((r) => boolOut(kind, r)));
});

api.get('/k/:kind/:id', (req, res) => {
  const kind = kindOf(req.params.kind);
  const row = db.prepare(`SELECT * FROM "${kind}" WHERE id = ?`).get(Number(req.params.id));
  if (!row) throw httpError(404, 'Not found.');
  res.json(boolOut(kind, row));
});

function insert(kind, data) {
  const cols = Object.keys(data);
  if (!cols.length) throw httpError(400, 'Nothing to save.');
  const info = db.prepare(`INSERT INTO "${kind}" (${cols.map((c) => `"${c}"`).join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).run(...cols.map((c) => data[c]));
  return Number(info.lastInsertRowid);
}
function update(kind, id, data) {
  const cols = Object.keys(data);
  if (!cols.length) return;
  db.prepare(`UPDATE "${kind}" SET ${cols.map((c) => `"${c}" = ?`).join(', ')}, updated_at = datetime('now') WHERE id = ?`).run(...cols.map((c) => data[c]), id);
}
/** Ticking a task done records the day; un-ticking clears it. */
function sideEffects(kind, data, before) {
  if (kind === 'tasks' && 'done' in data) data.done_at = data.done ? (before?.done ? before.done_at : today()) : null;
  if (kind === 'reading' && data.status === 'done' && !data.finished_on && before?.status !== 'done') data.finished_on = today();
  if (kind === 'goals' && data.status === 'done' && !('progress' in data)) data.progress = 100;
  if (kind === 'applications') {
    if (data.deadline) data.deadline_text = null;
    // A new stage replaces the owner's words for the old one, unless new words came with it.
    if (before && data.status && data.status !== before.status && !('status_text' in data)) data.status_text = null;
  }
}

api.post('/k/:kind', (req, res) => {
  const kind = kindOf(req.params.kind);
  const data = clean(kind, req.body);
  sideEffects(kind, data, null);
  const unique = KINDS[kind].unique;
  if (unique) {
    const existing = db.prepare(`SELECT id FROM "${kind}" WHERE "${unique}" = ?`).get(data[unique]);
    if (existing) { update(kind, existing.id, data); return res.json(boolOut(kind, db.prepare(`SELECT * FROM "${kind}" WHERE id = ?`).get(existing.id))); }
  }
  const id = insert(kind, data);
  res.status(201).json(boolOut(kind, db.prepare(`SELECT * FROM "${kind}" WHERE id = ?`).get(id)));
});

api.patch('/k/:kind/:id', (req, res) => {
  const kind = kindOf(req.params.kind);
  const id = Number(req.params.id);
  const before = db.prepare(`SELECT * FROM "${kind}" WHERE id = ?`).get(id);
  if (!before) throw httpError(404, 'Not found.');
  const data = clean(kind, req.body, true);
  sideEffects(kind, data, before);
  update(kind, id, data);
  res.json(boolOut(kind, db.prepare(`SELECT * FROM "${kind}" WHERE id = ?`).get(id)));
});

api.delete('/k/:kind/:id', (req, res) => {
  const kind = kindOf(req.params.kind);
  db.prepare(`DELETE FROM "${kind}" WHERE id = ?`).run(Number(req.params.id));
  res.json({ ok: true });
});

// ---------------------------------------------------------------- import (Excel/CSV rows, already read in the browser)
function importRows(kind, rows, mode) {
  const { records, remarks, columns, skipped } = mapRows(kind, rows);
  if (!records.length) throw httpError(400, 'No rows found below the column names.');
  let added = 0, updated = 0;
  const problems = [];
  const about = { columns, skipped, remarks: remarks.slice(0, 20), remarkCount: remarks.length, total: records.length };
  const need = Object.entries(KINDS[kind].fields).filter(([, f]) => f.required).map(([n]) => n);
  if (need.some((n) => !(n in columns))) throw httpError(400, `No column for “${need.find((n) => !(n in columns))}” found. A row near the top must hold the column names.`);
  if (mode === 'preview') return { ...about, added, updated, problems, problemCount: 0, sample: records.slice(0, 5) };
  const tx = db.transaction(() => {
    if (mode === 'replace') db.prepare(`DELETE FROM "${kind}"`).run();
    const have = new RowMatcher(kind, db.prepare(`SELECT * FROM "${kind}"`).all());
    for (const rec0 of records) {
      try {
        const old = have.take(rec0); const rec = settleDeadline(rec0, old);
        if (old) { const data = clean(kind, rec, true); sideEffects(kind, data, null); update(kind, old.id, data); updated++; }
        else { const data = clean(kind, rec); sideEffects(kind, data, null); have.add({ ...data, id: insert(kind, data) }); added++; }
      } catch (e) { problems.push(`${rec0.position || rec0.title || rec0.institute || 'A row'}: ${e.message}`); }
    }
    if (mode === 'replace' && !added) throw httpError(400, 'No row of this sheet can be used, so nothing was changed.'); // undoes the delete
  });
  tx();
  return { ...about, added, updated, problems: problems.slice(0, 20), problemCount: problems.length };
}

api.post('/import/:kind', (req, res) => {
  const kind = kindOf(req.params.kind);
  const rows = req.body?.rows;
  if (!Array.isArray(rows) || rows.length < 2) throw httpError(400, 'The sheet needs a header row and at least one data row.');
  if (rows.length > 5001) throw httpError(400, 'At most 5000 rows at a time.');
  const result = importRows(kind, rows.map((r) => (Array.isArray(r) ? r.map((c) => String(c ?? '')) : [])), ['replace', 'preview'].includes(req.body?.mode) ? req.body.mode : 'merge');
  if (req.body?.mode !== 'preview') audit(`import.${kind}`, req.ip, `${result.added} added, ${result.updated} updated`);
  res.json(result);
});

// ---- automatic sync from the owner's own spreadsheet (published as CSV: Google Sheets "Publish to web", or any https CSV link)
async function assertPublicHttps(raw) {
  let u;
  try { u = new URL(raw); } catch { throw httpError(400, 'That is not a valid link.'); }
  if (u.protocol !== 'https:') throw httpError(400, 'The sheet link must start with https://');
  const { address } = await dns.lookup(u.hostname);
  const priv = net.isIP(address) === 4
    ? /^(10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|0\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(address)
    : /^(::1|fc|fd|fe80|::ffff:(10|127|192\.168|169\.254)\.)/i.test(address);
  if (priv) throw httpError(400, 'That link points to a private address.');
  return u;
}
export async function syncApplications(ip = null) {
  const url = getSetting('profile', {}).sync_url;
  if (!url) throw httpError(400, 'Add the link to your published sheet first (Settings › Applications sheet).');
  const u = await assertPublicHttps(url);
  const ctrl = AbortSignal.timeout(20_000);
  const r = await fetch(u, { signal: ctrl, redirect: 'follow', headers: { accept: 'text/csv,text/plain,*/*' } });
  if (!r.ok) throw httpError(502, `The sheet link answered ${r.status}. Is it published / shared as CSV?`);
  const text = (await r.text()).slice(0, 5_000_000);
  if (/^\s*<(!doctype|html)/i.test(text)) throw httpError(400, 'That link gives a web page, not CSV. In Google Sheets use File › Share › Publish to web › CSV.');
  const result = importRows('applications', parseCsv(text), 'merge');
  setSetting('apps.last_sync', { at: new Date().toISOString(), ...result });
  audit('import.applications.sync', ip, `${result.added} added, ${result.updated} updated`);
  return result;
}
api.post('/applications/sync', async (req, res) => res.json(await syncApplications(req.ip)));
api.get('/applications/sync', (req, res) => res.json(getSetting('apps.last_sync', null)));

// ---------------------------------------------------------------- settings (profile)
const PROFILE_FIELDS = ['title', 'affiliation', 'orcid', 'website', 'interests', 'excel_link', 'sync_url', 'motto', 'auto_sync'];
api.get('/settings/profile', (req, res) => res.json(getSetting('profile', {})));
api.put('/settings/profile', (req, res) => {
  const cur = getSetting('profile', {});
  const next = { ...cur };
  for (const k of PROFILE_FIELDS) if (k in (req.body || {})) next[k] = String(req.body[k] ?? '').slice(0, 2000).trim();
  if (next.orcid && !/^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/.test(next.orcid.replace(/^https?:\/\/orcid\.org\//, ''))) throw httpError(400, 'An ORCID iD looks like 0000-0002-1825-0097.');
  if (next.orcid) next.orcid = next.orcid.replace(/^https?:\/\/orcid\.org\//, '');
  for (const k of ['excel_link', 'sync_url', 'website']) if (next[k] && !/^https:\/\//i.test(next[k])) throw httpError(400, 'Links must start with https://');
  setSetting('profile', next);
  res.json(next);
});
api.get('/settings/home', (req, res) => res.json(getSetting('home', { hidden: [], order: [] })));
api.put('/settings/home', (req, res) => {
  const hidden = Array.isArray(req.body?.hidden) ? req.body.hidden.map(String).slice(0, 50) : [];
  const order = Array.isArray(req.body?.order) ? req.body.order.map(String).slice(0, 50) : [];
  setSetting('home', { hidden, order });
  res.json({ hidden, order });
});

// ---------------------------------------------------------------- dashboard
api.get('/dashboard', (req, res) => {
  const t = today();
  const monthStart = t.slice(0, 8) + '01';
  const in7 = addDays(t, 7), in30 = addDays(t, 30);
  const one = (sql, ...a) => db.prepare(sql).get(...a);
  const all = (sql, ...a) => db.prepare(sql).all(...a);

  // notes streak: consecutive days with a note, ending today (or yesterday, so the streak isn't "lost" before you write today)
  const days = new Set(all("SELECT DISTINCT date FROM notes WHERE date >= ?", addDays(t, -400)).map((r) => r.date));
  let streak = 0; let d = days.has(t) ? t : addDays(t, -1);
  while (days.has(d)) { streak++; d = addDays(d, -1); }

  // 12 weeks of activity (notes + progress + reading finished + tasks done + meetings), for the sparkline / heat strip
  const start = addDays(t, -7 * 12 + 1);
  const activity = {};
  const bump = (day, n = 1) => { if (day && day >= start && day <= t) activity[day] = (activity[day] || 0) + n; };
  for (const r of all('SELECT date FROM notes WHERE date >= ?', start)) bump(r.date);
  for (const r of all('SELECT date FROM progress WHERE date >= ?', start)) bump(r.date);
  for (const r of all('SELECT date FROM meetings WHERE date >= ?', start)) bump(r.date);
  for (const r of all('SELECT done_at FROM tasks WHERE done_at >= ?', start)) bump(r.done_at);
  for (const r of all('SELECT finished_on FROM reading WHERE finished_on >= ?', start)) bump(r.finished_on);

  const appsByStatus = Object.fromEntries(all('SELECT status, COUNT(*) n FROM applications GROUP BY status').map((r) => [r.status, r.n]));
  const papersByStatus = Object.fromEntries(all('SELECT status, COUNT(*) n FROM papers GROUP BY status').map((r) => [r.status, r.n]));

  const comingUp = [
    ...all("SELECT id, title, due AS date, priority, category FROM tasks WHERE done = 0 AND due IS NOT NULL AND due != '' AND due <= ?", in30).map((r) => ({ kind: 'task', ...r })),
    ...all("SELECT id, position AS title, institute, deadline AS date, status FROM applications WHERE deadline >= ? AND deadline <= ? AND status IN ('planned','preparing')", t, in30).map((r) => ({ kind: 'application', ...r })),
    ...all("SELECT id, title, date, time, with_whom FROM meetings WHERE date >= ? AND date <= ?", t, in30).map((r) => ({ kind: 'meeting', ...r })),
    ...all("SELECT id, title, next_deadline AS date, status FROM papers WHERE next_deadline >= ? AND next_deadline <= ?", t, in30).map((r) => ({ kind: 'paper', ...r })),
    ...all("SELECT id, title, target_date AS date, horizon FROM goals WHERE status = 'active' AND target_date >= ? AND target_date <= ?", t, in30).map((r) => ({ kind: 'goal', ...r })),
  ].sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || ''))).slice(0, 14);

  res.json({
    today: t,
    profile: { ...getSetting('profile', {}), name: account()?.name },
    todayNote: one('SELECT id, title, body FROM notes WHERE date = ? ORDER BY id LIMIT 1', t) || null,
    streak,
    notesThisMonth: one('SELECT COUNT(DISTINCT date) n FROM notes WHERE date >= ?', monthStart).n,
    tasks: {
      open: one('SELECT COUNT(*) n FROM tasks WHERE done = 0').n,
      overdue: one("SELECT COUNT(*) n FROM tasks WHERE done = 0 AND due IS NOT NULL AND due != '' AND due < ?", t).n,
      week: one("SELECT COUNT(*) n FROM tasks WHERE done = 0 AND due >= ? AND due <= ?", t, in7).n,
      doneThisWeek: one('SELECT COUNT(*) n FROM tasks WHERE done_at >= ?', addDays(t, -6)).n,
      list: all(`SELECT id, title, due, priority, category, done FROM tasks WHERE done = 0 ORDER BY ${KINDS.tasks.order} LIMIT 7`).map((r) => ({ ...r, done: !!r.done })),
    },
    reading: {
      now: all("SELECT id, title, authors, link FROM reading WHERE status = 'reading' ORDER BY updated_at DESC LIMIT 4"),
      toRead: one("SELECT COUNT(*) n FROM reading WHERE status = 'to-read'").n,
      doneThisMonth: one("SELECT COUNT(*) n FROM reading WHERE status = 'done' AND finished_on >= ?", monthStart).n,
    },
    progress: {
      recent: all('SELECT id, date, project, title, status FROM progress ORDER BY date DESC, id DESC LIMIT 4'),
      thisMonth: one('SELECT COUNT(*) n FROM progress WHERE date >= ?', monthStart).n,
      blocked: one("SELECT COUNT(*) n FROM progress WHERE status = 'blocked' AND date >= ?", addDays(t, -30)).n,
    },
    meetings: {
      next: all('SELECT id, date, time, title, with_whom, place, link FROM meetings WHERE date >= ? ORDER BY date, time LIMIT 3', t),
      thisMonth: one('SELECT COUNT(*) n FROM meetings WHERE date >= ? AND date <= ?', monthStart, t).n,
    },
    applications: {
      byStatus: appsByStatus,
      active: ['planned', 'preparing', 'applied', 'review', 'interview', 'offer'].reduce((s, k) => s + (appsByStatus[k] || 0), 0),
      due: all("SELECT id, position, institute, deadline, status, link FROM applications WHERE deadline >= ? AND status IN ('planned','preparing') ORDER BY deadline LIMIT 5", t),
      waiting: all("SELECT id, position, institute, applied_on, status FROM applications WHERE status IN ('applied','review','interview','offer') ORDER BY CASE status WHEN 'offer' THEN 0 WHEN 'interview' THEN 1 ELSE 2 END, applied_on DESC LIMIT 5"),
    },
    papers: { byStatus: papersByStatus, total: one('SELECT COUNT(*) n FROM papers').n, inPipeline: one("SELECT COUNT(*) n FROM papers WHERE status IN ('drafting','submitted','under-review','revision','accepted')").n },
    goals: all("SELECT id, title, horizon, area, progress, target_date, status FROM goals WHERE status = 'active' ORDER BY CASE horizon WHEN '6-month' THEN 0 WHEN '1-year' THEN 1 ELSE 2 END, target_date LIMIT 6"),
    comingUp,
    activity,
    reportThisMonth: !!one('SELECT id FROM reports WHERE month = ?', t.slice(0, 7)),
  });
});

// ---------------------------------------------------------------- monthly report (everything dated in that month)
api.get('/report/:month', (req, res) => {
  const m = String(req.params.month);
  if (!/^\d{4}-\d{2}$/.test(m)) throw httpError(400, 'Month like 2026-12.');
  const from = `${m}-01`, to = `${m}-31`;
  const all = (sql, ...a) => db.prepare(sql).all(...a);
  res.json({
    month: m,
    written: db.prepare('SELECT * FROM reports WHERE month = ?').get(m) || null,
    notes: all('SELECT id, date, title, mood FROM notes WHERE date BETWEEN ? AND ? ORDER BY date', from, to),
    progress: all('SELECT id, date, project, title, status, hours FROM progress WHERE date BETWEEN ? AND ? ORDER BY date', from, to),
    meetings: all('SELECT id, date, title, with_whom FROM meetings WHERE date BETWEEN ? AND ? ORDER BY date', from, to),
    reading: all("SELECT id, title, authors, finished_on FROM reading WHERE status = 'done' AND finished_on BETWEEN ? AND ? ORDER BY finished_on", from, to),
    tasksDone: all('SELECT id, title, category, done_at FROM tasks WHERE done_at BETWEEN ? AND ? ORDER BY done_at', from, to),
    applications: all("SELECT id, position, institute, status, applied_on, deadline FROM applications WHERE (applied_on BETWEEN ? AND ?) OR (substr(updated_at,1,10) BETWEEN ? AND ?) OR (substr(created_at,1,10) BETWEEN ? AND ?) ORDER BY applied_on", from, to, from, to, from, to),
    papers: all("SELECT id, title, status, venue, year FROM papers WHERE (substr(updated_at,1,10) BETWEEN ? AND ?) OR (substr(created_at,1,10) BETWEEN ? AND ?)", from, to, from, to),
    goals: all("SELECT id, title, horizon, progress, status, target_date FROM goals WHERE status != 'dropped' ORDER BY horizon, target_date"),
  });
});

// ---------------------------------------------------------------- search everything
api.get('/search', (req, res) => {
  const q = String(req.query.q || '').trim();
  if (q.length < 2) return res.json([]);
  const out = [];
  for (const [kind, def] of Object.entries(KINDS)) {
    const titleCol = def.fields.title ? 'title' : def.fields.position ? 'position' : def.fields.month ? 'month' : 'id';
    const dateCol = def.fields.date ? 'date' : def.fields.deadline ? 'deadline' : def.fields.due ? 'due' : 'NULL';
    const rows = db.prepare(`SELECT id, ${titleCol} AS title, ${dateCol} AS date FROM "${kind}" WHERE ${def.search.map((f) => `"${f}" LIKE ?`).join(' OR ')} OR ${titleCol} LIKE ? ORDER BY ${def.order} LIMIT 8`)
      .all(...def.search.map(() => `%${q}%`), `%${q}%`);
    for (const r of rows) out.push({ kind, ...r });
  }
  res.json(out);
});

// ---------------------------------------------------------------- ORCID import (public API, no key needed)
api.post('/papers/orcid', async (req, res) => {
  const orcid = getSetting('profile', {}).orcid;
  if (!orcid) throw httpError(400, 'Add your ORCID iD in Settings first.');
  const head = { accept: 'application/json' };
  const r = await fetch(`https://pub.orcid.org/v3.0/${orcid}/works`, { headers: head, signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw httpError(502, `ORCID answered ${r.status}.`);
  const groups = (await r.json()).group || [];
  const summaries = groups.map((g) => g['work-summary']?.[0]).filter(Boolean);
  // Author lists are only in the full records: fetch them 50 at a time.
  const details = new Map();
  for (let i = 0; i < summaries.length; i += 50) {
    const codes = summaries.slice(i, i + 50).map((s) => s['put-code']).join(',');
    try {
      const d = await fetch(`https://pub.orcid.org/v3.0/${orcid}/works/${codes}`, { headers: head, signal: AbortSignal.timeout(30_000) });
      if (d.ok) for (const b of (await d.json()).bulk || []) if (b.work) details.set(String(b.work['put-code']), b.work);
    } catch { /* authors are optional */ }
  }
  let added = 0, updated = 0;
  const kindMap = { 'journal-article': 'journal', 'conference-paper': 'conference', preprint: 'preprint', 'book-chapter': 'book chapter', 'dissertation-thesis': 'thesis' };
  const tx = db.transaction(() => {
    for (const s of summaries) {
      const put = String(s['put-code']);
      const ids = s['external-ids']?.['external-id'] || [];
      const doi = ids.find((x) => x['external-id-type'] === 'doi')?.['external-id-value'] || null;
      const w = details.get(put);
      const authors = (w?.contributors?.contributor || []).map((c) => c['credit-name']?.value).filter(Boolean).slice(0, 30).join(', ') || null;
      const rec = {
        title: s.title?.title?.value || '(untitled)',
        venue: s['journal-title']?.value || null,
        year: Number(s['publication-date']?.year?.value) || null,
        doi,
        link: doi ? `https://doi.org/${doi}` : s.url?.value || null,
        kind: kindMap[s.type] || 'other',
        status: s.type === 'preprint' ? 'submitted' : 'published',
        source: 'orcid',
        put_code: put,
        ...(authors ? { authors } : {}),
      };
      const existing = db.prepare('SELECT id, status FROM papers WHERE put_code = ? OR (doi IS NOT NULL AND lower(doi) = lower(?)) OR lower(title) = lower(?)').get(put, doi || '', rec.title);
      try {
        if (existing) {
          const data = clean('papers', { ...rec, status: existing.status === 'published' ? 'published' : rec.status }, true);
          update('papers', existing.id, data); updated++;
        } else { insert('papers', clean('papers', rec)); added++; }
      } catch { /* skip odd records */ }
    }
  });
  tx();
  setSetting('papers.last_orcid', { at: new Date().toISOString(), added, updated });
  res.json({ added, updated, total: summaries.length });
});

// ---------------------------------------------------------------- full backup / restore (JSON)
api.get('/backup', (req, res) => {
  const data = { app: 'my-research-portal', version: 1, exported_at: new Date().toISOString(), settings: {}, kinds: {} };
  for (const r of db.prepare("SELECT key, value FROM settings WHERE key NOT LIKE 'apps.last%'").all()) data.settings[r.key] = JSON.parse(r.value);
  for (const kind of Object.keys(KINDS)) data.kinds[kind] = db.prepare(`SELECT * FROM "${kind}" ORDER BY id`).all();
  audit('backup.downloaded', req.ip);
  res.setHeader('Content-Disposition', `attachment; filename="my-portal-backup-${today()}.json"`);
  res.json(data);
});
api.post('/restore', (req, res) => {
  const data = req.body;
  if (data?.app !== 'my-research-portal' || typeof data.kinds !== 'object') throw httpError(400, 'This is not a backup file from this portal.');
  let n = 0;
  const tx = db.transaction(() => {
    for (const kind of Object.keys(KINDS)) {
      const rows = Array.isArray(data.kinds[kind]) ? data.kinds[kind] : [];
      db.prepare(`DELETE FROM "${kind}"`).run();
      for (const r of rows) {
        const c = clean(kind, r, true);
        const extra = { id: Number(r.id) || undefined, created_at: r.created_at, updated_at: r.updated_at };
        const all = { ...c, ...Object.fromEntries(Object.entries(extra).filter(([, v]) => v !== undefined)) };
        const cols = Object.keys(all);
        db.prepare(`INSERT INTO "${kind}" (${cols.map((x) => `"${x}"`).join(',')}) VALUES (${cols.map(() => '?').join(',')})`).run(...cols.map((x) => all[x]));
        n++;
      }
    }
    for (const [k, v] of Object.entries(data.settings || {})) if (['profile', 'home'].includes(k)) setSetting(k, v);
  });
  tx();
  audit('backup.restored', req.ip, `${n} records`);
  res.json({ restored: n });
});
