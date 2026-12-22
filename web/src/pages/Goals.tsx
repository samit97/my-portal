import ListPage from './ListPage';
import { patch } from '../lib/api';
import { daysUntil, niceDate } from '../lib/dates';
import { optionLabel } from '../kinds';
import { Pill, Ring, useToast } from '../ui';

const HORIZONS = [
  { value: '6-month', label: '🌱 Next 6 months', blurb: 'What you want done by the next half-year.' },
  { value: '1-year', label: '🌿 This year', blurb: 'Bigger outcomes for the next 12 months.' },
  { value: 'long-term', label: '🌳 Long term', blurb: 'Where you want your career to be in 3–5 years.' },
];

export const parseSteps = (s?: string | null) => (s || '').split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
  const m = l.match(/^(?:[-*]\s*)?\[( |x|X)\]\s*(.*)$/);
  return m ? { done: m[1].toLowerCase() === 'x', text: m[2] } : { done: false, text: l.replace(/^[-*]\s*/, '') };
});

function GoalCard({ g, open, reload }: { g: any; open: (r: any) => void; reload: () => void }) {
  const steps = parseSteps(g.steps);
  const toast = useToast();
  const toggle = async (i: number) => {
    const next = steps.map((s, j) => (j === i ? { ...s, done: !s.done } : s));
    const progress = Math.round((next.filter((s) => s.done).length / next.length) * 100);
    try { await patch(`/k/goals/${g.id}`, { steps: next.map((s) => `[${s.done ? 'x' : ' '}] ${s.text}`).join('\n'), progress }); reload(); if (progress === 100) toast('All steps done 🎉 Mark the goal as done?'); }
    catch (e: any) { toast(e.message, true); }
  };
  const left = daysUntil(g.target_date);
  return (
    <div className="card goal" style={g.status !== 'active' ? { opacity: .65 } : undefined}>
      <div className="goal-top">
        <Ring value={g.progress} />
        <div style={{ flex: 1, minWidth: 0, cursor: 'pointer' }} onClick={() => open(g)}>
          <b>{g.title}</b>
          <div className="muted small">{optionLabel('goals', 'area', g.area)}{g.target_date && <> · by {niceDate(g.target_date, true)}{g.status === 'active' && left !== null && <span className={left < 0 ? 'due-late' : left < 30 ? 'due-soon' : ''}> ({left < 0 ? `${-left} days past` : `${left} days left`})</span>}</>}</div>
        </div>
        {g.status !== 'active' && <Pill kind="goals" field="status" value={g.status} />}
        <button className="icon-btn" onClick={() => open(g)} aria-label="Edit">✏️</button>
      </div>
      <div className="bar"><span style={{ width: `${g.progress || 0}%` }} /></div>
      {g.why && <p className="small muted" style={{ margin: 0 }}>{g.why}</p>}
      {steps.length > 0 && <ul className="steps">{steps.map((s, i) => <li key={i} className={s.done ? 'done' : ''}><input type="checkbox" checked={s.done} onChange={() => toggle(i)} /><span>{s.text}</span></li>)}</ul>}
    </div>
  );
}

export default function Goals() {
  return <ListPage kind="goals" view={(rows, open, reload) => <>
    {HORIZONS.map((h) => {
      const items = rows.filter((r) => r.horizon === h.value);
      return <section key={h.value}>
        <div className="horizon-title"><h2>{h.label}</h2><span className="muted small">{h.blurb}</span></div>
        {items.length === 0 ? <p className="muted small">No goals here yet.</p> : <div className="grid g2">{items.map((g) => <GoalCard key={g.id} g={g} open={open} reload={reload} />)}</div>}
      </section>;
    })}
  </>} />;
}
