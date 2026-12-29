// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

/** What everybody gets in 24 hours without a key of their own. The server counts: DAILY_PER_VISITOR in wrangler.jsonc. */
export const HOUSE = 8;
/** Who answers: the model that the website pays for, an own key at OpenRouter, any other API, a local model, or an MCP server. */
import { ask, BrainError, type Provider } from '../../brain/client.ts';
import type { Settings, Turn } from '../../brain/contract.ts';
import { Mcp, type Tool } from '../../brain/mcp.ts';
import { call, inApp, nativeFetch, onPc, pcFetch } from './native.ts';

export const SITE = 'https://nihonic.pages.dev', OPENROUTER = 'https://openrouter.ai/api/v1';
export const ALL = ['free', 'own', 'api', 'local', 'mcp'] as const;
export type Kind = typeof ALL[number];
/** The offline package has nothing to do with the website. */
export const KINDS: readonly Kind[] = onPc ? ALL.filter(k => k !== 'free') : ALL;
export interface Choice {
  brain: Kind;
  /** At OpenRouter: the model, which company runs it ('' is the cheapest), and dollars in a month, or null for no limit. */
  model: string; provider: string; limit: number | null;
  apiUrl: string; apiModel: string; localUrl: string; localModel: string; mcpUrl: string; mcpTool: string;
}
export type Failure = 'errYou' | 'errDay' | 'errSlow' | 'errBusy' | 'errBroken' | 'errSetup' | 'errKey' | 'errBad' | 'errOffline' | 'errAuth' | 'errCredit' | 'errLimit' | 'errLocal' | 'errCors' | 'errSaid' | 'noTool' | 'noSound' | 'mute';
export interface Answer { ja: string; translation: string; fix: { ja: string; why: string } | null; said?: string; model?: string; /** How many more the website gives today. */ left?: number }

// ---- Money ----

const month = () => new Date().toISOString().slice(0, 7);
export function spent(): number {
  try {
    const s = JSON.parse(localStorage.getItem('spent') ?? '{}') as { month?: string; usd?: number };
    return s.month === month() ? s.usd ?? 0 : 0;
  } catch {
    return 0;
  }
}
export const dollarsLeft = (limit: number | null) => limit === null || spent() < limit;
export function pay(usd: number) {
  try { localStorage.setItem('spent', JSON.stringify({ month: month(), usd: spent() + usd })); } catch { /* Then the provider's own limit has to do. */ }
}
export const dollars = (x: number) => `$${x && x < 0.1 ? x.toFixed(4) : x.toFixed(2)}`;

// ---- Keys. The app keeps them encrypted, and this page never sees them again. A website can only keep them in the browser. ----

const kept = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem('keys') ?? '{}') as Record<string, string>; } catch { return {}; } };
export const hasKey = (name: string) => inApp ? call<boolean>('hasSecret', name) : !!kept()[name];
export function setKey(name: string, value: string) {
  if (inApp) return void call('setSecret', { name, value });
  const all = kept();
  if (value) all[name] = value; else delete all[name];
  try { localStorage.setItem('keys', JSON.stringify(all)); } catch { /* A browser that keeps nothing. */ }
}
export const key = (name: string) => inApp ? hasKey(name) ? `{{${name}}}` : '' : kept()[name] ?? '';

// ---- Addresses ----

/** http://192.168.1.5:1234 is what people copy. The interface begins at /v1. */
export const address = (s: string) => { s = whole(s); return !s || /\/v\d+(beta)?(\/\w+)*$/.test(s) ? s : s + '/v1'; };
const home = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|\[)|\.(local|lan|home)$/;
export const whole = (s: string) => { s = s.trim().replace(/\/+$/, ''); return s && !/^https?:/.test(s) ? (home.test(s.split(/[:/]/)[0]!) ? 'http://' : 'https://') + s : s; };
/** Chrome lets a website talk to a computer at home only if the website says that it means to, and the person agrees. */
const webFetch: typeof fetch = (url, init) => {
  const u = new URL(String(url), location.href), near = u.protocol === 'http:' && home.test(u.hostname) && !/^(localhost|127\.)/.test(u.hostname);
  return fetch(url, near ? { ...init, targetAddressSpace: 'local' } as RequestInit : init);
};
export const reach = globalThis.APP ? nativeFetch : globalThis.PC ? pcFetch : webFetch;

// ---- Answers ----

