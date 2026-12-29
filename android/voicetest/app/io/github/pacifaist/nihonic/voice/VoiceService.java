/*
 * Nihonic
 * Copyright (C) 2026 Manuel Herrador Muñoz
 * SPDX-License-Identifier: AGPL-3.0-only
 */
package io.github.pacifaist.nihonic.voice;

import android.app.KeyguardManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.drawable.Icon;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioRecord;
import android.media.AudioRecordingConfiguration;
import android.media.MediaRecorder;
import android.media.ToneGenerator;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Debug;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.PowerManager;
import android.os.SystemClock;
import android.os.VibrationEffect;
import android.os.Vibrator;

import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * The conversation, all of it: it listens, writes down what it hears and says it back. No screen needed, because with
 * the screen off there is none. The real app puts the AI's answer where this one repeats your words.
 */
public final class VoiceService extends Service implements Ear.Listener, Voice.Listener {

    static final String VERSION = "0.8";
    static final String STOP = "stop", MODE = "mode", MODEL = "model";
    static final String FREE = "free", TAP = "tap", HOLD = "hold";

    enum State { LOADING, WAITING, HEARING, WRITING, SPEAKING }

    private static final long BEAT_MS = 10_000, LIMIT_MS = 60 * 60_000;

    /** For the screen, which lives in the same process. Null when no session runs. */
    static volatile VoiceService live;
    static volatile String problem = "", voiceInfo = "", lastText = "";
    static volatile boolean voiceMissing;

    volatile State state = State.LOADING;
    volatile int memoryMb;
    volatile boolean micSilenced;
    String mode, model;
    long startedAt;

    private volatile boolean running;
    private boolean saidGoodbye;
    private final AtomicInteger turn = new AtomicInteger();
    private volatile long utteranceAt;
    private final Meter meter = new Meter();
    private final Map<String, Long> keyDown = new HashMap<>();
    private final ExecutorService writer = Executors.newSingleThreadExecutor();
    private HandlerThread thread;
    private Handler handler;
    private PowerManager power;
    private PowerManager.WakeLock wake;
    private volatile AudioRecord mic;
    private volatile Ear ear;
    private Speech speech;
    private Voice voice;
    private Keys keys;
    private KeyGate gate;
    private ToneGenerator tone;
    private long lastBeat;

    static Intent intent(Context c, String mode, String model) {
        return new Intent(c, VoiceService.class).putExtra(MODE, mode).putExtra(MODEL, model);
    }

    @Override public IBinder onBind(Intent intent) {
        return null;
    }

    @Override public int onStartCommand(Intent i, int flags, int startId) {
        if (i == null || STOP.equals(i.getAction())) {
            finish("you");
            return START_NOT_STICKY;
        }
        if (running) return START_NOT_STICKY;
        try {
            // From here on Android lets us use the microphone with the screen off. It only works because the app is
            // on the screen at this moment.
            if (Build.VERSION.SDK_INT >= 29) {
                int type = ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK;
                if (Build.VERSION.SDK_INT >= 30) type |= ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE;
                startForeground(1, notification(), type);
            } else {
                startForeground(1, notification());
            }
        } catch (RuntimeException e) {
            problem = "Android refused to start: " + e.getMessage();
            Journal.add(this, "k", "error", "what", problem);
            stopSelf();
            return START_NOT_STICKY;
        }
        begin(i.getStringExtra(MODE), i.getStringExtra(MODEL));
        return START_NOT_STICKY;
    }

