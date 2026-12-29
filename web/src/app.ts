// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

import { inline, plain, ruby as asHtml, type Level, type Tone } from '../../brain/contract.ts';
import { address, answer, dollars, models, Refused, spent, type Choice, type Failure, type Kind } from './brain.ts';
import { filename, fresh, markdown, ordered, soundname, turns, type Chat, type Line } from './chats.ts';
import { Dictionary, kind, type Entry } from './dict.ts';
import { $, box, button, h, icon, japanese, label, pop, put, ruby, tool, unpop, why } from './dom.ts';
import type { Icon } from './icons.ts';
import { call, inApp, on } from './native.ts';
import { install, local, record, talker, type Mode, type State, type Trouble } from './voice.ts';
import { fill, LANGUAGES, STARTERS, words, type Words } from './words.ts';

const DONATE = 'https://whydonate.com/fundraising/support-100-free-open-source-github-repositories';
const CODE = 'https://github.com/PacifAIst/nihonic';
const LEVELS: Level[] = ['beginner', 'moderate', 'advanced'];
const TONES: Tone[] = ['formal', 'informal', 'keigo'];
const MODES: Mode[] = ['free', 'hold', 'tap'];
const FACE: Record<Mode, Icon> = { free: 'ear', hold: 'hand', tap: 'pointer' };

// ---- What is remembered. The website keeps chats only in this tab, and only if asked. The app keeps them. ----

interface Prefs extends Choice {
  language: string; level: Level; tone: Tone; mode: Mode; dark: boolean; readings: boolean; aloud: boolean;
  voice: string; rate: number; keep: boolean; local: boolean; side: boolean; saw: Mode[];
}
function stored<X>(where: () => Storage, key: string): X | null {
  try { return JSON.parse(where().getItem(key) ?? 'null') as X | null; } catch { return null; }
}
function store(where: () => Storage, key: string, value: unknown): boolean {
  try { if (value === null) where().removeItem(key); else where().setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}
const settings = () => localStorage, shelf = () => inApp ? localStorage : sessionStorage;

const mine = (navigator.language || 'en').toLowerCase().split('-')[0]!.replace(/^tl$/, 'fil');
const prefs: Prefs = {
  language: LANGUAGES.some(([code]) => code === mine) ? mine : 'en', level: 'beginner', tone: 'formal', mode: 'tap', dark: matchMedia('(prefers-color-scheme: dark)').matches,
  readings: true, aloud: true, voice: '', rate: 0.9, keep: false, local: false, side: true, saw: [],
  brain: 'free', model: 'deepseek/deepseek-v4.1-flash-1214', limit: 5, url: '', serverModel: '', ...stored<Partial<Prefs>>(settings, 'nihonic'),
};
if (!MODES.includes(prefs.mode)) prefs.mode = 'tap';
const keeps = () => inApp || prefs.keep;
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

function lineOf(l: Line, i: number): HTMLElement {
  if (l.role === 'user') {
    return h('section', {}, h('p', { class: 'mine' }, l.text), l.fix && h('div', { class: 'fix' }, icon('pen'), japanese(l.fix.ja), fixed(l.fix.ja)), l.fix?.why ? h('p', { class: 'why' }, l.fix.why) : null);
  }
  const tr = h('p', { class: 'tr', id: `tr${i}`, lang: chat.language, hidden: !l.open }, l.translation ?? '');
  const show = tool('translate', t.translate, () => {
    l.open = !l.open;
    tr.hidden = !l.open;
    show.setAttribute('aria-pressed', String(l.open));
    save();
  }, { 'aria-pressed': String(!!l.open), 'aria-controls': tr.id });
  return h('section', { class: 'answer' }, japanese(l.text, { class: 'ja', onclick: touch }), tr,
    h('div', { class: 'acts' }, show, tool('speak', t.speak, () => { stop(); say(l.text); }), copier(l.text), recorder(l, i)));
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

/** The voice of the phone, written into a file and packed as MP3 on the phone itself. On the website, a server would have to speak. */
function recorder(l: Line, i: number) {
  const b: HTMLButtonElement = tool('save', t.mp3, async () => {
    b.disabled = true;
    try {
      let sound: Blob | null = null;
      if (inApp) {
        const [wav, wasm, { mp3, base64 }] = await Promise.all([record(plain(l.text), prefs.voice, prefs.rate), fetch('/mp3.wasm').then(r => r.arrayBuffer()), import('./mp3.ts')]);
        call('save', { name: soundname(chat, i), type: 'audio/mpeg', base64: base64(await mp3(wav, wasm)) });
      } else {
        const res = await fetch('/api/voice', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: plain(l.text) }) }).catch(() => null);
        if (res?.ok) sound = await res.blob();
        if (sound) offer(soundname(chat, i), sound);
        else {
          const e = res?.status === 501 ? 'off' : (await res?.json().catch(() => null) as { error?: string } | null)?.error;
          if (e === 'off') box(b, 9, h('p', {}, t.mp3Web), link(CODE, document.createTextNode(t.getApp)));
          else note(e === 'you' ? t.errYou : e === 'slow' ? t.errSlow : navigator.onLine ? t.errBusy : t.errOffline, b);
        }
      }
    } catch {
      note(t.failed, b);
    }
    b.disabled = false;
  });
  b.classList.add('named');
  b.append('MP3');
  return b;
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
    }))));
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

