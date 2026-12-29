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

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    if (new URL(req.url).pathname !== '/api/talk') return env.ASSETS.fetch(req);
    if (req.method !== 'POST') return new Response('Not found', { status: 404 });
    const most = Number(env.DAILY_PER_VISITOR) || 8;
    if (env.DB && env.OPENROUTER_KEY) gate = new DbGate(env.DB, env.OPENROUTER_KEY, most, Number(env.DAILY_FOR_ALL) || 2000);
    gate ??= new MemoryGate(most);
    return talk(req, env.OPENROUTER_KEY ? houseModels(env) : null, gate);
  },
};
