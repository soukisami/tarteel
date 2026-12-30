/* ───────────── الحساب و«حلقتي» (Supabase) ─────────────
 * اختياري: المنصة تعمل بلا حساب. بالحساب:
 * - ربط دائم بين معلّم وطالب (برابط الربط، ويقبله الطرف الآخر مرة واحدة)
 * - سبورات مشتركة تلقائيًا (رمز الحلقة = رمز سبورات المعلّم) بلا روابط دعوة
 * - مهام يضعها المعلّم، ويعلن الطالب «أنا جاهز»، ثم يقيّمها المعلّم.
 * الصلاحيات في قاعدة البيانات (RLS): لا يرى أحد إلا نفسه ومن ارتبط به.
 */
(() => {
  const SB_URL = 'https://ncovurfsntechgehnshf.supabase.co';
  const SB_KEY = 'sb_publishable_2hMM_m4LlHcIG_e8fdB99A_ZxcZ2N0W';   // مفتاح عام بطبيعته؛ الحماية بقواعد RLS
  const T = window.TARTEEL;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const { AR, esc, toast } = T;
  const SITE = /^https?:$/.test(location.protocol) ? location.origin + location.pathname : 'https://soukisami.github.io/tarteel/';
  const sb = window.supabase ? window.supabase.createClient(SB_URL, SB_KEY, { auth: { flowType: 'pkce', persistSession: true, detectSessionInUrl: true } }) : null;

  const A = { user: null, me: null, links: [], people: {}, tasks: [], ready: false };
  const KIND = { recite: 'تلاوة', memorize: 'حفظ', rules: 'أحكام', other: 'أخرى' };
  const STATUS = { assigned: 'مطلوبة', ready: 'جاهز للتسميع', approved: 'أحسنت ✓', redo: 'تحتاج مراجعة' };
  const ROLE = { student: 'طالب', teacher: 'معلّم' };
  const fmtDay = d => new Date(d + 'T12:00:00').toLocaleDateString('ar-u-nu-arab', { weekday: 'long', day: 'numeric', month: 'long' });
  const today = () => new Date().toISOString().slice(0, 10);
  const linkUrl = () => `${SITE}#/link/${A.me.link_code}`;
  const onPage = () => /^#\/(circle|link)/.test(location.hash);

  const ERR = [
    [/Invalid login credentials/i, 'البريد أو كلمة المرور غير صحيحة'],
    [/Email not confirmed/i, 'لم يُؤكَّد البريد بعد — افتح رسالة التأكيد في بريدك'],
    [/already registered|already exists/i, 'هذا البريد مسجَّل من قبل — سجّل الدخول'],
    [/Password should be at least/i, 'كلمة المرور قصيرة (٦ أحرف على الأقل)'],
    [/valid email|invalid.*email/i, 'البريد الإلكتروني غير صحيح'],
    [/after (\d+) seconds/i, (m) => `انتظر ${AR(m[1])} ثانية ثم أعد المحاولة`],
    [/email rate limit/i, 'بلغت خدمة البريد حدّها (بضع رسائل في الساعة). إن كنت أكّدت بريدك من قبل فادخل مباشرة، وإلا فأعد المحاولة بعد ساعة.'],
    [/rate limit|too many/i, 'محاولات كثيرة — انتظر قليلًا ثم أعد المحاولة'],
    [/fetch|network/i, 'لا اتصال بالإنترنت'],
  ];
  const errMsg = e => {
    const m = String((e && e.message) || e), hit = ERR.find(([r]) => r.test(m));
    return !hit ? 'حدث خطأ، أعد المحاولة' : typeof hit[1] === 'function' ? hit[1](m.match(hit[0])) : hit[1];
  };
  // عودة من رابط البريد بخطأ (?error=...) — غالبًا رابط استُعمل من قبل أو انتهى
  const urlErr = (() => {
    const q = new URLSearchParams(location.search.slice(1) + '&' + location.hash.slice(1).replace(/^[^?=]*\?/, ''));
    const code = q.get('error_code') || q.get('error');
    if (!code) return null;
    history.replaceState(null, '', location.pathname + '#/circle');
    return code === 'otp_expired' ? 'رابط التأكيد استُعمل من قبل أو انتهت صلاحيته. إن كنت ضغطته مرة فحسابك مؤكَّد — ادخل مباشرة. وإلا فاطلب رسالة جديدة.'
      : 'تعذّر التحقق من الرابط — جرّب الدخول، أو اطلب رسالة جديدة.';
  })();

  /* ── تحميل البيانات ── */
  async function load() {
    if (!sb || !A.user) { A.me = null; A.links = []; A.tasks = []; A.people = {}; return; }
    const uid = A.user.id;
    const [me, links, tasks] = await Promise.all([
      sb.from('profiles').select('*').eq('id', uid).single(),
      sb.from('links').select('*').order('created_at'),
      sb.from('tasks').select('*').order('created_at', { ascending: false }),
    ]);
    if (me.error) throw me.error;
    A.me = me.data; A.links = links.data || []; A.tasks = tasks.data || [];
    const ids = [...new Set(A.links.flatMap(l => [l.teacher_id, l.student_id]).filter(x => x !== uid))];
    A.people = {};
    if (ids.length) { const p = await sb.from('profiles').select('id,name,role,board_code').in('id', ids); (p.data || []).forEach(x => A.people[x.id] = x); }
    syncLocal();
  }
  const partner = l => A.people[l.teacher_id === A.user.id ? l.student_id : l.teacher_id] || { name: '…' };
  const accepted = () => A.links.filter(l => l.status === 'accepted');
  // الاسم ورمز السبورات من الحساب: الطالب يأخذ رمز معلّمه، فتصبح السبورات مشتركة دون دعوة
  function syncLocal() {
    const st = T.state.settings; let changed = false;
    if (A.me.name && st.name !== A.me.name) { st.name = A.me.name; changed = true; }
    const t = A.me.role === 'teacher' ? A.me : A.people[(accepted()[0] || {}).teacher_id];
    const code = t && t.board_code;
    if (code && st.boardCode !== code && (A.me.role === 'teacher' ? true : !!accepted().length)) { st.boardCode = code; changed = true; }
    if (changed) T.save();
  }
  function badge() {
    const a = $('[data-nav=circle]'); if (!a) return;
    let n = 0;
    if (A.me) {
      n += A.links.filter(l => l.status === 'pending' && l.requested_by !== A.user.id).length;
      n += A.tasks.filter(t => A.me.role === 'teacher' ? t.status === 'ready' : ['assigned', 'redo'].includes(t.status)).length;
    }
    let b = $('.nav-badge', a);
    if (!n) { if (b) b.remove(); return; }
    if (!b) { b = document.createElement('b'); b.className = 'nav-badge'; a.append(b); }
    b.textContent = AR(n);
  }
  async function refresh() { try { await load(); } catch (e) { /* يبقى ما لدينا */ } badge(); if (onPage() && location.hash.startsWith('#/circle')) draw(); }

  /* ── الصفحة ── */
  let app = null;
  function render(el) { app = el; if (!sb) { app.innerHTML = '<div class="card circle-empty"><h2>الحساب غير متاح</h2><p class="muted">تعذّر تحميل مكتبة الحسابات.</p></div>'; return; } if (!A.ready) { app.innerHTML = '<p class="muted">جارٍ التحميل…</p>'; return; } draw(); }
  function draw() { if (!app || !location.hash.startsWith('#/circle')) return; app.innerHTML = A.user && A.me ? homeHTML() : authHTML(); (A.user && A.me ? bindHome : bindAuth)(); }

  function authHTML(mode = 'in') {
    const pend = sessionStorage.getItem('tarteel.link');
    return `<div class="circle-auth card">
      <h1>حلقتي</h1>
      <p class="muted">بالحساب تبقى مرتبطًا بمعلّمك دائمًا: سبورات مشتركة دون روابط، ومهام يضعها لك ويقيّمها. المنصة تعمل كما هي بلا حساب.</p>
      ${urlErr && !A.user ? `<p class="dlg-warn">${urlErr}</p>` : ''}
      ${pend ? '<p class="dlg-warn">لديك رابط ربط بانتظارك — سجّل الدخول أو أنشئ حسابًا لإتمامه.</p>' : ''}
      <div class="seg auth-tabs"><button data-tab="in" class="${mode === 'in' ? 'on' : ''}">تسجيل الدخول</button><button data-tab="up" class="${mode === 'up' ? 'on' : ''}">حساب جديد</button></div>
      <form class="auth-form" data-mode="${mode}">
        ${mode === 'up' ? `<label class="dlg-field">اسمك<input name="name" required maxlength="40" placeholder="مثلًا: يوسف"></label>
        <div class="dlg-field">أنا<div class="role-pick">
          <label><input type="radio" name="role" value="student" checked><span>طالب</span></label>
          <label><input type="radio" name="role" value="teacher"><span>معلّم</span></label></div></div>` : ''}
        <label class="dlg-field">البريد الإلكتروني<input name="email" type="email" required dir="ltr" autocomplete="email"></label>
        <label class="dlg-field">كلمة المرور<input name="password" type="password" required minlength="6" dir="ltr" autocomplete="${mode === 'up' ? 'new-password' : 'current-password'}"></label>
        <p class="auth-msg" hidden></p>
        <button type="button" class="link-btn auth-resend" hidden>أرسل رسالة التأكيد مرة أخرى</button>
        <button class="btn primary">${mode === 'up' ? 'أنشئ الحساب' : 'ادخل'}</button>
      </form></div>`;
  }
  function bindAuth() {
    $$('[data-tab]', app).forEach(b => b.onclick = () => { app.innerHTML = authHTML(b.dataset.tab); bindAuth(); });
    const f = $('.auth-form', app), msg = $('.auth-msg', app);
    const say = (t, ok) => { msg.hidden = false; msg.textContent = t; msg.classList.toggle('ok', !!ok); };
    f.onsubmit = async e => {
      e.preventDefault(); const d = new FormData(f), btn = $('button', f); btn.disabled = true;
      try {
        if (f.dataset.mode === 'up') {
          const r = await sb.auth.signUp({ email: d.get('email').trim(), password: d.get('password'),
            options: { data: { name: d.get('name').trim(), role: d.get('role') }, emailRedirectTo: SITE + '#/circle' } });
          if (r.error) throw r.error;
          // بريد مسجَّل ومؤكَّد من قبل: Supabase يردّ بنجاح شكلي بلا هويات
          if (r.data.user && !(r.data.user.identities || []).length) { say('هذا البريد مسجَّل من قبل — ادخل بكلمة مرورك.'); app.innerHTML = authHTML('in'); bindAuth(); $('.auth-form', app).email.value = d.get('email').trim(); $('.auth-msg', app).hidden = false; $('.auth-msg', app).textContent = 'هذا البريد مسجَّل من قبل — ادخل بكلمة مرورك.'; return; }
          if (!r.data.session) { say('أُرسلت رسالة تأكيد إلى بريدك (انظر أيضًا في «غير المرغوب»). اضغط الرابط مرة واحدة، ثم ادخل هنا.', true); resend.hidden = false; }
        } else {
          const r = await sb.auth.signInWithPassword({ email: d.get('email').trim(), password: d.get('password') });
          if (r.error) throw r.error;
        }
      } catch (err) {
        say(errMsg(err));
        if (/not confirmed/i.test(err.message || '')) resend.hidden = false;
      }
      btn.disabled = false;
    };
    const resend = $('.auth-resend', app);
    resend.onclick = async () => {
      const email = f.email.value.trim(); if (!email) { say('اكتب بريدك أولًا'); return; }
      resend.disabled = true;
      const r = await sb.auth.resend({ type: 'signup', email, options: { emailRedirectTo: SITE + '#/circle' } });
      say(r.error ? errMsg(r.error) : 'أُرسلت رسالة جديدة — افتح أحدث رسالة فقط.', !r.error);
      setTimeout(() => { resend.disabled = false; }, 60000);
    };
  }

  function homeHTML() {
    const me = A.me, isT = me.role === 'teacher', uid = A.user.id;
    const incoming = A.links.filter(l => l.status === 'pending' && l.requested_by !== uid);
    const outgoing = A.links.filter(l => l.status === 'pending' && l.requested_by === uid);
    const acc = accepted();
    return `<div class="circle-page">
      <section class="card circle-me">
        <div class="avatar">${esc((me.name || '؟').trim().charAt(0))}</div>
        <div><h1>${esc(me.name || 'بلا اسم')}</h1><span class="muted">${ROLE[me.role]} · <span dir="ltr">${esc(A.user.email || '')}</span></span></div>
        <div class="circle-me-actions"><button class="btn small" data-edit-me>تعديل</button><button class="btn small" data-signout>خروج</button></div>
      </section>

      ${incoming.length ? `<section class="card circle-req"><h2>طلبات ربط</h2>${incoming.map(l => `<div class="req-row"><b>${esc(partner(l).name)}</b><span class="muted">${ROLE[partner(l).role] || ''} يطلب الربط بك</span>
        <button class="btn small primary" data-accept="${l.id}">اقبل</button><button class="btn small" data-unlink="${l.id}">ارفض</button></div>`).join('')}</section>` : ''}

      <section class="card circle-links">
        <h2>${isT ? 'طلابي' : 'معلّمي'}</h2>
        ${acc.length ? `<div class="people">${acc.map(l => `<div class="person"><div class="avatar sm">${esc((partner(l).name || '؟').charAt(0))}</div><b>${esc(partner(l).name)}</b><button class="btn small ghost" data-unlink="${l.id}" title="إلغاء الربط">إلغاء الربط</button></div>`).join('')}</div>
          <p class="muted small">سبورات السور مشتركة بينكم تلقائيًا — افتح أي سورة ثم «السبورة».</p>` : `<p class="muted">لا ربط بعد.</p>`}
        ${outgoing.map(l => `<p class="muted small">أرسلت طلب ربط إلى <b>${esc(partner(l).name)}</b> — بانتظار القبول. <button class="link-btn" data-unlink="${l.id}">إلغاء</button></p>`).join('')}
        <div class="link-box">
          <div><b>رابط الربط الخاص بك</b><p class="muted small">أرسله إلى ${isT ? 'طالبك' : 'معلّمك'}؛ يفتحه ويسجّل الدخول، ثم تقبل طلبه هنا مرة واحدة.</p></div>
          <button class="btn small primary" data-copylink>انسخ الرابط</button>
        </div>
      </section>

      ${isT ? teacherTasksHTML(acc) : studentTasksHTML()}
    </div>`;
  }
  const taskRow = (t, isT) => {
    const s = t.surah && T.bySurah(t.surah), late = t.due && t.due < today() && ['assigned', 'redo'].includes(t.status);
    return `<li class="task st-${t.status}">
      <div class="task-main">
        <div class="task-top"><span class="kind">${KIND[t.kind]}</span><b>${esc(t.title)}</b><span class="status">${STATUS[t.status]}</span></div>
        <div class="muted small">${s ? `<a href="#/surah/${s.n}">سورة ${esc(s.name)}</a>` : ''}${t.due ? ` · ${late ? '<span class="late">متأخرة — </span>' : ''}قبل ${fmtDay(t.due)}` : ''}${isT ? ` · ${esc((A.people[t.student_id] || {}).name || '')}` : ''}</div>
        ${t.note ? `<p class="task-note">${esc(t.note)}</p>` : ''}
        ${t.feedback ? `<p class="task-fb"><b>ملاحظة المعلّم:</b> ${esc(t.feedback)}</p>` : ''}
      </div>
      <div class="task-actions">${isT
        ? `<button class="btn small primary" data-grade="${t.id}" data-to="approved">أحسنت ✓</button><button class="btn small" data-grade="${t.id}" data-to="redo">تحتاج مراجعة</button><button class="btn small ghost" data-deltask="${t.id}" title="حذف المهمة">حذف</button>`
        : t.status === 'approved' ? '' : t.status === 'ready' ? `<button class="btn small" data-ready="${t.id}" data-v="0">تراجع</button>` : `<button class="btn small primary" data-ready="${t.id}" data-v="1">أنا جاهز</button>`}</div>
    </li>`;
  };
  function teacherTasksHTML(acc) {
    if (!acc.length) return '<section class="card"><h2>المهام</h2><p class="muted">بعد ربط طالب بك يمكنك أن تضع له مهامًا هنا.</p></section>';
    const open = A.tasks.filter(t => t.status !== 'approved'), done = A.tasks.filter(t => t.status === 'approved');
    return `<section class="card circle-tasks">
      <h2>مهمة جديدة</h2>
      <form class="task-form">
        ${acc.length > 1 ? `<label class="dlg-field">الطالب<select name="student">${acc.map(l => `<option value="${l.student_id}">${esc(partner(l).name)}</option>`).join('')}</select></label>` : `<input type="hidden" name="student" value="${acc[0].student_id}">`}
        <label class="dlg-field">النوع<select name="kind">${Object.entries(KIND).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
        <label class="dlg-field">السورة<select name="surah"><option value="">—</option>${(window.SURAHS || []).map(s => `<option value="${s.n}">${esc(s.name)}</option>`).join('')}</select></label>
        <label class="dlg-field">الموعد<input type="date" name="due" min="${today()}"></label>
        <label class="dlg-field wide">العنوان<input name="title" maxlength="200" placeholder="يُكتب تلقائيًا إن تركته، مثل: تلاوة سورة الفلق"></label>
        <label class="dlg-field wide">توجيه (اختياري)<input name="note" maxlength="2000" placeholder="مثلًا: انتبه للقلقلة في «الفلق» و«وقب»"></label>
        <button class="btn primary">أضف المهمة</button>
      </form>
    </section>
    <section class="card circle-tasks"><h2>المهام الجارية ${open.length ? `<small>(${AR(open.length)})</small>` : ''}</h2>
      ${open.length ? `<ul class="tasks">${open.map(t => taskRow(t, true)).join('')}</ul>` : '<p class="muted">لا مهام جارية.</p>'}</section>
    ${done.length ? `<section class="card circle-tasks"><h2>أُنجزت <small>(${AR(done.length)})</small></h2><ul class="tasks">${done.map(t => taskRow(t, true)).join('')}</ul></section>` : ''}`;
  }
  function studentTasksHTML() {
    const open = A.tasks.filter(t => t.status !== 'approved'), done = A.tasks.filter(t => t.status === 'approved');
    return `<section class="card circle-tasks"><h2>مهامي ${open.length ? `<small>(${AR(open.length)})</small>` : ''}</h2>
      ${open.length ? `<ul class="tasks">${open.map(t => taskRow(t, false)).join('')}</ul>` : `<p class="muted">${accepted().length ? 'لا مهام الآن — أحسنت!' : 'بعد الربط بمعلّمك تظهر مهامك هنا.'}</p>`}</section>
      ${done.length ? `<section class="card circle-tasks"><h2>أنجزتها <small>(${AR(done.length)})</small></h2><ul class="tasks">${done.map(t => taskRow(t, false)).join('')}</ul></section>` : ''}`;
  }
  function bindHome() {
    const run = async (p, ok) => { const r = await p; if (r && r.error) { toast(errMsg(r.error), 3500); return false; } if (ok) toast(ok); await refresh(); return true; };
    $('[data-signout]', app).onclick = async () => { await sb.auth.signOut(); toast('خرجت من الحساب'); };
    $('[data-copylink]', app).onclick = () => T.copyText(linkUrl(), `نُسخ رابط الربط — أرسله إلى ${A.me.role === 'teacher' ? 'طالبك' : 'معلّمك'}`);
    $('[data-edit-me]', app).onclick = async () => {
      const f = await T.dialogBox({ title: 'تعديل الحساب', ok: 'حفظ', body: `<label class="dlg-field">الاسم<input name="name" value="${esc(A.me.name)}" maxlength="40" required></label>
        <div class="dlg-field">أنا<div class="role-pick">${Object.entries(ROLE).map(([k, v]) => `<label><input type="radio" name="role" value="${k}" ${A.me.role === k ? 'checked' : ''}><span>${v}</span></label>`).join('')}</div></div>` });
      if (f) run(sb.from('profiles').update({ name: f.get('name').trim(), role: f.get('role') }).eq('id', A.user.id), 'حُفظ');
    };
    $$('[data-accept]', app).forEach(b => b.onclick = () => run(sb.rpc('accept_link', { link_id: +b.dataset.accept }), 'تمّ الربط — أصبحت السبورات مشتركة بينكما'));
    $$('[data-unlink]', app).forEach(b => b.onclick = async () => {
      if (await T.dialogBox({ title: 'إلغاء الربط؟', body: '<p>لن تعودا مرتبطين، وتبقى المهام السابقة محفوظة.</p>', ok: 'ألغِ الربط', danger: true }))
        run(sb.from('links').delete().eq('id', +b.dataset.unlink), 'أُلغي الربط');
    });
    $$('[data-ready]', app).forEach(b => b.onclick = () => run(sb.rpc('set_task_ready', { task_id: +b.dataset.ready, ready: b.dataset.v === '1' }), b.dataset.v === '1' ? 'أُبلغ معلّمك أنك جاهز' : null));
    $$('[data-grade]', app).forEach(b => b.onclick = async () => {
      const t = A.tasks.find(x => x.id === +b.dataset.grade), good = b.dataset.to === 'approved';
      const f = await T.dialogBox({ title: good ? 'أحسنت ✓' : 'تحتاج مراجعة', ok: 'حفظ', body: `<p>${esc(t.title)}</p><label class="dlg-field">ملاحظة للطالب (اختياري)<input name="fb" value="${esc(t.feedback)}" maxlength="2000" placeholder="${good ? 'مثلًا: قلقلة ممتازة' : 'مثلًا: راجع الغنة في «الناس»'}"></label>` });
      if (f) run(sb.from('tasks').update({ status: b.dataset.to, feedback: (f.get('fb') || '').trim(), updated_at: new Date().toISOString() }).eq('id', t.id), 'حُفظ التقييم');
    });
    $$('[data-deltask]', app).forEach(b => b.onclick = async () => {
      if (await T.dialogBox({ title: 'حذف المهمة؟', body: '', ok: 'احذف', danger: true })) run(sb.from('tasks').delete().eq('id', +b.dataset.deltask), 'حُذفت المهمة');
    });
    const tf = $('.task-form', app);
    if (tf) tf.onsubmit = async e => {
      e.preventDefault(); const d = new FormData(tf), s = d.get('surah') && T.bySurah(d.get('surah'));
      const title = (d.get('title') || '').trim() || `${KIND[d.get('kind')]}${s ? ' سورة ' + s.name : ''}`;
      run(sb.from('tasks').insert({ teacher_id: A.user.id, student_id: d.get('student'), kind: d.get('kind'), surah: s ? s.n : null, due: d.get('due') || null, title, note: (d.get('note') || '').trim() }), 'أُضيفت المهمة');
    };
  }

  /* ── رابط الربط: #/link/الرمز ── */
  async function link(code, el) {
    app = el;
    if (!/^[0-9a-f]{16}$/.test(code || '')) { location.replace('#/circle'); toast('رابط الربط غير صحيح', 3000); return; }
    if (!A.ready) { el.innerHTML = '<p class="muted">جارٍ التحميل…</p>'; await readyP; }
    if (!A.user) { sessionStorage.setItem('tarteel.link', code); location.replace('#/circle'); toast('سجّل الدخول أو أنشئ حسابًا لإتمام الربط', 3500); return; }
    await finishLink(code);
  }
  async function finishLink(code) {
    sessionStorage.removeItem('tarteel.link');
    const r = await sb.rpc('request_link', { code });
    const m = { ok: 'أُرسل طلب الربط — يظهر للطرف الآخر في «حلقتي» ليقبله', self: 'هذا رابطك أنت', same_role: 'لا يمكن ربط حسابين لهما الدور نفسه (معلّم/طالب) — غيّر دورك من «تعديل»', bad_code: 'رابط الربط غير صحيح' };
    toast(r.error ? errMsg(r.error) : m[r.data] || r.data, 4000);
    location.replace('#/circle'); await refresh();
  }

  /* ── البدء ── */
  let readyRes; const readyP = new Promise(r => readyRes = r);
  async function onSession(session) {
    A.user = session ? session.user : null;
    await refresh(); A.ready = true; readyRes();
    const pend = sessionStorage.getItem('tarteel.link');
    if (A.user && pend) finishLink(pend);
    else if (onPage()) draw();
  }
  if (sb) {
    sb.auth.getSession().then(({ data }) => onSession(data.session));
    sb.auth.onAuthStateChange((ev, session) => { if (ev === 'SIGNED_IN' || ev === 'SIGNED_OUT') setTimeout(() => onSession(session), 0); });
    addEventListener('visibilitychange', () => { if (!document.hidden && A.user) refresh(); });
    // رابط تأكيد البريد (PKCE) يعود بـ ?code= ؛ نظّف العنوان بعد الدخول
    if (location.search.includes('code=')) setTimeout(() => history.replaceState(null, '', location.pathname + (location.hash || '#/circle')), 1500);
  } else { A.ready = true; readyRes(); }
  window.ACCOUNT = { render, link, get me() { return A.me; } };
})();
