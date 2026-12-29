// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

import { inline, plain, ruby, segments, type Level, type Tone } from '../../brain/contract.ts';
import { filename, fresh, markdown, ordered, turns, type Chat, type Line } from './chats.ts';
import { ICONS, type Icon } from './icons.ts';
import { canHear, hush, install, listen, local, onVoices, say, voices, type Ear } from './voice.ts';
import { LANGUAGES, STARTERS, words, type Words } from './words.ts';

const DONATE = 'https://whydonate.com/fundraising/support-100-free-open-source-github-repositories';
const CODE = 'https://github.com/PacifAIst/nihonic';
const LEVELS: Level[] = ['beginner', 'moderate', 'advanced'];
const TONES: Tone[] = ['formal', 'informal', 'keigo'];
const MODES = ['free', 'hold', 'tap', 'text'] as const;
type Mode = typeof MODES[number];
type Failure = keyof Words['trouble'];

// ---- What is remembered: settings in this browser; chats only in this tab, and only if asked to ----

interface Prefs {
  language: string; level: Level; tone: Tone; mode: Mode; theme: 'auto' | 'light' | 'dark'; soft: boolean; readings: boolean;
  aloud: 'talk' | 'always' | 'never'; voice: string; rate: number; keep: boolean; local: boolean;
}
function stored<T>(where: () => Storage, key: string): T | null {
  try { return JSON.parse(where().getItem(key) ?? 'null') as T | null; } catch { return null; }
}
function store(where: () => Storage, key: string, value: unknown) {
  try { if (value === null) where().removeItem(key); else where().setItem(key, JSON.stringify(value)); } catch { /* Private windows may refuse. */ }
}
const browser = () => localStorage, tab = () => sessionStorage;

const mine = (navigator.language || 'en').toLowerCase().split('-')[0]!;
const prefs: Prefs = {
  language: LANGUAGES.some(([code]) => code === mine) ? mine : 'en', level: 'beginner', tone: 'formal', mode: canHear ? 'tap' : 'text', theme: 'auto',
  soft: false, readings: true, aloud: 'talk', voice: '', rate: 0.9, keep: false, local: false, ...stored<Partial<Prefs>>(browser, 'nihonic'),
};
if (!canHear) prefs.mode = 'text';
let chats: Chat[] = (prefs.keep && stored<Chat[]>(tab, 'chats')) || [];
let chat: Chat = chats[0] ?? fresh(prefs);
let t = words(prefs.language);

function save(change: Partial<Prefs> = {}) {
  Object.assign(prefs, change);
  store(browser, 'nihonic', prefs);
  store(tab, 'chats', prefs.keep ? chats : null);
}

// ---- Building blocks ----

type Child = Node | string | null | false | undefined;
type Props = { [k: string]: unknown };
function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === false || v === null || v === undefined) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'value' || k === 'checked' || k === 'disabled') (e as unknown as Props)[k] = v;
    else e.setAttribute(k, v === true ? '' : String(v));
  }
  e.append(...children.filter((c): c is Node | string => !!c));
  return e;
}
const SVG = 'http://www.w3.org/2000/svg';
function icon(name: Icon): SVGElement {
  const s = document.createElementNS(SVG, 'svg');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', fill: name === 'stop' ? 'currentColor' : 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) s.setAttribute(k, v);
  for (const [tag, at] of ICONS[name]) {
    const p = s.appendChild(document.createElementNS(SVG, tag));
    for (const [k, v] of Object.entries(at)) p.setAttribute(k, v);
  }
  return s;
}
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const japanese = (ja: string, tag: 'p' | 'span' = 'p') => h(tag, { lang: 'ja' }, ...segments(ja).map(s => s.reading ? h('ruby', {}, s.text, h('rt', {}, s.reading)) : s.text));
const labelled = (b: HTMLElement, label: string, ...face: Child[]) => {
  b.setAttribute('aria-label', label);
  b.title = label;
  b.replaceChildren(...face.filter((c): c is Node => !!c));
};

const menu = $('menu'), now = $('now'), drawer = $('drawer'), shade = $('shade'), page = $('talk'), newer = $('newer'), hint = $('hint');
const box = $<HTMLTextAreaElement>('text'), clear = $('clear'), sun = $<HTMLButtonElement>('sun'), modes = $('modes'), dialog = $<HTMLDialogElement>('settings');

