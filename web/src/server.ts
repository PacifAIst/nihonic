// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

/** The website's only server part: /api/talk. Cloudflare Pages runs it (web/dist/_worker.js); all other files go out as they are. */
import { houseModels } from '../../brain/client.ts';
import { DbGate, MemoryGate, talk, type Db, type Gate } from '../../worker/api.ts';

interface Env {
  ASSETS: { fetch(req: Request): Promise<Response> }; DB?: Db; OPENROUTER_KEY?: string; BRAIN_URL?: string; BRAIN_MODEL?: string;
  /** Answers in 24 hours, for one visitor and for all together. */
  DAILY_PER_VISITOR?: string; DAILY_FOR_ALL?: string;
}
let gate: Gate | null = null;

/** An answer somebody found offensive: the text and the time, nothing about who sent it. At most 200 a day. */
async function report(req: Request, db: Db): Promise<Response> {
  const body = await req.json().catch(() => null) as { text?: unknown } | null, text = typeof body?.text === 'string' ? body.text.trim().slice(0, 1000) : '';
  if (!text) return new Response('Bad request', { status: 400 });
  await db.prepare('INSERT INTO reports (at, text) SELECT ?1, ?2 WHERE (SELECT COUNT(*) FROM reports WHERE at > ?1 - 86400000) < 200').bind(Date.now(), text).run();
  return new Response(null, { status: 204 });
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const path = new URL(req.url).pathname;
    if (path === '/api/report' && req.method === 'POST' && env.DB) return report(req, env.DB);
    if (path !== '/api/talk') return env.ASSETS.fetch(req);
    if (req.method !== 'POST') return new Response('Not found', { status: 404 });
    const most = Number(env.DAILY_PER_VISITOR) || 8;
    if (env.DB && env.OPENROUTER_KEY) gate = new DbGate(env.DB, env.OPENROUTER_KEY, most, Number(env.DAILY_FOR_ALL) || 2000);
    gate ??= new MemoryGate(most);
    return talk(req, env.OPENROUTER_KEY ? houseModels(env) : null, gate);
  },
};
