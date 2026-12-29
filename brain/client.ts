// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

import { dropEmptyFix, read, SCHEMA, type Problem, type Reply, type Settings, type Turn } from './contract.ts';
import { messages, type Message } from './prompt.ts';

/** Anything that speaks the OpenAI protocol: OpenRouter, LM Studio, Ollama. */
export interface Provider {
  /** Up to and including /v1 */
  url: string;
  key?: string;
  model: string;
  /** Ask a second time for wrong tone and missing readings too. Off where every request counts against a free quota. */
  strict?: boolean;
  timeoutMs?: number;
  /** No second try. */
  once?: boolean;
  fetch?: typeof fetch;
  /** Gets what every request cost, in dollars, if the provider says so. OpenRouter does. */
  cost?(usd: number): void;
  signal?: AbortSignal;
  /** More for the body of the request, such as which company behind OpenRouter should answer. */
  extra?: Record<string, unknown>;
}

export type Trouble = 'quota' | 'busy' | 'auth' | 'nonsense';

export class BrainError extends Error {
  readonly kind: Trouble;
  /** What HTTP said, and the server in its own words. 0: no answer at all. */
  readonly status: number;
  readonly words: string;
  /** Every try: which model, what went wrong, and after how many seconds. */
  tried: string[] = [];
  constructor(kind: Trouble, detail: string, status = 0, words = '') {
    super(`${kind}: ${detail}`);
    this.kind = kind;
    this.status = status;
    this.words = words;
  }
}

export interface Answer extends Reply { model: string; /** What is still not right. */ flaws: string[] }

export async function ask(p: Provider, s: Settings, turns: Turn[]): Promise<Answer> {
  const said = turns.filter(t => t.role === 'user').pop()?.text ?? '';
  const first = messages(s, turns), tried: string[] = [];
  let sent = first, plain = false;
  let best: { reply: Reply; problems: Problem[]; model: string } | null = null;
  for (let attempt = 0; attempt < (p.once ? 1 : 2); attempt++) {
    let got: { text: string; model: string };
    const began = Date.now(), log = (model: string, what: string) => tried.push(`${model}: ${what.replace(/\s+/g, ' ').slice(0, 160)}, ${Math.round((Date.now() - began) / 100) / 10} s`);
    try {
      got = await call(p, sent, attempt === 0 ? 0.7 : 0, plain);
    } catch (e) {
      if (e instanceof BrainError) { log(p.model, e.status ? `HTTP ${e.status} ${e.words}` : e.message); e.tried = tried; }
      // A reply with a small flaw beats an error message.
      if (best) break;
      // 403 can also mean that one company behind OpenRouter did not want this request.
      if (!p.once && attempt === 0 && e instanceof BrainError && (e.kind === 'busy' || e.status === 403)) {
        // Not every server knows all options. The prompt alone says everything too.
        plain = e.status === 400 || e.status === 422;
        continue;
      }
      throw e;
    }
    const { reply, problems } = read(got.text, s.tone);
    if (!reply) log(got.model, `nonsense: ${got.text}`);
    if (reply && (!best || problems.length < best.problems.length)) best = { reply, problems, model: got.model };
    if (reply && (!problems.length || !p.strict)) break;
    sent = [...first, { role: 'assistant', content: got.text.slice(0, 4000) },
      { role: 'user', content: `Your JSON has these problems: ${problems.map(x => x.text).join('; ')}. Send the whole JSON object again with only these fixed.` }];
  }
  if (!best) throw Object.assign(new BrainError('nonsense', 'no usable answer'), { tried });
  return { ...s.nudge ? { ...best.reply, fix: null, said: '' } : dropEmptyFix(best.reply, said), model: best.model, flaws: best.problems.map(x => x.text) };
}