async function reply() {
  const here = chat, stopper = waiting = new AbortController(), said = here.lines[here.lines.length - 1]!;
  const more = h('span'), wait = h('div', { class: 'wait', role: 'status', 'aria-label': t.thinking }, h('i'), h('i'), h('i'), more);
  added(wait);
  // Free models are slow. Say so before somebody thinks that nothing happens.
  const patience = setTimeout(() => { more.textContent = t.slow; }, 6000);
  face();
  let failed: Failure | null = null, got: Line | null = null;
  try {
    const a = await answer(prefs, { level: here.level, tone: here.tone, language: here.language }, turns(here), stopper.signal);
    said.fix = a.fix;
    got = { role: 'assistant', text: a.ja, translation: a.translation, open: false };
    here.lines.push(got);
  } catch (e) {
    failed = e instanceof Refused ? e.why : 'errBusy';
  }
  clearTimeout(patience);
  wait.remove();
  waiting = null;
  if (stopper.signal.aborted) {
    // Taken back: the sentence returns to the box.
    here.lines.pop();
    if (chat === here) { write(said.text); draw(); }
    return face();
  }
  save();
  drawBrain();
  if (chat !== here) return face();
  if (failed || !got) {
    stop();
    if (inApp) call('sorry');
    const again = failed === 'errYou' || failed === 'errDay' || failed === 'errBad' || inApp && failed === 'errSetup' && prefs.brain !== 'free' ? null : button(null, t.again, () => { trouble.remove(); void reply(); });
    const set = failed === 'errAuth' || failed === 'errCredit' || failed === 'errLimit' || failed === 'errLocal' || inApp && (failed === 'errSetup' || failed === 'errKey') ? button('gear', t.settings, openSettings) : null;
    const trouble = h('div', { class: 'trouble', role: 'alert' }, h('p', {}, t[failed ?? 'errBusy']), again, set);
    added(trouble);
    return face();
  }
  if (said.fix) page.lastElementChild!.replaceWith(lineOf(said, here.lines.length - 2));
  added(lineOf(got, here.lines.length - 1));
  face();
  if (prefs.aloud && spoke) say(got.text); else if (live) listen();
}

// ---- Talking ----

/** live: hands-free goes on until somebody stops it. spoke: the last sentence was said, not written. */
let live = false, speaking = false, spoke = false, held = false, state: State = 'idle';

const talk = talker({
  state(s) {
    state = s;
    // With the volume key, a sentence can begin without this page.
    if (s === 'hearing' && speaking) { talk.hush(); speaking = false; }
    if (s === 'hearing' && waiting) waiting.abort();
    if (s === 'idle' && inApp) live = false;
    face();
  },
  words: s => write(s),
  heard(s) {
    // Not listening any more, until the answer is there. The app doesn't say so.
    state = 'idle';
    spoke = true;
    void send(s);
  },
  trouble(w: Trouble) {
    write('');
    if (w !== 'nothing') live = false;
    note({ nothing: t.heardNothing, silence: t.stopped, blocked: t.noMic, service: t.noService }[w]);
    face();
  },
  mute() { note(t.mute); },
  spoken() {
    speaking = false;
    face();
    // The room still echoes for a moment. The app takes care of that itself.
    if (live) setTimeout(() => { if (live && !speaking && !waiting && (inApp || state === 'idle')) listen(); }, inApp ? 0 : 300);
  },
  level(x) { mic.style.setProperty('--loud', String(Math.round(x * 100) / 100)); },
  voices() { if (panel.open && panel.dataset.is === 'settings') drawSettings(); },
}, () => prefs.local);

