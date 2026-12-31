#!/usr/bin/env python3
# Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only
"""Installs the app on an emulator, uses it like a person would, and writes down what happened.

    try.py <apk> <folder for the results> [--by-hand]

With a build for emulators (DEBUG=1) it looks into the page, talks to it with a recording, and answers with a pretend AI on this
computer. --by-hand takes the file that phones get, downloads it in Chrome and taps through Android's own installer.
"""
import base64, http.server, json, os, re, subprocess, sys, threading, time, urllib.request, wave
import xml.etree.ElementTree as xml

APK, OUT, BY_HAND = sys.argv[1], sys.argv[2], "--by-hand" in sys.argv
APP, SCREEN = "io.github.pacifaist.kaiwa", "io.github.pacifaist.nihonic.voice.MainActivity"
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

def tap(pattern, wait=1.0):
    f = find(pattern)
    if f: sh("input tap %d %d" % f[1:]); time.sleep(wait)
    return bool(f)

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
    class Files(http.server.SimpleHTTPRequestHandler):
        extensions_map = {"": "application/octet-stream", ".apk": "application/vnd.android.package-archive"}
        def __init__(self, *a): super().__init__(*a, directory=os.path.dirname(os.path.abspath(APK)))
    threading.Thread(target=http.server.ThreadingHTTPServer(("", 8000), Files).serve_forever, daemon=True).start()
    sh('echo "chrome --disable-fre --no-default-browser-check --no-first-run" > /data/local/tmp/chrome-command-line')
    sh("am set-debug-app --persistent com.android.chrome; pm grant com.android.chrome android.permission.POST_NOTIFICATIONS")
    for p in ("com.android.chrome", "com.google.android.documentsui", "com.android.documentsui"): sh("appops set %s REQUEST_INSTALL_PACKAGES allow" % p)
    sh("am start -a android.intent.action.VIEW -n com.android.chrome/com.google.android.apps.chrome.Main -d http://10.0.2.2:8000/" + os.path.basename(APK))
    seen, end, calm = None, time.time() + 420, time.time()
    while time.time() < end:
        s = screen(); words = [x[0] for x in s]
        if words != seen: say("screen:", words); shot("by-hand"); seen = words; calm = time.time()
        # Chrome's little box with "Open" goes away by itself. Then the file is in the list of downloads.
        if time.time() - calm > 25: say("open the downloads"); sh("am start -a android.intent.action.VIEW_DOWNLOADS"); time.sleep(3); tap(r"^nihonic.*apk", 3); calm = time.time()
        if find(r"app installed|n.t installed|not installed|can.t (be )?install|couldn.t|problem parsing", s): break
        for button in (r"^install$", r"^more details$", r"^install (anyway|without scanning)$", r"^don.t send$", r"^download( anyway)?$",
                       r"accept . continue|use without|no thanks|^got it$", r"^open$"):
            f = find(button, s)
            if f:
                say("tap", f[0]); sh("input tap %d %d" % f[1:]); break
        time.sleep(3)

def start(): return sh("am start -W -n %s/%s" % (APP, SCREEN))
def service(): return "VoiceService" in sh("dumpsys activity services " + APP)

# ---- Looking into the page ----

class Eyes:
    """Chrome's own way to look into a page. Only builds for emulators allow it."""
    def __init__(self):
        import websocket
        name = re.findall(r"@(webview_devtools_remote_\d+)", sh("cat /proc/net/unix"))[-1]
        adb("forward", "tcp:9333", "localabstract:" + name)
        page = [p for p in json.load(urllib.request.urlopen("http://127.0.0.1:9333/json", timeout=20)) if "appassets" in p["url"]][0]
        self.ws = websocket.create_connection("ws://127.0.0.1:9333/devtools/page/" + page["id"], timeout=60, suppress_origin=True)
        self.n = 0
    def js(self, code):
        self.n += 1
        self.ws.send(json.dumps({"id": self.n, "method": "Runtime.evaluate", "params": {"expression": code, "returnByValue": True, "awaitPromise": True}}))
        while True:
            r = json.loads(self.ws.recv())
            if r.get("id") == self.n:
                r = r["result"]
                if "exceptionDetails" in r: raise RuntimeError(str(r["exceptionDetails"])[:600])
                return r["result"].get("value")
    def until(self, code, seconds=40):
        end = time.time() + seconds
        while time.time() < end:
            v = self.js(code)
            if v: return v
            time.sleep(.3)

