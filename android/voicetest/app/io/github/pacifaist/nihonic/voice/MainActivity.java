/*
 * Nihonic
 * Copyright (C) 2026 Manuel Herrador Muñoz
 * SPDX-License-Identifier: AGPL-3.0-only
 */
package io.github.pacifaist.nihonic.voice;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.speech.tts.TextToSpeech;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import java.util.ArrayList;
import java.util.List;

/** One screen: start, watch, share what happened. Black on white, nothing else. */
public final class MainActivity extends Activity {

    private static final String DONATE = "https://whydonate.com/fundraising/support-100-free-open-source-github-repositories";

    private final Handler ui = new Handler(Looper.getMainLooper());
    private SharedPreferences prefs;
    private LinearLayout page;
    private TextView state, facts, heard, start, talk, getVoice, tries, selfTest;
    private final List<View> choices = new ArrayList<>();
    private long notesAt;
    private List<Notes> notes;
    private boolean overLock;
    private android.widget.ProgressBar sound;
    private Runnable watch;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        prefs = getSharedPreferences("test", MODE_PRIVATE);

        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(Color.WHITE);
        scroll.setFillViewport(true);
        scroll.setClipToPadding(false);
        page = new LinearLayout(this);
        page.setOrientation(LinearLayout.VERTICAL);
        page.setPadding(dp(20), dp(20), dp(20), dp(32));
        scroll.addView(page);
        scroll.setOnApplyWindowInsetsListener((v, in) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets i = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                v.setPadding(i.left, i.top, i.right, i.bottom);
            }
            return in;
        });
        setContentView(scroll);

        android.widget.ImageView logo = new android.widget.ImageView(this);
        logo.setImageResource(R.drawable.logo);
        logo.setAdjustViewBounds(true);
        logo.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(dp(72), dp(72));
        page.addView(logo, lp);
        TextView name = text("Nihonic", 30, true);
        ((LinearLayout.LayoutParams) name.getLayoutParams()).topMargin = dp(6);
        if (!Models.has(this, Speech.ACCURATE)) {
            check();
            return;
        }
        text("Voice test " + VoiceService.VERSION + ". Your voice never leaves this phone.", 15, false);
        if (!Models.complete(this)) {
            download();
            return;
        }

        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(dp(16), dp(14), dp(16), dp(16));
        box.setBackground(shape(Color.WHITE));
        add(box, 18);
        state = in(box, 24, true);
        state.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        sound = new android.widget.ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        sound.setMax(100);
        sound.setProgressTintList(android.content.res.ColorStateList.valueOf(Color.BLACK));
        sound.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        box.addView(sound, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        facts = in(box, 15, false);
        heard = in(box, 22, false);
        heard.setTextLocale(java.util.Locale.JAPAN);
        heard.setTextIsSelectable(true);

        start = button("", true, v -> toggle());
        talk = button("", false, null);
        talk.setMinHeight(dp(88));
        talk.setOnTouchListener((v, e) -> {
            VoiceService s = VoiceService.live;
            if (s == null) return false;
            if (e.getAction() == MotionEvent.ACTION_DOWN) {
                v.getParent().requestDisallowInterceptTouchEvent(true);
                s.key("screen button", true);
            } else if (e.getAction() == MotionEvent.ACTION_UP || e.getAction() == MotionEvent.ACTION_CANCEL) {
                s.key("screen button", false);
            }
            return true;
        });
        getVoice = button("Download the Japanese voice", false, v -> open(new Intent(TextToSpeech.Engine.ACTION_INSTALL_TTS_DATA)));

        choice("How to talk", VoiceService.MODE, new String[]{VoiceService.FREE, VoiceService.TAP, VoiceService.HOLD},
                new String[]{"Hands-free", "Tap", "Hold"});
        if (Models.has(this, Speech.SMALL)) {
            choice("Recognizer", VoiceService.MODEL, new String[]{Speech.ACCURATE, Speech.SMALL}, new String[]{"Accurate", "Small"});
        } else {
            prefs.edit().remove(VoiceService.MODEL).apply();
        }

        selfTest = button("Self-test, without the microphone", false, v -> {
            v.setEnabled(false);
            selfTest.setText("Testing\u2026");
            new Thread(() -> {
                String result = SelfTest.run(this);
                ui.post(() -> {
                    selfTest.setText(result);
                    selfTest.setEnabled(true);
                });
            }, "self-test").start();
        });
        choices.add(selfTest);
        text("What to try", 20, true);
        tries = text("", 16, false);
        button("Share the report", true, v -> share());
        text("It contains the sentences that the app heard. Read it before you send it.", 14, false);
        button("♥  Donate", false, v -> open(new Intent(Intent.ACTION_VIEW, Uri.parse(DONATE))));
    }

    @Override protected void onResume() {
        super.onResume();
        if (watch != null) ui.post(watch);
        if (state == null) return;
        notesAt = 0;
        refresh();
    }

    @Override protected void onPause() {
        ui.removeCallbacksAndMessages(null);
        super.onPause();
    }

    /** The first time only. Afterwards the app no longer needs the internet. */
    private void download() {
        text("One download and it's ready", 24, true);
        TextView info = text("", 18, false);
        info.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        android.widget.ProgressBar bar = new android.widget.ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        bar.setMax(1000);
        bar.setProgressTintList(android.content.res.ColorStateList.valueOf(Color.BLACK));
        add(bar, 14);
        TextView go = button("Download", true, v -> Models.download(getApplicationContext()));
        button("♥  Donate", false, v -> open(new Intent(Intent.ACTION_VIEW, Uri.parse(DONATE))));
        watch = () -> {
            boolean on = Models.loading;
            if (!on && Models.complete(this)) {
                recreate();
                return;
            }
            int tenth = (int) (Models.loaded * 10 / Models.BIG) * 10;
            set(info, on ? tenth < 100 ? "Downloading. Keep this screen open." : "Checking the file\u2026"
                    : !Models.problem.isEmpty() ? "It stopped: " + Models.problem + ". Press again and it goes on from there."
                    : "The part that understands Japanese: 155 MB, better over Wi-Fi. Only this once. Then it works without internet.");
            bar.setProgress((int) (Models.loaded * 1000 / Models.BIG));
            bar.setVisibility(on || Models.loaded > 0 ? View.VISIBLE : View.GONE);
            go.setVisibility(on ? View.GONE : View.VISIBLE);
            int awake = android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON;
            if (on) getWindow().addFlags(awake); else getWindow().clearFlags(awake);
            ui.postDelayed(watch, 300);
        };
    }

    /** The tiny build has no recognizer. It only shows what the big one needs to know. */
    private void check() {
        text("This small check works on your phone. Please send me these lines:", 18, false);
        android.app.ActivityManager.MemoryInfo m = new android.app.ActivityManager.MemoryInfo();
        ((android.app.ActivityManager) getSystemService(ACTIVITY_SERVICE)).getMemoryInfo(m);
        TextView t = text(Build.MANUFACTURER + " " + Build.MODEL + "\nAndroid " + Build.VERSION.RELEASE + " (" + Build.VERSION.SDK_INT + ")\nProcessor: "
                + android.text.TextUtils.join(", ", Build.SUPPORTED_ABIS) + "\nMemory: " + m.totalMem / 1_000_000 + " MB\nFree storage: "
                + getFilesDir().getUsableSpace() / 1_000_000 + " MB", 20, true);
        t.setTextIsSelectable(true);
        button("♥  Donate", false, v -> open(new Intent(Intent.ACTION_VIEW, Uri.parse(DONATE))));
    }

    private void toggle() {
        if (VoiceService.live != null) {
            startService(new Intent(this, VoiceService.class).setAction(VoiceService.STOP));
            return;
        }
        List<String> ask = new ArrayList<>();
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) ask.add(Manifest.permission.RECORD_AUDIO);
        if (Build.VERSION.SDK_INT >= 33 && !prefs.getBoolean("asked", false)
                && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            ask.add(Manifest.permission.POST_NOTIFICATIONS);
        }
        if (!ask.isEmpty()) {
            requestPermissions(ask.toArray(new String[0]), 1);
            return;
        }
        VoiceService.lastText = "";
        Intent i = VoiceService.intent(this, pref(VoiceService.MODE), pref(VoiceService.MODEL));
        if (Build.VERSION.SDK_INT >= 26) startForegroundService(i); else startService(i);
    }

    @Override public void onRequestPermissionsResult(int code, String[] names, int[] results) {
        // Without the notification it still works. Without the microphone it can't.
        prefs.edit().putBoolean("asked", true).apply();
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) toggle();
        else Toast.makeText(this, "Nihonic needs the microphone. Allow it in Settings > Apps > Kaiwa.", Toast.LENGTH_LONG).show();
    }

    /** With this screen in front, even over the lock screen, the volume key comes here first. */
    @Override public boolean dispatchKeyEvent(KeyEvent e) {
        VoiceService s = VoiceService.live;
        if (e.getKeyCode() == KeyEvent.KEYCODE_VOLUME_DOWN && s != null && s.usesKeys()) {
            if (e.getRepeatCount() == 0) s.key("window", e.getAction() == KeyEvent.ACTION_DOWN);
            return true;
        }
        return super.dispatchKeyEvent(e);
    }

    private void refresh() {
        VoiceService s = VoiceService.live;
        boolean on = s != null;
        boolean keys = on && s.usesKeys();
        if (overLock != on) {
            overLock = on;
            // Android 8.0 has a bug: on phones without navigation buttons on the screen, any app that shows over the lock
            // screen makes the System UI crash again and again. There, the volume key and the notification have to do.
            int flag = android.view.WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED;
            if (Build.VERSION.SDK_INT >= 27) setShowWhenLocked(on);
            else if (Build.VERSION.SDK_INT == 26) { }
            else if (on) getWindow().addFlags(flag);
            else getWindow().clearFlags(flag);
        }
        if (SystemClock.elapsedRealtime() - notesAt > 5000) {
            notesAt = SystemClock.elapsedRealtime();
            notes = Notes.all(Journal.read(this));
            set(tries, tries());
        }
        if (!on) set(state, VoiceService.problem.isEmpty() ? "Off" : "Something went wrong");
        else if (s.micSilenced) set(state, "Android muted the microphone");
        else switch (s.state) {
            case LOADING: set(state, "Loading…"); break;
            case HEARING: set(state, keys ? "Recording…" : "I hear you…"); break;
            case WRITING: set(state, "Writing it down…"); break;
            case SPEAKING: set(state, "Speaking…"); break;
            default: set(state, keys ? (VoiceService.HOLD.equals(s.mode) ? "Hold the key and talk" : "Press the key and talk") : "Listening. Say something in Japanese.");
        }
        set(facts, !on ? VoiceService.problem.isEmpty() ? "Choose below, then start. The first start takes a little longer." : VoiceService.problem
                : (!keys && s.silence() > 8 ? "No voice yet. Speak a little louder or closer.\n" : "")
                + Notes.clock(SystemClock.elapsedRealtime() - s.startedAt) + (s.memoryMb > 0 ? "  ·  " + s.memoryMb + " MB" : "")
                + (VoiceService.voiceInfo.isEmpty() ? "" : "\nVoice: " + VoiceService.voiceInfo));
        sound.setVisibility(on ? View.VISIBLE : View.GONE);
        if (on) sound.setProgress(Math.round(s.level() * 100));
        set(heard, VoiceService.lastText);
        heard.setVisibility(VoiceService.lastText.isEmpty() ? View.GONE : View.VISIBLE);
        set(start, on ? "Stop" : "Start");
        talk.setVisibility(keys ? View.VISIBLE : View.GONE);
        if (keys) set(talk, VoiceService.HOLD.equals(s.mode) ? "Hold to talk\nor hold volume down" : "Tap to talk\nor press volume down");
        getVoice.setVisibility(on && VoiceService.voiceMissing ? View.VISIBLE : View.GONE);
        for (View c : choices) {
            c.setAlpha(on ? 0.45f : 1);
            c.setEnabled(!on);
        }
        ui.postDelayed(this::refresh, on ? 120 : 300);
    }

    private String tries() {
        boolean spoke = false, pressed = false, passed = false;
        long best = 0;
        for (Notes n : notes) {
            spoke |= n.turns > 0;
            passed |= n.passed();
            best = Math.max(best, n.lockedBest);
            pressed |= n.key("method A", "press", "off") || n.key("method B", "press", "off");
        }
        return tick(spoke) + "Hands-free: say a sentence. The app says it back.\n\n"
                + tick(passed) + "Lock the phone for 10 minutes and talk to it now and then. Best so far: " + Notes.clock(best) + ".\n\n"
                + tick(pressed) + "Choose Hold and start. Lock the phone, then hold volume down and talk. If it doesn't stop when you let go, press once more.";
    }

    private static String tick(boolean done) {
        return done ? "☑  " : "☐  ";
    }

    private void share() {
        Intent i = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_SUBJECT, "Nihonic voice test")
                .putExtra(Intent.EXTRA_TEXT, Journal.report(this));
        open(Intent.createChooser(i, "Share the report"));
    }

    private void open(Intent i) {
        try {
            startActivity(i);
        } catch (ActivityNotFoundException e) {
            Toast.makeText(this, "No app on this phone can open that.", Toast.LENGTH_LONG).show();
        }
    }

    // ---- Building blocks ----

    private String pref(String key) {
        return prefs.getString(key, key.equals(VoiceService.MODE) ? VoiceService.FREE : Speech.ACCURATE);
    }

    private void choice(String title, String key, String[] values, String[] names) {
        text(title, 16, true);
        LinearLayout row = new LinearLayout(this);
        TextView[] cells = new TextView[values.length];
        Runnable paint = () -> {
            for (int i = 0; i < cells.length; i++) {
                boolean mine = values[i].equals(pref(key));
                cells[i].setSelected(mine);
                cells[i].setTextColor(mine ? Color.WHITE : Color.BLACK);
                cells[i].setBackground(shape(mine ? Color.BLACK : Color.WHITE));
            }
        };
        for (int i = 0; i < values.length; i++) {
            String value = values[i];
            TextView t = cells[i] = new TextView(this);
            t.setText(names[i]);
            t.setTextSize(16);
            t.setGravity(Gravity.CENTER);
            t.setMinHeight(dp(48));
            t.setPadding(dp(6), dp(6), dp(6), dp(6));
            t.setFocusable(true);
            t.setOnClickListener(v -> {
                prefs.edit().putString(key, value).apply();
                paint.run();
            });
            LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1);
            // Neighbours share a border.
            if (i > 0) p.setMarginStart(-dp(2));
            row.addView(t, p);
            choices.add(t);
        }
        paint.run();
        add(row, 6);
    }

    private TextView button(String label, boolean solid, View.OnClickListener onClick) {
        TextView t = new TextView(this);
        t.setText(label);
        t.setTextSize(18);
        t.setTypeface(Typeface.DEFAULT_BOLD);
        t.setGravity(Gravity.CENTER);
        t.setMinHeight(dp(56));
        t.setPadding(dp(12), dp(8), dp(12), dp(8));
        t.setTextColor(solid ? Color.WHITE : Color.BLACK);
        t.setBackground(shape(solid ? Color.BLACK : Color.WHITE));
        t.setFocusable(true);
        t.setOnClickListener(onClick);
        add(t, 14);
        return t;
    }

    private TextView text(String s, int size, boolean bold) {
        TextView t = new TextView(this);
        style(t, size, bold);
        t.setText(s);
        add(t, bold ? 20 : 6);
        return t;
    }

    private TextView in(LinearLayout box, int size, boolean bold) {
        TextView t = new TextView(this);
        style(t, size, bold);
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        p.topMargin = box.getChildCount() == 0 ? 0 : dp(6);
        box.addView(t, p);
        return t;
    }

    private void style(TextView t, int size, boolean bold) {
        t.setTextSize(size);
        t.setTextColor(Color.BLACK);
        t.setLineSpacing(0, 1.15f);
        if (bold) t.setTypeface(Typeface.DEFAULT_BOLD);
    }

    private void add(View v, int above) {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        p.topMargin = dp(above);
        page.addView(v, p);
    }

    /** Setting the same text again would make screen readers repeat it. */
    private static void set(TextView t, String s) {
        if (!s.contentEquals(t.getText())) t.setText(s);
    }

    private GradientDrawable shape(int fill) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(fill);
        d.setStroke(dp(2), Color.BLACK);
        d.setCornerRadius(dp(4));
        return d;
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }
}
