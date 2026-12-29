// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

/** Chats, and how they look as a file. Nothing of the browser in here, so that it runs in ordinary tests. */
import { inline, plain, type Level, type Tone, type Turn } from '../../brain/contract.ts';

/** Answers keep their readings in braces. What the learner says is plain text. */
export interface Line { role: 'user' | 'assistant'; text: string; translation?: string; open?: boolean; fix?: { ja: string; why: string } | null }
export interface Chat { id: string; name: string; createdAt: number; pinned: boolean; language: string; level: Level; tone: Tone; lines: Line[] }

const two = (n: number) => String(n).padStart(2, '0');
export function stamp(t: number): string {
  const d = new Date(t);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
}

export function fresh(s: { language: string; level: Level; tone: Tone }, now = Date.now()): Chat {
  return { id: now.toString(36) + Math.random().toString(36).slice(2, 6), name: stamp(now), createdAt: now, pinned: false, language: s.language, level: s.level, tone: s.tone, lines: [] };
}

export const ordered = (all: Chat[]) => [...all].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.createdAt - a.createdAt);

/** What the AI gets to see: the last lines, without readings. The first is the learner's, unless Nihonic began the chat. */
export function turns(chat: Chat, most = 12): Turn[] {
  const out = chat.lines.slice(-most).map(l => ({ role: l.role, text: l.role === 'user' ? l.text : plain(l.text) }));
  while (chat.lines.length > most && out.length && out[0]!.role !== 'user') out.shift();
  return out;
}

const quoted = (s: string) => JSON.stringify(s);
export function markdown(c: Chat): string {
  const head = ['---', `id: ${c.id}`, `name: ${quoted(c.name)}`, `createdAt: ${new Date(c.createdAt).toISOString()}`, `pinned: ${c.pinned}`,
    `language: ${c.language}`, `level: ${c.level}`, `tone: ${c.tone}`, 'persist: false', '---', ''];
  const body = c.lines.map(l => l.role === 'user'
    ? `### User\n\n${l.text}\n${l.translation ? `\n${l.translation}\n` : ''}${l.fix ? `\n> ✏️ ${inline(l.fix.ja)}${l.fix.why ? `  \n> ${l.fix.why.replace(/\s*\n\s*/g, ' ')}` : ''}\n` : ''}`
    : `### Nihonic\n\n\`\`\`ja\n${inline(l.text)}\n\`\`\`\n${l.translation ? `\n${l.translation}\n` : ''}`);
  return [...head, ...body].join('\n');
}
export const filename = (c: Chat) => `nihonic-${c.name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || c.id}.md`;
/** The sound of one answer: nihonic-Cinema-3.mp3 */
export const soundname = (c: Chat, i: number) => filename(c).replace(/md$/, '').slice(0, -1) + `-${i + 1}.mp3`;
