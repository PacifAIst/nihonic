#!/usr/bin/env python3
# Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only
"""Uses the installer on an emulator like a person would: try.py <installer.apk> <apk> <what it should say> <folder for the results>"""
import os, re, subprocess, sys, time
import xml.etree.ElementTree as xml

INSTALLER, APK, WANT, OUT = sys.argv[1:]
ME = "io.github.pacifaist.nihonic.check"
os.makedirs(OUT, exist_ok=True)
report = open(OUT + "/report.txt", "w")

def say(*w):
    line = time.strftime("%H:%M:%S ") + " ".join(map(str, w))
    print(line, flush=True); report.write(line + "\n"); report.flush()

def adb(*a):
    return subprocess.run(("adb",) + a, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=200).stdout.decode("utf-8", "replace").strip()

def sh(c): return adb("shell", c)

def screen():
    for _ in range(4):
        t = sh("rm -f /data/local/tmp/u.xml; uiautomator dump /data/local/tmp/u.xml >/dev/null 2>&1; cat /data/local/tmp/u.xml")
        if "<hierarchy" in t: break
        time.sleep(1)
    else: return []
    found = []
    for e in xml.fromstring(t[t.index("<hierarchy"):]).iter("node"):
        x1, y1, x2, y2 = map(int, re.findall(r"\d+", e.get("bounds")))
        words = e.get("text") or e.get("content-desc") or ("SWITCH" if "Switch" in e.get("class", "") else "")
        if words and y2 > y1: found.append((words, (x1 + x2) // 2, (y1 + y2) // 2))
    return found

say(sh("getprop ro.product.model"), "Android", sh("getprop ro.build.version.release"), sh("getprop ro.product.cpu.abilist"))
say(adb("install", "-r", INSTALLER))
adb("push", APK, "/sdcard/Download/nihonic-voicetest.apk")
sh("content call --method scan_volume --uri content://media --arg external_primary; am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Download/nihonic-voicetest.apk")
sh("input keyevent 82; wm dismiss-keyguard; am start -W -n %s/.Main" % ME); time.sleep(3)
seen, n, ok, end, chosen, roots = None, 0, False, time.time() + 240, False, False
while time.time() < end:
    s = screen(); words = [x[0] for x in s]
    if words != seen:
        n += 1; seen = words; say("screen:", words)
        sh("screencap -p /data/local/tmp/s.png"); adb("pull", "/data/local/tmp/s.png", "%s/%02d.png" % (OUT, n))
    if any(re.search(WANT, w, re.S) for w in words): ok = True; break
    if any(re.search("refused it|It stopped before|not a complete", w) for w in words): break
    ours = "Nihonic installer" in words and "Share this" in words
    def hit(p):
        for f in s:
            if re.search(p, f[0], re.I | re.S):
                say("tap", repr(f[0])); sh("input tap %d %d" % f[1:]); return True
    if ours:
        if not chosen and hit("^choose the apk$"): chosen = True
        elif not chosen: hit("^allow$")
    elif hit("^nihonic-voicetest.apk$"): pass
    elif hit("^(install|update)$"): pass
    elif any("Allow from this source" in w for w in words):
        if not hit("^SWITCH$"): hit("allow from this source")
        time.sleep(2); sh("input keyevent 4")
    elif chosen and not roots and hit("^show roots$"): roots = True
    elif roots and hit("^downloads?$"): roots = False
    time.sleep(3)
say("RESULT", "ok" if ok else "FAIL", "| installed:", sh("pm path io.github.pacifaist.nihonic.voicetest") or "no")
open(OUT + "/log.txt", "w").write("\n".join(l for l in adb("logcat", "-d").splitlines() if re.search("nihonic|AndroidRuntime|PackageInstaller", l))[-60000:])
sys.exit(not ok)
