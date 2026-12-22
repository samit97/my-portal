/**
 * GitHub Pages edition: all data lives in this browser, encrypted with a key made from your passphrase.
 * - Key: PBKDF2-SHA256 (600 000 rounds) → AES-GCM 256. The passphrase itself is never stored.
 * - Storage: IndexedDB database "my-portal" (one encrypted blob + the salt).
 * - Optional "remember on this device": the (non-exportable) key is kept in IndexedDB for 30 days, so no passphrase is needed.
 * - Optional sync: the same encrypted blob is copied to a file in YOUR PRIVATE GitHub repository (see sync.ts).
 */
export interface Data {
  v: 1;
  kinds: Record<string, any[]>;
  settings: Record<string, any>;
  deleted: Record<string, string>; // "kind:id" -> when (so sync can tell deletes from new records)
  account: { name: string; email: string; created_at: string };
  updated_at: string;
}

const DB = 'my-portal';
const STORE = 'vault';
const ITER = 600_000;
const enc = new TextEncoder();
const dec = new TextDecoder();
export const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
export const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

function idb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function idbGet<T = any>(key: string): Promise<T | undefined> {
  const d = await idb();
  return new Promise((resolve, reject) => { const t = d.transaction(STORE).objectStore(STORE).get(key); t.onsuccess = () => resolve(t.result); t.onerror = () => reject(t.error); });
}
async function idbSet(key: string, value: unknown) {
  const d = await idb();
  return new Promise<void>((resolve, reject) => { const t = d.transaction(STORE, 'readwrite'); t.objectStore(STORE).put(value, key); t.oncomplete = () => resolve(); t.onerror = () => reject(t.error); });
}
async function idbDel(key: string) {
  const d = await idb();
  return new Promise<void>((resolve) => { const t = d.transaction(STORE, 'readwrite'); t.objectStore(STORE).delete(key); t.oncomplete = () => resolve(); });
}

export async function deriveKey(passphrase: string, salt: Uint8Array, iter = ITER): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', enc.encode(passphrase.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
export interface Sealed { app: 'my-research-portal'; v: 1; salt: string; iter: number; iv: string; ct: string }
export async function seal(key: CryptoKey, salt: Uint8Array, iter: number, obj: unknown): Promise<Sealed> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(obj))));
  return { app: 'my-research-portal', v: 1, salt: b64(salt), iter, iv: b64(iv), ct: b64(ct) };
}
export async function unseal<T = any>(key: CryptoKey, s: Sealed): Promise<T> {
  try {
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(s.iv) }, key, unb64(s.ct));
    return JSON.parse(dec.decode(pt));
  } catch { throw Object.assign(new Error('Wrong passphrase.'), { status: 401 }); }
}

// ---------------------------------------------------------------- the open vault (in memory while unlocked)
let key: CryptoKey | null = null;
let salt: Uint8Array | null = null;
let iter = ITER;
let data: Data | null = null;
let saveTimer: number | undefined;
let saving: Promise<void> = Promise.resolve();
const listeners = new Set<() => void>();
export const onSaved = (fn: () => void) => { listeners.add(fn); return () => listeners.delete(fn); };

export const isUnlocked = () => !!data;
export const exists = async () => !!(await idbGet('sealed'));
export const getData = (): Data => { if (!data) throw Object.assign(new Error('Locked.'), { status: 401 }); return data; };
export const keyInfo = () => ({ key: key!, salt: salt!, iter });

export function emptyData(name: string, email: string): Data {
  const now = new Date().toISOString();
  return { v: 1, kinds: {}, settings: {}, deleted: {}, account: { name, email, created_at: now }, updated_at: now };
}

async function writeNow(quiet = false) {
  if (!data || !key || !salt) return;
  const sealed = await seal(key, salt, iter, data);
  await idbSet('sealed', sealed);
  if (!quiet) listeners.forEach((f) => f());
}
/** Save device-only bookkeeping (e.g. last sync time) without counting it as a change. */
export function persistQuiet() { saving = saving.catch(() => {}).then(() => writeNow(true)).catch((e) => console.error("Could not save", e)); }
/** Mark data as changed: saved to this browser within 0.2 s (and pushed to GitHub later by sync.ts). */
export function touch() {
  if (!data) return;
  data.updated_at = new Date().toISOString();
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => { saving = saving.catch(() => {}).then(() => writeNow()).catch((e) => console.error("Could not save", e)); }, 200);
}
export async function flush() { window.clearTimeout(saveTimer); saving = saving.catch(() => {}).then(() => writeNow()); await saving; }
window.addEventListener('pagehide', () => { if (saveTimer) { window.clearTimeout(saveTimer); writeNow(); } });

export async function create(name: string, email: string, passphrase: string, remember: boolean, initial?: Data, saltIn?: Uint8Array, iterIn?: number) {
  salt = saltIn ?? crypto.getRandomValues(new Uint8Array(16));
  iter = iterIn ?? ITER;
  key = await deriveKey(passphrase, salt, iter);
  data = initial ?? emptyData(name, email);
  await writeNow();
  if (remember) await rememberKey(); else await idbDel('remember');
}

export async function unlock(passphrase: string, remember: boolean) {
  const sealed = await idbGet<Sealed>('sealed');
  if (!sealed) throw new Error('Nothing saved in this browser yet.');
  const s = unb64(sealed.salt);
  const k = await deriveKey(passphrase, s, sealed.iter);
  data = await unseal<Data>(k, sealed);
  key = k; salt = s; iter = sealed.iter;
  if (remember) await rememberKey(); else await idbDel('remember');
}

/** Opens without the passphrase if this device was remembered (and not expired). */
export async function tryRemembered(): Promise<boolean> {
  const r = await idbGet<{ key: CryptoKey; until: number }>('remember');
  const sealed = await idbGet<Sealed>('sealed');
  if (!r || !sealed) return false;
  if (Date.now() > r.until) { await idbDel('remember'); return false; }
  try { data = await unseal<Data>(r.key, sealed); key = r.key; salt = unb64(sealed.salt); iter = sealed.iter; return true; }
  catch { await idbDel('remember'); return false; }
}
async function rememberKey() { await idbSet('remember', { key, until: Date.now() + 30 * 86400_000 }); }

export async function lock() {
  await flush();
  await idbDel('remember');
  key = null; salt = null; data = null;
}

export async function changePassphrase(current: string, next: string) {
  const sealed = await idbGet<Sealed>('sealed');
  if (!sealed) throw new Error('Nothing saved.');
  await unseal(await deriveKey(current, unb64(sealed.salt), sealed.iter), sealed); // throws if wrong
  salt = crypto.getRandomValues(new Uint8Array(16));
  iter = ITER;
  key = await deriveKey(next, salt, iter);
  await writeNow();
  if (await idbGet('remember')) await rememberKey();
}

/** Wipes everything in this browser (used by "Start again" on the lock screen). */
export async function wipe() { await idbDel('sealed'); await idbDel('remember'); key = null; salt = null; data = null; }

/** Replaces the open data (restore, or a newer copy pulled from GitHub). */
export function replaceData(next: Data) { data = next; touch(); }
