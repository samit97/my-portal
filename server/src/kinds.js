/**
 * Every kind of record the portal keeps, in one place.
 * Each kind becomes one SQLite table (id, created_at, updated_at + its fields) and one REST collection /api/k/<kind>.
 * Field types: text (one line), long (many lines), date (YYYY-MM-DD), month (YYYY-MM), int, bool, url, choice (one of `options`).
 * The web app has the same list in web/src/kinds.ts (labels, icons, layout); keep field names in step.
 */
export const KINDS = {
  notes: {
    order: 'date DESC, id DESC',
    search: ['title', 'body', 'tags'],
    fields: {
      date: { type: 'date', required: true },
      title: { type: 'text' },
      body: { type: 'long' },
      mood: { type: 'choice', options: ['', 'great', 'good', 'okay', 'low'] },
      tags: { type: 'text' },
    },
  },
  reading: {
    order: "CASE status WHEN 'reading' THEN 0 WHEN 'to-read' THEN 1 ELSE 2 END, priority DESC, id DESC",
    search: ['title', 'authors', 'tags', 'notes', 'venue'],
    fields: {
      title: { type: 'text', required: true },
      authors: { type: 'text' },
      venue: { type: 'text' },
      year: { type: 'int' },
      link: { type: 'url' },
      kind: { type: 'choice', options: ['paper', 'book', 'review', 'thesis', 'article', 'talk', 'other'], default: 'paper' },
      status: { type: 'choice', options: ['to-read', 'reading', 'done'], default: 'to-read' },
      priority: { type: 'int', default: 1 },
      tags: { type: 'text' },
      notes: { type: 'long' },
      finished_on: { type: 'date' },
    },
  },
  progress: {
    order: 'date DESC, id DESC',
    search: ['project', 'title', 'body', 'next_steps'],
    fields: {
      date: { type: 'date', required: true },
      project: { type: 'text' },
      title: { type: 'text', required: true },
      body: { type: 'long' },
      next_steps: { type: 'long' },
      status: { type: 'choice', options: ['on-track', 'blocked', 'milestone', 'done'], default: 'on-track' },
      hours: { type: 'int' },
    },
  },
  meetings: {
    order: 'date DESC, time DESC, id DESC',
    search: ['title', 'with_whom', 'agenda', 'notes', 'actions'],
    fields: {
      date: { type: 'date', required: true },
      time: { type: 'text' },
      title: { type: 'text', required: true },
      with_whom: { type: 'text' },
      place: { type: 'text' },
      link: { type: 'url' },
      agenda: { type: 'long' },
      notes: { type: 'long' },
      actions: { type: 'long' },
    },
  },
  tasks: {
    order: "done ASC, CASE WHEN due IS NULL OR due = '' THEN 1 ELSE 0 END, due ASC, CASE priority WHEN 'high' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END, id DESC",
    search: ['title', 'notes'],
    fields: {
      title: { type: 'text', required: true },
      due: { type: 'date' },
      priority: { type: 'choice', options: ['high', 'normal', 'low'], default: 'normal' },
      category: { type: 'choice', options: ['application', 'research', 'writing', 'admin', 'personal'], default: 'research' },
      done: { type: 'bool', default: false },
      done_at: { type: 'date' },
      link: { type: 'url' },
      notes: { type: 'long' },
    },
  },
  papers: {
    order: "CASE status WHEN 'published' THEN 1 ELSE 0 END, year DESC, id DESC",
    search: ['title', 'authors', 'venue', 'doi', 'notes'],
    fields: {
      title: { type: 'text', required: true },
      authors: { type: 'text' },
      venue: { type: 'text' },
      year: { type: 'int' },
      doi: { type: 'text' },
      link: { type: 'url' },
      status: { type: 'choice', options: ['idea', 'drafting', 'submitted', 'under-review', 'revision', 'accepted', 'published'], default: 'drafting' },
      role: { type: 'choice', options: ['first author', 'corresponding', 'co-author'], default: 'co-author' },
      kind: { type: 'choice', options: ['journal', 'conference', 'preprint', 'book chapter', 'thesis', 'other'], default: 'journal' },
      next_deadline: { type: 'date' },
      source: { type: 'text', default: 'manual' },
      put_code: { type: 'text' },
      notes: { type: 'long' },
    },
  },
  goals: {
    order: "CASE status WHEN 'active' THEN 0 WHEN 'done' THEN 1 ELSE 2 END, CASE horizon WHEN '6-month' THEN 0 WHEN '1-year' THEN 1 ELSE 2 END, target_date ASC, id",
    search: ['title', 'why', 'steps'],
    fields: {
      title: { type: 'text', required: true },
      horizon: { type: 'choice', options: ['6-month', '1-year', 'long-term'], default: '6-month' },
      area: { type: 'choice', options: ['research', 'career', 'publications', 'skills', 'network', 'personal'], default: 'research' },
      why: { type: 'long' },
      steps: { type: 'long' },
      target_date: { type: 'date' },
      progress: { type: 'int', default: 0 },
      status: { type: 'choice', options: ['active', 'done', 'dropped'], default: 'active' },
    },
  },
  applications: {
    order: "CASE status WHEN 'offer' THEN 0 WHEN 'interview' THEN 1 WHEN 'review' THEN 2 WHEN 'applied' THEN 3 WHEN 'preparing' THEN 4 WHEN 'planned' THEN 5 ELSE 6 END, CASE WHEN deadline IS NULL OR deadline = '' THEN 1 ELSE 0 END, deadline ASC, id DESC",
    search: ['position', 'institute', 'country', 'region', 'contact', 'ref', 'source', 'notes', 'funding'],
    fields: {
      position: { type: 'text', required: true },
      institute: { type: 'text' },
      country: { type: 'text' },
      region: { type: 'text' },
      contact: { type: 'text' },
      ref: { type: 'text' }, // reference or application number
      source: { type: 'text' }, // where it was found or is tracked
      funding: { type: 'text' },
      deadline: { type: 'date' },
      deadline_text: { type: 'text' }, // a deadline that is not an exact day: "Dec 2026", "Rolling"
      applied_on: { type: 'date' },
      status_text: { type: 'text' }, // the status in the owner's own words
      status: { type: 'choice', options: ['planned', 'preparing', 'applied', 'review', 'interview', 'offer', 'accepted', 'rejected', 'withdrawn'], default: 'planned' },
      link: { type: 'url' },
      documents: { type: 'text' },
      next_step: { type: 'text' },
      notes: { type: 'long' },
    },
  },
  reports: {
    order: 'month DESC',
    search: ['summary', 'highlights', 'challenges', 'next_month'],
    unique: 'month',
    fields: {
      month: { type: 'month', required: true },
      summary: { type: 'long' },
      highlights: { type: 'long' },
      challenges: { type: 'long' },
      next_month: { type: 'long' },
    },
  },
};

