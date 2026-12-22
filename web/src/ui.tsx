import { createContext, ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { KINDS, FieldUI, STATUS_STYLE, optionLabel } from './kinds';
import { post, patch, del } from './lib/api';
import { todayStr } from './lib/dates';

// ---------------------------------------------------------------- toasts
const ToastCtx = createContext<(msg: string, err?: boolean) => void>(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [t, setT] = useState<{ msg: string; err: boolean } | null>(null);
  const timer = useRef<number>();
  const show = useCallback((msg: string, err = false) => {
    setT({ msg, err }); window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setT(null), err ? 6000 : 2600);
  }, []);
  return <ToastCtx.Provider value={show}>{children}{t && <div className={`toast ${t.err ? 'err' : ''}`} role="status">{t.msg}</div>}</ToastCtx.Provider>;
}

// ---------------------------------------------------------------- data loading
export function useLoad<T>(load: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    setError('');
    load().then((d) => live && setData(d)).catch((e) => live && setError(e.message));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  return { data, error, reload: () => setTick((x) => x + 1), setData };
}

// ---------------------------------------------------------------- bits
export const Pill = ({ kind, field, value }: { kind: string; field: string; value: unknown }) =>
  value === null || value === undefined || value === '' ? null : <span className={`pill ${STATUS_STYLE[String(value)] ?? ''}`}>{optionLabel(kind, field, value)}</span>;

export function Ring({ value }: { value: number }) {
  return <span className="ring" style={{ ['--p' as any]: Math.max(0, Math.min(100, value || 0)) }}>{Math.round(value || 0)}%</span>;
}

export function Empty({ icon, text, children }: { icon: string; text: string; children?: ReactNode }) {
  return <div className="empty-state"><span className="big">{icon}</span>{text}{children && <div style={{ marginTop: 10 }}>{children}</div>}</div>;
}

export function Modal({ title, onClose, children, foot, wide }: { title: ReactNode; onClose: () => void; children: ReactNode; foot?: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', k); document.body.style.overflow = ''; };
  }, [onClose]);
  return (
    <div className="modal-back" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" role="dialog" aria-modal="true" style={wide ? { width: 'min(900px, 100%)' } : undefined}>
        <div className="modal-head"><h2 style={{ flex: 1 }}>{title}</h2><button className="icon-btn" onClick={onClose} aria-label="Close">✕</button></div>
        <div className="modal-body">{children}</div>
        {foot && <div className="modal-foot">{foot}</div>}
      </div>
    </div>
  );
}

export function PasswordInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  const [show, setShow] = useState(false);
  return <div className="pw-wrap"><input {...props} type={show ? 'text' : 'password'} /><button type="button" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'}>{show ? '🙈' : '👁'}</button></div>;
}

// ---------------------------------------------------------------- the add / edit form for any list
function Field({ f, value, onChange }: { f: FieldUI; value: any; onChange: (v: any) => void }) {
  const common = { id: `f-${f.name}`, placeholder: f.placeholder, required: f.required };
  let input: ReactNode;
  switch (f.type) {
    case 'long': input = <textarea {...common} rows={f.name === 'body' || f.name === 'notes' ? 6 : 4} value={value ?? ''} onChange={(e) => onChange(e.target.value)} />; break;
    case 'date': input = <input {...common} type="date" min="1900-01-01" max="2199-12-31" value={value ?? ''} onChange={(e) => onChange(e.target.value)} />; break;
    case 'month': input = <input {...common} type="month" value={value ?? ''} onChange={(e) => onChange(e.target.value)} />; break;
    case 'int':
      if (f.name === 'progress') input = <div className="row"><input type="range" min={0} max={100} step={5} value={value ?? 0} onChange={(e) => onChange(Number(e.target.value))} style={{ flex: 1, padding: 0 }} /><b style={{ width: 44 }}>{value ?? 0}%</b></div>;
      else input = <input {...common} type="number" inputMode="numeric" value={value ?? ''} onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))} />;
      break;
    case 'url': input = <input {...common} type="url" inputMode="url" placeholder={f.placeholder ?? 'https://'} value={value ?? ''} onChange={(e) => onChange(e.target.value)} />; break;
    case 'choice': input = <select {...common} value={value === null || value === undefined ? '' : String(value)} onChange={(e) => onChange(e.target.value)}>{f.options!.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>; break;
    case 'bool': return <label className="check"><input type="checkbox" checked={!!value} onChange={(e) => onChange(e.target.checked)} /> {f.label}</label>;
    default: input = <input {...common} value={value ?? ''} onChange={(e) => onChange(e.target.value)} />;
  }
  return <label className={f.wide || f.type === 'long' ? 'wide' : ''} htmlFor={common.id}>{f.label}{f.help && <span className="help">{f.help}</span>}{input}</label>;
}

