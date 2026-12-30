# اختبار «حلقتي»: حسابا معلّم وطالب في متصفحين مستقلين — تسجيل الدخول، الربط، السبورة المشتركة، المهام.
# يتطلب حسابين مؤكَّدين في مشروع Supabase:
#   TARTEEL_TEACHER=email:password TARTEEL_STUDENT=email:password python3 tests/test_accounts.py
# ينظّف الربط والمهام التي أنشأها في النهاية.
import json, os, subprocess, sys, tempfile, time, urllib.request, websocket
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BASE = os.environ.get('TARTEEL_BASE', f'file://{ROOT}/index.html')
TE, TP = os.environ['TARTEEL_TEACHER'].split(':', 1)
SE, SPW = os.environ['TARTEEL_STUDENT'].split(':', 1)
PORT = 9347
ch = subprocess.Popen(['google-chrome', '--headless=new', '--no-sandbox', '--disable-gpu', f'--remote-debugging-port={PORT}',
                       f'--user-data-dir={tempfile.mkdtemp()}', '--window-size=1300,900', 'about:blank'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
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
    def reload(self, h): self.cmd('Page.navigate', url=BASE + h); time.sleep(.2); self.cmd('Page.reload'); time.sleep(.5)
    def signin(self, email, pw):
        self.ev(f"(()=>{{const f=document.querySelector('.auth-form');f.email.value={json.dumps(email)};f.password.value={json.dumps(pw)};f.requestSubmit()}})()")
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
    for _ in range(2):
        ctx = br.cmd('Target.createBrowserContext')['browserContextId']
        br.cmd('Browser.grantPermissions', permissions=['clipboardReadWrite', 'clipboardSanitizedWrite'], browserContextId=ctx)
        tid = br.cmd('Target.createTarget', url='about:blank', browserContextId=ctx)['targetId']
        t = Tab(f'ws://127.0.0.1:{PORT}/devtools/page/{tid}'); t.cmd('Page.enable'); t.cmd('Runtime.enable'); t.cmd('Emulation.setFocusEmulationEnabled', enabled=True)
        t.cmd('Page.addScriptToEvaluateOnNewDocument', source="window.__errs=[];addEventListener('error',e=>__errs.push(String(e.message)));")
        tabs.append(t)
    M, S = tabs
    M.reload('#/circle')
    check('signed-out circle page shows the sign-in form', wait(lambda: M.has('.auth-form')))
    M.signin(TE, 'wrong-password')
    check('wrong password gives an Arabic message', wait(lambda: 'غير صحيحة' in M.text('.auth-msg'), 10), M.text('.auth-msg'))
    M.signin(TE, TP)
    check('teacher signs in', wait(lambda: M.has('.circle-me')), M.text('.circle-me h1'))
    check('teacher profile shows role', 'معلّم' in M.text('.circle-me'))
    M.ev("document.querySelector('[data-copylink]').click()"); time.sleep(.4)
    url = M.ev("navigator.clipboard.readText()")
    code = url.rsplit('/', 1)[-1]
    check('link url has a link code', len(code) == 16, url)

    # الطالب يفتح رابط الربط قبل الدخول
    S.reload('#/link/' + code)
    check('link page asks the student to sign in first', wait(lambda: S.has('.auth-form') and 'رابط ربط' in S.text('.circle-auth')))
    S.signin(SE, SPW)
    check('after sign-in the link request is sent', wait(lambda: 'بانتظار القبول' in S.text('.circle-links'), 15), S.text('.circle-links'))

    M.reload('#/circle')
    check('teacher sees the request', wait(lambda: 'طالب تجربة' in M.text('.circle-req')), M.text('.circle-req'))
    check('nav badge counts the request', wait(lambda: M.text('[data-nav=circle] .nav-badge') == '١'))
    M.ev("document.querySelector('[data-accept]').click()")
    check('accepting lists the student', wait(lambda: 'طالب تجربة' in M.text('.circle-links .people')))
    S.reload('#/circle')
    check('student sees the teacher', wait(lambda: 'الشيخ تجربة' in S.text('.circle-links .people')))
    bc = lambda t: t.ev("JSON.parse(localStorage.getItem('tarteel.v1')).settings.boardCode")
    check('both share the same board code automatically', wait(lambda: bc(S) and bc(S) == bc(M)), (bc(S), bc(M)))
    check('name comes from the account', S.ev("JSON.parse(localStorage.getItem('tarteel.v1')).settings.name") == 'طالب تجربة')

    # المعلّم يضع مهمة
    M.ev("(()=>{const f=document.querySelector('.task-form');f.kind.value='recite';f.surah.value='113';f.due.value=new Date(Date.now()+864e5*2).toISOString().slice(0,10);f.note.value='انتبه للقلقلة';f.requestSubmit()})()")
    check('task is created with an automatic title', wait(lambda: 'تلاوة سورة الفلق' in M.text('.tasks')), M.text('.tasks'))
    S.reload('#/circle')
    check('student sees the task and the note', wait(lambda: 'تلاوة سورة الفلق' in S.text('.tasks') and 'انتبه للقلقلة' in S.text('.tasks')))
    check('student badge shows one task', wait(lambda: S.text('[data-nav=circle] .nav-badge') == '١'))
    S.ev("document.querySelector('[data-ready][data-v=\"1\"]').click()")
    check('student marks ready', wait(lambda: 'جاهز للتسميع' in S.text('.tasks')))
    # الطالب لا يستطيع وضع مهام ولا تقييم نفسه (RLS)
    hack = S.ev("""(async()=>{const s=window.supabase.createClient('https://ncovurfsntechgehnshf.supabase.co','sb_publishable_2hMM_m4LlHcIG_e8fdB99A_ZxcZ2N0W',{auth:{storageKey:'x'}});
      await s.auth.signInWithPassword({email:%s,password:%s});
      const me=(await s.auth.getUser()).data.user.id;
      const a=await s.from('tasks').insert({teacher_id:me,student_id:me,title:'x'});
      const b=await s.from('tasks').update({status:'approved'}).neq('id',0).select();
      const c=await s.from('profiles').update({board_code:'hack'}).eq('id',me);
      return [!!a.error,(b.data||[]).length,!!c.error]})()""" % (json.dumps(SE), json.dumps(SPW)))
    check('student cannot create tasks, approve them, or change codes', hack == [True, 0, True], hack)

    M.reload('#/circle')
    check('teacher badge shows the ready task', wait(lambda: M.text('[data-nav=circle] .nav-badge') == '١'))
    M.ev("document.querySelector('[data-grade][data-to=approved]').click()"); time.sleep(.4)
    M.ev("document.querySelector('dialog.dlg input[name=fb]').value='قلقلة ممتازة';document.querySelector('dialog.dlg button[value=ok]').click()")
    check('teacher approves with feedback', wait(lambda: 'أحسنت ✓' in M.text('.tasks') and 'قلقلة ممتازة' in M.text('.tasks')))
    S.reload('#/circle')
    check('student sees the check and the feedback', wait(lambda: 'أنجزتها' in S.text('.circle-page') and 'قلقلة ممتازة' in S.text('.circle-page')))
    check('student badge cleared', wait(lambda: not S.has('[data-nav=circle] .nav-badge')))

    # التنظيف: حذف المهمة وإلغاء الربط ثم الخروج
    M.ev("document.querySelector('[data-deltask]').click()"); time.sleep(.3); M.ev("document.querySelector('dialog.dlg button[value=ok]').click()")
    check('teacher deletes the task', wait(lambda: not M.has('.tasks li')))
    M.ev("document.querySelector('.circle-links [data-unlink]').click()"); time.sleep(.3); M.ev("document.querySelector('dialog.dlg button[value=ok]').click()")
    check('unlinking works', wait(lambda: 'لا ربط بعد' in M.text('.circle-links')))
    M.ev("document.querySelector('[data-signout]').click()")
    check('sign out returns to the form', wait(lambda: M.has('.auth-form')))
    errs = M.ev('__errs') + S.ev('__errs')
    check('no JS errors', not errs, errs)
finally:
    ch.kill()
print('ALL PASS' if ok else 'SOME FAILED'); sys.exit(0 if ok else 1)
