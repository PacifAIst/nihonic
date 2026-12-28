/*
 * Nihonic
 * Copyright (C) 2026 Manuel Herrador Muñoz
 * SPDX-License-Identifier: AGPL-3.0-only
 */
package io.github.pacifaist.nihonic.voice;

import android.app.ActivityManager;
import android.app.ApplicationExitInfo;
import android.content.Context;
import android.os.Build;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;

/** The log of the test. Every line is on disk at once, because the interesting case is that Android kills us. */
final class Journal {

    private static final long LONGEST = 400_000;

    private static File file(Context c) {
        return new File(c.getFilesDir(), "test.log");
    }

    static synchronized void add(Context c, Object... pairs) {
        Object[] all = new Object[pairs.length + 2];
        all[0] = "t";
        all[1] = System.currentTimeMillis();
        System.arraycopy(pairs, 0, all, 2, pairs.length);
        File f = file(c);
        if (f.length() > LONGEST) f.delete();
        try (FileOutputStream out = new FileOutputStream(f, true)) {
            out.write((Notes.line(all) + "\n").getBytes(StandardCharsets.UTF_8));
        } catch (IOException ignored) {
            // A full disk must not end the conversation.
        }
    }

    static synchronized List<String> read(Context c) {
        List<String> lines = new ArrayList<>();
        try (BufferedReader r = new BufferedReader(new InputStreamReader(new FileInputStream(file(c)), StandardCharsets.UTF_8))) {
            for (String l; (l = r.readLine()) != null; ) lines.add(l);
        } catch (IOException ignored) {
            // No test yet.
        }
        return lines;
    }

    static String report(Context c) {
        ActivityManager am = (ActivityManager) c.getSystemService(Context.ACTIVITY_SERVICE);
        ActivityManager.MemoryInfo mem = new ActivityManager.MemoryInfo();
        am.getMemoryInfo(mem);
        List<String> lines = read(c);
        StringBuilder s = new StringBuilder("NIHONIC VOICE TEST ").append(VoiceService.VERSION).append('\n');
        s.append(Build.MANUFACTURER).append(' ').append(Build.MODEL).append(", Android ").append(Build.VERSION.RELEASE)
                .append(" (").append(Build.VERSION.SDK_INT).append("), ").append(java.util.Arrays.toString(Build.SUPPORTED_ABIS)).append(", ")
                .append(mem.totalMem / 1_000_000).append(" MB of RAM\n\n");
        List<Notes> all = Notes.all(lines);
        for (int i = Math.max(0, all.size() - 8); i < all.size(); i++) {
            s.append(all.get(i).text(i == all.size() - 1 && VoiceService.live != null)).append('\n');
        }
        if (Build.VERSION.SDK_INT >= 30) {
            for (ApplicationExitInfo e : am.getHistoricalProcessExitReasons(null, 0, 3)) {
                s.append("Process ended ").append(clock(e.getTimestamp())).append(": reason ").append(e.getReason())
                        .append(", importance ").append(e.getImportance()).append(", ").append(e.getPss() / 1024).append(" MB, ")
                        .append(e.getDescription()).append('\n');
            }
        }
        s.append("\nLOG\n");
        lines = Notes.brief(lines);
        for (String l : lines.subList(Math.max(0, lines.size() - 200), lines.size())) {
            String t = Notes.parse(l).get("t");
            s.append(t == null ? l : clock(Long.parseLong(t)) + l.substring(l.indexOf('\t') < 0 ? l.length() : l.indexOf('\t'))).append('\n');
        }
        return s.toString().replace('\t', ' ');
    }

    private static String clock(long t) {
        return new SimpleDateFormat("HH:mm:ss", Locale.ROOT).format(new Date(t));
    }
}
