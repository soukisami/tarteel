# اختبار حفظ السبورات في الحساب: العناصر والنسخ والتسجيلات الصوتية عبر Supabase — بلا اتصال مباشر (PeerJS معطَّل عمدًا).
# يتطلب ثلاثة حسابات مؤكَّدة: معلّم وطالب مرتبطان، وحساب ثالث غير مرتبط بهما:
#   TARTEEL_TEACHER=email:pw TARTEEL_STUDENT=email:pw TARTEEL_OTHER=email:pw python3 tests/test_board_cloud.py
# يحذف ما أنشأه (العناصر والنسخ والتسجيلات) في النهاية.
import json, os, subprocess, sys, tempfile, time, urllib.request, websocket
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BASE = os.environ.get('TARTEEL_BASE', f'file://{ROOT}/index.html')
ACC = [os.environ[k].split(':', 1) for k in ('TARTEEL_TEACHER', 'TARTEEL_STUDENT', 'TARTEEL_OTHER')]
PORT = 9362
ch = subprocess.Popen(['google-chrome', '--headless=new', '--no-sandbox', '--disable-gpu', '--mute-audio', '--autoplay-policy=no-user-gesture-required',
                       '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
                       f'--remote-debugging-port={PORT}', f'--user-data-dir={tempfile.mkdtemp()}', '--window-size=1300,900', 'about:blank'],
                      stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
CLEAN = "const l=await c.sb.storage.from('board-audio').list(c.owner);if(l.data&&l.data.length)await c.sb.storage.from('board-audio').remove(l.data.map(x=>c.owner+'/'+x.name));await c.sb.from('board_snaps').delete().eq('owner_id',c.owner);await c.sb.from('board_items').delete().eq('owner_id',c.owner);return 1"
ok = True
def check(name, cond, info=''):
    global ok; ok &= bool(cond); print(('PASS ' if cond else 'FAIL ') + name, '|', info)
class Tab:
    def __init__(self, url): self.i = 0; self.ws = websocket.create_connection(url, suppress_origin=True)
    def cmd(self, m, **p):
        self.i += 1; self.ws.send(json.dumps({'id': self.i, 'method': m, 'params': p}))
        while True:
            r = json.loads(self.ws.recv())
            if r.get('id') == self.i: return r.get('result', {})
    def ev(self, js):
        r = self.cmd('Runtime.evaluate', expression=js, returnByValue=True, awaitPromise=True, userGesture=True)
        if 'exceptionDetails' in r: raise RuntimeError(r['exceptionDetails'])
        return r['result'].get('value')
    def has(self, sel): return self.ev(f"!!document.querySelector({json.dumps(sel)})")
    def text(self, sel): return self.ev(f"(document.querySelector({json.dumps(sel)})||{{}}).textContent||''")
    def go(self, h): self.ev(f"location.hash={json.dumps(h)}")
    def items(self): return self.ev("document.querySelectorAll('#bdLayer [data-id]').length")
    def cloud(self, body): return self.ev(f"ACCOUNT.cloud().then(async c=>{{{body}}})")
def wait(f, secs=15):
    t = time.time()
    while time.time() - t < secs:
        try:
            v = f()
            if v: return v
        except Exception: pass
        time.sleep(.3)
    return f()
try:
    for _ in range(50):
        try: ver = json.load(urllib.request.urlopen(f'http://127.0.0.1:{PORT}/json/version')); break
        except Exception: time.sleep(.2)
    br = Tab(ver['webSocketDebuggerUrl']); tabs = []
    for _ in range(3):
        ctx = br.cmd('Target.createBrowserContext')['browserContextId']
        tid = br.cmd('Target.createTarget', url='about:blank', browserContextId=ctx)['targetId']
        t = Tab(f'ws://127.0.0.1:{PORT}/devtools/page/{tid}'); t.cmd('Page.enable'); t.cmd('Runtime.enable'); t.cmd('Emulation.setFocusEmulationEnabled', enabled=True)
        # لا اتصال مباشر: كل ما يصل يصل عبر الحساب
        t.cmd('Page.addScriptToEvaluateOnNewDocument', source="window.__errs=[];addEventListener('error',e=>__errs.push(String(e.message)));Object.defineProperty(window,'Peer',{get(){return undefined},set(){}});")
        t.cmd('Page.navigate', url=BASE + '#/circle'); tabs.append(t)
    M, S, O = tabs
    time.sleep(1.5)
    for t, (e, p) in zip(tabs, ACC):
        wait(lambda: t.has('.auth-form'))
        t.ev(f"(()=>{{const f=document.querySelector('.auth-form');f.email.value={json.dumps(e)};f.password.value={json.dumps(p)};f.requestSubmit()}})()")
    check('all three sign in', wait(lambda: all(t.has('.circle-me h1') for t in tabs), 20))
    tid = M.ev("ACCOUNT.cloud().then(c=>c.owner)")
    M.cloud(CLEAN)  # بداية نظيفة
    check('student board owner is the teacher', S.ev("ACCOUNT.cloud().then(c=>c.owner)") == tid, tid)
    check('unlinked user owns their own boards', O.ev("ACCOUNT.cloud().then(c=>c.owner!==c.uid?'':c.owner)") not in ('', tid))

    # المعلّم: آيتان وتسجيل ونسخة باسم
    M.go('#/board/112'); wait(lambda: M.has('[data-add="0"]'))
    time.sleep(1)
    M.ev("document.querySelector('[data-add=\"0\"]').click()"); M.ev("document.querySelector('[data-add=\"1\"]').click()")
    M.ev("document.querySelector('#bdRec').click()"); time.sleep(1.6); M.ev("document.querySelector('#bdRec').click()")
    check('teacher board has 3 items', wait(lambda: M.items() == 3, 6), M.items())
    M.cmd('Input.dispatchKeyEvent', type='keyDown', key='s', code='KeyS', modifiers=2, windowsVirtualKeyCode=83); time.sleep(.4)
    M.ev("document.querySelector('dialog.dlg input[name=name]').value='درس سحابي'; document.querySelector('dialog.dlg button[value=ok]').click()")
    cnt = lambda: M.cloud("const r=await c.sb.from('board_items').select('id').eq('owner_id',c.owner).eq('surah',112).eq('del',false);return r.data.length")
    check('items are saved in the account', wait(lambda: cnt() == 3, 10), cnt())
    aud = lambda: M.cloud("const r=await c.sb.storage.from('board-audio').list(c.owner);return (r.data||[]).length")
    check('recording is uploaded to the account', wait(lambda: aud() == 1, 10), aud())
    snapq = lambda t: t.cloud("const r=await c.sb.from('board_snaps').select('name,count').eq('owner_id',c.owner);return r.data")
    check('named copy is saved in the account', wait(lambda: any(x['name'] == 'درس سحابي' and x['count'] == 3 for x in snapq(M)), 10), snapq(M))

    # الطالب على جهاز آخر (متصفح نظيف): يرى كل شيء ويسمع التسجيل
    S.go('#/board/112')
    check('student sees the teacher board from the account', wait(lambda: S.items() == 3, 12), S.items())
    S.ev("window.__played=0;const o=HTMLMediaElement.prototype.play;HTMLMediaElement.prototype.play=function(){if(this.src.startsWith('blob:'))window.__played=1;return o.call(this)}")
    S.ev("document.querySelector('#bdLayer .bd-voice [data-play]').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,clientX:1,clientY:1}))")
    check('student plays the recording downloaded from the account', wait(lambda: S.ev("window.__played") == 1, 10))

    # التحديث الحي عبر الحساب (بلا اتصال مباشر)
    time.sleep(1.5)
    M.ev("document.querySelector('[data-add=\"2\"]').click()")
    check('LIVE: student sees a new teacher item via the account', wait(lambda: S.items() == 4, 12), S.items())
    S.ev("document.querySelector('[data-add=\"3\"]').click()")
    check('LIVE: teacher sees a new student item via the account', wait(lambda: M.items() == 5, 12), M.items())

    # المعلّم يحذف عنصرًا: يختفي عند الطالب
    M.ev("document.querySelector('[data-tool=select]').click()")
    M.ev("(()=>{const g=document.querySelector('#bdLayer .bd-ayah');const r=g.getBoundingClientRect();const o={bubbles:true,clientX:r.left+r.width/2,clientY:r.top+r.height/2,pointerId:1,button:0,isPrimary:true};g.dispatchEvent(new PointerEvent('pointerdown',o));window.dispatchEvent(new PointerEvent('pointerup',o));document.dispatchEvent(new PointerEvent('pointerup',o))})()")
    time.sleep(.3)
    M.cmd('Input.dispatchKeyEvent', type='keyDown', key='Delete', code='Delete', windowsVirtualKeyCode=46)
    check('LIVE: deletion reaches the student via the account', wait(lambda: S.items() == 4, 12), (M.items(), S.items()))

    # صفحة «السبورات» عند الطالب: النسخة التي حفظها المعلّم، وتُفتح من الحساب
    S.go('#/boards')
    check('student boards page lists the teacher copy', wait(lambda: 'درس سحابي' in S.text('.boards-page'), 10), S.text('.boards-page')[:200])
    check('student boards page counts the live board', 'على السبورة الآن' in S.text('.boards-page'))
    S.ev("[...document.querySelectorAll('.boards-page .snaps li')].find(li=>li.textContent.includes('درس سحابي')).querySelector('a.btn').click()")
    check('cloud copy opens for review', wait(lambda: S.has('.bd-page.viewing') and S.items() == 3, 10), S.items())

    # الحساب الثالث لا يرى شيئًا ولا يكتب
    rows = O.ev(f"ACCOUNT.cloud().then(async c=>{{const a=await c.sb.from('board_items').select('id').eq('owner_id','{tid}');const b=await c.sb.from('board_snaps').select('id').eq('owner_id','{tid}');return [a.data.length,b.data.length]}})")
    check('RLS: unlinked user reads nothing', rows == [0, 0], rows)
    err = O.ev(f"ACCOUNT.cloud().then(async c=>{{const r=await c.sb.rpc('board_push',{{owner:'{tid}',n:112,items:[{{id:'hack',v:9e12,by:'x',t:'text'}}]}});return !!r.error}})")
    check('RLS: unlinked user cannot write', err)
    dl = O.ev(f"ACCOUNT.cloud().then(async c=>{{const l=await c.sb.storage.from('board-audio').list('{tid}');return (l.data||[]).length}})")
    check('RLS: unlinked user cannot list recordings', dl == 0, dl)
    O.go('#/board/112'); time.sleep(3)
    check('unlinked user has their own empty board', O.items() == 0, O.items())

    # حذف النسخة من الطالب يحذفها من الحساب
    S.go('#/boards'); wait(lambda: 'درس سحابي' in S.text('.boards-page'), 10)
    S.ev("[...document.querySelectorAll('.boards-page .snaps li')].find(li=>li.textContent.includes('درس سحابي')).querySelector('[data-rm]').click()"); time.sleep(.4)
    S.ev("document.querySelector('dialog.dlg button[value=ok]').click()")
    check('deleting a copy removes it from the account', wait(lambda: not any(x['name'] == 'درس سحابي' for x in snapq(M)), 10), snapq(M))
    for t in tabs: check('no JS errors', not t.ev("window.__errs.length"), t.ev("window.__errs"))
finally:
    try:
        M.cloud(CLEAN)
    except Exception as e: print('cleanup:', e)
    ch.terminate()
print('ALL PASS' if ok else 'SOME FAILED'); sys.exit(0 if ok else 1)
