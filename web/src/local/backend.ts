/**
 * GitHub Pages edition: the same API as server/src/api.js, answered inside the browser from the encrypted vault.
 * The pages call api('/k/tasks') etc. exactly as with the server; lib/api.ts sends those calls here instead.
 * Field rules and spreadsheet column matching are shared with the server (server/src/kinds.js, sheets.js).
 */
// @ts-ignore shared plain-JS modules
import { KINDS, clean } from '../../../server/src/kinds.js';
// @ts-ignore
import { parseCsv, mapRows, RowMatcher, settleDeadline } from '../../../server/src/sheets.js';
import * as vault from './vault';
import * as sync from './sync';

type Rec = Record<string, any>;
const err = (status: number, message: string) => Object.assign(new Error(message), { status });
const nowIso = () => new Date().toISOString();
const sqlNow = () => nowIso().replace('T', ' ').slice(0, 19);
const pad = (n: number) => String(n).padStart(2, '0');
const localDay = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (day: string, n: number) => { const d = new Date(day + 'T12:00:00'); d.setDate(d.getDate() + n); return localDay(d); };
let lastId = 0;
/** Ids that don't clash between devices (time-based, still a safe integer). */
const newId = () => { const id = Math.max(Date.now() * 1000 + Math.floor(Math.random() * 1000), lastId + 1); lastId = id; return id; };

const rows = (kind: string): Rec[] => { const d = vault.getData(); return (d.kinds[kind] ??= []); };
const kindOf = (k: string) => { if (!Object.hasOwn(KINDS, k)) throw err(404, 'Unknown list.'); return k; };
const boolOut = (kind: string, r: Rec) => { const o = { ...r }; for (const [n, f] of Object.entries<any>(KINDS[kind].fields)) if (f.type === 'bool') o[n] = !!o[n]; return o; };
const empty = (v: unknown) => v === null || v === undefined || v === '';

// ---- the same orderings as the SQL in kinds.js
const rank = (list: string[]) => (v: string) => { const i = list.indexOf(v); return i < 0 ? list.length : i; };
type Key = [(r: Rec) => any, 1 | -1];
const ORDER: Record<string, Key[]> = {
  notes: [[(r) => r.date, -1], [(r) => r.id, -1]],
  reading: [[(r) => rank(['reading', 'to-read'])(r.status), 1], [(r) => r.priority ?? 0, -1], [(r) => r.id, -1]],
  progress: [[(r) => r.date, -1], [(r) => r.id, -1]],
  meetings: [[(r) => r.date, -1], [(r) => r.time ?? '', -1], [(r) => r.id, -1]],
  tasks: [[(r) => (r.done ? 1 : 0), 1], [(r) => (empty(r.due) ? 1 : 0), 1], [(r) => r.due ?? '', 1], [(r) => rank(['high', 'normal'])(r.priority), 1], [(r) => r.id, -1]],
  papers: [[(r) => (r.status === 'published' ? 1 : 0), 1], [(r) => r.year ?? -1, -1], [(r) => r.id, -1]],
  goals: [[(r) => rank(['active', 'done'])(r.status), 1], [(r) => rank(['6-month', '1-year'])(r.horizon), 1], [(r) => r.target_date ?? '', 1], [(r) => r.id, 1]],
  applications: [[(r) => rank(['offer', 'interview', 'review', 'applied', 'preparing', 'planned'])(r.status), 1], [(r) => (empty(r.deadline) ? 1 : 0), 1], [(r) => r.deadline ?? '', 1], [(r) => r.id, -1]],
  reports: [[(r) => r.month, -1]],
};
const sorted = (kind: string, list: Rec[]) => [...list].sort((a, b) => { for (const [f, dir] of ORDER[kind]) { const x = f(a), y = f(b); if (x < y) return -dir; if (x > y) return dir; } return 0; });

