/** GitHub Pages edition: the lock screen. Your data is encrypted in this browser with your passphrase. */
import { useEffect, useState } from 'react';
import { PasswordInput } from '../ui';
import * as vault from './vault';
import * as sync from './sync';

type Step = 'create' | 'unlock' | 'restore';

export default function LocalLogin({ hasData, onDone }: { hasData: boolean; onDone: () => void }) {
  const [step, setStep] = useState<Step>(hasData ? 'unlock' : 'create');
  const [f, setF] = useState({ name: '', email: '', pass: '', pass2: '', remember: true, repo: '', token: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k: string, v: unknown) => setF((x) => ({ ...x, [k]: v }));
  useEffect(() => { setErr(''); }, [step]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(''); setBusy(true);
    try {
      if (step === 'create') {
        if (f.pass.length < 10) throw new Error('Use a passphrase of at least 10 characters.');
        if (f.pass !== f.pass2) throw new Error('The two passphrases are not the same.');
        await vault.create(f.name.trim(), f.email.trim(), f.pass, f.remember);
      } else if (step === 'unlock') {
        await vault.unlock(f.pass, f.remember);
        if (sync.getSync()?.auto) sync.syncNow().catch(() => {});
      } else {
        if (hasData && !window.confirm('This replaces the portal saved in THIS browser with the copy on GitHub. Continue?')) return;
        await sync.restoreFromGitHub(f.repo, f.token, f.pass, f.remember);
      }
      onDone();
    } catch (e: any) { setErr(e.message || 'Something went wrong.'); } finally { setBusy(false); }
  };
  const startAgain = async () => {
    if (!window.confirm('Delete the portal saved in THIS browser?\n\nOnly do this if you forgot the passphrase. Without the passphrase nobody (not even you) can open the old data. A copy on GitHub, if you set up sync, is not touched.')) return;
    if (window.prompt('Type DELETE to confirm') !== 'DELETE') return;
    await vault.wipe(); location.reload();
  };

  return (
    <div className="auth-page">
      <form className="auth-card" onSubmit={submit}>
        <div className="brand" style={{ color: 'var(--text)' }}><img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" /><span>My Research Portal<small>Private · only for me</small></span></div>
        {step === 'create' && <>
          <h1>Set up your portal</h1>
          <p className="muted small" style={{ margin: 0 }}>Everything you write is <b>encrypted inside this browser</b> with your passphrase. Nothing is sent to this website. There is no “forgot passphrase”, so keep it somewhere safe.</p>
          <label>Your name<input value={f.name} onChange={(e) => set('name', e.target.value)} autoComplete="name" required /></label>
          <label>E-mail <span className="help">Optional, only shown in your profile.</span><input type="email" value={f.email} onChange={(e) => set('email', e.target.value)} autoComplete="email" /></label>
          <label>Passphrase <span className="help">At least 10 characters. A short sentence works well.</span><PasswordInput value={f.pass} onChange={(e) => set('pass', e.target.value)} autoComplete="new-password" required minLength={10} /></label>
          <label>Passphrase again<PasswordInput value={f.pass2} onChange={(e) => set('pass2', e.target.value)} autoComplete="new-password" required /></label>
        </>}
        {step === 'unlock' && <>
          <h1>Welcome back 👋</h1>
          <p className="muted small" style={{ margin: 0 }}>Type your passphrase to open your portal on this device.</p>
          <label>Passphrase<PasswordInput value={f.pass} onChange={(e) => set('pass', e.target.value)} autoComplete="current-password" autoFocus required /></label>
        </>}
        {step === 'restore' && <>
          <h1>Open from GitHub</h1>
          <p className="muted small" style={{ margin: 0 }}>On a new phone or computer: bring in the encrypted copy from your <b>private</b> data repository (Settings › Sync on your first device sets it up).</p>
          <label>Private data repository<input value={f.repo} onChange={(e) => set('repo', e.target.value)} placeholder="yourname/my-portal-data" autoComplete="off" required /></label>
          <label>GitHub token <span className="help">Fine-grained token with Contents: Read and write on that repository only.</span><PasswordInput value={f.token} onChange={(e) => set('token', e.target.value)} autoComplete="off" required /></label>
          <label>Passphrase<PasswordInput value={f.pass} onChange={(e) => set('pass', e.target.value)} autoComplete="current-password" required /></label>
        </>}
        <label className="check"><input type="checkbox" checked={f.remember} onChange={(e) => set('remember', e.target.checked)} /> Keep it open on this device (30 days)</label>
        {err && <p className="error" style={{ margin: 0 }}>{err}</p>}
        <button className="btn block" disabled={busy}>{busy ? 'Please wait…' : step === 'create' ? 'Create my portal' : step === 'unlock' ? 'Open' : 'Bring in my data'}</button>
        <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
          {step !== 'restore' && <button type="button" className="link-btn" onClick={() => setStep('restore')}>☁ Open my data from GitHub</button>}
          {step === 'restore' && <button type="button" className="link-btn" onClick={() => setStep(hasData ? 'unlock' : 'create')}>← Back</button>}
          {step === 'unlock' && <button type="button" className="link-btn danger" onClick={startAgain}>Forgot passphrase?</button>}
        </div>
      </form>
    </div>
  );
}
