// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

/** The way to the Android app around this page. In a browser there is none. The other side: android/app/.../Bridge.java */

/** Set by the build, which then leaves out what the other pages need. In tests there is no build, and both are false. */
export const inApp = globalThis.APP;
/** The page of the offline package for PCs. Its other side: pc/src/main.rs */
export const onPc = globalThis.PC;

/** Asks the launcher on this PC. Other websites can't: they may not send this header. */
export async function pc(what: string, body: BodyInit = '', signal?: AbortSignal): Promise<Response> {
  const r = await fetch(`/pc/${what}`, { method: 'POST', headers: { 'x-nihonic': '1' }, body, signal: signal ?? null });
  if (!r.ok) throw new Error(`${what}: ${r.status}`);
  return r;
}
/** Servers at home are reached through the launcher, so that nobody has to look for a setting called CORS. */
export const pcFetch: typeof fetch = async (url, init) => {
  if (!String(url).startsWith('http://')) return fetch(url, init);
  const r = await fetch('/pc/to', { ...init, method: init?.method ?? 'GET', headers: { ...init?.headers as Record<string, string>, 'x-nihonic': '1', 'x-to': String(url) } });
  if (r.headers.get('x-nihonic') === 'unreachable') throw new TypeError(await r.text());
  return r;
};

interface Bridge { call(name: string, json: string): string }
const bridge = (globalThis as unknown as { NihonicApp?: Bridge }).NihonicApp;
export function call<T = unknown>(name: string, arg: unknown = null): T {
  return JSON.parse(bridge?.call(name, JSON.stringify(arg)) || 'null') as T;
}

type Listener = (o: any) => unknown;
const listeners = new Map<string, Listener>();
export const on = (name: string, f: (o: any) => unknown) => { listeners.set(name, f); };
if (inApp) (globalThis as unknown as { nihonic: (name: string, o: unknown) => void }).nihonic = (name, o) => listeners.get(name)?.(o);

/**
 * fetch() through the app: no CORS, so a server on the Wi-Fi needs no special settings. Keys never come here. A header with
 * {{name}} gets the secret of that name on the other side.
 */
let count = 0;
const open = new Map<number, (o: { status: number; body: string; session?: string; base64?: boolean }) => void>();
on('http', (o: { id: number; status: number; body: string; session?: string; base64?: boolean }) => { open.get(o.id)?.(o); open.delete(o.id); });
export const nativeFetch: typeof fetch = (url, init) => new Promise((resolve, reject) => {
  const id = ++count, stop = () => { open.delete(id); call('httpStop', id); reject(new DOMException('Aborted', 'AbortError')); };
  if (init?.signal?.aborted) return stop();
  init?.signal?.addEventListener('abort', stop, { once: true });
  open.set(id, o => {
    if (o.status) resolve(new Response(o.base64 ? Uint8Array.from(atob(o.body), c => c.charCodeAt(0)) : o.body || null, { status: o.status, headers: o.session ? { 'mcp-session-id': o.session } : {} }));
    else reject(new TypeError(o.body));
  });
  call('http', { id, url: String(url), method: init?.method ?? 'GET', headers: init?.headers ?? {}, body: init?.body ?? null, binary: !!(init as { binary?: boolean } | undefined)?.binary });
});
