// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

/** What people see first, and again behind "FAQ": what Nihonic is, how it works, and the usual questions. In three languages. */
import { h, icon, japanese, type Child } from './dom.ts';
import type { Icon } from './icons.ts';
import { inApp, onPc } from './native.ts';

export type Tongue = 'en' | 'es' | 'zh';
export const TONGUES: [Tongue, string][] = [['en', 'English'], ['es', 'Español'], ['zh', '中文']];
export const tongue = (language: string): Tongue => language === 'es' || language === 'zh' ? language : 'en';

/** One text for the app, one for the website, one for the offline package. */
const here = (app: string, web: string, pc: string) => inApp ? app : onPc ? pc : web;

interface Text { title: [string, string]; lead: string; why: string; meaning: string; ways: string; how: [string, string][]; start: string; steps: string[]; faq: string; ask: [string, string][]; ears: string; again: string; go: string; donate: string }
const TEXT: Record<Tongue, Text> = {
  en: {
    title: ['Speak Japanese.', 'Get corrected instantly.'],
    lead: 'Nihonic is your conversation coach. It answers in Japanese, corrects you in red and tells you why.',
    why: 'Past of 楽しい: drop い, add かったです.', meaning: 'That’s great! What did you see in Kyoto?',
    ways: '4 ways to talk',
    how: [['Tap', 'Press, talk, press again'], ['Hold', 'Like a walkie-talkie'], ['Hands-free', 'Just talk'], ['Proactive', 'Go quiet and it asks you']],
    start: 'How it works',
    steps: ['Menu: pick your level (JLPT N5 to N1) and tone.', 'Red button: talk in Japanese. Or write, in any language.', 'Read the correction. Touch any word to look it up.'],
    faq: 'questions and answers',
    ask: [
      ['Is it free?', here('Yes, and open source. The built-in AI gives you 8 answers in 24 hours, because we pay for them. With your own AI there is no limit.', 'Yes, and open source. The built-in AI gives you 8 answers in 24 hours, because we pay for them. With your own AI there is no limit.', 'Yes, and open source. Your own AI answers, so there is no limit.')],
      ['How do I use my own AI?', 'Settings > Who answers: an OpenRouter key, any API like that of OpenAI, LM Studio or Ollama, or an MCP server.'],
      ['Where does my voice go?', here('Nowhere. TinyASR writes it down on this phone. Only the text goes to the AI that answers.', 'Your browser’s maker, such as Google or Apple, writes it down. If you download TinyASR in the settings, your voice stays on this device. The text goes to the AI that answers.', 'Nowhere. TinyASR writes it down on this computer.')],
      ['What is TinyASR?', 'Speech recognition by Telegram: small, open, and it works without internet. It writes kanji and kana.'],
      ['Is it always right?', 'No. An AI can correct wrongly, and speech recognition sometimes repairs a small slip before Nihonic sees it. If something looks odd, write the sentence.'],
      here('app', 'web', '') ? ['Does it work with WhatsApp?', here('Yes. Select your Japanese text there, open the menu ⋮ and choose Nihonic. You get it back corrected.', 'With the Android app: select your Japanese text in WhatsApp and choose Nihonic in the menu ⋮.', '')] : ['Do I need internet?', 'No. Speech, voices and the dictionary are inside. A local AI, such as LM Studio, answers.'],
    ],
    ears: here('Listens with TinyASR, on your phone', 'On-device listening with TinyASR', 'Listens with TinyASR, on your computer'), again: 'Don’t show again', go: 'Start talking', donate: 'Donate',
  },
  es: {
    title: ['Habla japonés.', 'Te corrige al instante.'],
    lead: 'Nihonic es tu entrenador de conversación. Contesta en japonés, te corrige en rojo y te dice por qué.',
    why: 'Pasado de 楽しい: quita い y añade かったです.', meaning: '¡Qué bien! ¿Qué viste en Kioto?',
    ways: '4 formas de hablar',
    how: [['Tocar', 'Pulsa, habla y pulsa otra vez'], ['Mantener', 'Como un walkie-talkie'], ['Manos libres', 'Solo habla'], ['Proactivo', 'Si te callas, te pregunta']],
    start: 'Cómo funciona',
    steps: ['Menú: elige tu nivel (JLPT N5 a N1) y el tono.', 'Botón rojo: habla en japonés. O escribe, en cualquier idioma.', 'Lee la corrección. Toca una palabra para buscarla.'],
    faq: 'preguntas y respuestas',
    ask: [
      ['¿Es gratis?', here('Sí, y de código abierto. La IA incluida te da 8 respuestas en 24 horas, porque las pagamos nosotros. Con tu propia IA no hay límite.', 'Sí, y de código abierto. La IA incluida te da 8 respuestas en 24 horas, porque las pagamos nosotros. Con tu propia IA no hay límite.', 'Sí, y de código abierto. Contesta tu propia IA, así que no hay límite.')],
      ['¿Cómo uso mi propia IA?', 'Ajustes > Quién contesta: una clave de OpenRouter, cualquier API como la de OpenAI, LM Studio u Ollama, o un servidor MCP.'],
      ['¿Adónde va mi voz?', here('A ningún sitio. TinyASR la escribe en este móvil. Solo el texto va a la IA que contesta.', 'La escribe el fabricante de tu navegador, como Google o Apple. Si descargas TinyASR en los ajustes, tu voz se queda en este dispositivo. El texto va a la IA que contesta.', 'A ningún sitio. TinyASR la escribe en este ordenador.')],
      ['¿Qué es TinyASR?', 'El reconocimiento de voz de Telegram: pequeño, abierto y funciona sin internet. Escribe kanji y kana.'],
      ['¿Acierta siempre?', 'No. Una IA puede corregir mal, y el reconocimiento de voz a veces arregla un pequeño fallo antes de que Nihonic lo vea. Si algo te extraña, escribe la frase.'],
      here('app', 'web', '') ? ['¿Funciona con WhatsApp?', here('Sí. Selecciona allí tu texto en japonés, abre el menú ⋮ y elige Nihonic. Te lo devuelve corregido.', 'Con la app de Android: selecciona tu texto en japonés en WhatsApp y elige Nihonic en el menú ⋮.', '')] : ['¿Necesito internet?', 'No. La voz y el diccionario van dentro. Contesta una IA local, como LM Studio.'],
    ],
    ears: here('Escucha con TinyASR, en tu móvil', 'Escucha en tu dispositivo con TinyASR', 'Escucha con TinyASR, en tu ordenador'), again: 'No volver a mostrar', go: 'Empezar a hablar', donate: 'Donar',
  },
  zh: {
    title: ['开口说日语，', '马上得到纠正。'],
    lead: 'Nihonic 是你的日语会话教练：用日语回答你，用红字纠正错误，并告诉你原因。',
    why: '楽しい 的过去式：去掉 い，加上 かったです。', meaning: '太好了！你在京都看了什么？',
    ways: '4 种说话方式',
    how: [['点按', '按一下，说话，再按一下'], ['按住', '像对讲机一样'], ['免提', '直接说就行'], ['主动', '你不说话时，它会问你']],
    start: '使用方法',
    steps: ['菜单：选择级别（JLPT N5 到 N1）和语气。', '红色按钮：说日语。也可以用任何语言打字。', '看红字纠正。点任何一个词就能查词典。'],
    faq: '常见问题',
    ask: [
      ['免费吗？', here('免费，而且开源。内置 AI 的费用由我们承担，所以 24 小时内可回答 8 次。使用自己的 AI 则没有限制。', '免费，而且开源。内置 AI 的费用由我们承担，所以 24 小时内可回答 8 次。使用自己的 AI 则没有限制。', '免费，而且开源。由你自己的 AI 回答，所以没有限制。')],
      ['怎样使用自己的 AI？', '设置 > 由谁回答：OpenRouter 密钥、与 OpenAI 兼容的 API、LM Studio 或 Ollama，或者 MCP 服务器。'],
      ['我的声音会传到哪里？', here('哪里都不会。TinyASR 在这部手机上把声音转成文字，只有文字会发给回答你的 AI。', '默认由浏览器厂商（如 Google 或 Apple）转成文字。在设置中下载 TinyASR 后，声音就只留在本设备上。文字会发给回答你的 AI。', '哪里都不会。TinyASR 在这台电脑上把声音转成文字。')],
      ['TinyASR 是什么？', 'Telegram 推出的语音识别：小巧、开源、无需联网，能写出汉字和假名。'],
      ['它总是对的吗？', '不是。AI 可能纠正错，语音识别有时也会先把小错误改掉，Nihonic 就看不到了。觉得奇怪时，请把句子打出来。'],
      here('app', 'web', '') ? ['能配合 WhatsApp 使用吗？', here('能。在 WhatsApp 里选中你写的日语，打开 ⋮ 菜单，选择 Nihonic，就能得到纠正后的句子。', '需要安卓应用：在 WhatsApp 里选中你写的日语，在 ⋮ 菜单中选择 Nihonic。', '')] : ['需要联网吗？', '不需要。语音和词典都已内置，由本地 AI（如 LM Studio）回答。'],
    ],
    ears: here('由 TinyASR 在手机上聆听', '可用 TinyASR 在本设备上聆听', '由 TinyASR 在电脑上聆听'), again: '不再显示', go: '开始说话', donate: '捐款',
  },
};
const FACES: Icon[] = ['pointer', 'hand', 'ear', 'brain'];

