// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { Dictionary, fromRomaji, origins } from './src/dict.ts';

let loaded = 0;
const d = new Dictionary(async f => { const t = await readFile(new URL(`dist/dict/${f}`, import.meta.url), 'utf8'); loaded += t.length; return t; });
const first = async (q: string, lang = 'en') => { const [e] = await d.search(q, lang); return e ? e.plain ? e.kana[0] : e.kanji[0] ?? e.kana[0] : null; };

test('finds words by kanji, kana, romaji and meaning', async () => {
  for (const [q, want, lang] of [['食べる', '食べる'], ['たべる', '食べる'], ['taberu', '食べる'], ['to eat', '食べる'], ['eat', '食べる'], ['comer', '食べる', 'es'], ['trinken', '飲む', 'de'], ['manger', '食べる', 'fr'], ['dog', '犬'], ['perro', '犬', 'es'],
    ['コーヒー', 'コーヒー'], ['koohii', 'コーヒー'], ['コーヒー', 'コーヒー', 'th'], ['食べました', '食べる'], ['beautiful', '美しい'], ['train station', '駅'], ['kitte', '切手'], ["kin'en", '禁煙'], ['konnichiwa', 'こんにちは'], ['water', '水'], ['tōkyō', '東京']] as const) {
    assert.equal(await first(q, lang), want, q);
  }
  assert.ok((await d.search('食', 'en')).some(e => e.kanji[0] === '食べる') && (await d.search('eki', 'en')).some(e => e.kanji[0] === '駅'));
  assert.deepEqual(await d.search('qqqq', 'en'), []);
  assert.equal((await d.search('食べる', 'es'))[0]!.lang, 'es');
  assert.equal((await d.search('食べる', 'vi'))[0]!.lang, 'en');
  assert.ok((await d.search('tabe', 'en')).length === 20, 'while typing');
});

test('finds the word under a finger, whatever its form', async () => {
  for (const [text, word, length] of [['食べませんでした。', '食べる', 8], ['行きましたか', '行く', 5], ['行ったことが', '行く', 3], ['美しくなかったです', '美しい', 7], ['勉強しています', '勉強', 7], ['見てください', '見る', 6], ['飲みたいです', '飲む', 4],
    ['話せますか', '話す', 4], ['来なかった', '来る', 5], ['映画を見', '映画', 2], ['いらっしゃいます', 'いらっしゃる', 8], ['召し上がりますか', '召し上がる', 7], ['楽しそうですね', '楽しい', 4], ['書いてあります', '書く', 7], ['友達と', '友達', 2]] as const) {
    const hit = await d.at(text, 'en');
    assert.ok(hit && hit.entries.some(e => [...e.kanji, ...e.kana].includes(word)), `${text}: ${hit?.entries.map(e => e.kanji[0] ?? e.kana[0])}`);
    assert.equal(hit.length, length, text);
  }
  assert.equal(await d.at('。', 'en'), null);
});

test('finds the whole word from its middle', async () => {
  const s = 'どちらからいらっしゃいましたか', hit = await d.under(s, s.indexOf('しゃ'), 'en');
  assert.deepEqual([s.slice(hit!.from, hit!.from + hit!.length), hit!.entries[0]!.kana[0]], ['いらっしゃいました', 'いらっしゃる']);
  assert.equal((await d.under('お待たせいたしました', 1, 'en'))!.from, 0);
});

test('a search loads little', async () => {
  const e = new Dictionary(async f => { const t = await readFile(new URL(`dist/dict/${f}`, import.meta.url), 'utf8'); loaded += Buffer.byteLength(t); return t; });
  loaded = 0;
  await e.search('たべる', 'es');
  assert.ok(loaded < 700_000, `${loaded} bytes before compression`);
});

test('romaji', () => {
  assert.deepEqual(['shashin', 'gakkou', 'matcha', 'honya', 'kin\'en', 'onna', 'jugyou', 'hello', 'xyz'].map(fromRomaji), ['しゃしん', 'がっこう', 'まっちゃ', 'ほにゃ', 'きんえん', 'おんな', 'じゅぎょう', null, null]);
  assert.ok(origins('食べている').has('食べる'));
});
