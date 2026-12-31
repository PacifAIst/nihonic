// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

import { inline, plain, ruby as asHtml, type Level, type Tone } from '../../brain/contract.ts';
import { answer, dollars, hasKey, HOUSE, KINDS, mcpAt, models, OPENROUTER, place, providers, Refused, setKey, spent, SITE, type Choice, type Kind } from './brain.ts';
import { filename, fresh, markdown, ordered, soundname, turns, type Chat, type Line } from './chats.ts';
import { Dictionary, kind, type Entry } from './dict.ts';
import { $, box, button, h, icon, japanese, label, pop, put, ruby, tool, unpop, why, type Child } from './dom.ts';
import type { Icon } from './icons.ts';
import { call, inApp, nativeFetch, on, onPc } from './native.ts';
import { isMp3, play, quiet, SPEAKERS, speechModels, synth, unlock, voicesOf, type Speaker, type SpeakerChoice } from './speaker.ts';
import type { Tongue } from './splash.ts';
import { arm, record, talker, tinyFits, tinyHere, type Mode, type State, type Trouble } from './voice.ts';
import { fill, LANGUAGES, STARTERS, words, type Words } from './words.ts';

const DONATE = 'https://whydonate.com/fundraising/support-100-free-open-source-github-repositories';
const CODE = 'https://github.com/PacifAIst/nihonic', DOWNLOAD = `${CODE}/releases/latest/download`;
const LEVELS: Level[] = ['beginner', 'moderate', 'advanced'];
const TONES: Tone[] = ['formal', 'informal', 'keigo'];
const MODES: Mode[] = ['tap', 'free', 'hold', 'think'];
const FACE: Record<Mode, Icon> = { free: 'ear', hold: 'hand', tap: 'pointer', think: 'brain' };

// ---- What is remembered. The website keeps chats only in this tab, and only if asked. The app keeps them. ----

interface Prefs extends Choice, SpeakerChoice {
  language: string; level: Level; tone: Tone; mode: Mode; dark: boolean; readings: boolean; aloud: boolean;
  voice: string; rate: number; keep: boolean; local: boolean; side: boolean; saw: Mode[];
  /** No splash at the start any more. */
  calm: boolean;
}
function stored<X>(where: () => Storage, key: string): X | null {
  try { return JSON.parse(where().getItem(key) ?? 'null') as X | null; } catch { return null; }
}
function store(where: () => Storage, key: string, value: unknown): boolean {
  try { if (value === null) where().removeItem(key); else where().setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}
const settings = () => localStorage, shelf = () => inApp || onPc ? localStorage : sessionStorage;

const mine = (navigator.language || 'en').toLowerCase().split('-')[0]!.replace(/^tl$/, 'fil');
const prefs: Prefs = {
  language: LANGUAGES.some(([code]) => code === mine) ? mine : 'en', level: 'beginner', tone: 'formal', mode: 'tap', dark: matchMedia('(prefers-color-scheme: dark)').matches,
  readings: true, aloud: true, voice: '', rate: 0.9, keep: false, local: false, side: true, saw: [], calm: false,
  brain: onPc ? 'local' : 'free', model: 'deepseek/deepseek-v4.1-flash-1214', provider: '', limit: 5, apiUrl: '', apiModel: '', localUrl: onPc ? 'http://localhost:1234' : '', localModel: '', mcpUrl: '', mcpTool: '',
  speaker: 'device', sayModel: 'hexgrad/kokoro-82m', sayVoice: 'jf_alpha', sayApiUrl: '', sayApiModel: '', sayApiVoice: '', sayLocalUrl: '', sayLocalModel: '', sayLocalVoice: '', sayMcpUrl: '', sayMcpTool: '', ...stored<Partial<Prefs>>(settings, 'nihonic'),
};
if (!MODES.includes(prefs.mode)) prefs.mode = 'tap';
if (!KINDS.includes(prefs.brain)) prefs.brain = onPc ? 'local' : 'free';
if (!SPEAKERS.includes(prefs.speaker)) prefs.speaker = 'device';
const keeps = () => inApp || onPc || prefs.keep;
let chats: Chat[] = (keeps() && stored<Chat[]>(shelf, 'chats')) || [];
let chat: Chat = chats[0] ?? fresh(prefs);
let t: Words;

function save(change: Partial<Prefs> = {}) {
  Object.assign(prefs, change);
  store(settings, 'nihonic', prefs);
  // A full shelf loses the oldest chat that nobody pinned.
  while (!store(shelf, 'chats', keeps() ? chats : null) && chats.length > 1) {
    const last = ordered(chats).filter(c => !c.pinned && c !== chat).pop();
    if (!last) break;
    chats = chats.filter(c => c !== last);
  }
}

const page = $('talk'), text = $<HTMLTextAreaElement>('text'), mic = $<HTMLButtonElement>('mic'), drawer = $('drawer'), shade = $('shade'), newer = $('newer'), panel = $<HTMLDialogElement>('panel');
/** Says something short next to the button that people just used. */
const note = (s: string, at: Element = mic) => box(at, 5, h('p', {}, s));

// ---- The conversation ----

const JAPANESE = /[\u3040-\u30ff\u3400-\u9fff]/;

function lineOf(l: Line, i: number): HTMLElement {
  const tr = h('p', { class: 'tr', id: `tr${i}`, lang: chat.language, hidden: !l.open }, l.translation ?? '');
  const show = tool('translate', t.translate, async () => {
    // Older sentences, and AIs that forgot it: asked for only now.
    if (!l.translation) {
      show.disabled = true;
      try {
        const a = await answer(prefs, { level: chat.level, tone: chat.tone, language: chat.language }, [{ role: 'user', text: l.text }], new AbortController().signal);
        if (!a.said) throw new Refused('errBusy');
        tr.textContent = l.translation = a.said;
      } catch (e) {
        return note(said(e), show);
      } finally {
        show.disabled = false;
      }
    }
    l.open = !l.open;
    tr.hidden = !l.open;
    show.setAttribute('aria-pressed', String(l.open));
    save();
  }, { 'aria-pressed': String(!!l.open), 'aria-controls': tr.id });
  if (l.role === 'user') {
    return h('section', { class: 'said' }, h('div', { class: 'acts' }, (l.translation || JAPANESE.test(l.text)) && show, h('p', { class: 'mine' }, l.text)), tr, l.fix && h('div', { class: 'fix' }, icon('pen'), japanese(l.fix.ja), fixed(l.fix.ja)), l.fix?.why ? h('p', { class: 'why' }, l.fix.why) : null);
  }
  return h('section', { class: 'answer' }, japanese(l.text, { class: 'ja', onclick: touch }), tr,
    h('div', { class: 'acts' }, show, tool('speak', t.speak, () => { stop(); say(l.text); }), copier(l.text), recorder(l, i), globalThis.PLAY && reporter(l.text)));
}

/** Google Play wants a way to report what an AI says without leaving the app. Only that answer is sent, and only on request. */
function reporter(text: string) {
  const b: HTMLButtonElement = tool('flag', t.report, () => box(b, 0, h('p', {}, t.reportAsk), button('flag', t.report, async () => {
    const ok = await nativeFetch(`${SITE}/api/report`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) }).then(r => r.ok, () => false);
    note(ok ? t.reported : t.failed, b);
  })));
  return b;
}

