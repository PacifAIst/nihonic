// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

/** The website's only server part: /api/talk. Cloudflare Pages runs it (web/dist/_worker.js); all other files go out as they are. */
import { MemoryGate, talk } from '../../worker/api.ts';

interface Env { ASSETS: { fetch(req: Request): Promise<Response> }; OPENROUTER_KEY?: string; BRAIN_URL?: string; BRAIN_MODEL?: string; DAILY_PER_VISITOR?: string }
let gate: MemoryGate | null = null;

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    if (new URL(req.url).pathname !== '/api/talk') return env.ASSETS.fetch(req);
    if (req.method !== 'POST') return new Response('Not found', { status: 404 });
    gate ??= new MemoryGate(Number(env.DAILY_PER_VISITOR) || 20);
    // Every try gets another free model at random. Some think for a minute, so the first one doesn't get long.
    return talk(req, env.OPENROUTER_KEY ? { url: env.BRAIN_URL ?? 'https://openrouter.ai/api/v1', model: env.BRAIN_MODEL ?? 'openrouter/free', key: env.OPENROUTER_KEY, timeoutMs: [22_000, 35_000], extra: { reasoning: { effort: 'low' } } } : null, gate);
  },
};
