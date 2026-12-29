/*
 * Nihonic
 * Copyright (C) 2026 Manuel Herrador Muñoz
 * SPDX-License-Identifier: AGPL-3.0-only
 */
package io.github.pacifaist.nihonic.voice;

import android.content.Context;
import android.media.AudioAttributes;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** The Japanese voices of the phone. Those that need no network come first. Used on the main thread only. */
final class Voice {

    interface Listener {
        /** The list of voices has changed. */
        void voices();
        /** It has finished, or can't speak. */
        void spoken();
        void recorded(int id, boolean ok);
        /** There is no Japanese voice at all. */
        void mute();
    }

    private static final Pattern GOOGLE = Pattern.compile("ja-jp-x-([a-z0-9]+)-(local|network)");

    private final Context context;
    private final Listener listener;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private TextToSpeech tts;
    private boolean ready;
    private int turn;
    private List<android.speech.tts.Voice> all = new ArrayList<>();
    /** When it last stopped talking. The room still echoes for a moment. */
    long endedAt;

    Voice(Context c, Listener listener) {
        context = c;
        this.listener = listener;
        create();
    }

    private void create() {
        TextToSpeech old = tts;
        ready = false;
        if (old != null) old.shutdown();
        // With no engine at all, this is called before the constructor is done, so it has to wait its turn.
        tts = new TextToSpeech(context, status -> ui.post(() -> created(status)));
    }

    /** Somebody may have just installed a voice. */
    void refresh() {
        if (tts != null && all.isEmpty()) create();
    }

    private void created(int status) {
        all = new ArrayList<>();
        if (status == TextToSpeech.SUCCESS) {
            ready = tts.setLanguage(Locale.JAPAN) >= TextToSpeech.LANG_AVAILABLE;
            try {
                if (tts.getVoices() != null) for (android.speech.tts.Voice v : tts.getVoices()) {
                    String l = v.getLocale().getLanguage();
                    if (!"ja".equals(l) && !"jpn".equals(l) || v.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)) continue;
                    // The same voice again, under the name of the language.
                    if (!v.getName().endsWith("-language")) all.add(v);
                }
            } catch (RuntimeException e) {
                // Some engines crash here. Then there is only the default voice.
                all.clear();
            }
            Collections.sort(all, (a, b) -> a.isNetworkConnectionRequired() != b.isNetworkConnectionRequired() ? a.isNetworkConnectionRequired() ? 1 : -1
                    : a.getQuality() != b.getQuality() ? b.getQuality() - a.getQuality() : a.getName().compareTo(b.getName()));
            tts.setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build());
            tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                @Override public void onStart(String id) { }

                @Override public void onDone(String id) {
                    ui.post(() -> ended(id, true));
                }

                @Override public void onStop(String id, boolean interrupted) {
                    ui.post(() -> ended(id, false));
                }

                @Override public void onError(String id) {
                    ui.post(() -> ended(id, false));
                }
            });
        }
        listener.voices();
    }

    JSONArray list() {
        JSONArray out = new JSONArray();
        String engine = tts == null ? null : tts.getDefaultEngine();
        String maker = engine == null ? "" : engine.startsWith("com.google.") ? "Google" : engine.startsWith("com.samsung.") ? "Samsung" : "";
        if (engine != null && maker.isEmpty()) for (TextToSpeech.EngineInfo i : tts.getEngines()) if (i.name.equals(engine)) maker = i.label;
        try {
            for (android.speech.tts.Voice v : all) {
                Matcher m = GOOGLE.matcher(v.getName().toLowerCase(Locale.ROOT));
                out.put(new JSONObject().put("id", v.getName()).put("name", m.matches() ? m.group(1).toUpperCase(Locale.ROOT) : v.getName())
                        .put("local", !v.isNetworkConnectionRequired()).put("engine", maker)
                        .put("quality", v.getQuality() >= android.speech.tts.Voice.QUALITY_VERY_HIGH ? 2 : v.getQuality() >= android.speech.tts.Voice.QUALITY_HIGH ? 1 : 0));
            }
            if (all.isEmpty() && ready) out.put(new JSONObject().put("id", "").put("name", maker).put("local", true).put("engine", ""));
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
        return out;
    }

    private void choose(String voice, double rate) {
        android.speech.tts.Voice best = all.isEmpty() ? null : all.get(0);
        for (android.speech.tts.Voice v : all) if (v.getName().equals(voice)) best = v;
        if (best != null) tts.setVoice(best);
        tts.setSpeechRate((float) rate);
    }

    void say(String text, String voice, double rate) {
        String id = "say " + ++turn;
        if (ready) choose(voice, rate);
        if (!ready || tts.speak(text, TextToSpeech.QUEUE_FLUSH, new Bundle(), id) != TextToSpeech.SUCCESS) {
            // The engine may have died or been updated. The next sentence gets a new one.
            if (ready) create(); else listener.mute();
            ui.post(() -> ended(id, false));
            return;
        }
        // Some voices never say that they are done.
        ui.postDelayed(() -> ended(id, false), 8000 + Math.round(text.length() * 400 / rate));
    }

    void hush() {
        turn++;
        if (ready) tts.stop();
    }

    File file(int id) {
        return new File(context.getCacheDir(), "voice-" + id + ".wav");
    }

    /** The same voice, but into a file. */
    void record(int id, String text, String voice, double rate) {
        for (int i = id - 1; i > 0 && file(i).delete(); i--) { }
        if (ready) choose(voice, rate);
        if (!ready || tts.synthesizeToFile(text, new Bundle(), file(id), "record " + id) != TextToSpeech.SUCCESS) listener.recorded(id, false);
    }

    private void ended(String id, boolean ok) {
        int n = Integer.parseInt(id.substring(id.indexOf(' ') + 1));
        if (id.startsWith("record")) {
            listener.recorded(n, ok);
        } else if (n == turn) {
            turn++;
            endedAt = SystemClock.elapsedRealtime();
            listener.spoken();
        }
    }
}
