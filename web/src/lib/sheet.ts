/**
 * v22 part 47: reads the first sheet of an Excel (.xlsx) file, or a CSV / TSV file, into rows of text, in the browser.
 * No library: an .xlsx file is a zip of XML files, unpacked with the browser's own DecompressionStream.
 * Old binary .xls files are not supported (save as .xlsx or CSV first).
 */

export type Rows = string[][];

export interface Sheet { name: string; rows: Rows }

/** Every sheet of the workbook that holds something; a CSV file is one sheet. */
export async function readWorkbook(file: File): Promise<Sheet[]> {
  const name = file.name.toLowerCase();
  if (name.endsWith('.xls')) throw new Error('This is an old .xls file. In Excel choose File › Save As › Excel Workbook (.xlsx) or CSV, then pick that file.');
  const buf = new Uint8Array(await file.arrayBuffer());
  // "PK" = a zip file, so .xlsx (whatever the file is called).
  if (buf[0] === 0x50 && buf[1] === 0x4b) return readXlsx(buf);
  let text = new TextDecoder('utf-8').decode(buf);
  if (text.includes('�')) text = new TextDecoder('windows-1252').decode(buf);
  return [{ name: file.name, rows: parseCsv(text.replace(/^﻿/, '')) }];
}

/** The first sheet only. */
export async function readSheet(file: File): Promise<Rows> { return (await readWorkbook(file))[0]?.rows ?? []; }

/** CSV with quotes ("a, b"), doubled quotes, and new lines inside quotes; also semicolon- or tab-separated files. */
export function parseCsv(text: string): Rows {
  const first = text.split(/\r?\n/, 1)[0] ?? '';
  const count = (c: string) => first.split(c).length - 1;
  const sep = count('\t') > count(',') && count('\t') >= count(';') ? '\t' : count(';') > count(',') ? ';' : ',';
  const rows: Rows = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.map((r) => r.map((x) => x.trim())).filter((r) => r.some((x) => x !== ''));
}

// ---------------------------------------------------------------- .xlsx
async function inflate(data: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot open Excel files. Save the sheet as CSV and pick that instead.');
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** The files inside a zip, by name (reads the central directory at the end of the file). */
async function unzip(buf: Uint8Array, want: (name: string) => boolean): Promise<Map<string, string>> {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('This file is not a valid Excel workbook.');
  const total = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out = new Map<string, string>();
  const dec = new TextDecoder('utf-8');
  for (let n = 0; n < total; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true);
    const size = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true), extraLen = dv.getUint16(p + 30, true), commentLen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = dec.decode(buf.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (!want(name)) continue;
    if (size > 50_000_000) throw new Error('The workbook is too large.');
    const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
    const raw = buf.subarray(start, start + size);
    out.set(name, dec.decode(method === 0 ? raw : await inflate(raw)));
  }
  return out;
}

const colIndex = (ref: string) => { let n = 0; for (const ch of ref.replace(/\d+$/, '')) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };

/** Excel stores dates as day numbers since 1899-12-30. */
const excelDay = (v: number) => new Date(Math.round((v - 25569) * 86400_000)).toISOString().slice(0, 10);

const excelMonth = (v: number) => new Date(Math.round((v - 25569) * 86400_000)).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' }).replace('Sept', 'Sep');

