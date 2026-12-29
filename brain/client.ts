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
  fetch?: typeof fetch;
  /** Gets what every request cost, in dollars, if the provider says so. OpenRouter does. */
  cost?(usd: number): void;
  signal?: AbortSignal;
}

export type Trouble = 'quota' | 'busy' | 'auth' | 'nonsense';

export class BrainError extends Error {
  readonly kind: Trouble;
  constructor(kind: Trouble, detail: string) {
    super(`${kind}: ${detail}`);
    this.kind = kind;
  }
}

export interface Answer extends Reply { model: string; /** What is still not right. */ flaws: string[] }

export async function ask(p: Provider, s: Settings, turns: Turn[]): Promise<Answer> {
  const said = turns.filter(t => t.role === 'user').pop()?.text ?? '';
  const first = messages(s, turns);
  let sent = first;
  let best: { reply: Reply; problems: Problem[]; model: string } | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    let got: { text: string; model: string };
    try {
      got = await call(p, sent, attempt === 0 ? 0.7 : 0);
    } catch (e) {
      // A reply with a small flaw beats an error message.
      if (best) break;
      if (attempt === 0 && e instanceof BrainError && e.kind === 'busy') continue;
      throw e;
    }
    const { reply, problems } = read(got.text, s.tone);
    if (reply && (!best || problems.length < best.problems.length)) best = { reply, problems, model: got.model };
    if (reply && (!problems.length || !p.strict)) break;
    sent = [...first, { role: 'assistant', content: got.text.slice(0, 4000) },
      { role: 'user', content: `Your JSON has these problems: ${problems.map(x => x.text).join('; ')}. Send the whole JSON object again with only these fixed.` }];
  }
  if (!best) throw new BrainError('nonsense', 'no usable answer after two attempts');
  return { ...dropEmptyFix(best.reply, said), model: best.model, flaws: best.problems.map(x => x.text) };
}

async function call(p: Provider, msgs: Message[], temperature: number): Promise<{ text: string; model: string }> {
  let res: Response;
  try {
    res = await (p.fetch ?? fetch)(`${p.url.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(p.key ? { authorization: `Bearer ${p.key}` } : {}) },
      body: JSON.stringify({
        model: p.model,
        messages: msgs,
        temperature,
        // Generous, because some free models think before they answer.
        max_tokens: 3000,
        response_format: { type: 'json_schema', json_schema: { name: 'reply', strict: true, schema: SCHEMA } },
      }),
      signal: p.signal ?? AbortSignal.timeout(p.timeoutMs ?? 40_000),
    });
  } catch (e) {
    if (p.signal?.aborted) throw e;
    throw new BrainError('busy', String(e));
  }
  const body = await res.text();
  if (!res.ok) {
    const detail = `HTTP ${res.status} ${body.slice(0, 300)}`;
    if (res.status === 429) throw new BrainError(/per-day|daily|quota/i.test(body) ? 'quota' : 'busy', detail);
    if (res.status === 402) throw new BrainError('quota', detail);
    throw new BrainError(res.status === 401 || res.status === 403 ? 'auth' : 'busy', detail);
  }
  try {
    const o = JSON.parse(body) as { usage?: { cost?: number }; model?: string; error?: { message?: string }; choices?: { message?: { content?: string | null } }[] };
    if (typeof o.usage?.cost === 'number') p.cost?.(o.usage.cost);
    const text = o.choices?.[0]?.message?.content;
    if (typeof text === 'string' && text) return { text, model: o.model ?? p.model };
    throw new BrainError('busy', o.error?.message ?? 'empty answer');
  } catch (e) {
    throw e instanceof BrainError ? e : new BrainError('busy', 'the server did not send JSON');
  }
}
