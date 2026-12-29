/*
 * Nihonic
 * Copyright (C) 2026 Manuel Herrador Muñoz
 * SPDX-License-Identifier: AGPL-3.0-only
 */
package io.github.pacifaist.nihonic.voice;

import java.util.Arrays;

/** Cuts what the microphone hears into sentences. No Android in here, so the same code runs in a test on a PC. */
public final class Ear {

    public static final int RATE = 16000;
    /** Sound from before the key was pressed, so that the first syllable is never cut off. */
    static final int KEY_PRE_ROLL = RATE / 2;
    /** Longer without a key: the detector needs a moment to be sure that this is speech. */
    static final int FREE_PRE_ROLL = RATE;
    static final int LONGEST = 30 * RATE;
    /** Hands-free, in a room with music or a television, a sentence would never end by itself. */
    static final int FREE_LONGEST = 20 * RATE;
    /** So long without a voice ends a sentence. In almost perfect silence, the detector sometimes never lets go. */
    static final int QUIET = RATE * 3 / 2;
    static final int SHORTEST = RATE / 4;

    /** Finds speech in a stream of sound. */
    public interface Detector {
        void accept(float[] frame);
        boolean hearsSpeech();
        /** True once after every sentence. */
        boolean sentenceEnded();
        void reset();
    }

    public interface Listener {
        void speechStarted();
        void utterance(float[] pcm);
        void tooShort();
    }

    private final Detector detector;
    private final boolean handsFree;
    private final Listener listener;

    private boolean open = true, speaking, recording;
    private final float[] ring;
    private int ringAt, ringFill;
    private float[] take = new float[4 * RATE];
    private int taken, fresh;
    /** Samples since the last sound that was clearly louder than the room. */
    private int quiet = QUIET;
    private long sinceVoice;
    private final Loudness loudness = new Loudness();

    public Ear(Detector detector, boolean handsFree, Listener listener) {
        this.detector = detector;
        this.handsFree = handsFree;
        this.listener = listener;
        ring = new float[handsFree ? FREE_PRE_ROLL : KEY_PRE_ROLL];
    }

    /** One slice of sound. Values run from -1 to 1. */
    public void feed(float[] frame) {
        float[] done = null;
        boolean started = false;
        synchronized (this) {
            float[] louder = loudness.up(frame);
            sinceVoice = loudness.voice() ? 0 : sinceVoice + frame.length;
            if (handsFree) {
                if (!open) return;
                detector.accept(louder);
                quiet = loudness.voice() ? 0 : Math.min(QUIET, quiet + frame.length);
                if (!speaking && quiet < QUIET && detector.hearsSpeech()) {
                    speaking = started = true;
                    begin();
                }
                if (speaking) add(frame); else remember(frame);
                // Asked every time, because a very short sound can end before it counts as speech.
                boolean ended = detector.sentenceEnded();
                if (speaking && (ended || quiet >= QUIET || taken >= FREE_LONGEST)) {
                    speaking = false;
                    done = finish();
                    // The reply to this one comes before the next one.
                    open = false;
                }
            } else if (recording) {
                add(frame);
                if (taken >= LONGEST) done = finish();
            } else {
                remember(frame);
            }
        }
        if (started) listener.speechStarted();
        if (done != null) listener.utterance(done);
    }

    /** Hands-free only: stop listening while the app talks, or it would answer itself. */
    public synchronized void setOpen(boolean open) {
        if (open && !this.open) {
            detector.reset();
            loudness.reset();
            speaking = false;
            ringFill = 0;
        }
        this.open = open;
    }

    /** The key went down. */
    public synchronized void start() {
        if (handsFree || recording) return;
        recording = true;
        begin();
        listener.speechStarted();
    }

    /** The key came up. */
    public void stop() {
        float[] done;
        boolean brief;
        synchronized (this) {
            if (!recording) return;
            brief = fresh < SHORTEST;
            done = finish();
        }
        if (brief) listener.tooShort(); else listener.utterance(done);
    }

    /** Forget what is being said. */
    public synchronized void drop() {
        recording = speaking = false;
        taken = 0;
    }

    public synchronized boolean isRecording() {
        return recording;
    }

    /** How loud it is now, from 0 to 1, so that people see whether the app hears them. */
    public synchronized float level() {
        return loudness.shown();
    }

    /** Seconds since the last sound that could be a voice. */
    public synchronized float silence() {
        return sinceVoice / (float) RATE;
    }

    private void remember(float[] frame) {
        for (float v : frame) {
            ring[ringAt] = v;
            ringAt = (ringAt + 1) % ring.length;
        }
        ringFill = Math.min(ring.length, ringFill + frame.length);
    }

    /** A new recording, with what the ring remembers at its front. */
    private void begin() {
        taken = fresh = 0;
        int from = (ringAt - ringFill + ring.length) % ring.length;
        for (int i = 0; i < ringFill; i++) take[taken++] = ring[(from + i) % ring.length];
        ringFill = 0;
    }

    private void add(float[] frame) {
        if (taken + frame.length > take.length) take = Arrays.copyOf(take, take.length * 2);
        System.arraycopy(frame, 0, take, taken, frame.length);
        taken += frame.length;
        fresh += frame.length;
    }

    private float[] finish() {
        recording = false;
        float[] out = Arrays.copyOf(take, taken);
        if (take.length > 8 * RATE) take = new float[4 * RATE];
        return out;
    }
}
