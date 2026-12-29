// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

/** Only in the offline package. Hands over the microphone in slices of a tenth of a second, with 16,000 values a second. */
registerProcessor('ears', class extends AudioWorkletProcessor {
  sum = 0; n = 0; at = 0; out = new Float32Array(1536); fill = 0;
  process([[sound]]) {
    if (!sound) return true;
    const step = sampleRate / 16000;
    for (const v of sound) {
      this.sum += v;
      this.n++;
      if (++this.at < step) continue;
      this.at -= step;
      this.out[this.fill++] = this.sum / this.n;
      this.sum = this.n = 0;
      if (this.fill < this.out.length) continue;
      this.port.postMessage(this.out, [this.out.buffer]);
      this.out = new Float32Array(1536);
      this.fill = 0;
    }
    return true;
  }
});
