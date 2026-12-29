// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

/** Ears and mouth of the browser. The Android app and the offline package have their own. */

interface Result { isFinal: boolean; 0: { transcript: string } }
interface Recognizer {
  lang: string; interimResults: boolean; continuous: boolean; processLocally?: boolean;
  onresult: ((e: { results: ArrayLike<Result> }) => void) | null;
  onspeechstart: (() => void) | null; onspeechend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null;
  start(): void; stop(): void; abort(): void;
}
type Where = { langs: string[]; processLocally: boolean };
interface RecognizerClass { new(): Recognizer; available?(o: Where): Promise<string>; install?(o: Where): Promise<boolean> }
const w = globalThis as unknown as { SpeechRecognition?: RecognizerClass; webkitSpeechRecognition?: RecognizerClass };
const Class = w.SpeechRecognition ?? w.webkitSpeechRecognition;
const JAPANESE: Where = { langs: ['ja-JP'], processLocally: true };

export const canHear = !!Class;

/** Whether this browser can write down Japanese without sending the sound away: yes, after a download, or no. */
export async function local(): Promise<'yes' | 'download' | 'no'> {
  try {
    const s = await Class?.available?.(JAPANESE);
    return s === 'available' ? 'yes' : s === 'downloadable' || s === 'downloading' ? 'download' : 'no';
  } catch {
    return 'no';
  }
}
export const install = async () => { try { return await Class!.install!(JAPANESE); } catch { return false; } };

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

export type End = 'done' | 'nothing' | 'blocked' | 'service' | 'aborted';
export interface Ear { stop(): void; abort(): void }

/** Listens once. Without `long`, the browser itself notices the end of the sentence. */
export function listen(o: { long: boolean; local: boolean; heard(text: string): void; voice(on: boolean): void; ended(why: End, text: string): void }): Ear {
  const r = new Class!();
  let text = '', why: End | '' = '', over = false, late = 0;
  const finish = () => {
    if (over) return;
    over = true;
    clearTimeout(late);
    o.ended(why || (text ? 'done' : 'nothing'), text);
  };
  r.lang = 'ja-JP';
  r.interimResults = true;
  r.continuous = o.long;
  if (o.local) r.processLocally = true;
  r.onresult = e => { if (!over) o.heard(text = joined(e.results)); };
  r.onspeechstart = () => o.voice(true);
  r.onspeechend = () => o.voice(false);
  r.onerror = e => {
    if (e.error === 'not-allowed' || e.error === 'audio-capture') why = 'blocked';
    else if (e.error === 'aborted') why = 'aborted';
    else if (e.error !== 'no-speech' && !text) why = 'service';
  };
  r.onend = finish;
  try { r.start(); } catch { why = 'service'; setTimeout(finish); }
  return {
    // Some browsers forget to say that they are done.
    stop() { try { r.stop(); } catch { /* It never started. */ } late = setTimeout(finish, 3000) as unknown as number; },
    abort() { why = 'aborted'; try { r.abort(); } catch { /* It never started. */ } finish(); },
  };
}

const mouth = globalThis.speechSynthesis as SpeechSynthesis | undefined;
/** Voices on the device first: they work offline, and nobody else hears what they say. */
export const voices = () => (mouth?.getVoices() ?? []).filter(v => /^ja([-_]|$)/i.test(v.lang)).sort((a, b) => Number(b.localService) - Number(a.localService));
export const onVoices = (f: () => void) => mouth?.addEventListener?.('voiceschanged', f);
export const hush = () => mouth?.cancel();

/** Calls back once, when it has finished or can't speak. */
export function say(text: string, name: string, rate: number, done: () => void): void {
  const all = voices();
  let over = false;
  const end = () => { if (!over) { over = true; clearTimeout(late); done(); } };
  // Some voices never say that they are done.
  const late = setTimeout(end, 4000 + text.length * 450 / rate);
  if (!mouth || !all.length) return end();
  mouth.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'ja-JP';
  u.voice = all.find(v => v.name === name) ?? all[0]!;
  u.rate = rate;
  u.onend = u.onerror = end;
  mouth.speak(u);
}
