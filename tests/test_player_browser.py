# اختبار المشغّل في Chrome (يتطلب: pip install websocket-client). يشغّل التلاوة صامتة ويتحقق من التظليل والتوقف والتكرار والترديد والرجوع للإنترنت.
import json, subprocess, time, urllib.request, websocket, sys, os
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
import tempfile; prof=tempfile.mkdtemp()
ch=subprocess.Popen(['google-chrome','--headless=new','--no-sandbox','--disable-gpu','--mute-audio','--autoplay-policy=no-user-gesture-required',
  '--remote-debugging-port=9333',f'--user-data-dir={prof}','--window-size=1300,1000','about:blank'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
try:
    for _ in range(50):
        try: tabs=json.load(urllib.request.urlopen('http://127.0.0.1:9333/json')); break
        except Exception: time.sleep(.2)
    ws=websocket.create_connection([t for t in tabs if t['type']=='page'][0]['webSocketDebuggerUrl']); i=[0]
    def cmd(m,**p):
        i[0]+=1; ws.send(json.dumps({'id':i[0],'method':m,'params':p}))
        while True:
            r=json.loads(ws.recv())
            if r.get('id')==i[0]: return r.get('result',{})
    def ev(js):
        if js.lstrip().startswith(('const','RECITERS')): js='{'+js+'}'
        r=cmd('Runtime.evaluate',expression=js,returnByValue=True,awaitPromise=True)
        if 'exceptionDetails' in r: raise RuntimeError(r['exceptionDetails'])
        return r['result'].get('value')
    cmd('Page.enable'); cmd('Runtime.enable')
    cmd('Page.addScriptToEvaluateOnNewDocument',source="window.__a=[];const _p=HTMLMediaElement.prototype.play;HTMLMediaElement.prototype.play=function(){if(!__a.includes(this))__a.push(this);return _p.call(this)};window.__errs=[];addEventListener('error',e=>__errs.push(String(e.message)));")
    cmd('Page.navigate',url=f'file://{ROOT}/index.html#/surah/114'); time.sleep(1.5)
    A="__a[__a.length-1]"
    st=lambda: ev(f"({{t:{A}.currentTime,p:{A}.paused,src:{A}.src.split('/').slice(-3).join('/'),hl:[...document.querySelectorAll('.quran .ayah.playing')].map(x=>+x.dataset.a),b:!!document.querySelector('.basmala.playing'),s:document.querySelector('#plStatus').textContent}})")
    ok=True
    def check(name,cond,info):
        global ok; ok&=bool(cond); print(('PASS ' if cond else 'FAIL ')+name,'|',info)
    T=json.load(open(f'{ROOT}/js/data-audio.js'.replace('data-audio.js','data-audio.js'))) if False else None
    tm=ev("RECITERS[0].timing[114]")

    # 1) click ayah 2 marker -> plays only ayah 2, highlighted
    ev("document.querySelector('.amark[data-a=\"1\"]').click()"); time.sleep(1.2); s=st()
    check('ayah 2 plays from its start', not s['p'] and tm[1][0]/1000-.1 <= s['t'] <= tm[1][0]/1000+1.5 and s['hl']==[1], s)
    check('default reciter = Rajab, file shipped with the site', s['src']=='recitations/rajab/114.mp3', s['src'])
    time.sleep((tm[1][1]-tm[1][0])/1000); s=st()
    check('stops at end of ayah 2', s['p'] and s['t'] <= tm[2][0]/1000 and s['hl']==[], s)

    # 2) full surah: basmala first, then continuous across ayah boundary
    ev("document.querySelector('[data-pl=toggle]').click()"); time.sleep(1); s=st()
    check('surah starts with basmala highlighted', not s['p'] and s['b'] and s['t']<tm[0][0]/1000, s)
    ev(f"{A}.currentTime={tm[0][1]/1000-.6}"); time.sleep(1.4); s=st()
    check('continues into ayah 2', not s['p'] and s['hl']==[1], s)
    ev("document.querySelector('[data-pl=stop]').click()"); time.sleep(.3); s=st()
    check('stop clears highlight', s['p'] and s['hl']==[], s)

    # 3) repeat x3 on ayah 3
    ev("document.querySelector('[data-rep=\"3\"]').click(); document.querySelector('.amark[data-a=\"2\"]').click()"); time.sleep(1)
    ev(f"{A}.currentTime={tm[2][1]/1000-.4}"); time.sleep(1.0); s=st()
    check('repeat rewinds ayah 3', not s['p'] and s['t'] < tm[2][0]/1000+1.2 and s['hl']==[2] and '٢/٣' in s['s'], s)
    ev("document.querySelector('[data-pl=stop]').click(); document.querySelector('[data-rep=\"1\"]').click()")

    # 4) echo mode: pauses after ayah and shows "دورك"
    ev("const c=document.querySelector('[data-pl=echo]'); c.checked=true; c.dispatchEvent(new Event('change'))")
    ev("document.querySelector('.amark[data-a=\"3\"]').click()"); time.sleep(.8)
    ev("document.querySelector('[data-pl=next]').click()"); time.sleep(.8)  # ayah 5..end
    ev(f"{A}.currentTime={tm[4][1]/1000-.3}"); time.sleep(1.0); s=st()
    check('echo pause after ayah 5 (highlight stays on 5)', s['p'] and 'دورك' in s['s'] and s['hl']==[4], s)
    time.sleep((tm[4][1]-tm[4][0])/1000+.6); s=st()
    check('resumes with ayah 6 after echo', not s['p'] and s['hl']==[5], s)
    ev("{document.querySelector('[data-pl=stop]').click(); const c2=document.querySelector('[data-pl=echo]'); c2.checked=false; c2.dispatchEvent(new Event('change'))}")

    # 4b) last ayah: file ends before official end time -> must still finish cleanly / repeat
    ev("document.querySelector('[data-rep=\"3\"]').click(); document.querySelector('.amark[data-a=\"5\"]').click()"); time.sleep(.8)
    ev(f"{A}.currentTime={A}.duration-.3"); time.sleep(1.0); s=st()
    check('last ayah repeats after file end', not s['p'] and s['hl']==[5] and '٢/٣' in s['s'], s)
    ev(f"document.querySelector('[data-rep=\"1\"]').click(); {A}.currentTime={A}.duration-.3"); time.sleep(1.0); s=st()
    check('last ayah finishes cleanly', s['p'] and s['hl']==[], s)
    ev("document.querySelector('[data-pl=stop]').click()")

    # 5) speed
    ev("document.querySelector('[data-speed=\"0.75\"]').click(); document.querySelector('.amark[data-a=\"0\"]').click()"); time.sleep(.8)
    check('speed 0.75 applied', abs(ev(f"{A}.playbackRate")-.75)<.01, ev(f"{A}.playbackRate"))
    ev("document.querySelector('[data-pl=stop]').click(); document.querySelector('[data-speed=\"1\"]').click()")

    # 6) fallback to internet when local file is missing
    ev("RECITERS.find(r=>r.id==='hudhaifi').local='audio/__missing__/'; const sel=document.querySelector('[data-pl=reciter]'); sel.value='hudhaifi'; sel.dispatchEvent(new Event('change')); document.querySelector('.amark[data-a=\"0\"]').click()")
    for _ in range(30):  # التحميل من الإنترنت قد يستغرق عدة ثوانٍ
        time.sleep(.5); s=st()
        if not s['p']: break
    check('falls back to mp3quran CDN', s['src'].startswith('ali-hudhaifi/r2/') and not s['p'], s)
    ev("document.querySelector('[data-pl=stop]').click()")

    # 7) popover "listen" button on a rule word in another surah + leaving page stops audio
    cmd('Page.navigate',url=f'file://{ROOT}/index.html#/surah/105'); time.sleep(1.5)
    ev("const sel=document.querySelector('[data-pl=reciter]'); sel.value='tarabulsi'; sel.dispatchEvent(new Event('change'))")
    ev("document.querySelector('.quran .t:not(.plain)').click()"); time.sleep(.3)
    ev("document.querySelector('[data-p-listen]').click()"); time.sleep(1); s=st()
    check('popover listen plays that ayah', not s['p'] and len(s['hl'])==1, s)
    ev("location.hash='#/rules'"); time.sleep(.5)
    check('leaving the surah stops audio', ev(f"{A}.paused"), '')
    errs=ev("__errs"); check('no JS errors', not errs, errs)
    print('ALL PASS' if ok else 'SOME FAILED')
finally:
    ch.terminate()
