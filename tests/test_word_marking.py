# اختبار صفحة تحديد توقيت الكلمات في Chrome (يتطلب: pip install websocket-client).
import json, os, subprocess, tempfile, time, urllib.request, websocket
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ch = subprocess.Popen(['google-chrome', '--headless=new', '--no-sandbox', '--disable-gpu', '--mute-audio', '--autoplay-policy=no-user-gesture-required',
                       '--remote-debugging-port=9334', f'--user-data-dir={tempfile.mkdtemp()}', '--window-size=1300,1000', 'about:blank'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
ok = True
try:
    for _ in range(50):
        try: tabs = json.load(urllib.request.urlopen('http://127.0.0.1:9334/json')); break
        except Exception: time.sleep(.2)
    ws = websocket.create_connection([t for t in tabs if t['type'] == 'page'][0]['webSocketDebuggerUrl']); i = [0]
    def cmd(m, **p):
        i[0] += 1; ws.send(json.dumps({'id': i[0], 'method': m, 'params': p}))
        while True:
            r = json.loads(ws.recv())
            if r.get('id') == i[0]: return r.get('result', {})
    def ev(js):
        r = cmd('Runtime.evaluate', expression='{' + js + '}' if js.startswith('const') else js, returnByValue=True, awaitPromise=True)
        if 'exceptionDetails' in r: raise RuntimeError(r['exceptionDetails'])
        return r['result'].get('value')
    def key(code):
        k = {'Space': ' ', 'Backspace': 'Backspace', 'Enter': 'Enter'}[code]
        for t in ('keyDown', 'keyUp'): cmd('Input.dispatchKeyEvent', type=t, code=code, key=k, windowsVirtualKeyCode={'Space': 32, 'Backspace': 8, 'Enter': 13}[code])
    def check(name, cond, info=''):
        global ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ') + name, '|', info)
    words = lambda: ev("JSON.parse(localStorage.getItem('tarteel.v1')||'{}').words?.[RECITERS[0].id]?.['112'] || {}")
    status = lambda: ev("document.querySelector('#markStatus').textContent")
    cmd('Page.enable'); cmd('Runtime.enable')
    cmd('Page.addScriptToEvaluateOnNewDocument', source="window.__errs=[];addEventListener('error',e=>__errs.push(String(e.message)));")
    cmd('Page.navigate', url=f'file://{ROOT}/index.html#/mark/112'); time.sleep(1.5)
    tm = ev("RECITERS[0].timing[112]")
    check('page shows 4 words for ayah 1', ev("document.querySelectorAll('.mw').length") == 4)

    # آية ١ بأربع كلمات، السرعة الافتراضية ٠٫٧٥ → مدة الآية الفعلية أطول
    dur = (tm[0][1] - tm[0][0] + 400) / 1000 / .75
    key('Space'); time.sleep(.7)
    for _ in range(4): key('Space'); time.sleep(dur / 6)
    check('next word highlighted while marking', ev("document.querySelectorAll('.mw.done').length") == 4)
    time.sleep(dur); w = words()
    check('ayah 1 saved with 4 increasing marks', len(w.get('0', [])) == 4 and w['0'] == sorted(w['0']) and tm[0][0] - 500 <= w['0'][0] <= tm[0][1], w.get('0'))
    check('ayah button turns green', ev("document.querySelector('[data-mai=\"0\"]').classList.contains('ok')"))

    # Enter → الآية التالية؛ تراجع بـ Backspace
    key('Enter'); time.sleep(.3)
    check('Enter moves to ayah 2', ev("document.querySelector('[data-mai=\"1\"]').classList.contains('cur')"))
    key('Space'); time.sleep(.6); key('Space'); time.sleep(.3); key('Backspace'); time.sleep(.2)
    check('undo removes the mark', ev("document.querySelectorAll('.mw.done').length") == 0)
    key('Space'); time.sleep(.8); key('Space')
    time.sleep((tm[1][1] - tm[1][0] + 400) / 1000 / .75 + .5)
    check('ayah 2 saved (2 words)', len(words().get('1', [])) == 2, words().get('1'))

    # زر مُركَّز + مسافة = ضغطة واحدة فقط
    ev("document.querySelector('[data-mai=\"2\"]').click()"); time.sleep(.2)
    ev("document.querySelector('[data-m=start]').click()"); time.sleep(.6)
    ev("document.querySelector('[data-m=tap]').focus()"); key('Space'); time.sleep(.2)
    check('Space on focused button counts once', ev("document.querySelectorAll('.mw.done').length") == 1)
    time.sleep((tm[2][1] - tm[2][0] + 400) / 1000 / .75 + .5)
    check('incomplete ayah is not saved', '2' not in words() and 'لم يُحفظ' in status(), status())

    # المراجعة تظلّل الكلمات
    ev("document.querySelector('[data-mai=\"0\"]').click()"); time.sleep(.2)
    ev("document.querySelector('[data-m=review]').click()"); time.sleep(1.6)
    check('review highlights a word', ev("document.querySelectorAll('.mw.now').length") == 1)
    ev("location.hash='#/surah/112'"); time.sleep(.6)
    check('player settings show progress 2/4', '(٢/٤)' in ev("document.querySelector('a[href=\"#/mark/112\"]').textContent"), ev("document.querySelector('a[href=\"#/mark/112\"]').textContent"))
    check('no JS errors', not ev("__errs"), ev("__errs"))
    print('ALL PASS' if ok else 'SOME FAILED')
finally:
    ch.terminate()
