/*
 * Nihonic
 * Copyright (C) 2026 Manuel Herrador Muñoz
 * SPDX-License-Identifier: AGPL-3.0-only
 */
package io.github.pacifaist.nihonic.voice;

import android.Manifest;
import android.app.Application;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Handler;
import android.os.Looper;

import java.io.IOException;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** What stays while screens come and go: the page, the speech engine, the voice, and who is in front. */
public final class App extends Application implements Voice.Listener {

    final Handler ui = new Handler(Looper.getMainLooper());
    SharedPreferences prefs;
    Engine engine;
    Voice voice;
    Net net;
    Page page;
    /** The screen, while people see it. */
    MainActivity front;
    /** How people want to talk: free, hold or tap. */
    String mode = "";
    /** Only in builds for emulators: a sentence from a file instead of the microphone. */
    boolean debug;

    @Override public void onCreate() {
        super.onCreate();
        prefs = getSharedPreferences("nihonic", MODE_PRIVATE);
        engine = new Engine(this);
        net = new Net(this);
        try {
            getAssets().open("debug").close();
            debug = true;
        } catch (IOException e) {
            debug = false;
        }
    }

    Page page() {
        if (page == null) page = new Page(this);
        if (voice == null) voice = new Voice(this, this);
        return page;
    }

    void emit(String name, Object value) {
        ui.post(() -> {
            if (page != null) page.emit(name, value);
        });
    }

    boolean dark() {
        return prefs.getBoolean("dark", false);
    }

    /** A text of the page, for the places that the page can't reach. */
    String word(String key, String otherwise) {
        return prefs.getString("word." + key, otherwise);
    }

    // ---- Listening ----

    boolean allowed() {
        return checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
    }

    /** With hold and tap, the volume key has to work as soon as somebody turns the screen off, so all is ready before. */
    void arm(String how) {
        mode = how;
        if (how.isEmpty() || front == null || !allowed()) return;
        engine.load(null);
        VoiceService s = VoiceService.live;
        if (!VoiceService.FREE.equals(how)) VoiceService.start(this, how, false);
        else if (s != null && !VoiceService.FREE.equals(s.mode)) s.end();
    }

    void listen(String how) {
        mode = how;
        if (allowed()) VoiceService.start(this, how, true);
        else if (front != null) front.ask();
        else emit("trouble", "blocked");
    }

    void answered(boolean yes) {
        // The finger that wanted to hold the button is long gone.
        if (yes) VoiceService.start(this, mode, !VoiceService.HOLD.equals(mode));
        else emit("trouble", "blocked");
    }

    // ---- Voice ----

    @Override public void voices() {
        emit("voices", voice.list());
    }

    @Override public void spoken() {
        emit("spoken", null);
    }

    @Override public void mute() {
        emit("mute", null);
    }

    @Override public void recorded(int id, boolean ok) {
        emit("wav" + id, ok);
    }

    // ---- Small things ----

    void copy(String text) {
        ((ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE)).setPrimaryClip(ClipData.newPlainText("Nihonic", text));
    }

    /** The version of the WebView, which the Play Store updates, even on old phones. */
    static int browser(String userAgent) {
        Matcher m = Pattern.compile("Chrome/(\\d+)").matcher(userAgent);
        return m.find() ? Integer.parseInt(m.group(1)) : 0;
    }

    static String language() {
        String l = Locale.getDefault().getLanguage();
        // Java still uses two codes that were replaced long ago.
        return "in".equals(l) ? "id" : "tl".equals(l) ? "fil" : l;
    }

    @Override public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        // The engine takes almost 300 MB. When nobody uses the app, other apps can have them.
        if (level >= TRIM_MEMORY_BACKGROUND && VoiceService.live == null) engine.release();
    }
}
