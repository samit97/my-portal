import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { APP_STATUSES, KINDS } from '../kinds';
import { get, patch, post } from '../lib/api';
import { addDays, dueClass, longDate, monthName, niceDate, whenLabel } from '../lib/dates';
import { blankRecord, Empty, Pill, RecordModal, Ring, useLoad, useToast, kindIcon } from '../ui';
import { announceChange, refreshBus } from '../Layout';

const PIPE_COLORS: Record<string, string> = { planned: '#98a2b3', preparing: '#4f7fe8', applied: '#7c4dff', interview: '#f59f00', offer: '#2fb344', accepted: '#1b8a3a', rejected: '#e03131', withdrawn: '#ced4da' };

function greeting() { const h = new Date().getHours(); return h < 5 ? 'Working late' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; }

function Heat({ activity, today }: { activity: Record<string, number>; today: string }) {
  // 12 full weeks, Monday first, ending this week
  const end = new Date(today + 'T12:00:00');
  const dow = (end.getDay() + 6) % 7;
  const start = addDays(today, -dow - 7 * 11);
  const days = Array.from({ length: 7 * 12 }, (_, i) => addDays(start, i));
  const total = Object.values(activity).reduce((s, n) => s + n, 0);
  return <div>
    <div className="heat" aria-label="Activity in the last 12 weeks">
      {days.map((d) => { const n = activity[d] || 0; const l = d > today ? '' : n === 0 ? '' : n === 1 ? 'l1' : n <= 3 ? 'l2' : n <= 5 ? 'l3' : 'l4';
        return <i key={d} className={`${l} ${d === today ? 'today' : ''}`} title={`${niceDate(d, true)}: ${n} entr${n === 1 ? 'y' : 'ies'}`} style={d > today ? { opacity: .3 } : undefined} />; })}
    </div>
    <p className="muted small" style={{ margin: '8px 0 0' }}>{total} entries in 12 weeks: notes, progress, meetings, tasks done, papers read.</p>
  </div>;
}

