import { lazy, Suspense, useEffect, useState } from 'react';
import { get, patch, post, put, del, PAGES } from '../lib/api';
const GitHubSync = lazy(() => import('../local/PagesSettings').then((m) => ({ default: m.GitHubSync })));
const LockCard = lazy(() => import('../local/PagesSettings').then((m) => ({ default: m.LockCard })));
import { PasswordInput, useLoad, useToast } from '../ui';
import { download } from '../lib/xlsx';

function Profile() {
  const { data: me } = useLoad<any>(() => get('/auth/me'));
  const { data: prof } = useLoad<any>(() => get('/settings/profile'));
  const [f, setF] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  useEffect(() => { if (me && prof) setF({ name: me.name, email: me.email, ...prof }); }, [me, prof]);
  if (!f) return <div className="card"><p className="muted">Loading…</p></div>;
  const set = (k: string, v: string) => setF({ ...f, [k]: v });
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true);
    try {
      await patch('/auth/me', { name: f.name, email: f.email });
      const { name: _n, email: _e, ...rest } = f;
      await put('/settings/profile', rest);
      toast('Saved.');
    } catch (e: any) { toast(e.message, true); } finally { setBusy(false); }
  };
  return (
    <form className="card stack" onSubmit={save} id="profile">
      <div className="card-head" style={{ margin: 0 }}><h2>👤 Profile</h2></div>
      <div className="form-grid">
        <label>Name<input value={f.name} onChange={(e) => set('name', e.target.value)} required /></label>
        <label>{PAGES ? 'E-mail' : 'E-mail (sign-in)'}<input type="email" value={f.email ?? ''} onChange={(e) => set('email', e.target.value)} required={!PAGES} /></label>
        <label>Position<input value={f.title ?? ''} placeholder="Postdoctoral Researcher" onChange={(e) => set('title', e.target.value)} /></label>
        <label>Institute<input value={f.affiliation ?? ''} placeholder="e.g. IIT Indore" onChange={(e) => set('affiliation', e.target.value)} /></label>
        <label>ORCID iD<span className="help">Used by My papers › Import from ORCID.</span><input value={f.orcid ?? ''} placeholder="0000-0002-1825-0097" onChange={(e) => set('orcid', e.target.value)} /></label>
        <label>Website<input value={f.website ?? ''} placeholder="https://" onChange={(e) => set('website', e.target.value)} /></label>
        <label className="wide">Research interests<input value={f.interests ?? ''} onChange={(e) => set('interests', e.target.value)} /></label>
        <label className="wide">Motto on the Home page (optional)<input value={f.motto ?? ''} placeholder="Small steps every day." onChange={(e) => set('motto', e.target.value)} /></label>
      </div>
      <h3 id="sheet" style={{ marginTop: 8 }}>📗 My applications spreadsheet</h3>
      <div className="form-grid">
        <label className="wide">Link to my own Excel / Google Sheet<span className="help">Shows a “📗 My Excel sheet” button on Applications (OneDrive, SharePoint, Google Sheets…). Only you can open it, with your own sign-in.</span>
          <input value={f.excel_link ?? ''} placeholder="https://…" onChange={(e) => set('excel_link', e.target.value)} /></label>
        <label className="wide">Automatic sync: published CSV link (optional)<span className="help">In Google Sheets: File › Share › Publish to web › your sheet › “Comma-separated values (.csv)” › Publish, and paste the link. The portal then pulls new and changed rows once a day{PAGES ? ' (when you open it)' : ''}, or when you press 🔄 Sync sheet. Rows are matched by Position + Institute. Note: anyone with a published link can read it.</span>
          <input value={f.sync_url ?? ''} placeholder="https://docs.google.com/spreadsheets/d/e/…/pub?output=csv" onChange={(e) => set('sync_url', e.target.value)} /></label>
        <label>Daily automatic sync<select value={f.auto_sync || 'on'} onChange={(e) => set('auto_sync', e.target.value)}><option value="on">On</option><option value="off">Off (only when I press Sync)</option></select></label>
      </div>
      <div><button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Save profile'}</button></div>
    </form>
  );
}

function Password() {
  const [f, setF] = useState({ current: '', next: '', again: '' });
  const [err, setErr] = useState('');
  const toast = useToast();
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setErr('');
    if (f.next !== f.again) return setErr('The new passwords are not the same.');
    try { await post('/auth/password', { current: f.current, next: f.next }); setF({ current: '', next: '', again: '' }); toast(PAGES ? 'Passphrase changed. Use the new one on your other devices too.' : 'Password changed. Other devices were signed out.'); }
    catch (e: any) { setErr(e.message); }
  };
  return (
    <form className="card stack" onSubmit={save}>
      <div className="card-head" style={{ margin: 0 }}><h2>🔑 {PAGES ? 'Passphrase' : 'Password'}</h2></div>
      {PAGES && <p className="muted small" style={{ margin: 0 }}>Your data is encrypted with this passphrase. If sync is on, your other devices need “☁ Open my data from GitHub” with the new passphrase afterwards.</p>}
      <label>Current {PAGES ? 'passphrase' : 'password'}<PasswordInput value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} autoComplete="current-password" required /></label>
      <label>New {PAGES ? 'passphrase' : 'password'} <span className="help">At least 10 characters.</span><PasswordInput value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} autoComplete="new-password" required minLength={10} /></label>
      <label>New {PAGES ? 'passphrase' : 'password'} again<PasswordInput value={f.again} onChange={(e) => setF({ ...f, again: e.target.value })} autoComplete="new-password" required /></label>
      {err && <p className="error" style={{ margin: 0 }}>{err}</p>}
      <div><button className="btn">Change {PAGES ? 'passphrase' : 'password'}</button></div>
    </form>
  );
}