async function call(p: Provider, msgs: Message[], temperature: number, plain: boolean): Promise<{ text: string; model: string }> {
  let res: Response, body: string;
  try {
    res = await (p.fetch ?? fetch)(`${p.url.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(p.key ? { authorization: `Bearer ${p.key}` } : {}) },
      body: JSON.stringify({
        model: p.model,
        messages: msgs,
        // Generous, because some free models think before they answer.
        ...(plain ? {} : { temperature, max_tokens: 3000, response_format: { type: 'json_schema', json_schema: { name: 'reply', strict: true, schema: SCHEMA } } }),
        ...p.extra,
      }),
      signal: p.signal ?? AbortSignal.timeout(p.timeoutMs ?? 40_000),
    });
    // OpenRouter says 200 at once and sends the answer much later, so time can also run out here.
    body = await res.text();
  } catch (e) {
    if (p.signal?.aborted) throw e;
    throw new BrainError('busy', String(e));
  }
  if (!res.ok) {
    const detail = `HTTP ${res.status} ${body.slice(0, 300)}`;
    let words = '';
    try { const o = JSON.parse(body) as { error?: { message?: string; metadata?: { raw?: unknown } } | string; message?: string }, raw = typeof o.error === 'object' ? o.error?.metadata?.raw : ''; words = [(typeof o.error === 'object' ? o.error?.message : o.error) ?? o.message, typeof raw === 'string' && raw.slice(0, 120)].filter(Boolean).join(': '); } catch { /* Then only the number. */ }
    if (res.status === 429) throw new BrainError(/per-day/i.test(body) ? 'quota' : 'busy', detail, 429, words);
    if (res.status === 402) throw new BrainError('quota', detail, 402, words);
    throw new BrainError(res.status === 401 || res.status === 403 ? 'auth' : 'busy', detail, res.status, words);
  }
  try {
    const o = JSON.parse(body) as { usage?: { cost?: number }; model?: string; error?: { message?: string }; choices?: { message?: { content?: string | null } }[] };
    if (typeof o.usage?.cost === 'number') p.cost?.(o.usage.cost);
    const text = o.choices?.[0]?.message?.content;
    if (typeof text === 'string' && text) return { text, model: o.model ?? p.model };
    throw new BrainError('busy', o.error?.message ?? 'empty answer', o.error ? 502 : 0, o.error?.message ?? '');
  } catch (e) {
    throw e instanceof BrainError ? e : new BrainError('busy', 'the server did not send JSON');
  }
}

/**
 * The models that the server pays for or gets for free, from its vars: BRAIN_MODEL names them, separated by commas. A paid one goes to
 * the cheapest company that can do the schema. Few free models take a schema, so for them the prompt has to do. Nobody thinks aloud first.
 */
export function houseModels(env: { BRAIN_URL?: string; BRAIN_MODEL?: string; OPENROUTER_KEY?: string }): Provider[] {
  return (env.BRAIN_MODEL ?? 'openrouter/free').split(',').map(s => s.trim()).map(model => {
    const free = /:free$|^openrouter\//.test(model);
    return {
      url: env.BRAIN_URL ?? 'https://openrouter.ai/api/v1', model, timeoutMs: 40_000, ...(env.OPENROUTER_KEY ? { key: env.OPENROUTER_KEY } : {}),
      // The router may pick a model that can't do without thinking.
      ...(free ? { once: true } : { strict: true }),
      extra: { reasoning: { effort: model === 'openrouter/free' ? 'low' : 'none' }, ...(free ? { response_format: { type: 'json_object' } } : { provider: { sort: 'price', require_parameters: true } }) },
    };
  });
}

/** If one refuses, the next is asked at once; if it is silent, after a while. The first good answer counts. */
export function race(all: Provider[], s: Settings, turns: Turn[], patience = 10_000): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const tried: string[] = [], stops: (() => void)[] = [];
    let next = 0, running = 0, over = false, timer: ReturnType<typeof setTimeout> | undefined;
    const end = () => { over = true; clearTimeout(timer); for (const stop of stops) stop(); };
    const start = () => {
      clearTimeout(timer);
      const p = all[next++];
      if (!p) return;
      running++;
      const stop = new AbortController(), late = setTimeout(() => stop.abort(), p.timeoutMs ?? 40_000), began = Date.now();
      stops.push(() => { clearTimeout(late); stop.abort(); });
      timer = setTimeout(start, patience);
      ask({ ...p, signal: stop.signal }, s, turns).then(a => { if (!over) { end(); resolve(a); } }, (e: unknown) => {
        clearTimeout(late);
        running--;
        if (over) return;
        const known = e instanceof BrainError ? e : new BrainError('busy', stop.signal.aborted ? 'too slow' : String(e));
        tried.push(...known.tried.length ? known.tried : [`${p.model}: ${known.message}, ${Math.round((Date.now() - began) / 1000)} s`]);
        known.tried = tried;
        // The key is the same for all of them, and so is what free models allow in a day. An empty purse only stops the paid ones.
        if (known.status === 401 || known.kind === 'quota' && known.status !== 402) next = all.length;
        if (next < all.length) start(); else if (!running) { end(); reject(known); }
      });
    };
    start();
  });
}
