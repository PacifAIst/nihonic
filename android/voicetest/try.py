#!/usr/bin/env python3
# Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only
"""Installs the voice test on an emulator, uses it like a person would, and writes down what happened.

    try.py <apk> <folder for the results> [--by-hand]

--by-hand opens the APK from the Files app and taps through Android's own installer, instead of `adb install`.
"""
import os, re, subprocess, sys, time
import xml.etree.ElementTree as xml

APK, OUT, BY_HAND = sys.argv[1], sys.argv[2], "--by-hand" in sys.argv
APP = "io.github.pacifaist.nihonic.voice"
os.makedirs(OUT, exist_ok=True)
report = open(OUT + "/report.txt", "w")
bad = []

def say(*w):
    line = time.strftime("%H:%M:%S ") + " ".join(map(str, w))
    print(line, flush=True); report.write(line + "\n"); report.flush()

def check(ok, what):
    say("ok  " if ok else "FAIL", what)
    if not ok: bad.append(what)
    return ok

def adb(*a, timeout=300):
    r = subprocess.run(("adb",) + a, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=timeout)
    return r.stdout.decode("utf-8", "replace").strip()

def sh(c, **k): return adb("shell", c, **k)

n = 0
def shot(name):
    global n; n += 1
    sh("screencap -p /data/local/tmp/s.png"); adb("pull", "/data/local/tmp/s.png", "%s/%02d-%s.png" % (OUT, n, name))

