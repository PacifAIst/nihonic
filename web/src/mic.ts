// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

/** The microphone of the browser, for those who write down speech without the browser: the launcher of the offline package, or TinyASR in the page. */
import type { Events, Mode } from './voice.ts';

export type Slice = Float32Array<ArrayBuffer>;
export interface Hearer {
  /** Gets ready, and forgets what it heard. */
  fresh(): Promise<unknown>;
  /** Hands-free. With a text as soon as a sentence is over. */
  listen(pcm: Slice): Promise<{ hearing: boolean; text?: string }>;
  hear(pcm: Slice): Promise<string>;
}
function together(all: Slice[]): Slice {
  const out = new Float32Array(all.reduce((n, x) => n + x.length, 0));
  let at = 0;
  for (const x of all) { out.set(x, at); at += x.length; }
  return out;
}

export class Mic {
  private readonly to: Events;
  private readonly by: Hearer;
  private mic: { close(): void } | null = null;
  private later = 0;
  private turn = 0;
  /** What to do with the next tenth of a second, or null while nobody listens. */
  private use: ((pcm: Slice) => void) | null = null;
  private take: Slice[] = [];
  constructor(to: Events, by: Hearer) { this.to = to; this.by = by; }
  /** Whether it has the microphone, or is about to get it. */
  on = false;

  private async open() {
    clearTimeout(this.later);
    if (this.mic) return;
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    const context = new AudioContext(), close = () => { for (const t of stream.getTracks()) t.stop(); void context.close().catch(() => {}); };
    try {
      await context.audioWorklet.addModule('/ears.js');
      const node = new AudioWorkletNode(context, 'ears', { numberOfOutputs: 0 });
      node.port.onmessage = e => this.use?.(e.data as Slice);
      context.createMediaStreamSource(stream).connect(node);
      if (context.state !== 'running') await context.resume();
    } catch (e) {
      close();
      throw e;
    }
    this.mic = { close };
  }
  /** The microphone stays on for a minute, so that the next first syllable isn't lost. */
  private rest() {
    this.use = null;
    clearTimeout(this.later);
    this.later = setTimeout(() => { this.on = false; this.close(); }, 60_000) as unknown as number;
  }
  private close() { clearTimeout(this.later); this.mic?.close(); this.mic = null; }

  async start(mode: Mode) {
    const mine = ++this.turn, free = mode === 'free' || mode === 'think', to = this.to, loud = (x: Slice) => to.level(Math.min(1, x.reduce((a, v) => Math.max(a, Math.abs(v)), 0) * 2));
    this.take = [];
    this.on = true;
    to.state('loading');
    const fail = (e: unknown) => {
      if (mine !== this.turn) return;
      this.cancel();
      to.trouble(/NotAllowed|NotFound|NotReadable|Security/.test((e as Error).name) ? 'blocked' : 'service');
    };
    try {
      await Promise.all([this.open(), this.by.fresh()]);
    } catch (e) {
      return fail(e);
    }
    if (mine !== this.turn) return this.use ? undefined : this.rest();
    if (!free) {
      to.state('hearing');
      // Half a minute is enough for a sentence.
      this.use = x => { loud(x); this.take.push(x); if (this.take.length > 300) this.finish(); };
      return;
    }
    to.state('listening');
    let hearing = false, busy = false, last = Date.now(), waiting: Slice[] = [];
    this.use = x => {
      loud(x);
      waiting.push(x);
      if (busy) return;
      busy = true;
      const all = together(waiting);
      waiting = [];
      this.by.listen(all).then(o => {
        busy = false;
        if (mine !== this.turn) return;
        if (o.text) { this.rest(); to.state('idle'); return to.heard(o.text); }
        if (o.hearing) last = Date.now();
        if (o.hearing !== hearing) { hearing = o.hearing; to.state(hearing ? 'hearing' : 'listening'); }
        if (mode === 'free' && Date.now() - last > 300_000) { this.cancel(); to.trouble('silence'); }
      }, fail);
    };
  }

  finish() {
    const mine = this.turn, to = this.to, pcm = together(this.take);
    // Let go before the microphone was ready.
    if (!this.take.length) { this.cancel(); return to.trouble('nothing'); }
    this.rest();
    to.state('writing');
    this.by.hear(pcm).then(text => {
      if (mine !== this.turn) return;
      to.state('idle');
      if (text) to.heard(text); else to.trouble('nothing');
    }, () => { if (mine === this.turn) { this.cancel(); to.trouble('service'); } });
  }
  cancel() { this.turn++; this.use = null; this.on = false; this.close(); this.to.state('idle'); }
  pause() { this.turn++; this.rest(); this.to.state('idle'); }
}
