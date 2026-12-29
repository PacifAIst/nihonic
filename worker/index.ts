// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

import { DurableObject } from 'cloudflare:workers';
import type { Provider } from '../brain/client.ts';
import { escapeHtml } from '../brain/contract.ts';
import type { State } from './chat.ts';
import { chatOf, connect, handle, hookSecret, Telegram, type Update } from './telegram.ts';

export interface Env {
  CHAT: DurableObjectNamespace<Chat>;
  AI?: Ai;
  /** Secrets */
  TELEGRAM_TOKEN?: string;
  OPENROUTER_KEY?: string;
  /** Settings, in wrangler.jsonc */
  BRAIN_URL: string;
  BRAIN_MODEL: string;
  DAILY_PER_CHAT: string;
  DONATE_URL: string;
}

const LOGO = '<svg width="72" xmlns="http://www.w3.org/2000/svg" viewBox="24 20 66 68" role="img" aria-label="Nihonic"><g fill="none" stroke="#111" stroke-width="10.5" stroke-linecap="round"><path d="M33.5 29.5C29.5 45 29.5 63 33.5 78.5"/><path d="M51.5 33.5C60.5 36 70.5 36 79.5 33"/><path d="M50 63.5C49.5 77 65 81 80.5 75.5"/></g><circle cx="66" cy="54.5" r="9.2" fill="#D7002A"/></svg>';
const MONTH = 30 * 24 * 3600_000;

/**
 * One per chat. It writes a message down and lets Telegram go at once; its alarm then does the slow part. So Telegram
 * never waits for the AI, messages stay in order, and none gets lost if the machine restarts in between.
 */
export class Chat extends DurableObject<Env> {
  async receive(u: Update): Promise<void> {
    const last = await this.ctx.storage.get<number>('last') ?? -1;
    // Telegram sends an update again if it isn't sure that we got it.
    if (u.update_id <= last) return;
    await this.ctx.storage.put({ last: u.update_id, [`in:${String(u.update_id).padStart(15, '0')}`]: u, seen: Date.now() });
    await this.ctx.storage.setAlarm(Date.now());
  }

  override async alarm(): Promise<void> {
    for (;;) {
      const next = [...await this.ctx.storage.list<Update>({ prefix: 'in:', limit: 1 })][0];
      if (!next) break;
      // Off the list first: a message that crashes us must not come back forever.
      await this.ctx.storage.delete(next[0]);
      try {
        await this.ctx.storage.put('state', await handle(next[1], await this.ctx.storage.get<State>('state'), this.tools()));
      } catch (e) {
        console.error('update', String(e));
      }
    }
    const seen = await this.ctx.storage.get<number>('seen') ?? 0;
    if (Date.now() - seen >= MONTH) await this.ctx.storage.deleteAll();
    else await this.ctx.storage.setAlarm(seen + MONTH);
  }

  private tools() {
    const { env } = this;
    return {
      telegram: new Telegram(env.TELEGRAM_TOKEN!),
      brain: brainOf(env),
      limits: { daily: Number(env.DAILY_PER_CHAT) || 20, donate: env.DONATE_URL },
      hear: env.AI ? (sound: ArrayBuffer) => hear(env.AI!, sound) : null,
    };
  }
}

const brainOf = (env: Env): Provider => ({ url: env.BRAIN_URL, model: env.BRAIN_MODEL, ...(env.OPENROUTER_KEY ? { key: env.OPENROUTER_KEY } : {}) });

async function hear(ai: Ai, sound: ArrayBuffer): Promise<string> {
  let binary = '';
  const bytes = new Uint8Array(sound);
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const out = await ai.run('@cf/openai/whisper-large-v3-turbo', { audio: btoa(binary), language: 'ja', vad_filter: true });
  return (out as { text?: string }).text ?? '';
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === '/telegram' && req.method === 'POST') return telegram(req, env);
    if (url.pathname === '/telegram/connect' && req.method === 'GET') return connectPage(url.origin, env);
    if (url.pathname === '/') return page('Nihonic', '<p>The Telegram bot runs here.</p><p><a href="/telegram/connect">Connect the bot</a></p>', env);
    return new Response('Not found', { status: 404 });
  },
} satisfies ExportedHandler<Env>;

async function telegram(req: Request, env: Env): Promise<Response> {
  if (!env.TELEGRAM_TOKEN) return new Response('Not set up', { status: 503 });
  const given = new TextEncoder().encode(req.headers.get('x-telegram-bot-api-secret-token') ?? '');
  const real = new TextEncoder().encode(await hookSecret(env.TELEGRAM_TOKEN));
  if (given.byteLength !== real.byteLength || !crypto.subtle.timingSafeEqual(given, real)) return new Response('Forbidden', { status: 403 });
  const update = await req.json<Update>();
  const chat = chatOf(update);
  if (chat !== null) await env.CHAT.get(env.CHAT.idFromName(`telegram:${chat}`)).receive(update);
  return new Response('ok');
}

async function connectPage(origin: string, env: Env): Promise<Response> {
  const missing = (['TELEGRAM_TOKEN', 'OPENROUTER_KEY'] as const).filter(k => !env[k]);
  if (missing.length) return page('Almost there', `<p>Add these secrets to the Worker, then reload this page:</p><p><b>${missing.join('<br>')}</b></p>`, env, 503);
  try {
    const name = await connect(new Telegram(env.TELEGRAM_TOKEN!), env.TELEGRAM_TOKEN!, origin);
    return page('Connected', `<p>Your bot is ready: <a href="https://t.me/${escapeHtml(name)}">t.me/${escapeHtml(name)}</a></p>`, env);
  } catch (e) {
    return page('Telegram said no', `<p>${escapeHtml(String(e))}</p><p>Check the token from @BotFather.</p>`, env, 502);
  }
}

function page(title: string, body: string, env: Env, status = 200): Response {
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title>
<style>body{font:18px/1.5 system-ui,sans-serif;max-width:34em;margin:3em auto;padding:0 1em;color:#000;background:#fff}a{color:#000}.b{display:inline-block;border:2px solid;border-radius:4px;padding:.6em 1em;font-weight:700;text-decoration:none}</style>
${LOGO}<h1>${title}</h1>${body}<p><a class="b" href="${escapeHtml(env.DONATE_URL)}">♥ Donate</a></p></html>`,
  { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'" } });
}
