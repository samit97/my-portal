/** Small fetch wrapper: JSON in/out, the site header every change needs, a timeout, and readable errors. */
export class ApiError extends Error { constructor(message: string, public status: number) { super(message); } }

let onSignedOut: () => void = () => {};
export const setSignedOutHandler = (fn: () => void) => { onSignedOut = fn; };

/** True in the GitHub Pages build: no server, everything is answered in the browser (src/local). */
export const PAGES = import.meta.env.VITE_EDITION === 'pages';
let local: Promise<typeof import('../local/backend')> | null = null;

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; quiet401?: boolean } = {}): Promise<T> {
  if (PAGES) {
    local ??= import('../local/backend');
    try { return (await (await local).handle(opts.method ?? 'GET', path, opts.body === undefined ? undefined : JSON.parse(JSON.stringify(opts.body)))) as T; }
    catch (e: any) {
      const status = e?.status || 500;
      if (status === 401 && !opts.quiet401 && !path.startsWith('/auth/')) onSignedOut();
      throw new ApiError(e?.message || 'Something went wrong.', status);
    }
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 60_000);
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method: opts.method ?? 'GET',
      credentials: 'same-origin',
      headers: { 'x-portal': '1', ...(opts.body !== undefined ? { 'content-type': 'application/json' } : {}) },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: ctrl.signal,
    });
  } catch {
    throw new ApiError('Cannot reach the server. Check your internet connection and try again.', 0);
  } finally { clearTimeout(timer); }
  const data = res.headers.get('content-type')?.includes('json') ? await res.json().catch(() => ({})) : {};
  if (res.status === 401 && !opts.quiet401 && !path.startsWith('/auth/')) onSignedOut();
  if (!res.ok) throw new ApiError((data as any).message || `Error ${res.status}`, res.status);
  return data as T;
}
export const get = <T = any>(p: string) => api<T>(p);
export const post = <T = any>(p: string, body: unknown = {}) => api<T>(p, { method: 'POST', body });
export const patch = <T = any>(p: string, body: unknown) => api<T>(p, { method: 'PATCH', body });
export const put = <T = any>(p: string, body: unknown) => api<T>(p, { method: 'PUT', body });
export const del = <T = any>(p: string) => api<T>(p, { method: 'DELETE' });
