import { useEffect, useState } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { lazy, Suspense } from 'react';
import { get, setSignedOutHandler, PAGES } from './lib/api';
const LocalLogin = lazy(() => import('./local/LocalLogin'));
import Login from './pages/Login';
import Layout from './Layout';
import Home from './pages/Home';
import Notes from './pages/Notes';
import ListPage from './pages/ListPage';
import Applications from './pages/Applications';
import Goals from './pages/Goals';
import Report from './pages/Report';
import Settings from './pages/Settings';
import Papers from './pages/Papers';

type Status = { setup: boolean; signedIn: boolean; waitingFor2fa: boolean; name?: string };

export default function App() {
  const [status, setStatus] = useState<Status | null>(null);
  const [err, setErr] = useState('');
  const check = () => get<Status>('/auth/status').then(setStatus).catch((e) => setErr(e.message));
  useEffect(() => { check(); setSignedOutHandler(() => setStatus((s) => (s ? { ...s, signedIn: false } : s))); }, []);

  if (!status) return <div className="auth-page"><div className="auth-card">{err ? <p className="error">{err} <button className="link-btn" onClick={check}>Try again</button></p> : <p className="muted">Loading…</p>}</div></div>;
  if (!status.signedIn) return PAGES ? <Suspense fallback={null}><LocalLogin hasData={!status.setup} onDone={check} /></Suspense> : <Login status={status} onDone={check} />;
  return (
    <Routes>
      <Route element={<Layout name={status.name ?? ''} onSignedOut={check} />}>
        <Route index element={<Home />} />
        <Route path="notes" element={<Notes />} />
        <Route path="tasks" element={<ListPage kind="tasks" />} />
        <Route path="applications" element={<Applications />} />
        <Route path="progress" element={<ListPage kind="progress" />} />
        <Route path="reading" element={<ListPage kind="reading" />} />
        <Route path="meetings" element={<ListPage kind="meetings" />} />
        <Route path="papers" element={<Papers />} />
        <Route path="goals" element={<Goals />} />
        <Route path="report" element={<Report />} />
        <Route path="settings" element={<Settings />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