async function copy(s: string, done: string, at: Element) {
  try {
    if (inApp) call('copy', s); else await navigator.clipboard.writeText(s);
    note(done, at);
  } catch {
    note(t.noCopy, at);
  }
}
/** The corrected sentence, ready to be sent to somebody. */
function fixed(ja: string) {
  const b = tool('copy', t.copy, () => void copy(plain(ja), t.copied, b));
  return b;
}
/** A tap copies 漢字(かんじ). Holding it, or Shift, copies HTML with the readings above. */
function copier(ja: string) {
  let held = 0, done = false;
  const b = tool('copy', t.copy, e => { if (!done) void copy(e.shiftKey ? asHtml(ja) : inline(ja), e.shiftKey ? t.copiedHtml : t.copied, b); }, {
    onpointerdown: () => { done = false; held = setTimeout(() => { done = true; void copy(asHtml(ja), t.copiedHtml, b); }, 600) as unknown as number; },
    onpointerup: () => clearTimeout(held), onpointerleave: () => clearTimeout(held), oncontextmenu: (e: Event) => e.preventDefault(),
  });
  return b;
}

/** The voice as a file. That of the phone is written down by the app; a browser can't do that with its own. */
function recorder(l: Line, i: number) {
  const b: HTMLButtonElement = tool('save', t.mp3, async () => {
    if (prefs.speaker === 'device' && !inApp && !onPc) return box(b, 0, h('p', {}, t.mp3Web), button('gear', t.settings, openSettings));
    b.disabled = true;
    try {
      let sound = prefs.speaker === 'device' ? await record(plain(l.text), prefs.voice, prefs.rate) : await synth(prefs, plain(l.text), prefs.rate);
      const { mp3, base64 } = await import('./mp3.ts'), name = soundname(chat, i);
      if (!isMp3(sound)) sound = (await mp3(sound, await fetch('/mp3.wasm').then(r => r.arrayBuffer()))).buffer as ArrayBuffer;
      if (inApp) call('save', { name, type: 'audio/mpeg', base64: base64(new Uint8Array(sound)) }); else offer(name, new Blob([sound], { type: 'audio/mpeg' }));
    } catch (e) {
      note(e instanceof Refused ? said(e) : t.failed, b);
    }
    b.disabled = false;
  });
  b.classList.add('named');
  b.append('MP3');
  return b;
}

/** Under the first sentences: who answers, and what that means. */
function hint(): HTMLElement | false {
  const set = button('gear', t.settings, openSettings), as = (text: string, ...buttons: Node[]) => h('div', { class: 'limit' }, h('p', {}, text), h('div', { class: 'starters' }, ...buttons));
  if (prefs.brain === 'free') return as(`${house(t.freeText)} ${t.freeOwn}`, set);
  return onPc && prefs.brain === 'local' && !prefs.localModel && as(t.pcHelp, button(null, t.again, () => void find(true)), set);
}

function draw() {
  document.body.classList.toggle('no-readings', !prefs.readings);
  if (chat.lines.length) put(page, ...chat.lines.map(lineOf));
  else {
    put(page, h('section', { class: 'start' }, h('p', {}, t.try), h('div', { class: 'starters' }, ...STARTERS[chat.tone].map(s => {
      const b = h('button', { class: 'starter', type: 'button', onclick: () => void send(plain(s)) });
      b.append(...[...japanese(s).childNodes]);
      b.lang = 'ja';
      return b;
    })), hint()));
  }
}