function TwoStep() {
  const { data: me, reload } = useLoad<any>(() => get('/auth/me'));
  const [stage, setStage] = useState<'' | 'pw' | 'scan' | 'codes' | 'off' | 'regen'>('');
  const [pw, setPw] = useState('');
  const [code, setCode] = useState('');
  const [setup, setSetup] = useState<any>(null);
  const [codes, setCodes] = useState<string[]>([]);
  const [err, setErr] = useState('');
  const toast = useToast();
  const run = async (fn: () => Promise<void>) => { setErr(''); try { await fn(); } catch (e: any) { setErr(e.message); } };
  if (!me) return null;
  return (
    <div className="card stack">
      <div className="card-head" style={{ margin: 0 }}><h2>🔐 2-step sign-in</h2><span className="spacer" />{me.totpOn ? <span className="pill st-green">On</span> : <span className="pill st-grey">Off</span>}</div>
      <p className="muted small" style={{ margin: 0 }}>Optional. After your password, the portal also asks for a 6-digit code from an authenticator app on your phone (Google Authenticator, Microsoft Authenticator, Authy…). Then a stolen password alone is not enough.</p>
      {me.totpOn && stage === '' && <><p className="small" style={{ margin: 0 }}>Backup codes left: <b>{me.backupCodesLeft}</b> of 10.</p>
        <div className="row"><button className="btn ghost sm" onClick={() => setStage('regen')}>New backup codes</button><button className="btn ghost sm" onClick={() => setStage('off')}>Turn off</button></div></>}
      {!me.totpOn && stage === '' && <div><button className="btn" onClick={() => setStage('pw')}>Turn on 2-step sign-in</button></div>}
      {stage === 'pw' && <form className="stack" onSubmit={(e) => { e.preventDefault(); run(async () => { setSetup(await post('/auth/2fa/start', { password: pw })); setPw(''); setStage('scan'); }); }}>
        <label>Your password<PasswordInput value={pw} onChange={(e) => setPw(e.target.value)} required autoFocus /></label>
        <div className="row"><button className="btn">Next</button><button type="button" className="btn ghost" onClick={() => setStage('')}>Cancel</button></div></form>}
      {stage === 'scan' && setup && <form className="stack" onSubmit={(e) => { e.preventDefault(); run(async () => { const r = await post('/auth/2fa/enable', { code }); setCodes(r.backupCodes); setCode(''); setStage('codes'); reload(); }); }}>
        <p className="small" style={{ margin: 0 }}>1. In your authenticator app, add an account and scan this QR code:</p>
        <img src={setup.qr} alt="QR code for the authenticator app" width={200} height={200} style={{ background: '#fff', padding: 6, borderRadius: 10 }} />
        <p className="small muted" style={{ margin: 0 }}>Can’t scan? Type this key instead: <code>{setup.secret}</code></p>
        <label>2. Type the 6-digit code the app shows<input className="code-input" value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" required /></label>
        <div className="row"><button className="btn">Turn on</button><button type="button" className="btn ghost" onClick={() => setStage('')}>Cancel</button></div></form>}
      {stage === 'codes' && <div className="stack">
        <div className="notice warn">Save these 10 backup codes somewhere safe (print them or keep them in your password manager). Each works once if you lose your phone. They are shown only now.</div>
        <div className="codes">{codes.map((c) => <span key={c}>{c}</span>)}</div>
        <div className="row"><button className="btn ghost sm" onClick={() => download(new Blob([`My Research Portal backup codes (${new Date().toISOString().slice(0, 10)})\n\n${codes.join('\n')}\n`], { type: 'text/plain' }), 'portal-backup-codes.txt')}>⬇ Download</button>
          <button className="btn sm" onClick={() => { setStage(''); setCodes([]); toast('2-step sign-in is on.'); }}>I saved them</button></div></div>}
      {stage === 'off' && <form className="stack" onSubmit={(e) => { e.preventDefault(); run(async () => { await post('/auth/2fa/disable', { password: pw }); setPw(''); setStage(''); reload(); toast('2-step sign-in is off.'); }); }}>
        <label>Your password<PasswordInput value={pw} onChange={(e) => setPw(e.target.value)} required autoFocus /></label>
        <div className="row"><button className="btn danger">Turn off</button><button type="button" className="btn ghost" onClick={() => setStage('')}>Cancel</button></div></form>}
      {stage === 'regen' && <form className="stack" onSubmit={(e) => { e.preventDefault(); run(async () => { const r = await post('/auth/2fa/backup-codes', { code }); setCodes(r.backupCodes); setCode(''); setStage('codes'); reload(); }); }}>
        <label>Code from your authenticator app<input className="code-input" value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" required autoFocus /></label>
        <div className="row"><button className="btn">Make new codes</button><button type="button" className="btn ghost" onClick={() => setStage('')}>Cancel</button></div></form>}
      {err && <p className="error" style={{ margin: 0 }}>{err}</p>}
    </div>
  );
}

