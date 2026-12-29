/*
 * Nihonic
 * Copyright (C) 2026 Manuel Herrador Muñoz
 * SPDX-License-Identifier: AGPL-3.0-only
 */
package io.github.pacifaist.nihonic.voice;

import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import android.speech.tts.TextToSpeech;
import android.util.Base64;
import android.util.Log;
import android.webkit.JavascriptInterface;

import org.json.JSONException;
import org.json.JSONObject;
import org.json.JSONTokener;

import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/** What the page can ask the phone for. The other side is web/src/native.ts. */
final class Bridge {

    private final App app;

    Bridge(App app) {
        this.app = app;
    }

    /** On a thread of its own, not the main one. */
    @JavascriptInterface public String call(String name, String json) {
        try {
            Object a = new JSONTokener(json).nextValue();
            switch (name) {
                case "hasSecret": return String.valueOf(Secrets.has(app, (String) a));
                case "setSecret": Secrets.set(app, ((JSONObject) a).getString("name"), ((JSONObject) a).getString("value")); break;
                case "http": app.net.send((JSONObject) a); break;
                case "httpStop": app.net.stop((Integer) a); break;
                case "save": save((JSONObject) a); break;
                default: app.ui.post(() -> {
                    try {
                        act(name, a);
                    } catch (JSONException | ClassCastException e) {
                        Log.e("Nihonic", name, e);
                    }
                });
            }
        } catch (Exception e) {
            Log.e("Nihonic", name, e);
        }
        return "null";
    }

    private void act(String name, Object a) throws JSONException {
        VoiceService s = VoiceService.live;
        JSONObject o = a instanceof JSONObject ? (JSONObject) a : new JSONObject();
        switch (name) {
            case "ready": app.page.ready(); break;
            case "arm": app.arm((String) a); break;
            case "listen": app.listen((String) a); break;
            case "finish": if (s != null) s.finish(); break;
            case "cancel": if (s != null) s.cancel(); break;
            case "pause": if (s != null) s.pause(); break;
            case "sorry": if (s != null) s.sorry(); break;
            case "say": app.voice.say(o.getString("text"), o.getString("voice"), o.getDouble("rate")); break;
            case "record": app.voice.record(o.getInt("id"), o.getString("text"), o.getString("voice"), o.getDouble("rate")); break;
            case "hush": app.voice.hush(); break;
            case "voices": app.voices(); break;
            case "voiceData": start(app, new Intent(TextToSpeech.Engine.ACTION_INSTALL_TTS_DATA), new Intent("com.android.settings.TTS_SETTINGS")); break;
            case "copy": app.copy((String) a); break;
            case "open": open(app, (String) a); break;
            case "words":
                for (String k : new String[]{"free", "hold", "tap", "stop"}) app.prefs.edit().putString("word." + k, o.getString(k)).apply();
                break;
            case "theme":
                app.prefs.edit().putBoolean("dark", (Boolean) a).apply();
                app.page.paint((Boolean) a);
                if (app.front != null) app.front.paint();
                break;
            case "pretend": if (app.debug) VoiceService.pretend = sound((String) a); break;
            default: Log.w("Nihonic", "What is " + name + "?");
        }
    }

    static void open(App app, String url) {
        if (url.startsWith("https://")) start(app, new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
    }

    /** The first of these that some app on the phone can do. */
    static void start(App app, Intent... any) {
        for (Intent i : any) {
            try {
                app.startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                return;
            } catch (ActivityNotFoundException | SecurityException e) {
                Log.w("Nihonic", "nobody opens " + i);
            }
        }
    }

    // ---- Files ----

    private void save(JSONObject o) throws JSONException {
        String name = o.getString("name").replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "-"), type = o.getString("type");
        byte[] data = o.has("base64") ? Base64.decode(o.getString("base64"), Base64.DEFAULT) : o.getString("text").getBytes(StandardCharsets.UTF_8);
        // Android doesn't know Markdown and would add .txt to the name.
        if (type.startsWith("text/")) type = "application/octet-stream";
        if (Build.VERSION.SDK_INT < 29) {
            // Older ones would want a permission for all files. Asking where to put this one needs none.
            String t = type;
            app.ui.post(() -> {
                if (app.front != null) app.front.create(name, t, data);
            });
            return;
        }
        ContentResolver r = app.getContentResolver();
        ContentValues v = new ContentValues();
        v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
        v.put(MediaStore.MediaColumns.MIME_TYPE, type);
        Uri u = r.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
        app.emit("saved", u != null && write(app, u, data) ? name : "");
    }

    static boolean write(App app, Uri to, byte[] data) {
        try (OutputStream out = app.getContentResolver().openOutputStream(to)) {
            if (out == null) return false;
            out.write(data);
            return true;
        } catch (IOException | RuntimeException e) {
            Log.e("Nihonic", "saving", e);
            return false;
        }
    }

    /** 16-bit sound with 16,000 values a second, for emulators, which have no microphone. */
    private static float[] sound(String base64) {
        byte[] b = Base64.decode(base64, Base64.DEFAULT);
        float[] out = new float[b.length / 2];
        for (int i = 0; i < out.length; i++) out[i] = (short) (b[2 * i] & 0xff | b[2 * i + 1] << 8) / 32768f;
        return out;
    }
}