const FREE: Record<string, Failure> = { you: 'errYou', day: 'errDay', slow: 'errSlow', busy: 'errBusy', setup: 'errSetup', key: 'errKey', bad: 'errBad' };
export class Refused extends Error {
  readonly why: Failure;
  /** The server's own words. */
  readonly said: string;
  constructor(why: Failure, said = '') { super(why); this.why = why; this.said = said; }
}
export interface Place { url: string; key: string; model: string; provider?: string }
/** Where the chosen one is, or null if something is still missing. */
export function place(c: Choice): Place | null {
  if (c.brain === 'own') return hasKey('openrouter') ? { url: OPENROUTER, key: key('openrouter'), model: c.model, provider: c.provider } : null;
  if (c.brain === 'api') return c.apiUrl && c.apiModel ? { url: address(c.apiUrl), key: key('api'), model: c.apiModel } : null;
  if (c.brain === 'local') return c.localUrl ? { url: address(c.localUrl), key: key('local'), model: c.localModel } : null;
  return null;
}
const servers = new Map<string, { mcp: Mcp; tools: Tool[] }>();
/** An MCP server and its tools. name: of its key. */
export async function mcpAt(address: string, name: string): Promise<{ mcp: Mcp; tools: Tool[] }> {
  const url = whole(address), k = key(name), id = `${url} ${k}`, had = servers.get(id);
  if (!url) throw new Refused('errSetup');
  if (had) return had;
  const mcp = new Mcp(url, k, reach), now = { mcp, tools: await mcp.tools() };
  servers.set(id, now);
  return now;
}

/** What went wrong, in words that help. */
export function refused(e: unknown, own: boolean): Refused {
  if (e instanceof Refused) return e;
  const b = e as { status?: number; words?: string; message?: string; kind?: string }, status = b.status ?? 0, said = b.words || (e instanceof BrainError ? '' : b.message ?? '');
  if (status === 401 || status === 403) return new Refused('errAuth');
  if (own && status === 402) return new Refused('errCredit');
  if (status === 429) return new Refused('errSlow');
  if (status) return new Refused('errSaid', `${status} ${said}`.trim().slice(0, 160));
  if (e instanceof BrainError && e.kind === 'nonsense') return new Refused('errBusy');
  return new Refused(!navigator.onLine && own ? 'errOffline' : inApp || onPc || own ? own ? 'errBusy' : 'errLocal' : 'errCors');
}

export async function answer(c: Choice, s: Settings, turns: Turn[], signal: AbortSignal): Promise<Answer> {
  if (c.brain === 'free') {
    let res: Response;
    try {
      res = await (inApp ? nativeFetch : fetch)(`${inApp ? SITE : ''}/api/talk`, { method: 'POST', signal, headers: { 'content-type': 'application/json', ...(inApp ? { origin: SITE } : {}) }, body: JSON.stringify({ ...s, turns }) });
    } catch (e) {
      if (signal.aborted) throw e;
      throw new Refused(navigator.onLine ? 'errBusy' : 'errOffline');
    }
    const o = await res.json().catch(() => ({ error: 'broken' })) as Answer & { error?: string; tried?: string[] };
    if (o.error) throw new Refused(FREE[o.error] ?? 'errBroken', o.tried?.join('\n'));
    return o;
  }
  const own = c.brain === 'own';
  try {
    let p: Provider;
    if (c.brain === 'mcp') {
      const { mcp, tools } = await mcpAt(c.mcpUrl, 'mcp'), tool = tools.find(t => t.name === c.mcpTool) ?? tools[0];
      if (!tool) throw new Refused('noTool');
      p = { url: 'mcp', model: tool.name, strict: true, fetch: mcp.asChat(tool), signal };
    } else {
      const at = place(c);
      if (!at) throw new Refused('errSetup');
      if (own && !dollarsLeft(c.limit)) throw new Refused('errLimit');
      p = { url: at.url, key: at.key, model: at.model, strict: true, fetch: reach, signal };
      if (own) {
        p.cost = pay;
        // Without a wish: always the cheapest that can do it. With one: nobody else.
        p.extra = { provider: c.provider ? { only: [c.provider], allow_fallbacks: false } : { sort: 'price' }, usage: { include: true } };
      }
    }
    return await ask(p, s, turns);
  } catch (e) {
    if (signal.aborted) throw e;
    throw refused(e, own);
  }
}

// ---- Lists for the settings ----

/** All models of a server that can talk. */
export async function models(url: string, name: string): Promise<string[]> {
  const k = url === OPENROUTER ? '' : key(name), res = await reach(`${url}/models`, { headers: k ? { authorization: `Bearer ${k}` } : {} });
  return ((await res.json()) as { data: { id: string }[] }).data.map(m => m.id).filter(id => !/embed|image|audio|tts|whisper|rerank|:batch|:tee/.test(id)).sort();
}
/** Who runs a model for OpenRouter, the cheapest first, with dollars for a million tokens in and out. */
export async function providers(model: string): Promise<{ id: string; name: string }[]> {
  const res = await reach(`${OPENROUTER}/models/${model.replace(/:\w+$/, '')}/endpoints`);
  const all = ((await res.json()) as { data: { endpoints: { provider_name: string; tag: string; pricing: { prompt: string; completion: string } }[] } }).data.endpoints;
  const per = (x: string) => `$${Number((Number(x) * 1e6).toPrecision(3))}`;
  // Our prompt is about five times as long as an answer.
  const cost = (p: { prompt: string; completion: string }) => 5 * Number(p.prompt) + Number(p.completion);
  return all.sort((a, b) => cost(a.pricing) - cost(b.pricing)).map(e => ({ id: e.tag, name: `${e.provider_name}${e.tag.includes('/') ? ` (${e.tag.split('/').slice(1).join(' ')})` : ''}: ${per(e.pricing.prompt)} / ${per(e.pricing.completion)}` }));
}
