// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

/** Pictures for the Play listing from the real page of the app. First: node web/build.mjs --app --play; then: node web/shots.ts <folder> */
import { mkdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname } from 'node:path';
import { chromium, type Page } from 'playwright-core';

const OUT = process.argv[2] ?? 'web/out/store', WWW = 'android/out/www';
const TYPES: Record<string, string> = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png' };
createServer((req, res) => {
  const file = req.url === '/' ? '/index.html' : req.url!.split('?')[0]!;
  try { res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(WWW + file)); } catch { res.writeHead(404).end(); }
}).listen(8792);

/** Stands in for Android, with answers written for the pictures. */
const android = (lang: string) => {
  const w = window as any;
  const tr = (en: string, es: string) => lang === 'es' ? es : en;
  const replies = [
    { ja: 'それはよかったですね！{京都|きょうと}で{何|なに}を{見|み}ましたか。', translation: tr('That sounds great! What did you see in Kyoto?', '¡Qué bien! ¿Qué viste en Kioto?'), fix: { ja: '{京都|きょうと}の{旅行|りょこう}は{楽|たの}しかったです。', why: tr('Past of 楽しい: drop い, add かったです.', 'Pasado de 楽しい: quita い y añade かったです.') }, said: tr('My trip to Kyoto was fun.', 'Mi viaje a Kioto fue divertido.') },
    { ja: '{秋|あき}のお{寺|てら}は{本当|ほんとう}にきれいですよ。{紅葉|こうよう}は{好|す}きですか。', translation: tr('Temples in autumn are really beautiful. Do you like autumn leaves?', 'Los templos en otoño son preciosos. ¿Te gustan las hojas de otoño?'), fix: null, said: tr('I saw old temples.', 'Vi templos antiguos.') },
  ];
  let n = 0;
  const emit = (name: string, o: unknown, ms = 5) => setTimeout(() => w.nihonic(name, o), ms);
  w.NihonicApp = { call(name: string, json: string) {
    const a = JSON.parse(json);
    if (name === 'hasSecret') return 'false';
    if (name === 'voices') emit('voices', [{ id: 'ja', name: 'Japanese', local: true, quality: 2, engine: 'Google' }]);
    if (name === 'say') emit('spoken', null, 60);
    if (name === 'http') emit('http', { id: a.id, status: 200, body: JSON.stringify(a.url.endsWith('/api/talk') ? replies[n++ % 2] : {}) }, 40);
    return 'null';
  } };
};

const chrome = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
for (const lang of ['en', 'es']) {
  mkdirSync(`${OUT}/raw-${lang}`, { recursive: true });
  const context = await chrome.newContext({ viewport: { width: 360, height: 640 }, deviceScaleFactor: 3, locale: lang === 'es' ? 'es-ES' : 'en-US', hasTouch: true, isMobile: true });
  const p: Page = await context.newPage();
  p.on('pageerror', e => { throw e; });
  await p.addInitScript(android, lang);
  await p.goto('http://localhost:8792/');
  await p.waitForSelector('.splash .hero');
  const shot = async (name: string) => { await p.waitForTimeout(500); await p.screenshot({ path: `${OUT}/raw-${lang}/${name}.png` }); };
  const say = async (text: string, n: number) => { await p.fill('#text', text); await p.press('#text', 'Enter'); await p.waitForFunction(k => document.querySelectorAll('.answer').length === k, n); };
  await p.waitForTimeout(2600);
  await shot('splash');
  await p.locator('.splash .check').click();
  await p.keyboard.press('Escape');
  await p.waitForSelector('.starter');
  await shot('start');
  await say('京都の旅行は楽しいでした。', 1);
  await shot('correct');
  await say('古いお寺を見ました。', 2);
  await p.locator('.answer button').first().click();
  await shot('talk');
  await p.locator('#mode').click(); await p.locator('#mode').click(); await p.locator('#mode').click();
  await shot('mode');
  await p.keyboard.press('Escape');
  await p.locator('#theme').click();
  await shot('dark');
  await p.locator('#theme').click();
  await p.locator('#book').click();
  await p.locator('#panel input').fill(lang === 'es' ? 'templo' : 'temple');
  await p.waitForTimeout(1500);
  await shot('dict');
  await context.close();
}
await chrome.close();
process.exit(0);
