import subprocess,time,re,os,sys
import xml.etree.ElementTree as xml
os.makedirs('out',exist_ok=True); rep=open('out/report.txt','w')
def say(*a):
    l=time.strftime('%H:%M:%S ')+' '.join(map(str,a)); print(l,flush=True); rep.write(l+'\n'); rep.flush()
def adb(*a,t=300): return subprocess.run(('adb',)+a,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,timeout=t).stdout.decode('utf-8','replace').strip()
def sh(c): return adb('shell',c)
n=0
def shot(x):
    global n; n+=1; sh('screencap -p /data/local/tmp/s.png'); adb('pull','/data/local/tmp/s.png','out/%02d-%s.png'%(n,x))
def nodes():
    sh('rm -f /data/local/tmp/u.xml; uiautomator dump /data/local/tmp/u.xml'); t=sh('cat /data/local/tmp/u.xml')
    if '<hierarchy' not in t: return []
    r=[]
    for e in xml.fromstring(t[t.index('<hierarchy'):]).iter('node'):
        w=e.get('text') or e.get('content-desc'); a=list(map(int,re.findall(r'\d+',e.get('bounds'))))
        if w: r.append((w,(a[0]+a[2])//2,(a[1]+a[3])//2))
    return r
def front(): return sh('dumpsys window | grep mCurrentFocus | head -1').split('{')[-1]
def follow(what):
    seen=None; end=time.time()+100
    while time.time()<end:
        s=nodes(); w=[x[0] for x in s]
        if w!=seen: say(what,front(),w); shot(what); seen=w
        if any(re.search(r"app installed|n.t installed|not installed|can.t be installed|couldn.t",x,re.I) for x in w): return
        for b in (r'^install$',r'^more details$',r'^install anyway$',r'^install without scanning$',r'^don.t send$',r'^ok$'):
            f=[x for x in s if re.search(b,x[0],re.I)]
            if f: say('tap',f[0][0]); sh('input tap %d %d'%f[0][1:]); break
        time.sleep(3)
say(sh('getprop ro.build.fingerprint'),'root?',adb('root'))
import threading,http.server
class H(http.server.SimpleHTTPRequestHandler):
    extensions_map={**http.server.SimpleHTTPRequestHandler.extensions_map,'.apk':'application/vnd.android.package-archive'}
threading.Thread(target=http.server.HTTPServer(('',8000),H).serve_forever,daemon=True).start()
sh('echo "chrome --disable-fre --no-default-browser-check --no-first-run" > /data/local/tmp/chrome-command-line; am set-debug-app --persistent com.android.chrome')
sh('appops set com.android.chrome REQUEST_INSTALL_PACKAGES allow; pm grant com.android.chrome android.permission.POST_NOTIFICATIONS')
def drive(what,done,secs,buttons):
    seen=None; end=time.time()+secs
    while time.time()<end:
        s=nodes(); w=[x[0] for x in s]
        if w!=seen: say(what,front(),w); shot(what); seen=w
        if any(re.search(done,x,re.I) for x in w): return True
        for b in buttons:
            f=[x for x in s if re.search(b,x[0],re.I)]
            if f: say('tap',f[0][0]); sh('input tap %d %d'%f[0][1:]); break
        time.sleep(2)
for f,label in (('old.apk','check02'),('new.apk','check04')):
    adb('logcat','-c')
    sh('am start -a android.intent.action.VIEW -n com.android.chrome/com.google.android.apps.chrome.Main -d http://10.0.2.2:8000/'+f); time.sleep(12)
    ok=drive(label+'-chrome',r'do you want to install|install this app',70,(r'accept & continue',r'no thanks',r'use without',r'^got it$',r'^more$',r'download anyway',r'^continue$',r'^keep$',r'^download$',r'^open$'))
    if not ok:
        sh('am start -a android.intent.action.VIEW_DOWNLOADS'); time.sleep(5)
        x=[y for y in nodes() if f.split('.')[0] in y[0]]; say('files',x)
        if x: sh('input tap %d %d'%x[-1][1:]); time.sleep(5)
    drive(label+'-install',r"app installed|n.t installed|not installed|can.t be installed|couldn.t|can.t install",120,(r'^install$',r'^more details$',r'^install anyway$',r'^install without scanning$',r'^don.t send$'))
    say('RESULT',label,sh('pm path io.github.pacifaist.nihonic.voice') or 'NOT INSTALLED')
    open('out/log-%s.txt'%label,'w').write('\n'.join(l for l in adb('logcat','-d').splitlines() if re.search(r'START u0|nstall|erif|nihonic',l))[-90000:])
    sh('pm uninstall io.github.pacifaist.nihonic.voice; input keyevent 3')