    private void begin(String mode, String model) {
        this.mode = mode;
        this.model = model;
        running = true;
        problem = "";
        startedAt = SystemClock.elapsedRealtime();
        live = this;
        power = (PowerManager) getSystemService(POWER_SERVICE);
        wake = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "nihonic:voice");
        wake.acquire(LIMIT_MS + 60_000);
        thread = new HandlerThread("voice");
        thread.start();
        handler = new Handler(thread.getLooper());
        gate = new KeyGate(HOLD.equals(mode));
        Journal.add(this, "k", "start", "version", VERSION, "mode", mode, "model", model,
                "battery", battery());
        voice = new Voice(this, this);
        keys = new Keys(this, !FREE.equals(mode), handler, this::key);
        writer.execute(this::load);
        handler.postDelayed(() -> finish("the one-hour limit"), LIMIT_MS);
    }

    private void load() {
        try {
            long t = SystemClock.elapsedRealtime();
            Models.unpack(this, model);
            long unpacked = SystemClock.elapsedRealtime();
            speech = new Speech(Models.dir(this), model, 2, 0.7f);
            Journal.add(this, "k", "loaded", "unpack", unpacked - t, "load", SystemClock.elapsedRealtime() - unpacked,
                    "mb", Debug.getPss() / 1024);
            ear = new Ear(speech, FREE.equals(mode), this);
            if (!running) return;
            new Thread(this::listen, "microphone").start();
        } catch (Exception | LinkageError e) {
            fail("Could not load the recognizer: " + e);
        }
    }

    // ---- Microphone ----

    private void listen() {
        android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_URGENT_AUDIO);
        lastBeat = SystemClock.elapsedRealtime();
        handler.postDelayed(this::beat, BEAT_MS);
        short[] pcm = new short[512];
        float[] frame = new float[512];
        boolean greeted = false;
        while (running) {
            AudioRecord r = null;
            try {
                int size = AudioRecord.getMinBufferSize(Ear.RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT);
                r = new AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, Ear.RATE, AudioFormat.CHANNEL_IN_MONO,
                        AudioFormat.ENCODING_PCM_16BIT, Math.max(size, Ear.RATE * 2));
                r.startRecording();
                if (r.getRecordingState() != AudioRecord.RECORDSTATE_RECORDING) throw new IllegalStateException("microphone busy");
                mic = r;
                if (!greeted) {
                    greeted = true;
                    beep(ToneGenerator.TONE_PROP_BEEP2);
                    state = State.WAITING;
                }
                while (running) {
                    int n = 0;
                    while (n < pcm.length) {
                        int got = r.read(pcm, n, pcm.length - n);
                        if (got <= 0) throw new IllegalStateException("microphone error " + got);
                        n += got;
                    }
                    meter.add(pcm, n);
                    for (int i = 0; i < n; i++) frame[i] = pcm[i] / 32768f;
                    ear.feed(frame);
                }
            } catch (RuntimeException e) {
                if (!running) break;
                Journal.add(this, "k", "mic", "what", e.getMessage());
                SystemClock.sleep(1000);
            } finally {
                mic = null;
                if (r != null) r.release();
            }
        }
    }

    /** How loud it is now, from 0 to 1. */
    float level() {
        Ear e = ear;
        return e == null || state != State.WAITING && state != State.HEARING ? 0 : e.level();
    }

    /** Seconds without anything that could be a voice, while the app waits for one. */
    float silence() {
        Ear e = ear;
        return e == null || state != State.WAITING ? 0 : e.silence();
    }

    // ---- A turn: hear, write, speak ----

    @Override public void speechStarted() {
        turn.incrementAndGet();
        if (!FREE.equals(mode)) voice.hush();
        state = State.HEARING;
    }

    @Override public void tooShort() {
        listenAgain();
    }

    @Override public void utterance(float[] pcm) {
        int id = turn.incrementAndGet();
        utteranceAt = SystemClock.elapsedRealtime();
        gate.ended();
        state = State.WRITING;
        try {
            writer.execute(() -> write(id, pcm));
        } catch (RejectedExecutionException ignored) {
            // The session just ended.
        }
    }

    private void write(int id, float[] pcm) {
        String text = "";
        long t = SystemClock.elapsedRealtime();
        try {
            if (FREE.equals(mode) || speech.speechIn(pcm)) text = speech.write(pcm);
        } catch (RuntimeException e) {
            Journal.add(this, "k", "error", "what", "writing: " + e);
        }
        Journal.add(this, "k", "turn", "model", model, "screen", screen(), "audio", pcm.length * 1000L / Ear.RATE,
                "decode", SystemClock.elapsedRealtime() - t, "text", text);
        // A key press in the meantime starts a new turn, and nobody waits for this answer any more.
        if (id != turn.get() || !running) return;
        if (text.isEmpty()) {
            beep(ToneGenerator.TONE_PROP_NACK);
            listenAgain();
            return;
        }
        lastText = text;
        state = State.SPEAKING;
        if (!voice.say(text, String.valueOf(id))) {
            beep(ToneGenerator.TONE_PROP_ACK);
            listenAgain();
            return;
        }
        // Some voices never say that they are done.
        handler.postDelayed(() -> {
            if (id == turn.get() && state == State.SPEAKING) {
                Journal.add(this, "k", "error", "what", "the voice never finished");
                listenAgain();
            }
        }, 8000 + text.length() * 400L);
    }

    @Override public void voiceStarted(String id) {
        if (id.equals(String.valueOf(turn.get()))) {
            Journal.add(this, "k", "voice", "model", model, "after", SystemClock.elapsedRealtime() - utteranceAt);
        }
    }

    @Override public void voiceEnded(String id, boolean ok) {
        if (!running || !id.equals(String.valueOf(turn.get()))) return;
        if (!ok) Journal.add(this, "k", "error", "what", "the voice failed");
        listenAgain();
    }

    @Override public void voiceReady(boolean ok, String detail) {
        voiceMissing = !ok;
        voiceInfo = detail;
        Journal.add(this, "k", "tts", "ok", ok, "what", detail);
    }

    private void listenAgain() {
        if (!running) return;
        int id = turn.get();
        // The room still echoes for a moment.
        handler.postDelayed(() -> {
            if (id != turn.get() || !running) return;
            state = State.WAITING;
            Ear e = ear;
            if (e != null) e.setOpen(true);
        }, 300);
    }

    // ---- Keys ----

    /** From the volume key, a headset or the button on the screen. */
    void key(String from, boolean pressed) {
        if (FREE.equals(mode)) return;
        long now = SystemClock.uptimeMillis();
        boolean seen;
        synchronized (keyDown) {
            Long before = keyDown.get(from);
            seen = pressed ? before == null || now - before > KeyGate.REPEAT_MS : before != null;
            if (pressed) keyDown.put(from, now); else keyDown.remove(from);
        }
        if (seen) {
            Journal.add(this, "k", "key", "from", from, "what", pressed ? "press" : "release", "screen", screen());
        }
        Ear e = ear;
        if (e == null || !running) return;
        switch (pressed ? gate.press(now) : gate.release(now)) {
            case START:
                buzz(40);
                e.start();
                break;
            case STOP:
                buzz(20);
                e.stop();
                break;
            default:
        }
    }

    boolean usesKeys() {
        return !FREE.equals(mode);
    }

    // ---- Are we still alive? ----

    private void beat() {
        if (!running) return;
        long now = SystemClock.elapsedRealtime();
        float[] m = meter.take();
        memoryMb = (int) (Debug.getPss() / 1024);
        AudioRecord r = mic;
        if (r != null && Build.VERSION.SDK_INT >= 29) {
            AudioRecordingConfiguration c = r.getActiveRecordingConfiguration();
            micSilenced = c != null && c.isClientSilenced();
        }
        Journal.add(this, "k", "beat", "screen", screen(), "locked", locked(), "state", state,
                "heard", Math.round(m[0] * 100_000 / Math.max(1, now - lastBeat)), "zeros", Math.round(m[1] * 100),
                "peak", Math.round(m[2] * 10000) / 100f, "silenced", micSilenced, "mb", memoryMb, "battery", battery(),
                "doze", power.isDeviceIdleMode());
        lastBeat = now;
        handler.postDelayed(this::beat, BEAT_MS);
    }

    private String screen() {
        return power.isInteractive() ? "on" : "off";
    }

    private boolean locked() {
        return ((KeyguardManager) getSystemService(KEYGUARD_SERVICE)).isKeyguardLocked();
    }

    private int battery() {
        return ((BatteryManager) getSystemService(BATTERY_SERVICE)).getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY);
    }

    private void beep(int which) {
        try {
            if (tone == null) tone = new ToneGenerator(AudioManager.STREAM_MUSIC, 60);
            tone.startTone(which, 200);
        } catch (RuntimeException ignored) {
            // No free audio track. A beep is not worth a crash.
        }
    }

    private void buzz(int ms) {
        Vibrator v = (Vibrator) getSystemService(VIBRATOR_SERVICE);
        if (v == null) return;
        if (Build.VERSION.SDK_INT >= 26) v.vibrate(VibrationEffect.createOneShot(ms, VibrationEffect.DEFAULT_AMPLITUDE));
        else v.vibrate(ms);
    }

    // ---- The end ----

    private void fail(String what) {
        problem = what;
        Journal.add(this, "k", "error", "what", what);
        finish("an error");
    }

    private void finish(String why) {
        goodbye(why);
        stopSelf();
    }

    private synchronized void goodbye(String why) {
        if (saidGoodbye || !running) return;
        saidGoodbye = true;
        Journal.add(this, "k", "stop", "why", why, "battery", battery());
    }

    @Override public void onTaskRemoved(Intent root) {
        Journal.add(this, "k", "swiped");
    }

    @Override public void onDestroy() {
        goodbye("Android, politely");
        running = false;
        live = null;
        if (keys != null) keys.close();
        if (voice != null) voice.close();
        // After whatever is being written: the models must not vanish under it.
        writer.execute(() -> {
            SystemClock.sleep(300);
            if (speech != null) speech.release();
            if (tone != null) tone.release();
        });
        writer.shutdown();
        if (thread != null) thread.quitSafely();
        if (wake != null && wake.isHeld()) wake.release();
        super.onDestroy();
    }

    private Notification notification() {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        Notification.Builder n;
        if (Build.VERSION.SDK_INT >= 26) {
            nm.createNotificationChannel(new NotificationChannel("voice", "Conversation", NotificationManager.IMPORTANCE_LOW));
            n = new Notification.Builder(this, "voice");
        } else {
            n = new Notification.Builder(this).setPriority(Notification.PRIORITY_LOW);
        }
        PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
        PendingIntent stop = PendingIntent.getService(this, 1, new Intent(this, VoiceService.class).setAction(STOP), PendingIntent.FLAG_IMMUTABLE);
        return n.setSmallIcon(R.drawable.ic_stat)
                .setContentTitle("Nihonic is listening").setContentText("The microphone is on until you stop it.")
                .setContentIntent(open).setOngoing(true).setVisibility(Notification.VISIBILITY_PUBLIC)
                .addAction(new Notification.Action.Builder(Icon.createWithResource(this, R.drawable.ic_stat), "Stop", stop).build())
                .build();
    }
}
