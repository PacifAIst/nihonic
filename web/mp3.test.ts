// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { base64, mp3, samples } from './src/mp3.ts';

/** Two seconds of a tone, as a voice engine would write them, with an extra block before the sound. */
function wav(rate: number, open = false): ArrayBuffer {
  const n = rate * 2, b = Buffer.alloc(44 + 12 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(b.length - 8, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('LIST', 36); b.writeUInt32LE(4, 40); b.write('data', 48); b.writeUInt32LE(open ? 0 : n * 2, 52);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(12000 * Math.sin(i * 440 * 2 * Math.PI / rate)), 56 + i * 2);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer;
}
const wasm = () => { const b = readFileSync(new URL('../node_modules/wasm-media-encoders/wasm/mp3.wasm', import.meta.url)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer; };

test('a voice becomes an MP3 of the same length', async () => {
  for (const rate of [16000, 22050, 24000, 48000]) {
    assert.equal(samples(wav(rate, true)).sound.length, rate * 2);
    const out = await mp3(wav(rate), wasm());
    let at = 0, frames = 0;
    // Every frame says where the next one is.
    while (at + 4 < out.length) {
      assert.equal(out[at]! === 0xff && (out[at + 1]! & 0xe6) === 0xe2, true, `${rate}: no frame at ${at}`);
      const one = (out[at + 1]! & 8) !== 0, index = out[at + 2]! >> 4, base = [44100, 48000, 32000][(out[at + 2]! >> 2) & 3]!, r = one ? base : (out[at + 1]! & 16) ? base / 2 : base / 4;
      const kbit = (one ? [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320] : [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160])[index]!;
      assert.equal(r, rate);
      at += Math.floor((one ? 144 : 72) * kbit * 1000 / r) + ((out[at + 2]! >> 1) & 1);
      frames++;
    }
    const seconds = frames * (rate >= 32000 ? 1152 : 576) / rate;
    assert.ok(seconds > 2 && seconds < 2.4, `${rate}: ${seconds} s`);
  }
  assert.throws(() => samples(new ArrayBuffer(100)));
  assert.equal(base64(new Uint8Array([78, 105, 104])), 'Tmlo');
});
