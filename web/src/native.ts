// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

/** The way to the Android app around this page. In a browser there is none. The other side: android/app/.../Bridge.java */

/** Set by the build: true in the page that goes into the app. */
declare const APP: boolean;
export const inApp = typeof APP !== 'undefined' && APP;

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
