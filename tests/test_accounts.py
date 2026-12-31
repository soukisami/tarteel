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
    M.reload('#/circle'); S.reload('#/circle')
    check('signed-out circle page shows the sign-in form', wait(lambda: M.has('.auth-form') and S.has('.auth-form')))
    M.signin(TE, 'wrong-password')
    check('wrong password gives an Arabic message', wait(lambda: 'غير صحيحة' in M.text('.auth-msg'), 10), M.text('.auth-msg'))
    M.signin(TE, TP); S.signin(SE, SPW)
    check('both sign in', wait(lambda: M.has('.circle-me h1') and S.has('.circle-me h1')), (M.text('.circle-me h1'), S.text('.circle-me h1')))
    time.sleep(2)  # الاشتراك في التحديث المباشر
    M.ev("document.querySelector('[data-copylink]').click()"); time.sleep(.4)
    code = M.ev("navigator.clipboard.readText()").rsplit('/', 1)[-1]
    check('link code copied', len(code) == 16, code)

    # الربط — دون إعادة تحميل عند المعلّم
    S.go('#/link/' + code)
    check('student request is pending', wait(lambda: 'بانتظار القبول' in S.text('.circle-links')))
    check('LIVE: teacher sees the request without reload', wait(lambda: 'طالب تجربة' in M.text('.circle-req'), 10), M.text('.circle-req'))
    check('nav badge counts the request', wait(lambda: M.text('[data-nav=circle] .nav-badge') == '١'))
    M.ev("document.querySelector('[data-accept]').click()")
    check('teacher lists the student', wait(lambda: 'طالب تجربة' in M.text('.circle-links .people')))
    check('LIVE: student sees the teacher without reload', wait(lambda: 'الشيخ تجربة' in S.text('.circle-links .people'), 10))
    bc = lambda t: t.ev("JSON.parse(localStorage.getItem('tarteel.v1')).settings.boardCode")
    check('shared board code', wait(lambda: bc(S) and bc(S) == bc(M)), (bc(S), bc(M)))
    check('linked page has tabs (tasks / meetings / progress / link)', M.ev("[...document.querySelectorAll('[data-ctab]')].map(b=>b.dataset.ctab).join()") == 'tasks,meets,progress,links')
    check('no empty request box once accepted', M.ev("getComputedStyle(document.querySelector('.circle-req')).display") == 'none')
    M.ev("document.querySelector('[data-ctab=links]').click()")
    check('tab switch shows the link pane only', M.ev("!document.querySelector('[data-tabpane=links]').hidden && document.querySelector('[data-tabpane=tasks]').hidden"))
    check('link box is folded after linking', M.has('[data-part=links] details.link-more [data-copylink]'))
    M.ev("document.querySelector('[data-ctab=tasks]').click()")
    check('no native (English) date fields', M.ev("document.querySelectorAll('input[type=date],input[type=datetime-local]').length") == 0)

    # مهمة لعدة سور
    M.ev("document.querySelector('.task-new').open=true")
    due = M.ev("(()=>{const d=new Date(Date.now()+864e5*2);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')})()")
    M.ev("document.querySelector('.task-form [data-dpopen]').click()"); time.sleep(.2)
    check('Arabic date picker opens', M.has('#popover:not([hidden]) .dp-pop') and M.ev("/[٠-٩]/.test(document.querySelector('#popover .cal-head').textContent)"), M.text('#popover .cal-head'))
    if not M.has(f'#popover [data-dpday="{due}"]'): M.ev("document.querySelector('#popover [data-dpnav=\"1\"]').click()"); time.sleep(.2)
    M.ev(f"document.querySelector('#popover [data-dpday=\"{due}\"]').click()")
    check('picking a day fills the field in Arabic', M.ev("document.querySelector('.task-form').due.value") == due and M.ev("/[٠-٩]/.test(document.querySelector('.task-form .dp-btn').textContent)") and M.ev("document.querySelector('#popover').hidden"), M.text('.task-form .dp-btn'))
    M.ev("(()=>{const f=document.querySelector('.task-form');f.kind.value='recite';['113','112'].forEach(v=>f.querySelector(`input[name=surah][value=\"${v}\"]`).checked=true);f.note.value='انتبه للقلقلة';f.requestSubmit()})()")
    check('multi-surah task gets a joined title', wait(lambda: 'تلاوة سور الفلق والإخلاص' in M.text('[data-part=open]')), M.text('[data-part=open]'))
    check('task form is cleared after adding', wait(lambda: M.ev("document.querySelectorAll('.task-form input[name=surah]:checked').length") == 0 and M.ev("document.querySelector('.task-form').due.value") == ''))
    check('LIVE: student sees the new task', wait(lambda: 'تلاوة سور الفلق والإخلاص' in S.text('[data-part=open]'), 10))
    check('student sees links to both surahs', S.ev("[...document.querySelectorAll('[data-part=open] .task a')].map(a=>a.getAttribute('href'))") == ['#/surah/113', '#/surah/112'])
    check('LIVE: student is notified', 'مهمة جديدة' in S.text('#toast'), S.text('#toast'))
    check('teacher sees «waiting for student»', 'بانتظار الطالب' in M.text('[data-part=open]'))

    # المعلّم يكتب في النموذج بينما يتغيّر شيء عند الطالب: لا يضيع ما كتبه
    M.ev("document.querySelector('.task-form').title.value='مسودة لم تُحفظ'")
    S.ev("document.querySelector('[data-ready][data-v=\"1\"]').click()")
    check('LIVE: teacher sees «ready» without reload', wait(lambda: 'جاهز للتسميع' in M.text('[data-part=open]'), 10))
    check('teacher draft survives the live update', M.ev("document.querySelector('.task-form').title.value") == 'مسودة لم تُحفظ')
    check('teacher badge shows the ready task', wait(lambda: M.text('[data-nav=circle] .nav-badge') == '١'))

    # «تحتاج مراجعة» ثم «أحسنت»
    M.ev("document.querySelector('[data-grade][data-to=redo]').click()"); time.sleep(.4)
    M.ev("document.querySelector('dialog.dlg input[name=fb]').value='راجع القلقلة الكبرى';document.querySelector('dialog.dlg button[value=ok]').click()")
    check('teacher sees «sent back»', wait(lambda: 'أُعيدت للمراجعة' in M.text('[data-part=open]')))
    check('LIVE: student sees «needs review» and the note', wait(lambda: 'تحتاج مراجعة' in S.text('[data-part=open]') and 'راجع القلقلة الكبرى' in S.text('[data-part=open]'), 10))
    S.ev("document.querySelector('[data-ready][data-v=\"1\"]').click()")
    check('student can say ready again after review', wait(lambda: 'جاهز للتسميع' in M.text('[data-part=open]'), 10))
    M.ev("document.querySelector('[data-grade][data-to=approved]').click()"); time.sleep(.4)
    M.ev("document.querySelector('dialog.dlg input[name=fb]').value='قلقلة ممتازة';document.querySelector('dialog.dlg button[value=ok]').click()")
    check('APPROVE: task leaves the teacher open list', wait(lambda: 'تلاوة سور' not in M.text('[data-part=open]')), M.text('[data-part=open]'))
    check('APPROVE: teacher sees it under «done» with the check', wait(lambda: 'أحسنت ✓' in M.text('[data-part=done]') and 'قلقلة ممتازة' in M.text('[data-part=done]')), M.text('[data-part=done]'))
    check('APPROVE: teacher gets a clear confirmation', 'أُنجزت' in M.text('#toast'), M.text('#toast'))
    check('APPROVE: done item offers «change grade» instead of grade buttons', M.has('[data-part=done] [data-grade]') and 'غيّر التقييم' in M.text('[data-part=done]'))
    check('LIVE: student sees it under «done»', wait(lambda: 'قلقلة ممتازة' in S.text('[data-part=done]'), 10))
    check('student badge cleared', wait(lambda: not S.has('[data-nav=circle] .nav-badge')))
    S.ev("document.querySelector('[data-ctab=progress]').click()")
    check('PROGRESS: student sees 1 done and the redo count', wait(lambda: 'تقدّمي' in S.text('[data-part=progress]') and 'أُعيدت ١' in S.text('[data-part=progress]')), S.text('[data-part=progress] .pstats'))
    check('PROGRESS: teacher sees the student and the surahs', 'تقدّم طالب تجربة' in M.text('[data-part=progress]') and 'الفلق' in M.text('[data-part=progress] .psurahs'), M.text('[data-part=progress]')[:120])
    S.ev("document.querySelector('[data-ctab=meets]').click()")

    # المواعيد: الطالب يحدّد لقاءً أسبوعيًا
    S.ev("document.querySelector('.meet-new').open=true")
    S.ev("(()=>{const f=document.querySelector('.meet-form');const d=new Date(Date.now()+3*864e5);f.day.value=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');f.time.value='20:00';f.repeat.value='4';f.querySelector('input[name=msurah][value=\"114\"]').checked=true;f.note.value='مراجعة الغنة';f.requestSubmit()})()")
    check('student saves 4 weekly meetings', wait(lambda: S.ev("document.querySelectorAll('.meets li').length") == 4), S.ev("document.querySelectorAll('.meets li').length"))
    check('next-meeting banner shows', 'اللقاء القادم' in S.text('.next-meet') and 'بعد ٣ أيام' in S.text('.next-meet'), S.text('.next-meet'))
    check('banner has «start meeting» to the surah board', S.ev("document.querySelector('.next-meet [data-start]')?.getAttribute('href')").startswith('#/board/114?sp=p'))
    check('meeting card keeps only main buttons + «⋯»', S.ev("[...document.querySelector('.meets li .meet-actions').children].map(b=>b.textContent.trim()).join('|')") == 'ابدأ اللقاء|تمّ|⋯', S.ev("document.querySelector('.meets li .meet-actions').textContent"))
    check('LIVE: teacher sees the meetings', wait(lambda: M.ev("document.querySelectorAll('.meets li').length") == 4, 10))
    check('LIVE: teacher is notified', 'حدّد' in M.text('#toast') or 'المواعيد' in M.text('#toast'), M.text('#toast'))
    if not M.has('.cal-day.has'): M.ev("document.querySelector('[data-calnav=\"1\"]').click()"); time.sleep(.3)   # اللقاء في الشهر التالي
    check('calendar marks the meeting day', M.ev("document.querySelectorAll('.cal-day.has').length") >= 1)
    M.ev("document.querySelector('.cal-day.has').click()")
    check('clicking a day filters the list', wait(lambda: M.ev("document.querySelectorAll('.meets li').length") == 1))
    M.ev("window.__ics='';const oc=URL.createObjectURL;URL.createObjectURL=b=>{b.text().then(t=>window.__ics=t);return oc(b)}")
    M.ev("document.querySelector('[data-meetmenu]').click()"); time.sleep(.2)
    check('«⋯» menu has calendar / cancel / delete', M.ev("[...document.querySelectorAll('#popover button')].map(b=>Object.keys(b.dataset)[0]).join()") == 'ics,meet,delmeet')
    M.ev("document.querySelector('#popover [data-ics]').click()")
    ics = wait(lambda: M.ev("window.__ics"), 5) or ''
    check('«add to my calendar» makes an .ics event', 'BEGIN:VEVENT' in ics and 'DTSTART:' in ics and 'الناس' in ics, ics[:80])
    M.ev("document.querySelector('[data-meet][data-to=done]').click()")
    check('LIVE: student sees the meeting marked done', wait(lambda: 'تمّ ✓' in S.text('.meets'), 10))
    # من المتصل الآن، والدعوة الفورية، و«ابدأ اللقاء»
    M.go('#/board/113'); time.sleep(2.5)
    check('PRESENCE: teacher alone on a board gets «invite <student>»', wait(lambda: 'ادعُ' in M.text('#bdInvite') and 'طالب تجربة' in M.text('#bdInvite'), 12), M.text('#bdInvite'))
    check('PRESENCE: status says the student is online', 'متصل الآن' in M.text('#bdNet .long'), M.text('#bdNet'))
    M.ev("document.querySelector('#bdInvite').click()")
    check('INVITE: student gets a live banner with «join»', wait(lambda: 'يدعوك' in S.text('#liveBanner') and S.ev("document.querySelector('#liveBanner a').getAttribute('href')").startswith('#/board/113?sp=p'), 10), S.text('#liveBanner'))
    S.ev("document.querySelector('#liveBanner a').click()")
    check('INVITE: joining connects both on the board', wait(lambda: 'متصل مع' in S.text('#bdNet .long') and 'متصل مع' in M.text('#bdNet .long'), 25), (S.text('#bdNet'), M.text('#bdNet')))
    M.go('#/circle'); S.go('#/circle'); time.sleep(1.5)
    S.ev("document.querySelector('[data-ctab=meets]').click()")
    S.ev("document.querySelector('.meets [data-start]').click()")
    check('START: student lands on the surah board', wait(lambda: S.ev("location.hash").startswith('#/board/114?sp=p'), 5), S.ev("location.hash"))
    check('START: teacher gets «started the meeting» banner', wait(lambda: 'بدأ اللقاء' in M.text('#liveBanner'), 10), M.text('#liveBanner'))
    time.sleep(1); S.go('#/circle')
    check('START: leaving the board asks «did the meeting end?»', wait(lambda: 'انتهى اللقاء' in S.text('dialog.dlg h2'), 5))
    S.ev("document.querySelector('dialog.dlg button[value=ok]').click()")
    M.ev("document.querySelector('[data-calday=\"\"]')?.click()")
    check('START: the meeting is marked done for the teacher', wait(lambda: M.ev("document.querySelectorAll('.meets .st-done').length") >= 2, 10), M.ev("document.querySelectorAll('.meets .st-done').length"))
    hack = S.ev("""(async()=>{const s=window.supabase.createClient('https://ncovurfsntechgehnshf.supabase.co','sb_publishable_2hMM_m4LlHcIG_e8fdB99A_ZxcZ2N0W',{auth:{storageKey:'x'}});
      await s.auth.signInWithPassword({email:%s,password:%s});
      const me=(await s.auth.getUser()).data.user.id;
      const a=await s.from('tasks').insert({teacher_id:me,student_id:me,title:'x'});
      const b=await s.from('tasks').update({status:'approved'}).neq('id',0).select();
      const c=await s.from('profiles').update({board_code:'hack'}).eq('id',me);
      const d=await s.from('meetings').update({created_by:me,teacher_id:me}).neq('id',0);
      return [!!a.error,(b.data||[]).length,!!c.error,!!d.error]})()""" % (json.dumps(SE), json.dumps(SPW)))
    check('RLS: student cannot create/approve tasks, change codes, or reassign meetings', hack == [True, 0, True, True], hack)

    # مشاركة ملاحظة مع المعلّم والرد عليها
    S.go('#/surah/112'); time.sleep(1.2)
    S.ev("(()=>{const f=document.querySelector('#noteForm');f.text.value='كيف أقلقل الدال في «أحد» عند الوصل؟';f.type.value='question';f.requestSubmit()})()"); time.sleep(.6)
    check('new note shows «share with my teacher»', wait(lambda: 'شاركها مع معلّمي' in S.text('.notes-card .note [data-share]')), S.text('.notes-card .note .nact'))
    S.ev("document.querySelector('.notes-card .note [data-share]').click()")
    check('sharing marks the note as seen by the teacher', wait(lambda: 'يراها الشيخ تجربة' in S.text('.notes-card .note [data-share]')), S.text('.notes-card .note .nact'))
    check('LIVE: teacher sees the shared question', wait(lambda: 'أقلقل الدال' in M.text('[data-part=snotes]'), 10), M.text('[data-part=snotes]')[:80])
    check('LIVE: teacher is notified', 'شارك سؤالًا' in M.text('#toast'), M.text('#toast'))
    M.ev("document.querySelector('[data-replynote]').click()"); time.sleep(.4)
    M.ev("document.querySelector('dialog.dlg textarea[name=reply]').value='لا تقلقل عند الوصل، فقط عند الوقف';document.querySelector('dialog.dlg button[value=ok]').click()")
    check('teacher reply is saved', wait(lambda: 'ردّك' in M.text('[data-part=snotes]')))
    check('LIVE: student sees the reply under the note', wait(lambda: 'فقط عند الوقف' in S.text('.notes-card [data-reply]'), 10), S.text('.notes-card [data-reply]'))
    hack2 = M.ev("""(async()=>{const s=window.supabase.createClient('https://ncovurfsntechgehnshf.supabase.co','sb_publishable_2hMM_m4LlHcIG_e8fdB99A_ZxcZ2N0W',{auth:{storageKey:'y'}});
      await s.auth.signInWithPassword({email:%s,password:%s});
      const a=await s.from('notes').update({text:'x'}).neq('id',0).select();
      const b=await s.from('notes').insert({local_id:'z',surah:112,text:'x'}).select();
      return [(a.data||[]).length, (b.data||[]).length]})()""" % (json.dumps(TE), json.dumps(TP)))
    check('RLS: teacher cannot edit the student note text', hack2 == [0, 1], hack2)
    M.ev("""(async()=>{const s=window.supabase.createClient('https://ncovurfsntechgehnshf.supabase.co','sb_publishable_2hMM_m4LlHcIG_e8fdB99A_ZxcZ2N0W',{auth:{storageKey:'y'}});await s.from('notes').delete().eq('local_id','z')})()""")
    S.ev("document.querySelector('.notes-card .note [data-share]').click()")
    check('LIVE: unsharing removes it from the teacher', wait(lambda: 'أقلقل الدال' not in M.text('[data-part=snotes]'), 10))
    S.go('#/circle'); time.sleep(1)

    # التنظيف
    M.ev("document.querySelector('[data-calday=\"\"]')?.click()"); time.sleep(.3)
    for _ in range(4):
        if not M.has('[data-meetmenu]'): break
        M.ev("document.querySelector('[data-meetmenu]').click()"); time.sleep(.2); M.ev("document.querySelector('#popover [data-delmeet]').click()"); time.sleep(.3); M.ev("document.querySelector('dialog.dlg button[value=ok]').click()"); time.sleep(.8)
    M.ev("document.querySelector('[data-deltask]').click()"); time.sleep(.3); M.ev("document.querySelector('dialog.dlg button[value=ok]').click()")
    check('teacher deletes the task', wait(lambda: not M.has('.tasks li')))
    M.ev("document.querySelector('.circle-links [data-unlink]').click()"); time.sleep(.3); M.ev("document.querySelector('dialog.dlg button[value=ok]').click()")
    check('unlinking works', wait(lambda: 'لا ربط بعد' in M.text('.circle-links')))
    check('LIVE: student sees the unlink', wait(lambda: 'لا ربط بعد' in S.text('.circle-links'), 10))
    M.ev("document.querySelector('[data-signout]').click()")
    check('sign out returns to the form', wait(lambda: M.has('.auth-form')))
    errs = M.ev('__errs') + S.ev('__errs')
    check('no JS errors', not errs, errs)
finally:
    ch.kill()
print('ALL PASS' if ok else 'SOME FAILED'); sys.exit(0 if ok else 1)
