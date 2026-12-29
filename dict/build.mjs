// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

/**
 * Cuts the dictionary into small files, so that a search only loads what it needs. All are sorted plain text.
 *   e/N.txt    500 entries each: flags (c: common, k: usually in kana, number of languages that translate it), kanji, kana, part of speech, English
 *   de|es|fr/N.txt  the same entries' meanings in that language, one line each
 *   j/N.txt    how something is written (hiragana for katakana) -> entries;  *X -> common words with the kanji X inside
 *   w-en/N.txt ...  words of the meanings -> entries, the best first
 *   meta.json  date, sizes, and the first key of every index file
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { brotliDecompressSync } from 'node:zlib';

const PER_ENTRY = 500, PER = { de: 1000, es: 5000, fr: 5000 }, INDEX_BYTES = 90_000, MOST = 60;
const STOP = new Set(['to', 'a', 'an', 'the', 'of', 'der', 'die', 'das', 'ein', 'eine', 'el', 'la', 'los', 'las', 'un', 'una', 'de', 'le', 'les', 'une', 'des', 'du']);
export const hiragana = s => s.replace(/[\u30a1-\u30f6]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
/** The words of a meaning, the way they are searched: small letters, no accents. */
export const tokens = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss').split(/[^a-z0-9]+/).filter(Boolean);

const bare = s => { for (let t; (t = s.replace(/\([^()]*\)/g, ' ')) !== s;) s = t; return s; };

export async function buildDict(out) {
  const [date, ...rows] = brotliDecompressSync(await readFile(new URL('jmdict.br', import.meta.url))).toString('utf8').split('\n');
  const entries = rows.map(r => r.split('\t'));
  const files = [];
  const put = async (name, text) => { files.push([`${name}.txt`, Buffer.byteLength(text)]); await writeFile(`${out}/${name}.txt`, text); };
  const meta = { date, entries: entries.length, per: { e: PER_ENTRY, ...PER }, index: {} };
  for (const d of ['e', 'de', 'es', 'fr', 'j', 'w-en', 'w-de', 'w-es', 'w-fr']) await mkdir(`${out}/${d}`, { recursive: true });

  for (let i = 0; i < entries.length; i += PER_ENTRY) await put(`e/${i / PER_ENTRY}`, entries.slice(i, i + PER_ENTRY).map(e => e.slice(0, 5).join('\t')).join('\n'));
  for (const [n, lang] of [[5, 'de'], [6, 'es'], [7, 'fr']]) {
    for (let i = 0; i < entries.length; i += PER[lang]) await put(`${lang}/${i / PER[lang]}`, entries.slice(i, i + PER[lang]).map(e => e[n]).join('\n'));
  }

  const index = async (name, map) => {
    const firsts = [];
    let lines = [], size = 0;
    const flush = async () => { if (lines.length) await put(`${name}/${firsts.length - 1}`, lines.join('\n')); lines = []; size = 0; };
    for (const key of [...map.keys()].sort()) {
      const line = `${key}\t${map.get(key).map(i => i.toString(36)).join(' ')}`;
      if (size > INDEX_BYTES) await flush();
      if (!lines.length) firsts.push(key);
      lines.push(line);
      size += Buffer.byteLength(line);
    }
    await flush();
    meta.index[name] = firsts;
  };
  const add = (map, key, i) => { const l = map.get(key); if (!l) map.set(key, [i]); else if (l[l.length - 1] !== i) l.push(i); };

  const written = new Map(), inside = new Map();
  entries.forEach(([flags, kanji, kana], i) => {
    for (const f of new Set([...kanji.split(';'), ...kana.split(';')].filter(Boolean).map(hiragana))) add(written, f, i);
    if (flags.includes('c')) for (const c of new Set(kanji.split(';').flatMap(f => [...f].slice(1).filter(c => c >= '\u3400' && c <= '\u9fff')))) add(inside, '*' + c, i);
  });
  for (const [k, l] of inside) written.set(k, l);
  const basic = i => (entries[i][0].includes('c') ? 10 : 0) + Number(entries[i][0].slice(-1));
  for (const [k, l] of written) written.set(k, l.sort((a, b) => basic(b) - basic(a) || a - b).slice(0, MOST));
  await index('j', written);

  for (const [n, lang] of [[4, 'en'], [5, 'de'], [6, 'es'], [7, 'fr']]) {
    const best = new Map();
    entries.forEach((e, i) => {
      const mine = new Map(), extra = (e[0].includes('c') ? 40 : 0) + 4 * Number(e[0].slice(-1)) + 8 - 2 * Math.min(4, e[2].split(';')[0].length);
      e[n].split('|').forEach((sense, s) => sense.split(';').forEach((gloss, g) => {
        // What stands in brackets explains the word, it is not the word.
        const all = tokens(bare(gloss)).filter(t => !STOP.has(t));
        for (const t of all) mine.set(t, Math.max(mine.get(t) ?? -99, 100 - 12 * s - 3 * g - 14 * (all.length - 1) + extra));
      }));
      for (const [t, score] of mine) { let l = best.get(t); if (!l) best.set(t, l = []); l.push([score, i]); }
    });
    await index(`w-${lang}`, new Map([...best].map(([t, l]) => [t, l.sort((a, b) => b[0] - a[0] || a[1] - b[1]).slice(0, MOST).map(x => x[1])])));
  }
  await writeFile(`${out}/meta.json`, JSON.stringify(meta));
  return { files, meta };
}