const atEnd = () => innerHeight + scrollY >= document.documentElement.scrollHeight - 120;
const toEnd = () => scrollTo({ top: document.documentElement.scrollHeight, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
function added(e: HTMLElement, always = false) {
  const follow = always || atEnd();
  page.append(e);
  if (follow) toEnd(); else newer.hidden = false;
}
addEventListener('scroll', () => { if (atEnd()) newer.hidden = true; }, { passive: true });

let waiting: AbortController | null = null;
/** Of the website's answers: which model gave the last one, and how many are left. */
let lately = '', left = -1;
const house = (s: string) => fill(s, { n: String(HOUSE) });

async function send(s: string) {
  s = s.trim();
  if (!s || waiting) return;
  unpop();
  if (!chat.lines.length) put(page);
  if (!chats.includes(chat)) chats.unshift(chat);
  const said: Line = { role: 'user', text: s };
  chat.lines.push(said);
  write('');
  added(lineOf(said, chat.lines.length - 1), true);
  drawChats();
  await reply();
}

/** nudge: nobody said anything, and Nihonic asks something by itself. */
async function reply(nudge = 0) {
  const here = chat, stopper = waiting = new AbortController(), said = here.lines[here.lines.length - 1]!, done = () => { if (waiting === stopper) waiting = null; };
  const more = h('span'), wait = h('div', { class: 'wait', role: 'status', 'aria-label': t.thinking }, h('i'), h('i'), h('i'), more);
  added(wait);
  // Free models are slow. Say so before somebody thinks that nothing happens.
  const patience = setTimeout(() => { more.textContent = t.slow; }, 6000);
  // Whoever starts to talk after all goes first, at once.
  if (nudge) stopper.signal.addEventListener('abort', () => { wait.remove(); done(); });
  face();
  let failed: Refused | null = null, got: Line | null = null;
  try {
    const a = await answer(prefs, { level: here.level, tone: here.tone, language: here.language, ...(nudge ? { nudge } : {}) }, turns(here), stopper.signal);
    if (prefs.brain === 'free') { lately = a.model ?? ''; left = a.left ?? -1; }
    if (!nudge) said.fix = a.fix;
    if (a.said) said.translation = a.said;
    got = { role: 'assistant', text: a.ja, translation: a.translation, open: false };
  } catch (e) {
    failed = e instanceof Refused ? e : new Refused('errBusy');
  }
  clearTimeout(patience);
  wait.remove();
  done();
  if (stopper.signal.aborted) {
    if (nudge) return face();
    // Taken back: the sentence returns to the box.
    here.lines.pop();
    if (chat === here) { write(said.text); draw(); }
    return face();
  }
  if (got) here.lines.push(got);
  if (got && !chats.includes(here)) { chats.unshift(here); put(page); drawChats(); }
  save();
  drawBrain();
  if (chat !== here) return face();
  if (failed || !got) {
    stop();
    if (inApp) call('sorry');
    const reason = failed?.why ?? 'errBusy', slow = /errBusy|errSlow|errOffline|errLocal|errCors|errSaid|errKey|errBroken/.test(reason) || reason === 'errSetup' && prefs.brain === 'free';
    const again = slow && button(null, t.again, () => { trouble.remove(); void reply(nudge); }), set = !/errSlow|errBusy|errOffline|errBad/.test(reason) && button('gear', t.settings, openSettings);
    const trouble = h('div', { class: 'trouble', role: 'alert' }, h('p', {}, house(fill(t[reason], { x: failed?.said ?? '' })), prefs.brain === 'free' && failed?.said && why(t.errBusy, ...failed.said.split('\n'))), again, set);
    if (reason === 'errYou') { left = 0; drawBrain(); }
    added(trouble);
    return face();
  }
  if (nudge) { talk.pause(); state = 'idle'; } else if (said.fix || said.translation) page.lastElementChild!.replaceWith(lineOf(said, here.lines.length - 2));
  added(lineOf(got, here.lines.length - 1));
  face();
  if (prefs.aloud && spoke) say(got.text); else if (live) listen();
}

// ---- Talking ----

/** live: hands-free goes on until somebody stops it. spoke: the last sentence was said, not written. */
let live = false, speaking = false, spoke = false, held = false, state: State = 'idle';

const handsFree = () => prefs.mode === 'free' || prefs.mode === 'think';

/**
 * Proactive: how many seconds of silence it takes until Nihonic asks something. Beginners need longer to find their words. Every
 * question without an answer makes it wait longer, and after three it stops, because every one of them costs an answer of the AI.
 */
const QUIET: Record<Level, number> = { beginner: 14, moderate: 11, advanced: 8 };
let later = 0, asked = 0;
function calm() { clearTimeout(later); later = 0; }
function wonder() {
  calm();
  if (live && prefs.mode === 'think' && !waiting) later = setTimeout(nudge, 1000 * (chat.lines.length ? QUIET[chat.level] * (1 + asked * .6) : 2)) as unknown as number;
}
function nudge() {
  later = 0;
  if (!live || waiting || state !== 'listening') return;
  if (panel.open) return wonder();
  if (asked === 3) { stop(); return note(t.stopped); }
  spoke = true;
  // A sentence without an answer, because something went wrong, comes first.
  void reply(chat.lines[chat.lines.length - 1]?.role === 'user' ? 0 : ++asked);
}
// Whoever looks up a word or reads the translation is not silent, but busy.
addEventListener('pointerdown', () => { if (later) wonder(); }, true);

const talk = talker({
  state(s) {
    state = s;
    if (s === 'hearing') calm();
    if (s === 'listening' && !later) wonder();
    // With the volume key, a sentence can begin without this page.
    if (s === 'hearing' && speaking) { shut(); speaking = false; }
    if (s === 'hearing' && waiting) waiting.abort();
    if (s === 'idle' && inApp) live = false;
    face();
  },
  words(s) { if (s) { calm(); waiting?.abort(); } write(s); },
  heard(s) {
    // Not listening any more, until the answer is there. The app doesn't say so.
    state = 'idle';
    spoke = true;
    calm();
    asked = 0;
    waiting?.abort();
    void send(s);
  },
  trouble(w: Trouble) {
    write('');
    if (w !== 'nothing') { live = false; calm(); }
    note({ nothing: t.heardNothing, silence: t.stopped, blocked: t.noMic, service: t.noService }[w]);
    face();
  },
  mute() { note(t.mute); },
  spoken: over,
  level(x) { mic.style.setProperty('--loud', String(Math.round(x * 100) / 100)); },
  voices() { if (panel.open && panel.dataset.is === 'settings' && prefs.speaker === 'device') drawSettings(); },
}, () => prefs.local);

/** The answer has been read aloud. */
function over() {
  speaking = false;
  face();
  // The room still echoes for a moment. The app takes care of that itself.
  if (live) setTimeout(() => { if (live && !speaking && !waiting && (inApp || state === 'idle')) listen(); }, inApp ? 0 : 300);
}

let turn = 0;
/** Says it with the voice from the settings. If that one can't, the device does, so that nobody waits in silence. */
function say(ja: string) {
  speaking = true;
  face();
  void speak(plain(ja), prefs.speaker);
}
async function speak(ja: string, who: Speaker) {
  const mine = ++turn;
  if (who === 'device') return talk.say(ja, prefs.voice, prefs.rate);
  try {
    const sound = await synth(prefs, ja, prefs.rate);
    if (mine !== turn) return;
    await play(sound);
    // The room still echoes for a moment.
    if (mine === turn) setTimeout(() => { if (mine === turn) over(); }, 250);
  } catch (e) {
    if (mine !== turn) return;
    note(said(e), panel.open ? panel.querySelector('[data-say]') ?? panel : mic);
    talk.say(ja, prefs.voice, prefs.rate);
  }
}
function shut() { turn++; quiet(); talk.hush(); }
const said = (e: unknown) => e instanceof Refused ? fill(t[e.why], { x: e.said }) : t.errBusy;
addEventListener('pointerdown', () => { if (prefs.speaker !== 'device' || onPc) unlock(); }, true);
function listen() {
  if (waiting) return;
  if (!live || !inApp) navigator.vibrate?.(15);
  talk.start(prefs.mode);
}
function stop() {
  calm();
  live = speaking = held = false;
  shut();
  if (state !== 'idle' || inApp) talk.cancel();
  face();
}
const going = () => recording() || state === 'writing' || speaking || !!waiting;
const recording = () => state === 'hearing' || state === 'loading' || (state === 'listening' && (handsFree() ? live : !inApp));

/** What a press means depends on what is going on. */
function press() {
  if (waiting) { waiting.abort(); return stop(); }
  if (speaking) return stop();
  if (recording() || state === 'writing') return handsFree() || state === 'writing' ? stop() : talk.finish();
  if (text.value.trim()) { spoke = false; return void send(text.value); }
  if (!talk.can) return box(mic, 0, h('p', {}, t.noEars), ...offerTiny());
  live = handsFree();
  asked = 0;
  unpop();
  listen();
}
const holds = () => talk.can && prefs.mode === 'hold' && !waiting && !speaking && (held || !text.value.trim());
function hold(e: Event) {
  if (!holds() || held) return;
  e.preventDefault();
  held = true;
  listen();
}
function release() {
  if (!held) return;
  held = false;
  talk.finish();
}
/** The click that follows a hold means nothing. */
let swallow = false;
mic.addEventListener('pointerdown', e => { swallow = false; if (e.button === 0 && holds()) { swallow = true; mic.setPointerCapture(e.pointerId); hold(e); } });
mic.addEventListener('pointerup', release);
mic.addEventListener('pointercancel', release);
mic.addEventListener('keydown', e => { if (!e.repeat) swallow = false; if ((e.key === ' ' || e.key === 'Enter') && prefs.mode === 'hold' && (held || holds())) { e.preventDefault(); swallow = true; if (!e.repeat) hold(e); } });
mic.addEventListener('keyup', e => { if (e.key === ' ' || e.key === 'Enter') release(); });
mic.addEventListener('contextmenu', e => e.preventDefault());
mic.addEventListener('click', () => { if (swallow) swallow = false; else press(); });
// The browser stops listening in the background anyway. The app goes on.
document.addEventListener('visibilitychange', () => { if (document.hidden && !inApp && !onPc && state !== 'idle') stop(); });

const modeButton = $('mode');
function explain() {
  const key = ({ free: 'Free', hold: 'Hold', tap: 'Tap', think: 'Think' } as const)[prefs.mode];
  const first = !prefs.saw.includes(prefs.mode);
  if (first) save({ saw: [...prefs.saw, prefs.mode] });
  box(modeButton, first ? 9 : 5, h('b', {}, t[`mode${key}`]), h('p', {}, talk.can ? t[`how${key}`] : t.noEars), talk.can && !onPc && h('p', {}, inApp ? t[`lock${key === 'Think' ? 'Free' : key}`] : t.lockWeb), talk.can && h('p', {}, inApp || onPc || prefs.local ? t.earHere : t.earWeb));
}
modeButton.addEventListener('click', () => {
  stop();
  save({ mode: MODES[(MODES.indexOf(prefs.mode) + 1) % MODES.length]! });
  if (inApp) arm(prefs.mode);
  face();
  explain();
});

/** Shows what the button does now, and what the app is doing. */
function face() {
  const written = !!text.value.trim();
  const [name, title]: [Icon, string] = going() ? ['stop', t.stop] : written ? ['send', t.send] : ['mic', t.record];
  label(mic, title, icon(name));
  mic.classList.toggle('live', recording() && state !== 'loading');
  if (!recording()) mic.style.removeProperty('--loud');
  const m = { free: t.modeFree, hold: t.modeHold, tap: t.modeTap, think: t.modeThink }[prefs.mode];
  label(modeButton, m, icon(FACE[prefs.mode]));
  text.readOnly = recording();
  text.placeholder = recording() || state === 'writing' ? { idle: '', loading: t.loading, listening: t.listening, hearing: t.hearing, writing: t.writing }[state] : t.box;
}

function write(s: string) { text.value = s; grow(); face(); }
function grow() {
  text.style.height = '';
  if (text.scrollHeight > text.offsetHeight) text.style.height = `${text.scrollHeight + 2}px`;
}
text.addEventListener('input', () => { grow(); face(); });
text.addEventListener('keydown', e => {
  // Enter also picks a word in a Japanese keyboard. That one is not ours.
  if (e.key !== 'Enter' || e.shiftKey || e.isComposing || e.keyCode === 229) return;
  e.preventDefault();
  if (!waiting && !recording()) { spoke = false; void send(text.value); }
});
$('say').addEventListener('submit', e => e.preventDefault());
newer.addEventListener('click', toEnd);
addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  if (!pop.hidden) unpop(); else if (drawer.classList.contains('open')) openDrawer(false); else if (!panel.open) stop();
});

