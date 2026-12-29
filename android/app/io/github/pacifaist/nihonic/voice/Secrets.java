/*
 * Nihonic
 * Copyright (C) 2026 Manuel Herrador Muñoz
 * SPDX-License-Identifier: AGPL-3.0-only
 */
package io.github.pacifaist.nihonic.voice;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.Arrays;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** API keys, encrypted with a key that never leaves the phone's own key store. The page can write them, but not read them. */
final class Secrets {

    private static final String ALIAS = "nihonic", HOW = "AES/GCM/NoPadding";

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("secrets", Context.MODE_PRIVATE);
    }

    private static SecretKey key() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        SecretKey k = (SecretKey) ks.getKey(ALIAS, null);
        if (k != null) return k;
        KeyGenerator g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        g.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return g.generateKey();
    }

    static synchronized void set(Context c, String name, String value) throws Exception {
        if (value.isEmpty()) {
            prefs(c).edit().remove(name).apply();
            return;
        }
        Cipher x = Cipher.getInstance(HOW);
        x.init(Cipher.ENCRYPT_MODE, key());
        byte[] iv = x.getIV(), body = x.doFinal(value.getBytes(StandardCharsets.UTF_8)), all = Arrays.copyOf(iv, iv.length + body.length);
        System.arraycopy(body, 0, all, iv.length, body.length);
        prefs(c).edit().putString(name, iv.length + ":" + Base64.encodeToString(all, Base64.NO_WRAP)).apply();
    }

    static boolean has(Context c, String name) {
        return prefs(c).contains(name);
    }

    /** Empty if there is none, or if the phone has lost the key for it. */
    static synchronized String get(Context c, String name) {
        String s = prefs(c).getString(name, "");
        int at = s.indexOf(':');
        if (at < 0) return "";
        try {
            int n = Integer.parseInt(s.substring(0, at));
            byte[] all = Base64.decode(s.substring(at + 1), Base64.NO_WRAP);
            Cipher x = Cipher.getInstance(HOW);
            x.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, all, 0, n));
            return new String(x.doFinal(all, n, all.length - n), StandardCharsets.UTF_8);
        } catch (Exception e) {
            prefs(c).edit().remove(name).apply();
            return "";
        }
    }
}
