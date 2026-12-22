import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { get, post } from '../lib/api';
import { monthName, niceDate, todayStr } from '../lib/dates';
import { optionLabel } from '../kinds';
import { Pill, useLoad, useToast } from '../ui';
import { download } from '../lib/xlsx';

const shift = (m: string, n: number) => { const d = new Date(m + '-15T12:00:00'); d.setMonth(d.getMonth() + n); return d.toISOString().slice(0, 7); };
const FIELDS = [
  { name: 'summary', label: '📝 Summary of the month', ph: 'In two or three sentences: what was this month about?' },
  { name: 'highlights', label: '🌟 Highlights & achievements', ph: '- Submitted paper to …\n- Gave a talk at …' },
  { name: 'challenges', label: '🧗 Challenges & lessons', ph: 'What slowed you down? What would you do differently?' },
  { name: 'next_month', label: '🎯 Plan for next month', ph: '- Finish …\n- Apply to …' },
];

function draftHighlights(r: any) {
  const out: string[] = [];
  for (const p of r.progress.filter((x: any) => ['milestone', 'done'].includes(x.status))) out.push(`- ${p.title}${p.project ? ` (${p.project})` : ''}`);
  for (const p of r.papers.filter((x: any) => ['submitted', 'accepted', 'published'].includes(x.status))) out.push(`- Paper ${optionLabel('papers', 'status', p.status).replace(/^\S+\s/, '').toLowerCase()}: ${p.title}`);
  for (const a of r.applications.filter((x: any) => ['applied', 'review', 'interview', 'offer', 'accepted'].includes(x.status))) out.push(`- Application ${['applied', 'review'].includes(a.status) ? 'sent' : a.status}: ${a.position}${a.institute ? `, ${a.institute}` : ''}`);
  if (r.reading.length) out.push(`- Read ${r.reading.length} paper${r.reading.length > 1 ? 's' : ''}`);
  return out.join('\n');
}

