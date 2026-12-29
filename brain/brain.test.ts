// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ask, BrainError, houseModels, race, type Provider } from './client.ts';
import { audit, dropEmptyFix, inline, kana, plain, read, ruby, segments, tidy, type Settings } from './contract.ts';
import { messages, system } from './prompt.ts';

const JA = '{毎日|まいにち}{学校|がっこう}へ{行|い}きます。';
const good = (o: object = {}) => JSON.stringify({ ja: JA, tr: 'I go to school every day.', fix_ja: '', fix_why: '', ...o });

test('one string gives all the others', () => {
  assert.equal(plain(JA), '毎日学校へ行きます。');
  assert.equal(kana(JA), 'まいにちがっこうへいきます。');
  assert.equal(inline(JA), '毎日(まいにち)学校(がっこう)へ行(い)きます。');
  assert.equal(ruby('{行|い}く<b>'), '<ruby>行<rt>い</rt></ruby>く&lt;b&gt;');
  assert.equal(segments(JA).map(s => s.text).join(''), plain(JA));
});

test('small slips are repaired without asking again', () => {
  assert.equal(tidy('｛今日｜きょう｝は {食べます|たべます}'), '{今日|きょう}は{食|た}べます');
  assert.equal(tidy('{お母さん|おかあさん}'), 'お{母|かあ}さん');
  assert.equal(tidy('{食べ物|たべもの}'), '{食べ物|たべもの}');
  assert.equal(tidy('{学校|ガッコウ}'), '{学校|がっこう}');
  assert.equal(tidy('{です|です}'), 'です');
  assert.equal(tidy('{3月|さんがつ}'), '{3月|さんがつ}');
  assert.equal(tidy('はい、漢字(かんじ)です'), 'はい、{漢字|かんじ}です');
  assert.equal(tidy('{行き|いき}'), '{行|い}き');
});

test('the audit finds what a learner would trip over', () => {
  assert.deepEqual(audit(JA, 'formal'), []);
  assert.match(audit('{今日|きょう}は天気がいいです。')[0]!.text, /天気/);
  assert.equal(audit('Hello!')[0]!.hard, true);
  assert.equal(audit('{今日|きょうです。')[0]!.hard, true);
  assert.match(audit('{今日|kyou}です。')[0]!.text, /not kana/);
  assert.match(audit('{元気|げんき}だよ。{何|なに}してるの？', 'formal')[0]!.text, /polite/);
  assert.match(audit('{元気|げんき}ですか。', 'informal')[0]?.text ?? '', /informal/);
  assert.match(audit('{何|なに}を{食|た}べますか。', 'keigo')[0]!.text, /keigo/);
  assert.deepEqual(audit('{何|なに}を{召|め}し{上|あ}がりますか。', 'keigo'), []);
  assert.deepEqual(audit('すぐに{部屋|へや}へご{案内|あんない}いたします。', 'keigo'), []);
});

test('reads JSON through all the usual wrapping', () => {
  for (const raw of [good(), '```json\n' + good() + '\n```', '<think>{"ja": hmm {x|y}</think>Sure! ' + good() + ' Enjoy!', 'a {b} c ' + good()]) {
    assert.equal(read(raw, 'formal').reply?.ja, JA, raw);
  }
  for (const raw of ['', 'こんにちは', '{"ja":"あ"', '{"ja":"あ","tr":""}', '{"ja":5,"tr":"x"}']) assert.equal(read(raw).reply, null, raw);
  assert.deepEqual(read(good({ fix_ja: 'きのう{行|い}きました。', fix_why: 'past' })).reply?.fix, { ja: 'きのう{行|い}きました。', why: 'past' });
  assert.equal(read(good({ fix_ja: 'none needed' })).reply?.fix, null);
});

test('a correction that corrects nothing is dropped', () => {
  const r = read(good({ fix_ja: '{学校|がっこう}に{行|い}きます', fix_why: 'x' })).reply!;
  assert.equal(dropEmptyFix(r, '学校に行きます。').fix, null);
  assert.ok(dropEmptyFix(r, '学校を行きます').fix);
});

