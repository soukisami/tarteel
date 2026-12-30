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
    if (!sb || !A.user) { A.me = null; A.links = []; A.tasks = []; A.meets = []; A.people = {}; return; }
    const uid = A.user.id;
    const since = new Date(Date.now() - 60 * 864e5).toISOString();
    const [me, links, tasks, meets] = await Promise.all([
      sb.from('profiles').select('*').eq('id', uid).single(),
      sb.from('links').select('*').order('created_at'),
      sb.from('tasks').select('*').order('created_at', { ascending: false }),
      sb.from('meetings').select('*').gte('starts_at', since).order('starts_at'),
    ]);
    if (me.error) throw me.error;
    A.me = me.data; A.links = links.data || []; A.tasks = tasks.data || []; A.meets = meets.data || [];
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
  async function refresh(live) {
    const before = live && snapshot();
    try { await load(); } catch (e) { /* يبقى ما لدينا */ }
    if (before) notifyChanges(before);
    badge(); if (location.hash.startsWith('#/circle')) draw();
  }
  // تنبيه بما غيّره الطرف الآخر (عند التحديث المباشر)
  const snapshot = () => ({ tasks: new Map(A.tasks.map(t => [t.id, t.status])), meets: new Set(A.meets.map(m => m.id + ':' + m.status + ':' + m.starts_at)), links: new Map(A.links.map(l => [l.id, l.status])) });
  function notifyChanges(b) {
    if (!A.me) return;
    const isT = A.me.role === 'teacher', who = id => (A.people[id] || {}).name || 'الطرف الآخر';
    const msgs = [];
    A.tasks.forEach(t => {
      const was = b.tasks.get(t.id);
      if (was === undefined && !isT) msgs.push(`مهمة جديدة من ${who(t.teacher_id)}: ${t.title}`);
      else if (was && was !== t.status) {
        if (isT && t.status === 'ready') msgs.push(`${who(t.student_id)} جاهز للتسميع: ${t.title}`);
        if (!isT && t.status === 'approved') msgs.push(`أحسنت ✓ — ${t.title}`);
        if (!isT && t.status === 'redo') msgs.push(`تحتاج مراجعة: ${t.title}`);
      }
    });
    A.links.forEach(l => { const was = b.links.get(l.id); if (was === undefined && l.requested_by !== A.user.id) msgs.push(`طلب ربط جديد من ${who(l.requested_by)}`); else if (was === 'pending' && l.status === 'accepted') msgs.push(`قبل ${partner(l).name} طلب الربط`); });
    const nm = A.meets.filter(m => !b.meets.has(m.id + ':' + m.status + ':' + m.starts_at) && m.created_by !== A.user.id);
    if (nm.length) msgs.push(nm.length === 1 ? `${who(nm[0].created_by)} ${nm[0].status === 'cancelled' ? 'ألغى لقاء' : 'حدّد لقاء'} ${fmtWhen(nm[0].starts_at)}` : `تحديث في المواعيد (${AR(nm.length)})`);
    if (msgs.length) toast(msgs.slice(0, 2).join(' · '), 5000);
  }
  // التحديث المباشر (Supabase Realtime): أي تغيير في المهام أو الربط أو المواعيد يعيد التحميل
  let chan = null, liveT = 0;
  function subscribe() {
    if (chan || !A.user) return;
    const kick = () => { clearTimeout(liveT); liveT = setTimeout(() => refresh(true), 250); };
    chan = sb.channel('circle-' + A.user.id);
    ['tasks', 'links', 'meetings'].forEach(table => chan.on('postgres_changes', { event: '*', schema: 'public', table }, kick));
    chan.subscribe();
  }
  function unsubscribe() { if (chan) { sb.removeChannel(chan); chan = null; } }

  /* ── الصفحة ── */
  let app = null;
  function render(el) { app = el; if (!sb) { app.innerHTML = '<div class="card circle-empty"><h2>الحساب غير متاح</h2><p class="muted">تعذّر تحميل مكتبة الحسابات.</p></div>'; return; } if (!A.ready) { app.innerHTML = '<p class="muted">جارٍ التحميل…</p>'; return; } draw(); }
  function draw() {
    if (!app || !location.hash.startsWith('#/circle')) return;
    if (!(A.user && A.me)) { if (!$('.circle-auth', app)) { app.innerHTML = authHTML(); bindAuth(); } return; }
    const page = $('.circle-page', app);
    if (!page || page.dataset.uid !== A.user.id || page.dataset.role !== A.me.role || page.dataset.linked !== String(accepted().length)) { app.innerHTML = homeHTML(); bindHome(); }
    $$('[data-part]', app).forEach(el => { el.innerHTML = PARTS[el.dataset.part](); });
  }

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

  /* ── اختيار عدة سور ── */
  const surahName = n => (T.bySurah(n) || {}).name || AR(n);
  function surahsText(list) {
    const ns = (list || []).map(surahName);
    return !ns.length ? '' : ns.length === 1 ? 'سورة ' + ns[0] : 'سور ' + (ns.length === 2 ? ns.join(' و') : ns.slice(0, -1).join('، ') + ' و' + ns[ns.length - 1]);
  }
  const surahLinks = list => (list || []).map(n => `<a href="#/surah/${n}">${esc(surahName(n))}</a>`).join('، ');
  const surahPick = (name, sel = []) => `<div class="surah-pick" data-pick="${name}">${(window.SURAHS || []).map(s => `<label><input type="checkbox" name="${name}" value="${s.n}" ${sel.includes(s.n) ? 'checked' : ''}><span>${esc(s.name)}</span></label>`).join('')}</div>`;
  const pickedSurahs = (form, name) => $$(`input[name=${name}]:checked`, form).map(i => +i.value);

  /* ── المواعيد ── */
  const fmtWhen = iso => new Date(iso).toLocaleString('ar-u-nu-arab', { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });
  const fmtTime = iso => new Date(iso).toLocaleTimeString('ar-u-nu-arab', { hour: 'numeric', minute: '2-digit' });
  function untilText(iso) {
    const ms = new Date(iso) - Date.now(), min = Math.round(ms / 6e4);
    if (ms < 0) return min > -180 ? 'الآن' : '';
    if (min < 60) return `بعد ${AR(min)} دقيقة`;
    const h = Math.round(min / 60); if (h < 24) return h === 1 ? 'بعد ساعة' : h === 2 ? 'بعد ساعتين' : `بعد ${AR(h)} ساعات`;
    const d = Math.round(h / 24); return d === 1 ? 'غدًا' : d === 2 ? 'بعد يومين' : d <= 10 ? `بعد ${AR(d)} أيام` : `بعد ${AR(d)} يومًا`;
  }
  const dayKey = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  let calMonth = (() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); })(), calDay = null, calTouched = false;
  function calendarHTML() {
    if (!calTouched) {   // إن خلا الشهر الحالي من المواعيد فاعرض شهر اللقاء القادم
      const nxt = A.meets.filter(x => x.status === 'planned' && new Date(x.starts_at) > Date.now()).sort((a, b) => a.starts_at < b.starts_at ? -1 : 1)[0];
      const now = new Date(), cur = new Date(now.getFullYear(), now.getMonth(), 1);
      const inCur = A.meets.some(x => x.status !== 'cancelled' && new Date(x.starts_at).getMonth() === cur.getMonth() && new Date(x.starts_at).getFullYear() === cur.getFullYear());
      calMonth = !inCur && nxt ? new Date(new Date(nxt.starts_at).getFullYear(), new Date(nxt.starts_at).getMonth(), 1) : cur;
    }
    const m = calMonth, first = new Date(m), startDow = (first.getDay() + 1) % 7;   // الأسبوع يبدأ السبت
    const days = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate(), today0 = dayKey(new Date());
    const byDay = {}; A.meets.filter(x => x.status !== 'cancelled').forEach(x => (byDay[dayKey(new Date(x.starts_at))] ||= []).push(x));
    const cells = [];
    for (let i = 0; i < startDow; i++) cells.push('<span class="cal-empty"></span>');
    for (let d = 1; d <= days; d++) {
      const k = dayKey(new Date(m.getFullYear(), m.getMonth(), d)), list = byDay[k] || [];
      cells.push(`<button type="button" class="cal-day${k === today0 ? ' today' : ''}${list.length ? ' has' : ''}${calDay === k ? ' sel' : ''}${k < today0 ? ' past' : ''}" data-calday="${k}" title="${list.map(x => fmtTime(x.starts_at)).join('، ')}">${AR(d)}${list.length ? `<i>${list.map(x => `<b class="${x.status}"></b>`).join('')}</i>` : ''}</button>`);
    }
    return `<div class="cal-head"><button type="button" class="btn small" data-calnav="-1" title="الشهر السابق">→</button><b>${m.toLocaleDateString('ar-u-nu-arab', { month: 'long', year: 'numeric' })}</b><button type="button" class="btn small" data-calnav="1" title="الشهر التالي">←</button></div>
      <div class="cal-grid">${['سبت', 'أحد', 'اثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة'].map(x => `<span class="cal-dow">${x}</span>`).join('')}${cells.join('')}</div>`;
  }
  const meetRow = x => {
    const mine = x.created_by === A.user.id, other = A.people[A.me.role === 'teacher' ? x.student_id : x.teacher_id] || {};
    const past = new Date(x.starts_at).getTime() + x.minutes * 6e4 < Date.now();
    return `<li class="meet st-${x.status}${past && x.status === 'planned' ? ' past' : ''}">
      <div class="meet-when"><b>${fmtWhen(x.starts_at)}</b><small>${AR(x.minutes)} دقيقة${x.status === 'planned' && !past ? ' · ' + untilText(x.starts_at) : ''}${x.status === 'done' ? ' · تمّ ✓' : x.status === 'cancelled' ? ' · أُلغي' : past ? ' · انتهى موعده' : ''}</small></div>
      <div class="meet-info">${x.surahs.length ? surahLinks(x.surahs) : '<span class="muted">بلا سور محدّدة</span>'}${A.me.role === 'teacher' ? ` · ${esc(other.name || '')}` : ''}${x.note ? `<p>${esc(x.note)}</p>` : ''}<small class="muted">${mine ? 'حدّدته أنت' : 'حدّده ' + esc(other.name || 'الطرف الآخر')}</small></div>
      <div class="meet-actions">
        ${x.status === 'planned' && x.surahs.length ? `<a class="btn small" href="#/board/${x.surahs[0]}">السبورة</a>` : ''}
        ${x.status === 'planned' ? `<button class="btn small" data-ics="${x.id}" title="أضفه إلى تقويم هاتفك أو حاسوبك">إلى تقويمي</button><button class="btn small primary" data-meet="${x.id}" data-to="done">تمّ</button><button class="btn small" data-meet="${x.id}" data-to="cancelled">إلغاء</button>`
          : `<button class="btn small" data-meet="${x.id}" data-to="planned">إعادة</button>`}
        <button class="btn small ghost" data-delmeet="${x.id}" title="حذف">حذف</button>
      </div></li>`;
  };
  function meetsHTML() {
    const now = Date.now(), list = calDay ? A.meets.filter(x => dayKey(new Date(x.starts_at)) === calDay) : A.meets.filter(x => new Date(x.starts_at).getTime() + x.minutes * 6e4 >= now - 864e5 || x.status === 'planned' && new Date(x.starts_at) > now);
    const next = A.meets.find(x => x.status === 'planned' && new Date(x.starts_at).getTime() + x.minutes * 6e4 > now);
    return `${next ? `<div class="next-meet"><span>اللقاء القادم</span><b>${fmtWhen(next.starts_at)}</b><em>${untilText(next.starts_at)}</em>${next.surahs.length ? `<small>${surahsText(next.surahs)}</small>` : ''}</div>` : ''}
      <div class="cal-wrap"><div class="cal">${calendarHTML()}</div>
      <div class="meet-list"><h3>${calDay ? 'مواعيد ' + new Date(calDay + 'T12:00').toLocaleDateString('ar-u-nu-arab', { weekday: 'long', day: 'numeric', month: 'long' }) + ` <button type="button" class="link-btn" data-calday="">كل المواعيد</button>` : 'المواعيد القادمة'}</h3>
        ${list.length ? `<ul class="meets">${list.map(meetRow).join('')}</ul>` : `<p class="muted">${calDay ? 'لا لقاء في هذا اليوم — حدّد واحدًا من النموذج.' : 'لا مواعيد قادمة.'}</p>`}</div></div>`;
  }

  /* ── أجزاء الصفحة (تُحدَّث وحدها دون المساس بالنماذج) ── */
  const PARTS = {
    me: () => { const me = A.me; return `<div class="avatar">${esc((me.name || '؟').trim().charAt(0))}</div>
      <div><h1>${esc(me.name || 'بلا اسم')}</h1><span class="muted">${ROLE[me.role]} · <span dir="ltr">${esc(A.user.email || '')}</span></span></div>
      <div class="circle-me-actions"><span class="live-dot" title="التحديث مباشر"></span><button class="btn small" data-edit-me>تعديل</button><button class="btn small" data-signout>خروج</button></div>`; },
    req: () => { const inc = A.links.filter(l => l.status === 'pending' && l.requested_by !== A.user.id);
      return inc.length ? `<h2>طلبات ربط</h2>${inc.map(l => `<div class="req-row"><b>${esc(partner(l).name)}</b><span class="muted">${ROLE[partner(l).role] || ''} يطلب الربط بك</span>
        <button class="btn small primary" data-accept="${l.id}">اقبل</button><button class="btn small" data-unlink="${l.id}">ارفض</button></div>`).join('')}` : ''; },
    links: () => { const isT = A.me.role === 'teacher', acc = accepted(), out = A.links.filter(l => l.status === 'pending' && l.requested_by === A.user.id);
      return `<h2>${isT ? 'طلابي' : 'معلّمي'}</h2>
        ${acc.length ? `<div class="people">${acc.map(l => `<div class="person"><div class="avatar sm">${esc((partner(l).name || '؟').charAt(0))}</div><b>${esc(partner(l).name)}</b><button class="btn small ghost" data-unlink="${l.id}" title="إلغاء الربط">إلغاء الربط</button></div>`).join('')}</div>
          <p class="muted small">سبورات السور مشتركة بينكم تلقائيًا — افتح أي سورة ثم «السبورة».</p>` : `<p class="muted">لا ربط بعد.</p>`}
        ${out.map(l => `<p class="muted small">أرسلت طلب ربط إلى <b>${esc(partner(l).name)}</b> — بانتظار القبول. <button class="link-btn" data-unlink="${l.id}">إلغاء</button></p>`).join('')}
        <div class="link-box"><div><b>رابط الربط الخاص بك</b><p class="muted small">أرسله إلى ${isT ? 'طالبك' : 'معلّمك'}؛ يفتحه ويسجّل الدخول، ثم تقبل طلبه هنا مرة واحدة.</p></div>
          <button class="btn small primary" data-copylink>انسخ الرابط</button></div>`; },
    open: () => { const isT = A.me.role === 'teacher', list = A.tasks.filter(t => t.status !== 'approved');
      // للمعلّم: ما ينتظر التسميع أولًا
      const order = { ready: 0, redo: 1, assigned: 2 }; if (isT) list.sort((a, b) => order[a.status] - order[b.status]);
      return `<h2>${isT ? 'المهام الجارية' : 'مهامي'} ${list.length ? `<small>(${AR(list.length)})</small>` : ''}</h2>
        ${list.length ? `<ul class="tasks">${list.map(t => taskRow(t, isT)).join('')}</ul>` : `<p class="muted">${isT ? 'لا مهام جارية.' : accepted().length ? 'لا مهام الآن — أحسنت!' : 'بعد الربط بمعلّمك تظهر مهامك هنا.'}</p>`}`; },
    done: () => { const isT = A.me.role === 'teacher', list = A.tasks.filter(t => t.status === 'approved');
      return list.length ? `<h2>${isT ? 'أُنجزت' : 'أنجزتها'} <small>(${AR(list.length)})</small></h2><ul class="tasks">${list.map(t => taskRow(t, isT)).join('')}</ul>` : ''; },
    meets: () => meetsHTML(),
  };
  const STATUS_T = { assigned: 'بانتظار الطالب', ready: 'جاهز للتسميع', approved: 'أحسنت ✓', redo: 'أُعيدت للمراجعة' };
  function taskRow(t, isT) {
    const late = t.due && t.due < today() && ['assigned', 'redo'].includes(t.status);
    const st = (isT ? STATUS_T : STATUS)[t.status];
    let actions;
    if (isT) actions = t.status === 'ready'
      ? `<button class="btn small primary" data-grade="${t.id}" data-to="approved">أحسنت ✓</button><button class="btn small" data-grade="${t.id}" data-to="redo">تحتاج مراجعة</button>`
      : t.status === 'assigned' ? `<button class="btn small" data-grade="${t.id}" data-to="approved" title="قيّمها مباشرة (مثلًا بعد التسميع في اللقاء)">قيّم الآن</button>`
      : `<button class="btn small" data-grade="${t.id}" data-to="${t.status === 'approved' ? 'redo' : 'approved'}" title="غيّر التقييم">غيّر التقييم</button>`;
    else actions = t.status === 'approved' ? '' : t.status === 'ready' ? `<button class="btn small" data-ready="${t.id}" data-v="0">تراجع</button>` : `<button class="btn small primary" data-ready="${t.id}" data-v="1">${t.status === 'redo' ? 'راجعتها — أنا جاهز' : 'أنا جاهز'}</button>`;
    if (isT) actions += `<button class="btn small ghost" data-deltask="${t.id}" title="حذف المهمة">حذف</button>`;
    return `<li class="task st-${t.status}" data-task="${t.id}">
      <div class="task-main">
        <div class="task-top"><span class="kind">${KIND[t.kind]}</span><b>${esc(t.title)}</b><span class="status">${st}</span></div>
        <div class="muted small">${t.surahs.length ? surahLinks(t.surahs) : ''}${t.due ? `${t.surahs.length ? ' · ' : ''}${late ? '<span class="late">متأخرة — </span>' : ''}قبل ${fmtDay(t.due)}` : ''}${isT ? ` · ${esc((A.people[t.student_id] || {}).name || '')}` : ''}</div>
        ${t.note ? `<p class="task-note">${esc(t.note)}</p>` : ''}
        ${t.feedback ? `<p class="task-fb"><b>${isT ? 'ملاحظتك' : 'ملاحظة المعلّم'}:</b> ${esc(t.feedback)}</p>` : ''}
      </div>
      <div class="task-actions">${actions}</div>
    </li>`;
  }

  function homeHTML() {
    const isT = A.me.role === 'teacher', acc = accepted();
    const studentSel = name => acc.length > 1 ? `<label class="dlg-field">${isT ? 'الطالب' : 'المعلّم'}<select name="${name}">${acc.map(l => `<option value="${l.id}">${esc(partner(l).name)}</option>`).join('')}</select></label>` : `<input type="hidden" name="${name}" value="${acc[0].id}">`;
    const nowLocal = (() => { const d = new Date(Date.now() + 864e5); d.setMinutes(0, 0, 0); d.setHours(20); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16); })();
    return `<div class="circle-page" data-uid="${A.user.id}" data-role="${A.me.role}" data-linked="${acc.length}">
      <section class="card circle-me" data-part="me"></section>
      <section class="card circle-req" data-part="req"></section>
      <section class="card circle-links" data-part="links"></section>
      ${acc.length ? `
      <section class="card circle-meets"><h2>المواعيد</h2><div data-part="meets"></div>
        <details class="meet-new"><summary class="btn small primary">+ حدّد لقاء</summary>
        <form class="meet-form">
          ${studentSel('link')}
          <label class="dlg-field">اليوم والساعة<input type="datetime-local" name="at" required value="${nowLocal}"></label>
          <label class="dlg-field">المدة<select name="minutes">${[30, 45, 60, 90].map(m => `<option value="${m}" ${m === 45 ? 'selected' : ''}>${AR(m)} دقيقة</option>`).join('')}</select></label>
          <label class="dlg-field">التكرار<select name="repeat"><option value="1">مرة واحدة</option><option value="4">كل أسبوع — ٤ أسابيع</option><option value="8">كل أسبوع — ٨ أسابيع</option><option value="12">كل أسبوع — ١٢ أسبوعًا</option></select></label>
          <div class="dlg-field wide">سور اللقاء (اختياري)${surahPick('msurah')}</div>
          <label class="dlg-field wide">ملاحظة (اختياري)<input name="note" maxlength="2000" placeholder="مثلًا: مراجعة الغنة ثم تلاوة جديدة"></label>
          <button class="btn primary">احفظ الموعد</button>
        </form></details>
      </section>` : ''}
      ${isT && acc.length ? `
      <section class="card circle-tasks"><h2>مهمة جديدة</h2>
        <form class="task-form">
          ${studentSel('link')}
          <label class="dlg-field">النوع<select name="kind">${Object.entries(KIND).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
          <label class="dlg-field">الموعد<input type="date" name="due" min="${today()}"></label>
          <div class="dlg-field wide">السور (اختر سورة أو أكثر)${surahPick('surah')}</div>
          <label class="dlg-field wide">العنوان<input name="title" maxlength="200" placeholder="يُكتب تلقائيًا إن تركته، مثل: تلاوة سور الناس والفلق"></label>
          <label class="dlg-field wide">توجيه (اختياري)<input name="note" maxlength="2000" placeholder="مثلًا: انتبه للقلقلة في «الفلق» و«وقب»"></label>
          <button class="btn primary">أضف المهمة</button>
        </form>
      </section>` : isT ? '<section class="card"><h2>المهام والمواعيد</h2><p class="muted">بعد ربط طالب بك يمكنك أن تضع له مهامًا وتحدّد مواعيد اللقاءات هنا.</p></section>' : ''}
      <section class="card circle-tasks" data-part="open"></section>
      <section class="card circle-tasks" data-part="done"></section>
    </div>`;
  }
  // ملف تقويم (.ics) يُفتح في تقويم الهاتف أو الحاسوب
  function downloadIcs(x) {
    const z = d => new Date(d).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
    const other = (A.people[A.me.role === 'teacher' ? x.student_id : x.teacher_id] || {}).name || '';
    const title = 'لقاء ترتيل' + (other ? ' مع ' + other : '') + (x.surahs.length ? ' — ' + surahsText(x.surahs) : '');
    const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//tarteel//ar', 'BEGIN:VEVENT', `UID:tarteel-meet-${x.id}@soukisami.github.io`, `DTSTAMP:${z(Date.now())}`,
      `DTSTART:${z(x.starts_at)}`, `DTEND:${z(new Date(x.starts_at).getTime() + x.minutes * 6e4)}`, `SUMMARY:${title}`, `DESCRIPTION:${(x.note || '').replace(/\n/g, '\\n')}`, `URL:${SITE}#/circle`,
      'BEGIN:VALARM', 'TRIGGER:-PT15M', 'ACTION:DISPLAY', 'DESCRIPTION:' + title, 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' })); a.download = 'لقاء-ترتيل.ics'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  function bindHome() {
    const run = async (p, ok) => { const r = await p; if (r && r.error) { toast(errMsg(r.error), 3500); return false; } if (ok) toast(ok); await refresh(); return true; };
    const linkOf = id => A.links.find(l => l.id === +id);
    // نقرات الأجزاء المتجدّدة: تفويض واحد على الصفحة
    app.onclick = async e => {
      const b = e.target.closest('button, [data-calday]'); if (!b || !app.contains(b)) return;
      const d = b.dataset;
      if ('signout' in d) { unsubscribe(); await sb.auth.signOut(); toast('خرجت من الحساب'); }
      else if ('copylink' in d) T.copyText(linkUrl(), `نُسخ رابط الربط — أرسله إلى ${A.me.role === 'teacher' ? 'طالبك' : 'معلّمك'}`);
      else if ('editMe' in d) {
        const f = await T.dialogBox({ title: 'تعديل الحساب', ok: 'حفظ', body: `<label class="dlg-field">الاسم<input name="name" value="${esc(A.me.name)}" maxlength="40" required></label>
          <div class="dlg-field">أنا<div class="role-pick">${Object.entries(ROLE).map(([k, v]) => `<label><input type="radio" name="role" value="${k}" ${A.me.role === k ? 'checked' : ''}><span>${v}</span></label>`).join('')}</div></div>` });
        if (f) run(sb.from('profiles').update({ name: f.get('name').trim(), role: f.get('role') }).eq('id', A.user.id), 'حُفظ');
      }
      else if (d.accept) run(sb.rpc('accept_link', { link_id: +d.accept }), 'تمّ الربط — أصبحت السبورات مشتركة بينكما');
      else if (d.unlink) { if (await T.dialogBox({ title: 'إلغاء الربط؟', body: '<p>لن تعودا مرتبطين، وتبقى المهام السابقة محفوظة.</p>', ok: 'ألغِ الربط', danger: true })) run(sb.from('links').delete().eq('id', +d.unlink), 'أُلغي الربط'); }
      else if (d.ready) { b.disabled = true; run(sb.rpc('set_task_ready', { task_id: +d.ready, ready: d.v === '1' }), d.v === '1' ? 'أُبلغ معلّمك أنك جاهز' : 'تراجعت'); }
      else if (d.grade) {
        const t = A.tasks.find(x => x.id === +d.grade), good = d.to === 'approved';
        const f = await T.dialogBox({ title: good ? 'أحسنت ✓' : 'تحتاج مراجعة', ok: good ? 'اعتمد «أحسنت»' : 'أعدها للمراجعة', body: `<p><b>${esc(t.title)}</b></p>
          <label class="dlg-field">ملاحظة للطالب (اختياري)<input name="fb" value="${esc(t.feedback)}" maxlength="2000" placeholder="${good ? 'مثلًا: قلقلة ممتازة' : 'مثلًا: راجع الغنة في «الناس»'}"></label>` });
        if (f) run(sb.from('tasks').update({ status: d.to, feedback: (f.get('fb') || '').trim(), updated_at: new Date().toISOString() }).eq('id', t.id).select('id').single(),
          good ? 'سُجّل «أحسنت ✓» — انتقلت المهمة إلى «أُنجزت»' : 'أُعيدت المهمة إلى الطالب للمراجعة');
      }
      else if (d.deltask) { if (await T.dialogBox({ title: 'حذف المهمة؟', body: '', ok: 'احذف', danger: true })) run(sb.from('tasks').delete().eq('id', +d.deltask), 'حُذفت المهمة'); }
      else if (d.calnav) { calTouched = true; calMonth = new Date(calMonth.getFullYear(), calMonth.getMonth() + +d.calnav, 1); calDay = null; draw(); }
      else if ('calday' in d) {
        calDay = d.calday && calDay !== d.calday ? d.calday : null; draw();
        const mf = $('.meet-form', app); if (calDay && mf && mf.at) { mf.at.value = calDay + 'T' + (mf.at.value.split('T')[1] || '20:00'); }
      }
      else if (d.meet) run(sb.from('meetings').update({ status: d.to }).eq('id', +d.meet), d.to === 'done' ? 'سُجّل اللقاء — تمّ ✓' : d.to === 'cancelled' ? 'أُلغي اللقاء' : 'أُعيد الموعد');
      else if (d.delmeet) { if (await T.dialogBox({ title: 'حذف الموعد؟', body: '', ok: 'احذف', danger: true })) run(sb.from('meetings').delete().eq('id', +d.delmeet), 'حُذف الموعد'); }
      else if (d.ics) downloadIcs(A.meets.find(x => x.id === +d.ics));
    };
    const tf = $('.task-form', app);
    if (tf) tf.onsubmit = async e => {
      e.preventDefault(); const d = new FormData(tf), list = pickedSurahs(tf, 'surah'), l = linkOf(d.get('link'));
      const title = (d.get('title') || '').trim() || `${KIND[d.get('kind')]}${list.length ? ' ' + surahsText(list) : ''}`;
      const btn = $('button.btn.primary', tf); btn.disabled = true;
      if (await run(sb.from('tasks').insert({ teacher_id: A.user.id, student_id: l.student_id, kind: d.get('kind'), surahs: list, due: d.get('due') || null, title, note: (d.get('note') || '').trim() }), 'أُضيفت المهمة')) tf.reset();
      btn.disabled = false;
    };
    const mf = $('.meet-form', app);
    if (mf) mf.onsubmit = async e => {
      e.preventDefault(); const d = new FormData(mf), l = linkOf(d.get('link')), start = new Date(d.get('at'));
      if (isNaN(start)) { toast('اختر اليوم والساعة'); return; }
      const rows = Array.from({ length: +d.get('repeat') }, (_, i) => ({ teacher_id: l.teacher_id, student_id: l.student_id, created_by: A.user.id,
        starts_at: new Date(start.getTime() + i * 7 * 864e5).toISOString(), minutes: +d.get('minutes'), surahs: pickedSurahs(mf, 'msurah'), note: (d.get('note') || '').trim() }));
      const btn = $('button.btn.primary', mf); btn.disabled = true;
      if (await run(sb.from('meetings').insert(rows), rows.length > 1 ? `حُفظت ${AR(rows.length)} مواعيد أسبوعية` : 'حُفظ الموعد')) { mf.reset(); mf.closest("details").open = false; calTouched = true; calMonth = new Date(start.getFullYear(), start.getMonth(), 1); draw(); }
      btn.disabled = false;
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
    if (!A.user) unsubscribe();
    await refresh(); A.ready = true; readyRes();
    if (A.user) subscribe();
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
