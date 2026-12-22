import { useState } from 'react';
import { appStatus, KINDS } from './kinds';
import { post } from './lib/api';
import { readWorkbook, Sheet } from './lib/sheet';
import { download, makeCsv, makeXlsx } from './lib/xlsx';
import { todayStr } from './lib/dates';
import { Modal, useToast } from './ui';

const exportFields = (kind: string) => KINDS[kind].fields.filter((f) => f.name !== 'status_text' && f.name !== 'deadline_text');
/** Rows for export: headings = field labels, choices as plain words. */
export function exportRows(kind: string, records: any[]) {
  // The two "in my own words" fields share a column with the field they belong to.
  const fields = exportFields(kind);
  return [fields.map((f) => f.label.replace(/\s*\(.*\)$/, '')), ...records.map((r) => fields.map((f) => {
    if (kind === 'applications' && f.name === 'status') return appStatus(r);
    if (kind === 'applications' && f.name === 'deadline') return r.deadline || r.deadline_text || '';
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
  const [tabs, setTabs] = useState<Sheet[]>([]);
  const [tab, setTab] = useState(0);
  const [seen, setSeen] = useState<any>(null);
  const [file, setFile] = useState('');
  const [mode, setMode] = useState<'merge' | 'replace'>('merge');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [result, setResult] = useState<any>(null);
  const toast = useToast();
  const count = (n: number) => `${n} row${n === 1 ? '' : 's'}`;

  /** Asks how the sheet would be read, without changing anything. */
  const look = async (list: Sheet[], n: number) => {
    setTab(n); setSeen(null); setResult(null); setErr(''); setBusy(true);
    try { setSeen(await post(`/import/${kind}`, { rows: list[n]?.rows ?? [], mode: 'preview' })); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  const load = async (f: File) => {
    setErr(''); setResult(null); setSeen(null); setTabs([]);
    try {
      const list = await readWorkbook(f); setTabs(list); setFile(f.name);
      // In a workbook with several sheets, start with the one that looks like this kind of list.
      const names = exportFields(kind).flatMap((x) => x.label.toLowerCase().split(/\s*\/\s*/));
      const score = list.map((s) => Math.max(0, ...s.rows.slice(0, 20).map((r) => r.filter((c) => c.toLowerCase().split(/\s*\/\s*/).some((p) => names.includes(p))).length)));
      await look(list, Math.max(0, score.indexOf(Math.max(0, ...score))));
    } catch (e: any) { setErr(e.message); }
  };
  const run = async () => {
    if (!seen) return;
    if (mode === 'replace' && !window.confirm(`Replace ALL ${ui.label.toLowerCase()} with this sheet? Your current entries will be deleted.`)) return;
    setBusy(true); setErr('');
    try { const r = await post(`/import/${kind}`, { rows: tabs[tab].rows, mode }); setResult(r); toast(`Imported: ${r.added} added, ${r.updated} updated.`); onDone(); }
    catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  const cols = seen ? exportFields(kind).filter((f) => f.name in seen.columns) : [];
  const remarks = (r: any) => <>
    {r.skipped?.length > 0 && <div className="small muted">Columns not used: {r.skipped.join(', ')}</div>}
    {r.remarkCount > 0 && <details className="small"><summary>{r.remarkCount} remark{r.remarkCount === 1 ? '' : 's'} (kept in words or left out)</summary><ul>{r.remarks.map((x: string) => <li key={x}>{x}</li>)}</ul></details>}
    {r.problemCount > 0 && <div className="small error">{count(r.problemCount)} left out: {r.problems.join(' · ')}</div>}
  </>;
  const template = () => download(makeXlsx([exportFields(kind).filter((f) => !f.hideInForm).map((f) => f.label.replace(/\s*\(.*\)$/, ''))], ui.label), `${kind}-template.xlsx`);

  return (
    <Modal title={<>⬆ Import {ui.label.toLowerCase()} from Excel / CSV</>} onClose={onClose}
      foot={<><button className="link-btn" onClick={template}>⬇ Empty template</button><span className="spacer" />{err && <span className="error">{err}</span>}
        <button className="btn ghost" onClick={onClose}>Close</button>
        {!result && <button className="btn" onClick={run} disabled={!seen || busy}>{busy ? 'Working…' : seen ? `Import ${count(seen.total)}` : 'Import'}</button>}</>}>
      <div className="stack">
        <p className="muted small" style={{ margin: 0 }}>Use your own sheet, with column names in a row near the top (a title above the table is fine). Common names are recognised
          {kind === 'applications' && <> (Institution, Position / Fellowship, Country, Region, Deadline / Date, Date Submitted / Updated, Status, Ref. / App ID, Contact / PI, Source, Action / Notes)</>}.
          Rows that match an existing entry {kind === 'applications' ? '(same position and institution)' : '(same title)'} are updated, not duplicated.</p>
        <label className="btn ghost" style={{ justifyContent: 'flex-start', cursor: 'pointer' }}>
          <input type="file" hidden accept=".xlsx,.csv,.tsv,.txt" onChange={(e) => { const f = e.target.files?.[0]; if (f) load(f); e.target.value = ''; }} />
          📄 {file ? <>Chosen: <b>{file}</b> · pick another</> : 'Choose your Excel (.xlsx) or CSV file'}
        </label>
        {tabs.length > 1 && !result && <label>Sheet<select value={tab} onChange={(e) => look(tabs, Number(e.target.value))}>{tabs.map((t, i) => <option key={i} value={i}>{t.name}</option>)}</select></label>}
        {seen && !result && <>
          <div className="small"><b>{count(seen.total)}</b> found. The first ones will look like this:</div>
          <div style={{ overflowX: 'auto' }}><table className="list" style={{ fontSize: 12.5 }}><thead><tr>{cols.map((f) => <th key={f.name}>{f.label}</th>)}</tr></thead>
            <tbody>{seen.sample.map((r: any, i: number) => <tr key={i}>{exportRows(kind, [r])[1].map((v, j) => exportFields(kind)[j].name in seen.columns && <td key={j}>{v}</td>)}</tr>)}</tbody></table></div>
          {remarks(seen)}
          <div className="seg"><button className={mode === 'merge' ? 'on' : ''} onClick={() => setMode('merge')}>Add & update</button><button className={mode === 'replace' ? 'on' : ''} onClick={() => setMode('replace')}>Replace everything</button></div>
        </>}
        {result && <div className="notice">
          ✅ <b>{result.added}</b> added, <b>{result.updated}</b> updated.
          {remarks(result)}
        </div>}
      </div>
    </Modal>
  );
}
