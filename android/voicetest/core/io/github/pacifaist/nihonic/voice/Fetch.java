/*
 * Nihonic
 * Copyright (C) 2026 Manuel Herrador Muñoz
 * SPDX-License-Identifier: AGPL-3.0-only
 */
package io.github.pacifaist.nihonic.voice;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;

/** Downloads one big file. It goes on where it stopped, and the file only gets its name once its checksum is right. */
public final class Fetch {

    public interface Progress { void at(long bytes); }

    /** How long to wait after a broken connection. Shorter in the tests. */
    static long pause = 2000;

    public static void get(File to, long size, String sha256, Progress p, String... urls) throws IOException {
        File dir = to.getParentFile(), part = new File(to.getPath() + ".part");
        if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("Can't create " + dir);
        if (dir.getUsableSpace() < size - part.length() + 20_000_000) throw new IOException("Not enough free storage");
        IOException last = null;
        for (int failed = 0, damaged = 0; failed < 3 * urls.length && damaged < urls.length; ) {
            long before = part.length();
            try {
                if (before < size) load(part, size, p, urls[failed % urls.length]);
                if (part.length() == size) {
                    if (!sha256.equals(sum(part))) throw new IOException("The file arrived damaged");
                    if (!part.renameTo(to)) throw new IOException("Can't write to " + to);
                    return;
                }
                last = new IOException("The connection was cut");
            } catch (IOException e) {
                last = e;
            }
            // Part of a file is of use, whatever broke the connection. A whole one with a wrong checksum is not.
            if (part.length() >= size) {
                damaged++;
                if (!part.delete()) throw last;
            }
            // Only attempts that bring nothing new count, so that a bad connection gets there in the end.
            if (part.length() <= before) failed++;
            try {
                Thread.sleep(pause);
            } catch (InterruptedException e) {
                throw new IOException("Stopped");
            }
        }
        throw last;
    }

    private static void load(File part, long size, Progress p, String url) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        try {
            c.setConnectTimeout(20_000);
            c.setReadTimeout(30_000);
            c.setRequestProperty("Accept-Encoding", "identity");
            long have = part.length();
            if (have > 0) c.setRequestProperty("Range", "bytes=" + have + "-");
            int code = c.getResponseCode();
            boolean goesOn = code == 206 && ("" + c.getHeaderField("Content-Range")).startsWith("bytes " + have + "-");
            if (code != 200 && !goesOn) throw new IOException("The server answered " + code);
            if (!goesOn) have = 0;
            try (InputStream in = c.getInputStream(); OutputStream out = new FileOutputStream(part, goesOn)) {
                byte[] b = new byte[1 << 16];
                for (int n; have < size && (n = in.read(b, 0, (int) Math.min(b.length, size - have))) > 0; ) {
                    out.write(b, 0, n);
                    have += n;
                    p.at(have);
                }
            }
        } finally {
            c.disconnect();
        }
    }

    static String sum(File f) throws IOException {
        try (InputStream in = new FileInputStream(f)) {
            MessageDigest d = MessageDigest.getInstance("SHA-256");
            byte[] b = new byte[1 << 16];
            for (int n; (n = in.read(b)) > 0; ) d.update(b, 0, n);
            StringBuilder s = new StringBuilder();
            for (byte x : d.digest()) s.append(Character.forDigit(x >> 4 & 15, 16)).append(Character.forDigit(x & 15, 16));
            return s.toString();
        } catch (NoSuchAlgorithmException e) {
            throw new IOException(e);
        }
    }

    private Fetch() {}
}