export default function Home() {
  const { data: d, error, reload } = useLoad<any>(() => get('/dashboard'));
  const [noteText, setNoteText] = useState('');
  const [adding, setAdding] = useState<string | null>(null);
  const toast = useToast();
  const nav = useNavigate();
  useEffect(() => { refreshBus.addEventListener('changed', reload); return () => refreshBus.removeEventListener('changed', reload); }, []); // eslint-disable-line

  if (error) return <div className="page"><p className="error">{error} <button className="link-btn" onClick={reload}>Try again</button></p></div>;
  if (!d) return <div className="page"><p className="muted">Loading your dashboard…</p></div>;

  const first = (d.profile?.name || '').split(' ')[0];
  const apps = d.applications;
  const appTotal = Object.values(apps.byStatus as Record<string, number>).reduce((s, n) => s + n, 0);
  const soon = apps.due.filter((a: any) => (Date.parse(a.deadline) - Date.now()) / 864e5 <= 14).length;

  const saveNote = async () => {
    if (!noteText.trim()) return;
    try {
      if (d.todayNote) await patch(`/k/notes/${d.todayNote.id}`, { body: (d.todayNote.body ? d.todayNote.body + '\n\n' : '') + noteText.trim() });
      else await post('/k/notes', { date: d.today, body: noteText.trim() });
      setNoteText(''); toast('Added to today’s note.'); reload(); announceChange();
    } catch (e: any) { toast(e.message, true); }
  };
  const tick = async (t: any) => { try { await patch(`/k/tasks/${t.id}`, { done: true }); toast('Done ✓'); reload(); announceChange(); } catch (e: any) { toast(e.message, true); } };
  const openItem = (c: any) => nav(`${KINDS[c.kind === 'task' ? 'tasks' : c.kind === 'application' ? 'applications' : c.kind === 'meeting' ? 'meetings' : c.kind === 'paper' ? 'papers' : 'goals'].path}?open=${c.id}`);
  const dayOfMonth = Number(d.today.slice(8, 10));

  return (
    <div className="page">
      <section className="hero">
        <div className="eyebrow">{longDate(d.today)}</div>
        <h1>{greeting()}{first ? `, ${first}` : ''} ✨</h1>
        <p>{[d.profile?.title, d.profile?.affiliation].filter(Boolean).join(' · ') || 'Your research and career, in one place.'}</p>
        {d.profile?.motto && <p style={{ marginTop: 8, fontStyle: 'italic', color: '#f6d28e' }}>“{d.profile.motto}”</p>}
        <div className="hero-actions">
          <Link className="btn gold" to="/notes">📓 {d.todayNote ? 'Open today’s note' : 'Write today’s note'}</Link>
          <button className="btn ghost" onClick={() => setAdding('progress')}>🔬 Log progress</button>
          <button className="btn ghost" onClick={() => setAdding('tasks')}>✅ Add reminder</button>
          <button className="btn ghost" onClick={() => setAdding('applications')}>🧳 New application</button>
        </div>
      </section>

      <div className="tiles">
        <Link to="/applications" className="tile" style={{ ['--accent' as any]: '#7c4dff' }}><span className="t-ico">🧳</span><b>{apps.active}</b><span>active applications</span>{soon > 0 ? <em className="due-soon">{soon} deadline{soon > 1 ? 's' : ''} in 14 days</em> : <em className="muted">{appTotal} in total</em>}</Link>
        <Link to="/tasks" className="tile" style={{ ['--accent' as any]: d.tasks.overdue ? '#e03131' : '#1d4ed8' }}><span className="t-ico">✅</span><b>{d.tasks.open}</b><span>open tasks</span>{d.tasks.overdue ? <em className="due-late">{d.tasks.overdue} overdue</em> : <em className="muted">{d.tasks.week} due this week</em>}</Link>
        <Link to="/notes" className="tile" style={{ ['--accent' as any]: '#f59f00' }}><span className="t-ico">🔥</span><b>{d.streak}</b><span>day note streak</span><em className="muted">{d.notesThisMonth} days written this month</em></Link>
        <Link to="/reading" className="tile" style={{ ['--accent' as any]: '#12b886' }}><span className="t-ico">📚</span><b>{d.reading.doneThisMonth}</b><span>read this month</span><em className="muted">{d.reading.now.length} reading · {d.reading.toRead} to read</em></Link>
        <Link to="/papers" className="tile" style={{ ['--accent' as any]: '#22b8cf' }}><span className="t-ico">📄</span><b>{d.papers.total}</b><span>papers</span><em className="muted">{d.papers.inPipeline} in the pipeline</em></Link>
      </div>

      {dayOfMonth >= 24 && !d.reportThisMonth && <div className="notice" style={{ marginBottom: 16 }}>🗓 The month is nearly over. <Link to="/report">Write your report for {monthName(d.today.slice(0, 7))}</Link>: most of it is filled in for you.</div>}

      <div className="grid g3" style={{ marginBottom: 16 }}>
        <div className="card span2">
          <div className="card-head"><h2>📆 Coming up</h2><span className="spacer" /><span className="muted small">next 30 days</span></div>
          {d.comingUp.length === 0 ? <Empty icon="🌤" text="Nothing due in the next 30 days." /> :
            <ul className="mini">{d.comingUp.map((c: any) => <li key={c.kind + c.id} style={{ cursor: 'pointer' }} onClick={() => openItem(c)}>
              <span className="kind-dot">{kindIcon(c.kind)}</span>
              <span className="grow"><b style={{ fontWeight: 600 }}>{c.title}</b>{c.institute && <span className="muted"> · {c.institute}</span>}{c.with_whom && <span className="muted"> · {c.with_whom}</span>}</span>
              {c.kind === 'application' && <span className="pill st-violet">deadline</span>}
              {c.kind === 'task' && c.priority === 'high' && <Pill kind="tasks" field="priority" value="high" />}
              <span className={`when ${c.kind === 'meeting' ? '' : dueClass(c.date)}`}>{whenLabel(c.date)}{c.time ? ` · ${c.time}` : ''}</span>
            </li>)}</ul>}
        </div>
        <div className="card">
          <div className="card-head"><h2>📓 Today’s note</h2><span className="spacer" /><Link className="more" to="/notes">Open →</Link></div>
          {d.todayNote?.body && <p className="small muted" style={{ margin: '0 0 8px', display: '-webkit-box', WebkitLineClamp: 4, WebkitBoxOrient: 'vertical', overflow: 'hidden', whiteSpace: 'pre-wrap' }}>{d.todayNote.body}</p>}
          <textarea value={noteText} onChange={(e) => setNoteText(e.target.value)} rows={4} placeholder={d.todayNote ? 'Add a line to today’s note…' : 'What are you working on today?'}
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) saveNote(); }} />
          <div className="row" style={{ marginTop: 8 }}><span className="muted tiny">Ctrl + Enter to save</span><span className="spacer" /><button className="btn sm" onClick={saveNote} disabled={!noteText.trim()}>Save</button></div>
        </div>
      </div>

      <div className="grid g3" style={{ marginBottom: 16 }}>
        <div className="card">
          <div className="card-head"><h2>🧳 Applications</h2><span className="spacer" /><Link className="more" to="/applications">All →</Link></div>
          {appTotal === 0 ? <Empty icon="🧳" text="No applications yet."><Link className="btn sm" to="/applications?new=1">＋ Add one</Link></Empty> : <>
            <div className="pipe">{APP_STATUSES.map((s) => apps.byStatus[s.value] ? <span key={s.value} title={`${s.label}: ${apps.byStatus[s.value]}`} style={{ width: `${(apps.byStatus[s.value] / appTotal) * 100}%`, background: PIPE_COLORS[s.value] }} /> : null)}</div>
            <div className="legend">{APP_STATUSES.filter((s) => apps.byStatus[s.value]).map((s) => <span key={s.value}><i style={{ background: PIPE_COLORS[s.value] }} />{s.label.replace(/^\S+\s/, '')} {apps.byStatus[s.value]}</span>)}</div>
            {apps.due.length > 0 && <><h3 style={{ margin: '14px 0 4px', fontSize: 13, color: 'var(--muted)' }}>NEXT DEADLINES</h3>
              <ul className="mini">{apps.due.map((a: any) => <li key={a.id}><Link className="grow" to={`/applications?open=${a.id}`} style={{ color: 'var(--text)' }}>{a.position}<span className="muted"> · {a.institute}</span></Link><span className={`when ${dueClass(a.deadline)}`}>{whenLabel(a.deadline)}</span></li>)}</ul></>}
            {apps.waiting.length > 0 && <><h3 style={{ margin: '14px 0 4px', fontSize: 13, color: 'var(--muted)' }}>WAITING TO HEAR</h3>
              <ul className="mini">{apps.waiting.map((a: any) => <li key={a.id}><Link className="grow" to={`/applications?open=${a.id}`} style={{ color: 'var(--text)' }}>{a.position}<span className="muted"> · {a.institute}</span></Link><Pill kind="applications" field="status" value={a.status} /></li>)}</ul></>}
          </>}
        </div>
        <div className="card">
          <div className="card-head"><h2>✅ To do</h2><span className="spacer" /><span className="muted small">{d.tasks.doneThisWeek} done this week</span></div>
          {d.tasks.list.length === 0 ? <Empty icon="🎉" text="All clear." /> :
            <ul className="mini">{d.tasks.list.map((t: any) => <li key={t.id}>
              <input type="checkbox" onChange={() => tick(t)} aria-label="Mark done" />
              <Link className="grow" to={`/tasks?open=${t.id}`} style={{ color: 'var(--text)' }}>{t.title}</Link>
              {t.priority === 'high' && <span title="High priority">🔴</span>}
              {t.due && <span className={`when ${dueClass(t.due)}`}>{whenLabel(t.due)}</span>}
            </li>)}</ul>}
          <Link className="small" to="/tasks" style={{ display: 'block', marginTop: 8 }}>All tasks →</Link>
        </div>
        <div className="card">
          <div className="card-head"><h2>🎯 Goals</h2><span className="spacer" /><Link className="more" to="/goals">All →</Link></div>
          {d.goals.length === 0 ? <Empty icon="🎯" text="Set a 6-month goal."><Link className="btn sm" to="/goals?new=1">＋ Add a goal</Link></Empty> :
            <ul className="mini">{d.goals.map((g: any) => <li key={g.id}><Ring value={g.progress} /><Link className="grow" to={`/goals?open=${g.id}`} style={{ color: 'var(--text)', whiteSpace: 'normal' }}>{g.title}<span className="muted small" style={{ display: 'block' }}>{g.horizon === '6-month' ? '6 months' : g.horizon === '1-year' ? '1 year' : 'Long term'}{g.target_date ? ` · by ${niceDate(g.target_date, true)}` : ''}</span></Link></li>)}</ul>}
        </div>
      </div>

      <div className="grid g3">
        <div className="card">
          <div className="card-head"><h2>📈 My rhythm</h2></div>
          <Heat activity={d.activity} today={d.today} />
        </div>
        <div className="card">
          <div className="card-head"><h2>🔬 Research progress</h2><span className="spacer" /><Link className="more" to="/progress">All →</Link></div>
          {d.progress.recent.length === 0 ? <Empty icon="🔬" text="Log your first progress entry." /> :
            <ul className="mini">{d.progress.recent.map((p: any) => <li key={p.id}><Link className="grow" to={`/progress?open=${p.id}`} style={{ color: 'var(--text)' }}>{p.title}{p.project && <span className="muted"> · {p.project}</span>}</Link><span className="when muted">{whenLabel(p.date)}</span></li>)}</ul>}
          <p className="muted small" style={{ margin: '8px 0 0' }}>{d.progress.thisMonth} entries this month{d.progress.blocked ? <> · <span className="due-late">{d.progress.blocked} blocked</span></> : null}</p>
        </div>
        <div className="card">
          <div className="card-head"><h2>🤝 Next meetings</h2><span className="spacer" /><Link className="more" to="/meetings">All →</Link></div>
          {d.meetings.next.length === 0 ? <p className="muted small">No meetings coming up.</p> :
            <ul className="mini">{d.meetings.next.map((m: any) => <li key={m.id}><Link className="grow" to={`/meetings?open=${m.id}`} style={{ color: 'var(--text)' }}>{m.title}{m.with_whom && <span className="muted"> · {m.with_whom}</span>}</Link><span className="when">{whenLabel(m.date)}{m.time ? ` ${m.time}` : ''}</span></li>)}</ul>}
          <div className="card-head" style={{ marginTop: 16 }}><h2>📖 Reading now</h2><span className="spacer" /><Link className="more" to="/reading">List →</Link></div>
          {d.reading.now.length === 0 ? <p className="muted small">Nothing in progress. {d.reading.toRead} on the list.</p> :
            <ul className="mini">{d.reading.now.map((r: any) => <li key={r.id}><Link className="grow" to={`/reading?open=${r.id}`} style={{ color: 'var(--text)' }}>{r.title}</Link>{r.link && <a href={r.link} target="_blank" rel="noreferrer noopener">🔗</a>}</li>)}</ul>}
        </div>
      </div>

      {adding && <RecordModal kind={adding} record={blankRecord(adding)} onClose={(changed) => { setAdding(null); if (changed) { reload(); announceChange(); } }} />}
    </div>
  );
}
