import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { NAV, KINDS } from './kinds';
import { get, post, PAGES } from './lib/api';
import { blankRecord, Modal, RecordModal } from './ui';
import { niceDate } from './lib/dates';

export const refreshBus = new EventTarget();
export const announceChange = () => refreshBus.dispatchEvent(new Event('changed'));

function Search() {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<any[] | null>(null);
  const [sel, setSel] = useState(0);
  const nav = useNavigate();
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === '/' && !/input|textarea|select/i.test((e.target as HTMLElement).tagName)) { e.preventDefault(); box.current?.focus(); } };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, []);
  useEffect(() => {
    if (q.trim().length < 2) { setHits(null); return; }
    const t = setTimeout(() => get(`/search?q=${encodeURIComponent(q.trim())}`).then((r) => { setHits(r); setSel(0); }).catch(() => setHits([])), 200);
    return () => clearTimeout(t);
  }, [q]);
  const go = (h: any) => {
    const path = h.kind === 'reports' ? `/report?m=${h.title}` : h.kind === 'notes' ? `/notes?d=${h.date}` : `${KINDS[h.kind].path}?open=${h.id}`;
    setQ(''); setHits(null); box.current?.blur(); nav(path);
  };
  return (
    <div className="search">
      <input ref={box} type="search" placeholder="Search everything…  ( / )" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search"
        onBlur={() => setTimeout(() => setHits(null), 150)}
        onKeyDown={(e) => {
          if (!hits?.length) return;
          if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(s + 1, hits.length - 1)); }
          if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(s - 1, 0)); }
          if (e.key === 'Enter') go(hits[sel]);
        }} />
      {hits && <div className="search-results">
        {hits.length === 0 && <div className="empty muted">Nothing found.</div>}
        {hits.map((h, i) => <a key={h.kind + h.id} href="#" className={i === sel ? 'sel' : ''} onMouseDown={(e) => { e.preventDefault(); go(h); }}>
          <span>{h.kind === 'reports' ? '🗓' : KINDS[h.kind].icon}</span><span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{h.title || '(untitled)'}</span>
          <span className="muted small">{h.date ? niceDate(h.date, true) : h.kind === 'reports' ? 'report' : KINDS[h.kind].single}</span></a>)}
      </div>}
    </div>
  );
}

const QUICK = ['notes', 'tasks', 'applications', 'progress', 'reading', 'meetings', 'papers', 'goals'];

export default function Layout({ name, onSignedOut }: { name: string; onSignedOut: () => void }) {
  const [open, setOpen] = useState(false);
  const [dark, setDark] = useState(document.documentElement.dataset.theme === 'dark');
  const [quick, setQuick] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);
  const [counts, setCounts] = useState<{ overdue: number; due: number }>({ overdue: 0, due: 0 });
  const loc = useLocation();
  const nav = useNavigate();

  useEffect(() => { setOpen(false); window.scrollTo(0, 0); }, [loc.pathname]);
  useEffect(() => {
    const load = () => get('/dashboard').then((d) => setCounts({ overdue: d.tasks.overdue + d.tasks.week, due: d.applications.due.filter((a: any) => a.deadline && (Date.parse(a.deadline) - Date.now()) / 864e5 <= 14).length })).catch(() => {});
    load(); refreshBus.addEventListener('changed', load);
    return () => refreshBus.removeEventListener('changed', load);
  }, []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key.toLowerCase() === 'n' && !e.metaKey && !e.ctrlKey && !/input|textarea|select/i.test((e.target as HTMLElement).tagName) && !document.querySelector('.modal')) { e.preventDefault(); setQuick(true); } };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, []);

  const toggleTheme = () => { const d = !dark; setDark(d); document.documentElement.dataset.theme = d ? 'dark' : 'light'; localStorage.setItem('theme', d ? 'dark' : 'light'); };
  const signOut = async () => { await post('/auth/logout').catch(() => {}); onSignedOut(); };

  const badge = (path: string) => path === '/tasks' ? counts.overdue : path === '/applications' ? counts.due : 0;

  return (
    <div className="app">
      {open && <div className="side-scrim" onClick={() => setOpen(false)} />}
      <aside className={`sidebar ${open ? 'open' : ''}`}>
        <NavLink to="/" className="brand"><img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" /><span>My Research Portal<small>{name}</small></span></NavLink>
        {NAV.map((n) => <NavLink key={n.path} to={n.path} end={n.path === '/'} className={({ isActive }) => `side-link ${isActive ? 'active' : ''}`}>
          <span className="ico">{n.icon}</span>{n.label}{badge(n.path) > 0 && <span className="count" title="Due within the next days">{badge(n.path)}</span>}
        </NavLink>)}
        <div className="side-foot">
          <NavLink to="/settings" className={({ isActive }) => `side-link ${isActive ? 'active' : ''}`}><span className="ico">⚙️</span>Settings & security</NavLink>
          <button className="side-link" style={{ background: 'none', border: 0, cursor: 'pointer', textAlign: 'left' }} onClick={signOut}><span className="ico">{PAGES ? '🔒' : '🚪'}</span>{PAGES ? 'Lock' : 'Sign out'}</button>
        </div>
      </aside>
      <div className="main">
        <header className="topbar">
          <button className="icon-btn menu-btn" onClick={() => setOpen(true)} aria-label="Menu">☰</button>
          <Search />
          <span className="spacer" />
          <button className="btn sm hide-phone" onClick={() => setQuick(true)} title="Quick add (N)">＋ Add <span className="kbd" style={{ color: 'inherit', borderColor: '#fff6' }}>N</span></button>
          <button className="icon-btn" onClick={toggleTheme} title={dark ? 'Light mode' : 'Dark mode'} aria-label="Toggle dark mode">{dark ? '☀️' : '🌙'}</button>
        </header>
        <Outlet />
      </div>
      <button className="fab" onClick={() => setQuick(true)} aria-label="Quick add">＋</button>
      {quick && <Modal title="Quick add" onClose={() => setQuick(false)}>
        <div className="grid g2" style={{ gap: 10 }}>
          {QUICK.map((k) => <button key={k} className="btn ghost" style={{ justifyContent: 'flex-start', padding: '14px 16px' }} onClick={() => { setQuick(false); if (k === 'notes') nav('/notes'); else setAdding(k); }}>
            <span style={{ fontSize: 20 }}>{KINDS[k].icon}</span> {k === 'notes' ? "Today's note" : `New ${KINDS[k].single}`}</button>)}
        </div>
      </Modal>}
      {adding && <RecordModal kind={adding} record={blankRecord(adding)} onClose={(changed) => { setAdding(null); if (changed) announceChange(); }} onSaved={() => announceChange()} />}
    </div>
  );
}
