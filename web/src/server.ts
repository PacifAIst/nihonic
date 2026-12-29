// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

/** The website's only server part: /api/talk and /api/voice. Cloudflare Pages runs it (web/dist/_worker.js); all other files go out as they are. */
import { MemoryGate, talk, voice } from '../../worker/api.ts';

interface Env { ASSETS: { fetch(req: Request): Promise<Response> }; OPENROUTER_KEY?: string; BRAIN_URL?: string; BRAIN_MODEL?: string; VOICE_MODEL?: string; DAILY_PER_VISITOR?: string }
let gate: MemoryGate | null = null, sounds: MemoryGate | null = null;

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const path = new URL(req.url).pathname, url = env.BRAIN_URL ?? 'https://openrouter.ai/api/v1', most = Number(env.DAILY_PER_VISITOR) || 20;
    if (path !== '/api/talk' && path !== '/api/voice') return env.ASSETS.fetch(req);
    if (req.method !== 'POST') return new Response('Not found', { status: 404 });
    if (path === '/api/voice') return voice(req, env.OPENROUTER_KEY && env.VOICE_MODEL ? { url, model: env.VOICE_MODEL, key: env.OPENROUTER_KEY } : null, sounds ??= new MemoryGate(most));
    gate ??= new MemoryGate(most);
    return talk(req, env.OPENROUTER_KEY ? { url, model: env.BRAIN_MODEL ?? 'openrouter/free', key: env.OPENROUTER_KEY } : null, gate);
  },
};
