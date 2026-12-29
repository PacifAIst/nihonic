/*
 * Nihonic
 * Copyright (C) 2026 Manuel Herrador Muñoz
 * SPDX-License-Identifier: AGPL-3.0-only
 */
package io.github.pacifaist.nihonic.check;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.TreeSet;

/** Hands an APK straight to Android, without the phone's own installer, and shows what Android says about it. */
public final class Main extends Activity {

    private static final String APP = "io.github.pacifaist.nihonic.voicetest";
    private static final String DONATE = "https://whydonate.com/fundraising/support-100-free-open-source-github-repositories";

    static Main live;

    private LinearLayout page;
    private TextView state, go, open;

    /** What happened last stays, also if Android ends the app in between. */
    static void say(Context c, String what) {
        c.getSharedPreferences("last", MODE_PRIVATE).edit().putString("said", what).apply();
        Main m = live;
        if (m != null) m.runOnUiThread(m::refresh);
    }

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(Color.WHITE);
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

        ImageView logo = new ImageView(this);
        logo.setImageResource(R.drawable.logo);
        logo.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        page.addView(logo, new LinearLayout.LayoutParams(dp(72), dp(72)));
        text("Nihonic installer", 28, true);
        state = text("", 18, false);
        state.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        state.setTextIsSelectable(true);
        go = button("", true, v -> next());
        open = button("Open Nihonic", true, v -> start(getPackageManager().getLaunchIntentForPackage(APP)));
        button("Share this", false, v -> start(Intent.createChooser(new Intent(Intent.ACTION_SEND).setType("text/plain")
                .putExtra(Intent.EXTRA_TEXT, state.getText() + "\n\n" + phone()), "Share")));
        button("\u2665  Donate", false, v -> start(new Intent(Intent.ACTION_VIEW, Uri.parse(DONATE))));
        text(phone(), 14, false).setTextIsSelectable(true);
    }

    @Override protected void onResume() {
        super.onResume();
        live = this;
        refresh();
    }

    @Override protected void onDestroy() {
        if (live == this) live = null;
        super.onDestroy();
    }

    private boolean allowed() {
        return Build.VERSION.SDK_INT < 26 || getPackageManager().canRequestPackageInstalls();
    }

    private void refresh() {
        boolean there = version(APP) != null;
        String said = getSharedPreferences("last", MODE_PRIVATE).getString("said", "");
        state.setText(!said.isEmpty() ? said : allowed() ? "Choose the file nihonic-voicetest.apk." : "First, allow this app to install Nihonic. Then come back here.");
        go.setText(allowed() ? "Choose the APK" : "Allow");
        open.setVisibility(there ? View.VISIBLE : View.GONE);
    }

    private void next() {
        if (!allowed()) {
            start(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getPackageName())));
            return;
        }
        try {
            startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"), 1);
        } catch (ActivityNotFoundException e) {
            say(this, "This phone has no file picker.");
        }
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        if (result != RESULT_OK || data == null || data.getData() == null) return;
        Uri from = data.getData();
        say(this, "Reading the file\u2026");
        new Thread(() -> {
            try {
                install(from);
            } catch (IOException | RuntimeException e) {
                say(this, "It stopped before Android could decide.\n\nReason: " + e);
            }
        }, "install").start();
    }

    @SuppressWarnings("deprecation")
    private void install(Uri from) throws IOException {
        File f = new File(getCacheDir(), "app.apk");
        try (InputStream in = getContentResolver().openInputStream(from); OutputStream out = new FileOutputStream(f)) {
            if (in == null) throw new IOException("Can't open the file");
            copy(in, out);
        }
        android.content.pm.PackageInfo p = getPackageManager().getPackageArchiveInfo(f.getPath(), 0);
        if (p == null) {
            say(this, "This is not a complete APK (" + f.length() + " bytes). Download it again.");
            return;
        }
        say(this, "Handing " + p.packageName + " " + p.versionName + " (" + f.length() + " bytes) to Android\u2026");
        PackageInstaller installer = getPackageManager().getPackageInstaller();
        for (PackageInstaller.SessionInfo old : installer.getMySessions()) {
            try {
                installer.abandonSession(old.getSessionId());
            } catch (SecurityException e) {
                // Already gone.
            }
        }
        PackageInstaller.SessionParams how = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        how.setSize(f.length());
        int id = installer.createSession(how);
        try (PackageInstaller.Session s = installer.openSession(id)) {
            try (InputStream in = new FileInputStream(f); OutputStream out = s.openWrite("base.apk", 0, f.length())) {
                copy(in, out);
                s.fsync(out);
            }
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
            s.commit(PendingIntent.getBroadcast(this, id, new Intent(this, Answer.class), flags).getIntentSender());
        }
        if (!f.delete()) f.deleteOnExit();
    }

    private static void copy(InputStream in, OutputStream out) throws IOException {
        byte[] b = new byte[1 << 16];
        for (int n; (n = in.read(b)) > 0; ) out.write(b, 0, n);
    }

    private String version(String app) {
        try {
            return getPackageManager().getPackageInfo(app, 0).versionName;
        } catch (PackageManager.NameNotFoundException e) {
            return null;
        }
    }

    /** What could explain a refusal. Nothing of this leaves the phone unless you share it. */
    private String phone() {
        TreeSet<String> openers = new TreeSet<>();
        for (ResolveInfo r : getPackageManager().queryIntentActivities(new Intent(Intent.ACTION_VIEW)
                .setDataAndType(Uri.parse("content://x/app.apk"), "application/vnd.android.package-archive"), PackageManager.MATCH_ALL)) {
            openers.add(r.activityInfo.packageName);
        }
        boolean keeps = Settings.Global.getInt(getContentResolver(), Settings.Global.ALWAYS_FINISH_ACTIVITIES, 0) == 0;
        String voice = version(APP), old = version("io.github.pacifaist.nihonic.voice");
        return Build.MANUFACTURER + " " + Build.MODEL + ", Android " + Build.VERSION.RELEASE + ", build " + Build.DISPLAY
                + "\nProcessor: " + android.text.TextUtils.join(", ", Build.SUPPORTED_ABIS)
                + "\nFree storage: " + getCacheDir().getUsableSpace() / 1_000_000 + " MB"
                + "\nOpens APK files: " + (openers.isEmpty() ? "nothing" : android.text.TextUtils.join(", ", openers))
                + "\n\"Don't keep activities\": " + (keeps ? "off" : "ON")
                + "\nNihonic: " + (voice == null ? "not installed" : voice) + (old == null ? "" : ", old test " + old);
    }

    private void start(Intent i) {
        try {
            if (i != null) startActivity(i);
        } catch (ActivityNotFoundException e) {
            Toast.makeText(this, "No app on this phone can open that.", Toast.LENGTH_LONG).show();
        }
    }

    private TextView text(String s, int size, boolean bold) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextSize(size);
        t.setTextColor(Color.BLACK);
        t.setLineSpacing(0, 1.15f);
        if (bold) t.setTypeface(Typeface.DEFAULT_BOLD);
        add(t, 12);
        return t;
    }

    private TextView button(String label, boolean solid, View.OnClickListener l) {
        TextView t = new TextView(this);
        t.setText(label);
        t.setTextSize(18);
        t.setTypeface(Typeface.DEFAULT_BOLD);
        t.setGravity(Gravity.CENTER);
        t.setMinHeight(dp(56));
        t.setPadding(dp(12), dp(8), dp(12), dp(8));
        t.setTextColor(solid ? Color.WHITE : Color.BLACK);
        GradientDrawable d = new GradientDrawable();
        d.setColor(solid ? Color.BLACK : Color.WHITE);
        d.setStroke(dp(2), Color.BLACK);
        d.setCornerRadius(dp(4));
        t.setBackground(d);
        t.setFocusable(true);
        t.setOnClickListener(l);
        add(t, 14);
        return t;
    }

    private void add(View v, int above) {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        p.topMargin = dp(above);
        page.addView(v, p);
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }
}
