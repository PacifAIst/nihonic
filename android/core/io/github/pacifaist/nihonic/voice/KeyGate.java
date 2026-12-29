/*
 * Nihonic
 * Copyright (C) 2026 Manuel Herrador Muñoz
 * SPDX-License-Identifier: AGPL-3.0-only
 */
package io.github.pacifaist.nihonic.voice;

/**
 * Turns presses of one key into "start" and "stop".
 *
 * Hold: a long press records for as long as it lasts. A quick tap leaves the recording on until the next press, which
 * also saves the day on phones that never tell us that the key came up. Tap: every press switches it on or off.
 */
public final class KeyGate {

    public enum Act { NONE, START, STOP }

    /** Shorter than this is a tap. */
    static final long TAP_MS = 350;
    /** A held key repeats itself every 50 ms or so, after half a second at first. */
    static final long REPEAT_MS = 700;

    private final boolean hold;
    private boolean down, recording;
    private long downAt, lastAt;

    public KeyGate(boolean hold) {
        this.hold = hold;
    }

    public synchronized Act press(long now) {
        boolean repeat = down && now - lastAt < REPEAT_MS;
        lastAt = now;
        if (repeat) return Act.NONE;
        down = true;
        downAt = now;
        recording = !recording;
        return recording ? Act.START : Act.STOP;
    }

    public synchronized Act release(long now) {
        if (!down) return Act.NONE;
        down = false;
        if (!hold || !recording || now - downAt < TAP_MS) return Act.NONE;
        recording = false;
        return Act.STOP;
    }

    /** The recording began for another reason: the button on the screen. */
    public synchronized void began() {
        recording = true;
        down = false;
    }

    /** The recording ended for another reason, such as its longest length. */
    public synchronized void ended() {
        recording = false;
    }
}
