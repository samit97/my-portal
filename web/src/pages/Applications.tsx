import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import ListPage from './ListPage';
import { APP_STATUSES, STATUS_STYLE } from '../kinds';
import { get, patch, post } from '../lib/api';
import { dueClass, niceDate, whenLabel } from '../lib/dates';
import { useLoad, useToast } from '../ui';

function Board({ rows, open, reload }: { rows: any[]; open: (r: any) => void; reload: () => void }) {
  const [over, setOver] = useState('');
  const toast = useToast();
  const move = async (id: string, status: string) => {
    const r = rows.find((x) => String(x.id) === id);
    if (!r || r.status === status) return;
    const body: any = { status };
    if (['applied', 'review'].includes(status) && ['planned', 'preparing'].includes(r.status) && !r.applied_on) body.applied_on = new Date().toISOString().slice(0, 10);
    try { await patch(`/k/applications/${id}`, body); toast(`Moved to ${APP_STATUSES.find((s) => s.value === status)?.label}`); reload(); } catch (e: any) { toast(e.message, true); }
  };
  return (
    <div className="board">
      {APP_STATUSES.map((s) => {
        const items = rows.filter((r) => r.status === s.value);
        return <div key={s.value} className={`col ${over === s.value ? 'drop' : ''}`}
          onDragOver={(e) => { e.preventDefault(); setOver(s.value); }} onDragLeave={() => setOver('')}
          onDrop={(e) => { e.preventDefault(); setOver(''); move(e.dataTransfer.getData('text/plain'), s.value); }}>
          <div className="col-head"><span className={`pill ${STATUS_STYLE[s.value]}`}>{s.label}</span><span className="n">{items.length}</span></div>
          {items.map((r) => <div key={r.id} className="kcard" draggable onDragStart={(e) => e.dataTransfer.setData('text/plain', String(r.id))} onClick={() => open(r)}>
            <span className="t">{r.position}</span>
            {(r.institute || r.country) && <span className="muted small">{[r.institute, r.country].filter(Boolean).join(', ')}</span>}
            {r.status_text && <span className="small"><b>{r.status_text}</b></span>}
            <span className="row small" style={{ gap: 8 }}>
              {r.deadline && <span className={['planned', 'preparing'].includes(r.status) ? dueClass(r.deadline) : 'muted'}>⏰ {['planned', 'preparing'].includes(r.status) ? whenLabel(r.deadline) : niceDate(r.deadline)}</span>}
              {!r.deadline && r.deadline_text && <span className="muted">⏰ {r.deadline_text}</span>}
              {r.applied_on && <span className="muted">📨 {niceDate(r.applied_on)}</span>}
              {r.link && <a href={r.link} target="_blank" rel="noreferrer noopener" onClick={(e) => e.stopPropagation()}>🔗</a>}
            </span>
            {r.next_step && <span className="small">➡ {r.next_step}</span>}
          </div>)}
        </div>;
      })}
    </div>
  );
}

function SheetLinks() {
  const { data: profile } = useLoad<any>(() => get('/settings/profile'));
  const { data: last, reload } = useLoad<any>(() => get('/applications/sync'));
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const sync = async () => {
    setBusy(true);
    try { const r = await post('/applications/sync'); toast(`Sheet synced: ${r.added} added, ${r.updated} updated.`); reload(); window.dispatchEvent(new Event('apps-synced')); }
    catch (e: any) { toast(e.message, true); } finally { setBusy(false); }
  };
  if (!profile) return null;
  return <>
    {profile.excel_link && <a className="btn ghost" href={profile.excel_link} target="_blank" rel="noreferrer noopener" title="Your own spreadsheet">📗 My Excel sheet</a>}
    {profile.sync_url && <button className="btn ghost" onClick={sync} disabled={busy} title={last ? `Last sync ${new Date(last.at).toLocaleString()}` : 'Pull rows from your published sheet'}>{busy ? 'Syncing…' : '🔄 Sync sheet'}</button>}
    {!profile.excel_link && !profile.sync_url && <Link className="btn ghost" to="/settings#sheet">📗 Link my Excel sheet</Link>}
  </>;
}

export default function Applications() {
  const [view, setView] = useState<'board' | 'table'>(() => (localStorage.getItem('apps.view') as any) || (window.innerWidth < 820 ? 'table' : 'board'));
  const [key, setKey] = useState(0);
  const choose = (v: 'board' | 'table') => { setView(v); localStorage.setItem('apps.view', v); };
  useEffect(() => { const f = () => setKey((k) => k + 1); window.addEventListener('apps-synced', f); return () => window.removeEventListener('apps-synced', f); }, []);
  return <ListPage key={key} kind="applications"
    headerExtra={<SheetLinks />}
    extraTools={<div className="seg"><button className={view === 'board' ? 'on' : ''} onClick={() => choose('board')}>▦ Board</button><button className={view === 'table' ? 'on' : ''} onClick={() => choose('table')}>☰ Table</button></div>}
    view={view === 'board' ? (rows, open, reload) => <Board rows={rows} open={open} reload={reload} /> : undefined} />;
}
