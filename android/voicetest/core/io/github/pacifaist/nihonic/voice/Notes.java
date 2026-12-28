/*
 * Nihonic
 * Copyright (C) 2026 Manuel Herrador Muñoz
 * SPDX-License-Identifier: AGPL-3.0-only
 */
package io.github.pacifaist.nihonic.voice;

import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/** Reads the log of a test back and says what it means. One line per event: tab-separated name=value pairs. */
public final class Notes {

    public static final long GATE_MS = 10 * 60_000;
    /** A beat comes every 10 seconds. If Android puts us to sleep, they stop coming. */
    static final long GAP_MS = 25_000;

    public long length, lockedBest, longestGap;
    public int turns, peakMb, deafBeats, beats;
    public boolean ended;
    public String endedBy = "", title = "";
    public final Map<String, List<Long>> decode = new LinkedHashMap<>(), reply = new LinkedHashMap<>();
    /** Such as "method A press, screen off" and how often. */
    public final Map<String, Integer> keys = new LinkedHashMap<>();

    public static String line(Object... pairs) {
        StringBuilder s = new StringBuilder();
        for (int i = 0; i < pairs.length; i += 2) {
            if (i > 0) s.append('\t');
            s.append(pairs[i]).append('=').append(String.valueOf(pairs[i + 1]).replaceAll("[\\t\\n\\r]+", " "));
        }
        return s.toString();
    }

    public static Map<String, String> parse(String line) {
        Map<String, String> m = new LinkedHashMap<>();
        for (String p : line.split("\t")) {
            int eq = p.indexOf('=');
            if (eq > 0) m.put(p.substring(0, eq), p.substring(eq + 1));
        }
        return m;
    }

    /** Every session in the log, the newest one last. */
    public static List<Notes> all(List<String> lines) {
        List<Notes> all = new ArrayList<>();
        int from = -1;
        for (int i = 0; i <= lines.size(); i++) {
            if (i < lines.size() && !"start".equals(parse(lines.get(i)).get("k"))) continue;
            if (from >= 0) all.add(new Notes(lines.subList(from, i)));
            from = i;
        }
        return all;
    }

    /** Worth a place in the report: everything but beats that say that all is well, of which one a minute is enough. */
    public static List<String> brief(List<String> lines) {
        List<String> out = new ArrayList<>();
        int calm = 0;
        for (String l : lines) {
            Map<String, String> m = parse(l);
            boolean well = "beat".equals(m.get("k")) && num(m.get("heard")) >= 90 && num(m.get("zeros")) <= 98;
            if (!well || calm++ % 6 == 0) out.add(l);
        }
        return out;
    }

    private Notes(List<String> lines) {
        long first = -1, prev = -1, dark = -1;
        for (String l : lines) {
            Map<String, String> m = parse(l);
            String k = m.get("k");
            long t = num(m.get("t"));
            if (k == null || t < 0) continue;
            if (first < 0) first = t;
            length = t - first;
            boolean off = "off".equals(m.get("screen"));
            switch (k) {
                case "start":
                    title = m.get("mode") + ", " + m.get("model") + ", method " + m.get("method");
                    break;
                case "beat":
                    beats++;
                    if (prev >= 0) longestGap = Math.max(longestGap, t - prev);
                    boolean asleep = prev >= 0 && t - prev > GAP_MS;
                    prev = t;
                    // Under 90 % of the sound, or almost nothing but zeros: the microphone was off.
                    boolean deaf = num(m.get("heard")) < 90 || num(m.get("zeros")) > 98;
                    if (deaf) deafBeats++;
                    peakMb = Math.max(peakMb, (int) num(m.get("mb")));
                    if (!off || deaf || asleep) dark = off && !deaf ? t : -1;
                    else if (dark < 0) dark = t;
                    if (dark >= 0) lockedBest = Math.max(lockedBest, t - dark);
                    break;
                case "turn":
                    turns++;
                    put(decode, m.get("model"), num(m.get("decode")));
                    break;
                case "voice":
                    put(reply, m.get("model"), num(m.get("after")));
                    break;
                case "key":
                    String name = m.get("from") + " " + m.get("what") + ", screen " + m.get("screen");
                    Integer n = keys.get(name);
                    keys.put(name, n == null ? 1 : n + 1);
                    break;
                case "stop":
                    ended = true;
                    endedBy = String.valueOf(m.get("why"));
                    break;
                default:
            }
        }
    }

    public boolean passed() {
        return lockedBest >= GATE_MS;
    }

    public boolean key(String from, String what, String screen) {
        return keys.containsKey(from + " " + what + ", screen " + screen);
    }

    public static long median(List<Long> v) {
        if (v == null || v.isEmpty()) return -1;
        List<Long> s = new ArrayList<>(v);
        Collections.sort(s);
        return s.get(s.size() / 2);
    }

    public static String clock(long ms) {
        return String.format(Locale.ROOT, "%d:%02d", ms / 60_000, ms / 1000 % 60);
    }

    public String text(boolean running) {
        StringBuilder s = new StringBuilder();
        s.append("== ").append(title).append("\nScreen off and still hearing: ").append(clock(lockedBest)).append(passed() ? "  PASS\n" : "  (goal 10:00)\n");
        s.append("Session: ").append(clock(length)).append(", ");
        s.append(running ? "still running" : ended ? "stopped by " + endedBy : "ENDED BY ANDROID, no goodbye").append('\n');
        s.append("Longest gap between beats: ").append(longestGap / 1000).append(" s\n");
        s.append("Beats without sound: ").append(deafBeats).append(" of ").append(beats).append('\n');
        s.append("Peak memory: ").append(peakMb).append(" MB\n");
        s.append("Sentences: ").append(turns).append('\n');
        for (Map.Entry<String, List<Long>> e : decode.entrySet()) {
            s.append("  ").append(e.getKey()).append(": ").append(e.getValue().size()).append(", written in ")
                    .append(median(e.getValue())).append(" ms, voice after ").append(median(reply.get(e.getKey()))).append(" ms (median)\n");
        }
        s.append("Keys:").append(keys.isEmpty() ? " none seen" : "").append('\n');
        for (Map.Entry<String, Integer> e : keys.entrySet()) s.append("  ").append(e.getKey()).append(": ").append(e.getValue()).append('\n');
        return s.toString();
    }

    private static void put(Map<String, List<Long>> m, String k, long v) {
        List<Long> l = m.get(k);
        if (l == null) m.put(k, l = new ArrayList<>());
        l.add(v);
    }

    private static long num(String s) {
        try {
            return s == null ? -1 : (long) Double.parseDouble(s);
        } catch (NumberFormatException e) {
            return -1;
        }
    }
}
