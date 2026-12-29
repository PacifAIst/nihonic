/*
 * Nihonic
 * Copyright (C) 2026 Manuel Herrador Muñoz
 * SPDX-License-Identifier: AGPL-3.0-only
 */
package io.github.pacifaist.nihonic.voice;

import android.util.Log;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** The speech models and the one thread that uses them. Loading takes a few seconds, so it happens early and once. */
final class Engine {

    interface Done<T> {
        void done(T value);
    }

    private final App app;
    private final ExecutorService thread = Executors.newSingleThreadExecutor(r -> new Thread(r, "writer"));
    private Speech speech;

    Engine(App app) {
        this.app = app;
    }

    /** Hands over the engine, or null if it could not be loaded. */
    void load(Done<Speech> ready) {
        thread.execute(() -> {
            Speech s = get();
            if (ready != null) ready.done(s);
        });
    }

    /** Sound in, Japanese out; null if the engine doesn't work. check: maybe nobody spoke at all. */
    void write(float[] pcm, boolean check, Done<String> done) {
        thread.execute(() -> {
            String text = null;
            Speech s = get();
            if (s != null) {
                try {
                    text = check && !s.speechIn(pcm) ? "" : s.write(pcm);
                } catch (RuntimeException e) {
                    Log.e("Nihonic", "writing", e);
                }
            }
            done.done(text);
        });
    }

    void release() {
        thread.execute(() -> {
            if (speech == null || VoiceService.live != null) return;
            speech.release();
            speech = null;
        });
    }

    private Speech get() {
        if (speech != null) return speech;
        try {
            Models.unpack(app);
            speech = new Speech(Models.dir(app), Speech.ACCURATE, 2, 0.7f);
        } catch (Exception | LinkageError e) {
            Log.e("Nihonic", "loading the engine", e);
        }
        return speech;
    }
}
