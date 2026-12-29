/*
 * Nihonic
 * Copyright (C) 2026 Manuel Herrador Muñoz
 * SPDX-License-Identifier: AGPL-3.0-only
 */
package io.github.pacifaist.nihonic.voice;

import com.k2fsa.sherpa.onnx.WaveReader;

import java.io.File;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/** Runs the engine of the app on a PC: java ... CoreTest [models] [folder with 1.wav, 2.wav... at 16 kHz]. */
public final class CoreTest {

    static int checks;

    static void check(boolean ok, String what) {
        checks++;
        if (!ok) throw new AssertionError(what);
    }

    public static void main(String[] a) throws Exception {
        gate();
        notes();
        manual();
        free();
        fetch();
        if (a.length == 2) {
            for (String model : new String[]{Speech.ACCURATE, Speech.SMALL}) real(new File(a[0]), new File(a[1]), model, 0);
            // What a real phone gives to speech apps: a loudest value of 2 % for a normal voice, less from farther away.
            for (float peak : new float[]{0.02f, 0.004f}) real(new File(a[0]), new File(a[1]), Speech.ACCURATE, peak);
        }
        System.out.println(checks + " checks passed");
    }

    /** A server with bad habits: cuts the line, ignores where to go on, sends rubbish, is not there. */
    static void fetch() throws Exception {
        byte[] file = new byte[3_000_000];
        new java.util.Random(1).nextBytes(file);
        File dir = java.nio.file.Files.createTempDirectory("fetch").toFile(), to = new File(dir, "sub/model"), src = new File(dir, "src");
        java.nio.file.Files.write(src.toPath(), file);
        String sum = Fetch.sum(src);
        List<String> asked = java.util.Collections.synchronizedList(new ArrayList<>());
        com.sun.net.httpserver.HttpServer s = com.sun.net.httpserver.HttpServer.create(new java.net.InetSocketAddress("127.0.0.1", 0), 0);
        s.createContext("/", x -> {
            String how = x.getRequestURI().getPath(), range = x.getRequestHeaders().getFirst("Range");
            asked.add(how + " " + range);
            int from = range == null || how.equals("/deaf") ? 0 : Integer.parseInt(range.replaceAll("\\D", ""));
            if (how.equals("/gone")) { x.sendResponseHeaders(404, -1); x.close(); return; }
            if (how.equals("/moved")) { x.getResponseHeaders().set("Location", "/cuts"); x.sendResponseHeaders(302, -1); x.close(); return; }
            if (from > 0) x.getResponseHeaders().set("Content-Range", "bytes " + from + "-" + (file.length - 1) + "/" + file.length);
            x.sendResponseHeaders(from > 0 ? 206 : 200, file.length - from);
            int n = how.equals("/cuts") || how.equals("/deaf") && asked.size() < 3 ? Math.min(700_000, file.length - from) : file.length - from;
            byte[] b = Arrays.copyOfRange(file, from, from + n);
            if (how.equals("/rubbish")) b[5]++;
            try { x.getResponseBody().write(b); } catch (java.io.IOException e) { }
            x.close();
        });
        s.start();
        String at = "http://127.0.0.1:" + s.getAddress().getPort();
        Fetch.pause = 1;
        long[] seen = {0};
        Fetch.get(to, file.length, sum, n -> { check(n > seen[0], "progress never goes back"); seen[0] = n; }, at + "/moved");
        check(sum.equals(Fetch.sum(to)) && asked.size() == 10 && asked.get(9).equals("/cuts bytes=2800000-"), "goes on after every cut: " + asked);
        check(to.delete(), "clean"); asked.clear();
        Fetch.get(to, file.length, sum, n -> { }, at + "/deaf");
        check(sum.equals(Fetch.sum(to)) && asked.size() == 3, "starts again if the server can't go on: " + asked);
        check(to.delete(), "clean"); asked.clear();
        Fetch.get(to, file.length, sum, n -> { }, at + "/gone", at + "/rubbish", at + "/good");
        check(sum.equals(Fetch.sum(to)) && asked.size() == 3, "takes the next address: " + asked);
        check(to.delete(), "clean"); asked.clear();
        try {
            Fetch.get(to, file.length, sum, n -> { }, at + "/rubbish");
            check(false, "a damaged file is refused");
        } catch (java.io.IOException e) {
            check(e.getMessage().contains("damaged") && !to.exists() && asked.size() == 1, "a damaged file is refused: " + e + asked);
        }
        s.stop(0);
    }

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

    static Notes last(List<String> l) {
        List<Notes> all = Notes.all(l);
        return all.get(all.size() - 1);
    }

    static void notes() {
        List<String> l = new ArrayList<>();
        l.add(Notes.line("t", 0, "k", "start"));
        l.add(Notes.line("t", 5, "k", "beat", "screen", "off", "heard", 100, "zeros", 0, "mb", 999));
        l.add(Notes.line("t", 1000, "k", "start"));
        for (int i = 1; i <= 70; i++) l.add(Notes.line("t", 1000 + i * 10000, "k", "beat", "screen", i < 3 ? "on" : "off", "heard", 100, "zeros", 1, "mb", 200 + i));
        l.add(Notes.line("t", 702000, "k", "turn", "model", "small", "decode", 300, "text", "a\tb=c"));
        l.add(Notes.line("t", 702500, "k", "voice", "model", "small", "after", 450));
        l.add(Notes.line("t", 703000, "k", "key", "from", "A", "what", "press", "screen", "off"));
        check(Notes.all(l).size() == 2 && Notes.all(new ArrayList<>()).isEmpty(), "two sessions");
        check(Notes.brief(l).size() == 2 + 12 + 3, "a short log: " + Notes.brief(l).size());
        Notes n = last(l);
        check(n.passed() && n.lockedBest == 670000 && n.peakMb == 270 && !n.ended && n.key("A", "press", "off"), "a good session: " + n.text(false));
        check(n.text(false).contains("ENDED BY ANDROID"), "a session with no goodbye");
        l.set(40, Notes.line("t", 381000, "k", "beat", "screen", "off", "heard", 100, "zeros", 100, "mb", 1));
        n = last(l);
        check(!n.passed() && n.deafBeats == 1, "a dead microphone breaks the run");
        l.remove(40); l.remove(40); l.remove(40);
        check(!last(l).passed() && last(l).longestGap == 40000, "so does sleep");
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

    static void real(File models, File wavs, String model, float peak) {
        System.out.println("== " + model + (peak > 0 ? ", loudest value " + peak : ""));
        Speech speech = new Speech(models, model, 2, 0.7f);
        final Heard h = new Heard();
        Ear ear = new Ear(speech, true, h);
        int n = 0;
        java.util.Random r = new java.util.Random(1);
        for (int i = 1; new File(wavs, i + ".wav").exists(); i++) {
            float[] w = new WaveReader(new File(wavs, i + ".wav").getPath()).getSamples();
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
            // speechIn() used the detector.
            ear.setOpen(false);
            ear.setOpen(true);
        }
        float[] noise = new float[3 * Ear.RATE];
        for (int j = 0; j < noise.length; j++) noise[j] = (float) r.nextGaussian() * 0.01f;
        System.out.println("noise alone would give: " + speech.write(noise));
        check(!speech.speechIn(noise) && !speech.speechIn(new float[Ear.RATE]), "noise is not a sentence");
        check(speech.speechIn(new WaveReader(new File(wavs, "1.wav").getPath()).getSamples()), "a voice is");
        speech.release();
    }
}
