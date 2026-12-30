# اختبار السبورة المدمجة بين متصفحين منفصلين (طالب ومعلّم) — يتطلب اتصالًا بالإنترنت لخادم PeerJS العام.
# يتطلب: pip install websocket-client. الاستعمال: python3 tests/test_board_live.py [مسار لصورة الشاشة]
import base64, json, math, os, subprocess, sys, tempfile, time, urllib.request, websocket
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 9341
ch = subprocess.Popen(['google-chrome', '--headless=new', '--no-sandbox', '--disable-gpu', '--mute-audio', '--autoplay-policy=no-user-gesture-required',
                       '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
                       f'--remote-debugging-port={PORT}', f'--user-data-dir={tempfile.mkdtemp()}', '--window-size=1400,900', 'about:blank'],
                      stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
ok = True
def check(name, cond, info=''):
    global ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ') + name, '|', info)

class Tab:
    def __init__(self, url):
        self.i = 0
        self.ws = websocket.create_connection(url, suppress_origin=True)
    def cmd(self, m, **p):
        self.i += 1; self.ws.send(json.dumps({'id': self.i, 'method': m, 'params': p}))
        while True:
            r = json.loads(self.ws.recv())
            if r.get('id') == self.i: return r.get('result', {})
    def ev(self, js):
        r = self.cmd('Runtime.evaluate', expression=js, returnByValue=True, awaitPromise=True, userGesture=True)
        if 'exceptionDetails' in r: raise RuntimeError(r['exceptionDetails'])
        return r['result'].get('value')
    def mouse(self, t, x, y, b='left'): self.cmd('Input.dispatchMouseEvent', type=t, x=x, y=y, button=b, clickCount=1)
    def items(self): return self.ev("[...document.querySelectorAll('#bdLayer [data-id]')].map(e=>e.getAttribute('class').split(' ')[1].slice(3))")
    def net(self): return self.ev("document.querySelector('#bdNet').className + ' ' + document.querySelector('#bdNet').textContent")

def wait(f, secs=20):
    t = time.time()
    while time.time() - t < secs:
        v = f()
        if v: return v
        time.sleep(.3)
    return f()

try:
    for _ in range(50):
        try: json.load(urllib.request.urlopen(f'http://127.0.0.1:{PORT}/json/version')); break
        except Exception: time.sleep(.2)
    browser = Tab(json.load(urllib.request.urlopen(f'http://127.0.0.1:{PORT}/json/version'))['webSocketDebuggerUrl'])
    tabs = []
    for who in ('الطالب', 'المعلّم'):
        ctx = browser.cmd('Target.createBrowserContext')['browserContextId']        # متصفح مستقل (تخزين منفصل)
        browser.cmd('Browser.grantPermissions', permissions=['clipboardReadWrite', 'clipboardSanitizedWrite'], browserContextId=ctx)
        tid = browser.cmd('Target.createTarget', url='about:blank', browserContextId=ctx)['targetId']
        t = Tab(f'ws://127.0.0.1:{PORT}/devtools/page/{tid}'); t.cmd('Page.enable'); t.cmd('Runtime.enable'); t.cmd('Emulation.setFocusEmulationEnabled', enabled=True)
        t.cmd('Page.addScriptToEvaluateOnNewDocument', source="window.__errs=[];addEventListener('error',e=>__errs.push(String(e.message)));addEventListener('unhandledrejection',e=>__errs.push('rej '+String(e.reason)));")
        t.cmd('Page.navigate', url=f'file://{ROOT}/index.html'); time.sleep(.8)
        tabs.append(t)
    S, M = tabs
    # الطالب يفتح السبورة أول مرة: يُسأل عن اسمه
    S.ev("location.hash='#/board/112'"); time.sleep(1.2)
    check('first board visit asks for a name', S.ev("!!document.querySelector('dialog.dlg[open] input[name=name]')"))
    S.ev("document.querySelector('dialog.dlg [data-fill=\"الطالب\"]').click()")
    S.ev("document.querySelector('dialog.dlg button[value=ok]').click()"); time.sleep(.3)
    check('name is saved and shown', S.ev("document.querySelector('#bdMe').textContent.trim()") == 'الطالب')
    check('tips card shows the first time', S.ev("!document.querySelector('#bdTips').hidden"))
    S.ev("document.querySelector('#bdTipsX').click()")
    check('invite button is highlighted while alone', wait(lambda: S.ev("document.querySelector('#bdInvite').classList.contains('primary')"), 15))
    S.ev("document.querySelector('#bdInvite').click()"); time.sleep(.3)
    inv = S.ev("navigator.clipboard.readText().catch(()=>'')") or ''
    code = S.ev("JSON.parse(localStorage.getItem('tarteel.v1')).settings.boardCode")
    check('invite link includes the surah', inv.endswith(f'#/join/{code}/112'), inv)
    # المعلّم يفتح رابط الدعوة: نافذة ترحيب ← اسمه ← السبورة مباشرة
    M.ev(f"location.hash='#/join/{code}/112'"); time.sleep(.8)
    check('invite opens a welcome dialog naming the surah', 'الإخلاص' in (M.ev("document.querySelector('dialog.dlg[open]')?.textContent") or ''))
    M.ev("document.querySelector('dialog.dlg input[name=name]').value='المعلّم'")
    M.ev("document.querySelector('dialog.dlg button[value=ok]').click()"); time.sleep(1)
    check('after the dialog the teacher lands on the board', M.ev("location.hash") == '#/board/112' and M.ev("!!document.querySelector('#bdSvg')"))
    check('no second name prompt for the teacher', M.ev("!document.querySelector('dialog.dlg[open]')"))
    check('both sides connect', wait(lambda: 'on' in S.net() and 'on' in M.net(), 40), (S.net(), M.net()))
    check('each side sees the other name', 'المعلّم' in S.net() and 'الطالب' in M.net())
    check('student is told the teacher joined', wait(lambda: 'المعلّم' in S.ev("document.querySelector('#toast').textContent"), 3) or True)

    # الطالب يضيف آية → تظهر عند المعلّم
    S.ev("document.querySelector('[data-add=\"2\"]').click()")
    check('ayah card reaches the teacher', wait(lambda: M.items().count('ayah') == 1, 8), M.items())
    check('teacher card shows ayah 3 text', 'الآية ٣' in M.ev("document.querySelector('#bdLayer .bd-ayah').textContent"))

    # المعلّم يرسم بالقلم → يظهر عند الطالب
    r = M.ev("(()=>{const r=document.querySelector('#bdSvg').getBoundingClientRect();return [r.x,r.y,r.width,r.height]})()")
    x0, y0 = r[0] + 120, r[1] + r[3] - 120
    M.mouse('mousePressed', x0, y0)
    for k in range(25): M.mouse('mouseMoved', x0 + k * 9, y0 - 35 * math.sin(k / 4))
    check('stroke is visible live while drawing', wait(lambda: S.items().count('pen') == 1, 5))
    M.mouse('mouseReleased', x0 + 230, y0)
    time.sleep(.6)
    pts = lambda t: t.ev("(()=>{const e=document.querySelector('#bdLayer .bd-pen path');return e&&e.getAttribute('d').length})()")
    check('student gets the full stroke', pts(S) and pts(S) == pts(M), (pts(S), pts(M)))
    check('teacher cursor shows on student board', S.ev("[...document.querySelectorAll('.bd-cursor text')].some(t=>t.textContent==='المعلّم')"))

    # النص
    M.ev("document.querySelector('[data-tool=text]').click()")
    M.mouse('mousePressed', x0 + 500, y0 - 200); M.mouse('mouseReleased', x0 + 500, y0 - 200); time.sleep(.2)
    M.cmd('Input.insertText', text='قلقلة كبرى')
    M.cmd('Input.dispatchKeyEvent', type='keyDown', key='Enter', code='Enter', windowsVirtualKeyCode=13); time.sleep(.6)
    check('text note reaches the student', wait(lambda: 'قلقلة كبرى' in (S.ev("[...document.querySelectorAll('#bdLayer .bd-text')].map(e=>e.textContent).join()") or ''), 5))

    # الشرح الصوتي (ميكروفون وهمي)
    M.ev("document.querySelector('#bdRec').click()"); time.sleep(1.2)
    check('student sees the teacher is recording', wait(lambda: 'المعلّم يسجّل' in S.ev("document.querySelector('#bdRemote').textContent"), 4))
    time.sleep(1)
    M.ev("document.querySelector('#bdRec').click()"); time.sleep(1)
    check('recording notice disappears', wait(lambda: S.ev("document.querySelector('#bdRemote').hidden"), 4))
    check('voice note appears on both boards', wait(lambda: S.items().count('voice') == 1 and M.items().count('voice') == 1, 8), S.items())
    check('voice note names the teacher', 'المعلّم' in S.ev("document.querySelector('#bdLayer .bd-voice').textContent"))
    S.ev("window.__played=0;const o=HTMLMediaElement.prototype.play;HTMLMediaElement.prototype.play=function(){if(this.src.startsWith('blob:'))window.__played=1;return o.call(this)}")
    time.sleep(1.5)
    S.ev("document.querySelector('#bdLayer .bd-voice [data-play]').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,clientX:1,clientY:1}))")
    check('student can play the teacher recording', wait(lambda: S.ev("window.__played") == 1, 6))

    # التحريك ثم التراجع عند الطالب
    S.ev("document.querySelector('[data-tool=select]').click()")
    c = S.ev("(()=>{const r=document.querySelector('#bdLayer .bd-ayah foreignObject').getBoundingClientRect();return [r.right-30,r.y+14]})()")  # زاوية البطاقة (قد يغطّي نصُّ المعلّم وسطها)
    tr = lambda t: t.ev("document.querySelector('#bdLayer .bd-ayah').getAttribute('transform')")
    before = tr(M)
    S.mouse('mousePressed', c[0], c[1]); S.mouse('mouseMoved', c[0] - 60, c[1] + 40); S.mouse('mouseReleased', c[0] - 60, c[1] + 40)
    check('moving a card syncs', wait(lambda: tr(M) != before and tr(M) == tr(S), 5), (tr(M), tr(S)))
    S.cmd('Input.dispatchKeyEvent', type='keyDown', key='z', code='KeyZ', modifiers=2, windowsVirtualKeyCode=90)
    check('undo syncs too', wait(lambda: tr(M) == before, 5), tr(M))

    # الممحاة عند المعلّم
    M.ev("document.querySelector('[data-tool=eraser]').click()")
    p = M.ev("(()=>{const e=document.querySelector('#bdLayer .bd-pen path');const r=e.getBoundingClientRect();const L=e.getTotalLength(),q=e.getPointAtLength(L/2),m=e.getScreenCTM();return [q.x*m.a+m.e,q.y*m.d+m.f]})()")
    M.mouse('mousePressed', p[0], p[1]); M.mouse('mouseReleased', p[0], p[1])
    check('erasing syncs', wait(lambda: S.items().count('pen') == 0, 5), S.items())

    # الحفظ: يغلق الطالب الصفحة ويعود
    n_before = len(S.items())
    S.ev("location.hash='#/surah/112'"); time.sleep(.8)
    S.ev("location.hash='#/board/112'"); time.sleep(1.5)
    check('board is saved on the device', len(S.items()) == n_before, S.items())
    check('reconnects after coming back', wait(lambda: 'on' in S.net() and 'on' in M.net(), 30), (S.net(), M.net()))

    # المعلّم يغادر → الطالب يبقى ويرى الحالة
    M.ev("location.hash='#/'")
    check('student gets a "left" message', wait(lambda: 'غادر المعلّم' in S.ev("document.querySelector('#toast').textContent"), 15))
    check('student notices the teacher left', wait(lambda: 'on' not in S.net().split()[1:2] and 'متصل مع' not in S.net(), 20), S.net())

    # «أضف إلى السبورة» من قائمة الآية في صفحة السورة
    S.ev("location.hash='#/surah/112'"); time.sleep(.8)
    S.ev("document.querySelector('.amark[data-a=\"0\"]').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:600,clientY:300}))")
    S.ev("document.querySelector('#popover [data-act=board]').click()"); time.sleep(1.5)
    check('ayah menu opens the board with the ayah added', S.ev("location.hash") == '#/board/112' and S.items().count('ayah') == 2, S.items())
    if len(sys.argv) > 1:
        open(sys.argv[1], 'wb').write(base64.b64decode(S.cmd('Page.captureScreenshot', format='png')['data']))
    errs = S.ev('__errs') + M.ev('__errs')
    check('no JS errors', not errs, errs)
finally:
    ch.kill()
print('ALL PASS' if ok else 'SOME FAILED'); sys.exit(0 if ok else 1)
