// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

/**
 * One conversation, whatever app it comes from. The channel (telegram.ts) only fetches and delivers messages.
 * No Cloudflare in here, so that it runs in ordinary tests.
 */
import { race, BrainError, type Answer, type Provider } from '../brain/client.ts';
import { escapeHtml, inline, plain, type Level, type Settings, type Tone, type Turn } from '../brain/contract.ts';
import { languageName } from '../brain/prompt.ts';
import { words } from './words.ts';

export const LEVELS: Level[] = ['beginner', 'moderate', 'advanced'];
export const TONES: Tone[] = ['formal', 'informal', 'keigo'];
const KEEP = 12, LONGEST = 500;

export interface State extends Settings { readings: boolean; turns: Turn[]; day: string; used: number }

export const fresh = (language = 'en'): State => ({ level: 'beginner', tone: 'formal', language: base(language), readings: true, turns: [], day: '', used: 0 });
const base = (code: string) => code.toLowerCase().split(/[-_]/)[0] || 'en';

export interface Button { label: string; data?: string; url?: string }
export interface Out { html: string; buttons?: Button[][] }

export interface Limits { daily: number; donate: string; now?: () => number }

/** A command or a button. Returns null when it is neither. */
export function command(state: State, text: string, limits: Limits): Out | 'delete' | null {
  const m = /^\/([a-z]+)(?:@\w+)?(?:\s+(\S+))?/i.exec(text.trim());
  if (!m) return null;
  const arg = m[2]?.toLowerCase() ?? '';
  const say = (html: string): Out => ({ html: escapeHtml(html) });
  const w = words(state.language);
  const donate: Button[][] = [[{ label: w.donate, url: limits.donate }]];
  switch (m[1]!.toLowerCase()) {
    case 'start': {
      const menu = settings(state);
      return { html: `${escapeHtml(w.hello)}\n\n<i>${escapeHtml(w.free)}</i>`, buttons: [...menu.buttons!, ...donate] };
    }
    case 'new':
      state.turns = [];
      return say(w.fresh);
    case 'level':
      if (!LEVELS.includes(arg as Level)) return settings(state);
      state.level = arg as Level;
      return settings(state);
    case 'tone':
      if (!TONES.includes(arg as Tone)) return settings(state);
      state.tone = arg as Tone;
      // The old tone in the chat would pull the new one back.
      state.turns = [];
      return settings(state);
    case 'readings':
      state.readings = arg ? arg === 'on' : !state.readings;
      return settings(state);
    case 'lang':
      if (!/^[a-z]{2,3}$/.test(base(arg)) || languageName(base(arg)).toLowerCase() === base(arg)) return say(w.language);
      state.language = base(arg);
      return say(words(state.language).saved);
    case 'settings':
      return settings(state);
    case 'donate':
      return { html: '♥', buttons: donate };
    case 'delete':
      return 'delete';
    default:
      return { html: escapeHtml(w.help), buttons: donate };
  }
}

export function settings(state: State): Out {
  const w = words(state.language);
  const row = (names: string[], values: string[], now: string, cmd: string): Button[] =>
    values.map((v, i) => ({ label: (v === now ? '● ' : '') + names[i], data: `/${cmd} ${v}` }));
  return {
    html: `<b>${w.settings}</b>\n${w.level}: ${w.levels[LEVELS.indexOf(state.level)]}\n${w.tone}: ${w.tones[TONES.indexOf(state.tone)]}\n${w.readings}: ${state.readings ? '漢字(かんじ)' : '漢字'}`,
    buttons: [
      row(w.levels, LEVELS, state.level, 'level'),
      row(w.tones, TONES, state.tone, 'tone'),
      [{ label: `${w.readings}: ${state.readings ? '✓' : '✗'}`, data: `/readings ${state.readings ? 'off' : 'on'}` }],
    ],
  };
}

export function render(a: Answer, readings: boolean): string {
  const show = readings ? inline : plain;
  let out = `${escapeHtml(show(a.ja))}\n\n<tg-spoiler>${escapeHtml(a.translation)}</tg-spoiler>`;
  if (a.fix) out += `\n\n✏️ <b>${escapeHtml(show(a.fix.ja))}</b>${a.fix.why ? `\n${escapeHtml(a.fix.why)}` : ''}`;
  return out;
}

/** The learner says something, Nihonic answers. */
export async function talk(state: State, text: string, brain: Provider[], limits: Limits): Promise<Out> {
  const w = words(state.language);
  text = text.trim();
  if (text.length > LONGEST) return { html: escapeHtml(w.tooLong) };
  const day = new Date(limits.now?.() ?? Date.now()).toISOString().slice(0, 10);
  if (state.day !== day) Object.assign(state, { day, used: 0 });
  if (state.used >= limits.daily) return { html: escapeHtml(w.daily), buttons: [[{ label: w.donate, url: limits.donate }]] };
  const turns: Turn[] = [...state.turns, { role: 'user', text }];
  try {
    const a = await race(brain, state, turns);
    state.turns = [...turns, { role: 'assistant' as const, text: plain(a.ja) }].slice(-KEEP);
    state.used++;
    return { html: render(a, state.readings) };
  } catch (e) {
    const kind = e instanceof BrainError ? e.kind : 'auth';
    console.error('brain', String(e));
    return { html: escapeHtml(kind === 'quota' ? w.quota : kind === 'auth' ? w.broken : w.busy) };
  }
}