function say(ja: string) {
  speaking = true;
  face();
  talk.say(plain(ja), prefs.voice, prefs.rate);
}
function listen() {
  if (waiting) return;
  if (!live || !inApp) navigator.vibrate?.(15);
  talk.start(prefs.mode);
}
function stop() {
  live = speaking = held = false;
  talk.hush();
  if (state !== 'idle' || inApp) talk.cancel();
  face();
}
const recording = () => state === 'hearing' || state === 'loading' || (state === 'listening' && (prefs.mode !== 'free' ? !inApp : live));

/** What a press means depends on what is going on. */
function press() {
  if (waiting) { waiting.abort(); return stop(); }
  if (speaking) return stop();
  if (recording() || state === 'writing') return prefs.mode === 'free' || state === 'writing' ? stop() : talk.finish();
  if (text.value.trim()) { spoke = false; return void send(text.value); }
  if (!talk.can) return note(t.noEars);
  live = prefs.mode === 'free';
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
document.addEventListener('visibilitychange', () => { if (document.hidden && !inApp && state !== 'idle') stop(); });

const modeButton = $('mode');
function explain() {
  const key = { free: 'Free', hold: 'Hold', tap: 'Tap' }[prefs.mode] as 'Free' | 'Hold' | 'Tap';
  const first = !prefs.saw.includes(prefs.mode);
  if (first) save({ saw: [...prefs.saw, prefs.mode] });
  box(modeButton, first ? 9 : 5, h('b', {}, t[`mode${key}`]), h('p', {}, talk.can ? t[`how${key}`] : t.noEars), talk.can && h('p', {}, inApp ? t[`lock${key}`] : t.lockWeb), talk.can && h('p', {}, inApp || prefs.local ? t.earHere : t.earWeb));
}
modeButton.addEventListener('click', () => {
  stop();
  save({ mode: MODES[(MODES.indexOf(prefs.mode) + 1) % MODES.length]! });
  if (inApp) call('arm', prefs.mode);
  face();
  explain();
});

/** Shows what the button does now, and what the app is doing. */
function face() {
  const written = !!text.value.trim(), going = recording() || state === 'writing' || speaking || !!waiting;
  const [name, title]: [Icon, string] = going ? ['stop', t.stop] : written ? ['send', t.send] : ['mic', t.record];
  label(mic, title, icon(name));
  mic.classList.toggle('live', recording() && state !== 'loading');
  if (!recording()) mic.style.removeProperty('--loud');
  const m = { free: t.modeFree, hold: t.modeHold, tap: t.modeTap }[prefs.mode];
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
    box(ask, 60, h('p', {}, fill(t.dictHelp, { date: info.date, n: info.entries.toLocaleString(prefs.language) })), !inApp && 'caches' in window && keeper(ask));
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
panel.addEventListener('close', () => { unpop(); if (speaking && !live) stop(); });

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
  list.hidden = !chats.length;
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

function drawDrawer() {
  drawer.setAttribute('aria-label', t.menu);
  put(drawer,
    button('plus', t.newChat, () => { begin(fresh(prefs)); if (drawer.classList.contains('open')) openDrawer(false); }, 'solid full'),
    field(t.language, null, choose('language', LANGUAGES.map(l => l[0]), LANGUAGES.map(l => l[1]), prefs.language, v => void change({ language: v }))),
    field(t.level, t.levelHelp, choose('level', LEVELS, LEVELS.map(l => t[l]), chat.level, v => void change({ level: v as Level }))),
    field(t.tone, t.toneHelp, choose('tone', TONES, TONES.map(x => t[x]), chat.tone, v => void change({ tone: v as Tone }))),
    list,
    button('gear', t.settings, openSettings, 'full'),
    link(DONATE, h('span', { class: 'heart' }, icon('heart')), document.createTextNode(t.donate)),
    h('p', { class: 'links' }, h('a', { href: inApp ? 'https://nihonic.pages.dev/privacy' : '/privacy', onclick: (e: Event) => { if (inApp) { e.preventDefault(); call('open', 'https://nihonic.pages.dev/privacy'); } } }, t.privacy), link(CODE, document.createTextNode(t.code))));
  drawChats();
}

// ---- Who answers ----

const short = (model: string) => model.split('/').pop()!.split(':')[0]!;
const brainButton = $('brain');
function drawBrain() {
  const name = prefs.brain === 'free' ? t.free : short(prefs.brain === 'own' ? prefs.model : prefs.serverModel || t.localTitle);
  label(brainButton, `${t.brain}: ${name}`, h('span', {}, name), icon('help'));
}
brainButton.addEventListener('click', () => {
  const c = prefs.brain, set = inApp ? button('gear', t.change, () => openSettings()) : link(CODE, document.createTextNode(t.getApp));
  if (c === 'free') return box(brainButton, 0, h('b', {}, t.freeTitle), h('p', {}, t.freeText), !inApp && h('p', {}, t.freeWeb), set);
  const own = c === 'own';
  box(brainButton, 0, h('b', {}, own ? t.ownTitle : t.localTitle), h('p', {}, fill(own ? t.ownText : t.localText, { model: own ? prefs.model : prefs.serverModel, spent: dollars(spent()), limit: prefs.limit === null ? '∞' : dollars(prefs.limit) })), set);
});

// ---- Settings ----

let onDevice: 'yes' | 'download' | 'no' = 'no';
function openSettings() {
  if (drawer.classList.contains('open')) openDrawer(false);
  panel.dataset.is = 'settings';
  drawSettings();
  // Asked only now, because this question has made some browsers crash.
  void local().then(s => {
    if (s === onDevice) return;
    onDevice = s;
    if (s !== 'yes' && prefs.local) save({ local: false });
    if (panel.open && panel.dataset.is === 'settings') drawSettings();
  });
}
const TEST = 'こんにちは。今日はいい天気ですね。';

function voiceList() {
  const all = talk.voices(), quality = [t.qNormal, t.qHigh, t.qBest];
  if (!all.length) return h('div', {}, h('p', {}, t.voiceNone), inApp && button('save', t.voiceGet, () => call('voiceData')));
  const now = all.find(v => v.id === prefs.voice) ?? all[0]!;
  return h('ul', { class: 'list' }, ...all.map(v => h('li', {}, h('label', { class: 'check' }, h('input', { type: 'radio', name: 'voice', checked: v === now, onchange: () => save({ voice: v.id }) }),
    h('span', {}, v.name.length < 5 ? `${t.voice} ${v.name}` : v.name, h('small', {}, [v.local ? t.onDevice : t.online, v.quality === undefined ? '' : quality[v.quality]!, v.engine ?? ''].filter(Boolean).join(', ')))),
    tool('play', `${t.test}: ${v.name}`, () => { stop(); speaking = true; talk.say(TEST, v.id, prefs.rate); }))));
}

/** In the app: whose model, which one, and how much it may cost. */
function brainFields(): Node[] {
  const c = prefs.brain, out: Node[] = [field(t.brain, null, choose('brain', ['free', 'own', 'server'], [t.brainFree, t.brainOwn, t.brainLocal], c, v => { save({ brain: v as Kind }); drawBrain(); drawSettings(); }))];
  if (c === 'free') return [...out, h('p', {}, h('small', {}, t.freeText))];
  const own = c === 'own', name = own ? 'openrouter' : 'server', names = h('datalist', { id: 'models' });
  const secret = h('input', { type: 'password', autocomplete: 'off', placeholder: call<boolean>('hasSecret', name) ? t.keyKept : own ? 'sk-or-…' : '', onchange: (e: Event) => {
    const i = e.target as HTMLInputElement;
    call('setSecret', { name, value: i.value.trim() });
    i.value = '';
    drawSettings();
  } });
  const fetchModels = async () => {
    const all = await models(own ? 'https://openrouter.ai/api/v1' : address(prefs.url), own ? '' : '{{server}}');
    put(names, ...all.map(id => h('option', { value: id })));
    // A computer at home often has one model. Nobody should have to type its name.
    if (!own && !prefs.serverModel && all[0]) { save({ serverModel: all[0] }); drawBrain(); drawSettings(); }
  };
  if (!own) out.push(field(t.address, t.addressHelp, h('input', { type: 'url', value: prefs.url, placeholder: 'http://192.168.1.20:1234', onchange: (e: Event) => { save({ url: (e.target as HTMLInputElement).value.trim() }); void fetchModels(); } })));
  out.push(field(t.key, null, secret), field(t.model, null, h('div', {}, h('input', { type: 'text', list: 'models', autocapitalize: 'off', spellcheck: 'false', value: own ? prefs.model : prefs.serverModel, onfocus: () => { if (!names.childElementCount) void fetchModels(); },
    onchange: (e: Event) => { const v = (e.target as HTMLInputElement).value.trim(); save(own ? { model: v } : { serverModel: v }); drawBrain(); } }), names)));
  if (own) {
    const most = h('input', { type: 'number', min: 0, step: 1, inputmode: 'decimal', value: prefs.limit ?? '', disabled: prefs.limit === null, 'aria-label': `${t.limit} ($)`, onchange: (e: Event) => save({ limit: Math.max(0, Number((e.target as HTMLInputElement).value) || 0) }) });
    out.push(field(`${t.limit} ($)`, null, h('div', { class: 'row' }, most, ...[1, 5, 10].map(n => button(null, `$${n}`, e => { e.preventDefault(); save({ limit: n }); drawSettings(); })))),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: prefs.limit === null, onchange: (e: Event) => { save({ limit: (e.target as HTMLInputElement).checked ? null : 5 }); drawSettings(); } }), t.noLimit),
      h('p', {}, h('small', {}, fill(t.spent, { x: dollars(spent()) }))));
  }
  const test = button('play', t.test, async () => {
    test.disabled = true;
    const began = Date.now();
    try {
      const a = await answer(prefs, { level: 'beginner', tone: 'formal', language: prefs.language }, [{ role: 'user', text: 'こんにちは。' }], new AbortController().signal);
      note(fill(t.works, { model: short(a.model ?? ''), s: ((Date.now() - began) / 1000).toFixed(1) }), test);
    } catch (e) {
      note(t[e instanceof Refused ? e.why : 'errBusy'], test);
    }
    test.disabled = false;
  }, 'full');
  return [...out, test];
}

