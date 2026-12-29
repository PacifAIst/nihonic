// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

import { command, fresh, talk, type Limits, type Out, type State } from './chat.ts';
import type { Provider } from '../brain/client.ts';
import { WORDS, words } from './words.ts';
import { escapeHtml } from '../brain/contract.ts';

/** The parts of a Telegram update that we use. */
export interface Update {
  update_id: number;
  message?: Message;
  callback_query?: { id: string; data?: string; from: User; message?: Message };
}
interface User { id: number; language_code?: string; is_bot?: boolean }
interface Message { message_id: number; chat: { id: number; type: string }; from?: User; text?: string; voice?: { file_id: string; duration: number; file_size?: number } }

export class Telegram {
  private readonly token: string;
  private readonly fetch: typeof fetch;

  constructor(token: string, f: typeof fetch = (...a) => fetch(...a)) {
    this.token = token;
    this.fetch = f;
  }

  async call<T = unknown>(method: string, body: object): Promise<T> {
    const res = await this.fetch(`https://api.telegram.org/bot${this.token}/${method}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000),
    });
    const o = await res.json() as { ok: boolean; result: T; description?: string };
    // Never put the address into an error: the token is in it.
    if (!o.ok) throw new Error(`Telegram ${method}: ${o.description}`);
    return o.result;
  }

  async file(id: string): Promise<ArrayBuffer> {
    const { file_path } = await this.call<{ file_path?: string }>('getFile', { file_id: id });
    const res = await this.fetch(`https://api.telegram.org/file/bot${this.token}/${file_path}`, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(`Telegram file: HTTP ${res.status}`);
    return res.arrayBuffer();
  }

  send(chat: number, out: Out, edit?: number): Promise<unknown> {
    return this.call(edit ? 'editMessageText' : 'sendMessage', {
      chat_id: chat, ...(edit ? { message_id: edit } : {}), text: out.html, parse_mode: 'HTML', link_preview_options: { is_disabled: true },
      ...(out.buttons ? { reply_markup: { inline_keyboard: out.buttons.map(r => r.map(b => ({ text: b.label, ...(b.url ? { url: b.url } : { callback_data: b.data }) }))) } } : {}),
    });
  }
}

/** Telegram repeats this in every request, so that nobody else can pretend to be Telegram. Made from the token: one secret less to set up. */
export async function hookSecret(token: string): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`nihonic webhook ${token}`));
  return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('');
}

/** Only private chats: in a group, everybody's messages would go to the AI. */
export function chatOf(u: Update): number | null {
  const m = u.message ?? u.callback_query?.message;
  const from = u.message?.from ?? u.callback_query?.from;
  return m && m.chat.type === 'private' && !from?.is_bot ? m.chat.id : null;
}

export interface Tools {
  telegram: Telegram;
  brain: Provider[];
  limits: Limits;
  /** Japanese speech to text, or null when it isn't set up. */
  hear: ((sound: ArrayBuffer) => Promise<string>) | null;
}

/** Handles one update and returns the new state. */
export async function handle(u: Update, state: State | undefined, t: Tools): Promise<State> {
  const chat = chatOf(u)!;
  const from = u.message?.from ?? u.callback_query?.from;
  state ??= fresh(from?.language_code);
  const w = words(state.language);

  if (u.callback_query) {
    // First of all, or the button keeps spinning.
    await t.telegram.call('answerCallbackQuery', { callback_query_id: u.callback_query.id }).catch(() => {});
    const out = command(state, u.callback_query.data ?? '', t.limits);
    if (out && out !== 'delete') {
      // Pressing the button that is already on changes nothing, and Telegram calls that an error.
      await t.telegram.send(chat, out, u.callback_query.message?.message_id).catch(e => console.warn(String(e)));
    }
    return state;
  }

  const m = u.message!;
  let text = m.text;
  if (text) {
    const out = command(state, text, t.limits);
    if (out === 'delete') {
      await t.telegram.send(chat, { html: escapeHtml(w.gone) });
      // Today's count stays, or /delete would be a way around the daily limit.
      return { ...fresh(from?.language_code), day: state.day, used: state.used };
    }
    if (out) {
      await t.telegram.send(chat, out);
      return state;
    }
  }
  if (!text && !m.voice) {
    await t.telegram.send(chat, { html: escapeHtml(w.onlyText) });
    return state;
  }

  const typing = () => t.telegram.call('sendChatAction', { chat_id: chat, action: 'typing' }).catch(() => {});
  await typing();
  const timer = setInterval(typing, 4500);
  try {
    if (!text) {
      if (!t.hear) return await say(w.noVoice);
      if (m.voice!.duration > 60 || (m.voice!.file_size ?? 0) > 2_000_000) return await say(w.tooLong);
      try {
        text = (await t.hear(await t.telegram.file(m.voice!.file_id))).trim();
      } catch (e) {
        console.error('voice', String(e));
        return await say(w.noVoice);
      }
      if (!text) return await say(w.notHeard);
      await t.telegram.send(chat, { html: `🎤 ${escapeHtml(w.heard)}: ${escapeHtml(text)}` });
    }
    await t.telegram.send(chat, await talk(state, text, t.brain, t.limits));
    return state;
  } finally {
    clearInterval(timer);
  }

  async function say(what: string): Promise<State> {
    await t.telegram.send(chat, { html: escapeHtml(what) });
    return state!;
  }
}

/** Tells Telegram where we are. Safe to repeat. Returns the bot's user name. */
export async function connect(tg: Telegram, token: string, origin: string): Promise<string> {
  const me = await tg.call<{ username: string }>('getMe', {});
  await tg.call('setWebhook', { url: `${origin}/telegram`, secret_token: await hookSecret(token), allowed_updates: ['message', 'callback_query'], max_connections: 20 });
  for (const [code, w] of Object.entries(WORDS)) {
    await tg.call('setMyCommands', { commands: w.commands.map(([command, description]) => ({ command, description })), ...(code === 'en' ? {} : { language_code: code }) });
  }
  return me.username;
}
