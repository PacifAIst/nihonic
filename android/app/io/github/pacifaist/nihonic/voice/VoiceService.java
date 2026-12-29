/*
 * Nihonic
 * Copyright (C) 2026 Manuel Herrador Muñoz
 * SPDX-License-Identifier: AGPL-3.0-only
 */
package io.github.pacifaist.nihonic.voice;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.drawable.Icon;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.media.ToneGenerator;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.PowerManager;
import android.os.SystemClock;
import android.os.VibrationEffect;
import android.os.Vibrator;

import java.util.concurrent.atomic.AtomicInteger;

/**
 * The ears. They work with the screen off, because this is a foreground service that started while the app was on the
 * screen. It listens and writes down what it hears; the page asks the AI and says the answer.
 *
 * Hands-free, the microphone stays on until somebody stops it. With hold and tap, it goes on when the button or the volume
 * key is pressed, and stays on for a moment, so that the next first syllable isn't lost.
 */
public final class VoiceService extends Service implements Ear.Listener {

    static final String FREE = "free", TAP = "tap", HOLD = "hold";
    private static final String STOP = "stop", MODE = "mode", GO = "go";
    private static final long MINUTE = 60_000, WARM = MINUTE, ALONE = 10 * MINUTE, LONGEST = 60 * MINUTE;
    /** Seconds without any voice until hands-free gives up. */
    private static final int SILENCE = 300;

    /** Null when no session runs. */
    static volatile VoiceService live;
    /** Only in builds for emulators: sound that takes the place of the microphone. */
    static volatile float[] pretend;

    volatile String mode = "";
    private App app;
    private volatile boolean running;
    private boolean loading;
    private volatile long touched;
    private long startedAt;
    private final AtomicInteger turn = new AtomicInteger();
    private volatile Ear ear;
    private volatile KeyGate gate;
    private volatile Keys keys;
    private final Object door = new Object();
    private HandlerThread thread;
    private Handler handler;
    private PowerManager.WakeLock wake;
    private ToneGenerator tone;

    /** On the main thread. go: listen at once. Otherwise only be ready for the volume key. */
    static void start(App app, String mode, boolean go) {
        VoiceService s = live;
        if (s != null) {
            s.use(mode, go);
            return;
        }
        Intent i = new Intent(app, VoiceService.class).putExtra(MODE, mode).putExtra(GO, go);
        try {
            if (Build.VERSION.SDK_INT >= 26) app.startForegroundService(i); else app.startService(i);
        } catch (RuntimeException e) {
            // Not on the screen any more, so Android says no.
            if (go) app.emit("trouble", "service");
        }
    }

    @Override public IBinder onBind(Intent intent) {
        return null;
    }

    @Override public int onStartCommand(Intent i, int flags, int startId) {
        app = (App) getApplication();
        if (i == null || STOP.equals(i.getAction())) {
            end();
            return START_NOT_STICKY;
        }
        mode = "";
        String how = i.getStringExtra(MODE);
        try {
            // From here on Android lets us use the microphone with the screen off. It only works because the app is
            // on the screen at this moment.
            if (Build.VERSION.SDK_INT >= 29) {
                int type = ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK;
                if (Build.VERSION.SDK_INT >= 30) type |= ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE;
                startForeground(1, notification(how), type);
            } else {
                startForeground(1, notification(how));
            }
        } catch (RuntimeException e) {
            android.util.Log.e("Nihonic", "service", e);
            app.emit("trouble", "service");
            stopSelf();
            return START_NOT_STICKY;
        }
        if (!running) begin();
        use(how, i.getBooleanExtra(GO, false));
        return START_NOT_STICKY;
    }

    private void begin() {
        running = true;
        live = this;
        startedAt = SystemClock.elapsedRealtime();
        wake = ((PowerManager) getSystemService(POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "nihonic:voice");
        wake.acquire(LONGEST + MINUTE);
        thread = new HandlerThread("voice");
        thread.start();
        handler = new Handler(thread.getLooper());
        handler.postDelayed(this::watch, 5000);
        new Thread(this::hear, "microphone").start();
        if (app.front != null) app.front.overLock(true);
    }

    private void use(String how, boolean go) {
        if (!how.equals(mode)) {
            turn.incrementAndGet();
            loading = false;
            dark(false);
            mode = how;
            gate = new KeyGate(HOLD.equals(how));
            ear = FREE.equals(how) ? null : new Ear(null, false, this);
            ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).notify(1, notification(how));
            if (!FREE.equals(how)) state("listening");
        }
        if (go) go();
    }