function sideEffects(kind: string, data: Rec, before: Rec | null) {
  const t = localDay();
  if (kind === 'tasks' && 'done' in data) data.done_at = data.done ? (before?.done ? before.done_at : t) : null;
  if (kind === 'reading' && data.status === 'done' && !data.finished_on && before?.status !== 'done') data.finished_on = t;
  if (kind === 'goals' && data.status === 'done' && !('progress' in data)) data.progress = 100;
  if (kind === 'applications') {
    if (data.deadline) data.deadline_text = null;
    // A new stage replaces the owner's words for the old one, unless new words came with it.
    if (before && data.status && data.status !== before.status && !('status_text' in data)) data.status_text = null;
  }
}
function insert(kind: string, data: Rec) { const r = { id: newId(), created_at: sqlNow(), updated_at: nowIso(), ...data }; rows(kind).push(r); vault.touch(); return r; }
function update(kind: string, id: number, data: Rec) { const r = rows(kind).find((x) => x.id === id); if (!r) throw err(404, 'Not found.'); Object.assign(r, data, { updated_at: nowIso() }); vault.touch(); return r; }
function remove(kind: string, id: number) { const d = vault.getData(); d.kinds[kind] = rows(kind).filter((x) => x.id !== id); d.deleted[`${kind}:${id}`] = nowIso(); vault.touch(); }
const cleanOrThrow = (kind: string, body: unknown, partial = false) => { try { return clean(kind, body, partial); } catch (e: any) { throw err(e.status || 400, e.message); } };
const setting = (k: string, fallback: any = null) => vault.getData().settings[k] ?? fallback;
const setSetting = (k: string, v: any) => { vault.getData().settings[k] = v; vault.touch(); };

// ---------------------------------------------------------------- lists
function list(kind: string, q: URLSearchParams) {
  const def = KINDS[kind];
  let out = rows(kind);
  const text = (q.get('q') || '').trim().toLowerCase();
  if (text) out = out.filter((r) => def.search.some((f: string) => String(r[f] ?? '').toLowerCase().includes(text)));
  for (const [n, f] of Object.entries<any>(def.fields)) {
    const v = q.get(n);
    if (v && ['choice', 'bool', 'month'].includes(f.type)) out = out.filter((r) => (f.type === 'bool' ? !!r[n] === (v === 'true') : r[n] === v));
  }
  if (q.get('from') && def.fields.date) out = out.filter((r) => r.date >= q.get('from')!);
  if (q.get('to') && def.fields.date) out = out.filter((r) => r.date <= q.get('to')!);
  return sorted(kind, out).slice(0, Math.min(Number(q.get('limit')) || 2000, 5000)).map((r) => boolOut(kind, r));
}
function createRec(kind: string, body: Rec) {
  const data = cleanOrThrow(kind, body);
  sideEffects(kind, data, null);
  const unique = KINDS[kind].unique;
  if (unique) { const ex = rows(kind).find((r) => r[unique] === data[unique]); if (ex) return boolOut(kind, update(kind, ex.id, data)); }
  return boolOut(kind, insert(kind, data));
}
function importRows(kind: string, sheet: string[][], mode: string) {
  const { records, remarks, columns, skipped } = mapRows(kind, sheet);
  if (!records.length) throw err(400, 'No rows found below the column names.');
  let added = 0, updated = 0;
  const problems: string[] = [];
  const about = { columns, skipped, remarks: remarks.slice(0, 20), remarkCount: remarks.length, total: records.length };
  const need = Object.entries<any>(KINDS[kind].fields).filter(([, f]) => f.required).map(([n]) => n);
  if (need.some((n) => !(n in columns))) throw err(400, `No column for “${need.find((n) => !(n in columns))}” found. A row near the top must hold the column names.`);
  if (mode === 'preview') return { ...about, added, updated, problems, problemCount: 0, sample: records.slice(0, 5) };
  // Read every row first, so that nothing is deleted when the sheet turns out to be unusable.
  if (mode === 'replace') { records.forEach((r: Rec) => { try { clean(kind, r); added++; } catch { /* counted below */ } }); if (!added) throw err(400, 'No row of this sheet can be used, so nothing was changed.'); added = 0; for (const r of [...rows(kind)]) remove(kind, r.id); }
  const have = new RowMatcher(kind, rows(kind));
  records.forEach((rec0: Rec) => {
    try {
      const old = have.take(rec0); const rec = settleDeadline(rec0, old);
      if (old) { const d = cleanOrThrow(kind, rec, true); sideEffects(kind, d, null); update(kind, old.id, d); updated++; }
      else { const d = cleanOrThrow(kind, rec); sideEffects(kind, d, null); have.add(insert(kind, d)); added++; }
    } catch (e: any) { problems.push(`${rec0.position || rec0.title || rec0.institute || 'A row'}: ${e.message}`); }
  });
  return { ...about, added, updated, problems: problems.slice(0, 20), problemCount: problems.length };
}

