import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import ListPage from './ListPage';
import { get, post } from '../lib/api';
import { download } from '../lib/xlsx';
import { useLoad, useToast } from '../ui';

function bibtex(papers: any[]) {
  return papers.filter((p) => ['published', 'accepted'].includes(p.status)).map((p) => {
    const first = (p.authors || 'anon').split(',')[0].trim().split(/\s+/).pop()!.replace(/[^A-Za-z]/g, '').toLowerCase();
    const key = `${first}${p.year || ''}${(p.title || '').split(/\s+/)[0].replace(/[^A-Za-z]/g, '').toLowerCase()}`;
    const type = p.kind === 'conference' ? 'inproceedings' : p.kind === 'thesis' ? 'phdthesis' : p.kind === 'preprint' ? 'misc' : 'article';
    const f = (k: string, v: unknown) => (v ? `  ${k} = {${String(v).replace(/[{}]/g, '')}},\n` : '');
    return `@${type}{${key},\n${f('title', p.title)}${f('author', (p.authors || '').split(/,\s*/).join(' and '))}${f(type === 'inproceedings' ? 'booktitle' : 'journal', p.venue)}${f('year', p.year)}${f('doi', p.doi)}${f('url', p.link)}}`;
  }).join('\n\n');
}

function Tools() {
  const { data: profile } = useLoad<any>(() => get('/settings/profile'));
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const sync = async () => {
    setBusy(true);
    try { const r = await post('/papers/orcid'); toast(`ORCID: ${r.added} new, ${r.updated} updated (${r.total} works).`); window.dispatchEvent(new Event('papers-changed')); }
    catch (e: any) { toast(e.message, true); } finally { setBusy(false); }
  };
  const bib = async () => { const all = await get('/k/papers'); download(new Blob([bibtex(all)], { type: 'text/plain' }), 'my-papers.bib'); };
  return <>
    {profile?.orcid ? <button className="btn ghost" onClick={sync} disabled={busy}>{busy ? 'Importing…' : '🆔 Import from ORCID'}</button> : <Link className="btn ghost" to="/settings">🆔 Add my ORCID iD</Link>}
    <button className="btn ghost" onClick={bib} title="BibTeX of published and accepted papers">⬇ BibTeX</button>
  </>;
}

export default function Papers() {
  const [key, setKey] = useState(0);
  useEffect(() => { const f = () => setKey((k) => k + 1); window.addEventListener('papers-changed', f); return () => window.removeEventListener('papers-changed', f); }, []);
  return <ListPage key={key} kind="papers" headerExtra={<Tools />} />;
}
