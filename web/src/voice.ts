// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

/** Ears and mouth: those of the browser, or those of the Android app, which also work with the screen off. */
import { call, inApp, on, onPc, pc } from './native.ts';
import { Mic } from './mic.ts';
import { play, quiet } from './speaker.ts';

/** think is hands-free too. Only the page knows that it asks something when it stays quiet. */
export type Mode = 'free' | 'hold' | 'tap' | 'think';
const ears = (mode: Mode) => mode === 'think' ? 'free' : mode;
export const arm = (mode: Mode) => call('arm', ears(mode));
export type State = 'idle' | 'loading' | 'listening' | 'hearing' | 'writing';
/** nothing: no words came. silence: hands-free gave up. */
export type Trouble = 'nothing' | 'silence' | 'blocked' | 'service';
export interface VoiceInfo { id: string; name: string; local: boolean; /** 0 normal, 1 high, 2 best; nothing if the system does not say. */ quality?: number; engine?: string }
export interface Events {
  state(s: State): void;
  /** What it understands so far. */
  words(text: string): void;
  heard(text: string): void;
  trouble(why: Trouble): void;
  /** The voice has finished, or could not speak. */
  spoken(): void;
  /** There is no Japanese voice, or it doesn't start. */
  mute(): void;
  /** How loud it is, 0 to 1. */
  level(x: number): void;
  voices(): void;
}
export interface Talker {
  can: boolean;
  /** Hands-free: listens until stopped, and pauses while an answer is on its way. Hold and tap: begins one sentence. */
  start(mode: Mode): void;
  /** Hold and tap: the sentence is over. */
  finish(): void;
  /** Forgets what is being said. */
  cancel(): void;
  /** Hands-free: doesn't listen until the next start, because Nihonic is about to talk. */
  pause(): void;
  say(text: string, voice: string, rate: number): void;
  hush(): void;
  voices(): VoiceInfo[];
}

// ---- The browser ----

interface Result { isFinal: boolean; 0: { transcript: string } }
interface Recognizer {
  lang: string; interimResults: boolean; continuous: boolean;
  onresult: ((e: { results: ArrayLike<Result> }) => void) | null;
  onspeechstart: (() => void) | null; onspeechend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null;
  start(): void; stop(): void; abort(): void;
}
interface RecognizerClass { new(): Recognizer }
const w = globalThis as unknown as { SpeechRecognition?: RecognizerClass; webkitSpeechRecognition?: RecognizerClass };
const Class = w.SpeechRecognition ?? w.webkitSpeechRecognition;
const canListen = () => !!navigator.mediaDevices && 'AudioWorkletNode' in window;
/** Whether this browser could run TinyASR. */
export const tinyFits = () => !inApp && !onPc && canListen() && 'DecompressionStream' in window && 'caches' in window && typeof WebAssembly === 'object';
/** Whether it is already on this device. */
export const tinyHere = async () => { try { return tinyFits() && (await caches.keys()).includes(`tiny-${globalThis.TINY.version}`); } catch { return false; } };

/** Some phones repeat in every result what the one before already said. */
export function joined(results: ArrayLike<Result>): string {
  let all = '';
  for (let i = 0; i < results.length; i++) {
    const piece = results[i]![0].transcript.trim();
    if (piece.startsWith(all)) all = piece;
    else if (!all.endsWith(piece)) all += piece;
  }
  return all;
}

const mouth = globalThis.speechSynthesis as SpeechSynthesis | undefined;

class Browser implements Talker {
  get can() { return !!Class || this.here(); }
  /** TinyASR, if the person chose it. */
  private mic: Mic | null = null;
  private wants = 0;
  private ear: Recognizer | null = null;
  private silences = 0;
  private readonly to: Events;
  private readonly here: () => boolean;
  constructor(to: Events, here: () => boolean) {
    this.to = to;
    this.here = here;
    mouth?.addEventListener?.('voiceschanged', () => to.voices());
  }

