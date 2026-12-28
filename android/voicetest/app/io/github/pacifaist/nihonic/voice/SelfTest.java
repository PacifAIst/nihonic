/*
 * Nihonic
 * Copyright (C) 2026 Manuel Herrador Muñoz
 * SPDX-License-Identifier: AGPL-3.0-only
 */
package io.github.pacifaist.nihonic.voice;

import android.content.Context;
import android.os.SystemClock;

import com.k2fsa.sherpa.onnx.WaveReader;

import java.io.File;

/** Lets the recognizer write down a recording that comes with the app, so that a quiet microphone can't be the reason. */
final class SelfTest {

    static final String EXPECTED = "\u3082\u3046\u4e00\u5ea6\u3086\u3063\u304f\u308a\u8a71\u3057\u3066\u304f\u3060\u3055\u3044";

    /** Takes seconds. Not on the main thread. */
    static String run(Context c) {
        try {
            long t = SystemClock.elapsedRealtime();
            Models.unpack(c, Speech.ACCURATE);
            Speech s = new Speech(Models.dir(c), Speech.ACCURATE, 2, 0.7f);
            try {
                float[] pcm = new WaveReader(new File(Models.dir(c), "sample.wav").getPath()).getSamples();
                long loaded = SystemClock.elapsedRealtime();
                String text = s.write(pcm);
                long done = SystemClock.elapsedRealtime();
                boolean ok = EXPECTED.equals(text);
                Journal.add(c, "k", "selftest", "ok", ok, "load", loaded - t, "decode", done - loaded, "text", text);
                return (ok ? "Works: " : "Different: ") + text + "\nLoaded in " + (loaded - t) + " ms, written in " + (done - loaded) + " ms";
            } finally {
                s.release();
            }
        } catch (Exception | LinkageError e) {
            Journal.add(c, "k", "selftest", "ok", false, "what", e);
            return "Failed: " + e;
        }
    }
}