let toastEnds = 0;
function toast(s: string) {
  $('toast').textContent = s;
  clearTimeout(toastEnds);
  toastEnds = setTimeout(() => { $('toast').textContent = ''; }, 2500) as unknown as number;
}

/** One question with a few answers, as big buttons. With notes, every answer says what it means. */
function pick(title: string, name: string, values: readonly string[], labels: string[], value: string, change: (v: string) => void, off: (v: string) => boolean = () => false, notes?: string[]) {
  return [title ? h('legend', {}, title) : null, ...values.map((v, i) => h('label', {},
    h('input', { type: 'radio', name, value: v, checked: v === value, disabled: off(v), onchange: () => change(v) }), h('span', {}, notes ? h('b', {}, labels[i]!) : labels[i]!, notes && h('small', {}, notes[i]!))))].filter(x => !!x);
}

// ---- The conversation ----

function lineOf(l: Line, i: number): HTMLElement {
  if (l.role === 'user') {
    return h('section', { class: 'mine' }, h('p', {}, l.text), l.fix && h('div', { class: 'fix' },
      h('div', { class: 'better' }, icon('pen'), japanese(l.fix.ja)), l.fix.why && h('small', {}, l.fix.why)));
  }
  const tr = h('p', { class: 'tr', id: `tr${i}`, lang: chat.language, hidden: !l.open }, l.translation ?? '');
  const show = h('button', { class: 'icon', type: 'button', 'aria-pressed': String(!!l.open), 'aria-controls': tr.id, onclick: () => {
    l.open = !l.open;
    tr.hidden = !l.open;
    show.setAttribute('aria-pressed', String(l.open));
    save();
  } });
  labelled(show, t.translate, icon('translate'));
  const speak = h('button', { class: 'icon', type: 'button', onclick: () => { stopAll(); aloud(l.text); } });
  labelled(speak, t.speak, icon('speak'));
  return h('section', { class: 'answer' }, japanese(l.text), tr, h('div', { class: 'acts' }, show, speak, copier(l.text)));
}

/** A tap copies 漢字(かんじ). Holding it, or Shift, copies HTML with the readings above. */
function copier(ja: string) {
  let held = 0, done = false;
  const put = async (html: boolean) => {
    try {
      await navigator.clipboard.writeText(html ? ruby(ja) : inline(ja));
      toast(html ? t.copiedHtml : t.copied);
    } catch {
      toast(t.noCopy);
    }
  };
  const b = h('button', { class: 'icon', type: 'button',
    onpointerdown: () => { done = false; held = setTimeout(() => { done = true; void put(true); }, 600) as unknown as number; },
    onpointerup: () => clearTimeout(held), onpointerleave: () => clearTimeout(held), oncontextmenu: (e: Event) => e.preventDefault(),
    onclick: (e: MouseEvent) => { if (!done) void put(e.shiftKey); } });
  labelled(b, t.copy, icon('copy'));
  b.title = t.copyHint;
  return b;
}

