// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

/**
 * Makes dict/jmdict.br from a release of jmdict-simplified, with only what Nihonic shows:
 *   node dict/update.ts jmdict-all-3.6.2.json
 * One line per entry: flags, kanji, kana, part of speech, then English, German, Spanish and French. Forms and meanings are
 * separated by ; and senses by |. Common words come first, then by reading, so that neighbours in a search are neighbours here.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { brotliCompressSync, constants } from 'node:zlib';

interface Form { common: boolean; text: string; tags: string[] }
interface Word { kanji: Form[]; kana: Form[]; sense: { partOfSpeech: string[]; misc: string[]; gloss: { lang: string; text: string }[] }[] }
const d = JSON.parse(readFileSync(process.argv[2]!, 'utf8')) as { dictDate: string; words: Word[] };

const LANGS = ['eng', 'ger', 'spa', 'fre'], SENSES = 6, GLOSSES = 6;
/** Spellings that are only there to be found, or that hardly anybody uses, come last. */
const odd = (f: Form) => f.tags.some(t => /^(sK|rK|iK|sk|rk|ik|oK|ok)$/.test(t));
const forms = (l: Form[]) => [...l.filter(f => !odd(f)), ...l.filter(odd)].map(f => f.text).slice(0, 8).join(';');
const clean = (s: string) => s.replace(/[\t\n]/g, ' ').replace(/;/g, ',').replace(/\|/g, '/').trim();

const lines = d.words.map(w => {
  const common = [...w.kanji, ...w.kana].some(f => f.common);
  const pos = [...new Set(w.sense.flatMap(s => s.partOfSpeech))].slice(0, 5).join(';');
  const senses = LANGS.map(lang => w.sense.map(s => s.gloss.filter(g => g.lang === lang).slice(0, GLOSSES).map(g => clean(g.text)).join(';')).filter(Boolean).slice(0, SENSES).join('|'));
  // "Usually written in kana": then kana is what the learner should see first.
  const kana = w.kanji.length && w.sense[0]?.misc.includes('uk') ? 'k' : '';
  // No list says how basic a word is. But volunteers of many languages translated the basic words first.
  const known = new Set(w.sense.flatMap(s => s.gloss.map(g => g.lang))).size;
  return { common, key: w.kana[0]!.text, line: [(common ? 'c' : '') + kana + known, forms(w.kanji), forms(w.kana), pos, ...senses].join('\t') };
});
lines.sort((a, b) => Number(b.common) - Number(a.common) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
const text = [d.dictDate, ...lines.map(l => l.line)].join('\n');
const out = brotliCompressSync(text, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_LGWIN]: 24, [constants.BROTLI_PARAM_SIZE_HINT]: text.length } });
writeFileSync(new URL('jmdict.br', import.meta.url), out);
console.log(`${lines.length} entries of ${d.dictDate}, ${text.length} characters, ${out.length} bytes`);