const S: Settings = { level: 'beginner', tone: 'formal', language: 'es' };

test('the prompt knows level, tone and language, and only recent turns are sent', () => {
  assert.match(system(S), /Spanish[\s\S]*N5 and N4/);
  assert.match(system({ ...S, tone: 'keigo' }), /謙譲語/);
  const m = messages(S, Array.from({ length: 40 }, (_, i) => ({ role: i % 2 ? 'assistant' as const : 'user' as const, text: `${i}` })));
  assert.equal(m.length, 13);
  assert.equal(m.at(-1)!.content, '39');
});

test('a silent learner: the AI gets the topic, turns alternate, and it is told to ask once', () => {
  const u = (text: string) => ({ role: 'user' as const, text }), a = (text: string) => ({ role: 'assistant' as const, text });
  const m = messages({ ...S, nudge: 2 }, [a('何が好きですか。'), u('映画です'), a('いいですね。'), a('どんな映画ですか。')]);
  assert.deepEqual(m.slice(1).map(x => x.content), ['[silence]', '何が好きですか。', '映画です', 'いいですね。', '[silence]', 'どんな映画ですか。', '[silence]']);
  assert.ok(m.slice(1).every((x, i) => x.role === (i % 2 ? 'assistant' : 'user')));
  assert.match(m[0]!.content, /NOW:[^]*something easier/);
  assert.match(messages({ ...S, nudge: 1 }, [])[0]!.content, /has not begun/);
  assert.doesNotMatch(messages(S, [u('はい')])[0]!.content, /silen/);
});

function fake(...answers: (string | [number, string])[]): Provider & { sent: { messages: { content: string }[]; temperature: number }[] } {
  const sent: never[] = [];
  return {
    url: 'https://ai.test/v1/', key: 'k', model: 'm', sent,
    fetch: (async (url: string, init: RequestInit) => {
      assert.equal(url, 'https://ai.test/v1/chat/completions');
      (sent as unknown[]).push(JSON.parse(init.body as string));
      const a = answers.shift();
      if (a === undefined) throw new Error('no more answers');
      return Array.isArray(a) ? new Response(a[1], { status: a[0] }) : Response.json({ model: 'real', choices: [{ message: { content: a } }] });
    }) as typeof fetch,
  };
}
const say = [{ role: 'user' as const, text: '学校を行きます' }];
const kind = (k: string) => (e: unknown) => e instanceof BrainError && e.kind === k;

test('there is nothing to correct when nobody said anything', async () => {
  const a = await ask(fake(good()), { ...S, nudge: 1 }, [...say, { role: 'assistant', text: 'そうですか。' }]);
  assert.deepEqual([a.ja, a.fix, a.said], [JA, null, '']);
});

test('a good answer takes one request', async () => {
  const p = fake(good());
  const a = await ask(p, S, say);
  assert.equal(p.sent.length, 1);
  assert.deepEqual([a.ja, a.model, a.flaws], [JA, 'real', []]);
});

test('nonsense is sent back once, with the reason', async () => {
  const p = fake('わかりません', good());
  assert.equal((await ask(p, S, say)).ja, JA);
  assert.match(p.sent[1]!.messages.at(-1)!.content, /not a JSON object/);
  assert.equal(p.sent[1]!.temperature, 0);
  await assert.rejects(ask(fake('a', 'b'), S, say), kind('nonsense'));
});

test('small flaws cost a second request only when we can afford it', async () => {
  const flawed = good({ ja: '毎日{学校|がっこう}へ{行|い}きます。' });
  const p = fake(flawed);
  assert.match((await ask(p, S, say)).flaws[0]!, /毎日/);
  const strict = { ...fake(flawed, good()), strict: true };
  assert.deepEqual((await ask(strict, S, say)).flaws, []);
  const worse = { ...fake(flawed, 'oops'), strict: true };
  assert.match((await ask(worse, S, say)).flaws[0]!, /毎日/, 'keeps the better one');
  const gone = { ...fake(flawed, [429, 'per-day']), strict: true };
  assert.ok(await ask(gone, S, say), 'a flawed answer beats an error');
});

