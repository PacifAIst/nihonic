// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

/** Puts a headline around the pictures of shots.ts, and draws the feature graphic. node web/frames.ts <folder of shots.ts> */
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const DIR = process.argv[2]!, RED = '#d4002a';
const data = (f: string, type = 'image/png') => `data:${type};base64,${readFileSync(f).toString('base64')}`;
const logo = data('web/static/icon.svg', 'image/svg+xml');
const TEXT: Record<string, [string, string, string][]> = {
  en: [['correct', 'Mistakes, corrected in red', 'Say it your way. See how to say it better.'], ['talk', 'Real conversations in Japanese', 'With readings above every kanji.'], ['mode', 'It asks you, too', 'Hands-free, even with the screen off.'], ['start', 'Start with one tap', 'Beginner to advanced, casual to keigo.'], ['dict', 'Dictionary inside', '219,000 words, no internet needed.'], ['dark', 'Easy on your eyes', 'No ads. No account. No tracking.']],
  es: [['correct', 'Tus errores, corregidos en rojo', 'Dilo a tu manera y mira cómo decirlo mejor.'], ['talk', 'Conversa de verdad en japonés', 'Con la lectura sobre cada kanji.'], ['mode', 'Él también te pregunta', 'Manos libres, incluso con la pantalla apagada.'], ['start', 'Empieza con un toque', 'De principiante a avanzado, de informal a keigo.'], ['dict', 'Diccionario incluido', '219 000 palabras, sin internet.'], ['dark', 'Cómodo para la vista', 'Sin anuncios, sin cuenta, sin rastreo.']],
};
const base = `*{margin:0;box-sizing:border-box}body{font-family:Inter,'Noto Sans CJK JP',sans-serif;overflow:hidden}`;
const chrome = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const p = await chrome.newPage();
const save = async (html: string, w: number, h: number, file: string) => {
  await p.setViewportSize({ width: w, height: h });
  await p.setContent(`<style>${base}</style>${html}`, { waitUntil: 'load' });
  await p.evaluate(() => document.fonts.ready);
  writeFileSync(file, await p.screenshot());
};
for (const [lang, list] of Object.entries(TEXT)) {
  for (const [i, [name, head, sub]] of list.entries()) {
    const red = i === 0, bg = red ? RED : '#f4f4f2', ink = red ? '#fff' : '#111';
    await save(`<body style="width:1080px;height:1920px;background:${bg};color:${ink};text-align:center">
      <div style="height:440px;padding:0 70px;display:flex;flex-direction:column;justify-content:center;gap:26px">
        <h1 style="font-size:78px;line-height:1.08;letter-spacing:-.025em;text-wrap:balance">${head}</h1>
        <p style="font-size:38px;line-height:1.35;text-wrap:balance">${sub}</p></div>
      <div style="width:840px;margin:0 auto;border:14px solid #111;border-radius:56px;overflow:hidden;background:#111;box-shadow:0 30px 60px #0003"><img src="${data(`${DIR}/raw-${lang}/${name}.png`)}" style="width:100%;display:block"></div>`, 1080, 1920, `${DIR}/${lang}-${i + 1}-${name}.png`);
  }
  const [head, sub] = lang === 'es' ? ['Habla japonés.', 'Tus errores, en rojo.'] : ['Speak Japanese.', 'See your mistakes in red.'];
  await save(`<body style="width:1024px;height:500px;background:#fff;color:#111;position:relative">
    <div style="position:absolute;right:-150px;top:-60px;width:620px;height:620px;border-radius:50%;background:${RED}"></div>
    <div style="position:absolute;left:64px;top:0;height:500px;display:flex;flex-direction:column;justify-content:center;gap:20px">
      <div style="display:flex;align-items:center;gap:16px;font-size:40px;font-weight:700"><img src="${logo}" style="width:72px;height:72px">Nihonic</div>
      <h1 style="font-size:56px;line-height:1.12;letter-spacing:-.025em">${head}<br><span style="font-size:36px;font-weight:600">${sub}</span></h1></div>
    <div lang="ja" style="position:absolute;right:66px;top:130px;color:#fff;font-size:76px;font-weight:700;line-height:1.55;writing-mode:vertical-rl">日本語で<br>話そう</div>`, 1024, 500, `${DIR}/${lang}-feature.png`);
}
await chrome.close();
