// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

/** The dictionary: searches in kanji, kana, romaji or a meaning, and finds the word under a finger. Files: dict/build.mjs */

export interface Entry { id: number; common: boolean; kanji: string[]; kana: string[]; pos: string[]; /** Usually written in kana. */ plain: boolean; senses: string[]; /** The language of the senses. */ lang: string }
type Get = (file: string) => Promise<string>;
interface Meta { date: string; entries: number; per: Record<string, number>; index: Record<string, string[]> }

export const hiragana = (s: string) => s.replace(/[\u30a1-\u30f6]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
const tokens = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss').split(/[^a-z0-9]+/).filter(Boolean);
const STOP = new Set(['to', 'a', 'an', 'the', 'of', 'der', 'die', 'das', 'ein', 'eine', 'el', 'la', 'los', 'las', 'un', 'una', 'de', 'le', 'les', 'une', 'des', 'du']);
const JAPANESE = /[\u3040-\u30ff\u3400-\u9fff々]/;

// ---- Romaji ----

const ROMAJI: Record<string, string> = {};
{
  const rows: [string, string][] = [['', 'あいうえお'], ['k', 'かきくけこ'], ['g', 'がぎぐげご'], ['s', 'さしすせそ'], ['z', 'ざじずぜぞ'], ['t', 'たちつてと'], ['d', 'だぢづでど'], ['n', 'なにぬねの'],
    ['h', 'はひふへほ'], ['b', 'ばびぶべぼ'], ['p', 'ぱぴぷぺぽ'], ['m', 'まみむめも'], ['y', 'や ゆ よ'], ['r', 'らりるれろ'], ['w', 'わ   を']];
  for (const [c, row] of rows) [...row].forEach((k, i) => { if (k !== ' ') ROMAJI[c + 'aiueo'[i]] = k; });
  Object.assign(ROMAJI, { shi: 'し', chi: 'ち', tsu: 'つ', fu: 'ふ', ji: 'じ' });
  for (const [c, k] of [['ky', 'き'], ['gy', 'ぎ'], ['sh', 'し'], ['sy', 'し'], ['j', 'じ'], ['jy', 'じ'], ['zy', 'じ'], ['ch', 'ち'], ['ty', 'ち'], ['ny', 'に'], ['hy', 'ひ'], ['by', 'び'], ['py', 'ぴ'], ['my', 'み'], ['ry', 'り']] as const) {
    for (const [v, y] of [['a', 'ゃ'], ['u', 'ゅ'], ['o', 'ょ']] as const) ROMAJI[c + v] = k + y;
  }
}
/** Hiragana, or null if it is not romaji. */
export function fromRomaji(s: string): string | null {
  let out = '';
  s = s.toLowerCase().replace(/[āâ]/g, 'aa').replace(/[ūû]/g, 'uu').replace(/[ēê]/g, 'ei').replace(/[ōô]/g, 'ou').replace(/[^a-z'-]/g, '');
  while (s) {
    const n = [3, 2, 1].find(l => s.length >= l && ROMAJI[s.slice(0, l)]);
    if (out && s[0] === '-') { out += 'ー'; s = s.slice(1); }
    else if (n) { out += ROMAJI[s.slice(0, n)]; s = s.slice(n); }
    else if (/^n(?![aiueoy])/.test(s) || /^n'/.test(s)) { out += 'ん'; s = s.slice(s[1] === "'" ? 2 : 1); if (s[0] === 'n' && !/^n[aiueoy]/.test(s)) s = s.slice(1); }
    else if (/^([kstpgzdbcjf])\1|^tch/.test(s)) { out += 'っ'; s = s.slice(1); }
    else return null;
  }
  return out || null;
}

// ---- Back to the dictionary form ----

/** What a word is, so that no rule is used on the wrong kind: ichidan, godan, い-adjective, する, 来る, polite, て-form. */
const V1 = 1, V5 = 2, ADJ = 4, VS = 8, VK = 16, MASU = 32, TE = 64, END = 128;
const RULES: [from: string, to: string, was: number, is: number][] = [];
{
  const rule = (from: string, to: string, was: number, is: number) => { RULES.push([from, to, was, is]); };
  for (const [p, q] of [['ました', 'ます'], ['ません', 'ます'], ['ませんでした', 'ます'], ['ましょう', 'ます'], ['まして', 'ます'], ['ませ', 'ます']] as const) rule(p, q, END, MASU);
  // Ends of verbs that take the same shape for every kind: 食べ|ます, 行き|ます
  const after = (stem: string, to: string, is: number) => { rule(stem + 'ます', to, MASU | END, is); rule(stem + 'たい', to, ADJ | END, is); rule(stem + 'ながら', to, END, is); rule(stem + 'すぎる', to, V1 | END, is); rule(stem + 'そう', to, END, is); rule(stem + 'なさい', to, END, is); rule(stem + 'やすい', to, ADJ | END, is); rule(stem + 'にくい', to, ADJ | END, is); };
  const negative = (stem: string, to: string, is: number) => { rule(stem + 'ない', to, ADJ | END, is); rule(stem + 'ず', to, END, is); rule(stem + 'ぬ', to, END, is); };
  const past = (te: string, to: string, is: number) => {
    const ta = te.slice(0, -1) + (te.endsWith('で') ? 'だ' : 'た');
    rule(te, to, TE | END, is); rule(ta, to, END, is); rule(ta + 'ら', to, END, is); rule(ta + 'り', to, END, is);
  };
  for (const [d, a, i, e, o, te] of [['う', 'わ', 'い', 'え', 'お', 'って'], ['く', 'か', 'き', 'け', 'こ', 'いて'], ['ぐ', 'が', 'ぎ', 'げ', 'ご', 'いで'], ['す', 'さ', 'し', 'せ', 'そ', 'して'], ['つ', 'た', 'ち', 'て', 'と', 'って'],
    ['ぬ', 'な', 'に', 'ね', 'の', 'んで'], ['ぶ', 'ば', 'び', 'べ', 'ぼ', 'んで'], ['む', 'ま', 'み', 'め', 'も', 'んで'], ['る', 'ら', 'り', 'れ', 'ろ', 'って']] as const) {
    after(i, d, V5); negative(a, d, V5); past(te, d, V5);
    rule(a + 'れる', d, V1 | END, V5); rule(a + 'せる', d, V1 | END, V5); rule(e + 'る', d, V1 | END, V5); rule(e + 'ば', d, END, V5); rule(o + 'う', d, END, V5); rule(e, d, END, V5); rule(i, d, END, V5);
  }
  for (const k of ['行', 'い']) past(k + 'って', k + 'く', V5);
  // Honorific verbs are a little irregular: いらっしゃいます
  for (const k of ['いらっしゃ', 'おっしゃ', 'なさ', 'くださ', '下さ', 'ござ']) after(k + 'い', k + 'る', V5);
  after('', 'る', V1); negative('', 'る', V1); past('て', 'る', V1);
  for (const [x, was] of [['られる', V1], ['れる', V1], ['させる', V1], ['れば', END], ['よう', END], ['ろ', END]] as const) rule(x, 'る', was | END, V1);
  rule('', 'る', END, V1);
  for (const [stem, neg, d] of [['し', 'し', 'する']] as const) { after(stem, d, VS); negative(neg, d, VS); past('して', d, VS); rule('される', d, V1 | END, VS); rule('させる', d, V1 | END, VS); rule('できる', d, V1 | END, VS); rule('すれば', d, END, VS); rule('しよう', d, END, VS); rule('しろ', d, END, VS); }
  for (const [k, n] of [['来', '来'], ['き', 'こ']] as const) { const d = k === '来' ? '来る' : 'くる'; after(k, d, VK); negative(n, d, VK); past(k + 'て', d, VK); rule(n + 'られる', d, V1 | END, VK); rule(n + 'させる', d, V1 | END, VK); rule(n + 'よう', d, END, VK); rule(n + 'い', d, END, VK); }
  for (const [x, was] of [['くない', ADJ], ['かった', END], ['くて', TE], ['く', END], ['ければ', END], ['さ', END], ['そう', END], ['すぎる', V1]] as const) rule(x, 'い', was | END, ADJ);
  // て + another verb: 食べている, 見てください
  for (const te of ['て', 'で']) for (const [x, was] of [['いる', V1], ['る', V1], ['ある', V5], ['おく', V5], ['しまう', V5], ['みる', V1], ['いく', V5], ['くる', VK], ['ください', END], ['くださる', V5], ['くれる', V1], ['もらう', V5], ['いただく', V5], ['あげる', V1], ['ほしい', ADJ], ['も', END], ['は', END]] as const) rule(te + x, te, was | END, TE);
  rule('ちゃう', 'て', V5 | END, TE); rule('じゃう', 'で', V5 | END, TE); rule('ちゃ', 'て', END, TE);
}
const KIND: [RegExp, number][] = [[/^v1/, V1], [/^v5/, V5], [/^adj-i/, ADJ], [/^vs-[is]/, VS], [/^vk$/, VK]];
const kindOf = (pos: string[]) => pos.reduce((all, p) => all | (KIND.find(([r]) => r.test(p))?.[1] ?? 0), 0);

/** All forms that this one could come from, with the kinds they would have to be. The word itself comes first, with 0. */
export function origins(word: string): Map<string, number> {
  const out = new Map([[word, 0]]);
  let now: [string, number][] = [[word, END]];
  for (let depth = 0; depth < 5 && now.length; depth++) {
    const next: [string, number][] = [];
    for (const [w, kind] of now) {
      for (const [from, to, was, is] of RULES) {
        if (!(was & kind) || w.length < from.length || !w.endsWith(from)) continue;
        const v = w.slice(0, w.length - from.length) + to;
        if (v.length < 2 && !/[\u3400-\u9fff]/.test(v) || (out.get(v) ?? 0) & is || v === word) continue;
        out.set(v, (out.get(v) ?? 0) | is);
        next.push([v, is]);
      }
    }
    now = next;
  }
  return out;
}

// ---- Looking up ----

export class Dictionary {
  private meta: Promise<Meta> | null = null;
  private files = new Map<string, Promise<string[]>>();
  private get: Get;
  constructor(get: Get) { this.get = get; }

  info(): Promise<Meta> {
    return this.meta ??= this.get('meta.json').then(t => JSON.parse(t) as Meta).catch(e => { this.meta = null; throw e; });
  }

  private lines(file: string): Promise<string[]> {
    let f = this.files.get(file);
    if (!f) {
      f = this.get(file + '.txt').then(t => t.split('\n'));
      f.catch(() => this.files.delete(file));
      // An old phone has little memory. The oldest goes first.
      if (this.files.size > 60) this.files.delete(this.files.keys().next().value!);
      this.files.set(file, f);
    }
    return f;
  }

  /** The lines of an index whose key begins like this, at most `most`. */
  private async starting(index: string, prefix: string, most: number): Promise<[key: string, ids: number[]][]> {
    const firsts = (await this.info()).index[index];
    if (!firsts) return [];
    let at = 0;
    for (let lo = 0, hi = firsts.length - 1; lo <= hi;) { const mid = (lo + hi) >> 1; if (firsts[mid]! <= prefix) { at = mid; lo = mid + 1; } else hi = mid - 1; }
    const out: [string, number[]][] = [];
    for (; at < firsts.length && out.length < most && (firsts[at]! <= prefix || firsts[at]!.startsWith(prefix)); at++) {
      const lines = await this.lines(`${index}/${at}`);
      let lo = 0, hi = lines.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (lines[mid]!.slice(0, lines[mid]!.indexOf('\t')) < prefix) lo = mid + 1; else hi = mid; }
      for (; lo < lines.length && out.length < most && lines[lo]!.startsWith(prefix); lo++) {
        const tab = lines[lo]!.indexOf('\t');
        out.push([lines[lo]!.slice(0, tab), lines[lo]!.slice(tab + 1).split(' ').map(x => parseInt(x, 36))]);
      }
    }
    return out;
  }
  private async exactly(index: string, key: string): Promise<number[]> {
    const [first] = await this.starting(index, key, 1);
    return first && first[0] === key ? first[1] : [];
  }

  async entry(id: number, lang: string): Promise<Entry> {
    const { per } = await this.info();
    const line = async (dir: string) => (await this.lines(`${dir}/${Math.floor(id / per[dir]!)}`))[id % per[dir]!] ?? '';
    const [flags, kanji, kana, pos, en] = (await line('e')).split('\t') as [string, string, string, string, string];
    const own = per[lang] ? await line(lang) : '';
    const list = (s: string) => s.split(';').filter(Boolean);
    return { id, common: flags.includes('c'), plain: flags.includes('k'), kanji: list(kanji), kana: list(kana), pos: list(pos),
      senses: (own || en).split('|').map(s => s.split(';').join(', ')), lang: own ? lang : 'en' };
  }

  async search(text: string, lang: string, most = 20): Promise<Entry[]> {
    const q = text.trim(), found: number[] = [];
    if (!q) return [];
    const add = (ids: number[]) => { for (const i of ids) if (!found.includes(i)) found.push(i); };
    const written = async (key: string) => {
      const hits = await this.starting('j', key, 200);
      add(hits.filter(h => h[0] === key).flatMap(h => h[1]));
      if (found.length < most) {
        for (const [w, kind] of origins(key)) if (kind) for (const i of await this.exactly('j', w)) if (kindOf((await this.entry(i, 'en')).pos) & kind) add([i]);
      }
      // Entry numbers are smaller for common words, so they come before rare ones of the same length.
      add(hits.filter(h => h[0] !== key).flatMap(([k, ids]) => ids.map(i => [k.length + (i > 25_000 ? 4 : 0), i] as const)).sort((a, b) => a[0] - b[0]).map(x => x[1]));
      if (/^[\u3400-\u9fff]$/.test(key)) add(await this.exactly('j', '*' + key));
    };
    if (JAPANESE.test(q)) await written(hiragana(q.replace(/\s/g, '')));
    else {
      const all = tokens(q), words = all.filter(t => !STOP.has(t));
      const use = words.length ? words : all;
      const unfinished: number[] = [];
      for (const l of new Set([lang, 'en'])) {
        if (!use.length) break;
        let whole = true;
        const lists = await Promise.all(use.map(async (t, i) => {
          const exact = await this.exactly(`w-${l}`, t);
          // The last word may not be finished yet.
          if (!exact.length) whole = false;
          return i === use.length - 1 && exact.length < 5 ? [...exact, ...(await this.starting(`w-${l}`, t, 30)).flatMap(h => h[1])] : exact;
        }));
        const hits = lists.reduce((a, b) => { const s = new Set(b); return a.filter(i => s.has(i)); }).slice(0, most);
        if (whole) add(hits); else unfinished.push(...hits);
      }
      let kana = fromRomaji(q);
      // koohii is こおひい by the letter, but the word is コーヒー.
      const long = fromRomaji(q.toLowerCase().replace(/([aiueo])\1/g, '$1-'));
      if (long && long !== kana && (await this.exactly('j', long)).length) kana = long;
      if (kana && kana.length > 1) {
        const before = found.length, exact = await this.exactly('j', kana);
        // "essen" is German before it is エッセン.
        found.splice(before > 5 ? 3 : 0, 0, ...exact.filter(i => !found.includes(i)).slice(0, before > 5 ? 3 : most));
        if (found.length < most) await written(kana);
      }
      // "tabe" is the start of 食べる before it is the start of tabernacle.
      add(unfinished);
    }
    return Promise.all(found.slice(0, most).map(i => this.entry(i, lang)));
  }

  /** The longest word that begins here, whatever its form: 食べませんでした is 食べる. */
  async at(text: string, lang: string): Promise<{ length: number; entries: Entry[] } | null> {
    const run = /^[\u3040-\u30ff\u3400-\u9fffー々]+/.exec(text)?.[0].slice(0, 16) ?? '';
    for (let n = run.length; n > 0; n--) {
      const ids: number[] = [];
      for (const [w, kind] of origins(hiragana(run.slice(0, n)))) {
        for (const i of (await this.exactly('j', w)).slice(0, 12)) {
          if (ids.includes(i)) continue;
          if (!kind || kindOf((await this.entry(i, 'en')).pos) & kind) ids.push(i);
        }
        // A noun with する: 勉強しました
        if (kind & VS && w.endsWith('する') && w.length > 2) for (const i of await this.exactly('j', w.slice(0, -2))) if ((await this.entry(i, 'en')).pos.includes('vs') && !ids.includes(i)) ids.push(i);
      }
      // お and ご are politeness, not "tail" and "five": お待たせ
      if (n === 1 && /^[おご]/.test(run) && run.length > 1) {
        const rest = await this.at(run.slice(1), lang);
        if (rest && rest.length > 1) return { length: rest.length + 1, entries: rest.entries };
      }
      if (ids.length) return { length: n, entries: await Promise.all(ids.slice(0, 5).map(i => this.entry(i, lang))) };
    }
    return null;
  }

  /** The word that covers this place in a sentence, with where it begins. */
  async under(text: string, i: number, lang: string): Promise<{ from: number; length: number; entries: Entry[] } | null> {
    let best: { from: number; length: number; entries: Entry[] } | null = null;
    for (let from = i; from >= 0 && from > i - 8; from--) {
      if (!JAPANESE.test(text[from]!)) break;
      const hit = await this.at(text.slice(from), lang);
      if (hit && from + hit.length > i && (!best || hit.length > best.length)) best = { from, ...hit };
    }
    return best;
  }
}

/** Short names as in Japanese textbooks. They need no translation. */
export function kind(pos: string[]): string {
  const names: [RegExp, string][] = [[/^v1/, '動1'], [/^v5/, '動5'], [/^vs-[is]|^vk/, '動3'], [/^vs$/, 'する'], [/^adj-i/, 'い形'], [/^adj-na/, 'な形'], [/^adj-no/, 'の'], [/^adv/, '副'], [/^prt/, '助'], [/^exp/, '句'], [/^conj/, '接'], [/^int/, '感'], [/^pn/, '代'], [/^(n|n-.*)$/, '名'], [/^suf|^pref|^ctr/, '接辞'], [/^vt/, '他'], [/^vi/, '自']];
  return [...new Set(pos.map(p => names.find(([r]) => r.test(p))?.[1]).filter(Boolean))].join(' ');
}