function draw() {
  document.documentElement.lang = words(prefs.language) === words('en') ? 'en' : prefs.language;
  document.body.classList.toggle('no-readings', !prefs.readings);
  if (chat.lines.length) page.replaceChildren(...chat.lines.map(lineOf));
  else {
    page.replaceChildren(h('section', { class: 'start' }, h('h2', {}, t.startTitle), h('ul', {}, ...STARTERS[chat.tone].map(s =>
      h('li', {}, h('button', { type: 'button', title: t.tap, onclick: () => void send(plain(s)) }, japanese(s, 'span')))))));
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

async function send(text: string) {
  text = text.trim();
  if (!text || waiting) return;
  if (!chat.lines.length) page.replaceChildren();
  if (!chats.includes(chat)) chats.unshift(chat);
  const said: Line = { role: 'user', text };
  chat.lines.push(said);
  put('');
  added(lineOf(said, chat.lines.length - 1), true);
  drawChats();
  await answer();
}

async function answer() {
  const here = chat, stop = waiting = new AbortController(), said = here.lines[here.lines.length - 1]!;
  const note = h('span', {}, '');
  const wait = h('div', { class: 'wait', role: 'status', 'aria-label': t.thinking }, h('i'), h('i'), h('i'), note);
  added(wait);
  // Free models are slow. Say so before somebody thinks that nothing happens.
  const patience = setTimeout(() => { note.textContent = t.slowModels; }, 6000);
  face();
  let failed: Failure | null = null, reply: Line | null = null;
  try {
    const res = await fetch('/api/talk', { method: 'POST', signal: stop.signal, headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ level: here.level, tone: here.tone, language: here.language, turns: turns(here) }) });
    const o = await res.json() as { error?: Failure; ja: string; translation: string; fix: Line['fix'] };
    if (o.error) failed = o.error in t.trouble ? o.error : 'broken';
    else {
      reply = { role: 'assistant', text: o.ja, translation: o.translation, open: false };
      said.fix = o.fix;
      here.lines.push(reply);
    }
  } catch {
    failed = navigator.onLine ? 'busy' : 'offline';
  }
  clearTimeout(patience);
  wait.remove();
  waiting = null;
  save();
  if (chat !== here) return face();
  if (stop.signal.aborted) {
    // Taken back: the sentence returns to the box.
    here.lines.pop();
    put(said.text);
    draw();
    return face();
  }
  if (failed) {
    live = false;
    const again = failed === 'you' || failed === 'day' || failed === 'bad' ? null
      : h('button', { class: 'button', type: 'button', onclick: () => { trouble.remove(); void answer(); } }, t.again);
    const trouble = h('div', { class: 'trouble', role: 'alert' }, h('p', {}, t.trouble[failed]), again);
    added(trouble);
    return face();
  }
  if (said.fix) page.lastElementChild!.replaceWith(lineOf(said, here.lines.length - 2));
  added(lineOf(reply!, here.lines.length - 1));
  face();
  if (prefs.aloud === 'always' || prefs.aloud === 'talk' && prefs.mode !== 'text') aloud(reply!.text);
  else if (live) hear();
}

// ---- Speaking and listening ----

/** live: hands-free is going on. held: the key is down. */
let live = false, held = false, speaking = false, silences = 0, ear: Ear | null = null, voice = false;

function aloud(ja: string) {
  speaking = true;
  face();
  say(plain(ja), prefs.voice, prefs.rate, () => {
    speaking = false;
    face();
    // The room still echoes for a moment.
    if (live && !ear && !waiting) setTimeout(() => { if (live && !ear && !waiting && !speaking) hear(); }, 300);
  });
}

function hear() {
  if (ear || waiting) return;
  hush();
  tell('');
  navigator.vibrate?.(15);
  voice = false;
  ear = listen({
    long: prefs.mode !== 'free', local: prefs.local,
    heard: text => put(text),
    voice: on => { voice = on; face(); },
    ended: (why, text) => {
      ear = null;
      voice = false;
      if (why === 'aborted') put('');
      else if (why === 'blocked' || why === 'service') { live = false; tell(why === 'blocked' ? t.noMic : t.noService); }
      else if (text) { silences = 0; navigator.vibrate?.(15); void send(text); }
      else if (live && ++silences < 3) return hear();
      else { tell(live ? t.stopped : t.heardNothing); live = false; }
      face();
    },
  });
  face();
}

function stopAll() {
  live = false;
  speaking = false;
  hush();
  ear?.abort();
  face();
}

/** The sun: what a press means depends on what is going on. */
function press() {
  if (waiting) return waiting.abort();
  if (speaking) return stopAll();
  if (ear) {
    if (prefs.mode === 'free') return stopAll();
    return ear.stop();
  }
  if (box.value.trim()) return void send(box.value);
  if (prefs.mode === 'text') return;
  silences = 0;
  live = prefs.mode === 'free';
  hear();
}
const holds = () => prefs.mode === 'hold' && !waiting && !speaking && (held || !box.value.trim());
function hold(e: Event) {
  if (!holds() || held) return;
  e.preventDefault();
  held = true;
  hear();
}
function release() {
  if (!held) return;
  held = false;
  ear?.stop();
}
/** The click that follows a hold means nothing. */
let swallow = false;
sun.addEventListener('pointerdown', e => { swallow = false; if (e.button === 0 && holds()) { swallow = true; sun.setPointerCapture(e.pointerId); hold(e); } });
sun.addEventListener('pointerup', release);
sun.addEventListener('pointercancel', release);
sun.addEventListener('keydown', e => { if (!e.repeat) swallow = false; if ((e.key === ' ' || e.key === 'Enter') && prefs.mode === 'hold' && (held || holds())) { e.preventDefault(); swallow = true; if (!e.repeat) hold(e); } });
sun.addEventListener('keyup', e => { if (e.key === ' ' || e.key === 'Enter') release(); });
sun.addEventListener('contextmenu', e => e.preventDefault());
sun.addEventListener('click', () => { if (swallow) swallow = false; else press(); });
addEventListener('keydown', e => { if (e.key === 'Escape' && !dialog.open) { if (drawer.classList.contains('open')) openDrawer(false); else if (ear || speaking || live) stopAll(); } });
document.addEventListener('visibilitychange', () => { if (document.hidden && ear) stopAll(); });

