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
sh('settings put global verifier_verify_adb_installs 1')
for f,label in (('old.apk','check-0.2-that-failed'),('new.apk','check-0.4')):
    adb('logcat','-c'); adb('push',f,'/data/local/tmp/'+f); adb('push',f,'/sdcard/Download/'+f)
    sh('content call --method scan_volume --uri content://media --arg external_primary'); time.sleep(2)
    for p in ('com.google.android.documentsui','com.android.documentsui','com.android.shell'): sh('appops set %s REQUEST_INSTALL_PACKAGES allow'%p)
    say('installer:',sh('cmd package resolve-activity --brief -a android.intent.action.VIEW -t application/vnd.android.package-archive -d content://media/external/downloads/1'))
    sh('am force-stop com.google.android.documentsui'); sh('am start -a android.intent.action.VIEW_DOWNLOADS'); time.sleep(6); shot(label+'-files')
    f1=[x for x in nodes() if f.split('.')[0] in x[0]]; say('files:',f1)
    if f1:
        sh('input tap %d %d'%(f1[0][1],f1[0][2]-160)); time.sleep(5); say('front',front())
        if 'documentsui' in front(): sh('input tap %d %d'%f1[0][1:]); time.sleep(5); say('front',front())
    if 'documentsui' in front():
        row=sh('content query --uri content://media/external/downloads --projection _id:_display_name'); say(row)
        i=re.search(r'_id=(\d+), _display_name='+f,row)
        if i: say(sh('am start -W -a android.intent.action.INSTALL_PACKAGE -t application/vnd.android.package-archive -d content://media/external/downloads/%s --grant-read-uri-permission'%i[1])); time.sleep(5); say('front',front())
    follow(label)
    say('RESULT',label,sh('pm path io.github.pacifaist.nihonic.voice') or 'NOT INSTALLED')
    open('out/log-%s.txt'%label,'w').write('\n'.join(l for l in adb('logcat','-d').splitlines() if re.search(r'START u0|nstall|erif|nihonic|Finsky.*(PSIC|Protect|erify)',l))[-90000:])
    sh('pm uninstall io.github.pacifaist.nihonic.voice; input keyevent 3')