const device = (ua: string) => {
  const os = /iPhone|iPad/.test(ua) ? 'iPhone/iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'Device';
  const br = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'browser';
  return `${br} on ${os}`;
};

function Sessions() {
  const { data, reload } = useLoad<any[]>(() => get('/auth/sessions'));
  const { data: log } = useLoad<any[]>(() => get('/auth/activity'));
  const toast = useToast();
  return (
    <div className="card stack">
      <div className="card-head" style={{ margin: 0 }}><h2>💻 Signed in on</h2><span className="spacer" /><button className="btn ghost sm" onClick={async () => { await post('/auth/sessions/others'); toast('Signed out everywhere else.'); reload(); }}>Sign out all others</button></div>
      <ul className="mini">{(data ?? []).map((s) => <li key={s.id}><span className="kind-dot">{/Mobile|iPhone|Android/.test(s.user_agent) ? '📱' : '💻'}</span>
        <span className="grow">{device(s.user_agent || '')}{s.current && <b className="ok-text"> · this device</b>}<span className="muted small" style={{ display: 'block' }}>last used {new Date(s.last_seen + 'Z').toLocaleString()} · {s.ip}{s.remember ? '' : ' · until the browser closes'}</span></span>
        {!s.current && <button className="link-btn danger" onClick={async () => { await del(`/auth/sessions/${s.id}`); reload(); }}>Sign out</button>}</li>)}</ul>
      <details><summary className="small" style={{ cursor: 'pointer' }}>Recent sign-in activity</summary>
        <ul className="mini">{(log ?? []).slice(0, 20).map((l, i) => <li key={i} className="small"><span className="grow">{l.event.replace(/[._]/g, ' ')}{l.detail && <span className="muted"> · {l.event.startsWith('login.ok') ? device(l.detail) : l.detail}</span>}</span><span className="muted">{new Date(l.at + 'Z').toLocaleString()} · {l.ip}</span></li>)}</ul></details>
    </div>
  );
}

function Backup() {
  const toast = useToast();
  const restore = async (file: File) => {
    if (!window.confirm('Restore this backup? Everything in the portal now will be REPLACED by the backup.')) return;
    try { const data = JSON.parse(await file.text()); const r = await post('/restore', data); toast(`Restored ${r.restored} entries.`); setTimeout(() => location.reload(), 800); }
    catch (e: any) { toast(e.message || 'Not a valid backup file.', true); }
  };
  return (
    <div className="card stack">
      <div className="card-head" style={{ margin: 0 }}><h2>💾 Backup</h2></div>
      <p className="muted small" style={{ margin: 0 }}>{PAGES
        ? 'Download everything (notes, lists, reports, settings) as one file. Do this now and then: if this browser’s data is cleared and sync is off, the file is your only copy. Note: this file is NOT encrypted, so keep it private.'
        : 'Download everything (notes, lists, reports, settings) as one file. The server also keeps nightly backups (see the deployment guide). Your password and 2-step keys are never in this file.'}</p>
      <div className="row">
        {PAGES
          ? <button className="btn" onClick={async () => download(new Blob([JSON.stringify(await get('/backup'), null, 1)], { type: 'application/json' }), `my-portal-backup-${new Date().toISOString().slice(0, 10)}.json`)}>⬇ Download backup</button>
          : <a className="btn" href="/api/backup" download>⬇ Download backup</a>}
        <label className="btn ghost" style={{ cursor: 'pointer' }}><input type="file" accept=".json,application/json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) restore(f); e.target.value = ''; }} />⬆ Restore from file</label>
      </div>
    </div>
  );
}

export default function Settings() {
  return (
    <div className="page">
      <div className="page-head"><div><h1>⚙️ Settings & security</h1><p>Your profile, your spreadsheet link, and how you sign in.</p></div></div>
      <div className="grid g2" style={{ alignItems: 'start' }}>
        <div className="stack"><Profile /><Backup /></div>
        {PAGES
          ? <div className="stack"><Suspense fallback={null}><GitHubSync /></Suspense><Password /><Suspense fallback={null}><LockCard /></Suspense></div>
          : <div className="stack"><TwoStep /><Password /><Sessions /></div>}
      </div>
    </div>
  );
}
