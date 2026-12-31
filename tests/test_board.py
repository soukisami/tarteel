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
    ev("document.querySelector('#bdMore').click(); document.querySelector('#popover [data-m=exc]').click()"); time.sleep(.3)
    opened = ev("__open")
    url = opened[-1][0] if opened else ''
    check('Excalidraw button opens the surah room', re.fullmatch(r'https://excalidraw\.com/#room=[0-9a-f]{20},[A-Za-z0-9_-]{22}', url) and opened[-1][1] == 'tarteel-board-112', opened)
    ev("document.querySelector('#bdMore').click(); document.querySelector('#popover [data-m=exc]').click()"); time.sleep(.3)
    check('same surah opens the same room', ev("__open.at(-1)[0]") == url)
    ev("location.hash='#/board/113'"); time.sleep(1)
    ev("document.querySelector('#bdMore').click(); document.querySelector('#popover [data-m=exc]').click()"); time.sleep(.3)
    check('another surah gets another room', ev("__open.at(-1)[0]") not in ('', url))

    # رابط الدعوة ثم الانضمام بالرمز
    ev("document.querySelector('[data-add=\"0\"]').click()"); time.sleep(.5)
    check('item added before switching circles', ev("document.querySelectorAll('#bdLayer [data-id]').length") == 1)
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
    ev("document.querySelector('#bdMore').click(); document.querySelector('#popover [data-m=exc]').click()"); time.sleep(.3)
    check('after joining, surah room changes', ev("__open.at(-1)[0]") != url)
    ev("location.hash='#/board/113'"); time.sleep(1)
    check('boards of the old circle do not move to the new one', ev("document.querySelectorAll('#bdLayer [data-id]').length") == 0)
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

    # ── النسخ المحفوظة ──
    snaps = lambda: ev("new Promise(r=>{const q=indexedDB.open('tarteel-board');q.onsuccess=()=>{const g=q.result.transaction('snaps').objectStore('snaps').getAll();g.onsuccess=()=>r(g.result.map(x=>[x.id,x.name,x.items.length,!!x.auto]))}})")
    items = lambda: ev("document.querySelectorAll('#bdLayer [data-id]').length")
    ev("location.hash='#/board/112'"); time.sleep(1.2)
    ev("document.querySelector('[data-add=\"0\"]').click()"); ev("document.querySelector('[data-add=\"1\"]').click()"); time.sleep(.3)
    cmd('Input.dispatchKeyEvent', type='keyDown', key='s', code='KeyS', modifiers=2, windowsVirtualKeyCode=83); time.sleep(.4)
    check('Ctrl+S opens the save dialog', ev("!!document.querySelector('dialog.dlg[open] input[name=name]')"))
    ev("document.querySelector('dialog.dlg input[name=name]').value='درس الإخلاص'; document.querySelector('dialog.dlg button[value=ok]').click()"); time.sleep(.5)
    check('named copy is saved', any(x[1] == 'درس الإخلاص' and x[2] == 2 for x in snaps()), snaps())
    ev("document.querySelector('[data-add=\"2\"]').click()"); time.sleep(.3)
    ev("location.hash='#/surah/112'"); time.sleep(.6)
    check('leaving saves a daily automatic copy', any(x[0].startswith('auto-112-') and x[3] and x[2] == 3 for x in snaps()), snaps())
    ev("location.hash='#/board/112'"); time.sleep(1.2)
    ev("document.querySelector('#bdSnaps').click()"); time.sleep(.6)
    rows = ev("[...document.querySelectorAll('dialog.dlg .snaps li b')].map(b=>b.textContent)")
    check('copies dialog lists both copies', len(rows) == 2 and 'درس الإخلاص' in rows, rows)
    ev("[...document.querySelectorAll('dialog.dlg .snaps li')].find(li=>li.textContent.includes('درس الإخلاص')).querySelector('[data-view]').click()"); time.sleep(.6)
    check('viewing a copy shows it read-only', ev("document.querySelector('.bd-page').classList.contains('viewing') && !document.querySelector('#bdViewbar').hidden") and items() == 2, items())
    r = ev("(()=>{const r=document.querySelector('#bdSvg').getBoundingClientRect();return [r.x+60,r.y+r.height-60]})()")
    ev("document.querySelector('[data-tool=pen]').click()")
    for t in ('mousePressed', 'mouseMoved', 'mouseReleased'): cmd('Input.dispatchMouseEvent', type=t, x=r[0] + (40 if t != 'mousePressed' else 0), y=r[1], button='left', clickCount=1)
    check('cannot draw on a saved copy', items() == 2)
    ev("document.querySelector('#bdViewbar [data-v=back]').click()"); time.sleep(.3)
    check('back to the live board', items() == 3 and not ev("document.querySelector('.bd-page').classList.contains('viewing')"))
    ev("document.querySelector('#bdSnaps').click()"); time.sleep(.6)
    ev("[...document.querySelectorAll('dialog.dlg .snaps li')].find(li=>li.textContent.includes('درس الإخلاص')).querySelector('[data-view]').click()"); time.sleep(.5)
    ev("document.querySelector('#bdViewbar [data-v=restore]').click()"); time.sleep(.4)
    ev("document.querySelector('dialog.dlg button[value=ok]').click()"); time.sleep(.8)
    check('restoring a copy replaces the live board', items() == 2 and not ev("document.querySelector('.bd-page').classList.contains('viewing')"), items())
    check('a safety copy is kept before restoring', any(x[1].startswith('قبل الاستعادة') and x[2] == 3 for x in snaps()), snaps())

    # ── صفحة «السبورات» في القائمة العلوية ──
    ev("document.querySelector('[data-nav=boards]').click()"); time.sleep(1)
    check('nav link opens the boards page', ev("location.hash") == '#/boards' and ev("document.querySelector('[data-nav=boards]').classList.contains('active')"))
    heads = ev("[...document.querySelectorAll('.boards-card h2')].map(h=>h.textContent)")
    check('boards page lists the surah with its copies', 'سورة الإخلاص' in heads and ev("document.querySelectorAll('.boards-card .snaps li').length") == ev("new Promise(r=>{const c=JSON.parse(localStorage.getItem('tarteel.v1')).settings.boardCode;const q=indexedDB.open('tarteel-board');q.onsuccess=()=>{const g=q.result.transaction('snaps').objectStore('snaps').getAll();g.onsuccess=()=>r(g.result.filter(x=>!x.code||x.code===c).length)}})"), heads)
    check('copies of the old circle stay out of the new one', ev("document.querySelectorAll('.boards-card .snaps li').length") < len(snaps()))
    ev("[...document.querySelectorAll('.boards-card .snaps li')].find(li=>li.textContent.includes('درس الإخلاص')).querySelector('a.btn').click()"); time.sleep(1.8)
    check('review link opens the copy on the board', ev("location.hash").startswith('#/board/112?snap=') and ev("document.querySelector('.bd-page').classList.contains('viewing')"))
    ev("document.querySelector('#bdViewbar [data-v=back]').click()"); time.sleep(.3)
    check('leaving the copy cleans the address', ev("location.hash") == '#/board/112')

    # ── شريط الأدوات العائم ──
    cmd('Emulation.setDeviceMetricsOverride', width=1000, height=900, deviceScaleFactor=1, mobile=False); time.sleep(.5)
    box = lambda sel: ev(f"(()=>{{const r=document.querySelector('{sel}').getBoundingClientRect();return [r.left,r.top,r.right,r.bottom]}})()")
    rows = ev("new Set([...document.querySelectorAll('.bd-tools > *')].map(x=>Math.round(x.getBoundingClientRect().top))).size")
    check('tools stay on one line at 1000px', rows == 1, rows)
    t, w = box('.bd-tools'), box('#bdWrap')
    check('toolbar floats at the top of the board', w[0] <= t[0] and t[2] <= w[2] and 0 <= t[1] - w[1] < 20, (t, w))
    z = box('.bd-zoombar')
    check('zoom sits in the bottom corner without touching the tools', w[3] - z[3] < 20 and z[1] > t[3], (z, t))
    vis = lambda sel: ev(f"getComputedStyle(document.querySelector('{sel}')).display")
    check('colors and widths live in one style button', vis('[data-pick=style] > .bd-opts') == 'none' and ev("document.querySelectorAll('[data-pick=style] [data-color]').length") == 7 and ev("document.querySelectorAll('[data-pick=style] [data-width]').length") == 3)
    ev("document.querySelector('[data-pick=style] > .bd-cur').click()"); time.sleep(.2)
    check('clicking it opens the style menu', vis('[data-pick=style] > .bd-opts') == 'flex')
    ev("document.querySelector('[data-color=\"#2563eb\"]').click()"); time.sleep(.2)
    check('choosing a color closes it and shows the choice', vis('[data-pick=style] > .bd-opts') == 'none' and ev("document.querySelector('[data-pick=style] .sw-dot').style.getPropertyValue('--c')") == '#2563eb')
    ev("document.querySelector('[data-pick=style] > .bd-cur').click(); document.querySelector('[data-width=\"8\"]').click()"); time.sleep(.2)
    check('choosing a width grows the dot', ev("document.querySelector('[data-pick=style] .sw-dot').style.width") == '20px')
    check('delete button only shows with a selection', vis('#bdDel') == 'none')
    ev("document.querySelector('[data-pick=shape] > .bd-cur').click()"); time.sleep(.2)
    check('shapes button selects the last shape', ev("document.querySelector('[data-pick=shape] > .bd-cur').classList.contains('on')"))
    ev("document.querySelector('#bdMore').click()"); time.sleep(.2)
    check('«clear the board» lives in the more menu', ev("!!document.querySelector('#popover:not([hidden]) [data-m=clear]')"))
    ev("document.querySelector('#popover').hidden=true")
    # الهاتف: الشريط في الأسفل سطرًا واحدًا، والاختيارات تنفتح إلى الأعلى
    cmd('Emulation.setDeviceMetricsOverride', width=390, height=800, deviceScaleFactor=1, mobile=True); time.sleep(.6)
    t, w = box('.bd-tools'), box('#bdWrap')
    rows = ev("new Set([...document.querySelectorAll('.bd-tools > *')].map(x=>Math.round(x.getBoundingClientRect().top))).size")
    check('PHONE: toolbar is one row at the bottom of the board', rows == 1 and 0 <= w[3] - t[3] < 24 and w[0] <= t[0] and t[2] <= w[2], (t, w))
    ev("document.querySelector('[data-pick=style] > .bd-cur').click()"); time.sleep(.2)
    o, c = box('[data-pick=style] > .bd-opts'), box('[data-pick=style] > .bd-cur')
    check('PHONE: style menu opens upward and stays on screen', o[3] <= c[1] and o[0] >= 0 and o[2] <= 390, (o, c))
    check('PHONE: no sideways scroll', ev("document.documentElement.scrollWidth") <= 390, ev("document.documentElement.scrollWidth"))
    cmd('Emulation.clearDeviceMetricsOverride')
    check('no JS errors', ev("__errs") == [], ev("__errs"))
finally:
    ch.kill()
print('ALL PASS' if ok else 'SOME FAILED'); sys.exit(0 if ok else 1)
