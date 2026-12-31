/*
 * Nihonic
 * Copyright (C) 2026 Manuel Herrador Muñoz
 * SPDX-License-Identifier: AGPL-3.0-only
 */
package io.github.pacifaist.nihonic.voice;

import java.io.File;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/** Runs the engine of the app on a PC: java -Djava.library.path=ears/target/release ... CoreTest [models] [folder with 1.wav, 2.wav... at 16 kHz]. */
public final class CoreTest {

    static int checks;

    static void check(boolean ok, String what) {
        checks++;
        if (!ok) throw new AssertionError(what);
    }

    public static void main(String[] a) throws Exception {
        gate();
        manual();
        free();
        if (a.length == 2) {
            real(new File(a[0]), new File(a[1]), 0);
            // What a real phone gives to speech apps: a loudest value of 2 % for a normal voice, less from farther away.
            for (float peak : new float[]{0.02f, 0.004f}) real(new File(a[0]), new File(a[1]), peak);
        }
        System.out.println(checks + " checks passed");
    }

    /** A server with bad habits: cuts the line, ignores where to go on, sends rubbish, is not there. */
    static void gate() {
        KeyGate.Act none = KeyGate.Act.NONE, start = KeyGate.Act.START, stop = KeyGate.Act.STOP;
        KeyGate g = new KeyGate(true);
        check(g.press(0) == start, "hold starts");
        for (int t = 500; t < 3000; t += 50) check(g.press(t) == none, "repeats are ignored");
        check(g.release(3000) == stop, "letting go stops");
        check(g.release(3100) == none, "a second release does nothing");
        check(g.press(4000) == start && g.release(4100) == none && g.press(6000) == stop && g.release(6100) == none, "a tap stays on until the next press");
        g = new KeyGate(true);
        check(g.press(0) == start && g.press(5000) == stop && g.press(9000) == start, "works on phones that never report the release");
        g.ended();
        check(g.press(20000) == start, "starts again after the longest recording");
        g = new KeyGate(false);
        check(g.press(0) == start && g.release(2000) == none && g.press(3000) == stop && g.release(3050) == none && g.press(4000) == start, "tap mode");
    }

    static final class Heard implements Ear.Listener {
        final List<float[]> all = new ArrayList<>();
        int started, brief;
        public void speechStarted() { started++; }
        public void utterance(float[] pcm) { all.add(pcm); }
        public void tooShort() { brief++; }
    }

    static float[] frame(float v) {
        float[] f = new float[512];
        Arrays.fill(f, v);
        return f;
    }

    static void manual() {
        Heard h = new Heard();
        Ear e = new Ear(null, false, h);
        for (int i = 0; i < 100; i++) e.feed(frame(i));
        e.start();
        for (int i = 100; i < 200; i++) e.feed(frame(i));
        e.stop();
        float[] pcm = h.all.get(0);
        check(h.started == 1 && pcm.length == Ear.KEY_PRE_ROLL + 100 * 512, "half a second from before the press is kept");
        for (int i = 1; i < pcm.length; i++) check(pcm[i] - pcm[i - 1] == 0 || pcm[i] - pcm[i - 1] == 1, "in the right order");
        e.start();
        e.feed(frame(1));
        e.stop();
        check(h.brief == 1 && h.all.size() == 1, "a slip of the finger is not a sentence");
        e.start();
        for (int i = 0; i < 1000; i++) e.feed(frame(0));
        check(h.all.size() == 2 && !e.isRecording() && h.all.get(1).length >= Ear.LONGEST, "ends by itself after 30 seconds");
    }

    /** A detector that can be told what to think. */
    static final class Puppet implements Ear.Detector {
        boolean speech, ended;
        public void accept(float[] frame) { }
        public boolean hearsSpeech() { return speech; }
        public boolean sentenceEnded() { boolean e = ended; ended = false; return e; }
        public void reset() { speech = ended = false; }
    }