    private void state(String s) {
        app.emit("state", s);
    }

    // ---- What the page wants ----

    /** The button was pressed, or hands-free goes on after an answer. */
    void go() {
        touched = SystemClock.elapsedRealtime();
        if (!FREE.equals(mode)) {
            gate.began();
            ear.start();
            knock();
            return;
        }
        int id = turn.get();
        if (ear != null) {
            // The room still echoes for a moment.
            app.ui.postDelayed(() -> {
                Ear e = ear;
                if (!running || id != turn.get() || e == null) return;
                e.setOpen(true);
                state("listening");
            }, Math.max(0, 300 - (touched - app.voice.endedAt)));
            return;
        }
        state("loading");
        if (loading) return;
        loading = true;
        app.engine.load(speech -> app.ui.post(() -> {
            if (!running || !FREE.equals(mode) || !loading) return;
            loading = false;
            if (speech == null) {
                app.emit("trouble", "service");
                end();
                return;
            }
            ear = new Ear(speech, true, this);
            knock();
            beep(ToneGenerator.TONE_PROP_BEEP2);
            state("listening");
        }));
    }

    void finish() {
        Ear e = ear;
        if (e == null || FREE.equals(mode)) return;
        gate.ended();
        e.stop();
    }

    void cancel() {
        turn.incrementAndGet();
        if (FREE.equals(mode)) {
            end();
            return;
        }
        gate.ended();
        ear.drop();
        state("listening");
    }

    /** Hands-free: the page has something to say by itself, and must not hear its own voice. */
    void pause() {
        Ear e = ear;
        if (!FREE.equals(mode) || e == null) return;
        turn.incrementAndGet();
        e.setOpen(false);
    }

    /** Nobody looks at the screen, so a mistake has to be heard. */
    void sorry() {
        if (app.front == null) beep(ToneGenerator.TONE_PROP_NACK);
    }

    /** The screen went off or on again. While it is off, the volume key belongs to us. */
    void dark(boolean on) {
        if (on && keys == null && !FREE.equals(mode)) {
            touched = SystemClock.elapsedRealtime();
            keys = new Keys(this, true, handler, this::key);
            knock();
        } else if (!on && keys != null) {
            keys.close();
            keys = null;
        }
    }

    // ---- Microphone ----

    private void knock() {
        synchronized (door) {
            door.notifyAll();
        }
    }

    private boolean wanted() {
        Ear e = ear;
        return e != null && (FREE.equals(mode) || e.isRecording() || keys != null || touched > 0 && SystemClock.elapsedRealtime() - touched < WARM);
    }

