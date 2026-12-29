/*
 * Nihonic
 * Copyright (C) 2026 Manuel Herrador Muñoz
 * SPDX-License-Identifier: AGPL-3.0-only
 */
package io.github.pacifaist.nihonic.voice;

import com.k2fsa.sherpa.onnx.KaldiModelConfig;
import com.k2fsa.sherpa.onnx.OfflineModelConfig;
import com.k2fsa.sherpa.onnx.OfflineRecognizer;
import com.k2fsa.sherpa.onnx.OfflineRecognizerConfig;
import com.k2fsa.sherpa.onnx.OfflineStream;
import com.k2fsa.sherpa.onnx.OfflineTransducerModelConfig;
import com.k2fsa.sherpa.onnx.SileroVadModelConfig;
import com.k2fsa.sherpa.onnx.Vad;
import com.k2fsa.sherpa.onnx.VadModelConfig;

import java.io.File;
import java.util.Arrays;

/** The two models: one finds speech, the other writes it down. Everything happens on the device. */
public final class Speech implements Ear.Detector {

    /** ReazonSpeech, 160 MB on disk. */
    public static final String ACCURATE = "accurate";
    /** Vosk small, 87 MB on disk. */
    public static final String SMALL = "small";

    static {
        // Its own loader touches java.nio.file, which Android 7 doesn't have.
        if (System.getProperty("java.vm.name", "").toLowerCase(java.util.Locale.ROOT).contains("dalvik")) {
            System.loadLibrary("sherpa-onnx-jni");
            com.k2fsa.sherpa.onnx.LibraryLoader.setAutoLoadEnabled(false);
        }
    }

    private final OfflineRecognizer recognizer;
    private final Vad vad;

    public Speech(File models, String which, int threads, float silence) {
        OfflineModelConfig.Builder m = OfflineModelConfig.builder().setNumThreads(threads).setDebug(false);
        File dir = new File(models, which);
        if (SMALL.equals(which)) {
            m.setKaldi(KaldiModelConfig.builder().setModelDir(dir.getPath()).build());
        } else {
            m.setTransducer(OfflineTransducerModelConfig.builder()
                    .setEncoder(new File(dir, "encoder.onnx").getPath())
                    .setDecoder(new File(dir, "decoder.onnx").getPath())
                    .setJoiner(new File(dir, "joiner.onnx").getPath()).build());
            m.setTokens(new File(dir, "tokens.txt").getPath()).setModelType("transducer");
        }
        recognizer = new OfflineRecognizer(OfflineRecognizerConfig.builder().setOfflineModelConfig(m.build())
                // Without it, "ohayou gozaimasu, kyou wa ii tenki desu ne" often lost one of its halves.
                .setBlankPenalty(ACCURATE.equals(which) ? 3 : 0).build());
        vad = new Vad(VadModelConfig.builder()
                .setSileroVadModelConfig(SileroVadModelConfig.builder()
                        .setModel(new File(models, "vad.onnx").getPath())
                        .setThreshold(0.5f).setMinSilenceDuration(silence).setMinSpeechDuration(0.25f)
                        .setMaxSpeechDuration(20).build())
                .setSampleRate(Ear.RATE).setNumThreads(1).setDebug(false).build());
    }

    /** Sound in, Japanese out. */
    public String write(float[] pcm) {
        pcm = Loudness.whole(pcm);
        String text = decode(pcm);
        // Few words for so much sound: after a pause, the model sometimes drops the rest. The halves come out well.
        float seconds = pcm.length / (float) Ear.RATE - 1.7f;
        if (seconds > 1 && text.length() < seconds * 5) {
            int cut = pause(pcm);
            if (cut > 0) {
                String halves = decode(Arrays.copyOfRange(pcm, 0, cut)) + decode(Arrays.copyOfRange(pcm, cut, pcm.length));
                if (halves.length() > text.length()) return halves;
            }
        }
        return text;
    }

    /** The middle of the longest pause inside the sentence, or 0 if there is none of a fifth of a second. */
    static int pause(float[] pcm) {
        int step = Ear.RATE / 50, n = pcm.length / step;
        float[] loud = new float[n];
        float top = 0;
        for (int i = 0; i < n; i++) {
            float sum = 0;
            for (int j = i * step; j < (i + 1) * step; j++) sum += pcm[j] * pcm[j];
            loud[i] = (float) Math.sqrt(sum / step);
            top = Math.max(top, loud[i]);
        }
        int first = 0, last = n - 1;
        while (first < n && loud[first] < top / 10) first++;
        while (last > first && loud[last] < top / 10) last--;
        int best = 0, at = 0, run = 0;
        for (int i = first; i <= last; i++) {
            run = loud[i] < top / 10 ? run + 1 : 0;
            if (run > best) {
                best = run;
                at = i - run / 2;
            }
        }
        return best >= 10 ? at * step : 0;
    }

    private String decode(float[] pcm) {
        // The last word gets lost if the sound stops right behind it.
        float[] padded = Arrays.copyOf(pcm, pcm.length + Ear.RATE * 2 / 5);
        OfflineStream s = recognizer.createStream();
        try {
            s.acceptWaveform(padded, Ear.RATE);
            recognizer.decode(s);
            return tidy(recognizer.getResult(s).getText());
        } finally {
            s.release();
        }
    }

    /**
     * Whether anybody speaks in a recording that a key started and stopped. Ask before write(): given pure noise,
     * the models make up a word. Not for hands-free, where the detector is busy with the microphone.
     */
    public boolean speechIn(float[] pcm) {
        pcm = Loudness.whole(pcm);
        reset();
        for (int i = 0; i + 512 <= pcm.length; i += 512) {
            vad.acceptWaveform(Arrays.copyOfRange(pcm, i, i + 512));
            if (vad.isSpeechDetected() || !vad.empty()) {
                reset();
                return true;
            }
        }
        reset();
        return false;
    }

    /** Japanese has no spaces between words, but the models put some in. */
    static String tidy(String text) {
        StringBuilder out = new StringBuilder();
        String t = text.trim();
        for (int i = 0; i < t.length(); i++) {
            char c = t.charAt(i);
            boolean space = c == ' ' || c == '\u3000';
            if (space && (t.charAt(i - 1) > 0x7f || t.charAt(i + 1) > 0x7f)) continue;
            out.append(space ? ' ' : c);
        }
        return out.toString();
    }

    @Override public void accept(float[] frame) {
        vad.acceptWaveform(frame);
    }

    @Override public boolean hearsSpeech() {
        return vad.isSpeechDetected();
    }

    @Override public boolean sentenceEnded() {
        boolean ended = !vad.empty();
        // Its own copy of the sentence goes unused: that one starts too late, and first words went missing.
        while (!vad.empty()) vad.pop();
        return ended;
    }

    @Override public void reset() {
        vad.reset();
        vad.clear();
    }

    public void release() {
        recognizer.release();
        vad.release();
    }
}