def look():
    for _ in range(40):
        try:
            e = Eyes()
            if e.until("!!document.querySelector('.starter, .answer')", 5): return e
        except Exception as x: err = x
        time.sleep(1)
    say("can't look into the page:", err)

class Ai(http.server.BaseHTTPRequestHandler):
    """An AI with one answer, and a voice with one sentence."""
    spoken = 0
    def reply(self, o):
        b = json.dumps(o).encode()
        self.send_response(200); self.send_header("content-type", "application/json"); self.send_header("content-length", str(len(b))); self.end_headers(); self.wfile.write(b)
    def do_GET(self): self.reply({"data": [{"id": "pretend-1"}]})
    def do_POST(self):
        self.rfile.read(int(self.headers["content-length"])); time.sleep(1)
        if self.path.endswith("/audio/speech"):
            Ai.spoken += 1; b = open(os.path.dirname(os.path.abspath(__file__)) + "/sample.wav", "rb").read()
            self.send_response(200); self.send_header("content-type", "audio/wav"); self.send_header("content-length", str(len(b))); self.end_headers(); self.wfile.write(b); return
        self.reply({"choices": [{"message": {"content": json.dumps({"ja": "そうですね。{散歩|さんぽ}に{行|い}きますか。", "tr": "Yes. Shall we go for a walk?", "fix_ja": "", "fix_why": ""}, ensure_ascii=False)}}]})
    def log_message(self, *a): pass

