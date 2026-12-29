// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

/** What Nihonic itself says. English comes with the page, the others are loaded when somebody needs them: web/lang/*.json */
import en from '../lang/en.json' with { type: 'json' };

export type Words = typeof en;
/** The languages of the menus, with their own names, because that is how people find them. */
export const LANGUAGES: [string, string][] = [['en', 'English'], ['es', 'Español'], ['zh', '中文'], ['vi', 'Tiếng Việt'], ['de', 'Deutsch'], ['it', 'Italiano'], ['fr', 'Français'], ['th', 'ไทย'], ['id', 'Bahasa Indonesia'], ['ms', 'Bahasa Melayu'], ['pt', 'Português'], ['fil', 'Filipino']];

export async function words(language: string): Promise<Words> {
  if (language === 'en' || !LANGUAGES.some(([code]) => code === language)) return en;
  try {
    return { ...en, ...await (await fetch(`/lang/${language}.json`)).json() as Words };
  } catch {
    return en;
  }
}
export const fill = (s: string, o: Record<string, string>) => s.replace(/\{(\w+)\}/g, (all, k: string) => o[k] ?? all);

/** First sentences, so that nobody has to stare at an empty page. */
export const STARTERS = {
  formal: ['{今日|きょう}は{天気|てんき}がいいですね。', '{週末|しゅうまつ}に{映画|えいが}を{見|み}ました。', '{日本|にほん}の{食|た}べ{物|もの}が{好|す}きです。'],
  informal: ['{今日|きょう}、{何|なに}してた？', 'おなかすいた。{何|なに}{食|た}べる？', '{週末|しゅうまつ}、{暇|ひま}？'],
  keigo: ['チェックインをお{願|ねが}いします。', '{朝食|ちょうしょく}は{何時|なんじ}からですか。', '{荷物|にもつ}を{預|あず}かっていただけますか。'],
};