// ---- The dictionary ----

const dict = new Dictionary(async f => {
  const res = await fetch(`/dict/${f}`);
  if (!res.ok) throw new Error(String(res.status));
  return res.text();
});

const head = (e: Entry) => {
  const kana = e.kana[0]!, main = e.plain || !e.kanji.length ? kana : e.kanji[0]!, other = [...(e.plain ? e.kanji.slice(0, 2) : e.kanji.slice(1, 3)), ...e.kana.slice(1, 3)];
  return h('h3', { lang: 'ja' }, ruby(main, main === kana ? undefined : kana), h('small', {}, [other.join('、'), kind(e.pos)].filter(Boolean).join('  ')));
};
const meanings = (e: Entry, most = 6) => h('ol', { lang: e.lang }, ...e.senses.slice(0, most).map(s => h('li', {}, s)));
const word = (e: Entry): HTMLElement => h('div', { class: 'word' }, h('div', { class: 'row' }, head(e),
  tool('speak', t.speak, () => say(e.kana[0]!)), tool('insert', t.insert, () => { closePanel(); write(text.value + (e.plain ? e.kana[0]! : e.kanji[0] ?? e.kana[0]!)); text.focus(); })), meanings(e));

/** A touch on an answer: which character was it, and which word does it belong to? */
async function touch(e: MouseEvent) {
  const p = e.currentTarget as HTMLElement;
  if (!getSelection()?.isCollapsed) return;
  const d = document as Document & { caretPositionFromPoint?(x: number, y: number): { offsetNode: Node; offset: number } | null };
  const at = d.caretPositionFromPoint?.(e.clientX, e.clientY), old = at ? null : d.caretRangeFromPoint?.(e.clientX, e.clientY);
  const node = at?.offsetNode ?? old?.startContainer, offset = at?.offset ?? old?.startOffset ?? 0;
  if (!node || node.nodeType !== 3 || !p.contains(node)) return;
  // The sentence without its readings, and where every piece of it stands.
  const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT), pieces: { node: Text; from: number }[] = [];
  let all = '', i = -1;
  for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
    const small = n.parentElement!.tagName === 'RT';
    if (n === node) i = all.length + (small ? 0 : offset);
    if (small) { if (n === node) i = pieces[pieces.length - 1]!.from; continue; }
    pieces.push({ node: n, from: all.length });
    all += n.data;
  }
  if (i < 0) return;
  // The caret stands between two characters. The touched one is where the finger is.
  const range = document.createRange(), over = (k: number) => {
    const q = [...pieces].reverse().find(x => x.from <= k);
    if (!q || k < 0 || k - q.from >= q.node.length) return null;
    range.setStart(q.node, k - q.from);
    range.setEnd(q.node, k - q.from + 1);
    return range.getBoundingClientRect();
  };
  const near = [i, i - 1].find(k => { const r = over(k); return r && e.clientX >= r.left - 1 && e.clientX <= r.right + 1; }) ?? Math.min(i, all.length - 1);
  const rect = over(near) ?? p.getBoundingClientRect();
  try {
    const hit = await dict.under(all, near, prefs.language);
    if (hit) box(rect, 0, ...hit.entries.slice(0, 3).map(x => h('div', { class: 'word' }, head(x), meanings(x, 3))));
  } catch {
    box(rect, 4, h('p', {}, t.dictFail));
  }
}

let dictText = '';
function openDict() {
  const list = h('div'), field = h('input', { type: 'search', value: dictText, placeholder: t.dictBox, 'aria-label': t.dictBox, lang: 'ja', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'search' });
  let turn = 0, later = 0;
  const look = async () => {
    const now = ++turn;
    dictText = field.value;
    try {
      const found = await dict.search(dictText, prefs.language);
      if (now !== turn) return;
      put(list, ...(found.length ? found.map(word) : [dictText.trim() ? h('p', {}, t.dictNone) : null]));
    } catch {
      if (now === turn) put(list, h('p', {}, t.dictFail));
    }
  };
  field.addEventListener('input', () => { clearTimeout(later); later = setTimeout(look, 120) as unknown as number; });
  field.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); void look(); field.blur(); } });
  const ask = why(t.dict, '…');
  ask.addEventListener('click', async () => {
    const info = await dict.info().catch(() => null);
    if (!info || pop.hidden) return;
    box(ask, 60, h('p', {}, fill(t.dictHelp, { date: info.date, n: info.entries.toLocaleString(prefs.language) })), !inApp && !onPc && 'caches' in window && keeper(ask));
  });
  open('dict', t.dict, ask, field, list);
  field.focus();
  field.select();
  void look();
}
/** Loads all pieces once, so that the service worker has them. */
function keeper(at: Element) {
  const b = button('save', fill(t.dictKeep, { mb: '14' }), async () => {
    b.disabled = true;
    try {
      const { entries, per, index } = await dict.info(), files: string[] = [];
      for (const [dir, n] of Object.entries(per)) if (dir === 'e' || dir === prefs.language) for (let i = 0; i * n < entries; i++) files.push(`${dir}/${i}`);
      for (const [dir, firsts] of Object.entries(index)) if (dir === 'j' || dir === 'w-en' || dir === `w-${prefs.language}`) firsts.forEach((_, i) => files.push(`${dir}/${i}`));
      let done = 0;
      const next = async (): Promise<void> => {
        for (let f; (f = files.pop());) {
          const res = await fetch(`/dict/${f}.txt`);
          if (!res.ok) throw new Error();
          await res.text();
          b.textContent = `${++done} / ${done + files.length}`;
        }
      };
      await Promise.all(Array.from({ length: 6 }, next));
      note(t.dictKept, at);
    } catch {
      note(t.dictFail, at);
    }
  });
  return b;
}