export default function Report() {
  const [params, setParams] = useSearchParams();
  const month = params.get('m') || todayStr().slice(0, 7);
  const { data: r } = useLoad<any>(() => get(`/report/${month}`), [month]);
  const { data: past } = useLoad<any[]>(() => get('/k/reports'), [month]);
  const [form, setForm] = useState<Record<string, string>>({});
  const [state, setState] = useState<'' | 'editing' | 'saving' | 'saved' | 'error'>('');
  const [savedOnce, setSavedOnce] = useState(false);
  const toast = useToast();
  const pending = useRef<{ month: string; form: Record<string, string> } | null>(null);
  const timer = useRef<number>();
  useEffect(() => { if (r) { setForm(Object.fromEntries(FIELDS.map((f) => [f.name, r.written?.[f.name] ?? '']))); setState(''); setSavedOnce(!!r.written); } }, [r]);

  // Saves by itself 0.8 s after you stop typing; switching month or leaving the page saves first.
  const save = async (p: { month: string; form: Record<string, string> }) => {
    setState('saving');
    try { await post('/k/reports', { month: p.month, ...Object.fromEntries(Object.entries(p.form).map(([k, v]) => [k, v || null])) }); setState(pending.current ? 'editing' : 'saved'); setSavedOnce(true); }
    catch (e: any) { setState('error'); toast(e.message, true); }
  };
  const flushNow = () => { window.clearTimeout(timer.current); if (pending.current) { const p = pending.current; pending.current = null; save(p); } };
  const change = (next: Record<string, string>) => {
    setForm(next); setState('editing');
    pending.current = { month, form: next };
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(flushNow, 800);
  };
  useEffect(() => () => flushNow(), []); // eslint-disable-line
  const go = (m: string) => { flushNow(); setParams({ m }); };
  const fill = () => change({ ...form, highlights: form.highlights ? form.highlights + '\n' + draftHighlights(r) : draftHighlights(r) });
  const markdown = () => {
    if (!r) return '';
    const sec = (t: string, items: string[]) => (items.length ? `\n## ${t}\n${items.join('\n')}\n` : '');
    return `# Monthly report: ${monthName(month)}\n` + FIELDS.map((f) => (form[f.name] ? `\n## ${f.label.replace(/^\S+\s/, '')}\n${form[f.name]}\n` : '')).join('')
      + sec('Research progress', r.progress.map((p: any) => `- ${p.date}: ${p.title}${p.project ? ` (${p.project})` : ''}`))
      + sec('Meetings', r.meetings.map((m: any) => `- ${m.date}: ${m.title}${m.with_whom ? ` with ${m.with_whom}` : ''}`))
      + sec('Papers read', r.reading.map((x: any) => `- ${x.title}${x.authors ? `, ${x.authors}` : ''}`))
      + sec('Applications', r.applications.map((a: any) => `- ${a.position}, ${a.institute ?? ''}: ${a.status}`))
      + sec('Tasks completed', r.tasksDone.map((t: any) => `- ${t.title}`))
      + sec('Goals', r.goals.map((g: any) => `- ${g.title}: ${g.progress}% (${g.horizon})`));
  };

  const stats = r ? [
    ['📓', new Set(r.notes.map((n: any) => n.date)).size, 'days with notes'], ['🔬', r.progress.length, 'progress entries'], ['🤝', r.meetings.length, 'meetings'],
    ['📚', r.reading.length, 'papers read'], ['✅', r.tasksDone.length, 'tasks done'], ['🧳', r.applications.filter((a: any) => a.applied_on?.startsWith(month)).length, 'applications sent'],
  ] : [];

  return (
    <div className="page">
      <div className="page-head">
        <div><h1>🗓 Monthly report</h1><p>The month’s activity is collected for you. Add your own reflection, then save or print it.</p></div>
        <span className="spacer" />
        <div className="row no-print">
          <button className="btn ghost" onClick={() => go(shift(month, -1))}>‹</button>
          <input type="month" value={month} onChange={(e) => e.target.value && go(e.target.value)} style={{ width: 170 }} />
          <button className="btn ghost" onClick={() => go(shift(month, 1))}>›</button>
        </div>
      </div>
      {!r ? <p className="muted">Loading…</p> : <>
        <div className="card" style={{ marginBottom: 16 }}>
          <div className="card-head"><h2 style={{ fontSize: 20 }}>{monthName(month)}</h2><span className="spacer" />
            {savedOnce ? <span className="pill st-green">Saved report</span> : <span className="pill st-amber">Not written yet</span>}</div>
          <div className="report-stats">{stats.map(([i, n, l]) => <div key={l as string}><b>{i} {n}</b><span>{l}</span></div>)}</div>
        </div>

        <div className="grid g2" style={{ marginBottom: 16 }}>
          <div className="card stack">
            <div className="card-head" style={{ marginBottom: 0 }}><h2>✍️ My reflection</h2><span className="spacer" /><button className="btn ghost sm no-print" onClick={fill} title="Add the month's milestones, papers and applications to Highlights">✨ Draft highlights</button></div>
            {FIELDS.map((f) => <label key={f.name}>{f.label}<textarea rows={f.name === 'summary' ? 3 : 5} value={form[f.name] ?? ''} placeholder={f.ph} onChange={(e) => change({ ...form, [f.name]: e.target.value })} /></label>)}
            <div className="row no-print"><span className="small" aria-live="polite">{state === 'editing' ? '✎ Editing…' : state === 'saving' ? '⏳ Saving…' : state === 'saved' ? <span className="ok-text">✓ Saved</span> : state === 'error' ? <span className="error">⚠️ Not saved <button className="link-btn" onClick={() => save({ month, form })}>Try again</button></span> : savedOnce ? '✓ Saved' : <span className="muted">Saves by itself as you type</span>}</span><span className="spacer" />
              <button className="btn ghost sm" onClick={() => download(new Blob([markdown()], { type: 'text/markdown' }), `report-${month}.md`)}>⬇ Markdown</button>
              <button className="btn ghost sm" onClick={() => window.print()}>🖨 Print / PDF</button></div>
          </div>
          <div className="stack">
            <div className="card report-sec"><h3>🔬 Research progress</h3>{r.progress.length ? <ul>{r.progress.map((p: any) => <li key={p.id}>{niceDate(p.date)}: {p.title}{p.project && <span className="muted"> · {p.project}</span>} {p.status !== 'on-track' && <Pill kind="progress" field="status" value={p.status} />}</li>)}</ul> : <p className="muted small">None logged.</p>}</div>
            <div className="card report-sec"><h3>🧳 Applications</h3>{r.applications.length ? <ul>{r.applications.map((a: any) => <li key={a.id}>{a.position}<span className="muted">{a.institute ? `, ${a.institute}` : ''}</span> <Pill kind="applications" field="status" value={a.status} /></li>)}</ul> : <p className="muted small">No changes.</p>}</div>
            <div className="card report-sec"><h3>🤝 Meetings</h3>{r.meetings.length ? <ul>{r.meetings.map((m: any) => <li key={m.id}>{niceDate(m.date)}: {m.title}{m.with_whom && <span className="muted"> · {m.with_whom}</span>}</li>)}</ul> : <p className="muted small">None.</p>}</div>
            <div className="card report-sec"><h3>📚 Read</h3>{r.reading.length ? <ul>{r.reading.map((x: any) => <li key={x.id}>{x.title}</li>)}</ul> : <p className="muted small">Nothing finished.</p>}</div>
            <div className="card report-sec"><h3>🎯 Goals now</h3>{r.goals.length ? <ul>{r.goals.map((g: any) => <li key={g.id}>{g.title}: <b>{g.progress}%</b> <span className="muted">({g.horizon})</span></li>)}</ul> : <p className="muted small">No goals set.</p>}</div>
          </div>
        </div>
        {past && past.length > 0 && <div className="card no-print"><div className="card-head"><h2>📚 Past reports</h2></div>
          <div className="chips">{past.map((p) => <button key={p.id} className={`chip ${p.month === month ? 'on' : ''}`} onClick={() => go(p.month)}>{monthName(p.month)}</button>)}</div></div>}
      </>}
    </div>
  );
}