  start(mode: Mode) {
    this.silences = 0;
    if (!this.here()) return this.listen(mode);
    this.hush();
    this.finish = () => this.mic?.finish();
    if (this.mic) return void this.mic.start(mode);
    const mine = ++this.wants;
    this.to.state('loading');
    // Its code comes only for those who use it.
    void import('./tiny.ts').then(x => { this.mic = x.listener(this.to); if (mine === this.wants) void this.mic.start(mode); }, () => { this.to.state('idle'); this.to.trouble('service'); });
  }

  private listen(mode: Mode) {
    if (this.ear || !Class) return;
    this.hush();
    const r = this.ear = new Class(), to = this.to;
    let text = '', why: Trouble | '' = '', late = 0;
    const began = Date.now();
    const end = () => {
      if (this.ear !== r) return;
      this.ear = null;
      clearTimeout(late);
      if (text && !why) { to.state('idle'); this.silences = 0; return to.heard(text); }
      // Proactive decides itself when it is over. But a browser that gives up at once must not be asked forever.
      this.silences = mode === 'think' && Date.now() - began > 1000 ? 0 : this.silences + 1;
      if (!why && ears(mode) === 'free' && this.silences < 3) return this.listen(mode);
      to.state('idle');
      to.trouble(why || (ears(mode) === 'free' ? 'silence' : 'nothing'));
    };
    r.lang = 'ja-JP';
    r.interimResults = true;
    r.continuous = ears(mode) !== 'free';
    r.onresult = e => { if (this.ear === r) to.words(text = joined(e.results)); };
    r.onspeechstart = () => { if (this.ear === r) to.state('hearing'); };
    r.onspeechend = () => { if (this.ear === r) to.state('listening'); };
    r.onerror = e => {
      if (e.error === 'not-allowed' || e.error === 'audio-capture') why = 'blocked';
      else if (e.error !== 'no-speech' && e.error !== 'aborted' && !text) why = 'service';
    };
    r.onend = end;
    this.finish = () => {
      try { r.stop(); } catch { /* It never started. */ }
      // Some browsers forget to say that they are done.
      late = setTimeout(end, 3000) as unknown as number;
    };
    try { r.start(); to.state('listening'); } catch { why = 'service'; setTimeout(end); }
  }

  finish() { /* Set by listen(). */ }

  cancel() {
    this.wants++;
    if (this.mic?.on) return this.mic.cancel();
    const r = this.ear;
    this.ear = null;
    try { r?.abort(); } catch { /* It never started. */ }
    if (r || this.here()) this.to.state('idle');
  }
  pause() { if (this.mic?.on) this.mic.pause(); else this.cancel(); }

  voices(): VoiceInfo[] {
    return (mouth?.getVoices() ?? []).filter(v => /^ja([-_]|$)/i.test(v.lang)).map(v => ({ id: v.voiceURI || v.name, name: v.name, local: v.localService }))
      .sort((a, b) => Number(b.local) - Number(a.local));
  }

  private speaking = 0;
  /** Kept, because Chrome forgets sentences that nobody holds on to, and then never says that they are over. */
  private now: SpeechSynthesisUtterance | null = null;

  say(text: string, voice: string, rate: number) {
    const turn = ++this.speaking;
    let late = 0;
    const end = () => { clearTimeout(late); if (turn === this.speaking) { this.speaking++; this.now = null; this.to.spoken(); } };
    const mute = () => { if (turn === this.speaking) { mouth?.cancel(); end(); this.to.mute(); } };
    if (!mouth) return void setTimeout(mute);
    const speak = (again: boolean) => {
      if (turn !== this.speaking) return;
      const all = mouth.getVoices().filter(v => /^ja([-_]|$)/i.test(v.lang)), u = this.now = new SpeechSynthesisUtterance(text);
      u.lang = 'ja-JP';
      u.rate = rate;
      // The second time without a voice of our choice. Android may know the language, although it lists no voice for it.
      const chosen = again ? null : all.find(v => (v.voiceURI || v.name) === voice) ?? all.find(v => v.localService) ?? all[0];
      if (chosen) u.voice = chosen;
      let begun = false;
      const failed = () => { if (again) mute(); else { mouth.cancel(); setTimeout(() => speak(true), 150); } };
      const patience = setTimeout(() => { if (!begun && turn === this.speaking && this.now === u) failed(); }, 3500);
      u.onstart = () => {
        begun = true;
        // Some voices never say that they are done.
        late = setTimeout(end, 4000 + text.length * 450 / rate) as unknown as number;
      };
      u.onend = () => { clearTimeout(patience); if (this.now === u) end(); };
      u.onerror = e => { clearTimeout(patience); if (this.now !== u || turn !== this.speaking) return; if (begun || e.error === 'interrupted' || e.error === 'canceled') end(); else failed(); };
      mouth.speak(u);
    };
    // On Android, Chrome swallows what is said right after cancel(). So only if there is something to cancel, and with a pause.
    if (mouth.speaking || mouth.pending) { mouth.cancel(); setTimeout(() => speak(false), 150); } else speak(false);
  }
  hush() { this.speaking++; this.now = null; if (mouth?.speaking || mouth?.pending) mouth.cancel(); }
}