// ---- Panels ----

function open(is: string, title: string, extra: Node | null, ...children: (Node | string | null | false | undefined)[]) {
  unpop();
  panel.dataset.is = is;
  panel.className = `panel ${is}`;
  panel.setAttribute('aria-label', title);
  const top = panel.scrollTop;
  put(panel, h('div', { class: 'head' }, h('div', { class: 'row' }, h('h2', {}, title), extra), tool('x', t.close, closePanel)), ...children);
  if (!panel.open) { if ('showModal' in panel) panel.showModal(); else (panel as HTMLElement).toggleAttribute('open', true); } else panel.scrollTop = top;
}
function closePanel() { unpop(); if ('close' in panel) panel.close(); else (panel as HTMLElement).toggleAttribute('open', false); }
panel.addEventListener('click', e => { if (e.target === panel) closePanel(); });
panel.addEventListener('close', () => { unpop(); if (panel.dataset.is === 'splash') put(panel); if (speaking && !live) stop(); });

// ---- The drawer ----

function openDrawer(on: boolean) {
  if (matchMedia('(min-width: 64rem)').matches) {
    save({ side: on });
    document.body.classList.toggle('side', on);
    return;
  }
  drawer.classList.toggle('open', on);
  shade.hidden = !on;
  for (const b of [$('menu'), $('who')]) b.setAttribute('aria-expanded', String(on));
  if (on) drawer.querySelector<HTMLElement>('button, select')?.focus(); else if (drawer.contains(document.activeElement)) $('menu').focus();
}
const toggleDrawer = () => openDrawer(matchMedia('(min-width: 64rem)').matches ? !prefs.side : !drawer.classList.contains('open'));
$('menu').addEventListener('click', toggleDrawer);
$('who').addEventListener('click', toggleDrawer);
shade.addEventListener('click', () => openDrawer(false));

function begin(next: Chat) {
  waiting?.abort();
  stop();
  chat = next;
  save({ level: chat.level, tone: chat.tone });
  everything();
}
/** Level and language apply from now on. A new tone gets a new chat, because the old one would pull it back. */
async function change(what: Partial<Pick<Prefs, 'level' | 'tone' | 'language'>>) {
  save(what);
  if (what.language) t = await words(prefs.language);
  if (what.tone && chat.lines.length) {
    begin(fresh(prefs));
    return note(t.toneNew, $('who'));
  }
  Object.assign(chat, what);
  const focus = document.activeElement?.getAttribute('name');
  everything();
  if (focus) drawer.querySelector<HTMLElement>(`[name="${focus}"]`)?.focus();
}
const choose = (name: string, values: readonly string[], labels: string[], value: string, f: (v: string) => void) => h('select', { name, onchange: (e: Event) => f((e.target as HTMLSelectElement).value) },
  ...values.map((v, i) => h('option', { value: v, selected: v === value }, labels[i]!)));
const field = (title: string, help: string | null, control: Node) => h('label', { class: 'field' }, h('span', {}, title, help && why(title, help)), control);

