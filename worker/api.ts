// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

/**
 * What the website asks for. It sends level, tone, language and the conversation, never a prompt, so the key behind it
 * is of no use for anything but Japanese lessons. No Cloudflare in here, so that it runs in ordinary tests.
 */
import { BrainError, race, type Provider } from '../brain/client.ts';
import type { Settings, Turn } from '../brain/contract.ts';
import { LEVELS, TONES } from './chat.ts';

/** you: this visitor's share of today. day: everybody's. slow: too fast. */
export type Refusal = 'you' | 'day' | 'slow';
/** setup: the owner has not put in a key yet. key: OpenRouter doesn't take it. */
export type Failure = Refusal | 'bad' | 'busy' | 'setup' | 'key';
export interface Gate {
  enter(visitor: string): Promise<{ left: number } | { no: Refusal }>;
  /** Nothing came of it, so it does not count for the visitor. */
  giveBack(visitor: string): Promise<void>;
  /** OpenRouter says that today's free answers are gone. */
  closeDay(): Promise<void>;
}

const STATUS: Record<Failure, number> = { bad: 400, you: 429, day: 429, slow: 429, busy: 503, setup: 503, key: 503 };
const MOST_TURNS = 12, LONGEST = 500, BIGGEST = 24_000;

export function parse(text: string): { settings: Settings; turns: Turn[] } | null {
  let o: any;
  try { o = JSON.parse(text); } catch { return null; }
  if (!o || !LEVELS.includes(o.level) || !TONES.includes(o.tone) || typeof o.language !== 'string' || !/^[a-z]{2,3}$/.test(o.language)) return null;
  if (o.nudge !== undefined && ![1, 2, 3].includes(o.nudge)) return null;
  if (!Array.isArray(o.turns) || !o.turns.length && !o.nudge || o.turns.length > MOST_TURNS) return null;
  const turns: Turn[] = [];
  for (const t of o.turns) {
    if (!t || (t.role !== 'user' && t.role !== 'assistant') || typeof t.text !== 'string') return null;
    const said = t.text.trim();
    if (!said || said.length > (t.role === 'user' ? LONGEST : 2 * LONGEST)) return null;
    turns.push({ role: t.role, text: said });
  }
  if (!o.nudge && turns[turns.length - 1]!.role !== 'user') return null;
  return { settings: { level: o.level, tone: o.tone, language: o.language, ...(o.nudge ? { nudge: o.nudge } : {}) }, turns };
}

/** Whoever has an IPv6 address usually has 18 quintillion of them. */
export const network = (ip: string) => ip.includes(':') ? ip.split(':').slice(0, 4).join(':') : ip;

export async function talk(req: Request, brain: Provider[] | null, gate: Gate): Promise<Response> {
  const no = (error: Failure, tried?: string[]) => Response.json({ error, tried }, { status: STATUS[error], headers: { 'cache-control': 'no-store' } });
  // Browsers always say where a request comes from. Other websites can't use the key through their visitors.
  if (req.headers.get('origin') !== new URL(req.url).origin) return no('bad');
  const text = await req.text();
  const wish = text.length <= BIGGEST ? parse(text) : null;
  if (!wish) return no('bad');
  if (!brain) return no('setup');
  const visitor = network(req.headers.get('cf-connecting-ip') ?? '');
  const pass = await gate.enter(visitor);
  if ('no' in pass) return no(pass.no);
  try {
    const { ja, translation, fix, said, model } = await race(brain, wish.settings, wish.turns);
    return Response.json({ ja, translation, fix, said, model, left: pass.left }, { headers: { 'cache-control': 'no-store' } });
  } catch (e) {
    const kind = e instanceof BrainError ? e.kind : 'busy';
    const tried = e instanceof BrainError ? e.tried : [];
    console.error('site', String(e), tried.join(' | '));
    await gate.giveBack(visitor);
    if (kind === 'quota') {
      await gate.closeDay();
      return no('day');
    }
    return no(kind === 'auth' ? 'key' : 'busy', tried);
  }
}

