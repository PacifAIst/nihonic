// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

/** Who answers: the free models through the website, or in the app also an own key or an own server. */
import { ask, BrainError, type Provider } from '../../brain/client.ts';
import type { Settings, Turn } from '../../brain/contract.ts';
import { call, inApp, nativeFetch } from './native.ts';
import type { Words } from './words.ts';

export const SITE = 'https://nihonic.pages.dev';
export type Kind = 'free' | 'own' | 'server';
export interface Choice { brain: Kind; model: string; /** Dollars in a month, or null for no limit. */ limit: number | null; url: string; serverModel: string }
export type Failure = 'errYou' | 'errDay' | 'errSlow' | 'errBusy' | 'errBroken' | 'errSetup' | 'errKey' | 'errBad' | 'errOffline' | 'errAuth' | 'errCredit' | 'errLimit' | 'errLocal';
export interface Answer { ja: string; translation: string; fix: { ja: string; why: string } | null; model?: string }

const month = () => new Date().toISOString().slice(0, 7);
export function spent(): number {
  try {
    const s = JSON.parse(localStorage.getItem('spent') ?? '{}') as { month?: string; usd?: number };
    return s.month === month() ? s.usd ?? 0 : 0;
  } catch {
    return 0;
  }
}
function pay(usd: number) {
  try { localStorage.setItem('spent', JSON.stringify({ month: month(), usd: spent() + usd })); } catch { /* Then the provider's own limit has to do. */ }
}
export const dollars = (x: number) => `$${x && x < 0.1 ? x.toFixed(4) : x.toFixed(2)}`;

/** http://192.168.1.5:1234 is what people copy. The interface begins at /v1. */
export const address = (s: string) => { s = s.trim().replace(/\/+$/, ''); if (s && !/^https?:/.test(s)) s = 'http://' + s; return !s || /\/v\d+$/.test(s) ? s : s + '/v1'; };

const FREE: Record<string, Failure> = { you: 'errYou', day: 'errDay', slow: 'errSlow', busy: 'errBusy', setup: 'errSetup', key: 'errKey', bad: 'errBad' };

export class Refused extends Error {
  readonly why: Failure;
  constructor(why: Failure) { super(why); this.why = why; }
}

export async function answer(c: Choice, s: Settings, turns: Turn[], signal: AbortSignal): Promise<Answer> {
  if (!inApp || c.brain === 'free') {
    let res: Response;
    try {
      res = await (inApp ? nativeFetch : fetch)(`${inApp ? SITE : ''}/api/talk`, { method: 'POST', signal, headers: { 'content-type': 'application/json', ...(inApp ? { origin: SITE } : {}) }, body: JSON.stringify({ ...s, turns }) });
    } catch (e) {
      if (signal.aborted) throw e;
      throw new Refused(navigator.onLine ? 'errBusy' : 'errOffline');
    }
    const o = await res.json().catch(() => ({ error: 'broken' })) as Answer & { error?: string };
    if (o.error) throw new Refused(FREE[o.error] ?? 'errBroken');
    return o;
  }
  const own = c.brain === 'own';
  if (own ? !call<boolean>('hasSecret', 'openrouter') : !c.url) throw new Refused('errSetup');
  if (own && c.limit !== null && spent() >= c.limit) throw new Refused('errLimit');
  const p: Provider = own
    ? { url: 'https://openrouter.ai/api/v1', key: '{{openrouter}}', model: c.model, strict: true, cost: pay, fetch: nativeFetch, signal }
    : { url: address(c.url), key: '{{server}}', model: c.serverModel, strict: true, fetch: nativeFetch, signal };
  try {
    return await ask(p, s, turns);
  } catch (e) {
    if (signal.aborted || !(e instanceof BrainError)) throw e;
    const http = /HTTP (\d+)/.exec(e.message)?.[1];
    throw new Refused(e.kind === 'auth' ? 'errAuth' : http === '402' ? 'errCredit' : e.kind === 'quota' || http === '429' ? 'errSlow' : !own && !http && e.kind === 'busy' ? 'errLocal' : navigator.onLine || !own ? 'errBusy' : 'errOffline');
  }
}

/** All models of a server, for the list under the model field. */
export async function models(url: string, key: string): Promise<string[]> {
  try {
    const res = await nativeFetch(`${url}/models`, { headers: { authorization: `Bearer ${key}` } });
    return ((await res.json()) as { data: { id: string }[] }).data.map(m => m.id).filter(id => !/embed|image|audio|tts|whisper|:batch|:tee/.test(id)).sort();
  } catch {
    return [];
  }
}
export type T = Words;