const list = h('ul', { class: 'chats' });
let opened = '', renaming = '', deleting = '';
function drawChats() {
  const again = (f: () => void) => () => { f(); save(); drawChats(); };
  put(list, ...ordered(chats).map(c => {
    const name = renaming === c.id
      ? h('input', { type: 'text', value: c.name, maxlength: 60, 'aria-label': t.rename, onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter' && !e.isComposing || e.key === 'Escape') { e.stopPropagation(); (e.target as HTMLElement).blur(); } },
        onblur: (e: Event) => { c.name = (e.target as HTMLInputElement).value.trim() || c.name; renaming = ''; save(); drawChats(); } })
      : h('button', { type: 'button', 'aria-current': c === chat && 'true', onclick: () => { if (c !== chat) begin(c); if (drawer.classList.contains('open')) openDrawer(false); } }, c.name);
    const bin = tool('trash', deleting === c.id ? t.sure : t.delete, () => {
      if (deleting !== c.id) { deleting = c.id; drawChats(); return note(t.sure, list.querySelector(`[data-bin="${c.id}"]`)!); }
      chats = chats.filter(x => x !== c);
      save();
      if (c === chat) begin(fresh(prefs)); else drawChats();
    }, { 'data-bin': c.id, 'aria-pressed': String(deleting === c.id) });
    return h('li', { class: c === chat && 'on' }, h('div', { class: 'line' }, name, c.pinned && icon('pin'),
      tool('more', `${t.more}: ${c.name}`, again(() => { opened = opened === c.id ? '' : c.id; renaming = deleting = ''; }), { 'aria-expanded': String(opened === c.id) })),
      opened === c.id && h('div', { class: 'more' },
        tool('pen', t.rename, () => { renaming = c.id; drawChats(); const i = list.querySelector('input'); i?.focus(); i?.select(); }),
        tool('pin', c.pinned ? t.unpin : t.pin, again(() => { c.pinned = !c.pinned; }), { 'aria-pressed': String(c.pinned) }),
        tool('save', t.export, () => download(filename(c), markdown(c))), bin));
  }));
}
function download(name: string, content: string) {
  if (inApp) return void call('save', { name, type: 'text/markdown', text: content });
  offer(name, new Blob([content], { type: 'text/markdown;charset=utf-8' }));
}
function offer(name: string, content: Blob) {
  const a = h('a', { download: name, href: URL.createObjectURL(content) });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
const link = (href: string, ...face: Node[]) => h('a', { href, target: '_blank', rel: 'noopener', ...(face.length > 1 ? { class: 'button full' } : {}), onclick: (e: Event) => { if (inApp) { e.preventDefault(); call('open', href); } } }, ...face);

/** The offline package: one zip for every system. */
function forPc() {
  const b: HTMLButtonElement = h('button', { type: 'button', class: 'plain', onclick: () => box(b, 0, h('b', {}, t.getPc), h('p', {}, t.pcGet),
    ...([['Windows', 'windows'], ['macOS', 'macos'], ['Linux', 'linux']] as const).map(([name, os]) => link(`${DOWNLOAD}/nihonic-offline-${os}.zip`, icon('save'), document.createTextNode(name)))) }, t.getPc);
  return b;
}

function drawDrawer() {
  drawer.setAttribute('aria-label', t.menu);
  put(drawer,
    button('plus', t.newChat, () => { begin(fresh(prefs)); if (drawer.classList.contains('open')) openDrawer(false); }, 'solid full'),
    field(t.language, null, choose('language', LANGUAGES.map(l => l[0]), LANGUAGES.map(l => l[1]), prefs.language, v => void change({ language: v }))),
    field(t.level, t.levelHelp, choose('level', LEVELS, LEVELS.map(l => t[l]), chat.level, v => void change({ level: v as Level }))),
    field(t.tone, t.toneHelp, choose('tone', TONES, TONES.map(x => t[x]), chat.tone, v => void change({ tone: v as Tone }))),
    list,
    h('div', { class: 'foot' },
    button('gear', t.settings, openSettings, 'full'),
    !globalThis.PLAY && link(DONATE, h('span', { class: 'heart' }, icon('heart')), document.createTextNode(t.donate)),
    h('p', { class: 'links' }, h('button', { type: 'button', class: 'plain', onclick: () => { wants = true; void openSplash(undefined, true); } }, 'FAQ'), h('a', { href: inApp || onPc ? 'https://nihonic.pages.dev/privacy' : '/privacy', onclick: (e: Event) => { if (inApp) { e.preventDefault(); call('open', 'https://nihonic.pages.dev/privacy'); } } }, t.privacy), link(CODE, document.createTextNode(t.code)), !inApp && !onPc && link(`${DOWNLOAD}/nihonic.apk`, document.createTextNode(t.getApp)), !inApp && !onPc && forPc())));
  drawChats();
}

// ---- Who answers ----

/** Offline package: LM Studio or Ollama, whichever is running. */
async function find(loud = false) {
  for (const url of new Set([prefs.localUrl, 'http://localhost:1234', 'http://localhost:11434'])) {
    const all = url ? await models(place({ ...prefs, brain: 'local', localUrl: url })!.url, 'local').catch(() => []) : [];
    if (!all[0]) continue;
    save({ localUrl: url, localModel: all.includes(prefs.localModel) ? prefs.localModel : all[0] });
    return drawBrain();
  }
  if (loud) note(t.errLocal, page.querySelector('.limit') ?? mic);
}

const short = (model: string) => model.split('/').pop()!.split(':')[0]!;
const brainButton = $('brain');
const kindName = (k: Kind) => ({ free: house(t.brainFree), own: t.brainOwn, api: t.brainApi, local: t.brainLocal, mcp: t.brainMcp })[k];
const modelNow = () => ({ free: '', own: prefs.model, api: prefs.apiModel, local: prefs.localModel, mcp: prefs.mcpTool })[prefs.brain];
function drawBrain() {
  const name = prefs.brain === 'free' ? left < 0 ? t.free : `${t.free} ${left}/${HOUSE}` : short(modelNow()) || kindName(prefs.brain);
  label(brainButton, `${t.brain}: ${name}`, h('span', {}, name), icon('help'));
  if (!chat.lines.length && !waiting) draw();
}
brainButton.addEventListener('click', () => {
  const set = button('gear', t.change, openSettings);
  if (prefs.brain === 'free') return box(brainButton, 0, h('b', {}, house(t.freeTitle)), h('p', {}, house(t.freeText)), h('p', {}, t.freeOwn), lately && h('p', {}, fill(t.localText, { model: short(lately) })), !inApp && h('p', {}, t.freeWeb), set);
  const own = prefs.brain === 'own';
  box(brainButton, 0, h('b', {}, own ? t.ownTitle : kindName(prefs.brain)), modelNow() && h('p', {}, fill(own ? t.ownText : t.localText, { model: modelNow(), spent: dollars(spent()), limit: prefs.limit === null ? '∞' : dollars(prefs.limit) })), set);
});

// ---- Settings ----

/** Website: whether TinyASR is on this device already. */
let onDevice = false;
const asTiny = () => void tinyHere().then(yes => {
  if (yes === onDevice && (yes || !prefs.local)) return;
  onDevice = yes;
  if (!yes && prefs.local) save({ local: false });
  if (panel.open && panel.dataset.is === 'settings') drawSettings();
});
if (!inApp && !onPc) asTiny();
let coming = '';
/** The way to it, if this browser can run it. */
function offerTiny(): Child[] {
  if (!tinyFits() || onDevice) return [];
  const face = () => coming || `${t.download} (${Math.round(globalThis.TINY.size / 1e6)} MB)`;
  const get = button('save', '', async () => {
    const show = () => { const b = document.querySelector('[data-tiny]'); if (b) b.lastChild!.textContent = face(); };
    if (coming) return;
    coming = t.downloading;
    show();
    try {
      await (await import('./tiny.ts')).get(x => { coming = `${t.downloading} ${Math.round(x * 100)}%`; show(); });
      onDevice = true;
      save({ local: true });
    } catch { /* No network, no space, or too old a browser. */ }
    coming = '';
    if (panel.open && panel.dataset.is === 'settings') drawSettings(); else unpop();
    note(onDevice ? t.earHere : t.failed, panel.open ? panel : mic);
  });
  get.append(face());
  get.dataset.tiny = '';
  return [h('p', {}, h('b', {}, `${t.here}: TinyASR`)), h('p', {}, t.hereNote), get];
}
function openSettings() {
  if (drawer.classList.contains('open')) openDrawer(false);
  panel.dataset.is = 'settings';
  drawSettings();
  if (!inApp && !onPc) asTiny();
}
const TEST = 'こんにちは。今日はいい天気ですね。';

function voiceList() {
  const all = talk.voices(), quality = [t.qNormal, t.qHigh, t.qBest];
  if (!all.length) return h('div', {}, h('p', {}, t.voiceNone), inApp && button('save', t.voiceGet, () => call('voiceData')));
  const now = all.find(v => v.id === prefs.voice) ?? all[0]!;
  return h('ul', { class: 'list' }, ...all.map(v => h('li', {}, h('label', { class: 'check' }, h('input', { type: 'radio', name: 'voice', checked: v === now, onchange: () => save({ voice: v.id }) }),
    h('span', {}, v.name.length < 5 ? `${t.voice} ${v.name}` : v.name, h('small', {}, [v.local ? t.onDevice : t.online, v.quality === undefined ? '' : quality[v.quality]!, v.engine ?? ''].filter(Boolean).join(', ')))),
    tool('play', `${t.test}: ${v.name}`, () => { stop(); speaking = true; turn++; talk.say(TEST, v.id, prefs.rate); }))));
}

type Name = 'model' | 'apiUrl' | 'apiModel' | 'localUrl' | 'localModel' | 'mcpUrl' | 'sayModel' | 'sayVoice' | 'sayApiUrl' | 'sayApiModel' | 'sayApiVoice' | 'sayLocalUrl' | 'sayLocalModel' | 'sayLocalVoice' | 'sayMcpUrl';
/** A field that is saved when somebody leaves it. Then the lists that depend on it are loaded again. */
const line = (name: Name, title: string, type: string, reload: () => void, placeholder = '', list = '') => field(title, null, h('input', { type, name, value: prefs[name], placeholder, autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', list: list && list,
  onchange: (e: Event) => { save({ [name]: (e.target as HTMLInputElement).value.trim() }); drawBrain(); reload(); } }));
const secret = (name: string, reload: () => void, placeholder = '') => {
  const kept = () => inApp ? t.keyKept : t.keyWeb, i = h('input', { type: 'password', name: `key-${name}`, autocomplete: 'off', placeholder: hasKey(name) ? kept() : placeholder, onchange: () => {
    setKey(name, i.value.trim());
    if (i.value.trim()) { i.value = ''; i.placeholder = kept(); }
    reload();
  } });
  return field(t.key, null, i);
};
/** The tools of an MCP server. */
function toolField(name: 'mcpTool' | 'sayMcpTool', url: 'mcpUrl' | 'sayMcpUrl', of: string): [Node, () => void] {
  const pick = h('select', { name, onchange: () => { save({ [name]: pick.value }); drawBrain(); } }, h('option', {}, prefs[name] || '…'));
  return [field(t.tool, null, pick), () => {
    if (prefs[url]) void mcpAt(prefs[url], of).then(({ tools }) => {
      if (!tools.length) return note(t.noTool, pick);
      if (!tools.some(x => x.name === prefs[name])) save({ [name]: tools[0]!.name });
      put(pick, ...tools.map(x => h('option', { value: x.name, selected: x.name === prefs[name] }, x.name)));
      drawBrain();
    }).catch(() => note(inApp || onPc ? t.errLocal : t.errCors, pick));
  }];
}
const options = (list: Element, all: string[]) => put(list, ...all.map(id => h('option', { value: id })));

/** Whose model, which one, and how much it may cost. */
function brainFields(): Node[] {
  const c = prefs.brain, names = h('datalist', { id: 'models' }), out: Node[] = [field(t.brain, { free: `${house(t.freeText)} ${t.freeOwn}`, own: null, api: t.apiHelp, local: onPc ? t.pcHelp : t.addressHelp, mcp: t.mcpHelp }[c], choose('brain', KINDS, KINDS.map(kindName), c, v => { save({ brain: v as Kind }); drawBrain(); drawSettings(); }))];
  if (c === 'free') return out;
  const load = () => {
    const at = c === 'own' ? { url: OPENROUTER } : place({ ...prefs, apiModel: prefs.apiModel || '?' });
    if (at?.url) void models(at.url, c).then(all => {
      options(names, all);
      // A computer at home often has one model. Nobody should have to type its name.
      const i = panel.querySelector<HTMLInputElement>('[name=localModel]');
      if (i && !prefs.localModel && all[0]) { save({ localModel: i.value = all[0] }); drawBrain(); }
    }).catch(() => {});
  };
  if (c === 'mcp') {
    const [pick, reload] = toolField('mcpTool', 'mcpUrl', 'mcp');
    out.push(line('mcpUrl', t.address, 'url', reload, 'https://…/mcp'), secret('mcp', reload, t.optional), pick);
    reload();
  }
  if (c === 'api') out.push(line('apiUrl', t.address, 'url', load, 'https://api.openai.com/v1'), secret('api', load), line('apiModel', t.model, 'text', load, '', 'models'));
  if (c === 'local') out.push(line('localUrl', t.address, 'url', load, 'http://localhost:1234'), line('localModel', t.model, 'text', load, '', 'models'), secret('local', load, t.optional));
  if (c === 'own') {
    const pick = h('select', { name: 'provider', onchange: () => save({ provider: pick.value }) }, h('option', { value: '' }, t.cheapest), prefs.provider && h('option', { value: prefs.provider, selected: true }, prefs.provider));
    const reload = () => void providers(prefs.model).then(all => {
      // Another model, other companies.
      if (prefs.provider && !all.some(x => x.id === prefs.provider)) save({ provider: '' });
      put(pick, h('option', { value: '' }, t.cheapest), ...all.map(x => h('option', { value: x.id, selected: x.id === prefs.provider }, x.name)));
    }).catch(() => {});
    out.push(secret('openrouter', () => {}, 'sk-or-…'), line('model', t.model, 'text', reload, '', 'models'), field(`${t.provider} (${t.optional})`, null, pick), ...limitFields());
    reload();
  }
  if (c !== 'mcp') load();
  const test = button('play', t.test, async () => {
    test.disabled = true;
    const began = Date.now();
    try {
      const a = await answer(prefs, { level: 'beginner', tone: 'formal', language: prefs.language }, [{ role: 'user', text: 'こんにちは。' }], new AbortController().signal);
      note(fill(t.works, { model: short(a.model ?? ''), s: ((Date.now() - began) / 1000).toFixed(1) }), test);
    } catch (e) {
      note(said(e), test);
    }
    test.disabled = false;
  }, 'full');
  return [...out, names, test];
}
/** What the key at OpenRouter may spend in a month, for answers and voice together. */
function limitFields(): Node[] {
  const most = h('input', { type: 'number', min: 0, step: 1, inputmode: 'decimal', value: prefs.limit ?? '', disabled: prefs.limit === null, 'aria-label': `${t.limit} ($)`, onchange: (e: Event) => save({ limit: Math.max(0, Number((e.target as HTMLInputElement).value) || 0) }) });
  return [field(`${t.limit} ($)`, null, h('div', { class: 'row' }, most, ...[1, 5, 10].map(n => button(null, `$${n}`, e => { e.preventDefault(); save({ limit: n }); drawSettings(); })))),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: prefs.limit === null, onchange: (e: Event) => { save({ limit: (e.target as HTMLInputElement).checked ? null : 5 }); drawSettings(); } }), t.noLimit),
    h('p', {}, h('small', {}, fill(t.spent, { x: dollars(spent()) })))];
}