/** Shows what the sun does now. */
function face() {
  const text = !!box.value.trim(), going = !!ear || speaking || !!waiting;
  const [name, label]: [Icon, string] = going ? ['stop', t.stop] : text || prefs.mode === 'text' ? ['send', t.send] : ['mic', t.record];
  labelled(sun, label, icon(name));
  sun.disabled = !going && !text && prefs.mode === 'text';
  sun.classList.toggle('live', !!ear);
  sun.classList.toggle('voice', !!ear && voice);
  box.readOnly = !!ear;
  clear.hidden = !text || !!ear;
  if (ear) tell(t.listening);
  else if (hint.dataset.idle !== 'no') idle();
}
function tell(s: string) {
  hint.textContent = s;
  hint.dataset.idle = s && s !== t.listening ? 'no' : '';
  if (hint.dataset.idle === 'no') setTimeout(() => { hint.dataset.idle = ''; if (!ear) idle(); }, 6000);
}
/** How this mode works, and who gets to hear it. */
function idle() {
  hint.textContent = !canHear ? t.noEars : prefs.mode === 'text' ? '' : `${t.how[prefs.mode]} ${prefs.local ? t.here : t.through}`;
}

function put(text: string) {
  box.value = text;
  grow();
  face();
}
function grow() {
  box.style.height = 'auto';
  if (box.scrollHeight) box.style.height = `${box.scrollHeight}px`;
}
box.addEventListener('input', () => { grow(); face(); });
box.addEventListener('keydown', e => {
  // Enter also picks a word in a Japanese keyboard. That one is not ours.
  if (e.key !== 'Enter' || e.shiftKey || e.isComposing || e.keyCode === 229) return;
  e.preventDefault();
  if (!waiting && !ear) void send(box.value);
});
$('say').addEventListener('submit', e => e.preventDefault());
clear.addEventListener('click', () => { put(''); box.focus(); });
newer.addEventListener('click', toEnd);

// ---- The drawer ----

function openDrawer(open: boolean) {
  drawer.classList.toggle('open', open);
  shade.hidden = !open;
  for (const b of [menu, now]) b.setAttribute('aria-expanded', String(open));
  if (open) drawer.querySelector<HTMLElement>('button, select, input')?.focus(); else if (drawer.contains(document.activeElement)) menu.focus();
}
menu.addEventListener('click', () => openDrawer(true));
now.addEventListener('click', () => openDrawer(true));
shade.addEventListener('click', () => openDrawer(false));

function begin(next: Chat) {
  waiting?.abort();
  stopAll();
  chat = next;
  Object.assign(prefs, { level: chat.level, tone: chat.tone, language: chat.language });
  save();
  everything();
}

/** Level and language apply from now on. A new tone gets a new chat, because the old one would pull it back. */
function change(what: Partial<Pick<Prefs, 'level' | 'tone' | 'language'>>) {
  save(what);
  t = words(prefs.language);
  if (what.tone && chat.lines.length) {
    toast(t.toneChanged);
    return begin(fresh(prefs));
  }
  Object.assign(chat, what);
  const focus = document.activeElement?.getAttribute('name');
  everything();
  if (focus) drawer.querySelector<HTMLElement>(`[name="${focus}"]${what.language ? '' : ':checked'}`)?.focus();
}