/** in: the language. faq: with the questions open. off: whether it stays away from now on. */
export function splash(o: { in: Tongue; faq: boolean; off: boolean; to(l: Tongue): void; again(off: boolean): void; go(): void; link(href: string, ...face: Node[]): Node; donate: string | null }): { bar: HTMLElement; body: Child[] } {
  const t = TEXT[o.in], text = (s: string) => document.createTextNode(s);
  const bar = h('div', { class: 'tongues' }, ...TONGUES.map(([l, name]) => h('button', { type: 'button', lang: l, 'aria-pressed': String(l === o.in), onclick: () => o.to(l) }, name)));
  const phone = h('div', { class: 'sheet' },
    h('p', { class: 'mine', lang: 'ja' }, '京都の旅行は楽しいでした。'),
    h('div', { class: 'fix' }, icon('pen'), japanese('{京都|きょうと}の{旅行|りょこう}は{楽|たの}しかったです。')), h('p', { class: 'why' }, t.why),
    japanese('それはよかったですね！{京都|きょうと}で{何|なに}を{見|み}ましたか。', { class: 'ja' }), h('p', { class: 'tr' }, t.meaning),
    h('span', { class: 'mic', 'aria-hidden': 'true' }, icon('mic')));
  const body = [
    h('div', { class: 'hero' },
      h('div', { class: 'pitch' }, h('h1', {}, h('span', {}, t.title[0]), ' ', h('span', {}, t.title[1])), h('p', { class: 'lead' }, t.lead),
        h('p', { class: 'ears' }, icon('ear'), o.link('https://github.com/dkaraush/tinyasr', text(t.ears)))),
      h('div', { class: 'sun' }, phone)),
    h('h3', {}, t.start),
    h('ol', { class: 'steps' }, ...t.steps.map(s => h('li', {}, s))),
    h('h3', {}, t.ways),
    h('ul', { class: 'ways' }, ...t.how.map(([name, what], i) => h('li', {}, icon(FACES[i]!), h('b', {}, name), h('span', {}, what)))),
    h('details', { class: 'all', open: o.faq }, h('summary', {}, `FAQ: ${t.faq}`), h('div', {}, ...t.ask.map(([q, a]) => h('details', {}, h('summary', {}, q), h('p', {}, a))))),
    h('div', { class: 'go' },
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: o.off, onchange: (e: Event) => o.again((e.target as HTMLInputElement).checked) }), t.again),
      o.donate && o.link(o.donate, h('span', { class: 'heart' }, icon('heart')), h('span', { class: 'word-only' }, t.donate)),
      h('button', { type: 'button', class: 'button solid', onclick: o.go }, icon('mic'), t.go)),
  ];
  for (const e of body) e.lang = o.in;
  return { bar, body };
}