const SQL_TYPE = { text: 'TEXT', long: 'TEXT', date: 'TEXT', month: 'TEXT', int: 'INTEGER', bool: 'INTEGER', url: 'TEXT', choice: 'TEXT' };
export const sqlType = (f) => SQL_TYPE[f.type] ?? 'TEXT';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^\d{4}-\d{2}$/;
const MAX_TEXT = 500;
const MAX_LONG = 200_000;

/** Checks and cleans one record's fields. `partial` = PATCH (only given fields). Throws { status: 400 } on bad input. */
export function clean(kind, input, partial = false) {
  const def = KINDS[kind];
  const out = {};
  const bad = (msg) => { const e = new Error(msg); e.status = 400; throw e; };
  if (!input || typeof input !== 'object') bad('Expected a JSON object.');
  for (const [name, f] of Object.entries(def.fields)) {
    if (!(name in input)) {
      if (!partial) {
        if (f.required) bad(`"${name}" is required.`);
        if ('default' in f) out[name] = f.type === 'bool' ? (f.default ? 1 : 0) : f.default;
      }
      continue;
    }
    let v = input[name];
    if (v === undefined) continue;
    if (v === null || v === '') {
      if (f.required) bad(`"${name}" is required.`);
      out[name] = f.type === 'bool' ? 0 : null;
      continue;
    }
    switch (f.type) {
      case 'text':
        v = String(v).replace(/[\r\n]+/g, ' ').trim();
        if (v.length > MAX_TEXT) bad(`"${name}" is too long (max ${MAX_TEXT} characters).`);
        break;
      case 'long':
        v = String(v);
        if (v.length > MAX_LONG) bad(`"${name}" is too long.`);
        break;
      case 'date':
        v = String(v).trim().slice(0, 10);
        if (!DAY.test(v) || Number.isNaN(Date.parse(v))) bad(`"${name}" must be a date like 2026-12-31.`);
        break;
      case 'month':
        v = String(v).trim().slice(0, 7);
        if (!MONTH.test(v)) bad(`"${name}" must be a month like 2026-12.`);
        break;
      case 'int':
        v = Number(v);
        if (!Number.isFinite(v)) bad(`"${name}" must be a number.`);
        v = Math.round(v);
        if (name === 'progress') v = Math.max(0, Math.min(100, v));
        break;
      case 'bool':
        v = v === true || v === 1 || v === '1' || v === 'true' || v === 'yes' ? 1 : 0;
        break;
      case 'url':
        v = String(v).trim();
        if (!/^https?:\/\//i.test(v)) v = `https://${v}`;
        try { const u = new URL(v); if (u.protocol !== 'http:' && u.protocol !== 'https:') throw 0; } catch { bad(`"${name}" must be a web link (https://…).`); }
        if (v.length > 2000) bad(`"${name}" is too long.`);
        break;
      case 'choice':
        v = String(v).trim().toLowerCase();
        if (!f.options.includes(v)) bad(`"${name}" must be one of: ${f.options.filter(Boolean).join(', ')}.`);
        break;
    }
    out[name] = v;
  }
  return out;
}