test('troubles are told apart', async () => {
  await assert.rejects(ask(fake([429, 'Rate limit exceeded: free-models-per-day']), S, say), kind('quota'));
  await assert.rejects(ask(fake([401, 'no']), S, say), kind('auth'));
  await assert.rejects(ask(fake([503, ''], [502, '']), S, say), kind('busy'));
  assert.ok(await ask(fake([503, ''], good()), S, say), 'tries again when busy');
  assert.ok(await ask(fake([429, 'free-models-per-min'], good()), S, say));
});

test('what the learner said comes translated, unless it already was in that language', () => {
  assert.equal(read(good({ you_tr: 'I go to school.' })).reply?.said, 'I go to school.');
  assert.equal(read(good()).reply?.said, '');
  assert.equal(dropEmptyFix(read(good({ you_tr: 'I like trains!' })).reply!, 'I like trains').said, '');
});

/** Says 200 at once and nothing more, as OpenRouter does while a model thinks. */
const silent = (async (_u: string, init: RequestInit) => new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(' ')); init.signal!.addEventListener('abort', () => c.error(init.signal!.reason)); } }))) as typeof fetch;
const does = (model: string, f: () => Response): Provider => ({ url: 'https://ai.test/v1', model, once: true, timeoutMs: 200, fetch: (async () => f()) as unknown as typeof fetch });
const fine = () => Response.json({ choices: [{ message: { content: good() } }] });

test('a model that says 200 and then nothing is slow, not a wrong key', async () => {
  const awake = setInterval(() => {}, 20);
  await assert.rejects(ask({ url: 'https://ai.test/v1', model: 'm', timeoutMs: 50, fetch: silent }, S, say), kind('busy'));
  clearInterval(awake);
});

test('free models: whoever refuses or is silent does not hold up the others', async () => {
  const slow: Provider = { ...does('slow', fine), fetch: silent }, busy = does('busy', () => Response.json({ error: { message: 'Provider returned error', metadata: { raw: 'You exceeded your quota' } } }, { status: 429 }));
  const began = Date.now(), a = await race([busy, slow, does('good', fine), does('never', () => { throw new Error('asked for nothing'); })], S, say, 50);
  assert.deepEqual([a.ja, a.model], [JA, 'good']);
  assert.ok(Date.now() - began < 180);
  await assert.rejects(race([busy, slow], S, say, 20), (e: unknown) => e instanceof BrainError && e.kind === 'busy' && e.tried.length === 2 && /^busy: HTTP 429 .*quota/.test(e.tried[0]!) && /^slow: .*too slow/.test(e.tried[1]!));
  let n = 0;
  const day = does('day', () => (n++, Response.json({ error: { message: 'Rate limit exceeded: free-models-per-day' } }, { status: 429 })));
  await assert.rejects(race([day, day], S, say), kind('quota'));
  assert.equal(n, 1, 'the others share the same limit');
  assert.equal((await race([does('paid', () => Response.json({ error: { message: 'Insufficient credits' } }, { status: 402 })), does('free', fine)], S, say)).model, 'free');
});

test('the vars of the server name the models, the paid one first', () => {
  const all = houseModels({ BRAIN_MODEL: 'deepseek/v, a/x:free, openrouter/free', OPENROUTER_KEY: 'k' }), of = (p: Provider) => p.extra as any;
  assert.deepEqual(all.map(p => [p.model, p.key, !!p.strict, of(p).reasoning.effort, of(p).provider?.sort, of(p).response_format?.type]),
    [['deepseek/v', 'k', true, 'none', 'price', undefined], ['a/x:free', 'k', false, 'none', undefined, 'json_object'], ['openrouter/free', 'k', false, 'low', undefined, 'json_object']]);
});
