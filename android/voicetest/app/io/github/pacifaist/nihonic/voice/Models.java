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

/** The models come inside the APK, but the engine needs them as ordinary files. */
final class Models {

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