export function blankRecord(kind: string, preset: Record<string, unknown> = {}) {
  const r: Record<string, unknown> = {};
  for (const f of KINDS[kind].fields) {
    if (f.default !== undefined) r[f.name] = f.default;
    if (f.type === 'date' && (f.name === 'date')) r[f.name] = todayStr();
  }
  return { ...r, ...preset };
}

/**
 * Opens a record (or a new one when `record.id` is missing). No Save button: every change is saved by itself
 * 0.7 s after you stop typing (a new record as soon as its required fields are filled in), with a status line.
 * Close, ✕, Esc and clicking outside all save anything still waiting first.
 * onSaved runs after each save (to refresh lists); onClose(changed) when the pop-up closes.
 */
type SaveState = '' | 'editing' | 'saving' | 'saved' | 'waiting' | 'baddate' | 'error';
export function RecordModal({ kind, record, onClose, onSaved, onDeleted }: {
  kind: string; record: Record<string, any>; onClose: (changed: boolean) => void; onSaved?: (r: any) => void; onDeleted?: (id: number) => void;
}) {
  const ui = KINDS[kind];
  const [form, setForm] = useState<Record<string, any>>(record);
  const [state, setState] = useState<SaveState>('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const formRef = useRef(form);
  const idRef = useRef<number | undefined>(record.id);
  const dirty = useRef(false);
  const changed = useRef(false);
  const running = useRef<Promise<boolean> | null>(null);
  const timer = useRef<number>();
  const closing = useRef(false);
  const isNew = !idRef.current;

  const missing = () => ui.fields.filter((f) => f.required && !String(formRef.current[f.name] ?? '').trim()).map((f) => f.label);

  /** Saves what is in the form now. Resolves true when everything is saved. Only one save runs at a time. */
  const flush = useCallback(async (): Promise<boolean> => {
    window.clearTimeout(timer.current);
    if (running.current) { await running.current; }
    if (!dirty.current) return true;
    const need = missing();
    if (!idRef.current && need.length) { setState('waiting'); return false; }
    // half-typed dates (e.g. a 5-digit year) wait until they are a real date
    if (ui.fields.some((f) => (f.type === 'date') && formRef.current[f.name] && !/^\d{4}-\d{2}-\d{2}$/.test(formRef.current[f.name]))) { setState('baddate'); return false; }
    const run = (async () => {
      dirty.current = false;
      setState('saving'); setErr('');
      try {
        const body: Record<string, unknown> = {};
        for (const f of ui.fields) if (!f.hideInForm && f.name in formRef.current) body[f.name] = formRef.current[f.name] === '' ? null : formRef.current[f.name];
        if (!idRef.current && 'done' in formRef.current) body.done = formRef.current.done;
        const saved = idRef.current ? await patch(`/k/${kind}/${idRef.current}`, body) : await post(`/k/${kind}`, body);
        idRef.current = saved.id;
        changed.current = true;
        setState(dirty.current ? 'editing' : 'saved');
        onSaved?.(saved);
        return true;
      } catch (e: any) {
        dirty.current = true; setState('error');
        setErr(String(e.message).replace(/"(\w+)"/g, (m: string, n: string) => { const f = ui.fields.find((x) => x.name === n); return f ? `“${f.label.replace(/\s*\(.*\)$/, '')}”` : m; }));
        return false;
      }
    })();
    running.current = run;
    const ok = await run;
    running.current = null;
    if (ok && dirty.current) return flush();
    return ok;
  }, [kind]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (n: string, v: unknown) => {
    const next = { ...formRef.current, [n]: v };
    if (kind === 'applications' && n === 'status') next.status_text = '';
    if (kind === 'applications' && n === 'deadline' && v) next.deadline_text = '';
    formRef.current = next; setForm(next);
    dirty.current = true; setState('editing');
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => { flush(); }, 700);
  };

  const close = useCallback(async () => {
    if (closing.current) return;
    closing.current = true;
    const ok = await flush();
    if (!ok && dirty.current) {
      const what = !idRef.current && missing().length ? `This ${ui.single} is not saved yet: fill in ${missing().join(', ')}.` : `Your last change is not saved${err ? ` (${err})` : ': a date is not complete'}.`;
      if (!window.confirm(`${what}\n\nClose anyway and lose it?`)) { closing.current = false; return; }
    }
    onClose(changed.current);
  }, [flush, err]); // eslint-disable-line react-hooks/exhaustive-deps

  // leaving the page while a save is waiting: send it anyway
  useEffect(() => () => { if (dirty.current && idRef.current) { window.clearTimeout(timer.current); flush(); } }, []); // eslint-disable-line

  const remove = async () => {
    if (!idRef.current) return onClose(changed.current);
    if (!window.confirm(`Delete this ${ui.single}? This cannot be undone.`)) return;
    setBusy(true);
    window.clearTimeout(timer.current); dirty.current = false;
    try { await del(`/k/${kind}/${idRef.current}`); toast('Deleted.'); onDeleted?.(idRef.current); onClose(true); } catch (e: any) { setErr(e.message); setState('error'); setBusy(false); }
  };

  const status = {
    '': isNew ? <span className="muted">Saves by itself as you type</span> : <span className="muted">✓ Saved</span>,
    editing: <span className="muted">✎ Editing…</span>,
    saving: <span className="muted">⏳ Saving…</span>,
    saved: <span className="ok-text">✓ Saved</span>,
    waiting: <span className="due-soon">Fill in {missing().join(', ')} to save</span>,
    baddate: <span className="due-soon">Finish typing the date to save</span>,
    error: <span className="error">⚠️ Not saved: {err} <button className="link-btn" type="button" onClick={() => { dirty.current = true; flush(); }}>Try again</button></span>,
  }[state];

  return (
    <Modal title={<>{ui.icon} {isNew && !idRef.current ? `New ${ui.single}` : ui.single.charAt(0).toUpperCase() + ui.single.slice(1)}</>} onClose={close}
      foot={<>
        <button className="link-btn danger" type="button" onClick={remove} disabled={busy}>🗑 {idRef.current ? 'Delete' : 'Discard'}</button>
        <span className="spacer" />
        <span className="small save-state" aria-live="polite">{status}</span>
        <button className="btn" type="button" onClick={close}>Close</button>
      </>}>
      <form id="rec-form" className="form-grid" onSubmit={(e) => { e.preventDefault(); close(); }}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); close(); } }}>
        {ui.fields.filter((f) => !f.hideInForm).map((f) => <Field key={f.name} f={f} value={form[f.name]} onChange={(v) => set(f.name, v)} />)}
      </form>
    </Modal>
  );
}

export const kindIcon = (k: string) => ({ task: '✅', application: '🧳', meeting: '🤝', paper: '📄', goal: '🎯' } as Record<string, string>)[k] ?? KINDS[k]?.icon ?? '•';