/** Whose voice. */
function speakerFields(): Node[] {
  const c = prefs.speaker, names = { device: t.sayDevice, own: t.brainOwn, api: t.brainApi, local: t.sayLocal, mcp: t.brainMcp };
  const out: Node[] = [field(t.speaker, { device: null, own: null, api: t.sayApiHelp, local: t.sayLocalHelp, mcp: t.sayMcpHelp }[c], choose('speaker', SPEAKERS, SPEAKERS.map(k => names[k]), c, v => { stop(); save({ speaker: v as Speaker }); drawSettings(); }))];
  if (c === 'device') return [...out, voiceList()];
  const list = h('datalist', { id: 'speech' });
  /** A text field, which becomes a list as soon as the server says which voices it has. */
  const voice = (name: 'sayVoice' | 'sayApiVoice' | 'sayLocalVoice'): [Node, () => void] => {
    const place = h('div', {}, h('input', { type: 'text', name, value: prefs[name], 'aria-label': t.voice, autocapitalize: 'off', spellcheck: 'false', onchange: (e: Event) => save({ [name]: (e.target as HTMLInputElement).value.trim() }) }));
    return [field(t.voice, null, place), () => void voicesOf(prefs).then(all => {
      if (!all.length) return;
      if (!all.some(v => v.id === prefs[name])) save({ [name]: all[0]!.id });
      const pick = h('select', { name, 'aria-label': t.voice, onchange: () => save({ [name]: pick.value }) }, ...all.map(v => h('option', { value: v.id, selected: v.id === prefs[name] }, v.name)));
      put(place, pick);
    }).catch(() => {})];
  };
  if (c === 'own') {
    const [pick, reload] = voice('sayVoice');
    out.push(secret('openrouter', () => {}, 'sk-or-…'), line('sayModel', t.model, 'text', reload, '', 'speech'), pick, ...(prefs.brain === 'own' ? [] : limitFields()));
    void speechModels().then(all => options(list, all.map(m => m.id))).catch(() => {});
    reload();
  }
  if (c === 'api') {
    const [pick, reload] = voice('sayApiVoice');
    out.push(line('sayApiUrl', t.address, 'url', reload, 'https://api.openai.com/v1'), secret('sayapi', reload), line('sayApiModel', t.model, 'text', reload, 'gpt-4o-mini-tts'), pick);
    reload();
  }
  if (c === 'local') {
    const [pick, reload] = voice('sayLocalVoice');
    out.push(line('sayLocalUrl', t.address, 'url', reload, 'http://localhost:50021'), pick, line('sayLocalModel', `${t.model} (${t.optional})`, 'text', reload), secret('saylocal', reload, t.optional));
    reload();
  }
  if (c === 'mcp') {
    const [pick, reload] = toolField('sayMcpTool', 'sayMcpUrl', 'saymcp');
    out.push(line('sayMcpUrl', t.address, 'url', reload, 'https://…/mcp'), secret('saymcp', reload, t.optional), pick);
    reload();
  }
  const test = button('play', t.test, () => { stop(); unlock(); say(TEST); }, 'full');
  test.dataset.say = '';
  return [...out, list, test];
}