    private void hear() {
        android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_URGENT_AUDIO);
        short[] pcm = new short[512];
        int failures = 0, frames = 0, at = 0;
        while (running) {
            synchronized (door) {
                while (running && !wanted()) {
                    try {
                        door.wait(1000);
                    } catch (InterruptedException e) {
                        return;
                    }
                }
            }
            if (!running) return;
            AudioRecord r = null;
            try {
                int size = AudioRecord.getMinBufferSize(Ear.RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT);
                r = new AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, Ear.RATE, AudioFormat.CHANNEL_IN_MONO,
                        AudioFormat.ENCODING_PCM_16BIT, Math.max(size, Ear.RATE * 2));
                r.startRecording();
                if (r.getRecordingState() != AudioRecord.RECORDSTATE_RECORDING) throw new IllegalStateException("microphone busy");
                while (running && wanted()) {
                    int n = 0;
                    while (n < pcm.length) {
                        int got = r.read(pcm, n, pcm.length - n);
                        if (got <= 0) throw new IllegalStateException("microphone error " + got);
                        n += got;
                    }
                    failures = 0;
                    float[] frame = new float[pcm.length], p = pretend;
                    for (int i = 0; i < n; i++) frame[i] = p == null ? pcm[i] / 32768f : at < p.length ? p[at++] : 0;
                    if (p != null && at >= p.length) {
                        pretend = null;
                        at = 0;
                    }
                    Ear e = ear;
                    if (e == null) continue;
                    e.feed(frame);
                    if (++frames % 4 == 0 && app.front != null) app.emit("level", e.level());
                }
            } catch (RuntimeException e) {
                android.util.Log.w("Nihonic", "microphone", e);
                if (++failures == 5) {
                    app.emit("trouble", "blocked");
                    app.ui.post(this::end);
                    return;
                }
                SystemClock.sleep(500);
            } finally {
                if (r != null) r.release();
            }
        }
    }

    @Override public void speechStarted() {
        turn.incrementAndGet();
        if (!FREE.equals(mode)) app.ui.post(() -> app.voice.hush());
        state("hearing");
    }

    @Override public void tooShort() {
        sorry();
        state("listening");
        app.emit("trouble", "nothing");
    }

    @Override public void utterance(float[] pcm) {
        int id = turn.incrementAndGet();
        boolean free = FREE.equals(mode);
        touched = SystemClock.elapsedRealtime();
        gate.ended();
        state("writing");
        app.engine.write(pcm, !free, text -> app.ui.post(() -> {
            // A new sentence has begun in the meantime, and nobody waits for this one any more.
            if (!running || id != turn.get()) return;
            if (text == null) {
                app.emit("trouble", "service");
                end();
            } else if (!text.isEmpty()) {
                if (!free) state("listening");
                app.emit("heard", text);
            } else if (free) {
                go();
            } else {
                tooShort();
            }
        }));
    }

    // ---- Keys ----

    /** From the volume key or a headset. */
    void key(String from, boolean pressed) {
        KeyGate g = gate;
        Ear e = ear;
        if (!running || FREE.equals(mode) || g == null || e == null) return;
        long now = SystemClock.uptimeMillis();
        switch (pressed ? g.press(now) : g.release(now)) {
            case START:
                touched = SystemClock.elapsedRealtime();
                buzz(40);
                e.start();
                knock();
                break;
            case STOP:
                buzz(20);
                e.stop();
                break;
            default:
        }
    }

    private void buzz(int ms) {
        Vibrator v = (Vibrator) getSystemService(VIBRATOR_SERVICE);
        if (v == null) return;
        if (Build.VERSION.SDK_INT >= 26) v.vibrate(VibrationEffect.createOneShot(ms, VibrationEffect.DEFAULT_AMPLITUDE));
        else v.vibrate(ms);
    }

    private void beep(int which) {
        try {
            if (tone == null) tone = new ToneGenerator(AudioManager.STREAM_MUSIC, 60);
            tone.startTone(which, 200);
        } catch (RuntimeException e) {
            // No free audio track. A beep is not worth a crash.
        }
    }

    // ---- The end ----

    /** A microphone must not stay on because somebody forgot it. */
    private void watch() {
        if (!running) return;
        long now = SystemClock.elapsedRealtime();
        Ear e = ear;
        boolean free = FREE.equals(mode);
        if (now - startedAt > LONGEST || (free ? e != null && e.silence() > SILENCE : keys != null && now - touched > ALONE)) {
            if (free) app.emit("trouble", "silence");
            app.ui.post(this::end);
            return;
        }
        handler.postDelayed(this::watch, 5000);
    }

    /** On the main thread. */
    void end() {
        if (running) {
            running = false;
            turn.incrementAndGet();
            if (live == this) live = null;
            knock();
            dark(false);
            state("idle");
            if (app.front != null) app.front.overLock(false);
            else if (app.page != null) app.page.sleep();
        }
        if (Build.VERSION.SDK_INT >= 24) stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    @Override public void onTaskRemoved(Intent root) {
        end();
    }

    @Override public void onDestroy() {
        end();
        if (thread != null) thread.quitSafely();
        if (tone != null) tone.release();
        if (wake != null && wake.isHeld()) wake.release();
        super.onDestroy();
    }

    private Notification notification(String how) {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        Notification.Builder n;
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel c = new NotificationChannel("voice", "Nihonic", NotificationManager.IMPORTANCE_LOW);
            c.setShowBadge(false);
            nm.createNotificationChannel(c);
            n = new Notification.Builder(this, "voice");
        } else {
            n = new Notification.Builder(this).setPriority(Notification.PRIORITY_LOW);
        }
        PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
        PendingIntent stop = PendingIntent.getService(this, 1, new Intent(this, VoiceService.class).setAction(STOP), PendingIntent.FLAG_IMMUTABLE);
        return n.setSmallIcon(R.drawable.ic_stat).setContentTitle("Nihonic").setShowWhen(false)
                .setContentText(app.word(how, FREE.equals(how) ? "Listening\u2026" : "With the screen off, use Volume Down."))
                .setContentIntent(open).setOngoing(true).setVisibility(Notification.VISIBILITY_PUBLIC)
                .addAction(new Notification.Action.Builder(Icon.createWithResource(this, R.drawable.ic_stat), app.word("stop", "Stop"), stop).build())
                .build();
    }
}