def talk_to_it():
    threading.Thread(target=http.server.ThreadingHTTPServer(("", 8001), Ai).serve_forever, daemon=True).start()
    p = look()
    if not check(p, "the page is there"): return
    say(p.js("navigator.userAgent"))
    check(p.until("/TinyASR/.test(document.querySelector('.splash .ears')?.innerText ?? '')", 15), "the first page"); time.sleep(3); shot("splash")
    check(p.js("document.querySelector('.steps').getBoundingClientRect().bottom <= document.querySelector('.go').getBoundingClientRect().top"), "how it works is all there")
    p.js("localStorage.setItem('nihonic', JSON.stringify({calm: true, language: 'en', brain: 'local', localUrl: '10.0.2.2:8001', localModel: 'pretend-1', speaker: 'local', sayLocalUrl: '10.0.2.2:8001', mode: 'tap'})); location.reload(); 1")
    time.sleep(3); p = look()
    answers, state = "document.querySelectorAll('.answer').length", "document.getElementById('text').placeholder"
    sound = base64.b64encode(wave.open(os.path.dirname(os.path.abspath(__file__)) + "/sample.wav").readframes(10 ** 7)).decode()
    speak = "NihonicApp.call('pretend', %s); 1" % json.dumps(json.dumps(sound))

    p.js("document.querySelector('.starter').click(); 1")
    check(p.until(answers + " === 1"), "an answer over the network"); time.sleep(1); shot("written")
    p.js("const r = document.querySelector('.answer rt').parentElement.getBoundingClientRect(); document.querySelector('.ja').dispatchEvent(new MouseEvent('click', {clientX: r.x + r.width / 4, clientY: r.bottom - 8, bubbles: true})); 1")
    check(p.until("/walk/.test(document.getElementById('pop').innerText)", 15), "the dictionary knows the word that was touched"); shot("dictionary")
    check(p.js("[...document.querySelectorAll('#brain')].length") == 1 and service(), "ready for the volume key")

    # Hands-free, with the screen off.
    p.js("document.getElementById('mode').click(); 1"); time.sleep(1); shot("hands-free")
    p.js("document.getElementById('mic').click(); 1")
    if check(p.until(state + " === 'Listening…'", 90), "hands-free listens: %s" % p.js(state)):
        p.js(speak); check(p.until(answers + " === 2", 60), "it hears a sentence and answers: %s" % p.js("[...document.querySelectorAll('.mine')].pop().innerText"))
        check(p.until(state + " === 'Listening…'", 60), "and listens again")
        sh("input keyevent 223"); say("screen off for 70 seconds"); time.sleep(70)
        check(service(), "still running after a minute with the screen off")
        mine = "[...document.querySelectorAll('.mine')].slice(2).map(x => x.innerText)"
        if p.js(mine): say("heard although nobody spoke:", p.js(mine))
        n = p.js(answers)
        p.js(speak); check(p.until(answers + " === %d" % (n + 1), 60), "a whole turn with the screen off")
        check(p.until(state + " === 'Listening…'", 60), "and it listens again"); check(Ai.spoken >= 1, "with the voice of a server, asked for once and then kept: %d" % Ai.spoken)
        sh("input keyevent 224"); time.sleep(2); shot("woken"); sh("wm dismiss-keyguard; input keyevent 82"); time.sleep(1); start(); time.sleep(1)
        p.js("document.getElementById('mic').click(); 1"); time.sleep(1.5)
        check(not service(), "stop means stop")

    # Hold, with the volume key and the screen off.
    p.js("document.getElementById('mode').click(); 1"); time.sleep(1.5)
    check(p.js("document.getElementById('mode').title") == "Hold" and service(), "hold is ready")
    sh("input keyevent 223"); time.sleep(3)
    key = threading.Thread(target=volume_down, args=(5,)); key.start(); time.sleep(2); n = p.js(answers); p.js(speak); key.join()
    check(p.until(answers + " === %d" % (n + 1), 60), "a turn with the volume key and the screen off")
    sh("input keyevent 224; wm dismiss-keyguard; input keyevent 82"); time.sleep(1); start(); time.sleep(1); shot("back")

    # Proactive: nobody says a word, the screen is off, and it asks something. Then it hears an answer, and not itself.
    p.js("document.getElementById('mode').click(); 1"); time.sleep(1); shot("proactive"); check(p.js("document.getElementById('mode').title") == "Proactive", "proactive")
    p.js("document.getElementById('mic').click(); 1")
    n, said = p.js(answers), "document.querySelectorAll('.mine').length"; m = p.js(said)
    if check(p.until(state + " === 'Listening…'", 60), "proactive listens"):
        sh("input keyevent 223"); began = time.time()
        check(p.until(answers + " === %d" % (n + 1), 60) and p.js(said) == m, "it asks something by itself with the screen off, after %d s" % (time.time() - began))
        check(p.until(state + " === 'Listening…'", 30), "and listens"); time.sleep(4)
        p.js(speak); check(p.until(said + " > %d" % m, 40), "it hears the answer to its question")
        sh("input keyevent 224; wm dismiss-keyguard; input keyevent 82"); time.sleep(1); start(); time.sleep(1)
        p.js("document.getElementById('mic').click(); 1"); time.sleep(1.5); check(not service(), "and stops")

    # Files, the menu of other apps, and the way out. Now with the voice of the phone.
    p.js("localStorage.setItem('nihonic', JSON.stringify({...JSON.parse(localStorage.getItem('nihonic')), speaker: 'device', mode: 'tap'})); location.reload(); 1"); time.sleep(3); p = look()
    voices = p.js("new Promise(r => { NihonicApp.call('voices', 'null'); document.querySelector('.foot .full').click(); setTimeout(() => r(document.querySelector('.panel').innerText), 1200); })")
    shot("settings"); say("voices:", re.findall(r"Voice .*|There is no .*", voices or ""))
    p.js("document.querySelector('.panel .full:last-child').click(); 1")
    if int(sh("getprop ro.build.version.sdk")) >= 29:
        check(p.until("/Saved/.test(document.getElementById('pop').innerText)", 10), "saves a file"); say(sh("ls /sdcard/Download"))
        if "no Japanese" not in (voices or ""):
            p.js("nihonic('back'); document.querySelector('.acts .named').click(); 1")
            check(p.until("/mp3/.test(document.getElementById('pop').innerText)", 60), "saves an MP3"); say(sh("ls -l /sdcard/Download"))
    p.js("nihonic('back'); nihonic('back'); 1"); sh("am start -a android.intent.action.PROCESS_TEXT -t text/plain -n %s/%s --es android.intent.extra.PROCESS_TEXT 明日行きます" % (APP, SCREEN))
    check(p.until("document.querySelectorAll('.mine').length === 1 && " + answers + " === 1", 30), "text from another app"); shot("from another app")
    p.js("nihonic('back'); 1"); sh("input keyevent 4"); time.sleep(2)
    if APP in front():
        say("still there. The page says", p.js("String(nihonic('back'))"), "focus:", p.js("document.activeElement.id"), "keyboard:", sh("dumpsys input_method | grep -o mInputShown=.*")); sh("input keyevent 4"); time.sleep(2)
    check(APP not in front(), "back leaves the app: " + front()); time.sleep(1)
    check(not service(), "and takes the volume key back")

