// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

/**
 * What the AI must send back, and how we read it.
 *
 * Readings are written {漢字|かんじ}. The usual 漢字(かんじ) does not say where the word begins: in 毎日学校(がっこう) the
 * reading could belong to all four characters. Everything else (plain text, kana, ruby) is worked out here, so the
 * AI can't contradict itself and has less to write.
 */

export type Level = 'beginner' | 'moderate' | 'advanced';
export type Tone = 'formal' | 'informal' | 'keigo';
export interface Settings {
  level: Level; tone: Tone; language: string;
  /** The learner says nothing, so the AI speaks first. The number counts its questions without an answer: 1, 2, 3. */
  nudge?: number;
}
export interface Turn { role: 'user' | 'assistant'; text: string }

export interface Reply {
  /** With readings in braces. */
  ja: string;
  translation: string;
  /** The learner's last sentence, put right, or null when it was fine. */
  fix: { ja: string; why: string } | null;
  /** What the learner said, in the learner's own language. Empty if it already was. */
  said: string;
}

/** Flat and without options: small free models break nested or optional fields first. */
export const SCHEMA = {
  type: 'object',
  properties: {
    ja: { type: 'string', description: 'Reply in Japanese. Every kanji has its reading: {漢字|かんじ}' },
    tr: { type: 'string', description: 'Translation of ja into the learner\'s language' },
    fix_ja: { type: 'string', description: 'Corrected version of the learner\'s last sentence, or empty' },
    fix_why: { type: 'string', description: 'One short reason in the learner\'s language, or empty' },
    you_tr: { type: 'string', description: 'Translation of the learner\'s last message into the learner\'s language, or empty if it already was' },
  },
  required: ['ja', 'tr', 'fix_ja', 'fix_why', 'you_tr'],
  additionalProperties: false,
} as const;

export interface Problem { text: string; /** Useless without a repair. */ hard: boolean }
export interface Read { reply: Reply | null; problems: Problem[] }

const KANJI = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff々〆]/;
const KANJI_RUN = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff々〆ヶ]+/g;
const KANA = /^[\u3041-\u309f\u30a0-\u30ff]+$/;
const JAPANESE = /[\u3041-\u309f\u30a0-\u30ff\u3400-\u4dbf\u4e00-\u9fff]/;
const GROUP = /\{([^{}|]*)\|([^{}|]*)\}/g;

export type Segment = { text: string; reading?: string };

export function segments(ja: string): Segment[] {
  const out: Segment[] = [];
  const put = (text: string) => {
    const last = out[out.length - 1];
    if (!text) return;
    if (last && !last.reading) last.text += text; else out.push({ text });
  };
  let at = 0;
  for (const m of ja.matchAll(GROUP)) {
    put(ja.slice(at, m.index));
    out.push({ text: m[1]!, reading: m[2]! });
    at = m.index + m[0].length;
  }
  put(ja.slice(at));
  return out;
}

export const plain = (ja: string) => ja.replace(GROUP, '$1');
export const kana = (ja: string) => ja.replace(GROUP, '$2');
/** For places without ruby, such as Telegram: 漢字(かんじ) */
export const inline = (ja: string) => ja.replace(GROUP, '$1($2)');
export const escapeHtml = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
export const ruby = (ja: string) => segments(ja)
  .map(s => s.reading ? `<ruby>${escapeHtml(s.text)}<rt>${escapeHtml(s.reading)}</rt></ruby>` : escapeHtml(s.text)).join('');

const hiragana = (s: string) => s.replace(/[\u30a1-\u30f6]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));

