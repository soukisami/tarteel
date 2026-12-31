# اختبار حفظ السبورات في الحساب: العناصر والنسخ والتسجيلات الصوتية عبر Supabase — بلا اتصال مباشر (PeerJS معطَّل عمدًا).
# وفصل «السبورة الخاصة» (المعلّم وطالب واحد) عن «سبورة الحلقة» (المعلّم وكل طلابه)، وقناة الحضور الخاصة، وحذف الحساب.
# يتطلب أربعة حسابات مؤكَّدة: معلّم وطالبان مرتبطان به، وحساب رابع غير مرتبط (يُحذف في آخر الاختبار):
#   TARTEEL_TEACHER=email:pw TARTEEL_STUDENT=email:pw TARTEEL_STUDENT2=email:pw TARTEEL_OTHER=email:pw python3 tests/test_board_cloud.py
# يحذف ما أنشأه (العناصر والنسخ والتسجيلات) في النهاية.
import json, os, subprocess, sys, tempfile, time, urllib.request, websocket
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BASE = os.environ.get('TARTEEL_BASE', f'file://{ROOT}/index.html')
ACC = [os.environ[k].split(':', 1) for k in ('TARTEEL_TEACHER', 'TARTEEL_STUDENT', 'TARTEEL_STUDENT2', 'TARTEEL_OTHER')]
PORT = 9362
ch = subprocess.Popen(['google-chrome', '--headless=new', '--no-sandbox', '--disable-gpu', '--mute-audio', '--autoplay-policy=no-user-gesture-required',
                       '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
                       f'--remote-debugging-port={PORT}', f'--user-data-dir={tempfile.mkdtemp()}', '--window-size=1300,900', 'about:blank'],
                      stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
# تنظيف كل ما يملكه المعلّم: التسجيلات (مع المجلدات الخاصة) والنسخ والعناصر
CLEAN = ("const f=[];const w=async p=>{const {data}=await c.sb.storage.from('board-audio').list(p,{limit:1000});for(const x of data||[]){if(x.id)f.push(p+'/'+x.name);else await w(p+'/'+x.name)}};"
         "await w(c.uid);if(f.length)await c.sb.storage.from('board-audio').remove(f);"
         "await c.sb.from('board_snaps').delete().eq('owner_id',c.uid);await c.sb.from('board_items').delete().eq('owner_id',c.uid);return f.length")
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
def board(t, h):
    t.go(h); wait(lambda: t.has('[data-add="0"]')); time.sleep(1.5)
try:
    for _ in range(50):
        try: ver = json.load(urllib.request.urlopen(f'http://127.0.0.1:{PORT}/json/version')); break
        except Exception: time.sleep(.2)
    br = Tab(ver['webSocketDebuggerUrl']); tabs = []
    for _ in range(4):
        ctx = br.cmd('Target.createBrowserContext')['browserContextId']
        tid = br.cmd('Target.createTarget', url='about:blank', browserContextId=ctx)['targetId']
        t = Tab(f'ws://127.0.0.1:{PORT}/devtools/page/{tid}'); t.cmd('Page.enable'); t.cmd('Runtime.enable'); t.cmd('Emulation.setFocusEmulationEnabled', enabled=True)
        # لا اتصال مباشر: كل ما يصل يصل عبر الحساب
        t.cmd('Page.addScriptToEvaluateOnNewDocument', source="window.__errs=[];addEventListener('error',e=>__errs.push(String(e.message)));Object.defineProperty(window,'Peer',{get(){return undefined},set(){}});")
        t.cmd('Page.navigate', url=BASE + '#/circle'); tabs.append(t)
    M, S, S2, O = tabs
    time.sleep(1.5)
    for t, (e, p) in zip(tabs, ACC):
        wait(lambda: t.has('.auth-form'))
        t.ev(f"(()=>{{const f=document.querySelector('.auth-form');f.email.value={json.dumps(e)};f.password.value={json.dumps(p)};f.requestSubmit()}})()")
    check('all four sign in', wait(lambda: all(t.has('.circle-me h1') for t in tabs), 25))
    tid = M.ev("ACCOUNT.cloud().then(c=>c.uid)")
    M.cloud(CLEAN)  # بداية نظيفة

    # أنواع السبورات عند كل واحد
    keys = lambda t: t.ev("ACCOUNT.spaces().then(o=>o.map(x=>x.key))")
    mk, sk, s2k, ok_ = keys(M), keys(S), keys(S2), keys(O)
    p1 = [k for k in sk if k != 'c'][0]; p2 = [k for k in s2k if k != 'c'][0]
    check('teacher with two students has two private boards and the circle', len(mk) == 3 and p1 in mk and p2 in mk and 'c' in mk, mk)
    check('each student has a private board and the circle', sk == [p1, 'c'] and s2k == [p2, 'c'] and p1 != p2, (sk, s2k))
    check('unlinked user has no board choices (own boards)', ok_ == [], ok_)

    # المعلّم في السبورة الخاصة مع الطالب الأول: آيتان وتسجيل ونسخة باسم
    board(M, f'#/board/112?sp={p1}')
    check('board top bar offers the board choice', M.ev("document.querySelectorAll('#bdSpace option').length") == 3 and M.ev("document.querySelector('#bdSpace').value") == p1)
    M.ev("document.querySelector('[data-add=\"0\"]').click()"); M.ev("document.querySelector('[data-add=\"1\"]').click()")
    M.ev("document.querySelector('#bdRec').click()"); time.sleep(1.6); M.ev("document.querySelector('#bdRec').click()")
    check('teacher private board has 3 items', wait(lambda: M.items() == 3, 6), M.items())
    M.cmd('Input.dispatchKeyEvent', type='keyDown', key='s', code='KeyS', modifiers=2, windowsVirtualKeyCode=83); time.sleep(.4)
    M.ev("document.querySelector('dialog.dlg input[name=name]').value='درس خاص'; document.querySelector('dialog.dlg button[value=ok]').click()")
    sp1 = int(p1[1:])
    cnt = lambda sp: M.cloud(f"const r=await c.sb.from('board_items').select('id').eq('owner_id',c.uid).eq('space',{sp}).eq('surah',112).eq('del',false);return r.data.length")
    check('private items are saved in the account', wait(lambda: cnt(sp1) == 3, 10), cnt(sp1))
    aud = lambda: M.cloud(f"const r=await c.sb.storage.from('board-audio').list(c.uid+'/p{sp1}');return (r.data||[]).length")
    check('recording is uploaded to the private folder', wait(lambda: aud() == 1, 10), aud())
    snapq = lambda: M.cloud("const r=await c.sb.from('board_snaps').select('name,count,space').eq('owner_id',c.uid);return r.data")
    check('named copy is saved in the private board', wait(lambda: any(x['name'] == 'درس خاص' and x['count'] == 3 and x['space'] == sp1 for x in snapq()), 10), snapq())

    # الطالب الأول على جهاز آخر: سبورته الافتراضية هي الخاصة، فيرى كل شيء ويسمع التسجيل
    board(S, '#/board/112')
    check('student opens the private board by default', S.ev("BOARD.spaceKey()") == p1, S.ev("BOARD.spaceKey()"))
    check('student sees the private board from the account', wait(lambda: S.items() == 3, 12), S.items())
    S.ev("window.__played=0;const o=HTMLMediaElement.prototype.play;HTMLMediaElement.prototype.play=function(){if(this.src.startsWith('blob:'))window.__played=1;return o.call(this)}")
    S.ev("document.querySelector('#bdLayer .bd-voice [data-play]').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,clientX:1,clientY:1}))")
    check('student plays the recording downloaded from the account', wait(lambda: S.ev("window.__played") == 1, 10))
    M.ev("document.querySelector('[data-add=\"2\"]').click()")
    check('LIVE: student sees a new teacher item via the account', wait(lambda: S.items() == 4, 12), S.items())
    S.ev("document.querySelector('[data-add=\"3\"]').click()")
    check('LIVE: teacher sees a new student item via the account', wait(lambda: M.items() == 5, 12), M.items())

    # الطالب الثاني: سبورته الخاصة فارغة، ولا يصل إلى سبورة زميله بأي طريق
    board(S2, '#/board/112')
    check('second student opens their own private board', S2.ev("BOARD.spaceKey()") == p2)
    time.sleep(2)
    check('second student does not see the other private board', S2.items() == 0, S2.items())
    rows = S2.ev(f"ACCOUNT.cloud().then(async c=>{{const a=await c.sb.from('board_items').select('id').eq('owner_id','{tid}').eq('space',{sp1});const b=await c.sb.from('board_snaps').select('id').eq('space',{sp1});const l=await c.sb.storage.from('board-audio').list('{tid}/p{sp1}');return [a.data.length,b.data.length,(l.data||[]).length]}})")
    check('RLS: second student reads nothing of the other private board', rows == [0, 0, 0], rows)
    err = S2.ev(f"ACCOUNT.cloud().then(async c=>{{const r=await c.sb.rpc('board_push',{{owner:'{tid}',n:112,items:[{{id:'hack',v:9e12,by:'x',t:'text'}}],sp:{sp1}}});return !!r.error}})")
    check('RLS: second student cannot write to the other private board', err)
    check('second student cannot open it by its link', (S2.go(f'#/board/112?sp={p1}'), time.sleep(2.5), S2.ev("BOARD.spaceKey()"))[2] == p2)

    # سبورة الحلقة: يكتب المعلّم فيها، ويراها الطالبان
    M.ev("(()=>{const s=document.querySelector('#bdSpace');s.value='c';s.dispatchEvent(new Event('change'))})()")
    wait(lambda: M.ev("BOARD.spaceKey()") == 'c' and M.has('[data-add="0"]')); time.sleep(1.5)
    check('switching to the circle board shows its own (empty) board', M.items() == 0, M.items())
    M.ev("document.querySelector('[data-add=\"0\"]').click()")
    check('circle item is saved with space 0', wait(lambda: cnt(0) == 1, 10), cnt(0))
    board(S2, '#/board/112?sp=c')
    check('second student sees the circle board', wait(lambda: S2.items() == 1, 12), S2.items())
    check('the choice is remembered', S2.ev("TARTEEL.state.settings.boardSpace") == 'c')

    # صفحة «السبورات» عند الطالب الأول: نسخة السبورة الخاصة
    S.go('#/boards')
    check('student boards page lists the private copy', wait(lambda: 'درس خاص' in S.text('.boards-page'), 10), S.text('.boards-page')[:200])
    S.ev("[...document.querySelectorAll('.boards-page .snaps li')].find(li=>li.textContent.includes('درس خاص')).querySelector('a.btn').click()")
    check('private copy opens for review', wait(lambda: S.has('.bd-page.viewing') and S.items() == 3, 10), S.items())
    S2.go('#/boards'); time.sleep(3)
    check('second student boards page does not list it', 'درس خاص' not in S2.text('.boards-page'))

    # الحضور: قناة خاصة — غير المرتبط لا يدخلها
    code = M.ev("ACCOUNT.me.board_code")
    st = O.ev(f"new Promise(r=>{{const c=ACCOUNT.cloud();c.then(x=>{{const ch=x.sb.channel('presence-{code}',{{config:{{private:true}}}});ch.subscribe(s=>{{if(s!=='SUBSCRIBED'&&s!=='CHANNEL_ERROR'&&s!=='TIMED_OUT')return;r(s);x.sb.removeChannel(ch)}});setTimeout(()=>r('none'),8000)}})}})")
    check('presence: unlinked user cannot join the private channel', st != 'SUBSCRIBED', st)
    st = S.ev(f"new Promise(r=>{{ACCOUNT.cloud().then(x=>{{const ch=x.sb.channel('presence-{code}',{{config:{{private:true}}}});ch.subscribe(s=>{{if(s==='SUBSCRIBED'||s==='CHANNEL_ERROR'){{r(s);x.sb.removeChannel(ch)}}}});setTimeout(()=>r('none'),8000)}})}})")
    check('presence: linked student can join it', st == 'SUBSCRIBED', st)

    # الحساب غير المرتبط لا يرى شيئًا ولا يكتب
    rows = O.ev(f"ACCOUNT.cloud().then(async c=>{{const a=await c.sb.from('board_items').select('id').eq('owner_id','{tid}');const b=await c.sb.from('board_snaps').select('id').eq('owner_id','{tid}');return [a.data.length,b.data.length]}})")
    check('RLS: unlinked user reads nothing', rows == [0, 0], rows)
    err = O.ev(f"ACCOUNT.cloud().then(async c=>{{const r=await c.sb.rpc('board_push',{{owner:'{tid}',n:112,items:[{{id:'hack',v:9e12,by:'x',t:'text'}}]}});return !!r.error}})")
    check('RLS: unlinked user cannot write', err)

    # حذف الحساب (الحساب الرابع)
    O.go('#/circle'); wait(lambda: O.has('[data-edit-me]'))
    O.ev("document.querySelector('[data-edit-me]').click()"); time.sleep(.4)
    O.ev("document.querySelector('dialog.dlg [data-delme]').click()"); time.sleep(.5)
    check('delete asks to confirm by typing', O.has('dialog.dlg input[name=sure]'))
    O.ev("document.querySelector('dialog.dlg input[name=sure]').value='احذف'; document.querySelector('dialog.dlg button[value=ok]').click()")
    check('account is deleted and signed out', wait(lambda: O.ev("!ACCOUNT.me") and 'حُذف حسابك' in O.text('#toast'), 12), O.text('#toast'))
    e, p = ACC[3]
    gone = O.ev(f"(async()=>{{const c=window.supabase.createClient('https://ncovurfsntechgehnshf.supabase.co','sb_publishable_2hMM_m4LlHcIG_e8fdB99A_ZxcZ2N0W',{{auth:{{persistSession:false}}}});const r=await c.auth.signInWithPassword({{email:{json.dumps(e)},password:{json.dumps(p)}}});return !!r.error}})()")
    check('deleted account can no longer sign in', gone)
    for t in tabs: check('no JS errors', not t.ev("window.__errs.length"), t.ev("window.__errs"))
finally:
    try: print('cleaned recordings:', M.cloud(CLEAN))
    except Exception as e: print('cleanup:', e)
    ch.terminate()
print('ALL PASS' if ok else 'SOME FAILED'); sys.exit(0 if ok else 1)
