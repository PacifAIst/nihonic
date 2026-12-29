/*
 * Nihonic
 * Copyright (C) 2026 Manuel Herrador Muñoz
 * SPDX-License-Identifier: AGPL-3.0-only
 */
package io.github.pacifaist.nihonic.voice;

import android.content.Context;
import android.content.res.AssetManager;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * The small models come inside the APK, but the engine needs them as ordinary files. The big one is downloaded once, so
 * that the app itself stays small enough for any phone to install.
 */
final class Models {

    static final long BIG = 154_670_139;
    private static final String SUM = "2c7bd08a8a99f9ddd0d9e458456577b1f6279214e51426f114f9eced44c54e1d";
    private static final String[] FROM = {
            "https://huggingface.co/reazon-research/reazonspeech-k2-v2/resolve/main/encoder-epoch-99-avg-1.int8.onnx",
            "https://huggingface.co/csukuangfj/reazonspeech-k2-v2/resolve/main/encoder-epoch-99-avg-1.int8.onnx",
    };

    /** The download goes on when the screen turns or is left, so its state lives here. */
    static volatile boolean loading;
    static volatile long loaded;
    static volatile String problem = "";

    private static File big(Context c) {
        return new File(dir(c), Speech.ACCURATE + "/encoder.onnx");
    }

    static boolean complete(Context c) {
        return big(c).length() == BIG;
    }

    static synchronized void download(Context c) {
        if (loading || complete(c)) return;
        loading = true;
        problem = "";
        loaded = new File(big(c).getPath() + ".part").length();
        new Thread(() -> {
            try {
                Fetch.get(big(c), BIG, SUM, n -> loaded = n, FROM);
            } catch (IOException | RuntimeException e) {
                problem = e.getMessage() == null ? e.toString() : e.getMessage();
                Journal.add(c, "k", "download", "what", e);
            }
            loading = false;
        }, "download").start();
    }

    static File dir(Context c) {
        return new File(c.getNoBackupFilesDir(), "models");
    }

    static boolean has(Context c, String which) {
        try {
            String[] inside = c.getAssets().list("models/" + which);
            return inside != null && inside.length > 0;
        } catch (IOException e) {
            return false;
        }
    }

    /** Unpacks what is missing. Takes a few seconds, once. One at a time, for whoever starts twice. */
    static synchronized void unpack(Context c, String which) throws IOException {
        if (Speech.ACCURATE.equals(which) && !complete(c)) throw new IOException("Open Nihonic and finish the download first");
        File ready = new File(dir(c), which + "." + VoiceService.VERSION);
        if (ready.exists()) return;
        AssetManager am = c.getAssets();
        copy(am, "models/vad.onnx", new File(dir(c), "vad.onnx"));
        copy(am, "models/sample.wav", new File(dir(c), "sample.wav"));
        tree(am, "models/" + which, new File(dir(c), which));
        if (!ready.createNewFile()) throw new IOException("Can't write to " + ready);
    }

    private static void tree(AssetManager am, String from, File to) throws IOException {
        String[] inside = am.list(from);
        if (inside == null || inside.length == 0) {
            copy(am, from, to);
            return;
        }
        for (String name : inside) tree(am, from + "/" + name, new File(to, name));
    }

    private static void copy(AssetManager am, String from, File to) throws IOException {
        File parent = to.getParentFile();
        if (parent != null && !parent.isDirectory() && !parent.mkdirs()) throw new IOException("Can't create " + parent);
        try (InputStream in = am.open(from); OutputStream out = new FileOutputStream(to)) {
            byte[] b = new byte[1 << 16];
            for (int n; (n = in.read(b)) > 0; ) out.write(b, 0, n);
        }
    }
}