// ---- The app ----

let recordings = 0;
/** The app writes what the voice says into a WAV file, which only this page can load. */
export function record(text: string, voice: string, rate: number): Promise<ArrayBuffer> {
  if (onPc) return pc('say', JSON.stringify({ text, voice, rate })).then(r => r.arrayBuffer());
  const id = ++recordings;
  return new Promise((resolve, reject) => {
    on(`wav${id}`, (ok: boolean) => ok ? fetch(`/wav/${id}`).then(r => r.ok ? r.arrayBuffer() : Promise.reject(new Error('no sound'))).then(resolve, reject) : reject(new Error('no voice')));
    call('record', { id, text, voice, rate });
  });
}

class App implements Talker {
  can = true;
  private list: VoiceInfo[] = [];
  constructor(to: Events) {
    on('state', (s: State) => to.state(s));
    on('heard', (s: string) => to.heard(s));
    on('trouble', (s: Trouble) => to.trouble(s));
    on('spoken', () => to.spoken());
    on('mute', () => to.mute());
    on('level', (x: number) => to.level(x));
    on('voices', (l: VoiceInfo[]) => { this.list = l; to.voices(); });
    call('voices');
  }
  start(mode: Mode) { call('listen', ears(mode)); }
  pause() { call('pause'); }
  finish() { call('finish'); }
  cancel() { call('cancel'); }
  say(text: string, voice: string, rate: number) { call('say', { text, voice, rate }); }
  hush() { call('hush'); }
  voices() { return this.list; }
}

// ---- The offline package for PCs ----

/** The browser only lends its microphone. The launcher understands and speaks, without the internet. */
class Pc implements Talker {
  can = canListen();
  private readonly to: Events;
  private readonly mic: Mic;
  private list: VoiceInfo[] = [];
  private speaking = 0;
  constructor(to: Events) {
    this.to = to;
    this.mic = new Mic(to, { fresh: () => pc('fresh'), listen: x => pc('listen', x).then(r => r.json()), hear: x => pc('hear', x).then(r => r.json()).then((o: { text: string }) => o.text) });
    void pc('state').then(r => r.json()).then((o: { voices: number }) => {
      this.list = Array.from({ length: o.voices }, (_, i) => ({ id: String(i), name: `${i % 5 + 1} ${i < 5 ? '♀' : '♂'}`, local: true, quality: 1, engine: 'Supertonic' }));
      to.voices();
    }).catch(() => {});
  }
  start(mode: Mode) { this.hush(); void this.mic.start(mode); }
  finish() { this.mic.finish(); }
  cancel() { this.mic.cancel(); }
  pause() { this.mic.pause(); }

  say(text: string, voice: string, rate: number) {
    const mine = ++this.speaking;
    void record(text, voice, rate).then(s => mine === this.speaking ? play(s) : undefined).catch(() => { if (mine === this.speaking) this.to.mute(); })
      .then(() => { if (mine === this.speaking) { this.speaking++; this.to.spoken(); } });
  }
  hush() { this.speaking++; quiet(); }
  voices() { return this.list; }
}

export const talker = (to: Events, here: () => boolean): Talker => globalThis.APP ? new App(to) : globalThis.PC ? new Pc(to) : new Browser(to, here);
