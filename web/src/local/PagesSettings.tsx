/** GitHub Pages edition: sync with a private GitHub repository, and locking. */
import { useEffect, useState } from 'react';
import { PasswordInput, useToast } from '../ui';
import * as sync from './sync';
import * as vault from './vault';

const ago = (iso?: string) => {
  if (!iso) return 'never';
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(iso).toLocaleString();
};

export function GitHubSync() {
  const toast = useToast();
  const [cfg, setCfg] = useState(sync.getSync());
  const [f, setF] = useState({ repo: '', token: '' });
  const [busy, setBusy] = useState(false);
  const [, tick] = useState(0);
  useEffect(() => {
    const on = () => setCfg(sync.getSync());
    window.addEventListener('portal-synced', on);
    const t = window.setInterval(() => tick((n) => n + 1), 30_000);
    return () => { window.removeEventListener('portal-synced', on); window.clearInterval(t); };
  }, []);
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try { await fn(); toast(ok); } catch (e: any) { toast(e.message, true); } finally { setBusy(false); setCfg(sync.getSync()); }
  };
  return (
    <div className="card stack" id="sync">
      <div className="card-head" style={{ margin: 0 }}><h2>☁ Sync between my devices</h2></div>
      {!cfg && <>
        <p className="muted small" style={{ margin: 0 }}>Optional. Keeps an <b>encrypted</b> copy in a <b>private</b> GitHub repository, so your phone and computer see the same data and you have an off-browser backup. GitHub only stores scrambled text; your passphrase never leaves this device.</p>
        <form className="stack" onSubmit={(e) => { e.preventDefault(); run(() => sync.connect(f.repo, f.token), 'Sync is on. Your data is saved to GitHub.'); }}>
          <label>Private data repository<span className="help">Create an empty PRIVATE repository first, e.g. my-portal-data.</span><input value={f.repo} onChange={(e) => setF({ ...f, repo: e.target.value })} placeholder="yourname/my-portal-data" autoComplete="off" required /></label>
          <label>GitHub token<span className="help">GitHub › Settings › Developer settings › Fine-grained tokens: “Only select repositories” = the data repository, Permissions › Contents = Read and write. Kept only inside your encrypted data on this device.</span><PasswordInput value={f.token} onChange={(e) => setF({ ...f, token: e.target.value })} autoComplete="off" required /></label>
          <div><button className="btn" disabled={busy}>{busy ? 'Connecting…' : 'Turn on sync'}</button></div>
        </form>
      </>}
      {cfg && <>
        <p className="small" style={{ margin: 0 }}>Repository <b>{cfg.repo}</b> · file <code>{cfg.path}</code><br />Last sync: <b>{ago(cfg.last_at)}</b></p>
        {cfg.last_error && <div className="notice warn">⚠️ {cfg.last_error}</div>}
        <label className="check"><input type="checkbox" checked={cfg.auto} onChange={(e) => { sync.setAuto(e.target.checked); setCfg(sync.getSync()); }} /> Sync automatically (after changes, and every 10 minutes)</label>
        <div className="row">
          <button className="btn" disabled={busy} onClick={() => run(sync.syncNow, 'Synced.')}>{busy ? 'Syncing…' : '🔄 Sync now'}</button>
          <button className="btn ghost" disabled={busy} onClick={() => { if (window.confirm('Stop syncing on this device? The copy on GitHub stays.')) { sync.disconnect(); setCfg(null); } }}>Turn off</button>
        </div>
        <p className="muted tiny" style={{ margin: 0 }}>On another device: open this site, choose “☁ Open my data from GitHub”, and type the same repository, a token and your passphrase.</p>
      </>}
    </div>
  );
}

export function LockCard({ onLocked }: { onLocked?: () => void }) {
  return (
    <div className="card stack">
      <div className="card-head" style={{ margin: 0 }}><h2>🔒 Lock</h2></div>
      <p className="muted small" style={{ margin: 0 }}>Closes the portal on this device and forgets “keep it open”. Your data stays saved (encrypted) in this browser; the passphrase opens it again.</p>
      <div><button className="btn ghost" onClick={async () => { await vault.lock(); onLocked ? onLocked() : location.reload(); }}>Lock now</button></div>
    </div>
  );
}
