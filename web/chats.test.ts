// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { audit } from '../brain/contract.ts';
import { filename, fresh, markdown, ordered, turns, type Chat } from './src/chats.ts';
import { joined } from './src/voice.ts';
import { LANGUAGES, STARTERS } from './src/words.ts';

const chat = (): Chat => ({ ...fresh({ language: 'es', level: 'beginner', tone: 'formal' }, new Date(2026, 11, 29, 5, 7).getTime()), lines: [
  { role: 'user', text: 'きのう映画を見ます', fix: { ja: 'きのう{映画|えいが}を{見|み}ました。', why: 'Ayer es pasado.' } },
  { role: 'assistant', text: '{何|なん}の{映画|えいが}ですか。', translation: '¿Qué película?' },
] });

test('a chat as a file', () => {
  const c = chat(), md = markdown(c);
  assert.match(md, /^---\nid: \w+\nname: "2026-12-29 05:07"\ncreatedAt: 2026-\S+Z\npinned: false\nlanguage: es\nlevel: beginner\ntone: formal\npersist: false\n---\n/);
  assert.ok(md.includes('### User\n\nきのう映画を見ます\n\n> ✏️ きのう映画(えいが)を見(み)ました。  \n> Ayer es pasado.'));
  assert.ok(md.includes('### Nihonic\n\n```ja\n何(なん)の映画(えいが)ですか。\n```\n\n¿Qué película?'));
  assert.equal(filename(c), 'nihonic-2026-12-29-05-07.md');
  assert.equal(filename({ ...c, name: '../../日本語 / test' }), 'nihonic-日本語-test.md');
});

test('the AI sees plain text, and the learner speaks first', () => {
  const c = chat();
  c.lines = [...Array(9)].flatMap(() => chat().lines).concat({ role: 'user', text: 'はい' });
  const t = turns(c);
  assert.ok(t.length <= 12 && t[0]!.role === 'user' && t[t.length - 1]!.text === 'はい');
  assert.ok(t.every(x => !/[{|}]/.test(x.text)));
});

test('a question that Nihonic began the chat with is not forgotten', () => {
  const c = chat();
  c.lines = [{ role: 'assistant', text: '{何|なに}が{好|す}きですか。' }, { role: 'user', text: '映画です' }];
  assert.deepEqual(turns(c).map(x => x.text), ['何が好きですか。', '映画です']);
});

test('pinned chats float to the top, then the newest', () => {
  const [a, b, c] = [1, 2, 3].map(n => ({ ...chat(), id: String(n), createdAt: n })) as [Chat, Chat, Chat];
  a.pinned = true;
  assert.deepEqual(ordered([b, a, c]).map(x => x.id), ['1', '3', '2']);
});

test('what a phone hears twice is written once', () => {
  const r = (...s: string[]) => s.map(x => ({ isFinal: true, 0: { transcript: x } }));
  assert.equal(joined(r('今日は', '今日はいい', '今日はいい天気')), '今日はいい天気');
  assert.equal(joined(r('今日は ', 'いい天気ですね')), '今日はいい天気ですね');
  assert.equal(joined([]), '');
});

test('the first sentences follow our own rules', () => {
  for (const [tone, all] of Object.entries(STARTERS)) for (const s of all) assert.deepEqual(audit(s).map(p => p.text), [], `${tone}: ${s}`);
});

test('every language has every text, with the same gaps', () => {
  const read = (code: string) => JSON.parse(readFileSync(new URL(`./lang/${code}.json`, import.meta.url), 'utf8')) as Record<string, string>;
  const gaps = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(), en = read('en');
  for (const [code] of LANGUAGES) {
    const o = read(code);
    assert.deepEqual(Object.keys(o).sort(), Object.keys(en).sort(), code);
    for (const k in en) assert.ok(o[k] && gaps(o[k]!) === gaps(en[k]!), `${code}: ${k}`);
  }
});