const list = h('ul', { class: 'chats' });
let opened = '', renaming = '', deleting = '';
function drawChats() {
  const small = (label: string, name: Icon, onclick: () => void) => h('button', { class: 'button', type: 'button', onclick }, icon(name), label);
  const again = (f: () => void) => () => { f(); save(); drawChats(); };
  list.replaceChildren(...ordered(chats).map(c => {
    const more = h('button', { class: 'icon', type: 'button', 'aria-expanded': String(opened === c.id), onclick: again(() => { opened = opened === c.id ? '' : c.id; renaming = deleting = ''; }) });
    labelled(more, `${t.more}: ${c.name}`, icon('more'));
    const name = renaming === c.id
      ? h('input', { value: c.name, maxlength: 60, 'aria-label': t.rename, onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter' && !e.isComposing || e.key === 'Escape') (e.target as HTMLElement).blur(); },
        onblur: (e: Event) => { c.name = (e.target as HTMLInputElement).value.trim() || c.name; renaming = ''; save(); drawChats(); } })
      : h('button', { type: 'button', 'aria-current': c === chat && 'true', onclick: () => { if (c !== chat) begin(c); openDrawer(false); } }, c.name);
    return h('li', { class: c === chat && 'on' }, h('div', { class: 'line' }, name, c.pinned && h('span', { class: 'icon', title: t.pin }, icon('pin')), more),
      opened === c.id && h('div', { class: 'more' },
        small(t.rename, 'pen', () => { renaming = c.id; drawChats(); const i = list.querySelector('input'); i?.focus(); i?.select(); }),
        small(c.pinned ? t.unpin : t.pin, 'pin', again(() => { c.pinned = !c.pinned; })),
        small(t.exportOne, 'save', () => download(filename(c), markdown(c))),
        small(deleting === c.id ? t.sure : t.remove, 'trash', () => {
          if (deleting !== c.id) { deleting = c.id; return drawChats(); }
          chats = chats.filter(x => x !== c);
          save();
          if (c === chat) begin(fresh(prefs)); else drawChats();
        })));
  }));
  listTitle.hidden = !chats.length;
}
const listTitle = h('b');