    static void free() {
        Puppet d = new Puppet();
        Heard h = new Heard();
        Ear e = new Ear(d, true, h);
        d.speech = true;
        for (int i = 0; i < 2000; i++) e.feed(frame(0.0003f + i % 2 * 0.0003f));
        check(h.started == 0 && h.all.isEmpty(), "almost silence is never speech");
        for (int i = 0; i < 2000; i++) e.feed(frame(0.02f + i % 5 * 0.002f));
        check(h.started <= 1, "a steady noise is not a voice for long");
        e.setOpen(true); h.started = 0; h.all.clear(); d.speech = true;
        for (int i = 0; i < 200; i++) e.feed(frame(0.0003f));
        for (int i = 0; i < 40; i++) e.feed(frame(0.2f));
        d.ended = true;
        e.feed(frame(0.2f));
        check(h.started == 1 && h.all.size() == 1 && h.all.get(0).length >= Ear.FREE_PRE_ROLL + 40 * 512, "a voice after it is, from its beginning");
        e.feed(frame(0.2f));
        check(h.started == 1, "closed until the reply is over");
        e.setOpen(true);
        d.speech = true;
        for (int i = 0; i < 700; i++) e.feed(frame(0.2f));
        check(h.all.size() == 2 && h.all.get(1).length < Ear.FREE_LONGEST + 1024, "music can't keep it busy forever");
        e.setOpen(true);
        d.speech = false;
        for (int i = 0; i < 20; i++) e.feed(frame(0));
        d.speech = true;
        for (int i = 0; i < 20; i++) e.feed(frame(0.2f));
        for (int i = 0; i < 60; i++) e.feed(frame(0));
        check(h.all.size() == 3, "silence ends a sentence even if the detector misses it");
    }

    /** 16 kHz, mono, 16 bits, with the plain header of 44 bytes. */
    static float[] wav(File f) throws java.io.IOException {
        ByteBuffer b = ByteBuffer.wrap(Files.readAllBytes(f.toPath())).order(ByteOrder.LITTLE_ENDIAN);
        check(b.getInt(24) == Ear.RATE && b.getShort(22) == 1 && b.getShort(34) == 16, f + " at 16 kHz");
        float[] out = new float[(b.limit() - 44) / 2];
        for (int i = 0; i < out.length; i++) out[i] = b.getShort(44 + 2 * i) / 32768f;
        return out;
    }

    static void real(File models, File wavs, float peak) throws java.io.IOException {
        System.out.println("== TinyASR" + (peak > 0 ? ", loudest value " + peak : ""));
        Speech speech = new Speech(models, 2);
        final Heard h = new Heard();
        Ear ear = new Ear(speech, true, h);
        int n = 0;
        java.util.Random r = new java.util.Random(1);
        for (int i = 1; new File(wavs, i + ".wav").exists(); i++) {
            float[] w = wav(new File(wavs, i + ".wav"));
            float[] s = new float[w.length + 3 * Ear.RATE];
            float top = 0;
            for (float v : w) top = Math.max(top, Math.abs(v));
            float times = peak > 0 ? peak / top : 1, hiss = peak > 0 ? peak / 100 : 0.002f;
            for (int j = 0; j < w.length; j++) s[Ear.RATE + j] = w[j] * times;
            for (int j = 0; j < s.length; j++) s[j] = Math.round((s[j] + (float) r.nextGaussian() * hiss) * 32768) / 32768f;
            int before = h.all.size();
            for (int j = 0; j + 512 <= s.length; j += 512) {
                ear.feed(Arrays.copyOfRange(s, j, j + 512));
                if (h.all.size() > n) {
                    long t = System.nanoTime();
                    String text = speech.write(h.all.get(n));
                    System.out.printf("%d  %.1f s  %4d ms  %s%n", i, h.all.get(n).length / 16000f, (System.nanoTime() - t) / 1000000, text);
                    check(!text.isEmpty(), "words in sentence " + i);
                    n++;
                    for (int k = 0; k < 20; k++) ear.feed(frame(0.5f));
                    ear.setOpen(true);
                }
            }
            check(h.all.size() > before, "heard sentence " + i);
            check(speech.speechIn(Arrays.copyOfRange(s, Ear.RATE / 2, s.length - Ear.RATE)), "Hold hears sentence " + i + " too");
        }
        float[] noise = new float[3 * Ear.RATE];
        for (int j = 0; j < noise.length; j++) noise[j] = (float) r.nextGaussian() * 0.01f;
        System.out.println("noise alone would give: " + speech.write(noise));
        check(!speech.speechIn(noise) && !speech.speechIn(new float[Ear.RATE]), "noise is not a sentence");
        check(speech.speechIn(wav(new File(wavs, "1.wav"))), "a voice is");
        speech.release();
    }
}
