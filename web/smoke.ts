// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

/** Uses the website like a person would, in a real Chrome, with a pretend AI. node web/smoke.ts [folder for pictures] */
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname } from 'node:path';
import { chromium, type Page } from 'playwright-core';
import type { Provider } from '../brain/client.ts';
import { talk } from '../worker/api.ts';

const OUT = process.argv[2] ?? 'web/out';
mkdirSync(OUT, { recursive: true });
let status = 200, wait = 50;
const brain: Provider = { url: 'https://ai.test/v1', model: 'm', fetch: async (_u, init) => {
  const said = JSON.parse(String(init!.body)).messages.at(-1).content as string;
  await new Promise(r => setTimeout(r, wait));
  const o = /見ます/.test(said)
    ? { ja: 'いいですね。{何|なん}の{映画|えいが}を{見|み}ましたか。だれと{行|い}きましたか。', tr: 'Nice. What movie did you see? Who did you go with?', fix_ja: 'きのう{映画|えいが}を{見|み}ました。', fix_why: 'Yesterday is in the past, so the verb is 見ました.' }
    : { ja: 'そうですか。それは{楽|たの}しそうですね。<b>', tr: 'I see. That sounds fun.', fix_ja: '', fix_why: '' };
  return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(o) } }] }), { status });
} };
const TYPES: Record<string, string> = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8' };
const headers = Object.fromEntries(readFileSync('web/dist/_headers', 'utf8').split('\n').slice(1).filter(Boolean).map(l => { const i = l.indexOf(':'); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; }).filter(([k]) => !/Strict/.test(k!)));
const server = createServer(async (req, res) => {
  const url = `http://localhost:8790${req.url}`;
  if (req.url === '/api/talk') {
    const parts: Buffer[] = [];
    for await (const p of req) parts.push(p as Buffer);
    const r = await talk(new Request(url, { method: 'POST', headers: { origin: req.headers.origin ?? '' }, body: Buffer.concat(parts) }), brain, { enter: async () => ({ left: 5 }), giveBack: async () => {}, closeDay: async () => {} });
    return res.writeHead(r.status, { 'content-type': 'application/json' }).end(await r.text());
  }
  if (req.url === '/api/voice') return res.writeHead(501, { 'content-type': 'application/json' }).end('{"error":"off"}');
  const file = req.url === '/' ? '/index.html' : req.url === '/privacy' ? '/privacy.html' : req.url!;
  try { res.writeHead(200, { ...headers, 'content-type': TYPES[extname(file)]! }).end(readFileSync('web/dist' + file)); } catch { res.writeHead(404).end(); }
}).listen(8790);

const chrome = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' });
/** Ears that hear what the test wants, and a mouth that needs no sound card. */
const pretend = () => {
  const w = window as any;
  w.said = [];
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
async function open(width: number, height: number, more: object = {}, ears = true): Promise<Page> {
  const context = await chrome.newContext({ viewport: { width, height }, locale: 'en-GB', permissions: ['clipboard-read', 'clipboard-write'], ...more });
  const p = await context.newPage();
  p.on('pageerror', e => { throw e; });
  p.on('console', m => { if (m.type() === 'error' && !/status of (429|501|503)/.test(m.text())) throw new Error(m.text()); });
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


// ---- Phone: write, get corrected ----
let p = await open(375, 720);
await p.waitForSelector('.starter');
await fits(p, 'phone, first visit');
await shot(p, 'phone-start');
await p.locator('#brain').click();
assert.match(await popup(p), /low quality/);
await shot(p, 'phone-free');
await p.fill('#text', 'きのう映画を見ます');
await p.press('#text', 'Enter');
await p.waitForSelector('.answer');
assert.equal(await p.locator('.fix [lang=ja]').evaluate(e => [...e.childNodes].map(n => n.nodeType === 3 ? n.textContent : (n as Element).firstChild!.textContent).join('')), 'きのう映画を見ました。');
assert.equal(await p.locator('.answer .tr').isVisible(), false);
await p.getByRole('button', { name: 'Translation' }).click();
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


// ---- Drawer ----
await p.getByRole('button', { name: 'Menu' }).click();
await p.waitForTimeout(300);
await fits(p, 'phone, drawer');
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
await answers(p, 4);


// ---- Trouble has a way out ----
status = 503;
await p.fill('#text', 'はい');
await mic.click();
await p.waitForSelector('.trouble');
await p.waitForTimeout(300);
await shot(p, 'phone-trouble');
status = 200;
await p.getByRole('button', { name: 'Try again' }).click();
await p.waitForFunction(() => document.querySelectorAll('.answer').length === 5 && !document.querySelector('.trouble'));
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
await p.getByRole('button', { name: 'Settings' }).click();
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
server.close();
console.log('The website works.');
