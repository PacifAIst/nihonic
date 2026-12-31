// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

/** On the website: TinyASR writes down what people say, in this browser. Only after they asked for the download. */
import { Mic, type Slice } from './mic.ts';
import type { Events } from './voice.ts';

let worker: Worker | null = null, last = 0, progress: ((part: number) => void) | null = null;
const waiting = new Map<number, [(x: any) => void, (e: Error) => void]>();

function ask(what: string, pcm?: Slice): Promise<any> {
  if (!worker) {
    worker = new Worker(`/tiny.js?${globalThis.TINY.version}`);
    worker.onmessage = ({ data }) => {
      if (data.part) return progress?.(data.part);
      const [yes, no] = waiting.get(data.id) ?? [];
      waiting.delete(data.id);
      if (data.why) no?.(new Error(data.why)); else yes?.(data.ok);
    };
    // Out of memory, most likely. The next try gets a new one.
    worker.onerror = () => { worker?.terminate(); worker = null; for (const [, no] of waiting.values()) no(new Error('gone')); waiting.clear(); };
  }
  const id = ++last;
  return new Promise((yes, no) => { waiting.set(id, [yes, no]); worker!.postMessage({ id, what, pcm }, pcm ? [pcm.buffer] : []); });
}

/** Downloads what is missing and starts it. */
export async function get(part: (x: number) => void): Promise<void> {
  progress = part;
  try { await ask('load'); } finally { progress = null; }
}
export const listener = (to: Events) => new Mic(to, { fresh: () => ask('fresh'), listen: pcm => ask('listen', pcm), hear: pcm => ask('hear', pcm) });
