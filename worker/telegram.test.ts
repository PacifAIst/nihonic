// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fresh, type State } from './chat.ts';
import { chatOf, handle, Telegram, type Tools, type Update } from './telegram.ts';

const JA = '{今日|きょう}は{何|なに}をしますか。';
interface Sent { method: string; body: Record<string, any> }

function rig(content = JSON.stringify({ ja: JA, tr: 'What will you do <today>?', fix_ja: '{学校|がっこう}へ{行|い}きます', fix_why: 'へ, not を' }), status = 200) {
  const sent: Sent[] = [];
  let asked = 0;
  const f = (async (url: string, init?: RequestInit) => {
    if (url.includes('/file/')) return new Response(new Uint8Array([1, 2, 3]));
    const method = url.split('/').pop()!;
    const body = JSON.parse(init!.body as string);
    sent.push({ method, body });
    return Response.json({ ok: true, result: method === 'getFile' ? { file_path: 'voice/1.oga' } : {} });
  }) as typeof fetch;
  const tools: Tools = {
    telegram: new Telegram('T', f),
    brain: [{ url: 'https://ai.test/v1', model: 'm', fetch: (async () => { asked++; return status === 200 ? Response.json({ choices: [{ message: { content } }] }) : new Response('per-day', { status }); }) as typeof fetch }],
    limits: { daily: 2, donate: 'https://donate.test', now: () => Date.UTC(2026, 11, 28) },
    hear: async () => '学校を行きます',
  };
  return { sent, tools, asked: () => asked, texts: () => sent.filter(s => s.method === 'sendMessage').map(s => s.body.text as string) };
}
const from = { id: 7, language_code: 'es-ES' };
const msg = (m: object): Update => ({ update_id: 1, message: { message_id: 5, chat: { id: 7, type: 'private' }, from, ...m } });
const press = (data: string): Update => ({ update_id: 1, callback_query: { id: 'c', data, from, message: { message_id: 9, chat: { id: 7, type: 'private' } } } });

test('/start greets in the language of the phone, warns, and has the donate button', async () => {
  const r = rig();
  const s = await handle(msg({ text: '/start' }), undefined, r.tools);
  assert.equal(s.language, 'es');
  assert.match(r.texts()[0]!, /Soy Nihonic[\s\S]*demo gratuita/);
  assert.deepEqual(r.sent[0]!.body.reply_markup.inline_keyboard.at(-1), [{ text: '♥ Donar', url: 'https://donate.test' }]);
  assert.equal(r.asked(), 0);
});

test('a sentence gets a reply with readings, a hidden translation and a correction', async () => {
  const r = rig();
  const s = await handle(msg({ text: '学校を行きます' }), undefined, r.tools);
  assert.equal(r.texts()[0], '今日(きょう)は何(なに)をしますか。\n\n<tg-spoiler>What will you do &lt;today&gt;?</tg-spoiler>\n\n✏️ <b>学校(がっこう)へ行(い)きます</b>\nへ, not を');
  assert.deepEqual(s.turns, [{ role: 'user', text: '学校を行きます' }, { role: 'assistant', text: '今日は何をしますか。' }]);
  assert.equal(r.sent[0]!.method, 'sendChatAction');
});

test('readings can be switched off, and buttons change the same message', async () => {
  const r = rig();
  let s = await handle(press('/readings off'), undefined, r.tools);
  assert.deepEqual(r.sent.map(x => x.method), ['answerCallbackQuery', 'editMessageText']);
  s = await handle(press('/level advanced'), s, r.tools);
  s = await handle(press('/tone keigo'), s, r.tools);
  assert.deepEqual([s.readings, s.level, s.tone], [false, 'advanced', 'keigo']);
  await handle(msg({ text: 'はい' }), s, r.tools);
  assert.match(r.texts()[0]!, /^今日は何をしますか。/);
});

test('commands with values, and nonsense values', async () => {
  const r = rig();
  let s: State = fresh('en');
  for (const [cmd, key, value] of [['/level moderate', 'level', 'moderate'], ['/level hard', 'level', 'moderate'], ['/tone informal', 'tone', 'informal'], ['/lang fr', 'language', 'fr'], ['/lang qqq', 'language', 'fr'], ['/lang@nihonic_bot es', 'language', 'es']] as const) {
    s = await handle(msg({ text: cmd }), s, r.tools);
    assert.equal(s[key], value, cmd);
  }
  s.turns = [{ role: 'user', text: 'x' }];
  assert.deepEqual((await handle(msg({ text: '/new' }), s, r.tools)).turns, []);
  assert.equal(r.asked(), 0);
});

test('voice: says what it heard, then answers', async () => {
  const r = rig();
  await handle(msg({ voice: { file_id: 'f', duration: 4 } }), undefined, r.tools);
  assert.match(r.texts()[0]!, /^🎤 He oído: 学校を行きます$/);
  assert.equal(r.texts().length, 2);
  await handle(msg({ voice: { file_id: 'f', duration: 300 } }), undefined, r.tools);
  assert.match(r.texts()[2]!, /demasiado largo/);
  r.tools.hear = async () => { throw new Error('quota'); };
  await handle(msg({ voice: { file_id: 'f', duration: 4 } }), undefined, r.tools);
  assert.match(r.texts()[3]!, /no puedo escuchar/);
});

test('the daily limit holds, also after /delete', async () => {
  const r = rig();
  let s: State | undefined;
  for (let i = 0; i < 2; i++) s = await handle(msg({ text: 'はい' }), s, r.tools);
  s = await handle(msg({ text: '/delete' }), s, r.tools);
  assert.deepEqual(s.turns, []);
  s = await handle(msg({ text: 'はい' }), s, r.tools);
  assert.equal(r.asked(), 2);
  assert.match(r.texts().at(-1)!, /límite diario/);
  r.tools.limits.now = () => Date.UTC(2026, 11, 29);
  await handle(msg({ text: 'はい' }), s, r.tools);
  assert.equal(r.asked(), 3);
});

test('a used-up quota is explained, and does not count', async () => {
  const r = rig('', 429);
  const s = await handle(msg({ text: 'はい' }), undefined, r.tools);
  assert.match(r.texts()[0]!, /medianoche UTC/);
  assert.deepEqual([s.used, s.turns], [0, []]);
});

test('groups, bots and stickers', async () => {
  assert.equal(chatOf({ update_id: 1, message: { message_id: 1, chat: { id: -5, type: 'group' }, from, text: 'x' } }), null);
  assert.equal(chatOf(msg({ from: { id: 1, is_bot: true } })), null);
  const r = rig();
  await handle(msg({ sticker: {} }), undefined, r.tools);
  assert.match(r.texts()[0]!, /texto y de voz/);
});

test('an error never contains the token', async () => {
  const t = new Telegram('SECRET', (async () => Response.json({ ok: false, description: 'Unauthorized' }, { status: 401 })) as typeof fetch);
  await assert.rejects(t.call('getMe', {}), (e: Error) => !e.message.includes('SECRET') && e.message.includes('Unauthorized'));
});