// ---------------------------------------------------------------- dashboard + report (same shape as the server's)
function dashboard() {
  const t = localDay(), monthStart = t.slice(0, 8) + '01', in7 = addDays(t, 7), in30 = addDays(t, 30);
  const R = (k: string) => rows(k);
  const days = new Set(R('notes').map((r) => r.date));
  let streak = 0; let d = days.has(t) ? t : addDays(t, -1);
  while (days.has(d)) { streak++; d = addDays(d, -1); }
  const start = addDays(t, -7 * 12 + 1);
  const activity: Record<string, number> = {};
  const bump = (day?: string) => { if (day && day >= start && day <= t) activity[day] = (activity[day] || 0) + 1; };
  R('notes').forEach((r) => bump(r.date)); R('progress').forEach((r) => bump(r.date)); R('meetings').forEach((r) => bump(r.date));
  R('tasks').forEach((r) => bump(r.done_at)); R('reading').forEach((r) => bump(r.finished_on));
  const count = (list: Rec[], f: string) => list.reduce((m: Rec, r) => { m[r[f]] = (m[r[f]] || 0) + 1; return m; }, {});
  const appsByStatus = count(R('applications'), 'status');
  const openTasks = R('tasks').filter((r) => !r.done);
  const comingUp = [
    ...openTasks.filter((r) => r.due && r.due <= in30).map((r) => ({ kind: 'task', id: r.id, title: r.title, date: r.due, priority: r.priority, category: r.category })),
    ...R('applications').filter((r) => r.deadline >= t && r.deadline <= in30 && ['planned', 'preparing'].includes(r.status)).map((r) => ({ kind: 'application', id: r.id, title: r.position, institute: r.institute, date: r.deadline, status: r.status })),
    ...R('meetings').filter((r) => r.date >= t && r.date <= in30).map((r) => ({ kind: 'meeting', id: r.id, title: r.title, date: r.date, time: r.time, with_whom: r.with_whom })),
    ...R('papers').filter((r) => r.next_deadline >= t && r.next_deadline <= in30).map((r) => ({ kind: 'paper', id: r.id, title: r.title, date: r.next_deadline, status: r.status })),
    ...R('goals').filter((r) => r.status === 'active' && r.target_date >= t && r.target_date <= in30).map((r) => ({ kind: 'goal', id: r.id, title: r.title, date: r.target_date, horizon: r.horizon })),
  ].sort((a: Rec, b: Rec) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || ''))).slice(0, 14);
  const todayNote = sorted('notes', R('notes')).reverse().find((r) => r.date === t);
  const acc = vault.getData().account;
  return {
    today: t,
    profile: { ...setting('profile', {}), name: acc.name },
    todayNote: todayNote ? { id: todayNote.id, title: todayNote.title, body: todayNote.body } : null,
    streak,
    notesThisMonth: new Set(R('notes').filter((r) => r.date >= monthStart).map((r) => r.date)).size,
    tasks: {
      open: openTasks.length,
      overdue: openTasks.filter((r) => r.due && r.due < t).length,
      week: openTasks.filter((r) => r.due && r.due >= t && r.due <= in7).length,
      doneThisWeek: R('tasks').filter((r) => r.done_at && r.done_at >= addDays(t, -6)).length,
      list: sorted('tasks', openTasks).slice(0, 7).map((r) => boolOut('tasks', r)),
    },
    reading: {
      now: [...R('reading').filter((r) => r.status === 'reading')].sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || '')).slice(0, 4),
      toRead: R('reading').filter((r) => r.status === 'to-read').length,
      doneThisMonth: R('reading').filter((r) => r.status === 'done' && r.finished_on >= monthStart).length,
    },
    progress: {
      recent: sorted('progress', R('progress')).slice(0, 4),
      thisMonth: R('progress').filter((r) => r.date >= monthStart).length,
      blocked: R('progress').filter((r) => r.status === 'blocked' && r.date >= addDays(t, -30)).length,
    },
    meetings: {
      next: [...R('meetings').filter((r) => r.date >= t)].sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || ''))).slice(0, 3),
      thisMonth: R('meetings').filter((r) => r.date >= monthStart && r.date <= t).length,
    },
    applications: {
      byStatus: appsByStatus,
      active: ['planned', 'preparing', 'applied', 'review', 'interview', 'offer'].reduce((s, k) => s + (appsByStatus[k] || 0), 0),
      due: R('applications').filter((r) => r.deadline >= t && ['planned', 'preparing'].includes(r.status)).sort((a, b) => a.deadline.localeCompare(b.deadline)).slice(0, 5),
      waiting: [...R('applications').filter((r) => ['applied', 'review', 'interview', 'offer'].includes(r.status))].sort((a, b) => rank(['offer', 'interview'])(a.status) - rank(['offer', 'interview'])(b.status) || (b.applied_on || '').localeCompare(a.applied_on || '')).slice(0, 5),
    },
    papers: { byStatus: count(R('papers'), 'status'), total: R('papers').length, inPipeline: R('papers').filter((r) => ['drafting', 'submitted', 'under-review', 'revision', 'accepted'].includes(r.status)).length },
    goals: sorted('goals', R('goals').filter((r) => r.status === 'active')).slice(0, 6),
    comingUp, activity,
    reportThisMonth: R('reports').some((r) => r.month === t.slice(0, 7)),
  };
}
function report(m: string) {
  if (!/^\d{4}-\d{2}$/.test(m)) throw err(400, 'Month like 2026-12.');
  const from = `${m}-01`, to = `${m}-31`;
  const inM = (v?: string | null) => !!v && v.slice(0, 10) >= from && v.slice(0, 10) <= to;
  const by = (f: string) => (a: Rec, b: Rec) => String(a[f] ?? '').localeCompare(String(b[f] ?? ''));
  return {
    month: m,
    written: rows('reports').find((r) => r.month === m) || null,
    notes: rows('notes').filter((r) => inM(r.date)).sort(by('date')),
    progress: rows('progress').filter((r) => inM(r.date)).sort(by('date')),
    meetings: rows('meetings').filter((r) => inM(r.date)).sort(by('date')),
    reading: rows('reading').filter((r) => r.status === 'done' && inM(r.finished_on)).sort(by('finished_on')),
    tasksDone: rows('tasks').filter((r) => inM(r.done_at)).sort(by('done_at')),
    applications: rows('applications').filter((r) => inM(r.applied_on) || inM(r.updated_at) || inM(r.created_at)).sort(by('applied_on')),
    papers: rows('papers').filter((r) => inM(r.updated_at) || inM(r.created_at)),
    goals: rows('goals').filter((r) => r.status !== 'dropped').sort((a, b) => by('horizon')(a, b) || by('target_date')(a, b)),
  };
}
function search(qs: string) {
  const q = qs.trim().toLowerCase();
  if (q.length < 2) return [];
  const out: Rec[] = [];
  for (const [kind, def] of Object.entries<any>(KINDS)) {
    const titleCol = def.fields.title ? 'title' : def.fields.position ? 'position' : def.fields.month ? 'month' : 'id';
    const dateCol = def.fields.date ? 'date' : def.fields.deadline ? 'deadline' : def.fields.due ? 'due' : null;
    const hits = sorted(kind, rows(kind).filter((r) => [...def.search, titleCol].some((f: string) => String(r[f] ?? '').toLowerCase().includes(q)))).slice(0, 8);
    for (const r of hits) out.push({ kind, id: r.id, title: r[titleCol], date: dateCol ? r[dateCol] : null });
  }
  return out;
}

