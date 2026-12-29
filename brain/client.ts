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
  /** For the first try and for the second. */
  timeoutMs?: [number, number];
  fetch?: typeof fetch;
  /** Gets what every request cost, in dollars, if the provider says so. OpenRouter does. */
  cost?(usd: number): void;
  signal?: AbortSignal;
  /** More for the body of the request, such as which company behind OpenRouter should answer. */
  extra?: Record<string, unknown>;
  /** What is different the second time, such as the model. */
  again?: Pick<Provider, 'model' | 'extra'>;
}

/**
 * The free models of OpenRouter. First those that BRAIN_MODEL names, separated by commas: OpenRouter takes the next one if the
 * first is overloaded. Then whichever is free (openrouter/free). A strict schema would leave only a few models, and those
 * think for a minute before they answer. Plain JSON is enough, because the prompt says what belongs in it.
 */
export function freeModels(env: { BRAIN_URL?: string; BRAIN_MODEL?: string; OPENROUTER_KEY?: string }): Provider {
  const [model, ...more] = (env.BRAIN_MODEL ?? 'openrouter/free').split(',').map(s => s.trim()), json = { response_format: { type: 'json_object' } };
  return {
    url: env.BRAIN_URL ?? 'https://openrouter.ai/api/v1', model: model!, timeoutMs: [20_000, 35_000], ...(env.OPENROUTER_KEY ? { key: env.OPENROUTER_KEY } : {}),
    extra: more.length ? { ...json, models: more } : json, again: { model: 'openrouter/free', extra: { ...json, reasoning: { effort: 'low' } } },
  };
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
  for (let attempt = 0; attempt < 2; attempt++) {
    let got: { text: string; model: string };
    const now = attempt ? { ...p, ...p.again } : p, began = Date.now(), log = (model: string, what: string) => tried.push(`${model}: ${what.replace(/\s+/g, ' ').slice(0, 160)}, ${Math.round((Date.now() - began) / 100) / 10} s`);
    try {
      got = await call(now, sent, attempt === 0 ? 0.7 : 0, plain, (p.timeoutMs ?? [40_000, 40_000])[attempt]!);
    } catch (e) {
      if (e instanceof BrainError) { log(now.model, e.status ? `HTTP ${e.status} ${e.words}` : e.message); e.tried = tried; }
      // A reply with a small flaw beats an error message.
      if (best) break;
      // 403 can also mean that one company behind OpenRouter did not want this request.
      if (attempt === 0 && e instanceof BrainError && (e.kind === 'busy' || e.status === 403)) {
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
  if (!best) throw Object.assign(new BrainError('nonsense', 'no usable answer after two attempts'), { tried });
  return { ...s.nudge ? { ...best.reply, fix: null, said: '' } : dropEmptyFix(best.reply, said), model: best.model, flaws: best.problems.map(x => x.text) };
}

async function call(p: Provider, msgs: Message[], temperature: number, plain: boolean, timeout: number): Promise<{ text: string; model: string }> {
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
      signal: p.signal ?? AbortSignal.timeout(timeout),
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
    if (res.status === 429) throw new BrainError(/per-day|daily|quota/i.test(body) ? 'quota' : 'busy', detail, 429, words);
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
