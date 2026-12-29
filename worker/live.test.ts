// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

/** The real bundle in Cloudflare's own runtime, with a pretend Telegram and a pretend AI around it. */
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { build } from 'esbuild';
import { Miniflare, Response, type Request } from 'miniflare';
import { hookSecret } from './telegram.ts';

const { outputFiles } = await build({ entryPoints: ['worker/index.ts'], bundle: true, format: 'esm', write: false, external: ['cloudflare:workers'] });
const sent: { method: string; body: any }[] = [];
let slow = 0, asked = 0;

const vars = { TELEGRAM_TOKEN: 'T', OPENROUTER_KEY: 'K', BRAIN_URL: 'https://openrouter.ai/api/v1', BRAIN_MODEL: 'openrouter/free', DAILY_PER_CHAT: '20', DAILY_PER_VISITOR: '2', DONATE_URL: 'https://donate.test/' };
const mf = new Miniflare({
  workers: [{
    config: {
      name: 'nihonic', compatibilityDate: '2026-12-01',
      env: {
        CHAT: { type: 'durable-object', worker: 'nihonic', exportName: 'Chat' },
        QUOTA: { type: 'durable-object', worker: 'nihonic', exportName: 'Quota' },
        ...Object.fromEntries(Object.entries(vars).map(([k, value]) => [k, { type: 'text' as const, value }])),
      },
      exports: { Chat: { type: 'durable-object', storage: 'sqlite' }, Quota: { type: 'durable-object', storage: 'sqlite' } },
      manifest: { mainModule: 'index.js', modules: { 'index.js': { type: 'esm', contents: outputFiles[0]!.text } } },
    },
    dev: { outboundService: { type: 'fetcher', handler: world } },
  }],
});
after(() => mf.dispose());

/** Everything on the internet, as far as the Worker can tell. */
async function world(req: Request): Promise<Response> {
    const url = new URL(req.url);
    if (url.host === 'api.telegram.org') {
      const method = url.pathname.split('/').pop()!;
      sent.push({ method, body: await req.json() });
      return Response.json({ ok: true, result: { username: 'nihonic_test_bot' } });
    }
    assert.equal(url.href, 'https://openrouter.ai/api/v1/chat/completions');
    assert.equal(req.headers.get('authorization'), 'Bearer K');
    asked++;
    const said = ((await req.json()) as any).messages.at(-1).content;
    await new Promise(r => setTimeout(r, slow));
    return Response.json({ choices: [{ message: { content: JSON.stringify({ ja: `「${said}」ですね。`, tr: 'x', fix_ja: '', fix_why: '' }) } }] });
}

const post = async (id: number, text: string, secret?: string) => mf.dispatchFetch('https://n.test/telegram', {
  method: 'POST', headers: { 'x-telegram-bot-api-secret-token': secret ?? await hookSecret('T') },
  body: JSON.stringify({ update_id: id, message: { message_id: id, chat: { id: 7, type: 'private' }, from: { id: 7, language_code: 'en' }, text } }),
});
const replies = () => sent.filter(s => s.method === 'sendMessage').map(s => s.body.text as string);
async function until(ok: () => boolean) {
  for (let i = 0; i < 100 && !ok(); i++) await new Promise(r => setTimeout(r, 50));
  assert.ok(ok());
}

test('strangers are turned away', async () => {
  assert.equal((await post(1, 'はい', 'wrong')).status, 403);
  assert.equal((await mf.dispatchFetch('https://n.test/telegram')).status, 404);
});

test('Telegram gets its 200 before the AI has answered, and messages stay in order', async () => {
  slow = 700;
  const t = Date.now();
  for (const [i, s] of ['いち', 'に', 'さん'].entries()) assert.equal((await post(10 + i, s)).status, 200);
  assert.ok(Date.now() - t < 650, `took ${Date.now() - t} ms`);
  assert.equal(replies().length, 0);
  await until(() => replies().length === 3);
  assert.deepEqual(replies().map(r => r.split('」')[0]), ['「いち', '「に', '「さん']);
  slow = 0;
});

test('an update that comes twice is answered once', async () => {
  await post(12, 'さん');
  await post(13, 'よん');
  await until(() => replies().length === 4);
  await new Promise(r => setTimeout(r, 200));
  assert.equal(asked, 4);
});

test('one visit connects the bot', async () => {
  const page = await (await mf.dispatchFetch('https://n.test/telegram/connect')).text();
  assert.match(page, /t\.me\/nihonic_test_bot[\s\S]*donate\.test/);
  const hook = sent.find(s => s.method === 'setWebhook')!.body;
  assert.deepEqual([hook.url, hook.secret_token], ['https://n.test/telegram', await hookSecret('T')]);
  assert.ok(!page.includes(await hookSecret('T')));
});

test('the website shares the day fairly', async () => {
  const say = async (ip: string, origin = 'https://n.test') => {
    const res = await mf.dispatchFetch('https://n.test/api/talk', { method: 'POST', headers: { origin, 'cf-connecting-ip': ip },
      body: JSON.stringify({ level: 'beginner', tone: 'formal', language: 'en', turns: [{ role: 'user', text: 'はい' }] }) });
    const o = await res.json() as any;
    return o.error ?? `${o.ja} ${o.left}`;
  };
  assert.deepEqual([await say('1.1.1.1'), await say('1.1.1.1'), await say('1.1.1.1'), await say('2.2.2.2')], ['「はい」ですね。 1', '「はい」ですね。 0', 'you', '「はい」ですね。 1']);
  assert.equal(await say('3.3.3.3', 'https://other.test'), 'bad');
});
