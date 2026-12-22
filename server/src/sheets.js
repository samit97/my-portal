/** Reading spreadsheet rows into records: CSV parsing and matching column headings to fields. */
import { KINDS } from './kinds.js';

/** CSV with quotes, doubled quotes and new lines inside quotes; also ; or tab separated. */
export function parseCsv(text) {
  text = String(text).replace(/^﻿/, '');
  const first = text.split(/\r?\n/, 1)[0] ?? '';
  const count = (c) => first.split(c).length - 1;
  const sep = count('\t') > count(',') && count('\t') >= count(';') ? '\t' : count(';') > count(',') ? ';' : ',';
  const rows = []; let row = []; let cell = ''; let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.map((r) => r.map((x) => x.trim())).filter((r) => r.some((x) => x !== ''));
}

/** Other words people use for the same column. Matching ignores case, spaces and punctuation. */
const ALIASES = {
  applications: {
    position: ['position', 'position fellowship', 'post', 'job', 'title', 'role', 'job title', 'position title', 'opening', 'fellowship name'],
    institute: ['institute', 'institution', 'university', 'organisation', 'organization', 'host', 'host institution', 'place', 'lab', 'group', 'department', 'employer'],
    country: ['country', 'location', 'city', 'where'],
    region: ['region', 'continent'],
    contact: ['contact', 'contact pi', 'pi', 'supervisor', 'professor', 'host pi', 'advisor', 'mentor', 'email', 'contact person'],
    funding: ['funding', 'fellowship', 'grant', 'salary', 'stipend', 'scheme', 'type'],
    deadline: ['deadline', 'deadline date', 'due', 'due date', 'last date', 'closing date', 'apply by', 'application deadline'],
    applied_on: ['applied on', 'date submitted updated', 'date submitted', 'submission date', 'date applied', 'application date', 'submitted on', 'sent on', 'applied', 'submitted'],
    status: ['status', 'stage', 'state', 'result', 'outcome', 'progress'],
    ref: ['ref', 'ref app id', 'reference', 'ref no', 'ref number', 'reference no', 'reference number', 'reference id', 'application id', 'application no', 'application number', 'app id', 'job id', 'job ref', 'id'],
    source: ['source', 'found via', 'found on', 'channel'],
    link: ['link', 'url', 'website', 'ad', 'advert', 'job link', 'apply link', 'application link', 'job url', 'portal', 'web'],
    documents: ['documents', 'docs', 'materials', 'cv', 'sop', 'letters', 'references', 'required documents', 'documents sent needed'],
    next_step: ['next step', 'next', 'todo', 'to do', 'action', 'follow up'],
    notes: ['notes', 'action notes', 'note', 'remarks', 'comments', 'comment', 'details', 'description'],
  },
  reading: {
    title: ['title', 'paper', 'name', 'book', 'article'], authors: ['authors', 'author', 'by'], venue: ['venue', 'journal', 'source', 'publisher'],
    year: ['year', 'published'], link: ['link', 'url', 'doi', 'arxiv'], status: ['status', 'read', 'state'], tags: ['tags', 'topic', 'keywords', 'labels'], notes: ['notes', 'summary', 'comments'],
  },
  papers: {
    title: ['title', 'paper'], authors: ['authors', 'author'], venue: ['venue', 'journal', 'conference'], year: ['year'], doi: ['doi'], link: ['link', 'url'], status: ['status', 'stage'], notes: ['notes'],
  },
  tasks: { title: ['title', 'task', 'todo', 'reminder', 'what'], due: ['due', 'deadline', 'date', 'when'], priority: ['priority'], category: ['category', 'type'], notes: ['notes'] },
};

/** Words in a status column that mean one of our statuses. */
const STATUS_WORDS = {
  // Order matters: "not accepted" and "to apply" are looked at before "accepted" and "applied".
  applications: [
    [/reject|declined by|unsuccess|regret|not (selected|accepted|shortlisted|offered|successful)|^no$|failed/, 'rejected'],
    [/withdr|declined|not interested|cancel/, 'withdrawn'],
    [/not (yet )?(applied|submitted|sent|started)|to apply|will apply|to submit|to be (submitted|sent)|plan|todo|to do|idea|maybe|interested/, 'planned'],
    [/accept|joined|signed/, 'accepted'], [/offer/, 'offer'], [/interview|shortlist|invited/, 'interview'],
    [/prepar|draft|writing|in progress/, 'preparing'], [/review|evaluat|assess/, 'review'], [/appl|submitted|sent|waiting|pending|received/, 'applied'],
  ],
  reading: [[/done|read|finished|yes/, 'done'], [/reading|current|now|progress/, 'reading'], [/./, 'to-read']],
  papers: [[/publish/, 'published'], [/accept/, 'accepted'], [/revis/, 'revision'], [/review/, 'under-review'], [/submit/, 'submitted'], [/draft|writing/, 'drafting'], [/idea|plan/, 'idea']],
};