/**
 * Shares the free answers of a day between the visitors, in the memory of the server. It knows visitors only as a hash with a
 * random salt, and both are gone at midnight UTC, when OpenRouter starts counting again too. Cloudflare may run several copies
 * or restart one, so somebody can get a few answers more. That costs nothing: OpenRouter's own limit is the one that counts.
 */
export class MemoryGate implements Gate {
  private day = '';
  private salt = '';
  private closed = false;
  private used = new Map<string, number>();
  private counter = new Counter();
  private readonly most: number;
  private readonly now: () => number;
  constructor(most: number, now: () => number = Date.now) { this.most = most; this.now = now; }

  async enter(visitor: string): Promise<{ left: number } | { no: Refusal }> {
    const id = await this.id(visitor), used = this.used.get(id) ?? 0;
    if (this.closed) return { no: 'day' };
    if (used >= this.most) return { no: 'you' };
    if (!this.counter.tick(id, this.now())) return { no: 'slow' };
    this.used.set(id, used + 1);
    return { left: this.most - used - 1 };
  }
  async giveBack(visitor: string): Promise<void> {
    const id = await this.id(visitor);
    this.used.set(id, Math.max(0, (this.used.get(id) ?? 0) - 1));
  }
  async closeDay(): Promise<void> { this.closed = true; }

  private async id(visitor: string): Promise<string> {
    const day = new Date(this.now()).toISOString().slice(0, 10);
    if (day !== this.day || this.used.size > 50_000) {
      if (day !== this.day) this.closed = false;
      this.day = day;
      this.salt = crypto.randomUUID();
      this.used.clear();
    }
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(this.salt + visitor));
    return String.fromCharCode(...new Uint8Array(hash).slice(0, 12));
  }
}

/** What we need of Cloudflare's database D1. */
export interface Db { prepare(sql: string): { bind(...v: unknown[]): { run(): Promise<{ meta: { changes: number } }>; first<T>(): Promise<T | null> } } }
const DAY = 86_400_000;

/**
 * Counts in a database, because a paid model costs money: so many answers in 24 hours for one visitor, and for all together. All
 * copies of the server see the same numbers. Visitors are only a hash that can't be made without the secret, and gone after a day.
 */
export class DbGate implements Gate {
  private readonly db: Db;
  private readonly secret: string;
  private readonly most: number;
  private readonly all: number;
  private readonly now: () => number;
  constructor(db: Db, secret: string, most: number, all: number, now: () => number = Date.now) { this.db = db; this.secret = secret; this.most = most; this.all = all; this.now = now; }

  async enter(visitor: string): Promise<{ left: number } | { no: Refusal }> {
    const id = await this.id(visitor), now = this.now();
    await this.db.prepare('DELETE FROM asked WHERE at <= ?1').bind(now - DAY).run();
    // One statement, so that two requests at the same moment can't both be the last one.
    const { meta } = await this.db.prepare('INSERT INTO asked (who, at) SELECT ?1, ?2 WHERE (SELECT COUNT(*) FROM asked WHERE who = ?1) < ?3 AND (SELECT COUNT(*) FROM asked) < ?4')
      .bind(id, now, this.most, this.all).run();
    const used = (await this.db.prepare('SELECT COUNT(*) AS n FROM asked WHERE who = ?1').bind(id).first<{ n: number }>())?.n ?? 0;
    return meta.changes ? { left: Math.max(0, this.most - used) } : { no: used >= this.most ? 'you' : 'day' };
  }
  async giveBack(visitor: string): Promise<void> {
    await this.db.prepare('DELETE FROM asked WHERE rowid = (SELECT MAX(rowid) FROM asked WHERE who = ?1)').bind(await this.id(visitor)).run();
  }
  async closeDay(): Promise<void> { /* The paid model goes on. */ }

  private async id(visitor: string): Promise<string> {
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${this.secret}|${visitor}`));
    return [...new Uint8Array(hash).slice(0, 16)].map(x => x.toString(16).padStart(2, '0')).join('');
  }
}

/** Not too fast for the free models: so many a minute for one, and for all. */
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