function drawSettings() {
  const tick = (title: string, help: string | null, checked: boolean, f: (on: boolean) => void) => h('label', { class: 'check' },
    h('input', { type: 'checkbox', checked, onchange: (e: Event) => f((e.target as HTMLInputElement).checked) }), h('span', {}, title), help && why(title, help));
  const speed = h('output', {}, `${prefs.rate}×`);
  const get = button('save', t.download, async () => {
    get.disabled = true;
    get.textContent = t.downloading;
    const ok = await install();
    onDevice = ok ? 'yes' : 'no';
    save({ local: ok });
    drawSettings();
    if (!ok) note(t.failed, panel);
  });
  open('settings', t.settings, null, ...(inApp ? brainFields() : []),
    h('div', { class: 'field' }, h('span', {}, t.voice), voiceList()),
    h('label', { class: 'field' }, h('span', {}, t.speed, speed), h('input', { type: 'range', min: 0.5, max: 1.3, step: 0.1, value: String(prefs.rate), oninput: (e: Event) => {
      save({ rate: Number((e.target as HTMLInputElement).value) });
      speed.textContent = `${prefs.rate}×`;
    } })),
    tick(t.aloud, null, prefs.aloud, x => save({ aloud: x })),
    tick(t.readings, null, prefs.readings, x => { save({ readings: x }); draw(); }),
    onDevice === 'yes' ? tick(t.here, t.earHere, prefs.local, x => save({ local: x })) : onDevice === 'download' && h('div', { class: 'row' }, h('span', {}, t.here, why(t.here, t.hereNote)), get),
    !inApp && tick(t.keep, t.keepNote, prefs.keep, x => save({ keep: x })),
    button('save', t.exportAll, e => { if (!chats.length) return note(t.nothing, e.currentTarget as Element); download('nihonic-chats.md', ordered(chats).map(markdown).join('\n\n')); }, 'full'));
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
if (inApp) on('open', (s: string) => { begin(fresh(prefs)); spoke = false; void send(s.slice(0, 500)); });

void words(prefs.language).then(w => {
  t = w;
  everything();
  if (inApp) { call('ready'); call('arm', prefs.mode); }
});
if (!inApp && 'serviceWorker' in navigator && location.protocol === 'https:') void navigator.serviceWorker.register('/sw.js').catch(() => {});
