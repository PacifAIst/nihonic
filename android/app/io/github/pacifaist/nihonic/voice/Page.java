/*
 * Nihonic
 * Copyright (C) 2026 Manuel Herrador Muñoz
 * SPDX-License-Identifier: AGPL-3.0-only
 */
package io.github.pacifaist.nihonic.voice;

import android.content.Context;
import android.content.MutableContextWrapper;
import android.graphics.Color;
import android.net.Uri;
import android.view.ViewGroup;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * The page inside the app: the same one as on the website, but every file comes from the APK. It lives longer than the
 * screen, because a conversation goes on when the screen is off. It can't reach the internet at all; see Net.
 */
final class Page {

    /** An address that Google reserves for pages inside apps. */
    private static final String HOST = "appassets.androidplatform.net", HOME = "https://" + HOST + "/";
    /** The oldest browser that the page is made for, from the year 2020. */
    static final int OLDEST = 80;

    final int version;
    private final App app;
    private final MutableContextWrapper context;
    private final WebView web;
    private final String policy;
    private boolean ready;
    private final List<String> waiting = new ArrayList<>();

    /** With the screen off, Android tells pages that nobody sees them, and they fall asleep in the middle of an answer. */
    private static final class Web extends WebView {
        Web(Context c) {
            super(c);
        }

        @Override protected void onWindowVisibilityChanged(int visibility) {
            super.onWindowVisibilityChanged(VoiceService.live != null ? VISIBLE : visibility);
        }
    }

    Page(App app) {
        this.app = app;
        context = new MutableContextWrapper(app);
        web = new Web(context);
        WebSettings s = web.getSettings();
        version = App.browser(s.getUserAgentString());
        // Before version 97 there was no way to allow only WebAssembly, which packs the MP3 files.
        policy = "default-src 'none'; script-src 'self' " + (version < 97 ? "'unsafe-eval'" : "'wasm-unsafe-eval'")
                + "; connect-src 'self'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'";
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setGeolocationEnabled(false);
        // A voice from a server must also be heard with the screen off, when nobody touches anything.
        s.setMediaPlaybackRequiresUserGesture(false);
        web.setBackgroundColor(app.dark() ? Color.BLACK : Color.WHITE);
        web.setWebViewClient(new Client());
        web.addJavascriptInterface(new Bridge(app), "NihonicApp");
        if (app.debug) WebView.setWebContentsDebuggingEnabled(true);
        if (version >= OLDEST) web.loadUrl(HOME);
    }

    void attach(MainActivity a, ViewGroup to) {
        detach();
        // Lists such as the one for languages open a window, which needs a screen to belong to.
        context.setBaseContext(a);
        to.addView(web, new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        web.requestFocus();
    }

    void detach() {
        if (web.getParent() != null) ((ViewGroup) web.getParent()).removeView(web);
        context.setBaseContext(app);
    }

    void wake() {
        web.onResume();
    }

    void sleep() {
        web.onPause();
    }

    void paint(boolean dark) {
        web.setBackgroundColor(dark ? Color.BLACK : Color.WHITE);
    }

    /** The page has drawn itself and can hear us. */
    void ready() {
        ready = true;
        for (String js : waiting) web.evaluateJavascript(js, null);
        waiting.clear();
    }

    /** On the main thread. */
    void emit(String name, Object value) {
        String v = value == null ? "null" : value instanceof String ? JSONObject.quote((String) value) : value.toString();
        String js = "nihonic(" + JSONObject.quote(name) + "," + v + ")";
        if (ready) web.evaluateJavascript(js, null); else waiting.add(js);
    }

    /** Whether the page has closed something. If not, back leaves the app. */
    void back(Runnable otherwise) {
        if (ready) web.evaluateJavascript("nihonic('back')", r -> {
            if (!"true".equals(r)) otherwise.run();
        });
        else otherwise.run();
    }

    private final class Client extends WebViewClient {

        @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
            Uri u = r.getUrl();
            String path = u.getPath();
            if (!"https".equals(u.getScheme()) || !HOST.equals(u.getHost()) || path == null || path.contains("..")) return answer(403, "text/plain", new ByteArrayInputStream(new byte[0]));
            if ("/".equals(path)) path = "/index.html";
            try {
                if (path.startsWith("/wav/")) return answer(200, "audio/wav", new FileInputStream(app.voice.file(Integer.parseInt(path.substring(5)))));
                return answer(200, type(path), app.getAssets().open("www" + path));
            } catch (IOException | NumberFormatException e) {
                return answer(404, "text/plain", new ByteArrayInputStream(new byte[0]));
            }
        }

        private WebResourceResponse answer(int status, String type, InputStream body) {
            Map<String, String> h = new HashMap<>();
            h.put("Content-Security-Policy", policy);
            h.put("Cache-Control", "no-store");
            h.put("X-Content-Type-Options", "nosniff");
            boolean text = type.startsWith("text/") || type.endsWith("json");
            return new WebResourceResponse(type, text ? "utf-8" : null, status, status == 200 ? "OK" : "No", h, body);
        }

        private String type(String path) {
            switch (path.substring(path.lastIndexOf('.') + 1)) {
                case "html": return "text/html";
                case "css": return "text/css";
                case "js": return "text/javascript";
                case "json": return "application/json";
                case "svg": return "image/svg+xml";
                case "wasm": return "application/wasm";
                default: return "text/plain";
            }
        }

        @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            if (HOST.equals(r.getUrl().getHost())) return false;
            Bridge.open(app, r.getUrl().toString());
            return true;
        }

        /** Android took the memory of the page. The chats are saved, so a new page can go on. */
        @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
            detach();
            web.destroy();
            app.page = null;
            if (VoiceService.live != null) VoiceService.live.end();
            if (app.front != null) app.front.recreate();
            return true;
        }
    }
}