async function readXlsx(buf: Uint8Array): Promise<Sheet[]> {
  const files = await unzip(buf, (n) => n === 'xl/workbook.xml' || n === 'xl/_rels/workbook.xml.rels' || n === 'xl/sharedStrings.xml' || n === 'xl/styles.xml' || /^xl\/worksheets\/sheet\d+\.xml$/.test(n));
  const xml = (s: string | undefined) => (s ? new DOMParser().parseFromString(s, 'application/xml') : null);
  const tag = (d: Document | Element | null, t: string) => (d ? Array.from(d.getElementsByTagNameNS('*', t)) : []);
  // The sheets in the workbook's own order.
  const wb = xml(files.get('xl/workbook.xml'));
  const rels = tag(xml(files.get('xl/_rels/workbook.xml.rels')), 'Relationship');
  const sheets = tag(wb, 'sheet').map((sh) => {
    const rid = sh.getAttribute('r:id') ?? sh.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
    const target = rels.find((r) => r.getAttribute('Id') === rid)?.getAttribute('Target') ?? '';
    return { name: sh.getAttribute('name') ?? '', path: target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`, hidden: !!sh.getAttribute('state') && sh.getAttribute('state') !== 'visible' };
  }).filter((sh) => files.has(sh.path) && !sh.hidden);
  if (!sheets.length) for (const path of [...files.keys()].filter((k) => k.startsWith('xl/worksheets/')).sort()) sheets.push({ name: path.replace(/^.*\/|\.xml$/g, ''), path, hidden: false });
  if (!sheets.length) throw new Error('No sheet found in this workbook.');

  const shared = tag(xml(files.get('xl/sharedStrings.xml')), 'si').map((si) => tag(si, 't').map((t) => t.textContent ?? '').join(''));
  // Number formats that are dates, so date cells come out as YYYY-MM-DD.
  const styles = xml(files.get('xl/styles.xml'));
  const custom = new Map(tag(styles, 'numFmt').map((f) => [Number(f.getAttribute('numFmtId')), f.getAttribute('formatCode') ?? '']));
  const isDateFmt = (id: number) => (id >= 14 && id <= 22) || (id >= 45 && id <= 47) || /[dy]/i.test((custom.get(id) ?? '').replace(/\[[^\]]*\]|"[^"]*"/g, ''));
  const cellXfs = tag(styles, 'cellXfs')[0];
  // "Dec 2026" typed in Excel is stored as 1 December with a month-and-year format: keep it as a month, not as that day.
  const isMonthFmt = (id: number) => { const f = (custom.get(id) ?? '').replace(/\[[^\]]*\]|"[^"]*"/g, ''); return id === 17 || (isDateFmt(id) && /m/i.test(f) && /y/i.test(f) && !/d/i.test(f)); };
  const xfMonth = cellXfs ? tag(cellXfs, 'xf').map((x) => isMonthFmt(Number(x.getAttribute('numFmtId') ?? 0))) : [];
  const xfDate = cellXfs ? tag(cellXfs, 'xf').map((x) => isDateFmt(Number(x.getAttribute('numFmtId') ?? 0))) : [];

  const read = (path: string): Rows => {
    const sheet = xml(files.get(path));
    const rows: Rows = [];
    for (const r of tag(sheet, 'row')) {
      const row: string[] = [];
      for (const c of tag(r, 'c')) {
        const ref = c.getAttribute('r');
        const at = ref ? colIndex(ref) : row.length;
        const t = c.getAttribute('t');
        const v = tag(c, 'v')[0]?.textContent ?? '';
        let val = '';
        if (t === 's') val = shared[Number(v)] ?? '';
        else if (t === 'inlineStr') val = tag(c, 't').map((x) => x.textContent ?? '').join('');
        else if (t === 'b') val = v === '1' ? 'TRUE' : 'FALSE';
        else if (v !== '' && xfMonth[Number(c.getAttribute('s') ?? 0)] && !Number.isNaN(Number(v))) val = excelMonth(Number(v));
        else if (v !== '' && xfDate[Number(c.getAttribute('s') ?? 0)] && !Number.isNaN(Number(v))) val = excelDay(Number(v));
        else val = v;
        while (row.length < at) row.push('');
        row[at] = val.trim();
      }
      rows.push(row);
    }
    return rows.filter((r) => r.some((x) => x !== ''));
  };
  const all = sheets.map((sh) => ({ name: sh.name, rows: read(sh.path) }));
  return all.filter((x) => x.rows.length).length ? all.filter((x) => x.rows.length) : all.slice(0, 1);
}
