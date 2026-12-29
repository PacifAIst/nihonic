/*
 * Nihonic
 * Copyright (C) 2026 Manuel Herrador Muñoz
 * SPDX-License-Identifier: AGPL-3.0-only
 */
package io.github.pacifaist.nihonic.check;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;

/** Android answers here: first "ask the user", then what became of it, in its own words. */
public final class Answer extends BroadcastReceiver {

    @SuppressWarnings("deprecation")
    @Override public void onReceive(Context c, Intent i) {
        int status = i.getIntExtra(PackageInstaller.EXTRA_STATUS, 99);
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent ask = i.getParcelableExtra(Intent.EXTRA_INTENT);
            Main.say(c, "Android asks you now. Press Install.");
            try {
                if (Main.live != null) Main.live.startActivity(ask);
                else c.startActivity(ask.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            } catch (RuntimeException e) {
                Main.say(c, "Android could not show its question: " + e);
            }
            return;
        }
        String[] names = {"INSTALLED", "FAILURE", "BLOCKED", "ABORTED", "INVALID", "CONFLICT", "STORAGE", "INCOMPATIBLE", "TIMEOUT"};
        String who = i.getStringExtra(PackageInstaller.EXTRA_OTHER_PACKAGE_NAME);
        if (status == PackageInstaller.STATUS_SUCCESS) Main.say(c, "Installed. Press Open.");
        else Main.say(c, "Android refused it.\n\nReason: " + (status > 0 && status < names.length ? names[status] : "code " + status) + "\n"
                + i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE) + (who == null ? "" : "\nBecause of: " + who));
    }
}