function download(name: string, text: string) {
  const a = h('a', { download: name, href: URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' })) });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

function drawDrawer() {
  const shut = h('button', { class: 'icon shut', type: 'button', onclick: () => openDrawer(false) });
  labelled(shut, t.close, icon('x'));
  listTitle.textContent = t.chats;
  drawer.setAttribute('aria-label', t.menu);
  drawer.replaceChildren(shut,
    h('button', { class: 'button solid full', type: 'button', onclick: () => { begin(fresh(prefs)); openDrawer(false); } }, icon('plus'), t.newChat),
    h('label', { class: 'field' }, h('b', {}, t.language), h('select', { name: 'language', onchange: (e: Event) => change({ language: (e.target as HTMLSelectElement).value }) },
      ...LANGUAGES.map(([code, name]) => h('option', { value: code, selected: code === prefs.language }, name)))),
    h('fieldset', { class: 'pick rows' }, ...pick(t.level, 'level', LEVELS, t.levels, chat.level, v => change({ level: v as Level }), undefined, t.levelNotes)),
    h('fieldset', { class: 'pick rows' }, ...pick(t.tone, 'tone', TONES, t.tones, chat.tone, v => change({ tone: v as Tone }), undefined, t.toneNotes)),
    h('div', {}, listTitle, list),
    h('button', { class: 'button full', type: 'button', onclick: () => { openDrawer(false); drawSettings(); modal(true); } }, icon('gear'), t.settings),
    h('a', { class: 'button full', href: DONATE, target: '_blank', rel: 'noopener' }, h('span', { class: 'heart' }, icon('heart')), t.donate),
    h('p', { class: 'small' }, h('a', { href: '/privacy' }, t.privacy), h('a', { href: CODE, target: '_blank', rel: 'noopener' }, t.code)));
  drawChats();
}

// ---- Settings ----

let onDevice: 'yes' | 'download' | 'no' = 'no';
function drawSettings() {
  const tick = (label: string, note: string, checked: boolean, f: (on: boolean) => void) => h('label', { class: 'check' },
    h('input', { type: 'checkbox', checked, onchange: (e: Event) => f((e.target as HTMLInputElement).checked) }), h('span', {}, label, note && h('small', {}, note)));
  const shut = h('button', { class: 'icon', type: 'button', onclick: () => modal(false) });
  labelled(shut, t.close, icon('x'));
  const all = voices(), speed = h('output', {}, `${prefs.rate}×`);
  const get = h('button', { class: 'button', type: 'button', onclick: async () => {
    get.disabled = true;
    get.textContent = t.localWait;
    const ok = await install();
    onDevice = ok ? 'yes' : 'no';
    save({ local: ok });
    if (!ok) toast(t.localNo);
    drawSettings();
    idle();
  } }, t.localGo);
  dialog.setAttribute('aria-label', t.settings);
  dialog.replaceChildren(h('header', {}, h('h2', {}, t.settings), shut),
    h('fieldset', { class: 'pick' }, ...pick(t.theme, 'theme', ['auto', 'light', 'dark'], [t.themes.auto, t.themes.light, t.themes.dark], prefs.theme, v => { save({ theme: v as Prefs['theme'] }); paint(); })),
    h('div', {}, tick(t.soft, '', prefs.soft, on => { save({ soft: on }); paint(); }), tick(t.readings, '', prefs.readings, on => { save({ readings: on }); draw(); })),
    h('fieldset', { class: 'pick' }, ...pick(t.aloud, 'aloud', ['talk', 'always', 'never'], [t.alouds.talk, t.alouds.always, t.alouds.never], prefs.aloud, v => save({ aloud: v as Prefs['aloud'] }))),
    all.length ? h('label', { class: 'field' }, h('b', {}, t.voice), h('select', { onchange: (e: Event) => { save({ voice: (e.target as HTMLSelectElement).value }); say('こんにちは。', prefs.voice, prefs.rate, () => {}); } },
      ...all.map((v, i) => h('option', { value: v.name, selected: prefs.voice ? v.name === prefs.voice : !i }, v.localService ? v.name : `${v.name} (${t.online})`))))
      : h('p', {}, h('b', {}, t.voice), h('br'), t.noVoice),
    h('label', { class: 'field' }, h('b', {}, `${t.speed} `, speed), h('input', { type: 'range', min: 0.5, max: 1.3, step: 0.1, value: String(prefs.rate), oninput: (e: Event) => {
      save({ rate: Number((e.target as HTMLInputElement).value) });
      speed.textContent = `${prefs.rate}×`;
    } })),
    onDevice === 'yes' ? tick(t.local, '', prefs.local, on => { save({ local: on }); idle(); }) : onDevice === 'no' ? '' : h('div', { class: 'field' }, h('b', {}, t.local), h('small', {}, t.localNote), get),
    tick(t.keep, t.keepNote, prefs.keep, on => save({ keep: on })),
    h('button', { class: 'button full', type: 'button', onclick: () => {
      if (!chats.length) return toast(t.nothing);
      download('nihonic-chats.md', ordered(chats).map(markdown).join('\n\n'));
    } }, icon('save'), t.exportAll));
}
/** Safari before 15.4 has no dialogs. There it simply lies on the page. */
function modal(open: boolean) {
  if ('showModal' in dialog) { if (open) dialog.showModal(); else dialog.close(); } else (dialog as HTMLElement).toggleAttribute('open', open);
}
dialog.addEventListener('click', e => { if (e.target === dialog) modal(false); });
onVoices(() => { if (dialog.open) drawSettings(); });

const dark = matchMedia('(prefers-color-scheme: dark)');
function paint() {
  const on = prefs.theme === 'dark' || prefs.theme === 'auto' && dark.matches, root = document.documentElement;
  root.toggleAttribute('data-dark', on);
  root.toggleAttribute('data-soft', prefs.soft && !matchMedia('(prefers-contrast: more)').matches);
  document.querySelector('meta[name=theme-color]')!.setAttribute('content', on ? '#000000' : '#ffffff');
}
dark.addEventListener?.('change', paint);

function everything() {
  t = words(prefs.language);
  labelled(menu, t.menu, icon('menu'));
  labelled(clear, t.clear, icon('x'));
  now.textContent = `${t.levels[LEVELS.indexOf(chat.level)]}, ${t.tones[TONES.indexOf(chat.tone)]!.toLowerCase()}`;
  $('strip').textContent = t.strip;
  $('demo').replaceChildren(t.demo, ' ', h('a', { href: CODE, target: '_blank', rel: 'noopener' }, t.soon), '.');
  box.placeholder = t.placeholder;
  box.setAttribute('aria-label', t.boxLabel);
  newer.replaceChildren(icon('down'), t.newer);
  modes.setAttribute('aria-label', t.record);
  modes.replaceChildren(...pick('', 'mode', MODES, MODES.map(m => t.modes[m]), prefs.mode, v => {
    stopAll();
    save({ mode: v as Mode });
    tell('');
    face();
    if (v === 'text') box.focus();
  }, v => v !== 'text' && !canHear));
  drawDrawer();
  draw();
  face();
}

paint();
everything();
void local().then(s => {
  onDevice = s;
  if (s !== 'yes' && prefs.local) save({ local: false });
  idle();
});
if ('serviceWorker' in navigator && location.protocol === 'https:') void navigator.serviceWorker.register('/sw.js').catch(() => {});
