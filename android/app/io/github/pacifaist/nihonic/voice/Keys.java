/*
 * Nihonic
 * Copyright (C) 2026 Manuel Herrador Muñoz
 * SPDX-License-Identifier: AGPL-3.0-only
 */
package io.github.pacifaist.nihonic.voice;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import android.media.VolumeProvider;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.Handler;
import android.view.KeyEvent;

/**
 * Hears the volume key when the screen is off, when no window gets it. Android has no proper way, so we use two at once:
 *
 * A: we pose as a media player on another device, whose volume we claim to control. Reports press and release. Works
 *    on Android 7 to 11 and again on 16.
 * B: we play silence and watch the volume change, then put it back. Where A works, the volume never changes, so B stays
 *    quiet. Where it doesn't, B hears the press but not the release: then one press starts and the next one stops.
 *
 * The button of a headset works everywhere.
 */
final class Keys {

    interface Listener {
        void key(String from, boolean pressed);
    }

    private static final String VOLUME_CHANGED = "android.media.VOLUME_CHANGED_ACTION";

    private final Context context;
    private final Listener listener;
    private final AudioManager audio;
    private final MediaSession session;
    private AudioTrack silence;
    private BroadcastReceiver watcher;
    private int home;

    /** talkKey: volume down belongs to us. Otherwise both keys set the volume, as always. */
    Keys(Context c, boolean talkKey, Handler handler, Listener listener) {
        context = c;
        this.listener = listener;
        audio = (AudioManager) c.getSystemService(Context.AUDIO_SERVICE);
        session = new MediaSession(c, "Nihonic");
        session.setCallback(new MediaSession.Callback() {
            @Override public boolean onMediaButtonEvent(Intent i) {
                KeyEvent e = i.getParcelableExtra(Intent.EXTRA_KEY_EVENT);
                if (e == null) return false;
                switch (e.getKeyCode()) {
                    case KeyEvent.KEYCODE_HEADSETHOOK:
                    case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE:
                    case KeyEvent.KEYCODE_MEDIA_PLAY:
                    case KeyEvent.KEYCODE_MEDIA_PAUSE:
                        if (e.getRepeatCount() == 0) listener.key("headset", e.getAction() == KeyEvent.ACTION_DOWN);
                        return true;
                    default:
                        return false;
                }
            }
        }, handler);
        session.setPlaybackState(new PlaybackState.Builder()
                .setActions(PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE)
                .setState(PlaybackState.STATE_PLAYING, 0, 1).build());
        if (talkKey) {
            session.setPlaybackToRemote(new VolumeProvider(VolumeProvider.VOLUME_CONTROL_RELATIVE, 100, 50) {
                @Override public void onAdjustVolume(int direction) {
                    // 1: up, -1: down, 0: the key came up again, whichever it was.
                    if (direction > 0) audio.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_RAISE, 0);
                    else listener.key("method A", direction < 0);
                }
            });
        }
        session.setActive(true);
        if (talkKey) watch(handler);
    }

    private void watch(Handler handler) {
        AudioAttributes media = new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build();
        // There must be room below, or a press changes nothing.
        home = Math.max(2, audio.getStreamVolume(AudioManager.STREAM_MUSIC));
        audio.setStreamVolume(AudioManager.STREAM_MUSIC, home, 0);
        watcher = new BroadcastReceiver() {
            @Override public void onReceive(Context c, Intent i) {
                if (i.getIntExtra("android.media.EXTRA_VOLUME_STREAM_TYPE", -1) != AudioManager.STREAM_MUSIC) return;
                int now = audio.getStreamVolume(AudioManager.STREAM_MUSIC);
                if (now > home) home = now;
                if (now >= home) return;
                audio.setStreamVolume(AudioManager.STREAM_MUSIC, home, 0);
                listener.key("method B", true);
            }
        };
        IntentFilter f = new IntentFilter(VOLUME_CHANGED);
        if (Build.VERSION.SDK_INT >= 33) context.registerReceiver(watcher, f, null, handler, Context.RECEIVER_NOT_EXPORTED);
        else context.registerReceiver(watcher, f, null, handler);

        short[] nothing = new short[8000];
        silence = new AudioTrack.Builder().setAudioAttributes(media)
                .setAudioFormat(new AudioFormat.Builder().setSampleRate(8000).setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                        .setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build())
                .setTransferMode(AudioTrack.MODE_STATIC).setBufferSizeInBytes(nothing.length * 2).build();
        silence.write(nothing, 0, nothing.length);
        silence.setLoopPoints(0, nothing.length, -1);
        silence.play();
    }

    void close() {
        if (watcher != null) context.unregisterReceiver(watcher);
        if (silence != null) silence.release();
        session.setActive(false);
        session.release();
    }
}
