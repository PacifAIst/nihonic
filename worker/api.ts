// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

/**
 * What the website asks for. It sends level, tone, language and the conversation, never a prompt, so the key behind it
 * is of no use for anything but Japanese lessons. No Cloudflare in here, so that it runs in ordinary tests.
 */
import { ask, BrainError, type Provider } from '../brain/client.ts';
import type { Settings, Turn } from '../brain/contract.ts';
import { LEVELS, TONES } from './chat.ts';

/** you: this visitor's share of today. day: everybody's. slow: too fast. */
export type Refusal = 'you' | 'day' | 'slow';
export type Failure = Refusal | 'bad' | 'busy' | 'broken';
export interface Gate {
  enter(visitor: string): Promise<{ left: number } | { no: Refusal }>;
  /** Nothing came of it, so it does not count for the visitor. */
  giveBack(visitor: string): Promise<void>;
  /** OpenRouter says that today's free answers are gone. */
  closeDay(): Promise<void>;
}

const STATUS: Record<Failure, number> = { bad: 400, you: 429, day: 429, slow: 429, busy: 503, broken: 500 };
const MOST_TURNS = 12, LONGEST = 500, BIGGEST = 24_000;

export function parse(text: string): { settings: Settings; turns: Turn[] } | null {
  let o: any;
  try { o = JSON.parse(text); } catch { return null; }
  if (!o || !LEVELS.includes(o.level) || !TONES.includes(o.tone) || typeof o.language !== 'string' || !/^[a-z]{2,3}$/.test(o.language)) return null;
  if (!Array.isArray(o.turns) || !o.turns.length || o.turns.length > MOST_TURNS) return null;
  const turns: Turn[] = [];
  for (const t of o.turns) {
    if (!t || (t.role !== 'user' && t.role !== 'assistant') || typeof t.text !== 'string') return null;
    const said = t.text.trim();
    if (!said || said.length > (t.role === 'user' ? LONGEST : 2 * LONGEST)) return null;
    turns.push({ role: t.role, text: said });
  }
  if (turns[turns.length - 1]!.role !== 'user') return null;
  return { settings: { level: o.level, tone: o.tone, language: o.language }, turns };
}

/** Whoever has an IPv6 address usually has 18 quintillion of them. */
export const network = (ip: string) => ip.includes(':') ? ip.split(':').slice(0, 4).join(':') : ip;

export async function talk(req: Request, brain: Provider | null, gate: Gate): Promise<Response> {
  const no = (error: Failure) => Response.json({ error }, { status: STATUS[error], headers: { 'cache-control': 'no-store' } });
  // Browsers always say where a request comes from. Other websites can't use the key through their visitors.
  if (req.headers.get('origin') !== new URL(req.url).origin) return no('bad');
  const text = await req.text();
  const wish = text.length <= BIGGEST ? parse(text) : null;
  if (!wish) return no('bad');
  if (!brain) return no('broken');
  const visitor = network(req.headers.get('cf-connecting-ip') ?? '');
  const pass = await gate.enter(visitor);
  if ('no' in pass) return no(pass.no);
  try {
    const { ja, translation, fix } = await ask(brain, wish.settings, wish.turns);
    return Response.json({ ja, translation, fix, left: pass.left }, { headers: { 'cache-control': 'no-store' } });
  } catch (e) {
    const kind = e instanceof BrainError ? e.kind : 'auth';
    console.error('site', String(e));
    await gate.giveBack(visitor);
    if (kind === 'quota') {
      await gate.closeDay();
      return no('day');
    }
    return no(kind === 'auth' ? 'broken' : 'busy');
  }
}

/** Counts in memory; the Durable Object in index.ts keeps what must survive a restart. */
export class Counter {
  private recent = new Map<string, number[]>();
  private all: number[] = [];
  readonly perMinute: number;
  readonly allPerMinute: number;
  constructor(perMinute = 6, allPerMinute = 18) {
    this.perMinute = perMinute;
    this.allPerMinute = allPerMinute;
  }
  /** False if this one comes too fast. */
  tick(who: string, now: number): boolean {
    const fresh = (l: number[]) => l.filter(t => now - t < 60_000);
    this.all = fresh(this.all);
    const mine = fresh(this.recent.get(who) ?? []);
    if (this.recent.size > 5000) this.recent.clear();
    if (mine.length >= this.perMinute || this.all.length >= this.allPerMinute) return false;
    this.recent.set(who, [...mine, now]);
    this.all.push(now);
    return true;
  }
}