/** The names the portal itself shows for a stage: these need no "own words" next to them. */
const STAGE_NAMES = {
  planned: 'planned', preparing: 'preparing', submitted: 'applied', applied: 'applied', 'submitted under review': 'review', 'under review': 'review', interview: 'interview', offer: 'offer',
  accepted: 'accepted', 'not selected': 'rejected', rejected: 'rejected', withdrawn: 'withdrawn',
};
const words = (v) => String(v).toLowerCase().replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim();

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const FULL = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const monthNo = (w) => { const s = w.toLowerCase(); const i = MONTHS.indexOf(s === 'sept' ? 'sep' : s); return (i >= 0 ? i : FULL.indexOf(s)) + 1; };
const real = (y, m, d) => { const t = new Date(Date.UTC(y, m - 1, d)); return m >= 1 && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : ''; };
/**
 * 31/12/2026 (day first), 2026-12-31, 31 Dec 2026, Dec 31, 2026 or an Excel day number → 2026-12-31. Anything else → ''.
 * "Dec 2026" is not a day: it must not quietly become 1 December.
 */
export function dayFrom(v) {
  v = v.trim();
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:$|[T ]\d)/.exec(v);
  if (iso) return real(+iso[1], +iso[2], +iso[3]);
  const n = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(v);
  if (n) return real(+n[3], +n[2], +n[1]) || real(+n[3], +n[1], +n[2]); // month first only when it cannot be day first
  if (/^\d{5}$/.test(v)) return new Date((Number(v) - 25569) * 86400_000).toISOString().slice(0, 10);
  const dm = /^(\d{1,2})(?:st|nd|rd|th)?[\s-]+([a-z]{3,9})\.?,?[\s-]+(\d{4}|\d{2})$/i.exec(v);
  if (dm) return real(+dm[3] + (dm[3].length === 2 ? 2000 : 0), monthNo(dm[2]), +dm[1]);
  const md = /^([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/i.exec(v);
  return md ? real(+md[3], monthNo(md[1]), +md[2]) : '';
}
/** "Dec 2026" → "2026-12", otherwise ''. */
export function monthFrom(v) {
  const m = /\b([a-z]{3,9})\.?,?\s+(\d{4})\b/i.exec(v); const n = m ? monthNo(m[1]) : 0;
  return n ? `${m[2]}-${String(n).padStart(2, '0')}` : '';
}


const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const keyOf = (kind, r) => (kind === 'applications' ? `${norm(r.position ?? '')}|${norm(r.institute ?? '')}` : kind === 'reading' || kind === 'papers' ? String(r.title || '').toLowerCase() : null);
/**
 * Finds the entry a sheet row belongs to. Applications: same position and institution, and the Ref. / App ID tells two
 * applications for the same post apart; an entry without one (made before the column existed) still matches.
 */
export class RowMatcher {
  constructor(kind, items) { this.kind = kind; this.map = new Map(); for (const i of items) this.add(i, false); }
  add(item, used = true) { const k = keyOf(this.kind, item); if (k !== null) this.map.set(k, [...(this.map.get(k) ?? []), { item, ref: norm(item.ref ?? ''), used }]); }
  take(r) {
    const k = keyOf(this.kind, r); if (k === null) return undefined;
    const list = this.map.get(k) ?? []; const ref = norm(r.ref ?? '');
    const hit = list.find((x) => x.ref === ref) ?? list.find((x) => !x.used && (!ref || !x.ref));
    if (hit) { hit.used = true; if (ref) hit.ref = ref; }
    return hit?.item;
  }
}
/** "Dec 2026" in the sheet does not wipe out the exact December day already filled in; any other wording replaces the date. */
export function settleDeadline(rec, before) {
  if (!rec.deadline_text || !before?.deadline) return rec;
  return before.deadline.startsWith(monthFrom(rec.deadline_text) || '-') ? { ...rec, deadline_text: null } : { ...rec, deadline: null };
}

/** Which column holds which field: exact names first, then one part of a combined heading such as "Contact / PI". */
function columnsOf(kind, row) {
  const def = KINDS[kind]; const aliases = ALIASES[kind] || {};
  const heads = row.map(norm); const parts = row.map((h) => String(h).split(/[/,&|]|\bor\b/i).map(norm).filter(Boolean));
  const colFor = {}; const used = new Set();
  for (const same of [(j, n) => heads[j] === n, (j, n) => parts[j].length > 1 && parts[j].includes(n)]) {
    for (const field of Object.keys(def.fields)) {
      if (field in colFor) continue;
      for (const n of [norm(field.replace(/_/g, ' ')), ...(aliases[field] || []).map(norm)]) { const i = heads.findIndex((_, j) => !used.has(j) && same(j, n)); if (i >= 0) { colFor[field] = i; used.add(i); break; } }
    }
  }
  return { colFor, used };
}
/** The row with the column names: the best match in the first 20 rows, so a title above the table does no harm. */
function headerRow(kind, rows) {
  const need = Object.entries(KINDS[kind].fields).find(([, f]) => f.required)?.[0];
  let best = 0, score = 0;
  rows.slice(0, 20).forEach((r, i) => { const { colFor } = columnsOf(kind, r); const n = Object.keys(colFor).length + (need in colFor ? 100 : 0); if (n > score) { best = i; score = n; } });
  return best;
}

/** Returns records keyed by field name, the columns that were used and not used, and `remarks`: cells kept in words or left out. */
export function mapRows(kind, rows) {
  const def = KINDS[kind];
  const at = headerRow(kind, rows); const head = rows[at] ?? [];
  const { colFor, used } = columnsOf(kind, head);
  const records = []; const remarks = [];
  for (const r of rows.slice(at + 1)) {
    const rec = {};
    const name = ['position', 'title', 'institute'].map((f) => (f in colFor ? (r[colFor[f]] ?? '').trim() : '')).filter(Boolean).join(', ').slice(0, 80) || 'A row';
    for (const [field, i] of Object.entries(colFor)) {
      let v = (r[i] ?? '').trim();
      if (!v) continue;
      const f = def.fields[field];
      if (f.type === 'date') {
        const d = dayFrom(v);
        if (!d && kind === 'applications' && field === 'deadline') { rec.deadline_text = v; remarks.push(`${name}: deadline “${v}” is not an exact day`); }
        else if (!d) remarks.push(`${name}: date “${v}” is not a full date, left out`);
        else if (field === 'deadline' && kind === 'applications') { rec.deadline = d; rec.deadline_text = null; }
        if (!d) continue;
        v = d;
      }
      if (f.type === 'int') { const n = parseInt(v, 10); if (Number.isNaN(n)) continue; v = n; }
      if (f.type === 'url' && !/^https?:\/\//i.test(v)) { if (/^10\.\d{4,}\//.test(v)) v = `https://doi.org/${v}`; else if (!/^[\w.-]+\.[a-z]{2,}(\/|$)/i.test(v)) continue; }
      if (f.type === 'choice') {
        const low = words(v);
        const stage = kind === 'applications' && field === 'status' ? STAGE_NAMES[low] : undefined;
        const hit = stage ?? (f.options.includes(v.toLowerCase()) ? v.toLowerCase() : field === 'status' ? (STATUS_WORDS[kind] || []).find(([re]) => re.test(low))?.[1] : undefined);
        if (kind === 'applications' && field === 'status') { rec.status_text = stage ? null : v; if (!hit) remarks.push(`${name}: status “${v}” kept in your words; choose its stage yourself`); }
        if (hit) v = hit;
        else if (field === 'priority') v = /high|urgent|1/.test(v.toLowerCase()) ? 'high' : /low|3/.test(v.toLowerCase()) ? 'low' : 'normal';
        else continue;
      }
      rec[field] = v;
    }
    if (Object.keys(rec).length) records.push(rec);
  }
  return {
    records, remarks,
    columns: Object.fromEntries(Object.entries(colFor).map(([f, i]) => [f, String(head[i]).replace(/\s+/g, ' ')])),
    skipped: head.filter((h, i) => !used.has(i) && h),
  };
}
