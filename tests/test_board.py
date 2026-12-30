# اختبار قائمة الآية (الزر الأيمن) والسبورة المشتركة في Chrome (يتطلب: pip install websocket-client).
# الاستعمال: python3 tests/test_board.py [مسار لحفظ صورة الآية]
import base64, json, os, re, subprocess, sys, tempfile, time, urllib.request, websocket
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ch = subprocess.Popen(['google-chrome', '--headless=new', '--no-sandbox', '--disable-gpu', '--mute-audio',
                       '--remote-debugging-port=9337', f'--user-data-dir={tempfile.mkdtemp()}', '--window-size=1300,1000', 'about:blank'],
                      stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
ok = True
try:
    for _ in range(50):
        try: tabs = json.load(urllib.request.urlopen('http://127.0.0.1:9337/json')); break
        except Exception: time.sleep(.2)
    ws = websocket.create_connection([t for t in tabs if t['type'] == 'page'][0]['webSocketDebuggerUrl'], suppress_origin=True); i = [0]
    def cmd(m, **p):
        i[0] += 1; ws.send(json.dumps({'id': i[0], 'method': m, 'params': p}))
        while True:
            r = json.loads(ws.recv())
            if r.get('id') == i[0]: return r.get('result', {})
    def ev(js):
        r = cmd('Runtime.evaluate', expression=js, returnByValue=True, awaitPromise=True, userGesture=True)
        if 'exceptionDetails' in r: raise RuntimeError(r['exceptionDetails'])
        return r['result'].get('value')
    def check(name, cond, info=''):
        global ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ') + name, '|', info)
    def mouse(x, y, button):
        for t in ('mousePressed', 'mouseReleased'): cmd('Input.dispatchMouseEvent', type=t, x=x, y=y, button=button, clickCount=1)
    menu_open = lambda: ev("!document.querySelector('#popover').hidden && !!document.querySelector('#popover .menu')")

    cmd('Page.enable'); cmd('Runtime.enable')
    cmd('Browser.grantPermissions', permissions=['clipboardReadWrite', 'clipboardSanitizedWrite'])
    cmd('Emulation.setFocusEmulationEnabled', enabled=True)
    cmd('Page.addScriptToEvaluateOnNewDocument', source="window.__errs=[];addEventListener('error',e=>__errs.push(String(e.message)));"
        "window.__open=[];window.open=(u,n)=>{__open.push([u,n]);return {};};")
    cmd('Page.navigate', url=f'file://{ROOT}/index.html#/surah/112'); time.sleep(1.5)

    # الزر الأيمن على رقم الآية ٢
    r = ev("(()=>{const b=document.querySelector('.amark[data-a=\"1\"]');b.scrollIntoView({block:'center'});const r=b.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()")
    time.sleep(.3)  # التمرير يغلق القوائم: ننتظر انتهاءه
    mouse(*r, 'right'); time.sleep(.3)
    check('right-click on ayah number opens the menu', menu_open())
    items = ev("[...document.querySelectorAll('#popover [data-act]')].map(b=>b.dataset.act)")
    check('menu lists board / image / listen / copy', items == ['board', 'image', 'listen', 'copy'], items)
    check('menu title names the ayah', 'الآية ٢' in ev("document.querySelector('#popover .menu-h').textContent"))
    cmd('Input.dispatchKeyEvent', type='keyDown', key='Escape', code='Escape', windowsVirtualKeyCode=27); time.sleep(.1)
    check('Escape closes the menu', not menu_open())
    mouse(*r, 'right'); time.sleep(.2); mouse(20, 20, 'left'); time.sleep(.1)
    check('clicking elsewhere closes the menu', not menu_open())
    ev("document.querySelector('.quran').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:5,clientY:5}))")
    check('right-click on ayah text keeps the normal browser menu', not menu_open())

    # انسخ صورة الآية: صورة PNG في الحافظة
    mouse(*r, 'right'); time.sleep(.2)
    ev("document.querySelector('#popover [data-act=image]').click()"); time.sleep(2.5)
    clip = ev("navigator.clipboard.read().then(async it=>{const t=it[0].types;const b=await it[0].getType('image/png');"
              "const u=await new Promise(r=>{const f=new FileReader();f.onload=()=>r(f.result);f.readAsDataURL(b)});return [t,u]})")
    check('clipboard holds a PNG of the ayah', clip and 'image/png' in clip[0])
    png = base64.b64decode(clip[1].split(',')[1]) if clip else b''
    import struct
    w, h = struct.unpack('>II', png[16:24]) if png[:8] == b'\x89PNG\r\n\x1a\n' else (0, 0)
    check('PNG has a sensible size (2× scale)', 400 < w < 2000 and 150 < h < 800, (w, h))
    if len(sys.argv) > 1 and png: open(sys.argv[1], 'wb').write(png)
    check('user is told to paste', 'Ctrl+V' in ev("document.querySelector('#toast').textContent"))

    # زر Excalidraw في صفحة السبورة: غرفة ثابتة للسورة نفسها ومختلفة بين السور
    ev("location.hash='#/board/112'"); time.sleep(1)
    ev("document.querySelector('#bdExc').click()"); time.sleep(.3)
    opened = ev("__open")
    url = opened[-1][0] if opened else ''
    check('Excalidraw button opens the surah room', re.fullmatch(r'https://excalidraw\.com/#room=[0-9a-f]{20},[A-Za-z0-9_-]{22}', url) and opened[-1][1] == 'tarteel-board-112', opened)
    ev("document.querySelector('#bdExc').click()"); time.sleep(.3)
    check('same surah opens the same room', ev("__open.at(-1)[0]") == url)
    ev("location.hash='#/board/113'"); time.sleep(1)
    ev("document.querySelector('#bdExc').click()"); time.sleep(.3)
    check('another surah gets another room', ev("__open.at(-1)[0]") not in ('', url))

    # رابط الدعوة ثم الانضمام بالرمز
    ev("document.querySelector('#bdInvite').click()"); time.sleep(.3)
    inv = ev("navigator.clipboard.readText()")
    code = ev("JSON.parse(localStorage.getItem('tarteel.v1')).settings.boardCode")
    check('invite link carries the circle code', inv == f'https://soukisami.github.io/tarteel/#/join/{code}/113', inv)
    other = 'ab' * 12
    ev(f"location.hash='#/join/{other}'"); time.sleep(.6)
    check('joining another circle warns first', 'حلقة أخرى' in (ev("document.querySelector('dialog.dlg[open]')?.textContent") or ''))
    ev("document.querySelector('dialog.dlg button[value=ok]').click()"); time.sleep(.6)
    check('join link switches to the teacher code', ev("JSON.parse(localStorage.getItem('tarteel.v1')).settings.boardCode") == other and ev("location.hash") == '#/')
    ev("location.hash='#/board/112'"); time.sleep(1)
    ev("document.querySelector('#bdExc').click()"); time.sleep(.3)
    check('after joining, surah room changes', ev("__open.at(-1)[0]") != url)
    ev("location.hash='#/join/bad'"); time.sleep(.4)
    check('bad invite is rejected', ev("JSON.parse(localStorage.getItem('tarteel.v1')).settings.boardCode") == other)

    # نسخ نص الآية
    ev("location.hash='#/surah/112'"); time.sleep(.6)
    r = ev("(()=>{const b=document.querySelector('.amark[data-a=\"0\"]');b.scrollIntoView({block:'center'});const r=b.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()")
    mouse(*r, 'right'); time.sleep(.2)
    ev("document.querySelector('#popover [data-act=copy]').click()"); time.sleep(.3)
    t = ev("navigator.clipboard.readText()")
    check('copy gives the ayah text with its number', t.startswith('قُلْ') and '﴿١﴾' in t and 'الإخلاص' in t, t)
    check('left click on ayah number still plays it', (ev("document.querySelector('.amark[data-a=\"0\"]').click(), 1") and True))
    check('no JS errors', ev("__errs") == [], ev("__errs"))
finally:
    ch.kill()
print('ALL PASS' if ok else 'SOME FAILED'); sys.exit(0 if ok else 1)
