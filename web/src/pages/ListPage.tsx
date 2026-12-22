import { ReactNode, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { APP_STATUSES, appStatus, KINDS, optionLabel, STATUS_STYLE } from '../kinds';
import { get, patch, post } from '../lib/api';
import { dueClass, niceDate, whenLabel, todayStr } from '../lib/dates';
import { blankRecord, Empty, Pill, RecordModal, Ring, useLoad, useToast } from '../ui';
import { ExportButtons, ImportModal } from '../SheetTools';
import { announceChange, refreshBus } from '../Layout';

const DUE_FIELDS = new Set(['due', 'deadline', 'next_deadline', 'target_date']);

const PHONE_LABEL: Record<string, string> = { deadline: 'Deadline: ', applied_on: 'Submitted / updated: ', ref: 'Ref.: ', contact: 'Contact: ', source: 'Source: ' };

export function Cell({ kind, field, r }: { kind: string; field: string; r: any }) {
  const f = KINDS[kind].fields.find((x) => x.name === field)!;
  const v = r[field];
  if (kind === 'applications' && field === 'deadline' && !v && r.deadline_text) return <span title="No exact day">{r.deadline_text}</span>;
  if (kind === 'applications' && field === 'status') return <span className={`pill ${STATUS_STYLE[v] ?? ''}`} title={optionLabel(kind, field, v)}>{appStatus(r)}</span>;
  if (kind === 'applications' && field === 'notes') return v || r.next_step ? <span className="app-notes" title={[r.next_step, v].filter(Boolean).join('\n')}>{r.next_step && <b>➡ {r.next_step} </b>}{v}</span> : null;
  if (v === null || v === undefined || v === '') return <span className="muted">—</span>;
  if (f.type === 'date') {
    const open = !(r.done || ['applied', 'review', 'interview', 'offer', 'accepted', 'rejected', 'withdrawn', 'done', 'dropped'].includes(r.status));
    return DUE_FIELDS.has(field) && open ? <span className={dueClass(v)} title={v}>{whenLabel(v)}</span> : <span title={v}>{niceDate(v, true)}</span>;
  }
  if (f.type === 'choice') return field === 'status' || field === 'priority' ? <Pill kind={kind} field={field} value={v} /> : <span>{optionLabel(kind, field, v)}</span>;
  if (f.type === 'url') return <a href={v} target="_blank" rel="noreferrer noopener" onClick={(e) => e.stopPropagation()}>🔗 open</a>;
  if (field === 'progress') return <Ring value={v} />;
  return <span>{String(v)}</span>;
}

export default function ListPage({ kind, extraTools, headerExtra, view }: { kind: string; extraTools?: ReactNode; headerExtra?: ReactNode; view?: (rows: any[], open: (r: any) => void, reload: () => void) => ReactNode }) {
  const ui = KINDS[kind];
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Record<string, string>>({});
  const [showDone, setShowDone] = useState(false);
  const [editing, setEditing] = useState<any>(null);
  const [importing, setImporting] = useState(false);
  const [quick, setQuick] = useState('');
  const [sort, setSort] = useState<{ k: string; down: boolean } | null>(null);
  const toast = useToast();
  const { data, error, reload, setData } = useLoad<any[]>(() => get(`/k/${kind}`), [kind]);

  // open a record from search / dashboard links: ?open=<id>
  useEffect(() => {
    const id = params.get('open');
    if (id && data) { const r = data.find((x) => String(x.id) === id); if (r) setEditing(r); params.delete('open'); setParams(params, { replace: true }); }
    if (params.get('new') === '1') { setEditing(blankRecord(kind)); params.delete('new'); setParams(params, { replace: true }); }
  }, [params, data]); // eslint-disable-line

  const rows = useMemo(() => (data ?? []).filter((r) => {
    if (kind === 'tasks' && !showDone && r.done) return false;
    for (const [k, v] of Object.entries(filter)) if (v && String(r[k]) !== v) return false;
    if (q) { const s = q.toLowerCase(); return ui.fields.some((f) => String(r[f.name] ?? '').toLowerCase().includes(s)); }
    return true;
  }), [data, filter, q, showDone, kind, ui.fields]);
  // Applications: click a heading to sort. Empty cells stay at the bottom; "Dec 2026" comes after the exact December days.
  const sorted = useMemo(() => {
    if (kind !== 'applications' || !sort) return rows;
    const key = (r: any): string => {
      if (sort.k === 'status') return String(APP_STATUSES.findIndex((s) => s.value === r.status));
      if (sort.k !== 'deadline' || r.deadline) return String(r[sort.k] ?? '');
      const m = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?,?\s+(20\d{2})\b/i.exec(r.deadline_text ?? '');
      return m ? `${m[2]}-${String('janfebmaraprmayjunjulaugsepoctnovdec'.indexOf(m[1].toLowerCase()) / 3 + 1).padStart(2, '0')}-99` : r.deadline_text ? '9999' : '';
    };
    return [...rows].sort((a, b) => { const x = key(a), y = key(b); return Number(!x) - Number(!y) || x.localeCompare(y, undefined, { numeric: true, sensitivity: 'base' }) * (sort.down ? -1 : 1); });
  }, [rows, sort, kind]);

  const changed = () => { reload(); announceChange(); };
  useEffect(() => { const f = () => reload(); refreshBus.addEventListener('changed', f); return () => refreshBus.removeEventListener('changed', f); }, []); // eslint-disable-line
  const toggleDone = async (r: any) => {
    setData((d) => d?.map((x) => (x.id === r.id ? { ...x, done: !x.done } : x)) ?? null);
    try { await patch(`/k/tasks/${r.id}`, { done: !r.done }); if (!r.done) toast('Done ✓'); changed(); } catch (e: any) { toast(e.message, true); reload(); }
  };
  const quickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quick.trim()) return;
    // "Send CV to Prof. X fri" style is too clever; keep it simple: the text is the title, due date optional in the full form.
    try { await post('/k/tasks', { title: quick.trim() }); setQuick(''); changed(); } catch (e: any) { toast(e.message, true); }
  };

  const counts = (field: string) => { const c: Record<string, number> = {}; for (const r of data ?? []) if (kind !== 'tasks' || showDone || !r.done) c[r[field]] = (c[r[field]] || 0) + 1; return c; };
  const titleOf = (r: any) => r[ui.titleField] || (kind === 'notes' ? longDateShort(r.date) : '(untitled)');
  const subOf = (r: any) => kind === 'applications' ? [r.institute, r.country].filter(Boolean).join(', ') : kind === 'reading' || kind === 'papers' ? [r.authors, r.venue].filter(Boolean).join(' · ') : kind === 'progress' ? r.project : kind === 'meetings' ? r.with_whom : kind === 'tasks' ? optionLabel('tasks', 'category', r.category) : '';

  return (
    <div className="page">
      <div className="page-head">
        <div><h1>{ui.icon} {ui.label}</h1><p>{ui.blurb}</p></div>
        <span className="spacer" />
        {headerExtra}
        <button className="btn" onClick={() => setEditing(blankRecord(kind))}>＋ New {ui.single}</button>
      </div>

      {kind === 'tasks' && <form className="card" style={{ padding: 10, marginBottom: 14, display: 'flex', gap: 8 }} onSubmit={quickAdd}>
        <input value={quick} onChange={(e) => setQuick(e.target.value)} placeholder="Quick add a task and press Enter…" />
        <button className="btn" disabled={!quick.trim()}>Add</button>
      </form>}

      <div className="toolbar">
        <input type="search" placeholder={`Filter ${ui.label.toLowerCase()}…`} value={q} onChange={(e) => setQ(e.target.value)} />
        {(ui.filters ?? []).map((field) => {
          const f = ui.fields.find((x) => x.name === field)!;
          const c = counts(field);
          return <div className="chips" key={field}>
            <button className={`chip ${!filter[field] ? 'on' : ''}`} onClick={() => setFilter({ ...filter, [field]: '' })}>All</button>
            {f.options!.filter((o) => o.value && c[o.value]).map((o) => <button key={o.value} className={`chip ${filter[field] === o.value ? 'on' : ''}`} onClick={() => setFilter({ ...filter, [field]: filter[field] === o.value ? '' : o.value })}>{o.label} <span className="muted">{c[o.value]}</span></button>)}
          </div>;
        })}
        {kind === 'tasks' && <label className="check small"><input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} /> Show done</label>}
        <span className="spacer" />
        {extraTools}
        {['applications', 'reading', 'papers', 'tasks'].includes(kind) && <button className="btn ghost sm" onClick={() => setImporting(true)}>⬆ Import</button>}
        <ExportButtons kind={kind} records={rows} />
      </div>

      {error && <p className="error">{error} <button className="link-btn" onClick={reload}>Try again</button></p>}
      {!data && !error && <p className="muted">Loading…</p>}
      {data && rows.length === 0 && <div className="card"><Empty icon={ui.icon} text={data.length ? 'Nothing matches this filter.' : ui.empty}>
        {!data.length && <button className="btn" onClick={() => setEditing(blankRecord(kind))}>＋ Add the first {ui.single}</button>}</Empty></div>}

      {data && rows.length > 0 && (view ? view(rows, setEditing, changed) : <>
        <div className={`table-wrap ${kind === 'applications' ? 'app-table' : ''}`}>
          <table className="list">
            <thead><tr>{kind === 'tasks' && <th style={{ width: 40 }} />}{ui.columns.map((c) => kind === 'applications'
              ? <th key={c} className={`c-${c}`} aria-sort={sort?.k === c ? (sort.down ? 'descending' : 'ascending') : undefined}><button type="button" title="Sort" onClick={() => setSort(sort?.k !== c ? { k: c, down: false } : sort.down ? null : { k: c, down: true })}>{ui.fields.find((f) => f.name === c)?.label} <small aria-hidden>{sort?.k === c ? (sort.down ? '▼' : '▲') : ''}</small></button></th>
              : <th key={c}>{ui.fields.find((f) => f.name === c)?.label.replace(/\s*\(.*\)$/, '')}</th>)}{ui.fields.some((f) => f.name === 'link') && <th style={{ width: 70 }} />}</tr></thead>
            <tbody>{sorted.map((r) => <tr key={r.id} className={r.done ? 'is-done' : ''} onClick={() => setEditing(r)}>
              {kind === 'tasks' && <td onClick={(e) => e.stopPropagation()}><input type="checkbox" checked={!!r.done} onChange={() => toggleDone(r)} aria-label="Done" /></td>}
              {ui.columns.map((c, i) => i === 0 && c === ui.titleField
                ? <td key={c} className="title-cell">{titleOf(r)}{subOf(r) && <span className="sub">{subOf(r)}</span>}</td>
                : <td key={c} className={kind === 'applications' ? `c-${c} ${c === 'status' ? STATUS_STYLE[r.status] ?? '' : ''}` : undefined}>{kind === 'applications' && (r[c] ?? '') === '' && !(c === 'deadline' && r.deadline_text) && !(c === 'notes' && r.next_step) ? null : <Cell kind={kind} field={c} r={r} />}</td>)}
              {ui.fields.some((f) => f.name === 'link') && <td>{r.link && <a href={r.link} target="_blank" rel="noreferrer noopener" onClick={(e) => e.stopPropagation()} title={r.link}>🔗</a>}</td>}
            </tr>)}</tbody>
          </table>
        </div>
        <div className="cards-list">{rows.map((r) => <div key={r.id} className="rec-card" onClick={() => setEditing(r)} style={r.done ? { opacity: .6 } : undefined}>
          <div className="row" style={{ alignItems: 'flex-start', flexWrap: 'nowrap' }}>
            {kind === 'tasks' && <input type="checkbox" checked={!!r.done} onClick={(e) => e.stopPropagation()} onChange={() => toggleDone(r)} style={{ marginTop: 3 }} />}
            <div style={{ flex: 1, minWidth: 0 }}><div className="t" style={r.done ? { textDecoration: 'line-through' } : undefined}>{titleOf(r)}</div>{subOf(r) && <div className="muted small">{subOf(r)}</div>}</div>
            {ui.statusField && (kind === 'applications' ? <Cell kind={kind} field="status" r={r} /> : <Pill kind={kind} field={ui.statusField} value={r[ui.statusField]} />)}
          </div>
          <div className="row small muted">{ui.columns.filter((c) => c !== ui.titleField && c !== ui.statusField && !(kind === 'applications' && (['institute', 'country'].includes(c) || !(r[c] || (c === 'deadline' && r.deadline_text) || (c === 'notes' && r.next_step))))).map((c) => <span key={c}>{kind === 'applications' && PHONE_LABEL[c]}<Cell kind={kind} field={c} r={r} /></span>)}
            {r.link && <a href={r.link} target="_blank" rel="noreferrer noopener" onClick={(e) => e.stopPropagation()}>🔗 link</a>}</div>
        </div>)}</div>
      </>)}

      {editing && <RecordModal kind={kind} record={editing} onClose={(didChange) => { setEditing(null); if (didChange) changed(); }}
        onSaved={(r) => { setData((d) => (d ? (d.some((x) => x.id === r.id) ? d.map((x) => (x.id === r.id ? r : x)) : [r, ...d]) : d)); announceChange(); }} />}
      {importing && <ImportModal kind={kind} onClose={() => setImporting(false)} onDone={changed} />}
    </div>
  );
}

const longDateShort = (d: string) => (d ? niceDate(d, true) : todayStr());
