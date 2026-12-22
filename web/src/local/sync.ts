/**
 * Optional sync between your devices through a file in YOUR OWN PRIVATE GitHub repository.
 * The file holds the same encrypted blob as the browser (AES-GCM, key from your passphrase): GitHub only ever sees ciphertext.
 * The access token is kept inside the encrypted data on each device and is never uploaded.
 * Merging: newest version of each record wins; deletions are remembered so they don't come back.
 */
import { Data, Sealed, deriveKey, getData, keyInfo, onSaved, replaceData, seal, unb64, unseal, create, isUnlocked, persistQuiet } from './vault';

export interface SyncConfig { repo: string; token: string; path: string; auto: boolean; last_sha?: string; last_at?: string; last_error?: string }
const API = 'https://api.github.com';
const httpErr = (status: number, message: string) => Object.assign(new Error(message), { status });

export const getSync = (): SyncConfig | null => (isUnlocked() ? getData().settings.sync ?? null : null);
function setSync(c: SyncConfig | null) { const d = getData(); if (c) d.settings.sync = c; else delete d.settings.sync; persistQuiet(); }

async function gh(c: Pick<SyncConfig, 'repo' | 'token'>, path: string, init: RequestInit = {}) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(c.repo)) throw httpErr(400, 'Repository must look like yourname/my-portal-data.');
  const r = await fetch(`${API}/repos/${c.repo}${path}`, {
    ...init,
    headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${c.token}`, 'x-github-api-version': '2022-11-28', ...(init.headers || {}) },
  });
  return r;
}

async function readRemote(c: SyncConfig): Promise<{ sealed: Sealed; sha: string } | null> {
  const r = await gh(c, `/contents/${encodeURIComponent(c.path)}?t=${Date.now()}`);
  if (r.status === 404) {
    // tell "no file yet" apart from "no access to the repository"
    const repo = await gh(c, '');
    if (repo.status === 404 || repo.status === 403) throw httpErr(400, 'GitHub: repository not found, or the token has no access to it. Check the name and the token’s repository access.');
    if (repo.ok && !(await repo.json()).private) throw httpErr(400, 'That repository is PUBLIC. Use a private repository for your data.');
    return null;
  }
  if (r.status === 401) throw httpErr(401, 'GitHub: the token is not valid (expired or mistyped).');
  if (!r.ok) throw httpErr(r.status, `GitHub answered ${r.status}.`);
  const j = await r.json();
  let text = '';
  if (j.content) text = atob(j.content.replace(/\n/g, ''));
  else { const b = await gh(c, `/git/blobs/${j.sha}`); text = atob((await b.json()).content.replace(/\n/g, '')); } // files over 1 MB
  return { sealed: JSON.parse(text), sha: j.sha };
}

async function writeRemote(c: SyncConfig, sealed: Sealed, sha?: string) {
  const r = await gh(c, `/contents/${encodeURIComponent(c.path)}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ message: `portal sync ${new Date().toISOString()}`, content: btoa(JSON.stringify(sealed)), ...(sha ? { sha } : {}) }),
  });
  if (r.status === 409 || r.status === 422) return null; // changed meanwhile on another device
  if (r.status === 401) throw httpErr(401, 'GitHub: the token is not valid (expired or mistyped).');
  if (r.status === 403 || r.status === 404) throw httpErr(403, 'GitHub: the token may read but not write. Give it “Contents: Read and write” for this repository.');
  if (!r.ok) throw httpErr(r.status, `GitHub answered ${r.status}.`);
  return (await r.json()).content.sha as string;
}

/** Newest copy of each record wins; deletions win over older copies. Sync settings stay per device. */
export function merge(a: Data, b: Data): Data {
  const out: Data = { ...a, kinds: {}, deleted: { ...a.deleted } };
  for (const [k, t] of Object.entries(b.deleted || {})) if (!out.deleted[k] || out.deleted[k] < t) out.deleted[k] = t;
  for (const kind of new Set([...Object.keys(a.kinds), ...Object.keys(b.kinds)])) {
    const m = new Map<number, any>();
    for (const r of [...(a.kinds[kind] || []), ...(b.kinds[kind] || [])]) { const cur = m.get(r.id); if (!cur || (r.updated_at || '') > (cur.updated_at || '')) m.set(r.id, r); }
    out.kinds[kind] = [...m.values()].filter((r) => { const del = out.deleted[`${kind}:${r.id}`]; return !del || del < (r.updated_at || ''); });
  }
  const newer = (a.updated_at || '') >= (b.updated_at || '') ? a : b;
  out.settings = { ...newer.settings, sync: a.settings.sync };
  out.account = newer.account;
  out.updated_at = newer.updated_at > a.updated_at ? newer.updated_at : a.updated_at;
  return out;
}
const forUpload = (d: Data): Data => { const { sync: _s, ...settings } = d.settings; return { ...d, settings }; };