// ---------------------------------------------------------------- outside data (browser fetch; works only where the site allows it)
async function syncSheet() {
  const url = setting('profile', {}).sync_url;
  if (!url) throw err(400, 'Add the link to your published sheet first (Settings › My applications spreadsheet).');
  let r: Response;
  try { r = await fetch(url, { redirect: 'follow' }); }
  catch { throw err(502, 'The browser was not allowed to read that link. Google Sheets “Publish to web › CSV” links work; others may not. You can still use ⬆ Import with a downloaded file.'); }
  if (!r.ok) throw err(502, `The sheet link answered ${r.status}. Is it published as CSV?`);
  const text = (await r.text()).slice(0, 5_000_000);
  if (/^\s*<(!doctype|html)/i.test(text)) throw err(400, 'That link gives a web page, not CSV. In Google Sheets use File › Share › Publish to web › CSV.');
  const result = importRows('applications', parseCsv(text), 'merge');
  setSetting('apps.last_sync', { at: nowIso(), ...result });
  return result;
}
async function orcidImport() {
  const orcid = setting('profile', {}).orcid;
  if (!orcid) throw err(400, 'Add your ORCID iD in Settings first.');
  type W = { title: string; venue: string | null; year: number | null; doi: string | null; link: string | null; kind: string; status: string; authors?: string; put_code: string; source: string };
  let works: W[] = [];
  try { // ORCID public API (may be blocked in browsers)
    const r = await fetch(`https://pub.orcid.org/v3.0/${orcid}/works`, { headers: { accept: 'application/json' } });
    if (!r.ok) throw 0;
    const kindMap: Rec = { 'journal-article': 'journal', 'conference-paper': 'conference', preprint: 'preprint', 'book-chapter': 'book chapter', 'dissertation-thesis': 'thesis' };
    works = ((await r.json()).group || []).map((g: Rec) => g['work-summary']?.[0]).filter(Boolean).map((s: Rec) => {
      const doi = (s['external-ids']?.['external-id'] || []).find((x: Rec) => x['external-id-type'] === 'doi')?.['external-id-value'] || null;
      return { title: s.title?.title?.value || '(untitled)', venue: s['journal-title']?.value || null, year: Number(s['publication-date']?.year?.value) || null, doi, link: doi ? `https://doi.org/${doi}` : s.url?.value || null, kind: kindMap[s.type] || 'other', status: s.type === 'preprint' ? 'submitted' : 'published', put_code: String(s['put-code']), source: 'orcid' };
    });
  } catch { // OpenAlex has the same works by ORCID iD and allows browsers
    const r = await fetch(`https://api.openalex.org/works?filter=author.orcid:${orcid}&per-page=200&select=id,title,publication_year,doi,primary_location,type,authorships`);
    if (!r.ok) throw err(502, 'Could not reach ORCID or OpenAlex from the browser. Try again later.');
    works = ((await r.json()).results || []).map((w: Rec) => {
      const doi = w.doi ? String(w.doi).replace('https://doi.org/', '') : null;
      return { title: w.title || '(untitled)', venue: w.primary_location?.source?.display_name || null, year: w.publication_year || null, doi, link: w.doi || null, kind: w.type === 'preprint' ? 'preprint' : w.type === 'article' ? 'journal' : 'other', status: w.type === 'preprint' ? 'submitted' : 'published', authors: (w.authorships || []).slice(0, 30).map((a: Rec) => a.author?.display_name).filter(Boolean).join(', ') || undefined, put_code: String(w.id).replace('https://openalex.org/', ''), source: 'openalex' };
    });
  }
  let added = 0, updated = 0;
  for (const w of works) {
    const ex = rows('papers').find((p) => p.put_code === w.put_code || (w.doi && p.doi && p.doi.toLowerCase() === w.doi.toLowerCase()) || (p.title || '').toLowerCase() === w.title.toLowerCase());
    try {
      if (ex) { update('papers', ex.id, cleanOrThrow('papers', { ...w, status: ex.status === 'published' ? 'published' : w.status }, true)); updated++; }
      else { insert('papers', cleanOrThrow('papers', w)); added++; }
    } catch { /* skip odd records */ }
  }
  setSetting('papers.last_orcid', { at: nowIso(), added, updated });
  return { added, updated, total: works.length };
}

