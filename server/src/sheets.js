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
    position: ['position', 'post', 'job', 'title', 'role', 'job title', 'position title', 'opening', 'fellowship name'],
    institute: ['institute', 'institution', 'university', 'organisation', 'organization', 'host', 'place', 'lab', 'group', 'department', 'employer'],
    country: ['country', 'location', 'city', 'where'],
    contact: ['contact', 'pi', 'supervisor', 'professor', 'host pi', 'advisor', 'mentor', 'email', 'contact person'],
    funding: ['funding', 'fellowship', 'grant', 'salary', 'stipend', 'scheme', 'type'],
    deadline: ['deadline', 'due', 'due date', 'last date', 'closing date', 'apply by', 'application deadline'],
    applied_on: ['applied on', 'applied', 'date applied', 'application date', 'submitted', 'submitted on', 'sent on'],
    status: ['status', 'stage', 'state', 'result', 'outcome', 'progress'],
    link: ['link', 'url', 'website', 'ad', 'advert', 'job link', 'apply link', 'application link', 'job url', 'portal', 'web'],
    documents: ['documents', 'docs', 'materials', 'cv', 'sop', 'letters', 'references', 'required documents'],
    next_step: ['next step', 'next', 'todo', 'to do', 'action', 'follow up'],
    notes: ['notes', 'note', 'remarks', 'comments', 'comment', 'details', 'description'],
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
  applications: [
    [/accept(ed)?|joined|signed/, 'accepted'], [/offer/, 'offer'], [/interview|shortlist|talk|invited/, 'interview'],
    [/reject|declin(ed)? by|unsuccess|not selected|no$/, 'rejected'], [/withdr|declined|not interested|cancel/, 'withdrawn'],
    [/appl(ied)?|submitted|sent|waiting|pending|under review/, 'applied'], [/prepar|draft|writing|in progress/, 'preparing'], [/plan|to apply|todo|to do|idea|maybe|interested/, 'planned'],
  ],
  reading: [[/done|read|finished|yes/, 'done'], [/reading|current|now|progress/, 'reading'], [/./, 'to-read']],
  papers: [[/publish/, 'published'], [/accept/, 'accepted'], [/revis/, 'revision'], [/review/, 'under-review'], [/submit/, 'submitted'], [/draft|writing/, 'drafting'], [/idea|plan/, 'idea']],
};

const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

function toDay(v) {
  v = String(v).trim();
  if (!v) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10);
  let m = v.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/); // 31/12/2026 (day first, as in India and Europe)
  if (m) { const [, a, b, y] = m; const [dd, mm] = Number(a) > 12 ? [a, b] : Number(b) > 12 ? [b, a] : [a, b]; return `${y}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`; }
  if (/^\d{5}$/.test(v)) return new Date(Math.round((Number(v) - 25569) * 86400_000)).toISOString().slice(0, 10); // Excel serial
  const t = Date.parse(v);
  return Number.isNaN(t) ? '' : new Date(t + 12 * 3600_000).toISOString().slice(0, 10);
}

/** rows[0] = headings. Returns records keyed by field name, the columns that were used, and the ones that were not. */
export function mapRows(kind, rows) {
  const def = KINDS[kind];
  const aliases = ALIASES[kind] || {};
  const heads = rows[0].map(norm);
  const colFor = {};
  const used = new Set();
  // exact field names first, then aliases in order
  for (const field of Object.keys(def.fields)) {
    const names = [norm(field.replace(/_/g, ' ')), ...(aliases[field] || []).map(norm)];
    for (const n of names) { const i = heads.findIndex((h, j) => h === n && !used.has(j)); if (i >= 0) { colFor[field] = i; used.add(i); break; } }
  }
  const records = [];
  for (const r of rows.slice(1)) {
    const rec = {};
    for (const [field, i] of Object.entries(colFor)) {
      let v = (r[i] ?? '').trim();
      if (!v) continue;
      const f = def.fields[field];
      if (f.type === 'date') { v = toDay(v); if (!v) continue; }
      if (f.type === 'int') { const n = parseInt(v, 10); if (Number.isNaN(n)) continue; v = n; }
      if (f.type === 'url' && !/^https?:\/\//i.test(v)) { if (/^10\.\d{4,}\//.test(v)) v = `https://doi.org/${v}`; else if (!/^[\w.-]+\.[a-z]{2,}(\/|$)/i.test(v)) continue; }
      if (f.type === 'choice') {
        const low = v.toLowerCase();
        if (!f.options.includes(low)) {
          const hit = (STATUS_WORDS[kind] || []).find(([re]) => field === 'status' && re.test(low));
          if (hit) v = hit[1];
          else if (field === 'priority') v = /high|urgent|1/.test(low) ? 'high' : /low|3/.test(low) ? 'low' : 'normal';
          else continue;
        } else v = low;
      }
      rec[field] = v;
    }
    if (Object.keys(rec).length) records.push(rec);
  }
  return {
    records,
    columns: Object.fromEntries(Object.entries(colFor).map(([f, i]) => [f, rows[0][i]])),
    skipped: rows[0].filter((_, i) => !used.has(i) && rows[0][i]),
  };
}