/** Repairs what can be repaired without asking again. */
export function tidy(ja: string): string {
  return ja
    .replace(/｛/g, '{').replace(/｝/g, '}')
    .replace(/\{([^{}]*)｜([^{}]*)\}/g, '{$1|$2}')
    // Old habits: 漢字(かんじ). Only taken when nothing else could be meant.
    .replace(/(^|[^\u3400-\u9fff々{|])([\u3400-\u9fff々]{1,4})[(（]([\u3041-\u309fー]+)[)）]/g, '$1{$2|$3}')
    .replace(GROUP, (_, base: string, reading: string) => trimGroup(base.trim(), reading.trim()))
    .replace(/([^\x00-\x7f]|\})\s+(?=[^\x00-\x7f]|\{)/g, '$1')
    .trim();
}

/** {食べます|たべます} becomes {食|た}べます, so that the small letters stand only where they are needed. */
function trimGroup(base: string, reading: string): string {
  if (!KANJI.test(base) && !/\d/.test(base)) return base;
  // Katakana stays when it is in the word itself; as a reading of kanji, learners expect hiragana.
  if (!/[\u30a1-\u30f6]/.test(base)) reading = hiragana(reading);
  let head = 0;
  while (head < base.length - 1 && head < reading.length - 1 && KANA.test(base[head]!) && hiragana(base[head]!) === hiragana(reading[head]!)) head++;
  let tail = 0;
  while (tail < base.length - head - 1 && tail < reading.length - head - 1
    && KANA.test(base[base.length - 1 - tail]!) && hiragana(base[base.length - 1 - tail]!) === hiragana(reading[reading.length - 1 - tail]!)) tail++;
  const end = <T extends string>(s: T) => s.length - tail;
  return base.slice(0, head) + `{${base.slice(head, end(base))}|${reading.slice(head, end(reading))}}` + base.slice(end(base));
}

export function audit(ja: string, tone?: Tone): Problem[] {
  const out: Problem[] = [];
  const text = plain(ja);
  if (!JAPANESE.test(text)) return [{ text: 'ja is not Japanese', hard: true }];
  if (/[{}|]/.test(text)) out.push({ text: 'ja has a broken {kanji|reading} group', hard: true });
  const bare = [...new Set(segments(ja).filter(s => !s.reading).flatMap(s => s.text.match(KANJI_RUN) ?? []).filter(s => KANJI.test(s)))];
  if (bare.length) out.push({ text: `no reading for: ${bare.slice(0, 8).join(', ')}`, hard: false });
  for (const s of segments(ja)) if (s.reading !== undefined && !KANA.test(s.reading)) out.push({ text: `the reading of ${s.text} is not kana`, hard: false });
  if (tone) out.push(...auditTone(text, tone));
  return out;
}

const POLITE = /(です|ます|ました|ません|でした|でしょう|ましょう|ください|くださいませ|ませ|ございます)(か|ね|よ|よね|かね|が|から|けど)?$/;
const HONORIFIC = /いらっしゃ|おっしゃ|召し上が|ご覧|くださ[いっれ]|なさ[いっる]|ございま|いたしま|申し|参りま|伺[いうっ]|拝見|いただ|存じ|おりま|お目にかか|頂|[おご][^。、]{1,6}(になり|になっ|にな[るれ]|し(ます|ました|ましょう)|くださ)/;

function auditTone(text: string, tone: Tone): Problem[] {
  const sentences = text.split(/[。！？!?\n…]+/).map(s => s.replace(/[「」『』\s]/g, '')).filter(s => s.length > 4);
  const polite = sentences.filter(s => POLITE.test(s)).length;
  if (tone === 'informal' && polite > sentences.length / 2) return [{ text: 'tone must be informal: plain forms, no です/ます', hard: false }];
  if (tone !== 'informal' && sentences.length && polite < sentences.length / 2) return [{ text: 'tone must be polite: end sentences in です/ます', hard: false }];
  if (tone === 'keigo' && !HONORIFIC.test(text)) return [{ text: 'tone must be keigo: use honorific and humble verbs', hard: false }];
  return [];
}

/** The first complete JSON object in the text. Braces inside strings don't count, and ours are full of them. */
function findObject(raw: string): Record<string, unknown> | null {
  for (let from = raw.indexOf('{'); from >= 0; from = raw.indexOf('{', from + 1)) {
    let depth = 0, quoted = false;
    for (let i = from; i < raw.length; i++) {
      const c = raw[i];
      if (quoted) {
        if (c === '\\') i++; else if (c === '"') quoted = false;
      } else if (c === '"') quoted = true;
      else if (c === '{') depth++;
      else if (c === '}' && --depth === 0) {
        try {
          const o: unknown = JSON.parse(raw.slice(from, i + 1));
          if (o && typeof o === 'object' && 'ja' in o) return o as Record<string, unknown>;
        } catch { /* Not this one. */ }
        break;
      }
    }
  }
  return null;
}

export function read(raw: string, tone?: Tone): Read {
  // Reasoning models may think aloud first.
  const o = findObject(raw.replace(/<think(ing)?>[\s\S]*?<\/think(ing)?>/gi, ''));
  if (!o) return { reply: null, problems: [{ text: 'the answer is not a JSON object with ja, tr, fix_ja and fix_why', hard: true }] };
  const str = (k: string) => typeof o[k] === 'string' ? (o[k] as string).trim() : '';
  const ja = tidy(str('ja'));
  const translation = str('tr') || str('translation');
  const problems = audit(ja, tone);
  if (!translation) problems.push({ text: 'tr is empty', hard: true });
  let fix: Reply['fix'] = null;
  const fixJa = tidy(str('fix_ja'));
  if (fixJa && JAPANESE.test(fixJa) && !/[{}|]/.test(plain(fixJa))) fix = { ja: fixJa, why: str('fix_why') };
  return { reply: problems.some(p => p.hard) ? null : { ja, translation, fix, said: str('you_tr') }, problems };
}

const bareText = (s: string) => plain(s).replace(/[\s。、.,!?！？「」]/g, '');
/** Models love to "correct" a sentence into itself. */
export function dropEmptyFix(reply: Reply, said: string): Reply {
  if (reply.said && bareText(reply.said) === bareText(said)) reply = { ...reply, said: '' };
  return reply.fix && bareText(reply.fix.ja) === bareText(said) ? { ...reply, fix: null } : reply;
}
