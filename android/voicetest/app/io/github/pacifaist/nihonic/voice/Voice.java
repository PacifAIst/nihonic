/*
 * Nihonic
 * Copyright (C) 2026 Manuel Herrador Muñoz
 * SPDX-License-Identifier: AGPL-3.0-only
 */
package io.github.pacifaist.nihonic.voice;

import android.content.Context;
import android.media.AudioAttributes;
import android.os.Bundle;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;

import java.util.Locale;
import java.util.Set;

/** The phone's own Japanese voice, and only one that works without a network. */
final class Voice {

    interface Listener {
        void voiceReady(boolean ok, String detail);
        void voiceStarted(String id);
        void voiceEnded(String id, boolean ok);
    }

    private final Listener listener;
    private TextToSpeech tts;
    private volatile boolean ready, closed;

    Voice(Context c, Listener listener) {
        this.listener = listener;
        tts = new TextToSpeech(c, this::created);
    }

    private void created(int status) {
        TextToSpeech t = tts;
        if (closed) return;
        // With no engine at all, this is called before the constructor is done.
        if (t == null || status != TextToSpeech.SUCCESS) {
            listener.voiceReady(false, "no speech engine");
            return;
        }
        String engine = t.getDefaultEngine();
        int lang = t.setLanguage(Locale.JAPAN);
        if (lang < TextToSpeech.LANG_AVAILABLE) {
            listener.voiceReady(false, engine + ": Japanese " + (lang == TextToSpeech.LANG_MISSING_DATA ? "not downloaded" : "not supported"));
            return;
        }
        android.speech.tts.Voice best = null;
        Set<android.speech.tts.Voice> voices = null;
        try {
            voices = t.getVoices();
        } catch (RuntimeException ignored) {
            // Some engines crash here. The default voice will do.
        }
        if (voices != null) for (android.speech.tts.Voice v : voices) {
            if (!"ja".equals(v.getLocale().getLanguage()) && !"jpn".equals(v.getLocale().getLanguage())) continue;
            if (v.isNetworkConnectionRequired() || v.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)) continue;
            if (best == null || v.getQuality() > best.getQuality()) best = v;
        }
        if (best != null) t.setVoice(best);
        t.setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build());
        t.setOnUtteranceProgressListener(new UtteranceProgressListener() {
            @Override public void onStart(String id) {
                listener.voiceStarted(id);
            }

            @Override public void onDone(String id) {
                listener.voiceEnded(id, true);
            }

            @Override public void onStop(String id, boolean interrupted) {
                listener.voiceEnded(id, false);
            }

            @Override public void onError(String id) {
                listener.voiceEnded(id, false);
            }
        });
        ready = true;
        listener.voiceReady(true, engine + ", " + (best == null ? "default voice, may need a network" : best.getName() + ", offline"));
    }

    boolean say(String text, String id) {
        TextToSpeech t = tts;
        return ready && t != null && t.speak(text, TextToSpeech.QUEUE_FLUSH, new Bundle(), id) == TextToSpeech.SUCCESS;
    }

    void hush() {
        TextToSpeech t = tts;
        if (ready && t != null) t.stop();
    }

    void close() {
        closed = true;
        ready = false;
        if (tts != null) tts.shutdown();
        tts = null;
    }
}