let running: Promise<any> | null = null;
/** Pull, merge, push. Safe to call often. */
export async function syncNow(): Promise<{ pulled: boolean; pushed: boolean }> {
  if (running) return running;
  running = (async () => {
    const c = getSync();
    if (!c) throw httpErr(400, 'Sync is not set up.');
    const { key, salt, iter } = keyInfo();
    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        const remote = await readRemote(c);
        let pulled = false;
        // Passphrase changed on THIS device and nobody else wrote since: just upload with the new passphrase.
        const ownOldCopy = !!remote && remote.sealed.salt !== btoaSalt(salt) && remote.sha === c.last_sha;
        if (remote && !ownOldCopy) {
          if (remote.sealed.salt !== btoaSalt(salt)) throw httpErr(400, 'The copy on GitHub was saved with a different passphrase (changed on another device?). Lock the portal, then use “Restore from GitHub” with the newer passphrase.');
          const theirs = await unseal<Data>(key, remote.sealed);
          const merged = merge(getData(), theirs);
          if (JSON.stringify(merged.kinds) !== JSON.stringify(getData().kinds) || merged.updated_at !== getData().updated_at) { replaceData(merged); pulled = true; }
          if (JSON.stringify(forUpload(merged).kinds) === JSON.stringify(theirs.kinds) && merged.updated_at === theirs.updated_at) {
            setSync({ ...c, last_sha: remote.sha, last_at: new Date().toISOString(), last_error: undefined });
            return { pulled, pushed: false };
          }
        }
        const sealed = await seal(key, salt, iter, forUpload(getData()));
        const sha = await writeRemote(c, sealed, remote?.sha);
        if (sha) { setSync({ ...getSync()!, last_sha: sha, last_at: new Date().toISOString(), last_error: undefined }); return { pulled, pushed: true }; }
      }
      throw httpErr(409, 'Another device kept changing the file; try again.');
    } catch (e: any) {
      if (getSync()) setSync({ ...getSync()!, last_error: e.message, last_at: new Date().toISOString() });
      throw e;
    } finally { running = null; window.dispatchEvent(new Event('portal-synced')); }
  })();
  return running;
}
const btoaSalt = (s: Uint8Array) => btoa(String.fromCharCode(...s));

export async function connect(repo: string, token: string, path = 'portal-data.enc.json') {
  const c: SyncConfig = { repo: repo.trim().replace(/^https:\/\/github\.com\//, '').replace(/\.git$/, '').replace(/\/$/, ''), token: token.trim(), path, auto: true };
  const info = await gh(c, '');
  if (info.status === 401) throw httpErr(401, 'GitHub: the token is not valid.');
  if (!info.ok) throw httpErr(400, 'GitHub: repository not found, or the token has no access to it.');
  if (!(await info.json()).private) throw httpErr(400, 'That repository is PUBLIC. Create a private one for your data (Settings explains how).');
  setSync(c);
  return syncNow();
}
export function disconnect() { setSync(null); }
export function setAuto(auto: boolean) { const c = getSync(); if (c) setSync({ ...c, auto }); }

/** New device: download the encrypted file and open it with the passphrase. */
export async function restoreFromGitHub(repo: string, token: string, passphrase: string, remember: boolean, path = 'portal-data.enc.json') {
  const c: SyncConfig = { repo: repo.trim().replace(/^https:\/\/github\.com\//, '').replace(/\.git$/, '').replace(/\/$/, ''), token: token.trim(), path, auto: true };
  const remote = await readRemote(c);
  if (!remote) throw httpErr(404, 'No portal file in that repository yet. Turn on sync on your first device first.');
  const s = unb64(remote.sealed.salt);
  const k = await deriveKey(passphrase, s, remote.sealed.iter);
  const d = await unseal<Data>(k, remote.sealed);
  d.settings.sync = { ...c, last_sha: remote.sha, last_at: new Date().toISOString() };
  await create(d.account.name, d.account.email, passphrase, remember, d, s, remote.sealed.iter);
}

// ---- automatic: 20 s after changes, when the tab comes back, and every 10 minutes
let timer: number | undefined;
let internal = false;
onSaved(() => {
  const c = getSync();
  if (!c?.auto || internal) return;
  window.clearTimeout(timer);
  timer = window.setTimeout(() => { internal = true; syncNow().catch(() => {}).finally(() => { internal = false; }); }, 20_000);
});
const soon = () => { const c = getSync(); if (c?.auto && (!c.last_at || Date.now() - Date.parse(c.last_at) > 120_000)) syncNow().catch(() => {}); };
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') soon(); });
window.setInterval(soon, 10 * 60_000);
