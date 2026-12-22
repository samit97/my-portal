import { useState } from 'react';
import { KINDS } from './kinds';
import { post } from './lib/api';
import { readSheet, Rows } from './lib/sheet';
import { download, makeCsv, makeXlsx } from './lib/xlsx';
import { todayStr } from './lib/dates';
import { Modal, useToast } from './ui';

/** Rows for export: headings = field labels, choices as plain words. */
export function exportRows(kind: string, records: any[]) {
  const fields = KINDS[kind].fields;
  return [fields.map((f) => f.label.replace(/\s*\(.*\)$/, '')), ...records.map((r) => fields.map((f) => {
    const v = r[f.name];
    if (f.type === 'bool') return v ? 'yes' : 'no';
    if (f.type === 'int') return v ?? '';
    return v ?? '';
  }))];
}

export function ExportButtons({ kind, records }: { kind: string; records: any[] }) {
  const name = `${KINDS[kind].label.replace(/[^\w]+/g, '-').toLowerCase()}-${todayStr()}`;
  return (
    <span className="row" style={{ gap: 6 }}>
      <button className="btn ghost sm" onClick={() => download(makeXlsx(exportRows(kind, records), KINDS[kind].label), `${name}.xlsx`)} disabled={!records.length}>⬇ Excel</button>
      <button className="btn ghost sm" onClick={() => download(makeCsv(exportRows(kind, records)), `${name}.csv`)} disabled={!records.length}>⬇ CSV</button>
    </span>
  );
}

export function ImportModal({ kind, onClose, onDone }: { kind: string; onClose: () => void; onDone: () => void }) {
  const ui = KINDS[kind];
  const [rows, setRows] = useState<Rows | null>(null);
  const [file, setFile] = useState('');
  const [mode, setMode] = useState<'merge' | 'replace'>('merge');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [result, setResult] = useState<any>(null);
  const toast = useToast();

  const load = async (f: File) => {
    setErr(''); setResult(null);
    try { const r = await readSheet(f); if (r.length < 2) throw new Error('The sheet needs a heading row and at least one row of data.'); setRows(r); setFile(f.name); }
    catch (e: any) { setErr(e.message); setRows(null); }
  };
  const run = async () => {
    if (!rows) return;
    if (mode === 'replace' && !window.confirm(`Replace ALL ${ui.label.toLowerCase()} with this sheet? Your current entries will be deleted.`)) return;
    setBusy(true); setErr('');
    try { const r = await post(`/import/${kind}`, { rows, mode }); setResult(r); toast(`Imported: ${r.added} added, ${r.updated} updated.`); onDone(); }
    catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  const template = () => download(makeXlsx([ui.fields.filter((f) => !f.hideInForm).map((f) => f.label.replace(/\s*\(.*\)$/, ''))], ui.label), `${kind}-template.xlsx`);

  return (
    <Modal title={<>⬆ Import {ui.label.toLowerCase()} from Excel / CSV</>} onClose={onClose}
      foot={<><button className="link-btn" onClick={template}>⬇ Empty template</button><span className="spacer" />{err && <span className="error">{err}</span>}
        <button className="btn ghost" onClick={onClose}>Close</button>
        {!result && <button className="btn" onClick={run} disabled={!rows || busy}>{busy ? 'Importing…' : `Import ${rows ? rows.length - 1 : ''} rows`}</button>}</>}>
      <div className="stack">
        <p className="muted small" style={{ margin: 0 }}>Use your own sheet: the first row must hold column names. Common names are recognised
          {kind === 'applications' && <> (Position, Institute/University, Country, PI/Contact, Fellowship, Deadline, Applied on, Status, Link, Notes…)</>}.
          Rows that match an existing entry {kind === 'applications' ? '(same position + institute)' : '(same title)'} are updated, not duplicated.</p>
        <label className="btn ghost" style={{ justifyContent: 'flex-start', cursor: 'pointer' }}>
          <input type="file" hidden accept=".xlsx,.csv,.tsv,.txt" onChange={(e) => { const f = e.target.files?.[0]; if (f) load(f); e.target.value = ''; }} />
          📄 {file ? <>Chosen: <b>{file}</b> ({rows!.length - 1} rows) · pick another</> : 'Choose your Excel (.xlsx) or CSV file'}
        </label>
        {rows && !result && <>
          <div style={{ overflowX: 'auto' }}><table className="list" style={{ fontSize: 12.5 }}><thead><tr>{rows[0].map((h, i) => <th key={i}>{h}</th>)}</tr></thead>
            <tbody>{rows.slice(1, 4).map((r, i) => <tr key={i}>{rows[0].map((_, j) => <td key={j}>{r[j]}</td>)}</tr>)}</tbody></table></div>
          <div className="seg"><button className={mode === 'merge' ? 'on' : ''} onClick={() => setMode('merge')}>Add & update</button><button className={mode === 'replace' ? 'on' : ''} onClick={() => setMode('replace')}>Replace everything</button></div>
        </>}
        {result && <div className="notice">
          ✅ <b>{result.added}</b> added, <b>{result.updated}</b> updated.<br />
          <span className="small">Columns used: {Object.entries(result.columns).map(([f, h]) => `${h} → ${ui.fields.find((x) => x.name === f)?.label ?? f}`).join(' · ') || 'none'}</span>
          {result.skipped?.length > 0 && <><br /><span className="small muted">Not used: {result.skipped.join(', ')}</span></>}
          {result.problemCount > 0 && <><br /><span className="small error">{result.problemCount} rows skipped: {result.problems.join(' · ')}</span></>}
        </div>}
      </div>
    </Modal>
  );
}
