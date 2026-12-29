/*
 * Nihonic
 * Copyright (C) 2026 Manuel Herrador Muñoz
 * SPDX-License-Identifier: AGPL-3.0-only
 */
package io.github.pacifaist.nihonic.voice;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Insets;
import android.graphics.drawable.ColorDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.util.Log;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.window.OnBackInvokedDispatcher;

import org.json.JSONObject;

import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.Scanner;

/** The window around the page. */
public final class MainActivity extends Activity {

    private App app;
    private FrameLayout root;
    private byte[] unsaved;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(null);
        app = (App) getApplication();
        root = new FrameLayout(this);
        root.setOnApplyWindowInsetsListener((v, in) -> {
            if (Build.VERSION.SDK_INT < 30) return v.onApplyWindowInsets(in);
            Insets i = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
            v.setPadding(i.left, i.top, i.right, i.bottom);
            return WindowInsets.CONSUMED;
        });
        setContentView(root);
        paint();
        if (Build.VERSION.SDK_INT >= 33) getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::back);
        try {
            Page p = app.page();
            if (p.version < Page.OLDEST) tooOld(); else p.attach(this, root);
        } catch (RuntimeException e) {
            // No WebView at all, or one that is just being updated.
            Log.e("Nihonic", "web view", e);
            tooOld();
        }
        take(getIntent());
    }

    @Override protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        take(i);
    }

    /** From the menu for selected text, or from "share", in any other app. */
    private void take(Intent i) {
        CharSequence s = Intent.ACTION_PROCESS_TEXT.equals(i.getAction()) ? i.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT)
                : Intent.ACTION_SEND.equals(i.getAction()) ? i.getCharSequenceExtra(Intent.EXTRA_TEXT) : null;
        if (s != null && s.toString().trim().length() > 0) app.emit("open", s.toString().trim());
        setIntent(new Intent());
    }

    @Override protected void onStart() {
        super.onStart();
        app.front = this;
        if (app.page != null) app.page.wake();
        if (app.voice != null) app.voice.refresh();
        VoiceService s = VoiceService.live;
        if (s != null) s.dark(false);
        overLock(s != null);
        app.arm(app.mode);
    }

    @Override protected void onStop() {
        app.front = null;
        VoiceService s = VoiceService.live;
        if (s == null) {
            if (app.page != null) app.page.sleep();
        } else if (!VoiceService.FREE.equals(s.mode)) {
            // In another app, the volume key is none of our business. With the screen off, it is.
            if (((PowerManager) getSystemService(POWER_SERVICE)).isInteractive()) s.end(); else s.dark(true);
        }
        super.onStop();
    }

    @Override protected void onDestroy() {
        if (app.front == null && app.page != null) app.page.detach();
        super.onDestroy();
    }

    void paint() {
        boolean dark = app.dark();
        int paper = dark ? Color.BLACK : Color.WHITE;
        root.setBackgroundColor(paper);
        getWindow().setBackgroundDrawable(new ColorDrawable(paper));
        getWindow().setStatusBarColor(paper);
        getWindow().setNavigationBarColor(Build.VERSION.SDK_INT >= 26 ? paper : Color.BLACK);
        if (Build.VERSION.SDK_INT >= 30) {
            int light = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            getWindow().getDecorView().getWindowInsetsController().setSystemBarsAppearance(dark ? 0 : light, light);
        } else {
            getWindow().getDecorView().setSystemUiVisibility(dark ? 0 : View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR
                    | (Build.VERSION.SDK_INT >= 26 ? View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR : 0));
        }
    }

    /** While somebody talks to it, the app stays in front of the lock screen. */
    void overLock(boolean on) {
        // Android 8.0 has a bug: on phones without navigation buttons on the screen, any app that shows over the lock
        // screen makes the System UI crash again and again. There, the volume key and the notification have to do.
        if (Build.VERSION.SDK_INT >= 27) setShowWhenLocked(on);
        else if (Build.VERSION.SDK_INT == 26) return;
        else if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED);
        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED);
    }

    // ---- Permissions ----

    void ask() {
        List<String> want = new ArrayList<>();
        want.add(Manifest.permission.RECORD_AUDIO);
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            want.add(Manifest.permission.POST_NOTIFICATIONS);
        }
        requestPermissions(want.toArray(new String[0]), 1);
    }

    @Override public void onRequestPermissionsResult(int code, String[] names, int[] results) {
        app.answered(app.allowed());
    }

    // ---- Keys ----

    /** With this screen in front, even over the lock screen, the volume key comes here first. */
    @Override public boolean dispatchKeyEvent(KeyEvent e) {
        VoiceService s = VoiceService.live;
        if (e.getKeyCode() == KeyEvent.KEYCODE_VOLUME_DOWN && s != null && !VoiceService.FREE.equals(s.mode)) {
            if (e.getRepeatCount() == 0) s.key("window", e.getAction() == KeyEvent.ACTION_DOWN);
            return true;
        }
        return super.dispatchKeyEvent(e);
    }

    @Override public void onBackPressed() {
        back();
    }

    private void back() {
        Runnable leave = () -> moveTaskToBack(true);
        if (app.page != null) app.page.back(leave); else leave.run();
    }

    // ---- Files, before Android 10 ----

    void create(String name, String type, byte[] data) {
        unsaved = data;
        startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(type).putExtra(Intent.EXTRA_TITLE, name), 2);
    }

    @Override protected void onActivityResult(int code, int result, Intent i) {
        Uri to = i == null ? null : i.getData();
        byte[] data = unsaved;
        unsaved = null;
        if (code != 2 || result != RESULT_OK || to == null || data == null) return;
        new Thread(() -> app.emit("saved", Bridge.write(app, to, data) ? "OK" : "")).start();
    }

    // ---- Without a usable WebView ----

    private void tooOld() {
        String text = "Please update \"Android System WebView\" in the Play Store. Nihonic needs a newer one.";
        for (String l : new String[]{App.language(), "en"}) {
            try (InputStream in = getAssets().open("www/lang/" + l + ".json")) {
                text = new JSONObject(new Scanner(in, "UTF-8").useDelimiter("\\A").next()).getString("oldWebView");
                break;
            } catch (Exception e) {
                // Not one of our languages.
            }
        }
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        int space = Math.round(24 * getResources().getDisplayMetrics().density);
        box.setPadding(space, space, space, space);
        TextView t = new TextView(this);
        t.setText(text);
        t.setTextSize(18);
        t.setTextColor(app.dark() ? Color.WHITE : Color.BLACK);
        box.addView(t);
        Button play = new Button(this);
        play.setText("Play Store");
        play.setOnClickListener(v -> Bridge.start(app, new Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=com.google.android.webview")),
                new Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/apps/details?id=com.google.android.webview"))));
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        p.topMargin = space;
        box.addView(play, p);
        root.addView(box);
    }
}
