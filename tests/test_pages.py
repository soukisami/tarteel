# اختبار صفحات المسار والسورة والأحكام والملاحظات بعد تحسينات تجربة الاستخدام (يتطلب: pip install websocket-client).
import json, os, subprocess, sys, tempfile, time, urllib.request, websocket
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 9361
ch = subprocess.Popen(['google-chrome', '--headless=new', '--no-sandbox', '--disable-gpu', '--mute-audio', f'--remote-debugging-port={PORT}',
                       f'--user-data-dir={tempfile.mkdtemp()}', '--window-size=1300,900', 'about:blank'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
ok = True
try:
    for _ in range(50):
        try: tabs = json.load(urllib.request.urlopen(f'http://127.0.0.1:{PORT}/json')); break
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
    def size(w, h): cmd('Emulation.setDeviceMetricsOverride', width=w, height=h, deviceScaleFactor=1, mobile=w < 600)
    go = lambda h, t=.8: (ev(f"location.hash={json.dumps(h)}"), time.sleep(t))
    txt = lambda sel: ev(f"(document.querySelector({json.dumps(sel)})||{{}}).textContent||''")
    cmd('Page.enable'); cmd('Runtime.enable')
    cmd('Page.addScriptToEvaluateOnNewDocument', source="window.__errs=[];addEventListener('error',e=>__errs.push(String(e.message)));")
    cmd('Page.navigate', url=f'file://{ROOT}/index.html#/'); time.sleep(1.5)

    # المسار
    check('first visit shows «طريقة اللقاء» at the top', ev("!!document.querySelector('.hero + .section-title + .method')"))
    total = ev("window.SURAHS.length.toLocaleString('ar-u-nu-arab')")
    check('progress ring shows 0 of all surahs', '٠' in txt('.ring') and total in txt('.ring'), txt('.ring'))
    check('Juz Amma is complete (no «coming soon» surahs)', ev("document.querySelectorAll('.jnode.locked').length") == 0 and ev("document.querySelectorAll('.jnode').length") == 37)
    check('revision lessons are marked on the path', ev("[...document.querySelectorAll('.review-chip')].length") > 10)
    check('«you are here» marks the next surah', ev("document.querySelectorAll('.jnode.here').length") == 1 and 'الناس' in txt('.jnode.here h3'))
    go('#/rules'); go('#/')
    check('later visits fold «طريقة اللقاء» to the bottom', ev("document.querySelectorAll('.method').length==1 && !!document.querySelector('details.method-more .method')"))
    ev("(()=>{const s=JSON.parse(localStorage.getItem('tarteel.v1'));s.surahs['114']={...(s.surahs['114']||{}),status:'done',notes:[]};localStorage.setItem('tarteel.v1',JSON.stringify(s))})()")
    cmd('Page.reload'); time.sleep(1.5)
    check('ring counts a mastered surah', txt('.ring b') == '١', txt('.ring'))

    # صفحة السورة
    go('#/surah/113', 1.2)
    check('board and invite moved to the page header', ev("!!document.querySelector('.crumbs a[href=\"#/board/113\"]') && !!document.querySelector('.crumbs [data-invite]')"))
    check('first row has the 5 colour modes (with «مخصّص»)', ev("document.querySelectorAll('.toolbar [data-mode]').length") == 5)
    # التلوين المخصّص
    COLOURS = "[...new Set([...document.querySelectorAll('#quran .t:not(.plain)')].map(t=>getComputedStyle(t).getPropertyValue('--c').trim()))]"
    ev("document.querySelector('[data-mode=custom]').click()"); time.sleep(.6)
    check('«مخصّص» opens the rule chooser with this surah\'s rules', ev("!document.querySelector('#popover').hidden && document.querySelectorAll('#popover .cm-item').length == Object.keys(RULES).filter(r => document.querySelector('#quran .t[data-r~=' + r + ']')).length"), ev("document.querySelectorAll('#popover .cm-item').length"))
    ev("document.querySelector('#popover [data-cm=none]').click()"); time.sleep(.3)
    check('«لا شيء» clears all colours, menu stays open', ev(COLOURS) == [] and ev("!document.querySelector('#popover').hidden"), ev(COLOURS))
    ev("document.querySelector('#popover input[value=ik]').click()"); time.sleep(.3)
    check('picking one rule colours only it', ev(COLOURS) == [ev("RULES.ik.color")] and 'الإخفاء' in txt('.legend'), ev(COLOURS))
    ev("document.body.click()"); time.sleep(.2)
    check('clicking outside closes the chooser', ev("document.querySelector('#popover').hidden"))
    go('#/surah/114', 1)
    check('custom choice carries to other surahs', ev("document.querySelector('[data-mode=custom]').classList.contains('on')") and ev(COLOURS) == [ev("RULES.ik.color")], ev(COLOURS))
    ev("document.querySelector('[data-mode=lesson]').click()"); time.sleep(.4)
    go('#/surah/113', 1)
    ev("document.querySelector('[data-view]').click()"); time.sleep(.2)
    check('«العرض» opens wajh and font size', ev("!document.querySelector('#popover').hidden && document.querySelectorAll('#popover [data-wajh]').length==2 && document.querySelectorAll('#popover [data-size]').length==2"))
    before = ev("getComputedStyle(document.documentElement).getPropertyValue('--quran-size')")
    ev("document.querySelector('#popover [data-size=\"1\"]').click()")
    check('font size changes from the menu', ev("getComputedStyle(document.documentElement).getPropertyValue('--quran-size')") != before)
    ev("document.querySelector('#popover [data-wajh=silah]').click()"); time.sleep(.5)
    check('wajh changes from the menu', ev("JSON.parse(localStorage.getItem('tarteel.v1')).settings.wajh") == 'silah')
    ev("document.querySelector('[data-view]').click()"); time.sleep(.1); ev("document.querySelector('#popover [data-wajh=iskan]').click()"); time.sleep(.4)
    check('surah tabs are hidden on desktop', ev("getComputedStyle(document.querySelector('.stabs')).display") == 'none')

    # الهاتف: شريط سفلي، تبويبات السورة، لا تمرير جانبي
    size(390, 844); time.sleep(.3)
    for h in ('#/', '#/surah/113', '#/rules', '#/notes', '#/boards', '#/circle', '#/sources', '#/board/113'):
        go(h, .8)
        w = ev("document.documentElement.scrollWidth")
        if w > 391: check(f'no sideways scroll on {h}', False, w)
    check('no sideways scroll on any page (phone)', True)
    go('#/surah/113', 1)
    check('phone: bottom nav is fixed at the bottom', ev("(()=>{const r=document.querySelector('.mainnav').getBoundingClientRect();return getComputedStyle(document.querySelector('.mainnav')).position=='fixed' && Math.abs(r.bottom-innerHeight)<2})()"))
    check('phone: mushaf tab shows the mushaf only', ev("getComputedStyle(document.querySelector('.side')).display") == 'none')
    ev("document.querySelector('.stabs [data-stab=rules]').click()"); time.sleep(.2)
    check('phone: rules tab shows the lesson, hides the mushaf and notes', ev("getComputedStyle(document.querySelector('.pane-mushaf')).display=='none' && getComputedStyle(document.querySelector('.lesson-head')).display!='none' && getComputedStyle(document.querySelector('.notes-card')).display=='none'"))
    ev("document.querySelector('.side [data-spot]').click()"); time.sleep(.3)
    check('phone: «where in the surah?» jumps back to the mushaf tab', ev("document.querySelector('.surah-layout').dataset.stab") == 'mushaf')
    ev("document.querySelector('.stabs [data-stab=notes]').click()"); time.sleep(.2)
    check('phone: notes tab shows only the notes', ev("getComputedStyle(document.querySelector('.notes-card')).display!='none' && getComputedStyle(document.querySelector('.lesson-head')).display=='none'"))
    go('#/board/113', 1.2)
    check('phone board: no bottom nav, ayat panel folded, full title fits', ev("getComputedStyle(document.querySelector('.mainnav')).display=='none' && document.querySelector('#bdMain').classList.contains('noside') && document.querySelector('.ts-title').scrollWidth<=document.querySelector('.ts-title').clientWidth+1"))
    size(1300, 900); time.sleep(.3)

    # الأحكام: التقدّم والبحث والتدريب
    go('#/rules', 1)
    check('rules page shows learned count', '١' in txt('.rules-progress b'), txt('.rules-progress'))
    check('learned rule has a ✓ badge', 'الغنة' in ev("[...document.querySelectorAll('.rule-tile.lv-done h3')].map(h=>h.textContent).join()"))
    ev("(()=>{const i=document.querySelector('#ruleQ');i.value='اخفاء';i.dispatchEvent(new Event('input'))})()"); time.sleep(.2)
    names = ev("[...document.querySelectorAll('.rule-tile h3')].map(h=>h.childNodes[0].textContent)")
    check('search ignores hamza/diacritics («اخفاء» finds الإخفاء)', names and all('خفاء' in n for n in names) and len(names) >= 2, names)
    ev("(()=>{const i=document.querySelector('#ruleQ');i.value='zzz';i.dispatchEvent(new Event('input'))})()"); time.sleep(.2)
    check('search with no match says so', 'لا حكم يطابق' in txt('#rulesList'))
    ev("(()=>{const i=document.querySelector('#ruleQ');i.value='';i.dispatchEvent(new Event('input'))})()")
    go('#/rule/qq', 1)
    check('rule page offers practice', 'ابدأ التدريب' in txt('#quiz'))
    ev("document.querySelector('[data-qstart]').click()"); time.sleep(.2)
    n_opts = ev("document.querySelectorAll('.quiz-opt').length")
    check('practice question has 4 word choices', n_opts == 4, n_opts)
    for _ in range(5):
        if not ev("!!document.querySelector('.quiz-opt')"): break
        ev("document.querySelector('.quiz-opt').click()"); time.sleep(.1)
        check_fb = ev("!document.querySelector('.quiz-fb').hidden && !!document.querySelector('.quiz-opt.right')")
        if not check_fb: check('answer shows the right word', False)
        ev("document.querySelector('[data-qnext]').click()"); time.sleep(.1)
    check('practice ends with a score', 'من ٥' in txt('.quiz-end'), txt('.quiz-end'))

    # الملاحظات: الحالة الفارغة، البحث، تصفية السورة
    go('#/notes', .8)
    check('empty notebook guides to the next surah', ev("!!document.querySelector('.notes-empty a[href*=\"tab=notes\"]')"), txt('.notes-empty a'))
    ev("document.querySelector('.notes-empty a').click()"); time.sleep(1.2)
    check('the guide link focuses the note box', ev("document.activeElement && document.activeElement.name") == 'text')
    for t, ty in (('أخطأت في مد الألف', 'mistake'), ('سؤال عن الغنة في الناس', 'question')):
        ev(f"(()=>{{const f=document.querySelector('#noteForm');f.text.value={json.dumps(t)};f.type.value='{ty}';f.requestSubmit()}})()"); time.sleep(.4)
    go('#/surah/112', .8)
    ev("(()=>{const f=document.querySelector('#noteForm');f.text.value='ملاحظة في الإخلاص';f.requestSubmit()})()"); time.sleep(.4)
    check('no share button without an account (private by default)', not ev("!!document.querySelector('[data-share]')"))
    go('#/notes', .8)
    check('notes page lists all 3', ev("document.querySelectorAll('#notesList .note').length") == 3)
    ev("(()=>{const i=document.querySelector('#noteQ');i.value='الغنه';i.dispatchEvent(new Event('input'))})()"); time.sleep(.5)
    check('search finds by word (ignoring ة/ه)', ev("document.querySelectorAll('#notesList .note').length") == 1 and 'الغنة' in txt('#notesList'))
    check('search keeps focus in the box', ev("document.activeElement.id") == 'noteQ')
    ev("(()=>{const i=document.querySelector('#noteQ');i.value='';i.dispatchEvent(new Event('input'))})()"); time.sleep(.5)
    ev("(()=>{const s=document.querySelector('#noteS');s.value='112';s.dispatchEvent(new Event('change'))})()"); time.sleep(.3)
    check('surah filter shows only that surah', ev("document.querySelectorAll('#notesList .note').length") == 1 and 'الإخلاص' in txt('#notesList'))
    # صفحة المصادر
    check('footer links to the sources page', ev("!!document.querySelector('.site-foot a[href=\"#/sources\"]')"))
    ev("location.hash='#/sources?s=data'"); time.sleep(.8)
    check('sources page has all sections', ev("document.querySelectorAll('.src-sec').length") == 7 and 'مجمع الملك فهد' in txt('#src-text') and 'الطرابلسي' in txt('#src-audio'))
    check('sources page scrolls to the asked section', ev("Math.abs(document.querySelector('#src-data').getBoundingClientRect().top)<80"))
    ev("location.hash='#/notes'"); time.sleep(.8)
    check('notes backup links to sources', ev("!!document.querySelector('.backup a[href=\"#/sources?s=data\"]')"))
    errs = ev('__errs')
    check('no JS errors', not errs, errs)
finally:
    ch.kill()
print('ALL PASS' if ok else 'SOME FAILED'); sys.exit(0 if ok else 1)
