/*
 * Nihonic
 * Copyright (C) 2026 Manuel Herrador Muñoz
 * SPDX-License-Identifier: AGPL-3.0-only
 */
package io.github.pacifaist.nihonic.voice;

import java.io.File;
import java.nio.charset.StandardCharsets;

/** Finds speech and writes it down with TinyASR. Everything happens on the device, in ears/src/lib.rs. */
public final class Speech implements Ear.Detector {

    static {
        System.loadLibrary("ears");
    }

    private long at;
    private boolean speech, ended;

    /** The folder with ja.tzf and vad.onnx. */
    public Speech(File models, int threads) {
        at = open(models.getPath().getBytes(StandardCharsets.UTF_8), threads);
        if (at == 0) throw new IllegalStateException("The models can't be loaded");
    }

    /** Sound in, Japanese out. */
    public String write(float[] pcm) {
        String text = write(at, pcm);
        if (text == null) throw new IllegalStateException("The engine gave up");
        return text;
    }

    /**
     * Whether anybody speaks in a recording that a key started and stopped. Ask before write(): given pure noise,
     * a model may make up a word.
     */
    public boolean speechIn(float[] pcm) {
        return speechIn(at, pcm);
    }

    @Override public synchronized void accept(float[] frame) {
        int is = at == 0 ? 0 : accept(at, frame);
        speech = (is & 1) != 0;
        ended |= (is & 2) != 0;
    }

    @Override public synchronized boolean hearsSpeech() {
        return speech;
    }

    @Override public synchronized boolean sentenceEnded() {
        boolean e = ended;
        ended = false;
        return e;
    }

    @Override public synchronized void reset() {
        speech = ended = false;
        if (at != 0) reset(at);
    }

    /** Only on the thread that writes, and when nobody listens any more. */
    public synchronized void release() {
        if (at != 0) close(at);
        at = 0;
    }

    private static native long open(byte[] folder, int threads);
    private static native void close(long at);
    private static native String write(long at, float[] pcm);
    private static native boolean speechIn(long at, float[] pcm);
    private static native int accept(long at, float[] frame);
    private static native void reset(long at);
}