function drawSettings() {
  const tick = (title: string, help: string | null, checked: boolean, f: (on: boolean) => void) => h('label', { class: 'check' },
    h('input', { type: 'checkbox', checked, onchange: (e: Event) => f((e.target as HTMLInputElement).checked) }), h('span', {}, title), help && why(title, help));
  const speed = h('output', {}, `${prefs.rate}×`);
  open('settings', t.settings, null, ...brainFields(),
    ...speakerFields(),
    h('label', { class: 'field' }, h('span', {}, t.speed, speed), h('input', { type: 'range', min: 0.5, max: 1.3, step: 0.1, value: String(prefs.rate), oninput: (e: Event) => {
      save({ rate: Number((e.target as HTMLInputElement).value) });
      speed.textContent = `${prefs.rate}×`;
    } })),
    tick(t.aloud, null, prefs.aloud, x => save({ aloud: x })),
    tick(t.readings, null, prefs.readings, x => { save({ readings: x }); draw(); }),
    onDevice ? tick(`${t.here} (TinyASR)`, t.earHere, prefs.local, x => save({ local: x })) : tinyFits() && h('div', { class: 'tiny' }, ...offerTiny()),
    !inApp && !onPc && tick(t.keep, t.keepNote, prefs.keep, x => save({ keep: x })),
    button('save', t.exportAll, e => { if (!chats.length) return note(t.nothing, e.currentTarget as Element); download('nihonic-chats.md', ordered(chats).map(markdown).join('\n\n')); }, 'full'));
}

// ---- The first page, and the questions ----

let wants = true;
async function openSplash(l?: Tongue, faq = false) {
  const { splash, tongue } = await import('./splash.ts').catch(() => ({ splash: null, tongue: null }));
  if (!splash || !wants) return;
  if (drawer.classList.contains('open')) openDrawer(false);
  const questions = () => !!panel.querySelector('.all[open]');
  const now = l ?? tongue(prefs.language), top = panel.open && panel.dataset.is === 'splash' ? panel.scrollTop : 0;
  const { bar, body } = splash({
    in: now, faq, off: prefs.calm, donate: globalThis.PLAY ? null : DONATE, link, again: off => save({ calm: off }),
    go: () => { closePanel(); if (!going() && !text.value.trim()) press(); },
    // Whoever uses the page in another language only reads this in English.
    to: x => { if (tongue(prefs.language) === prefs.language) void change({ language: x }).then(() => openSplash(x, questions())); else void openSplash(x, questions()); },
  });
  open('splash', 'Nihonic', bar, ...body);
  panel.scrollTop = faq && !l ? panel.scrollHeight : top;
  if (l) panel.querySelector<HTMLElement>(`.tongues [lang=${l}]`)?.focus(); else if (!top) (document.activeElement as HTMLElement | null)?.blur();
}

// ---- Everything ----

function paint() {
  document.documentElement.toggleAttribute('data-dark', prefs.dark);
  document.querySelector('meta[name=theme-color]')!.setAttribute('content', prefs.dark ? '#000000' : '#ffffff');
  if (t) label($('theme'), prefs.dark ? t.light : t.dark, icon(prefs.dark ? 'sun' : 'moon'));
  if (inApp) call('theme', prefs.dark);
}
$('theme').addEventListener('click', () => { save({ dark: !prefs.dark }); paint(); });
$('book').addEventListener('click', openDict);

function everything() {
  document.documentElement.lang = prefs.language;
  label($('menu'), t.menu, icon('menu'));
  label($('book'), t.dict, icon('book'));
  $('now').textContent = `${t[chat.level]}, ${t[chat.tone].toLowerCase()}`;
  $('who').setAttribute('aria-label', `Nihonic: ${t[chat.level]}, ${t[chat.tone]}`);
  text.setAttribute('aria-label', t.boxLabel);
  put(newer, icon('down'), t.newer);
  document.body.classList.toggle('side', prefs.side);
  if (inApp) call('words', { free: t.listening, hold: t.lockHold, tap: t.lockTap, stop: t.stop });
  paint();
  drawBrain();
  drawDrawer();
  draw();
  face();
}

if (inApp) on('back', () => {
  if (!pop.hidden) unpop(); else if (panel.open) closePanel(); else if (drawer.classList.contains('open')) openDrawer(false); else return false;
  return true;
});
// The app can bring a sentence along, from the menu for selected text in any other app.
if (inApp) on('saved', (name: string) => name ? note(fill(t.saved, { name })) : note(t.failed));
if (inApp) on('open', (s: string) => { wants = false; if (panel.open) closePanel(); begin(fresh(prefs)); spoke = false; void send(s.slice(0, 500)); });

void words(prefs.language).then(w => {
  t = w;
  everything();
  if (inApp) { call('ready'); arm(prefs.mode); }
  if (!prefs.calm) void openSplash();
});
if (onPc && prefs.brain === 'local') void find();
if (!inApp && !onPc && 'serviceWorker' in navigator && location.protocol === 'https:') void navigator.serviceWorker.register('/sw.js').catch(() => {});
