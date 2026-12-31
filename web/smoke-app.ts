// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

/** Uses the page inside the Android app, with a pretend Android around it. Real ones: android/try.py. node web/smoke-app.ts [folder] */
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname } from 'node:path';
import { chromium } from 'playwright-core';

const OUT = process.argv[2] ?? 'web/out', WWW = 'android/out/www';
mkdirSync(OUT, { recursive: true });
const TYPES: Record<string, string> = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8', '.wasm': 'application/wasm' };
/** One second of sound, as an Android voice writes it. */
const wav = Buffer.alloc(44 + 48000);
wav.write('RIFF', 0); wav.writeUInt32LE(48036, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(24000, 24); wav.writeUInt32LE(48000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(48000, 40);
const server = createServer((req, res) => {
  const csp = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'";
  if (req.url!.startsWith('/wav/')) return res.writeHead(200, { 'content-type': 'audio/wav' }).end(wav);
  const file = req.url === '/' ? '/index.html' : req.url!;
  let body: Buffer;
  try { body = readFileSync(WWW + file); } catch { return res.writeHead(404).end(); }
  res.writeHead(200, { 'content-security-policy': csp, 'content-type': TYPES[extname(file)]! }).end(body);
}).listen(8791);

/** Does what Bridge.java, VoiceService.java, Voice.java and Net.java do, only without a phone. */
const android = () => {
  const w = window as any, secrets: Record<string, string> = {};
  w.calls = [];
  const real = window.setTimeout.bind(window);
  w.setTimeout = (f: () => void, ms = 0, ...a: unknown[]) => real(f, w.hurry && ms >= 7000 ? 200 : ms, ...a);
  w.fail = 0;
  const emit = (name: string, o: unknown, ms = 5) => setTimeout(() => w.nihonic(name, o), ms);
  let free = false;
  w.say = (text: string) => { emit('state', 'hearing', 0); emit('state', 'writing', 10); if (!free) emit('state', 'listening', 20); emit('heard', text, 25); };
  w.NihonicApp = { call(name: string, json: string) {
    const a = JSON.parse(json);
    w.calls.push([name, a]);
    if (name === 'hasSecret') return String(a in secrets);
    if (name === 'setSecret') { if (a.value) secrets[a.name] = a.value; else delete secrets[a.name]; }
    if (name === 'voices') emit('voices', [{ id: 'ja-jp-x-jab-local', name: 'JAB', local: true, quality: 1, engine: 'Google' }, { id: 'ja-jp-x-jac-network', name: 'JAC', local: false, quality: 2, engine: 'Google' }]);
    if (name === 'arm') { free = a === 'free'; if (!free) emit('state', 'listening'); }
    if (name === 'listen') { free = a === 'free'; emit('state', free ? 'listening' : 'hearing'); }
    if (name === 'finish') w.say('駅はどこですか');
    if (name === 'cancel') emit('state', free ? 'idle' : 'listening');
    if (name === 'say') emit('spoken', null, 60);
    if (name === 'record') emit(`wav${a.id}`, true);
    if (name === 'save') emit('saved', a.name);
    if (name === 'http' && a.url.endsWith('/audio/speech')) return emit('http', { id: a.id, status: 200, body: w.wav, base64: a.binary }, 20), 'null';
    if (name === 'http') {
      w.lastHttp = a;
      const ja = { ja: 'そうですか。{駅|えき}は{近|ちか}いです。', tr: 'I see. The station is near.', fix_ja: '', fix_why: '' };
      const body = a.url.endsWith('/endpoints') ? { data: { endpoints: [] } } : a.url.endsWith('/models') ? { data: [{ id: 'gemma-4-12b' }, { id: 'text-embedding-3' }] } : a.url.endsWith('/api/talk') ? { ja: ja.ja, translation: ja.tr, fix: null } : { model: 'deepseek/v4.1', usage: { cost: 0.0004 }, choices: [{ message: { content: JSON.stringify(ja) } }] };
      emit('http', { id: a.id, status: w.fail || 200, body: JSON.stringify(w.fail ? { error: { message: 'no' } } : body) }, 40);
    }
    return 'null';
  } };
};
const chrome = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' });
const context = await chrome.newContext({ viewport: { width: 375, height: 720 }, locale: 'es-ES' });
const p = await context.newPage();
p.on('pageerror', e => { throw e; });
p.on('console', m => { if (m.type() === 'error') throw new Error(m.text()); });
await p.addInitScript(android);
await p.addInitScript(w => { (window as any).wav = w; }, wav.toString('base64'));
await p.goto('http://localhost:8791/');
const answers = (n: number) => p.waitForFunction(k => document.querySelectorAll('.answer').length === k, n);
const calls = (name: string) => p.evaluate(n => (window as any).calls.filter((c: [string]) => c[0] === n).map((c: [string, unknown]) => c[1]), name) as Promise<any[]>;
const shot = (name: string) => p.screenshot({ path: `${OUT}/app-${name}.png` });
// The first page. Android's back button closes it.
await p.waitForSelector('.splash .hero');
await shot('splash');
assert.match(await p.locator('.ears').innerText(), /TinyASR, en tu móvil/);
await p.locator('.splash .check').click();
await p.evaluate(() => (window as any).nihonic('back'));
await p.waitForSelector('.splash', { state: 'hidden' });
assert.deepEqual([(await calls('ready')).length, await calls('arm')], [1, ['tap']]);

// Tap: press, talk, press. The free AI answers through the website, and the phone reads it aloud.
const mic = p.locator('#mic'), mode = p.locator('#mode');
await mic.click();
await p.waitForFunction(() => document.getElementById('mic')!.classList.contains('live'));
await mic.click();
await answers(1);
const sent = await p.evaluate(() => (window as any).lastHttp);
assert.deepEqual([sent.url, sent.headers.origin], ['https://nihonic.pages.dev/api/talk', 'https://nihonic.pages.dev']);
assert.equal((await calls('say'))[0].text, 'そうですか。駅は近いです。');
// The volume key with the screen off: a sentence arrives that no button asked for.
await p.waitForTimeout(150);
await p.evaluate(() => (window as any).say('はい'));
await answers(2);
// The volume key while an answer is on its way: the new sentence counts.
await p.waitForTimeout(150);
await p.evaluate(() => { const w = window as any; w.say('いいえ'); setTimeout(() => w.say('ちがいます'), 40); });
await answers(3);
await p.waitForTimeout(200);
assert.deepEqual(await p.locator('.mine').allInnerTexts(), ['駅はどこですか', 'はい', 'ちがいます']);

// MP3, made on the phone.
await p.getByRole('button', { name: 'Guardar como MP3' }).first().click();
await p.waitForFunction(() => (window as any).calls.some((c: [string]) => c[0] === 'save'));
const saved = (await calls('save'))[0], bytes = Buffer.from(saved.base64, 'base64');
assert.match(saved.name, /^nihonic-[\d-]+-2\.mp3$/);
assert.ok(bytes[0] === 0xff && (bytes[1]! & 0xe0) === 0xe0 && bytes.length > 7000 && bytes.length < 11000, `${bytes.length} bytes`);
await p.waitForFunction(() => /Descargas/.test(document.getElementById('pop')!.innerText));

// Hands-free goes on after every answer, until somebody stops it.
await mode.click();
await shot('mode');
assert.match(await p.locator('#pop').innerText(), /pantalla apagada/);
await mic.click();
await p.waitForTimeout(50);
await p.evaluate(() => (window as any).say('そうです'));
await answers(4);
await p.waitForFunction(() => (window as any).calls.filter((c: [string, string]) => c[0] === 'listen' && c[1] === 'free').length === 2);
await p.evaluate(() => (window as any).say('いい天気ですね'));
await answers(5);
await p.waitForTimeout(150);
await mic.click();
await p.waitForTimeout(50);
assert.equal(await p.locator('#mic').getAttribute('aria-label'), 'Hablar');
assert.equal((await calls('cancel')).length > 0, true);

// Hold.
await mode.click();
assert.equal((await calls('arm')).at(-1), 'hold');
const at = (await mic.boundingBox())!;
await p.mouse.move(at.x + 20, at.y + 20);
await p.mouse.down();
await p.waitForTimeout(60);
await p.mouse.up();
await answers(6);
assert.equal((await calls('finish')).length, 2);

// Proactive: Android only knows hands-free. The ears close before Nihonic talks by itself, and a learner who begins to talk goes first.
await p.waitForTimeout(150);
await mode.click();
assert.equal(await mode.getAttribute('aria-label'), 'Proactivo');
assert.equal((await calls('arm')).at(-1), 'free');
await p.evaluate(() => { (window as any).hurry = true; });
await mic.click();
await answers(7);
await p.waitForFunction(() => (window as any).calls.filter((c: [string]) => c[0] === 'say').length && (window as any).calls.slice(-3).some((c: [string]) => c[0] === 'listen'));
const names = await p.evaluate(() => (window as any).calls.map((c: [string]) => c[0])) as string[];
assert.ok(names.lastIndexOf('pause') > 0 && names.lastIndexOf('pause') < names.lastIndexOf('say') && names.lastIndexOf('say') < names.lastIndexOf('listen'), names.slice(-8).join());
assert.match(await p.evaluate(() => (window as any).lastHttp.body), /"nudge":1/);
const asking = await p.evaluate(() => (window as any).calls.filter((c: [string]) => c[0] === 'http').length);
await p.waitForFunction(n => (window as any).calls.filter((c: [string]) => c[0] === 'http').length > n, asking);
await p.evaluate(() => { const w = window as any; w.hurry = false; w.say('まだ考えています'); });
await p.waitForFunction(() => [...document.querySelectorAll('.mine')].pop()!.textContent === 'まだ考えています');
await answers(8);
assert.doesNotMatch(await p.evaluate(() => (window as any).lastHttp.body), /nudge/);
await p.waitForTimeout(150);
await mic.click();

// Settings: voices with what they are, an own key with a limit, a server of one's own.
await p.waitForTimeout(150);
await p.getByRole('button', { name: 'Menú' }).click();
await p.locator('#drawer').getByRole('button', { name: 'Ajustes' }).click();
await p.waitForTimeout(200);
assert.match(await p.locator('.list').innerText(), /JAB[^]*en este dispositivo, calidad alta, Google[^]*JAC/);
await p.selectOption('select[name=brain]', 'own');
await p.locator('input[type=password]').fill('sk-or-test');
await p.locator('input[type=password]').press('Tab');
assert.deepEqual((await calls('setSecret'))[0], { name: 'openrouter', value: 'sk-or-test' });
await p.getByRole('button', { name: 'Probar', exact: true }).click();
await p.waitForFunction(() => /v4\.1/.test(document.getElementById('pop')!.innerText));
const own = (await calls('http')).filter(x => x.body).at(-1), wish = JSON.parse(own.body);
assert.deepEqual([own.url, own.headers.authorization, wish.provider], ['https://openrouter.ai/api/v1/chat/completions', 'Bearer {{openrouter}}', { sort: 'price' }]);
await shot('settings');
await p.getByRole('button', { name: '$1', exact: true }).click();
await p.evaluate(() => localStorage.setItem('spent', JSON.stringify({ month: new Date().toISOString().slice(0, 7), usd: 1.2 })));
await p.getByRole('button', { name: 'Cerrar' }).click();
await p.fill('#text', 'はい');
await p.press('#text', 'Enter');
await p.waitForSelector('.trouble');
assert.match(await p.locator('.trouble').innerText(), /límite/i);
await p.locator('.trouble').getByRole('button', { name: 'Ajustes' }).click();
await p.selectOption('select[name=brain]', 'local');
await p.locator('input[type=url]').fill('192.168.1.20:1234');
await p.locator('input[type=url]').press('Tab');
await p.waitForFunction(() => /gemma/.test(document.getElementById('brain')!.innerText));
assert.ok((await calls('http')).some(x => x.url === 'http://192.168.1.20:1234/v1/models'));
await shot('server');

// A voice from a server: no word to Android, and hands-free still goes on after it.
await p.selectOption('select[name=speaker]', 'api');
await p.fill('[name=sayApiUrl]', 'https://api.test/v1');
await p.press('[name=sayApiUrl]', 'Tab');
await p.fill('[name=sayApiModel]', 'tts');
await p.press('[name=sayApiModel]', 'Tab');
const before = (await calls('say')).length;
await p.locator('[data-say]').click();
await p.waitForFunction(() => (window as any).calls.some((c: [string, { binary?: boolean }]) => c[0] === 'http' && c[1].binary));
await p.waitForTimeout(1600);
assert.equal((await calls('say')).length, before);
await p.selectOption('select[name=speaker]', 'device');

// Back closes what is open, then leaves the app.
const back = () => p.evaluate(() => (window as any).nihonic('back', null));
assert.deepEqual([await back(), await back()], [true, false]);
// From WhatsApp: selected text opens a new chat.
await p.evaluate(() => localStorage.setItem('spent', '{}'));
await p.evaluate(() => (window as any).nihonic('open', '明日行きます'));
await answers(1);
assert.equal(await p.locator('.mine').innerText(), '明日行きます');
// The app keeps the chats.
await p.reload();
await answers(1);
await shot('chat');
await chrome.close();
server.close();
console.log('The page in the app works.');