def touch_it():
    """The file that phones get can't be looked into, so this one uses the screen only."""
    if not check(until("TinyASR", 60), "the first page is there"): say([x[0] for x in screen()]); return
    shot("splash"); tap("^Close$", 2)
    if not check(until("answers: Free", 60), "the page is there"): say([x[0] for x in screen()]); return
    tap("^Dictionary$"); sh("input text taberu"); time.sleep(3); shot("dictionary")
    check(find("to eat"), "the dictionary works"); tap("^Close$"); tap("^Tap$"); shot("hands-free")
    check(find("Hands-free"), "one button changes how to talk")
    tap("^Talk$", 3); shot("permission")
    for _ in range(3):
        if not tap("while using the app|only this time|^allow$", 2): break
    got = until("^Stop$", 180); time.sleep(8); shot("listening"); check(got and service(), "listens: %s" % [x[0] for x in screen()][-3:])
    sh("input keyevent 223"); time.sleep(20); check(service(), "still listening with the screen off"); sh("input keyevent 224; wm dismiss-keyguard")

say(sh("getprop ro.product.model"), "Android", sh("getprop ro.build.version.release"), sh("getprop ro.product.cpu.abilist"), sh("grep MemTotal /proc/meminfo"))
adb("logcat", "-c")
if BY_HAND: install_by_hand()
else:
    for _ in range(3):  # `adb install` sometimes hangs on the oldest emulators
        try: say(adb("install", "-r", APK, timeout=200))
        except subprocess.TimeoutExpired: say("adb install hangs")
        if installed(): break
if not check(installed(), "installed"):
    open(OUT + "/logcat.txt", "w").write("\n".join(l for l in adb("logcat", "-d").splitlines() if re.search("Package|Install|install|verif|nihonic|ActivityTaskManager|START", l))[-60000:])
    sys.exit(1)
for _ in range(4):
    adb("root"); time.sleep(4); adb("wait-for-device")
    if sh("id -u") == "0" or "playstore" in sh("getprop ro.product.name"): break
if not BY_HAND:
    for p in ("RECORD_AUDIO", "POST_NOTIFICATIONS"): sh("pm grant %s android.permission.%s" % (APP, p))
sh("input keyevent 82; wm dismiss-keyguard; svc power stayon true")
say(start()); time.sleep(4); shot("home")
try:
    if find("System WebView"): check(True, "an old WebView gets an explanation")
    elif BY_HAND: touch_it()
    else: talk_to_it()
except Exception as e:
    import traceback
    say(traceback.format_exc()); check(False, "the test itself: " + str(e)[:200]); shot("broken")
open(OUT + "/logcat.txt", "w").write("\n".join(l for l in adb("logcat", "-d").splitlines() if re.search("[Nn]ihonic|chromium|AndroidRuntime|kaiwa|DEBUG|TextToSpeech", l))[-60000:])
crash = [l for l in adb("logcat", "-d", "-b", "crash").splitlines() if l and not l.startswith("---")]
if crash: open(OUT + "/crash.txt", "w").write("\n".join(crash[-300:]))
check(not any(APP in l for l in crash), "no crash of ours")
say("PROBLEMS: %s" % bad if bad else "ALL GOOD")
sys.exit(len(bad))