/** The server pulled the sheet once a day; here it happens when you open the portal (at most once a day). */
function dailySheetSync() {
  const prof = setting('profile', {});
  const last = setting('apps.last_sync', null);
  if (!prof.sync_url || prof.auto_sync === 'off') return;
  if (last?.at && Date.now() - Date.parse(last.at) < 20 * 3600_000) return;
  syncSheet().then(() => window.dispatchEvent(new Event('apps-synced'))).catch(() => {});
}

// ---------------------------------------------------------------- router
export async function handle(method: string, fullPath: string, body: any): Promise<any> {
  const url = new URL(fullPath, 'https://x');
  const p = url.pathname.split('/').filter(Boolean);
  const q = url.searchParams;

  // sign-in = the lock screen
  if (p[0] === 'auth') {
    if (p[1] === 'status') {
      if (!vault.isUnlocked()) await vault.tryRemembered();
      if (vault.isUnlocked()) dailySheetSync();
    }
    if (p[1] === 'status') return { setup: !(await vault.exists()), signedIn: vault.isUnlocked(), waitingFor2fa: false, name: vault.isUnlocked() ? vault.getData().account.name : undefined, edition: 'pages' };
    if (p[1] === 'logout') { await vault.lock(); return { ok: true }; }
    if (!vault.isUnlocked()) throw err(401, 'Locked.');
    if (p[1] === 'me' && method === 'GET') { const a = vault.getData().account; return { name: a.name, email: a.email, totpOn: false, backupCodesLeft: 0 }; }
    if (p[1] === 'me' && method === 'PATCH') { const a = vault.getData().account; if (body.name !== undefined) a.name = String(body.name).trim().slice(0, 120) || a.name; if (body.email !== undefined) a.email = String(body.email).trim().slice(0, 200); vault.touch(); return { ok: true }; }
    if (p[1] === 'password') { if (!body.next || body.next.length < 10) throw err(400, 'Use at least 10 characters.'); await vault.changePassphrase(body.current, body.next); if (sync.getSync()) sync.syncNow().catch(() => {}); return { ok: true }; }
    throw err(404, 'Not available in the GitHub Pages edition.');
  }
  if (!vault.isUnlocked()) throw err(401, 'Locked.');

  if (p[0] === 'k') {
    const kind = kindOf(p[1]);
    const id = p[2] ? Number(p[2]) : null;
    if (method === 'GET' && id === null) return list(kind, q);
    if (method === 'GET') { const r = rows(kind).find((x) => x.id === id); if (!r) throw err(404, 'Not found.'); return boolOut(kind, r); }
    if (method === 'POST') return createRec(kind, body);
    if (method === 'PATCH') { const before = rows(kind).find((x) => x.id === id); if (!before) throw err(404, 'Not found.'); const data = cleanOrThrow(kind, body, true); sideEffects(kind, data, { ...before }); return boolOut(kind, update(kind, id!, data)); }
    if (method === 'DELETE') { remove(kind, id!); return { ok: true }; }
  }
  if (p[0] === 'import') {
    const kind = kindOf(p[1]);
    if (!Array.isArray(body?.rows) || body.rows.length < 2) throw err(400, 'The sheet needs a header row and at least one data row.');
    return importRows(kind, body.rows.map((r: any[]) => (Array.isArray(r) ? r.map((c) => String(c ?? '')) : [])), ['replace', 'preview'].includes(body.mode) ? body.mode : 'merge');
  }
  if (p[0] === 'applications' && p[1] === 'sync') return method === 'POST' ? syncSheet() : setting('apps.last_sync', null);
  if (p[0] === 'settings' && p[1] === 'profile') {
    if (method === 'GET') return setting('profile', {});
    const next = { ...setting('profile', {}) };
    for (const k of ['title', 'affiliation', 'orcid', 'website', 'interests', 'excel_link', 'sync_url', 'motto', 'auto_sync']) if (k in body) next[k] = String(body[k] ?? '').slice(0, 2000).trim();
    if (next.orcid) next.orcid = next.orcid.replace(/^https?:\/\/orcid\.org\//, '');
    if (next.orcid && !/^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/.test(next.orcid)) throw err(400, 'An ORCID iD looks like 0000-0002-1825-0097.');
    for (const k of ['excel_link', 'sync_url', 'website']) if (next[k] && !/^https:\/\//i.test(next[k])) throw err(400, 'Links must start with https://');
    setSetting('profile', next); return next;
  }
  if (p[0] === 'settings' && p[1] === 'home') { if (method === 'GET') return setting('home', { hidden: [], order: [] }); setSetting('home', body); return body; }
  if (p[0] === 'dashboard') return dashboard();
  if (p[0] === 'report') return report(p[1]);
  if (p[0] === 'search') return search(q.get('q') || '');
  if (p[0] === 'papers' && p[1] === 'orcid') return orcidImport();
  if (p[0] === 'backup') {
    const d = vault.getData();
    const { sync: _s, ...settings } = d.settings;
    return { app: 'my-research-portal', version: 1, exported_at: nowIso(), settings, kinds: Object.fromEntries(Object.keys(KINDS).map((k) => [k, rows(k)])) };
  }
  if (p[0] === 'restore') {
    if (body?.app !== 'my-research-portal' || typeof body.kinds !== 'object') throw err(400, 'This is not a backup file from this portal.');
    const d = vault.getData(); let n = 0;
    for (const kind of Object.keys(KINDS)) {
      for (const r of rows(kind)) d.deleted[`${kind}:${r.id}`] = nowIso();
      d.kinds[kind] = (Array.isArray(body.kinds[kind]) ? body.kinds[kind] : []).map((r: Rec) => { n++; return { ...cleanOrThrow(kind, r, true), id: Number(r.id) || newId(), created_at: r.created_at || sqlNow(), updated_at: nowIso() }; });
    }
    for (const k of ['profile', 'home']) if (body.settings?.[k]) d.settings[k] = body.settings[k];
    vault.touch(); return { restored: n };
  }
  throw err(404, 'Not found.');
}
