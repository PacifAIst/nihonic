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

    /** Unpacks what is missing or has another size. Takes a second or two, once. */
    static void unpack(Context c) throws IOException {
        AssetManager am = c.getAssets();
        copy(am, "ja.tzf", dir(c));
        copy(am, "vad.onnx", dir(c));
        // The recognizer of version 1.0, 153 MB.
        File old = new File(dir(c), "accurate");
        File[] files = old.listFiles();
        if (files != null) for (File f : files) f.delete();
        old.delete();
    }

    private static void copy(AssetManager am, String name, File dir) throws IOException {
        File to = new File(dir, name), part = new File(dir, name + ".part"), parent = to.getParentFile();
        if (parent != null && !parent.isDirectory() && !parent.mkdirs()) throw new IOException("Can't create " + parent);
        try (InputStream in = am.open("models/" + name)) {
            if (to.length() == in.available()) return;
            try (OutputStream out = new FileOutputStream(part)) {
                byte[] b = new byte[1 << 16];
                for (int n; (n = in.read(b)) > 0; ) out.write(b, 0, n);
            }
        }
        // Only a complete file gets its real name, whatever happens in between.
        if (!part.renameTo(to)) throw new IOException("Can't write " + to);
    }
}
