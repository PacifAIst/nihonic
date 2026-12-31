// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

/** Uses the website like a person would, in a real Chrome, with a pretend AI. node web/smoke.ts [folder for pictures] */
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, resolve } from 'node:path';
import { chromium, type Page } from 'playwright-core';
import type { Provider } from '../brain/client.ts';
import { talk } from '../worker/api.ts';

const OUT = process.argv[2] ?? 'web/out';
mkdirSync(OUT, { recursive: true });
let status = 200, wait = 50;
const brain: Provider = { url: 'https://ai.test/v1', model: 'm', fetch: async (_u, init) => {
  const said = JSON.parse(String(init!.body)).messages.at(-1).content as string;
  await new Promise(r => setTimeout(r, wait));
  const o = said === '[silence]' ? { ja: `{映画|えいが}は{何回|なんかい}{見|み}ましたか。`, tr: 'How often did you see the movie?', fix_ja: 'x', fix_why: 'x', you_tr: 'x' } : /見ます/.test(said)
    ? { ja: 'いいですね。{何|なん}の{映画|えいが}を{見|み}ましたか。だれと{行|い}きましたか。', tr: 'Nice. What movie did you see? Who did you go with?', fix_ja: 'きのう{映画|えいが}を{見|み}ました。', fix_why: 'Yesterday is in the past, so the verb is 見ました.', you_tr: 'I watch a movie yesterday' }
    : { ja: 'そうですか。それは{楽|たの}しそうですね。<b>', tr: 'I see. That sounds fun.', fix_ja: '', fix_why: '' };
  return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(o) } }] }), { status });
} };
const TYPES: Record<string, string> = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8', '.wasm': 'application/wasm' };
const headers = Object.fromEntries(readFileSync('web/dist/_headers', 'utf8').split('\n/tiny')[0]!.split('\n').slice(1).filter(Boolean).map(l => { const i = l.indexOf(':'); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; }).filter(([k]) => !/Strict/.test(k!)));
const server = createServer(async (req, res) => {
  const url = `http://localhost:8790${req.url}`;
  if (req.url === '/api/talk') {
    const parts: Buffer[] = [];
    for await (const p of req) parts.push(p as Buffer);
    const r = await talk(new Request(url, { method: 'POST', headers: { origin: req.headers.origin ?? '' }, body: Buffer.concat(parts) }), [brain], { enter: async () => ({ left: 5 }), giveBack: async () => {}, closeDay: async () => {} });
    return res.writeHead(r.status, { 'content-type': 'application/json' }).end(await r.text());
  }
  const file = req.url === '/' ? '/index.html' : req.url === '/privacy' ? '/privacy.html' : req.url!.split('?')[0]!;
  let body: Buffer;
  try { body = readFileSync('web/dist' + file); } catch { console.log('missing', file); return res.writeHead(404).end(); }
  res.writeHead(200, { ...headers, 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(body);
}).listen(8790);

const chrome = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' });
/** Ears that hear what the test wants, and a mouth that needs no sound card. */
const pretend = () => {
  const w = window as any;
  w.said = [];
  // Waiting for somebody who says nothing takes long. With hurry, it doesn't.
  const real = window.setTimeout.bind(window);
  w.setTimeout = (f: () => void, ms = 0, ...a: unknown[]) => { if (ms >= 7000) (w.waits ??= []).push(ms); return real(f, w.hurry && ms >= 7000 ? 150 : ms, ...a); };
  class Ears {
    /** In browsers made from Android's WebView, this question ends the page. */
    static available() { throw new Error('asked too early'); }
    continuous = false; onresult: any; onend: any; onspeechstart: any;
    start() { w.ears = this; w.starts = (w.starts ?? 0) + 1; }
    hear(...s: string[]) { this.onspeechstart?.(); this.onresult?.({ results: s.map(x => ({ isFinal: true, 0: { transcript: x } })) }); if (!this.continuous) this.end(); }
    end() { setTimeout(() => this.onend?.(), 20); }
    stop() { this.end(); }
    abort() { this.end(); }
  }
  w.SpeechRecognition = w.webkitSpeechRecognition = Ears;
  Object.defineProperty(w, 'speechSynthesis', { value: { speaking: false, getVoices: () => [{ name: 'Kyoko', lang: 'ja-JP', localService: true }], cancel() { this.speaking = false; w.cancelled = performance.now(); }, addEventListener() {},
    // Like Chrome on Android: what comes right after cancel() is lost.
    speak(u: any) { if (performance.now() - (w.cancelled ?? -999) < 100 || w.dumb) return; w.said.push(u.text); this.speaking = true; setTimeout(() => u.onstart?.(), 5); setTimeout(() => { this.speaking = false; u.onend?.(); }, 150); } } });
  w.SpeechSynthesisUtterance = class { text: string; constructor(t: string) { this.text = t; } };
};
async function open(width: number, height: number, more: object = {}, ears = true, calm = true): Promise<Page> {
  const context = await chrome.newContext({ viewport: { width, height }, locale: 'en-GB', permissions: ['clipboard-read', 'clipboard-write'], ...more });
  const p = await context.newPage();
  p.on('pageerror', e => { throw e; });
  p.on('console', m => { if (m.type() === 'error' && !/status of (404|429|501|503)/.test(m.text())) throw new Error(m.text()); });
  if (calm) await p.addInitScript(() => { if (!localStorage.nihonic) localStorage.nihonic = '{"calm":true}'; });
  if (ears) await p.addInitScript(pretend); else await p.addInitScript(() => { delete (window as any).SpeechRecognition; delete (window as any).webkitSpeechRecognition; });
  await p.goto('http://localhost:8790/');
  return p;
}
const shot = (p: Page, name: string) => p.screenshot({ path: `${OUT}/${name}.png` });
async function fits(p: Page, what: string) {
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${what}: scrolls sideways`);
  const small = await p.evaluate(() => [...document.querySelectorAll<HTMLElement>('button, select, a.button')].filter(e => !e.matches('.q, .fix .icon, .acts .icon, .word .icon, .newer') && e.offsetParent && getComputedStyle(e).visibility === 'visible').map(e => [e.getBoundingClientRect(), e.ariaLabel || e.textContent] as const)
    .filter(([r]) => r.width && (r.height < 43.5 || r.width < 43.5)).map(([r, n]) => `${n} ${r.width}x${r.height}`));
  assert.deepEqual(small, [], `${what}: too small for a thumb`);
}

const answers = (p: Page, n: number) => p.waitForFunction(k => document.querySelectorAll('.answer').length === k, n);
const last = (p: Page) => p.locator('.mine').last().innerText();
const popup = (p: Page) => p.locator('#pop').innerText();


// ---- The first page: three languages, questions, and never again if somebody says so ----
let p = await open(320, 640, {}, true, false);
await p.waitForSelector('.splash .hero');
for (const [name, says] of [['Español', /Te corrige al instante/], ['中文', /马上得到纠正/], ['English', /Get corrected instantly/]] as const) {
  await p.locator('.tongues').getByText(name).click();
  await p.waitForFunction(x => new RegExp(x).test(document.querySelector('.splash h1')?.textContent ?? ''), says.source);
  assert.match(await p.locator('.ears').innerText(), /TinyASR/);
  assert.equal(await p.locator('.all details').count(), 6);
  await fits(p, `splash, ${name}`);
  assert.ok(await p.evaluate(() => { const d = document.getElementById('panel')!; return d.scrollWidth <= d.clientWidth; }), `${name}: the splash scrolls sideways`);
}
for (const [w, hgt] of [[360, 640], [412, 830], [1280, 640], [1440, 900]] as const) {
  await p.setViewportSize({ width: w, height: hgt });
  assert.ok(await p.evaluate(() => document.querySelector('.ways')!.getBoundingClientRect().bottom <= document.querySelector('.go')!.getBoundingClientRect().top), `${w}x${hgt}: how it works is cut off`);
}
await shot(p, 'splash-wide');
await p.setViewportSize({ width: 375, height: 720 });
await shot(p, 'splash-phone');
await p.locator('.all > summary').click();
await p.locator('.all details summary').first().click();
assert.match(await p.locator('.all details[open]').innerText(), /open source/);
await p.keyboard.press('Escape');
await p.reload();
await p.waitForSelector('.splash .hero');
await p.locator('.splash .check').click();
await p.locator('.splash .go .solid').click();
assert.equal(await p.getAttribute('#text', 'placeholder'), 'Listening…', 'Start talking listens');
await p.reload();
await p.waitForSelector('.starter');
await p.waitForTimeout(400);
assert.equal(await p.locator('.splash').count(), 0, 'stays away');
await p.locator('#menu').click();
await p.getByRole('button', { name: 'FAQ' }).click();
await p.waitForSelector('.splash .hero');
assert.ok(await p.locator('.splash .check input').isChecked());


// ---- Phone: write, get corrected ----
p = await open(375, 720);
await p.waitForSelector('.starter');
await fits(p, 'phone, first visit');
await shot(p, 'phone-start');
await p.locator('#brain').click();
assert.match(await popup(p), /8 free answers in 24 hours[^]*paid API[^]*own local server/);
await shot(p, 'phone-free');
await p.fill('#text', 'きのう映画を見ます');
await p.press('#text', 'Enter');
await p.waitForSelector('.answer');
assert.equal(await p.locator('.fix [lang=ja]').evaluate(e => [...e.childNodes].map(n => n.nodeType === 3 ? n.textContent : (n as Element).firstChild!.textContent).join('')), 'きのう映画を見ました。');
assert.equal(await p.locator('.tr:visible').count(), 0);
await p.locator('.said').getByRole('button', { name: 'Translation' }).click();
assert.equal(await p.locator('.said .tr').innerText(), 'I watch a movie yesterday');
await shot(p, 'phone-said');
await p.locator('.answer').getByRole('button', { name: 'Translation' }).click();
assert.match(await p.locator('.answer .tr').innerText(), /What movie/);
assert.equal(await p.locator('.fix').getByRole('button', { name: 'Copy' }).count(), 1);
await p.locator('.answer').getByRole('button', { name: 'Copy' }).click();
assert.match(await p.evaluate(() => navigator.clipboard.readText()), /^いいですね。何\(なん\)の映画\(えいが\)/);
await p.locator('.answer').getByRole('button', { name: 'Copy' }).click({ delay: 700 });
assert.match(await p.evaluate(() => navigator.clipboard.readText()), /<ruby>映画<rt>えいが<\/rt><\/ruby>/);
await p.getByRole('button', { name: 'Save as MP3' }).click();
await p.waitForFunction(() => /Android app/.test(document.getElementById('pop')!.innerText));
await fits(p, 'phone, chat');
await shot(p, 'phone-chat');


// ---- The dictionary: a touch on a word, and the panel ----
await p.locator('.answer .ja ruby', { hasText: '映' }).click();

await p.waitForFunction(() => /movie/.test(document.getElementById('pop')!.innerText));
await shot(p, 'phone-touch');
await p.keyboard.press('Escape');
await p.getByRole('button', { name: 'Dictionary' }).click();
await p.fill('input[type=search]', 'tabe');
await p.waitForFunction(() => /食/.test(document.querySelector('.word h3')?.textContent ?? ''));
await p.fill('input[type=search]', 'station');
await p.waitForFunction(() => /駅/.test(document.querySelectorAll('.word h3')[1]?.textContent ?? ''));
await fits(p, 'phone, dictionary');
await shot(p, 'phone-dictionary');
await p.locator('.word').nth(1).getByRole('button', { name: 'Insert' }).click();
assert.equal(await p.inputValue('#text'), '駅');
await p.fill('#text', '');


// ---- Three ways to talk, one button ----
const mic = p.locator('#mic'), mode = p.locator('#mode');
assert.equal(await mode.getAttribute('aria-label'), 'Tap');
await mic.click();
assert.equal(await p.getAttribute('#text', 'placeholder'), 'Listening…');
await p.evaluate(() => (window as any).ears.hear('今日は', '今日はいい天気ですね'));
await shot(p, 'phone-listening');
await mic.click();
await answers(p, 2);
assert.equal(await p.locator('#brain').innerText(), 'Free 5/8');
assert.equal(await last(p), '今日はいい天気ですね');
assert.match(await p.evaluate(() => (window as any).said.at(-1)), /^そうですか。それは楽しそうですね/);
assert.equal(await p.locator('.answer b').count(), 0, 'the AI cannot write HTML');
await p.waitForTimeout(400);
await mode.click();
assert.equal(await mode.getAttribute('aria-label'), 'Hands-free');
assert.match(await popup(p), /Just talk[^]*screen off/);
await shot(p, 'phone-mode');
await mic.click();
const before = await p.evaluate(() => (window as any).starts);
await p.evaluate(() => (window as any).ears.hear('はい'));
await p.waitForFunction(n => document.querySelectorAll('.answer').length === 3 && (window as any).starts === n + 1, before);
await p.evaluate(() => (window as any).ears.end());
await p.waitForFunction(n => (window as any).starts === n + 2, before);
await p.keyboard.press('Escape');
await p.waitForTimeout(100);
assert.equal(await p.getAttribute('#text', 'placeholder'), 'Write here');
await mode.click();
assert.equal(await mode.getAttribute('aria-label'), 'Hold');
const at = (await mic.boundingBox())!;
await p.mouse.move(at.x + 20, at.y + 20);
await p.mouse.down();
await p.evaluate(() => (window as any).ears.hear('駅はどこですか'));
await p.mouse.up();
await answers(p, 4);
assert.equal(await last(p), '駅はどこですか');
await p.waitForTimeout(400);

// Proactive: after some silence it asks, up to three times. A word of the learner makes it start over.
await mode.click();
assert.equal(await mode.getAttribute('aria-label'), 'Proactive');
assert.match(await popup(p), /stay quiet/);
await shot(p, 'phone-proactive');
await p.evaluate(() => { const w = window as any; w.hurry = true; w.waits = []; });
await mic.click();
await answers(p, 5);
assert.match(await p.evaluate(() => (window as any).said.at(-1)), /何回見ましたか/);
await p.waitForFunction(() => (window as any).waits.includes(14_000));
await answers(p, 6);
await p.evaluate(() => { (window as any).hurry = false; });
await p.waitForFunction(() => document.getElementById('text')!.getAttribute('placeholder') === 'Listening…');
await p.evaluate(() => (window as any).ears.hear('二回です'));
await answers(p, 7);
assert.equal(await last(p), '二回です');
await p.waitForFunction(() => document.getElementById('text')!.getAttribute('placeholder') === 'Listening…');
await p.evaluate(() => { (window as any).hurry = true; });
await mic.click();
await p.waitForTimeout(200);
await mic.click();
await answers(p, 10);
await p.waitForFunction(() => /Stopped/.test(document.getElementById('pop')!.innerText));
await p.waitForTimeout(500);
assert.equal(await p.locator('.answer').count(), 10, 'three questions, then it is over');
assert.equal(await mic.getAttribute('aria-label'), 'Talk');
await p.evaluate(() => { (window as any).hurry = false; });


// ---- Drawer ----
await p.getByRole('button', { name: 'Menu' }).click();
await p.waitForTimeout(300);
await fits(p, 'phone, drawer');
assert.equal(await p.getByRole('link', { name: 'Download app' }).getAttribute('href'), 'https://github.com/PacifAIst/nihonic/releases/latest/download/nihonic.apk');
await p.getByRole('button', { name: 'Offline for PC' }).click();
assert.match(await popup(p), /LM Studio/);
assert.deepEqual(await p.locator('#pop a').evaluateAll(all => all.map(a => `${a.textContent} ${(a as HTMLAnchorElement).href.split('/').pop()}`)), ['Windows nihonic-offline-windows.zip', 'macOS nihonic-offline-macos.zip', 'Linux nihonic-offline-linux.zip']);
await shot(p, 'phone-pc');
await p.getByRole('button', { name: 'Offline for PC' }).click();
await shot(p, 'phone-drawer');
await p.locator('.chats').getByRole('button', { name: /^More/ }).click();
await p.getByRole('button', { name: 'Rename' }).click();
await p.keyboard.type('Cinema');
await p.keyboard.press('Enter');
await p.locator('.chats').getByRole('button', { name: 'Cinema', exact: true }).waitFor();
const file = p.waitForEvent('download');
await p.getByRole('button', { name: 'Export' }).click();
assert.equal((await file).suggestedFilename(), 'nihonic-Cinema.md');
await p.selectOption('select[name=tone]', 'keigo');
assert.equal(await p.locator('.starter').first().innerText().then(s => s.replace(/\s/g, '')), 'チェックインをお願ねがいします。');
await p.getByRole('button', { name: 'Cinema', exact: true }).click();
await answers(p, 10);


// ---- Trouble has a way out ----
status = 503;
await p.fill('#text', 'はい');
await mic.click();
await p.waitForSelector('.trouble');
await p.waitForTimeout(300);
await shot(p, 'phone-trouble');
status = 200;
await p.getByRole('button', { name: 'Try again' }).click();
await p.waitForFunction(() => document.querySelectorAll('.answer').length === 11 && !document.querySelector('.trouble'));
// Stopping gives the sentence back.
wait = 5000;
await p.fill('#text', 'もう一度');
await p.press('#text', 'Enter');
await p.waitForSelector('.wait');
await mic.click();
await p.waitForFunction(() => (document.getElementById('text') as HTMLTextAreaElement).value === 'もう一度');
wait = 50;
// Gone after a reload, unless asked to keep.
await p.reload();
await p.waitForSelector('.starter');
await p.getByRole('button', { name: 'Menu' }).click();
await p.locator('#drawer').getByRole('button', { name: 'Settings' }).click();
await p.waitForTimeout(250);
await p.getByRole('button', { name: /^Test/ }).first().click();
assert.match(await p.evaluate(() => (window as any).said.at(-1)), /いい天気/);
await fits(p, 'phone, settings');
await shot(p, 'phone-settings');
// Pressed twice, it still speaks. And without a voice, it says so.
await p.getByRole('button', { name: /^Test/ }).first().click();
await p.waitForFunction(() => (window as any).said.length >= 2);
await p.evaluate(() => { (window as any).dumb = true; });
await p.waitForTimeout(400);
await p.getByRole('button', { name: /^Test/ }).first().click();
await p.waitForFunction(() => /Japanese voice/.test(document.getElementById('pop')!.innerText));
await shot(p, 'phone-mute');
await p.evaluate(() => { (window as any).dumb = false; });
await p.getByText('Keep chats until I close this tab').click();
await p.getByRole('button', { name: 'Close', exact: true }).click();
await p.locator('#theme').click();
await p.locator('.starter').first().click();
await p.waitForSelector('.answer');
await p.reload();
await answers(p, 1);
await shot(p, 'phone-dark');
await p.goto('http://localhost:8790/privacy');
await shot(p, 'phone-privacy');


// ---- An AI of one's own ----
p = await open(375, 720);
const asked: { url: string; auth: string | undefined; body: any }[] = [];
const reply = JSON.stringify({ ja: '{駅|えき}ですね。', tr: 'The station, right.', fix_ja: '', fix_why: '' });
/** Half a second of sound, as a voice server sends it. */
const wav = Buffer.alloc(44 + 24000);
wav.write('RIFF', 0); wav.writeUInt32LE(24036, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(24000, 24); wav.writeUInt32LE(48000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(24000, 40);
await p.route(/https:\/\/(openrouter\.ai|api\.test|mcp\.test|vox\.test)\//, async r => {
  const q = r.request(), url = q.url(), o = q.postDataJSON() as any;
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*, authorization' };
  if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
  asked.push({ url, auth: q.headers().authorization, body: o });
  const json = (x: unknown, status = 200) => r.fulfill({ status, headers: cors, contentType: 'application/json', body: JSON.stringify(x) });
  const sound = () => r.fulfill({ status: 200, headers: cors, contentType: 'audio/wav', body: wav });
  if (url.includes('output_modalities=speech')) return json({ data: [{ id: 'dear/voice', supported_voices: ['x'], pricing: { prompt: '0.00002' } }, { id: 'hexgrad/kokoro-82m', supported_voices: ['af_alloy', 'jm_kumo', 'jf_alpha'], pricing: { prompt: '0.00000062' } }] });
  if (url.endsWith('/audio/speech')) return o.voice === 'nobody' ? json({ error: { message: 'no such voice' } }, 404) : sound();
  if (url.endsWith('/speakers') && url.includes('vox.test')) return json([{ name: 'ずんだもん', styles: [{ name: 'ノーマル', id: 3 }, { name: 'ささやき', id: 22 }] }]);
  if (url.includes('/audio_query')) return json({ speedScale: 1, accent_phrases: [] });
  if (url.includes('/synthesis')) return sound();
  if (/\/(speakers|voices)$/.test(url)) return json({ detail: 'Not Found' }, 404);
  if (url.includes('mcp.test/say')) return json({ jsonrpc: '2.0', id: o.id, result: o.method === 'tools/list' ? { tools: [{ name: 'speak', inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] } }] } : { content: [{ type: 'audio', mimeType: 'audio/wav', data: wav.toString('base64') }] } });
  if (url.endsWith('/endpoints')) return json({ data: { endpoints: [{ provider_name: 'Costly', tag: 'costly', pricing: { prompt: '0.0000002', completion: '0.000001' } }, { provider_name: 'DeepInfra', tag: 'deepinfra/fp8', pricing: { prompt: '0.00000002', completion: '0.0000001' } }] } });
  if (url.endsWith('/models')) return json({ data: [{ id: 'some/model' }] });
  if (url.includes('mcp.test')) return json({ jsonrpc: '2.0', id: o.id, result: o.method === 'tools/list' ? { tools: [{ name: 'ask_model', inputSchema: { type: 'object', properties: { prompt: { type: 'string' } }, required: ['prompt'] } }] } : { content: [{ type: 'text', text: reply }] } });
  if (o.model === 'wrong') return json({ error: { message: 'model "wrong" not found' } }, 404);
  return json({ model: o.model, usage: { cost: 0.001 }, choices: [{ message: { content: reply } }] });
});
await p.waitForSelector('.starter');
await p.locator('#brain').click();
await p.locator('#pop').getByRole('button', { name: 'Change' }).click();
const choose = (kind: string) => p.selectOption('select[name=brain]', kind), test = p.locator('.panel > .button', { hasText: 'Test' }).first();
const says = (r: RegExp) => p.waitForFunction(x => new RegExp(x).test(document.getElementById('pop')!.innerText), r.source);
const put = async (name: string, value: string) => { await p.fill(`[name=${name}]`, value); await p.press(`[name=${name}]`, 'Tab'); };
await choose('own');
await test.click();
await says(/neither an API key/);
await put('key-openrouter', 'sk-or-1');
await p.waitForFunction(() => document.querySelectorAll('select[name=provider] option').length === 3);
assert.deepEqual(await p.locator('select[name=provider] option').allInnerTexts(), ['The cheapest', 'DeepInfra (fp8): $0.02 / $0.1', 'Costly: $0.2 / $1']);
await shot(p, 'phone-own-key');
await p.selectOption('select[name=provider]', 'deepinfra/fp8');
await test.click();
await says(/It works/);
assert.deepEqual([asked.at(-1)!.auth, asked.at(-1)!.body.provider], ['Bearer sk-or-1', { only: ['deepinfra/fp8'], allow_fallbacks: false }]);
await choose('api');
await put('apiUrl', 'api.test');
await put('key-api', 'k2');
await put('apiModel', 'wrong');
await test.click();
await says(/404 model "wrong" not found/);
await put('apiModel', 'right');
await test.click();
await says(/It works: right/);
assert.deepEqual([asked.at(-1)!.url, asked.at(-1)!.auth], ['https://api.test/v1/chat/completions', 'Bearer k2']);
await fits(p, 'phone, another API');
await choose('local');
await shot(p, 'phone-local');
await choose('mcp');
await put('mcpUrl', 'https://mcp.test/mcp');
await p.waitForFunction(() => document.querySelector<HTMLSelectElement>('select[name=mcpTool]')!.value === 'ask_model');
await test.click();
await says(/It works: ask_model/);
await shot(p, 'phone-mcp');
await p.getByRole('button', { name: 'Close', exact: true }).click();
await p.fill('#text', '駅');
await p.press('#text', 'Enter');
await p.waitForSelector('.answer');
assert.equal(await p.locator('#brain').innerText(), 'ask_model');

// ---- And a voice of one's own ----
await p.locator('#brain').click();
await p.locator('#pop').getByRole('button', { name: 'Change' }).click();
const speaker = (kind: string) => p.selectOption('select[name=speaker]', kind), hear = p.locator('[data-say]');
const last_ = (what: string) => asked.filter(x => x.url.includes(what)).at(-1)!, count = (what: string) => asked.filter(x => x.url.includes(what)).length;
const until = async (f: () => boolean, what: string) => { for (let i = 0; i < 60 && !f(); i++) await p.waitForTimeout(50); assert.ok(f(), what); };
await speaker('own');
await p.waitForFunction(() => document.querySelectorAll('select[name=sayVoice] option').length === 3);
assert.deepEqual(await p.locator('select[name=sayVoice] option').allInnerTexts(), ['jm_kumo', 'jf_alpha', 'af_alloy']);
assert.equal(await p.locator('select[name=sayVoice]').inputValue(), 'jf_alpha');
await hear.click();
await until(() => count('/audio/speech') === 1, 'it asks OpenRouter for a voice');
assert.deepEqual([last_('/audio/speech').auth, last_('/audio/speech').body.model, last_('/audio/speech').body.voice, last_('/audio/speech').body.speed], ['Bearer sk-or-1', 'hexgrad/kokoro-82m', 'jf_alpha', 0.9]);
await shot(p, 'phone-voice-own');
await speaker('api');
await put('sayApiUrl', 'https://api.test/v1');
await put('sayApiModel', 'tts');
await put('sayApiVoice', 'nobody');
await hear.click();
await says(/404 no such voice/);
await put('sayApiVoice', 'somebody');
await hear.click();
await until(() => last_('api.test/v1/audio').body.voice === 'somebody', 'another API');
await speaker('local');
await put('sayLocalUrl', 'https://vox.test');
await p.waitForFunction(() => document.querySelector('select[name=sayLocalVoice]')?.textContent === 'ずんだもん (ノーマル)ずんだもん (ささやき)');
await hear.click();
await until(() => count('/synthesis?speaker=3') === 1, 'VOICEVOX');
assert.equal(last_('/synthesis').body.speedScale, 0.9);
await shot(p, 'phone-voice-local');
await speaker('mcp');
await put('sayMcpUrl', 'https://mcp.test/say');
await p.waitForFunction(() => document.querySelector<HTMLSelectElement>('select[name=sayMcpTool]')!.value === 'speak');
await p.getByRole('button', { name: 'Close', exact: true }).click();
// The same voice as a file, packed as MP3 in the browser.
const mp3 = p.waitForEvent('download');
await p.getByRole('button', { name: 'Save as MP3' }).click();
const f3 = await mp3;
assert.match(f3.suggestedFilename(), /\.mp3$/);
assert.equal(readFileSync(await f3.path())[0], 0xff);

// ---- Many chats: the list scrolls, the buttons stay ----
await p.getByRole('button', { name: 'Menu' }).click();
await p.waitForTimeout(250);
const foot = async () => (await p.locator('.foot').boundingBox())!.y, one = await foot();
for (let i = 0; i < 14; i++) {
  await p.getByRole('button', { name: 'New chat' }).click();
  await p.locator('.starter').first().click();
  await answers(p, 1);
  await p.getByRole('button', { name: 'Menu' }).click();
  await p.waitForTimeout(220);
}
assert.equal(await foot(), one);
assert.ok(await p.locator('.chats').evaluate(e => e.scrollHeight > e.clientHeight + 100));
await fits(p, 'phone, many chats');
await shot(p, 'phone-many');

// ---- Every language, on a narrow phone ----
p = await open(320, 568);
await p.waitForSelector('.starter');
for (const code of ['es', 'zh', 'vi', 'de', 'it', 'fr', 'th', 'id', 'ms', 'pt', 'fil', 'en']) {
  await p.locator('#menu').click();
  await p.waitForTimeout(220);
  await p.selectOption('select[name=language]', code);
  await p.waitForFunction(c => document.documentElement.lang === c, code);
  await fits(p, `320 px, ${code}`);
  if (code === 'th' || code === 'de') await shot(p, `size-320-${code}`);
  await p.mouse.click(315, 300);
  await p.waitForTimeout(220);
}


// ---- Other sizes, Spanish, no ears ----
for (const [w, hgt] of [[768, 1024], [1440, 900]] as const) {
  p = await open(w, hgt, { locale: 'es-ES' }, w !== 768);
  await p.waitForSelector('.starter');
  await p.fill('#text', 'きのう映画を見ます');
  await p.press('#text', 'Enter');
  await p.waitForSelector('.answer');
  await p.locator('.answer .acts button').first().click();
  await p.waitForTimeout(500);
  await fits(p, `${w} px`);
  await shot(p, `size-${w}`);
}
await chrome.close();


// ---- TinyASR in the page: download, then a real sentence in the microphone ----
{
  const said = readFileSync('android/sample.wav'), rate = said.readUInt32LE(24), all = Buffer.concat([said.subarray(0, 44), Buffer.alloc(rate * 3), said.subarray(44), Buffer.alloc(rate * 8)]);
  all.writeUInt32LE(all.length - 8, 4);
  all.writeUInt32LE(all.length - 44, 40);
  const file = resolve(OUT, 'microphone.wav');
  writeFileSync(file, all);
  const c = await chromium.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' }), args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-audio-capture=${file}`, '--autoplay-policy=no-user-gesture-required'] });
  const x = await (await c.newContext({ viewport: { width: 375, height: 720 }, locale: 'en-GB', permissions: ['microphone'] })).newPage();
  x.on('pageerror', e => { throw e; });
  await x.addInitScript(() => { if (!localStorage.nihonic) localStorage.nihonic = '{"calm":true}'; });
  await x.addInitScript(() => { delete (window as any).SpeechRecognition; delete (window as any).webkitSpeechRecognition; });
  await x.goto('http://localhost:8790/');
  await x.waitForSelector('.starter');
  await x.locator('#mic').click();
  assert.match(await x.locator('#pop').innerText(), /can't turn speech into text[^]*TinyASR[^]*Download \(41 MB\)/);
  await shot(x, 'tiny-offer');
  await x.locator('#pop [data-tiny]').click();
  await x.waitForFunction(() => /stays on this device/.test(document.getElementById('pop')!.innerText), null, { timeout: 60_000 });
  await x.keyboard.press('Escape');
  await x.locator('#mode').click();
  await x.keyboard.press('Escape');
  await x.locator('#mic').click();
  await x.waitForSelector('.answer', { timeout: 60_000 });
  const heard = await x.locator('.mine').first().innerText();
  console.log('TinyASR in Chrome heard:', heard);
  assert.match(heard, /[\u4e00-\u9fff]/, 'with kanji');
  await x.locator('#mic').click();
  // The next visit finds it on the device.
  await x.reload();
  await x.waitForSelector('.starter');
  await x.route('**/tiny/*', () => { throw new Error('downloaded again'); });
  if (await x.locator('#mode').getAttribute('aria-label') !== 'Hands-free') throw new Error('mode forgotten');
  await x.locator('#mic').click();
  await x.waitForSelector('.answer', { timeout: 60_000 });
  await c.close();
}
server.close();
console.log('The website works.');
