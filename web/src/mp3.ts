// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

/** Turns the WAV of an Android voice into an MP3, on the phone. Only loaded when somebody presses the button. */
import { createEncoder } from 'wasm-media-encoders';

/** The sound inside a WAV file, as numbers from -1 to 1. Voices write one channel, but two would work too. */
export function samples(wav: ArrayBuffer): { rate: number; sound: Float32Array } {
  const v = new DataView(wav), id = (at: number) => String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3));
  if (wav.byteLength < 44 || id(0) !== 'RIFF' || id(8) !== 'WAVE') throw new Error('no WAV');
  let channels = 1, rate = 0, bits = 16;
  for (let at = 12; at + 8 <= wav.byteLength;) {
    const name = id(at), body = at + 8;
    let size = v.getUint32(at + 4, true);
    if (name === 'fmt ') { channels = v.getUint16(body + 2, true); rate = v.getUint32(body + 4, true); bits = v.getUint16(body + 14, true); }
    if (name === 'data') {
      // Some voices leave the size open.
      size = Math.min(size || Infinity, wav.byteLength - body);
      if (!rate || bits !== 16) throw new Error(`${bits} bits`);
      const sound = new Float32Array(Math.floor(size / 2 / channels));
      for (let i = 0; i < sound.length; i++) sound[i] = v.getInt16(body + i * 2 * channels, true) / 32768;
      return { rate, sound };
    }
    at = body + size + (size & 1);
  }
  throw new Error('no sound');
}

const RATES = [8000, 11025, 12000, 16000, 22050, 24000, 32000, 44100, 48000];

export async function mp3(wav: ArrayBuffer, wasm: ArrayBuffer): Promise<Uint8Array> {
  const { rate, sound } = samples(wav), encoder = await createEncoder('audio/mpeg', wasm), out: Uint8Array[] = [];
  encoder.configure({ sampleRate: rate, channels: 1, bitrate: 64, outputSampleRate: (RATES.includes(rate) ? rate : 24000) as 24000 });
  // The encoder uses its memory again, so every piece is copied.
  for (let i = 0; i < sound.length; i += 8192) out.push(encoder.encode([sound.subarray(i, i + 8192)]).slice());
  out.push(encoder.finalize().slice());
  const all = new Uint8Array(out.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of out) { all.set(p, at); at += p.length; }
  return all;
}
/** For the way through the bridge, which only knows text. */
export function base64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
