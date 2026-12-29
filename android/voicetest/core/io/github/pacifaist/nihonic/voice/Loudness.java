/*
 * Nihonic
 * Copyright (C) 2026 Manuel Herrador Muñoz
 * SPDX-License-Identifier: AGPL-3.0-only
 */
package io.github.pacifaist.nihonic.voice;

/**
 * Makes a quiet voice loud enough. Android gives speech apps the plain signal of the microphone, without the
 * amplification that calls and recordings get, and on some phones a normal voice reaches less than half a percent of the
 * full range. So a voice is not what is louder than a fixed value, but what is clearly louder than the room.
 */
final class Loudness {

    private static final float TARGET = 0.35f, MOST = 100;
    /** The last bits of the converter, far below any voice. */
    private static final float NOTHING = 0.0007f;
    /** Frames of 32 ms. */
    private static final int WINDOW = 48;

    private float top = 0.001f, times = 1, low = 1, lowBefore = 1;
    private int n;
    private boolean voice;
    private float shown;

    /** The same slice of sound, louder. */
    float[] up(float[] frame) {
        float peak = 0;
        for (float v : frame) peak = Math.max(peak, Math.abs(v));
        // The room is the quietest moment of the last seconds. Even fast speech has gaps.
        low = Math.min(low, peak);
        float room = Math.max(0.0001f, Math.min(low, lowBefore));
        if (++n >= WINDOW) {
            n = 0;
            lowBefore = low;
            low = 1;
        }
        voice = peak > NOTHING && peak > room * 3;
        top = Math.max(peak, top * 0.96f);
        // A quiet room must stay quiet, or the detector takes its hiss for speech.
        float want = Math.max(1, Math.min(Math.min(MOST, TARGET / top), 0.03f / room));
        float[] out = new float[frame.length];
        for (int i = 0; i < frame.length; i++) {
            float t = times + (want - times) * Math.min(1, i / 64f);
            out[i] = Math.max(-1, Math.min(1, frame[i] * t));
        }
        times = want;
        shown = Math.max(Math.min(1, peak * want / TARGET), shown * 0.8f);
        return out;
    }

    /** After the app's own voice, which is far louder than the person who answers it. */
    void reset() {
        top = 0.001f;
    }

    /** Whether the last slice was clearly louder than the room. */
    boolean voice() {
        return voice;
    }

    /** 0 to 1, for the screen. */
    float shown() {
        return voice || shown > 0.15f ? shown : 0;
    }

    /** A whole recording at once, so that nothing pumps up and down in it. */
    static float[] whole(float[] pcm) {
        float peak = 0;
        for (float v : pcm) peak = Math.max(peak, Math.abs(v));
        if (peak >= TARGET || peak < NOTHING) return pcm;
        float t = Math.min(MOST, TARGET / peak);
        float[] out = new float[pcm.length];
        for (int i = 0; i < pcm.length; i++) out[i] = pcm[i] * t;
        return out;
    }
}
