import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { get, patch, post, del } from '../lib/api';
import { addDays, longDate, niceDate, todayStr } from '../lib/dates';
import { KINDS } from '../kinds';
import { useLoad, useToast } from '../ui';
import { announceChange } from '../Layout';
import { ExportButtons } from '../SheetTools';

const MOODS = KINDS.notes.fields.find((f) => f.name === 'mood')!.options!;

export default function Notes() {
  const [params, setParams] = useSearchParams();
  const day = params.get('d') || todayStr();
  const { data: notes, reload, setData } = useLoad<any[]>(() => get('/k/notes'));
  const [q, setQ] = useState('');
  const [listOpen, setListOpen] = useState(false);
  const [draft, setDraft] = useState<any>(null);
  const [state, setState] = useState<'' | 'editing' | 'saving' | 'saved' | 'error'>('');
  const timer = useRef<number>();
  const toast = useToast();
  const saving = useRef<Promise<void> | null>(null);

  const note = useMemo(() => notes?.find((n) => n.date === day) ?? null, [notes, day]);
  // switch day: load that note (or an empty one)
  useEffect(() => { if (notes) { setDraft(note ? { ...note } : { date: day, title: '', body: '', mood: '', tags: '' }); setState(''); } }, [day, notes === null]); // eslint-disable-line

  const idFor = useRef<Record<string, number>>({}); // note id per day once created (saves queued before the id came back use it too)
  const save = async (next: any) => {
    setState('saving');
    const run = async () => {
      try {
        const body = { title: next.title || null, body: next.body || null, mood: next.mood || null, tags: next.tags || null };
        const id = next.id ?? idFor.current[next.date];
        if (id) { const r = await patch(`/k/notes/${id}`, body); setData((d) => d?.map((n) => (n.id === r.id ? r : n)) ?? null); }
        else if (next.title || next.body || next.mood || next.tags) {
          const r = await post('/k/notes', { date: next.date, ...body });
          idFor.current[r.date] = r.id;
          setDraft((dft: any) => (dft?.date === r.date ? { ...dft, id: r.id } : dft));
          setData((d) => [r, ...(d ?? [])].sort((a, b) => b.date.localeCompare(a.date)));
          announceChange();
        }
        setState(pending.current ? 'editing' : 'saved');
      } catch (e: any) { setState('error'); toast(e.message, true); }
    };
    saving.current = (saving.current ?? Promise.resolve()).then(run);
    await saving.current;
  };
  const pending = useRef<any>(null);
  const change = (k: string, v: string) => {
    const next = { ...draft, [k]: v };
    setDraft(next); setState('editing');
    pending.current = next;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => { pending.current = null; save(next); }, 700);
  };
  const flushNow = () => { if (pending.current) { window.clearTimeout(timer.current); const p = pending.current; pending.current = null; save(p); } };
  // leaving the page or the app: save what is still waiting
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (pending.current || state === 'saving') { flushNow(); e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  });
  useEffect(() => () => flushNow(), []); // eslint-disable-line
  const go = (d: string) => { flushNow(); setParams({ d }); setListOpen(false); };
  const remove = async () => {
    if (!draft?.id || !window.confirm('Delete this day’s note?')) return;
    await del(`/k/notes/${draft.id}`); delete idFor.current[day]; toast('Deleted.'); reload(); announceChange(); setDraft({ date: day, title: '', body: '', mood: '', tags: '' });
  };

  const monday = addDays(day, -((new Date(day + 'T12:00:00').getDay() + 6) % 7));
  const week = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const have = new Set((notes ?? []).map((n) => n.date));
  const list = (notes ?? []).filter((n) => !q || `${n.title} ${n.body} ${n.tags}`.toLowerCase().includes(q.toLowerCase()));
  const words = (draft?.body || '').trim().split(/\s+/).filter(Boolean).length;

  return (
    <div className="page">
      <div className="page-head">
        <div><h1>📓 Daily notes</h1><p>One page per day. It saves by itself as you type.</p></div>
        <span className="spacer" />
        <ExportButtons kind="notes" records={notes ?? []} />
        <button className="btn" onClick={() => go(todayStr())}>Today</button>
      </div>
      <div className="notes-layout">
        <div className="card" style={{ padding: 12 }}>
          <div className="week-strip">{week.map((d) => <button key={d} className={`${have.has(d) ? 'has' : ''} ${d === day ? 'on' : ''}`} onClick={() => go(d)} title={longDate(d)}>
            {new Date(d + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'narrow' })}<b>{Number(d.slice(8))}</b></button>)}</div>
          <div className="row" style={{ marginBottom: 8, flexWrap: 'nowrap' }}>
            <button className="icon-btn" onClick={() => go(addDays(day, -7))} aria-label="Previous week">‹</button>
            <input type="date" value={day} onChange={(e) => e.target.value && go(e.target.value)} />
            <button className="icon-btn" onClick={() => go(addDays(day, 7))} aria-label="Next week">›</button>
          </div>
          <input type="search" placeholder="Search notes…" value={q} onChange={(e) => { setQ(e.target.value); setListOpen(true); }} style={{ marginBottom: 8 }} />
          <button className="btn ghost sm block" style={{ marginBottom: 8 }} onClick={() => setListOpen(!listOpen)} hidden={window.innerWidth > 820}>{listOpen ? 'Hide' : 'Show'} all notes ({notes?.length ?? 0})</button>
          <div className={`note-list ${listOpen ? 'show' : ''}`}>
            {list.length === 0 && <p className="muted small">No notes{q ? ' match' : ' yet'}.</p>}
            {list.map((n) => <button key={n.id} className={`note-item ${n.date === day ? 'on' : ''}`} onClick={() => go(n.date)}>
              <b style={{ fontSize: 14 }}>{n.title || niceDate(n.date, true)}</b>
              <small>{niceDate(n.date, true)}{n.mood ? ` · ${MOODS.find((m) => m.value === n.mood)?.label.split(' ')[0]}` : ''} · {(n.body || '').slice(0, 50) || 'empty'}</small>
            </button>)}
          </div>
        </div>
        <div className="card note-editor">
          {!draft ? <p className="muted">Loading…</p> : <>
            <div className="row" style={{ marginBottom: 4 }}>
              <span className="muted small" style={{ fontWeight: 650 }}>{longDate(day)}{day === todayStr() && ' · today'}</span>
              <span className="spacer" />
              <span className="saved" aria-live="polite">{state === 'editing' ? '✎ Editing…' : state === 'saving' ? '⏳ Saving…' : state === 'saved' ? <span className="ok-text">✓ Saved</span> : state === 'error' ? <span className="error">⚠️ Not saved <button className="link-btn" onClick={() => save(draft)}>Try again</button></span> : draft?.id ? '✓ Saved' : ''}</span>
            </div>
            <input className="title" placeholder="Headline for the day (optional)" value={draft.title ?? ''} onChange={(e) => change('title', e.target.value)} />
            <div className="row" style={{ margin: '6px 0 10px', gap: 6 }}>
              {MOODS.filter((m) => m.value).map((m) => <button key={m.value} className={`chip ${draft.mood === m.value ? 'on' : ''}`} onClick={() => change('mood', draft.mood === m.value ? '' : m.value)}>{m.label}</button>)}
              <input placeholder="Tags" value={draft.tags ?? ''} onChange={(e) => change('tags', e.target.value)} style={{ maxWidth: 220, padding: '5px 10px' }} />
            </div>
            <textarea className="body" placeholder={'What did you work on? What did you learn? Ideas, results, things to follow up…\n\nTip: start lines with "- " for bullet points, "[ ]" for to-dos.'} value={draft.body ?? ''} onChange={(e) => change('body', e.target.value)} autoFocus />
            <div className="row" style={{ borderTop: '1px solid var(--line)', paddingTop: 10 }}>
              <span className="muted small">{words} words</span><span className="spacer" />
              {draft.id && <button className="link-btn danger" onClick={remove}>🗑 Delete note</button>}
            </div>
          </>}
        </div>
      </div>
    </div>
  );
}
