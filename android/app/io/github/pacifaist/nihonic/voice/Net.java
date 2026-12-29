/*
 * Nihonic
 * Copyright (C) 2026 Manuel Herrador Muñoz
 * SPDX-License-Identifier: AGPL-3.0-only
 */
package io.github.pacifaist.nihonic.voice;

import android.util.Base64;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Iterator;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * The only way out of the app: to nihonic.pages.dev, to OpenRouter, or to a server that somebody typed in. Without
 * encryption only inside the own network. Works with the screen off, where a web page would fall asleep.
 */
final class Net {

    private static final int MOST = 20_000_000;
    private static final Pattern SECRET = Pattern.compile("\\{\\{(\\w+)\\}\\}");

    private final App app;
    private final ExecutorService threads = Executors.newCachedThreadPool(r -> new Thread(r, "net"));
    private final Map<Integer, HttpURLConnection> open = new ConcurrentHashMap<>();

    Net(App app) {
        this.app = app;
    }

    void send(JSONObject o) {
        int id = o.optInt("id");
        threads.execute(() -> {
            int status;
            String body, session = null;
            boolean binary = o.optBoolean("binary");
            try {
                HttpURLConnection c = connect(o, id);
                status = c.getResponseCode();
                session = c.getHeaderField("Mcp-Session-Id");
                byte[] b = read(status < 400 ? c.getInputStream() : c.getErrorStream());
                body = binary ? Base64.encodeToString(b, Base64.NO_WRAP) : new String(b, StandardCharsets.UTF_8);
            } catch (IOException | JSONException | RuntimeException e) {
                status = 0;
                binary = false;
                body = String.valueOf(e.getMessage());
            }
            HttpURLConnection c = open.remove(id);
            if (c != null) c.disconnect();
            try {
                app.emit("http", new JSONObject().put("id", id).put("status", status).put("body", body).put("session", session).put("base64", binary));
            } catch (JSONException e) {
                throw new IllegalStateException(e);
            }
        });
    }

    void stop(int id) {
        HttpURLConnection c = open.remove(id);
        // Closing may talk to the network, which the main thread must not do.
        if (c != null) threads.execute(c::disconnect);
    }

    private HttpURLConnection connect(JSONObject o, int id) throws IOException, JSONException {
        URL u = new URL(o.getString("url"));
        if ("http".equals(u.getProtocol()) ? !home(u.getHost()) : !"https".equals(u.getProtocol())) throw new IOException("only https outside your own network");
        HttpURLConnection c = (HttpURLConnection) u.openConnection();
        open.put(id, c);
        c.setInstanceFollowRedirects(false);
        c.setUseCaches(false);
        c.setConnectTimeout(10_000);
        c.setReadTimeout(150_000);
        c.setRequestMethod(o.optString("method", "GET"));
        JSONObject h = o.optJSONObject("headers");
        if (h != null) for (Iterator<String> i = h.keys(); i.hasNext(); ) {
            String k = i.next(), v = filled(h.getString(k), u);
            if (!v.trim().equals("Bearer")) c.setRequestProperty(k, v);
        }
        if (!o.isNull("body")) {
            byte[] b = o.getString("body").getBytes(StandardCharsets.UTF_8);
            c.setDoOutput(true);
            c.setFixedLengthStreamingMode(b.length);
            try (OutputStream out = c.getOutputStream()) {
                out.write(b);
            }
        }
        return c;
    }

    /** Puts a key where {{name}} stands. The one for OpenRouter goes nowhere else. */
    private String filled(String v, URL u) throws IOException {
        Matcher m = SECRET.matcher(v);
        StringBuffer s = new StringBuffer();
        while (m.find()) {
            String name = m.group(1);
            if ("openrouter".equals(name) && !("https".equals(u.getProtocol()) && "openrouter.ai".equals(u.getHost()))) throw new IOException("wrong server for this key");
            m.appendReplacement(s, Matcher.quoteReplacement(Secrets.get(app, name)));
        }
        return m.appendTail(s).toString();
    }

    /** An address in the own network: this phone, the Wi-Fi, or a private tunnel. */
    static boolean home(String host) throws IOException {
        for (InetAddress a : InetAddress.getAllByName(host)) {
            byte[] b = a.getAddress();
            boolean tunnel = b.length == 4 && b[0] == 100 && (b[1] & 0xc0) == 64, unique = b.length == 16 && (b[0] & 0xfe) == 0xfc;
            if (!a.isLoopbackAddress() && !a.isSiteLocalAddress() && !a.isLinkLocalAddress() && !tunnel && !unique) return false;
        }
        return true;
    }

    private static byte[] read(InputStream in) throws IOException {
        if (in == null) return new byte[0];
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] b = new byte[1 << 14];
        try (InputStream i = in) {
            for (int n; (n = i.read(b)) > 0; ) {
                out.write(b, 0, n);
                if (out.size() > MOST) throw new IOException("too long");
            }
        }
        return out.toByteArray();
    }
}
