// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

/**
 * The offline package like a person would use it: the real launcher, a real Chrome with a sentence in its microphone, and a pretend
 * LM Studio. node web/smoke-pc.ts <launcher> <folder "data"> [folder for pictures]
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { chromium } from 'playwright-core';

const [launcher, data, OUT = 'web/out'] = process.argv.slice(2);
mkdirSync(OUT, { recursive: true });
const AT = 'http://127.0.0.1:47811';
const asked: string[] = [];
const ai = createServer(async (req, res) => {
  let body = '';
  for await (const p of req) body += String(p);
  // No CORS headers, as in a fresh LM Studio. The launcher has to get along with that.
  res.writeHead(200, { 'content-type': 'application/json' });
  if (req.url === '/v1/models') return res.end(JSON.stringify({ data: [{ id: 'text-embedding-nomic' }, { id: 'google/gemma-4-e4b' }] }));
  asked.push(JSON.parse(body).messages.at(-1).content);
  res.end(JSON.stringify({ model: 'google/gemma-4-e4b', choices: [{ message: { content: JSON.stringify({ ja: 'いいですね。{何|なん}の{映画|えいが}ですか。', tr: 'Nice. Which movie?', fix_ja: '', fix_why: '', you_tr: 'I saw a movie.' }) } }] }));
});
const pc = spawn(launcher!, { env: { ...process.env, NIHONIC_DATA: data! }, stdio: 'inherit' });
try {
  const ready = async (what: string, body = '') => { for (let i = 0; ; i++) try { return await fetch(`${AT}/pc/${what}`, { method: 'POST', headers: { 'x-nihonic': '1' }, body }); } catch (e) { if (i > 100) throw e; await new Promise(r => setTimeout(r, 200)); } };
  await ready('state');
  // The microphone hears two quiet seconds, a sentence, and five quiet seconds, again and again.
  const wav = Buffer.from(await (await ready('say', JSON.stringify({ text: '週末に友達と映画を見ました。', voice: '6', rate: 0.9 }))).arrayBuffer());
  const rate = wav.readUInt32LE(24), all = Buffer.concat([wav.subarray(0, 44), Buffer.alloc(rate * 4), wav.subarray(44), Buffer.alloc(rate * 10)]);
  all.writeUInt32LE(all.length - 8, 4);
  all.writeUInt32LE(all.length - 44, 40);
  writeFileSync(`${OUT}/pc-microphone.wav`, all);
  const chrome = await chromium.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' }),
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-audio-capture=${process.cwd()}/${OUT}/pc-microphone.wav`.replace(`${process.cwd()}//`, '/'), '--autoplay-policy=no-user-gesture-required'] });
  const p = await (await chrome.newContext({ viewport: { width: 900, height: 700 }, locale: 'en-US', permissions: ['microphone'] })).newPage();
  p.on('pageerror', e => { throw e; });
  await p.goto(AT);
  await p.waitForSelector('.splash .hero');
  await p.locator('.splash .check').click();
  await p.keyboard.press('Escape');
  // Nobody answers yet, and the page says what to do.
  await p.waitForFunction(() => /install LM Studio/.test(document.querySelector('.limit')?.textContent ?? ''));
  await p.screenshot({ path: `${OUT}/pc-start.png` });
  await new Promise<void>(r => ai.listen(1234, '127.0.0.1', r));
  await p.getByRole('button', { name: 'Try again' }).click();
  await p.waitForFunction(() => document.getElementById('brain')!.innerText === 'gemma-4-e4b');

  const mic = p.locator('#mic'), mode = p.locator('#mode'), answers = (n: number) => p.waitForFunction(k => document.querySelectorAll('.answer').length >= k, n);
  await mode.click();
  assert.equal(await mode.getAttribute('aria-label'), 'Hands-free');
  await mic.click();
  await answers(2);
  assert.match(asked[0]!, /映画を見ました/);
  await p.screenshot({ path: `${OUT}/pc-talk.png` });
  await mic.click();
  await p.waitForTimeout(300);
  assert.equal(await mic.getAttribute('aria-label'), 'Talk');
  // Tap: press, wait for the whole sentence, press.
  const had = await p.locator('.answer').count();
  await p.keyboard.press('Escape');
  for (let i = 0; i < 2; i++) await mode.click();
  if (await mode.getAttribute('aria-label') !== 'Tap') await mode.click();
  await p.keyboard.press('Escape');
  await mic.click();
  await p.waitForTimeout(9000);
  await mic.click();
  await answers(had + 1);
  assert.match(asked.at(-1)!, /映画/);
  const file = p.waitForEvent('download');
  await p.waitForTimeout(3500);
  await p.getByRole('button', { name: 'Save as MP3' }).first().click();
  assert.match((await file).suggestedFilename(), /\.mp3$/);
  // The chats stay on this computer.
  await p.reload();
  await answers(had + 1);
  assert.ok(await p.locator('text=Offline for PC').count() === 0);
  await chrome.close();
  console.log('The offline package works. It heard:', asked[0]);
} finally {
  pc.kill();
  ai.close();
}
