/*
 * Nihonic
 * Copyright (C) 2026 Manuel Herrador Muñoz
 * SPDX-License-Identifier: AGPL-3.0-only
 */
package io.github.pacifaist.nihonic.voice;

/** Tells a quiet room from a microphone that Android has switched off: that one gives nothing but zeros. */
public final class Meter {

    private long samples, zeros;
    private float peak;

    public synchronized void add(short[] pcm, int n) {
        samples += n;
        for (int i = 0; i < n; i++) {
            int v = Math.abs((int) pcm[i]);
            if (v == 0) zeros++;
            if (v / 32768f > peak) peak = v / 32768f;
        }
    }

    /** {seconds of sound, share of zeros, loudest value} since the last call. */
    public synchronized float[] take() {
        float[] out = {samples / (float) Ear.RATE, samples == 0 ? 1 : zeros / (float) samples, peak};
        samples = zeros = 0;
        peak = 0;
        return out;
    }
}
