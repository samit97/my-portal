import { useState } from 'react';
import { post } from '../lib/api';
import { PasswordInput } from '../ui';

export default function Login({ status, onDone }: { status: { setup: boolean; waitingFor2fa: boolean }; onDone: () => void }) {
  const [step, setStep] = useState<'setup' | 'login' | 'code'>(status.setup ? 'setup' : status.waitingFor2fa ? 'code' : 'login');
  const [f, setF] = useState({ code: '', name: '', email: '', password: '', password2: '', remember: true, otp: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k: string, v: unknown) => setF((x) => ({ ...x, [k]: v }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(''); setBusy(true);
    try {
      if (step === 'setup') {
        if (f.password !== f.password2) throw new Error('The two passwords are not the same.');
        await post('/auth/setup', { code: f.code, name: f.name, email: f.email, password: f.password });
        onDone();
      } else if (step === 'login') {
        const r = await post<{ needs2fa?: boolean }>('/auth/login', { email: f.email, password: f.password, remember: f.remember });
        if (r.needs2fa) { setStep('code'); set('password', ''); } else onDone();
      } else {
        await post('/auth/login/2fa', { code: f.otp });
        onDone();
      }
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };

  return (
    <div className="auth-page">
      <form className="auth-card" onSubmit={submit}>
        <div className="brand" style={{ color: 'var(--text)' }}><img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" /><span>My Research Portal<small>Private · only for me</small></span></div>
        {step === 'setup' && <>
          <h1>Create your account</h1>
          <p className="muted small" style={{ margin: 0 }}>This portal has exactly one account: yours. Type the set-up code from the server log (the deployment guide shows how to find it).</p>
          <label>Set-up code<input value={f.code} onChange={(e) => set('code', e.target.value)} placeholder="XXXX-XXXX-XXXX" autoComplete="off" required /></label>
          <label>Your name<input value={f.name} onChange={(e) => set('name', e.target.value)} autoComplete="name" required /></label>
          <label>E-mail (your sign-in name)<input type="email" value={f.email} onChange={(e) => set('email', e.target.value)} autoComplete="username" required /></label>
          <label>Password <span className="help">At least 10 characters. A short sentence works well.</span><PasswordInput value={f.password} onChange={(e) => set('password', e.target.value)} autoComplete="new-password" required minLength={10} /></label>
          <label>Password again<PasswordInput value={f.password2} onChange={(e) => set('password2', e.target.value)} autoComplete="new-password" required /></label>
        </>}
        {step === 'login' && <>
          <h1>Welcome back 👋</h1>
          <label>E-mail<input type="email" value={f.email} onChange={(e) => set('email', e.target.value)} autoComplete="username" autoFocus required /></label>
          <label>Password<PasswordInput value={f.password} onChange={(e) => set('password', e.target.value)} autoComplete="current-password" required /></label>
          <label className="check"><input type="checkbox" checked={f.remember} onChange={(e) => set('remember', e.target.checked)} /> Keep me signed in on this device (30 days)</label>
        </>}
        {step === 'code' && <>
          <h1>🔐 2-step sign-in</h1>
          <p className="muted small" style={{ margin: 0 }}>Type the 6-digit code from your authenticator app. Lost your phone? Type one of your backup codes instead.</p>
          <input className="code-input" value={f.otp} onChange={(e) => set('otp', e.target.value)} inputMode="numeric" autoComplete="one-time-code" autoFocus placeholder="123456" required />
        </>}
        {err && <p className="error" style={{ margin: 0 }}>{err}</p>}
        <button className="btn block" disabled={busy}>{busy ? 'Please wait…' : step === 'setup' ? 'Create account' : step === 'login' ? 'Sign in' : 'Verify'}</button>
        {step === 'code' && <button type="button" className="link-btn" onClick={() => { setStep('login'); setErr(''); }}>← Back</button>}
        {step === 'login' && <p className="muted tiny" style={{ margin: 0 }}>Forgot your password? Reset it on the server: see “Forgot password” in the deployment guide.</p>}
      </form>
    </div>
  );
}