def screen():
    """[(text, x, y)] of all that can be read on the screen."""
    for _ in range(4):
        sh("rm -f /data/local/tmp/u.xml; uiautomator dump /data/local/tmp/u.xml")
        t = sh("cat /data/local/tmp/u.xml")
        if "<hierarchy" in t: break
        time.sleep(1)
    else: return []
    found = []
    for e in xml.fromstring(t[t.index("<hierarchy"):]).iter("node"):
        words = e.get("text") or e.get("content-desc")
        x1, y1, x2, y2 = map(int, re.findall(r"\d+", e.get("bounds")))
        if words and y2 > y1: found.append((words, (x1 + x2) // 2, (y1 + y2) // 2))
    return found

def find(pattern, at=None):
    for f in at if at is not None else screen():
        if re.search(pattern, f[0], re.I): return f

def tap(pattern, scroll=0, wait=1.0):
    for i in range(scroll + 1):
        f = find(pattern)
        if f:
            sh("input tap %d %d" % f[1:]); time.sleep(wait); return True
        w, h = map(int, re.findall(r"(\d+)x(\d+)", sh("wm size"))[-1])
        sh("input swipe %d %d %d %d 300" % (w // 2, h * 3 // 4, w // 2, h // 3)); time.sleep(.7)
    return False

def top():
    w, h = map(int, re.findall(r"(\d+)x(\d+)", sh("wm size"))[-1])
    for _ in range(5): sh("input swipe %d %d %d %d 120" % (w // 2, h // 3, w // 2, h * 9 // 10))
    time.sleep(.7)

def until(pattern, seconds):
    end = time.time() + seconds
    while time.time() < end:
        broken = find("(system ui|webview|launcher|process system).*(stopped|stopping|responding)")
        if broken: say("the emulator itself crashed:", broken[0]); tap("close app|^ok$|^wait$")
        f = find(pattern)
        if f: return f[0]
        time.sleep(1)

def installed(): return "package:" in sh("pm path " + APP)

def front(): return sh("dumpsys window | grep mCurrentFocus | head -1").split("{")[-1].strip("}")

VOLUME = None
def volume_down(seconds):
    """The real key, as the hardware reports it. `input keyevent` takes another way when the screen is off."""
    global VOLUME
    if not VOLUME:
        dev = None
        for l in sh("getevent -pl").splitlines():
            if l.startswith("add device"): dev = l.split()[-1]
            if "KEY_VOLUMEDOWN" in l: VOLUME = dev; break
        say("volume key on", VOLUME)
    sh("sendevent {0} 1 114 1; sendevent {0} 0 0 0; sleep {1}; sendevent {0} 1 114 0; sendevent {0} 0 0 0".format(VOLUME, seconds))

def install_by_hand():
    name = os.path.basename(APK)
    adb("push", APK, "/sdcard/Download/" + name)
    sh("content call --method scan_volume --uri content://media --arg external_primary")
    for files in ("com.google.android.documentsui", "com.android.documentsui"):
        sh("appops set %s REQUEST_INSTALL_PACKAGES allow" % files)
    sh("am start -a android.intent.action.VIEW_DOWNLOADS"); time.sleep(5)
    shot("files")
    if not tap(re.escape(name.split(".")[0]), scroll=2, wait=6): return say("the file is not in the list:", [s[0] for s in screen()])
    say("in front:", front())
    if "documentsui" in front():
        # The Files app only selected it. Ask the installer directly, with the same kind of address that a browser uses.
        shot("only-selected")
        row = sh("content query --uri content://media/external/downloads --projection _id:_display_name | grep " + name)
        id = re.search(r"_id=(\d+)", row)
        say(sh("am start -a android.intent.action.VIEW -t application/vnd.android.package-archive -d content://media/external/downloads/%s --grant-read-uri-permission" % (id.group(1) if id else "?")))
        time.sleep(5); say("in front:", front())
    seen = None
    for _ in range(60):
        s = screen(); words = [x[0] for x in s]
        if words != seen:
            say("installer says:", words); shot("installer"); seen = words
        if find(r"app installed|app (was)?n.t installed|app not installed|can.t install|couldn.t", s): break
        for button in (r"^install$", r"^more details$", r"^install anyway$", r"^don.t send$", r"^update$", r"^continue$"):
            f = find(button, s)
            if f:
                say("tap", f[0]); sh("input tap %d %d" % f[1:]); break
        time.sleep(3)
        if installed() and not find("installing", s): break

def log(): return [dict(p.split("=", 1) for p in l.split("\t") if "=" in p) for l in sh("cat /data/data/%s/files/test.log" % APP).splitlines() if l.startswith("t=")]

def session(mode):
    top()
    check(tap("^%s$" % mode, 4), "choose " + mode)
    top()
    tap("^start$", 1)
    got = until("listening|key and talk|went wrong|refused", 90)
    shot(mode)
    ok = check(got and re.search("listening|key and talk", got, re.I), "%s starts: %s" % (mode, got))
    if not ok: top(); tap("^stop$", 1, 2)
    return ok

say(sh("getprop ro.product.model"), "Android", sh("getprop ro.build.version.release"), sh("getprop ro.product.cpu.abilist"), sh("grep MemTotal /proc/meminfo"))
adb("logcat", "-c")
if BY_HAND: install_by_hand()
else: say(adb("install", APK))
if not check(installed(), "installed"):
    open(OUT + "/logcat.txt", "w").write("\n".join(l for l in adb("logcat", "-d").splitlines() if re.search("Package|Install|install|verif|nihonic|ActivityTaskManager|START", l))[-60000:])
    sys.exit(1)

for _ in range(4):
    adb("root"); time.sleep(4); adb("wait-for-device")
    root = sh("id -u") == "0"
    if root or "playstore" in sh("getprop ro.product.name"): break
say("can read the log of the app:", root)
for p in ("RECORD_AUDIO", "POST_NOTIFICATIONS"): sh("pm grant %s android.permission.%s" % (APP, p))
sh("input keyevent 82; wm dismiss-keyguard")
sh("am start -W -n %s/.MainActivity" % APP); time.sleep(3)
shot("home")
check(find("^Nihonic$"), "the app opens")
if find("small check"):
    say([s[0] for s in screen()]); sys.exit(len(bad))

check(tap("^self-test", 5, 2), "press self-test")
got = until("works:|different:|failed:", 180)
shot("self-test")
check(got and "works" in got.lower(), "self-test: " + str(got))
t = [s[0] for s in screen()]
tap("donate", 4, 3); shot("donate"); check(APP not in front(), "donate: " + front()); 
for p in ("com.android.chrome", "org.chromium.webview_shell"): sh("am force-stop " + p)
sh("input keyevent 4"); time.sleep(1)
if find("has stopped|keeps stopping|isn.t responding"): say("the emulator itself crashed:", [x[0] for x in screen()]); tap("close app|^ok$|^wait$")
sh("am start -n %s/.MainActivity" % APP); time.sleep(2)

if session("Hands-free"):
    sh("input keyevent 223"); say("screen off for 65 seconds"); time.sleep(65)
    alive = "VoiceService" in sh("dumpsys activity services " + APP)
    sh("input keyevent 224"); time.sleep(2); shot("woken")
    check(alive, "still running after a minute with the screen off")
    if root:
        beats = [b for b in log() if b.get("k") == "beat" and b.get("screen") == "off"]
        check(len(beats) >= 5 and all(int(b["heard"]) > 90 for b in beats), "microphone kept going: heard %s %%, zeros %s %%, %s MB" % tuple([b[k] for b in beats] for k in ("heard", "zeros", "mb")))
    sh("wm dismiss-keyguard; input keyevent 82"); time.sleep(1)
    sh("am start -n %s/.MainActivity" % APP); time.sleep(2); top(); tap("^stop$", 1, 2)

if session("Hold"):
    sh("input keyevent 25"); time.sleep(1); sh("input keyevent 25"); time.sleep(2)
    shot("window key")
    sh("input keyevent 223"); time.sleep(4)
    if root:
        for _ in range(2): volume_down(1.5); time.sleep(3)
        off = [k["from"] + " " + k["what"] for k in log() if k.get("k") == "key" and k["screen"] == "off"]
        check(any("press" in k for k in off), "volume key with the screen off: %s" % off)
        turns = [t for t in log() if t.get("k") == "turn" and t["screen"] == "off"]
        check(turns, "and each press makes a recording: %s ms" % [t["audio"] for t in turns])
    sh("input keyevent 224; wm dismiss-keyguard; input keyevent 82"); time.sleep(1)
    sh("am start -n %s/.MainActivity" % APP); time.sleep(2); top(); tap("^stop$", 1, 2)

if root:
    open(OUT + "/test.log", "w").write(sh("cat /data/data/%s/files/test.log" % APP))
crash = [l for l in adb("logcat", "-d", "-b", "crash").splitlines() if l and not l.startswith("---")]
if crash: open(OUT + "/crash.txt", "w").write("\n".join(crash[-300:]))
check(not any(APP in l for l in crash), "no crash of ours")
say("PROBLEMS: %s" % bad if bad else "ALL GOOD")
sys.exit(len(bad))
