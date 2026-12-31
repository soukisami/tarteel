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
  const today = () => dayKey(new Date());   // التاريخ المحلي (لا UTC)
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
    if (!sb || !A.user) { A.me = null; A.links = []; A.tasks = []; A.meets = []; A.notes = []; A.people = {}; return; }
    const uid = A.user.id;
    const since = new Date(Date.now() - 60 * 864e5).toISOString();
    const [me, links, tasks, meets, notes] = await Promise.all([
      sb.from('profiles').select('*').eq('id', uid).single(),
      sb.from('links').select('*').order('created_at'),
      sb.from('tasks').select('*').order('created_at', { ascending: false }),
      sb.from('meetings').select('*').gte('starts_at', since).order('starts_at'),
      sb.from('notes').select('*').order('created_at', { ascending: false }),
    ]);
    if (me.error) throw me.error;
    A.me = me.data; A.links = links.data || []; A.tasks = tasks.data || []; A.meets = meets.data || []; A.notes = notes.data || [];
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
    fill();
    if (A.user && A.me) presenceStart(); else presenceStop();
  }
  // تنبيه بما غيّره الطرف الآخر (عند التحديث المباشر)
  const snapshot = () => ({ notes: new Map((A.notes || []).map(x => [x.id, x.reply])), tasks: new Map(A.tasks.map(t => [t.id, t.status])), meets: new Set(A.meets.map(m => m.id + ':' + m.status + ':' + m.starts_at)), links: new Map(A.links.map(l => [l.id, l.status])) });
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
    (A.notes || []).forEach(x => { const was = b.notes.get(x.id);
      if (isT && was === undefined && x.owner_id !== A.user.id) msgs.push(`${who(x.owner_id)} شارك ${x.type === 'question' ? 'سؤالًا' : x.type === 'mistake' ? 'خطأً' : 'ملاحظة'} في سورة ${surahName(x.surah)}`);
      if (!isT && x.owner_id === A.user.id && x.reply && was !== undefined && was !== x.reply) msgs.push(`ردّ ${who(x.reply_by)} على ملاحظتك في سورة ${surahName(x.surah)}`); });
    if (msgs.length) toast(msgs.slice(0, 2).join(' · '), 5000);
  }
  // التحديث المباشر (Supabase Realtime): أي تغيير في المهام أو الربط أو المواعيد يعيد التحميل
  let chan = null, liveT = 0;
  function subscribe() {
    if (chan || !A.user) return;
    const kick = () => { clearTimeout(liveT); liveT = setTimeout(() => refresh(true), 250); };
    chan = sb.channel('circle-' + A.user.id);
    ['tasks', 'links', 'meetings', 'notes'].forEach(table => chan.on('postgres_changes', { event: '*', schema: 'public', table }, kick));
    chan.subscribe();
  }
  function unsubscribe() { if (chan) { sb.removeChannel(chan); chan = null; } presenceStop(); }

  /* ── من المتصل الآن؟ (Realtime Presence) ودعوة فورية إلى السبورة ──
   * غرفة واحدة لكل حلقة (رمز سبورات المعلّم)، ولا يُعرض إلا من بينك وبينه ربط. */
  let pres = null, presRoom = '', online = {}, presReady = false;
  const seenBanner = new Set();
  const curBoard = () => { const m = location.hash.match(/^#\/board\/(\d+)/); return m ? +m[1] : null; };
  const boardName = n => 'سبورة سورة ' + surahName(n);
  const linkedTo = uid => accepted().some(l => l.teacher_id === uid || l.student_id === uid);
  const curSp = () => (window.BOARD && window.BOARD.spaceKey && window.BOARD.spaceKey()) || null;
  const mySp = k => !k || spaceList().some(o => o.key === k);   // لا نُظهر خبر سبورة خاصة بطالب آخر
  const spQ = k => k ? '?sp=' + k : '';
  const linkFor = m => accepted().find(l => l.teacher_id === m.teacher_id && l.student_id === m.student_id);
  const meetSp = m => { const l = linkFor(m); return l ? '?sp=p' + l.id : ''; };
  const roomCode = () => { if (!A.me) return ''; const t = A.me.role === 'teacher' ? A.me : A.people[(accepted()[0] || {}).teacher_id]; return accepted().length && t ? t.board_code || '' : ''; };
  function presenceStart() {
    const room = roomCode();
    if (pres && presRoom === room) return;
    presenceStop(); if (!room) return;
    presRoom = room;
    // قناة خاصة: لا يدخلها إلا المعلّم وطلابه المرتبطون (سياسة realtime.messages في الخادم)
    pres = sb.channel('presence-' + room, { config: { private: true, presence: { key: A.user.id }, broadcast: { self: false } } });
    pres.on('presence', { event: 'sync' }, () => {
      const prev = online; online = {};
      Object.entries(pres.presenceState()).forEach(([uid, metas]) => { if (uid === A.user.id || !linkedTo(uid)) return; const m = metas[metas.length - 1] || {}; const ok = mySp(m.sp); online[uid] = { uid, name: m.name || (A.people[uid] || {}).name || '', board: ok ? m.board || null : null, sp: ok ? m.sp || null : null }; });
      Object.values(online).forEach(p => { const was = prev[p.uid];
        if (p.board && (!was || was.board !== p.board || was.sp !== p.sp) && (curBoard() !== p.board || curSp() !== p.sp)) banner(`${esc(p.name)} فتح ${boardName(p.board)}`, p.board, p.uid + ':' + p.board + ':' + p.sp, p.sp); });
      document.dispatchEvent(new CustomEvent('tarteel:presence'));
    }).on('broadcast', { event: 'invite' }, ({ payload: x }) => {
      if (!x || (x.to && x.to !== A.user.id) || !linkedTo(x.from) || !mySp(x.sp) || (curBoard() === x.n && curSp() === (x.sp || null))) return;
      banner(`${esc(x.name)} ${x.meet ? 'بدأ اللقاء — ' : 'يدعوك إلى '}${boardName(x.n)}`, x.n, null, x.sp);
    }).subscribe(st => { if (st === 'SUBSCRIBED') { presReady = true; track(); } });
  }
  function presenceStop() { if (pres) { sb.removeChannel(pres); pres = null; presRoom = ''; presReady = false; online = {}; document.dispatchEvent(new CustomEvent('tarteel:presence')); } }
  const track = () => { if (pres && presReady && A.me) pres.track({ name: A.me.name, board: curBoard(), sp: curBoard() ? curSp() : null }); };
  function invite(n, to, meet, sp) {
    if (!pres) return false;
    pres.send({ type: 'broadcast', event: 'invite', payload: { from: A.user.id, name: A.me.name, n, sp: sp || curSp(), to: to || null, meet: !!meet } });
    return true;
  }
  // شريط صغير أعلى الصفحة: «فتح سامي سبورة الإخلاص — انضم»
  function banner(html, n, key, sp) {
    if (key && seenBanner.has(key)) return; if (key) seenBanner.add(key);
    let b = $('#liveBanner');
    // الدعوة أهم من «فتح السبورة»: لا يغطّيها خبر الحضور للسبورة نفسها
    if (key && b && !b.hidden && b.dataset.invite === String(n)) return;
    if (!b) { b = document.createElement('div'); b.id = 'liveBanner'; b.className = 'live-banner'; b.setAttribute('role', 'status'); document.body.append(b); }
    b.innerHTML = `<span class="live-dot"></span><span>${html}</span><a class="btn small primary" href="#/board/${n}${spQ(sp)}">انضم</a><button class="btn small ghost" data-x title="إغلاق">×</button>`;
    b.dataset.invite = key ? '' : String(n);
    b.hidden = false; $('[data-x]', b).onclick = () => { b.hidden = true; }; $('a', b).onclick = () => { b.hidden = true; };
    clearTimeout(b._t); b._t = setTimeout(() => { b.hidden = true; }, 45000);
  }
  // «ابدأ اللقاء»: يفتح السبورة ويُبلغ الطرف الآخر، وعند الخروج من السبورة يسأل: هل انتهى اللقاء؟
  document.addEventListener('click', e => {
    const a = e.target.closest('[data-start]'); if (!a || !A.me) return;
    const m = A.meets.find(x => x.id === +a.dataset.start); if (!m) return;
    const to = A.me.role === 'teacher' ? m.student_id : m.teacher_id, name = (A.people[to] || {}).name || 'الطرف الآخر';
    sessionStorage.setItem('tarteel.live', String(m.id));
    { const l = linkFor(m); invite(m.surahs[0], to, true, l ? 'p' + l.id : null); }
    toast(online[to] ? `أُبلغ ${name} أنك بدأت اللقاء` : `${name} غير متصل الآن — يرى الدعوة حين يدخل إلى المنصة`, 3500);
  });
  let lastHash = location.hash;
  addEventListener('hashchange', async () => {
    const was = lastHash; lastHash = location.hash; track();
    const live = sessionStorage.getItem('tarteel.live');
    if (live && /^#\/board\//.test(was) && !/^#\/board\//.test(location.hash)) {
      sessionStorage.removeItem('tarteel.live');
      const m = A.meets.find(x => x.id === +live); if (!m || m.status !== 'planned') return;
      const f = await T.dialogBox({ title: 'انتهى اللقاء؟', body: `<p>${fmtWhen(m.starts_at)}${m.surahs.length ? ' — ' + surahsText(m.surahs) : ''}</p><p class="muted">يُسجَّل «تمّ ✓» في المواعيد عندكما.</p>`, ok: 'نعم، تمّ ✓', cancel: 'ليس بعد' });
      if (f) run(sb.from('meetings').update({ status: 'done' }).eq('id', m.id), 'سُجّل اللقاء — تمّ ✓');
    }
  });

  /* ── الصفحة ── */
  let app = null;
  function render(el) { app = el; if (!sb) { app.innerHTML = '<div class="card circle-empty"><h2>الحساب غير متاح</h2><p class="muted">تعذّر تحميل مكتبة الحسابات.</p></div>'; return; } if (!A.ready) { app.innerHTML = '<p class="muted">جارٍ التحميل…</p>'; return; } draw(); }
  function draw() {
    if (!app || !location.hash.startsWith('#/circle')) return;
    if (!(A.user && A.me)) { if (!$('.circle-auth', app)) { app.innerHTML = authHTML(); bindAuth(); } return; }
    if (who !== 'all' && !accepted().some(l => String(l.id) === who)) who = 'all';
    const page = $('.circle-page', app);
    if (!page || page.dataset.uid !== A.user.id || page.dataset.role !== A.me.role || page.dataset.linked !== String(accepted().length)) { app.innerHTML = homeHTML(); bindHome(); }
    $$('[data-part]', app).forEach(el => { el.innerHTML = PARTS[el.dataset.part](); });
    setTab(tab);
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
  // العدد بلفظه الصحيح: ١ مفرد، ٢ مثنى، ٣–١٠ جمع، ١١ فما فوق مفرد منصوب
  const cnt = (k, one, two, few, many) => k === 1 ? one : k === 2 ? two : k <= 10 ? `${AR(k)} ${few}` : `${AR(k)} ${many}`;
  function untilText(iso) {
    const at = new Date(iso), ms = at - Date.now(), min = Math.round(ms / 6e4);
    if (ms < 0) return min > -180 ? 'الآن' : '';
    if (min < 60) return 'بعد ' + cnt(Math.max(1, min), 'دقيقة', 'دقيقتين', 'دقائق', 'دقيقة');
    // بالأيام التقويمية لا بعدد الساعات: لقاء الغد «غدًا» ولو بعد ٣٠ ساعة
    const d = Math.round((new Date(at.getFullYear(), at.getMonth(), at.getDate()) - new Date(new Date().setHours(0, 0, 0, 0))) / 864e5);
    if (d < 1) { const h = Math.round(min / 60); return 'بعد ' + cnt(h, 'ساعة', 'ساعتين', 'ساعات', 'ساعة'); }
    return d === 1 ? 'غدًا' : 'بعد ' + cnt(d, 'يوم', 'يومين', 'أيام', 'يومًا');
  }
  const dayKey = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const DOW = ['سبت', 'أحد', 'اثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة'];
  const monthGrid = (m, cell) => {
    const startDow = (m.getDay() + 1) % 7, days = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate(), cells = [];
    for (let i = 0; i < startDow; i++) cells.push('<span class="cal-empty"></span>');
    for (let d = 1; d <= days; d++) cells.push(cell(dayKey(new Date(m.getFullYear(), m.getMonth(), d)), d));
    return `<div class="cal-grid">${DOW.map(x => `<span class="cal-dow">${x}</span>`).join('')}${cells.join('')}</div>`;
  };
  const monthHead = (m, attr) => `<div class="cal-head"><button type="button" class="btn small" ${attr}="-1" title="الشهر السابق">→</button><b>${m.toLocaleDateString('ar-u-nu-arab', { month: 'long', year: 'numeric' })}</b><button type="button" class="btn small" ${attr}="1" title="الشهر التالي">←</button></div>`;
  let calMonth = (() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); })(), calDay = null, calTouched = false;
  function calendarHTML() {
    const ms = A.meets.filter(forWho);
    if (!calTouched) {   // إن خلا الشهر الحالي من المواعيد فاعرض شهر اللقاء القادم
      const nxt = ms.find(x => x.status === 'planned' && new Date(x.starts_at) > Date.now());
      const now = new Date(), cur = new Date(now.getFullYear(), now.getMonth(), 1);
      const inCur = ms.some(x => x.status !== 'cancelled' && new Date(x.starts_at).getMonth() === cur.getMonth() && new Date(x.starts_at).getFullYear() === cur.getFullYear());
      calMonth = !inCur && nxt ? new Date(new Date(nxt.starts_at).getFullYear(), new Date(nxt.starts_at).getMonth(), 1) : cur;
    }
    const t0 = today(), byDay = {};
    ms.filter(x => x.status !== 'cancelled').forEach(x => (byDay[dayKey(new Date(x.starts_at))] ||= []).push(x));
    return monthHead(calMonth, 'data-calnav') + monthGrid(calMonth, (k, d) => { const list = byDay[k] || [];
      return `<button type="button" class="cal-day${k === t0 ? ' today' : ''}${list.length ? ' has' : ''}${calDay === k ? ' sel' : ''}${k < t0 ? ' past' : ''}" data-calday="${k}" title="${list.map(x => fmtTime(x.starts_at)).join('، ')}">${AR(d)}${list.length ? `<i>${list.map(x => `<b class="${x.status}"></b>`).join('')}</i>` : ''}</button>`; });
  }

  /* ── منتقي تاريخ ووقت بالعربية (حقل المتصفح يظهر بلغة النظام) ── */
  const dateField = (name, value, { min = '', optional = false, ph = 'اختر اليوم' } = {}) =>
    `<span class="dp" data-dp="${name}" data-min="${min}" data-optional="${optional ? 1 : ''}" data-ph="${esc(ph)}"><input type="hidden" name="${name}" value="${value || ''}"><button type="button" class="dp-btn" data-dpopen>${dpText(value, ph)}</button></span>`;
  const dpText = (v, ph) => v ? esc(fmtDay(v)) : `<span class="muted">${esc(ph)}</span>`;
  const setDp = (wrap, v) => { if (!wrap) return; $('input', wrap).value = v; $('.dp-btn', wrap).innerHTML = dpText(v, wrap.dataset.ph); };
  const TIMES = Array.from({ length: 38 }, (_, i) => { const m = 300 + i * 30; return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); });
  const timeLabel = t => new Date('2000-01-01T' + t + ':00').toLocaleTimeString('ar-u-nu-arab', { hour: 'numeric', minute: '2-digit' });
  const timeField = (name, value) => `<select name="${name}">${TIMES.map(t => `<option value="${t}" ${t === value ? 'selected' : ''}>${timeLabel(t)}</option>`).join('')}</select>`;
  // نافذة صغيرة عند زرّ (تقويم المنتقي أو قائمة «⋯»)
  function popAt(anchor, html, width, bind) {
    const pop = $('#popover'), r = anchor.getBoundingClientRect();
    pop.innerHTML = html; pop.hidden = false; pop.style.width = width + 'px';
    pop.style.left = Math.max(8, Math.min(innerWidth - width - 8, r.right - width)) + 'px';
    pop.style.top = Math.max(8, Math.min(r.bottom + 6, innerHeight - pop.offsetHeight - 8)) + 'px';
    bind(pop, () => { pop.hidden = true; });
  }
  function openDp(wrap) {
    const v = $('input', wrap).value || today(), d0 = new Date(v + 'T12:00');
    let m = new Date(d0.getFullYear(), d0.getMonth(), 1);
    const show = () => popAt($('.dp-btn', wrap), `<div class="dp-pop">${monthHead(m, 'data-dpnav')}${monthGrid(m, (k, d) => `<button type="button" class="cal-day${k === today() ? ' today' : ''}${k === $('input', wrap).value ? ' sel' : ''}" data-dpday="${k}" ${wrap.dataset.min && k < wrap.dataset.min ? 'disabled' : ''}>${AR(d)}</button>`)}
      <div class="dp-foot"><button type="button" class="link-btn" data-dpday="${today()}">اليوم</button>${wrap.dataset.optional ? '<button type="button" class="link-btn" data-dpday="">بلا موعد</button>' : ''}</div></div>`, 300, (pop, close) => {
      $$('[data-dpnav]', pop).forEach(b => b.onclick = () => { m = new Date(m.getFullYear(), m.getMonth() + +b.dataset.dpnav, 1); show(); });
      $$('[data-dpday]', pop).forEach(b => b.onclick = () => { setDp(wrap, b.dataset.dpday); close(); $('.dp-btn', wrap).focus(); });
    });
    show();
  }
  function meetMenu(btn, x) {
    popAt(btn, `<div class="menu" role="menu">${x.status === 'planned' ? `<button role="menuitem" data-ics="${x.id}"><span>إلى تقويمي<small>ملف يُفتح في تقويم هاتفك أو حاسوبك مع تذكير</small></span></button>
      <button role="menuitem" data-meet="${x.id}" data-to="cancelled"><span>إلغاء اللقاء</span></button>` : ''}
      <button role="menuitem" data-delmeet="${x.id}"><span>حذف الموعد</span></button></div>`, 240, (pop, close) => {
      $$('button', pop).forEach(b => b.onclick = () => { close(); act(b); });
    });
  }

  const meetRow = x => {
    const mine = x.created_by === A.user.id, other = A.people[A.me.role === 'teacher' ? x.student_id : x.teacher_id] || {};
    const past = new Date(x.starts_at).getTime() + x.minutes * 6e4 < Date.now();
    return `<li class="meet st-${x.status}${past && x.status === 'planned' ? ' past' : ''}">
      <div class="meet-when"><b>${fmtWhen(x.starts_at)}</b><small>${AR(x.minutes)} دقيقة${x.status === 'planned' && !past ? ' · ' + untilText(x.starts_at) : ''}${x.status === 'done' ? ' · تمّ ✓' : x.status === 'cancelled' ? ' · أُلغي' : past ? ' · انتهى موعده' : ''}</small></div>
      <div class="meet-info">${x.surahs.length ? surahLinks(x.surahs) : '<span class="muted">بلا سور محدّدة</span>'}${A.me.role === 'teacher' ? ` · ${esc(other.name || '')}` : ''}${x.note ? `<p>${esc(x.note)}</p>` : ''}<small class="muted meet-by">${mine ? 'حدّدته أنت' : 'حدّده ' + esc(other.name || 'الطرف الآخر')}</small></div>
      <div class="meet-actions">
        ${x.status === 'planned' && x.surahs.length && !past ? `<a class="btn small" href="#/board/${x.surahs[0]}${meetSp(x)}" data-start="${x.id}">ابدأ اللقاء</a>` : ''}
        ${x.status === 'planned' ? `<button class="btn small primary" data-meet="${x.id}" data-to="done">تمّ</button>` : `<button class="btn small" data-meet="${x.id}" data-to="planned">إعادة</button>`}
        <button class="btn small ts-more" data-meetmenu="${x.id}" title="المزيد" aria-haspopup="true">⋯</button>
      </div></li>`;
  };
  const nextMeet = () => { const now = Date.now(); return A.meets.filter(forWho).find(x => x.status === 'planned' && new Date(x.starts_at).getTime() + x.minutes * 6e4 > now); };
  function meetsHTML() {
    const now = Date.now(), ms = A.meets.filter(forWho);
    const list = calDay ? ms.filter(x => dayKey(new Date(x.starts_at)) === calDay) : ms.filter(x => new Date(x.starts_at).getTime() + x.minutes * 6e4 >= now - 864e5 || x.status === 'planned' && new Date(x.starts_at) > now);
    return `<div class="cal-wrap"><div class="cal">${calendarHTML()}</div>
      <div class="meet-list"><h3>${calDay ? 'مواعيد ' + new Date(calDay + 'T12:00').toLocaleDateString('ar-u-nu-arab', { weekday: 'long', day: 'numeric', month: 'long' }) + ` <button type="button" class="link-btn" data-calday="">كل المواعيد</button>` : 'المواعيد القادمة'}</h3>
        ${list.length ? `<ul class="meets">${list.map(meetRow).join('')}</ul>` : `<p class="muted">${calDay ? 'لا لقاء في هذا اليوم — حدّد واحدًا من «+ حدّد لقاء».' : 'لا مواعيد قادمة.'}</p>`}</div></div>`;
  }

  /* ── التبويبات وتصفية الطالب ── */
  const TABS = { tasks: 'المهام', meets: 'المواعيد', progress: 'التقدّم', links: 'الربط' };
  let tab = sessionStorage.getItem('tarteel.ctab') || 'tasks', who = 'all';
  const whoLink = () => who === 'all' ? null : A.links.find(l => l.id === +who);
  const forWho = x => { const l = whoLink(); return !l || x.student_id === l.student_id; };
  function setTab(t) {
    tab = TABS[t] ? t : 'tasks'; sessionStorage.setItem('tarteel.ctab', tab);
    const page = $('.circle-page', app); if (!page) return;
    $$('[data-tabpane]', page).forEach(p => p.hidden = p.dataset.tabpane !== tab);
    $$('[data-ctab]', page).forEach(b => b.setAttribute('aria-selected', String(b.dataset.ctab === tab)));
  }
  function progCard(l, isT) {
    const ts = A.tasks.filter(t => t.student_id === l.student_id && t.teacher_id === l.teacher_id);
    const ms = A.meets.filter(m => m.student_id === l.student_id && m.teacher_id === l.teacher_id);
    const done = ts.filter(t => t.status === 'approved').length, late = ts.filter(t => t.due && t.due < today() && ['assigned', 'redo'].includes(t.status)).length;
    const met = ms.filter(m => m.status === 'done'), last = met[met.length - 1], per = {};
    ts.forEach(t => t.surahs.forEach(n => { const p = per[n] ||= { ok: 0, open: 0, redo: 0 }; t.status === 'approved' ? p.ok++ : p.open++; p.redo += t.redo_count || 0; }));
    const rows = (window.SURAHS || []).filter(s => per[s.n]).map(s => { const p = per[s.n];
      return `<li><a href="#/surah/${s.n}">${esc(s.name)}</a><span class="pbar"><i style="width:${Math.round(p.ok / (p.ok + p.open) * 100)}%"></i></span>
        <small>${[p.ok ? '✓ ' + AR(p.ok) : '', p.open ? AR(p.open) + ' جارية' : '', p.redo ? `<span class="late">أُعيدت ${AR(p.redo)}</span>` : ''].filter(Boolean).join(' · ')}</small></li>`; });
    const hard = Object.entries(per).filter(([, p]) => p.redo).sort((a, b) => b[1].redo - a[1].redo).slice(0, 3).map(([n]) => esc(surahName(+n)));
    return `<section class="card prog"><h2>${isT ? 'تقدّم ' + esc(partner(l).name) : 'تقدّمي'}</h2>
      <div class="pstats"><div><b>${AR(done)}</b><span>أُنجزت</span></div><div><b>${AR(ts.length - done)}</b><span>جارية</span></div><div class="${late ? 'warn' : ''}"><b>${AR(late)}</b><span>متأخرة</span></div><div><b>${AR(met.length)}</b><span>لقاءات تمّت</span></div></div>
      <p class="muted small">${last ? 'آخر لقاء: ' + fmtWhen(last.starts_at) : 'لم يُسجَّل لقاء بعد'} · اللقاءات محسوبة لآخر ٦٠ يومًا</p>
      ${hard.length ? `<p class="phard">تحتاج انتباهًا: <b>${hard.join('، ')}</b></p>` : ''}
      ${rows.length ? `<h3>السور</h3><ul class="psurahs">${rows.join('')}</ul>` : '<p class="muted">لا مهام بعد.</p>'}</section>`;
  }

  /* ── أجزاء الصفحة (تُحدَّث وحدها دون المساس بالنماذج) ── */
  const PARTS = {
    me: () => { const me = A.me; return `<div class="avatar">${esc((me.name || '؟').trim().charAt(0))}</div>
      <div><h1>${esc(me.name || 'بلا اسم')}</h1><span class="muted">${ROLE[me.role]} · <span dir="ltr">${esc(A.user.email || '')}</span></span></div>
      <div class="circle-me-actions"><span class="live-dot" title="التحديث مباشر"></span><button class="btn small" data-edit-me>تعديل</button><button class="btn small" data-signout>خروج</button></div>`; },
    req: () => { const inc = A.links.filter(l => l.status === 'pending' && l.requested_by !== A.user.id);
      return inc.length ? `<h2>طلبات ربط</h2>${inc.map(l => `<div class="req-row"><b>${esc(partner(l).name)}</b><span class="muted">${ROLE[partner(l).role] || ''} يطلب الربط بك</span>
        <button class="btn small primary" data-accept="${l.id}">اقبل</button><button class="btn small" data-unlink="${l.id}">ارفض</button></div>`).join('')}` : ''; },
    next: () => { const nx = nextMeet(); if (!nx) return '';
      const live = new Date(nx.starts_at).getTime() - Date.now() < 30 * 6e4;
      return `<div class="next-meet"><span>اللقاء القادم</span><b>${fmtWhen(nx.starts_at)}</b><em>${untilText(nx.starts_at)}</em>${nx.surahs.length ? `<small>${surahsText(nx.surahs)}</small>` : ''}
        ${nx.surahs.length ? `<a class="btn small${live ? ' on' : ''}" href="#/board/${nx.surahs[0]}${meetSp(nx)}" data-start="${nx.id}">ابدأ اللقاء</a>` : ''}</div>`; },
    who: () => { const acc = accepted(); if (A.me.role !== 'teacher' || acc.length < 2) return '';
      return `<span class="muted small">الطالب:</span>${[['all', 'الكل'], ...acc.map(l => [String(l.id), partner(l).name])].map(([v, n]) => `<button type="button" class="chip-btn${who === v ? ' on' : ''}" data-who="${v}">${esc(n)}</button>`).join('')}`; },
    tabs: () => { const isT = A.me.role === 'teacher', ts = A.tasks.filter(forWho);
      const need = ts.filter(t => isT ? t.status === 'ready' : ['assigned', 'redo'].includes(t.status)).length, open = ts.filter(t => t.status !== 'approved').length;
      const up = A.meets.filter(forWho).filter(m => m.status === 'planned' && new Date(m.starts_at) > Date.now()).length;
      const req = A.links.filter(l => l.status === 'pending' && l.requested_by !== A.user.id).length;
      const n = { tasks: need ? `<em title="${isT ? 'تنتظر تقييمك' : 'مطلوبة منك'}">${AR(need)}</em>` : open ? `<small>${AR(open)}</small>` : '', meets: up ? `<small>${AR(up)}</small>` : '', progress: '', links: req ? `<em>${AR(req)}</em>` : '' };
      return Object.entries(TABS).map(([k, v]) => `<button type="button" role="tab" aria-selected="${k === tab}" data-ctab="${k}">${v}${n[k]}</button>`).join(''); },
    links: () => { const isT = A.me.role === 'teacher', acc = accepted(), out = A.links.filter(l => l.status === 'pending' && l.requested_by === A.user.id);
      const box = `<div class="link-box"><div><b>رابط الربط الخاص بك</b><p class="muted small">أرسله إلى ${isT ? 'طالبك' : 'معلّمك'}؛ يفتحه ويسجّل الدخول، ثم تقبل طلبه هنا مرة واحدة.</p></div>
          <button class="btn small primary" data-copylink>انسخ الرابط</button></div>`;
      return `<h2>${isT ? 'طلابي' : 'معلّمي'}</h2>
        ${acc.length ? `<div class="people">${acc.map(l => `<div class="person"><div class="avatar sm">${esc((partner(l).name || '؟').charAt(0))}</div><b>${esc(partner(l).name)}</b><button class="btn small ghost" data-unlink="${l.id}" title="إلغاء الربط">إلغاء الربط</button></div>`).join('')}</div>
          <p class="muted small">سبورات السور مشتركة بينكم تلقائيًا — افتح أي سورة ثم «السبورة».</p>` : `<p class="muted">لا ربط بعد.</p>`}
        ${out.map(l => `<p class="muted small">أرسلت طلب ربط إلى <b>${esc(partner(l).name)}</b> — بانتظار القبول. <button class="link-btn" data-unlink="${l.id}">إلغاء</button></p>`).join('')}
        ${acc.length ? `<details class="link-more"><summary>${isT ? 'ربط طالب آخر' : 'ربط معلّم آخر'}</summary>${box}</details>` : box}`; },
    open: () => { const isT = A.me.role === 'teacher', list = A.tasks.filter(forWho).filter(t => t.status !== 'approved');
      // الأهم أولًا: للمعلّم ما ينتظر التسميع، وللطالب ما أُعيد ثم المطلوب
      const order = isT ? { ready: 0, redo: 1, assigned: 2 } : { redo: 0, assigned: 1, ready: 2 }; list.sort((a, b) => order[a.status] - order[b.status]);
      return `<h2>${isT ? 'المهام الجارية' : 'مهامي'} ${list.length ? `<small>(${AR(list.length)})</small>` : ''}</h2>
        ${list.length ? `<ul class="tasks">${list.map(t => taskRow(t, isT)).join('')}</ul>` : `<p class="muted">${isT ? 'لا مهام جارية.' : 'لا مهام الآن — أحسنت!'}</p>`}`; },
    done: () => { const isT = A.me.role === 'teacher', list = A.tasks.filter(forWho).filter(t => t.status === 'approved');
      return list.length ? `<h2>${isT ? 'أُنجزت' : 'أنجزتها'} <small>(${AR(list.length)})</small></h2><ul class="tasks">${list.map(t => taskRow(t, isT)).join('')}</ul>` : ''; },
    meets: () => meetsHTML(),
    snotes: () => { if (A.me.role !== 'teacher') return '';
      const l = whoLink(), list = (A.notes || []).filter(x => x.owner_id !== A.user.id && (!l || x.owner_id === l.student_id));
      if (!list.length) return '';
      const pend = x => x.type === 'question' && !x.reply && !x.done;
      list.sort((a, b) => pend(b) - pend(a) || (a.created_at < b.created_at ? 1 : -1));
      const row = x => `<li class="snote ${x.type}${x.done ? ' fixed' : ''}"><div><div class="nmeta"><span class="type-badge ${x.type}">${NT[x.type]}</span><a href="#/surah/${x.surah}">سورة ${esc(surahName(x.surah))}</a> · ${esc((A.people[x.owner_id] || {}).name || '')}${x.done ? ' · ' + (x.type === 'mistake' ? 'صحّحه ✓' : 'أُجيب ✓') : ''}</div>
        <p>${esc(x.text)}</p>${x.reply ? `<p class="task-fb"><b>ردّك:</b> ${esc(x.reply)}</p>` : ''}</div><button class="btn small${pend(x) ? ' primary' : ''}" data-replynote="${x.id}">${x.reply ? 'عدّل الرد' : 'ردّ'}</button></li>`;
      const n = list.filter(pend).length;
      const one = l || (accepted().length === 1 ? accepted()[0] : null);
      return `<h2>${one ? 'ملاحظات ' + esc(partner(one).name) + ' وأسئلته' : 'ملاحظات طلابك وأسئلتهم'} ${n ? `<small>(${AR(n)} بلا رد)</small>` : ''}</h2><ul class="snotes">${list.slice(0, 6).map(row).join('')}</ul>
        ${list.length > 6 ? `<details><summary class="link-btn">عرض الكل (${AR(list.length)})</summary><ul class="snotes">${list.slice(6).map(row).join('')}</ul></details>` : ''}`; },
    progress: () => { const isT = A.me.role === 'teacher', acc = accepted().filter(l => who === 'all' || l.id === +who);
      return acc.map(l => progCard(l, isT)).join(''); },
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
    const studentSel = name => acc.length > 1 ? `<label class="dlg-field">${isT ? 'الطالب' : 'المعلّم'}<select name="${name}">${acc.map(l => `<option value="${l.id}" ${String(l.id) === who ? 'selected' : ''}>${esc(partner(l).name)}</option>`).join('')}</select></label>` : `<input type="hidden" name="${name}" value="${acc[0].id}">`;
    const head = `<div class="circle-page" data-uid="${A.user.id}" data-role="${A.me.role}" data-linked="${acc.length}">
      <section class="card circle-me" data-part="me"></section>
      <section class="card circle-req" data-part="req"></section>`;
    if (!acc.length) return head + `<section class="card circle-links" data-part="links"></section>
      <section class="card"><h2>${isT ? 'المهام والمواعيد' : 'مهامي ومواعيدي'}</h2><p class="muted">${isT ? 'بعد ربط طالب بك يمكنك أن تضع له مهامًا وتحدّد مواعيد اللقاءات وترى تقدّمه هنا.' : 'بعد الربط بمعلّمك تظهر هنا مهامك ومواعيد لقاءاتكما وتقدّمك.'}</p></section></div>`;
    return head + `
      <div data-part="next"></div>
      <div class="who-bar" data-part="who"></div>
      <div class="ctabs" role="tablist" data-part="tabs"></div>
      <div data-tabpane="tasks">
        ${isT ? `<details class="task-new"><summary class="btn primary">+ مهمة جديدة</summary>
        <section class="card circle-tasks"><form class="task-form">
          ${studentSel('link')}
          <label class="dlg-field">النوع<select name="kind">${Object.entries(KIND).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
          <div class="dlg-field">الموعد${dateField('due', '', { min: today(), optional: true, ph: 'بلا موعد' })}</div>
          <div class="dlg-field wide">السور (اختر سورة أو أكثر)${surahPick('surah')}</div>
          <label class="dlg-field wide">العنوان<input name="title" maxlength="200" placeholder="يُكتب تلقائيًا إن تركته، مثل: تلاوة سور الناس والفلق"></label>
          <label class="dlg-field wide">توجيه (اختياري)<input name="note" maxlength="2000" placeholder="مثلًا: انتبه للقلقلة في «الفلق» و«وقب»"></label>
          <button class="btn primary">أضف المهمة</button>
        </form></section></details>` : ''}
        <section class="card circle-tasks" data-part="open"></section>
        ${isT ? '<section class="card circle-snotes" data-part="snotes"></section>' : ''}
        <section class="card circle-tasks" data-part="done"></section>
      </div>
      <div data-tabpane="meets">
        <section class="card circle-meets"><div class="meets-head"><h2>المواعيد</h2>
          <details class="meet-new"><summary class="btn small primary">+ حدّد لقاء</summary>
          <form class="meet-form">
            ${studentSel('link')}
            <div class="dlg-field">اليوم${dateField('day', dayKey(new Date(Date.now() + 864e5)), { min: today() })}</div>
            <label class="dlg-field">الساعة${timeField('time', '20:00')}</label>
            <label class="dlg-field">المدة<select name="minutes">${[30, 45, 60, 90].map(m => `<option value="${m}" ${m === 45 ? 'selected' : ''}>${AR(m)} دقيقة</option>`).join('')}</select></label>
            <label class="dlg-field">التكرار<select name="repeat"><option value="1">مرة واحدة</option><option value="4">كل أسبوع — ٤ أسابيع</option><option value="8">كل أسبوع — ٨ أسابيع</option><option value="12">كل أسبوع — ١٢ أسبوعًا</option></select></label>
            <div class="dlg-field wide">سور اللقاء (اختياري)${surahPick('msurah')}</div>
            <label class="dlg-field wide">ملاحظة (اختياري)<input name="note" maxlength="2000" placeholder="مثلًا: مراجعة الغنة ثم تلاوة جديدة"></label>
            <button class="btn primary">احفظ الموعد</button>
          </form></details></div>
          <div data-part="meets"></div>
        </section>
      </div>
      <div data-tabpane="progress" data-part="progress"></div>
      <div data-tabpane="links"><section class="card circle-links" data-part="links"></section></div>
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
  const run = async (p, ok) => { const r = await p; if (r && r.error) { toast(errMsg(r.error), 3500); return false; } if (ok) toast(ok); await refresh(); return true; };
  const linkOf = id => A.links.find(l => l.id === +id);
  // كل الأزرار (في الصفحة وفي القوائم المنبثقة) تمرّ من هنا
  async function act(b, e) {
    const d = b.dataset;
    if ('signout' in d) { unsubscribe(); await sb.auth.signOut(); toast('خرجت من الحساب'); }
    else if ('copylink' in d) T.copyText(linkUrl(), `نُسخ رابط الربط — أرسله إلى ${A.me.role === 'teacher' ? 'طالبك' : 'معلّمك'}`);
    else if ('editMe' in d) {
      let wantDel = false;
      const f = await T.dialogBox({ title: 'تعديل الحساب', ok: 'حفظ', body: `<label class="dlg-field">الاسم<input name="name" value="${esc(A.me.name)}" maxlength="40" required></label>
        <div class="dlg-field">أنا<div class="role-pick">${Object.entries(ROLE).map(([k, v]) => `<label><input type="radio" name="role" value="${k}" ${A.me.role === k ? 'checked' : ''}><span>${v}</span></label>`).join('')}</div></div>
        <button type="button" class="link-danger" data-delme>حذف حسابي…</button>`,
        onOpen: d => { $('[data-delme]', d).onclick = () => { wantDel = true; d.close(); }; } });
      if (wantDel) return deleteMe();
      if (f) run(sb.from('profiles').update({ name: f.get('name').trim(), role: f.get('role') }).eq('id', A.user.id), 'حُفظ');
    }
    else if (d.ctab) { setTab(d.ctab); if (d.ctab === 'meets') draw(); }
    else if (d.who) { who = d.who; const mf = $$('select[name=link]', app); if (who !== 'all') mf.forEach(s => s.value = who); draw(); }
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
      const mf = $('.meet-form', app); if (calDay && mf && calDay >= today()) setDp($('[data-dp=day]', mf), calDay);
    }
    else if ('dpopen' in d) { if (e) e.stopPropagation(); openDp(b.closest('.dp')); }
    else if (d.meetmenu) { if (e) e.stopPropagation(); meetMenu(b, A.meets.find(x => x.id === +d.meetmenu)); }
    else if (d.meet) run(sb.from('meetings').update({ status: d.to }).eq('id', +d.meet), d.to === 'done' ? 'سُجّل اللقاء — تمّ ✓' : d.to === 'cancelled' ? 'أُلغي اللقاء' : 'أُعيد الموعد');
    else if (d.delmeet) { if (await T.dialogBox({ title: 'حذف الموعد؟', body: '', ok: 'احذف', danger: true })) run(sb.from('meetings').delete().eq('id', +d.delmeet), 'حُذف الموعد'); }
    else if (d.ics) downloadIcs(A.meets.find(x => x.id === +d.ics));
    else if (d.replynote) {
      const x = A.notes.find(y => y.id === +d.replynote);
      const f = await T.dialogBox({ title: 'ردّ على ' + (x.type === 'question' ? 'السؤال' : 'الملاحظة'), ok: 'أرسل الرد', body: `<p class="dlg-quote">${esc(x.text)}</p>
        <label class="dlg-field">ردّك<textarea name="reply" rows="3" maxlength="2000">${esc(x.reply)}</textarea></label>` });
      if (f) run(sb.rpc('reply_note', { note_id: x.id, reply: (f.get('reply') || '').trim() }), 'أُرسل الرد');
    }
  }
  function bindHome() {
    app.onclick = e => { const b = e.target.closest('button, [data-calday]'); if (b && app.contains(b)) act(b, e); };
    const tf = $('.task-form', app);
    if (tf) tf.onsubmit = async e => {
      e.preventDefault(); const d = new FormData(tf), list = pickedSurahs(tf, 'surah'), l = linkOf(d.get('link'));
      const title = (d.get('title') || '').trim() || `${KIND[d.get('kind')]}${list.length ? ' ' + surahsText(list) : ''}`;
      const btn = $('button.btn.primary', tf); btn.disabled = true;
      if (await run(sb.from('tasks').insert({ teacher_id: A.user.id, student_id: l.student_id, kind: d.get('kind'), surahs: list, due: d.get('due') || null, title, note: (d.get('note') || '').trim() }), 'أُضيفت المهمة')) {
        tf.reset(); setDp($('[data-dp=due]', tf), ''); if (who !== 'all' && tf.link.tagName === 'SELECT') tf.link.value = who; }
      btn.disabled = false;
    };
    const mf = $('.meet-form', app);
    if (mf) mf.onsubmit = async e => {
      e.preventDefault(); const d = new FormData(mf), l = linkOf(d.get('link')), start = new Date(d.get('day') + 'T' + d.get('time') + ':00');
      if (!d.get('day') || isNaN(start)) { toast('اختر اليوم والساعة'); return; }
      const rows = Array.from({ length: +d.get('repeat') }, (_, i) => ({ teacher_id: l.teacher_id, student_id: l.student_id, created_by: A.user.id,
        starts_at: new Date(start.getTime() + i * 7 * 864e5).toISOString(), minutes: +d.get('minutes'), surahs: pickedSurahs(mf, 'msurah'), note: (d.get('note') || '').trim() }));
      const btn = $('button.btn.primary', mf); btn.disabled = true;
      if (await run(sb.from('meetings').insert(rows), rows.length > 1 ? `حُفظت ${AR(rows.length)} مواعيد أسبوعية` : 'حُفظ الموعد')) {
        mf.reset(); setDp($('[data-dp=day]', mf), dayKey(new Date(Date.now() + 864e5))); mf.closest('details').open = false;
        calTouched = true; calMonth = new Date(start.getFullYear(), start.getMonth(), 1); draw(); }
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

  /* ── خارج «حلقتي»: مهمتك ولقاؤك في الرئيسية، ومهام السورة في صفحتها ── */
  const dueText = t => !t.due ? '' : t.due < today() && ['assigned', 'redo'].includes(t.status) ? '<span class="late">متأخرة</span>' : 'قبل ' + fmtDay(t.due);
  const linkedOk = () => A.me && accepted().length;
  const firstMeet = () => { const now = Date.now(); return A.meets.find(x => x.status === 'planned' && new Date(x.starts_at).getTime() + x.minutes * 6e4 > now); };
  function homeSlot() {
    if (!linkedOk()) return '';
    const isT = A.me.role === 'teacher', open = A.tasks.filter(t => t.status !== 'approved'), nx = firstMeet(), parts = [];
    if (isT) {
      const ready = open.filter(t => t.status === 'ready');
      if (ready.length) parts.push(`<a class="acct-item" href="#/circle"><span>بانتظار تقييمك</span><b>${ready.length === 1 ? esc(ready[0].title) : AR(ready.length) + ' مهام جاهزة للتسميع'}</b><small>${ready.length === 1 ? esc((A.people[ready[0].student_id] || {}).name || '') : [...new Set(ready.map(t => (A.people[t.student_id] || {}).name))].map(esc).join('، ')}</small></a>`);
    } else {
      const order = { redo: 0, assigned: 1 }, task = open.filter(t => t.status !== 'ready').sort((a, b) => order[a.status] - order[b.status] || (a.due || '9') .localeCompare(b.due || '9'))[0];
      if (task) parts.push(`<a class="acct-item" href="${task.surahs.length ? '#/surah/' + task.surahs[0] : '#/circle'}"><span>${task.status === 'redo' ? 'تحتاج مراجعة' : 'مهمتك القادمة'}</span><b>${esc(task.title)}</b><small>${dueText(task) || 'بلا موعد'}${open.length > 1 ? ` · <span class="muted">${open.length === 2 ? 'ومعها مهمة أخرى' : open.length === 3 ? 'ومعها مهمتان أخريان' : `ومعها ${AR(open.length - 1)} مهام أخرى`}</span>` : ''}</small></a>`);
    }
    if (nx) parts.push(`<div class="acct-item meet"><span>لقاؤك القادم</span><b>${fmtWhen(nx.starts_at)}</b><small>${untilText(nx.starts_at)}${nx.surahs.length ? ' · ' + surahsText(nx.surahs) : ''}${isT ? ' · ' + esc((A.people[nx.student_id] || {}).name || '') : ''}</small>
      ${nx.surahs.length ? `<a class="btn small primary" href="#/board/${nx.surahs[0]}${meetSp(nx)}" data-start="${nx.id}">ابدأ اللقاء</a>` : ''}</div>`);
    return parts.length ? `<div class="acct-strip">${parts.join('')}</div>` : '';
  }
  function surahSlot(n) {
    if (!linkedOk()) return '';
    const isT = A.me.role === 'teacher', list = A.tasks.filter(t => t.status !== 'approved' && t.surahs.includes(n));
    if (!list.length) return '';
    return list.slice(0, 3).map(t => {
      const who = isT ? (A.people[t.student_id] || {}).name : (A.people[t.teacher_id] || {}).name;
      const st = isT ? { assigned: 'بانتظار الطالب', ready: 'جاهز للتسميع', redo: 'أُعيدت للمراجعة' }[t.status] : STATUS[t.status];
      const btn = isT ? `<a class="btn small${t.status === 'ready' ? ' primary' : ''}" href="#/circle">${t.status === 'ready' ? 'قيّمها' : 'في حلقتي'}</a>`
        : t.status === 'ready' ? `<button class="btn small" data-sready="${t.id}" data-v="0">تراجع</button>` : `<button class="btn small primary" data-sready="${t.id}" data-v="1">${t.status === 'redo' ? 'راجعتها — أنا جاهز' : 'أنا جاهز'}</button>`;
      return `<div class="surah-task st-${t.status}"><div><span class="kind">${KIND[t.kind]}</span><b>${esc(t.title)}</b> <span class="status">${st}</span>
        <small class="muted">${isT ? esc(who || '') : 'من ' + esc(who || 'معلّمك')}${t.due ? ' · ' + dueText(t) : ''}</small>
        ${t.note ? `<p>${isT ? '' : '<b>توجيه:</b> '}${esc(t.note)}</p>` : ''}${t.feedback && t.status === 'redo' ? `<p class="task-fb"><b>${isT ? 'ملاحظتك' : 'ملاحظة المعلّم'}:</b> ${esc(t.feedback)}</p>` : ''}</div>${btn}</div>`;
    }).join('');
  }
  function fill() {
    $$('[data-jtask]').forEach(el => { const n = +el.dataset.jtask, t = linkedOk() && A.tasks.find(x => x.status !== 'approved' && x.surahs.includes(n));
      el.innerHTML = t ? `<span class="jtask-chip st-${t.status}">${A.me.role === 'teacher' ? (t.status === 'ready' ? 'جاهز للتسميع' : 'مهمة') : t.status === 'ready' ? 'أعلنت أنك جاهز' : 'مهمة'}${t.due ? ' · ' + (t.due < today() && t.status !== 'ready' ? 'متأخرة' : 'قبل ' + new Date(t.due + 'T12:00').toLocaleDateString('ar-u-nu-arab', { day: 'numeric', month: 'long' })) : ''}</span>` : ''; });
    fillReplies();
    const el = $('#acctSlot'); if (!el) return;
    el.innerHTML = el.dataset.acct === 'home' ? homeSlot() : surahSlot(+el.dataset.n);
    el.onclick = e => { const b = e.target.closest('[data-sready]'); if (!b) return; b.disabled = true;
      run(sb.rpc('set_task_ready', { task_id: +b.dataset.sready, ready: b.dataset.v === '1' }), b.dataset.v === '1' ? 'أُبلغ معلّمك أنك جاهز' : 'تراجعت'); };
  }

  /* ── مشاركة الملاحظات مع المعلّم (اختيارية لكل ملاحظة، والافتراضي ألا تُشارك) ── */
  const NT = { 'note-t': 'ملاحظة', mistake: 'خطأ', question: 'سؤال' };
  const canShare = () => !!(A.me && A.me.role === 'student' && accepted().length);
  const ownNote = localId => (A.notes || []).find(x => x.owner_id === A.user.id && x.local_id === localId);
  async function shareNote(n, nt, on) {
    if (!canShare()) return false;
    const row = ownNote(nt.id), body = { surah: n, type: nt.type, rule: nt.rule || null, text: nt.text, done: !!nt.done };
    const r = !on ? (row ? await sb.from('notes').delete().eq('id', row.id) : {})
      : row ? await sb.from('notes').update({ ...body, updated_at: new Date().toISOString() }).eq('id', row.id) : await sb.from('notes').insert({ ...body, local_id: nt.id });
    if (r.error) { toast(errMsg(r.error), 3500); return false; }
    await refresh(); return true;
  }
  function fillReplies() {
    $$('[data-reply]').forEach(el => { const x = A.user && ownNote(el.dataset.reply);
      el.innerHTML = x && x.reply ? `<b>ردّ ${esc((A.people[x.reply_by] || {}).name || 'الشيخ')}:</b> ${esc(x.reply)}` : ''; });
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
    // أزرار مشاركة الملاحظات تظهر بعد معرفة الحساب
    if (/^#\/(notes|surah)/.test(location.hash) && T.rerender) T.rerender();
  }
  if (sb) {
    sb.auth.getSession().then(({ data }) => onSession(data.session));
    sb.auth.onAuthStateChange((ev, session) => { if (ev === 'SIGNED_IN' || ev === 'SIGNED_OUT') setTimeout(() => onSession(session), 0); });
    addEventListener('visibilitychange', () => { if (!document.hidden && A.user) refresh(); });
    // رابط تأكيد البريد (PKCE) يعود بـ ?code= ؛ نظّف العنوان بعد الدخول
    if (location.search.includes('code=')) setTimeout(() => history.replaceState(null, '', location.pathname + (location.hash || '#/circle')), 1500);
  } else { A.ready = true; readyRes(); }
  /* السبورات: «سبورة الحلقة» (المعلّم وكل طلابه، space = 0) و«سبورة خاصة» لكل زوج (space = رقم الربط).
   * لكل منها رمز غرفة مختلف: الحلقة برمز المعلّم، والخاصة بسرّ الربط الذي لا يراه إلا الطرفان. */
  function spaceList() {
    if (!A.user || !A.me) return [];
    const L = accepted(), out = [];
    if (A.me.role === 'teacher') {
      L.forEach(l => out.push({ key: 'p' + l.id, space: l.id, owner: A.user.id, code: l.board_secret, with: l.student_id, label: 'خاصة مع ' + partner(l).name, short: partner(l).name, adopt: L.length === 1 ? A.me.board_code : null }));
      if (A.me.board_code) out.push({ key: 'c', space: 0, owner: A.user.id, code: A.me.board_code, label: L.length > 1 ? 'سبورة الحلقة (كل الطلاب)' : 'سبورة الحلقة', short: 'الحلقة' });
    } else if (L.length) {
      const l = L[0], t = A.people[l.teacher_id] || {};
      out.push({ key: 'p' + l.id, space: l.id, owner: l.teacher_id, code: l.board_secret, with: l.teacher_id, label: 'خاصة مع ' + (t.name || 'معلّمك'), short: 'خاصة', adopt: t.board_code || null });
      if (t.board_code) out.push({ key: 'c', space: 0, owner: l.teacher_id, code: t.board_code, label: 'سبورة الحلقة (مع كل الطلاب)', short: 'الحلقة' });
    }
    return out.filter(o => o.code);
  }
  async function spaces() {
    if (!sb) return [];
    await Promise.race([readyP, new Promise(r => setTimeout(r, 5000))]);
    return spaceList();
  }
  // حذف الحساب: التسجيلات المرفوعة، ثم المستخدم وكل بياناته في الخادم (بالتتابع). ما على الجهاز يبقى
  async function deleteMe() {
    const f = await T.dialogBox({ title: 'حذف الحساب نهائيًا؟', danger: true, ok: 'احذف حسابي',
      body: `<p>يُحذف من الخادم: حسابك، والربط، والمهام، والمواعيد، والملاحظات المشارَكة${A.me.role === 'teacher' ? '، وسبوراتك ونسخها وتسجيلاتها عند طلابك' : ''}. لا يمكن التراجع.</p>
        <p class="muted">ما على هذا الجهاز (التقدّم والملاحظات والسبورات) يبقى كما هو.</p>
        <label class="dlg-field">اكتب «احذف» للتأكيد<input name="sure" autocomplete="off" required pattern="احذف"></label>` });
    if (!f || f.get('sure').trim() !== 'احذف') return;
    try {
      const uid = A.user.id, files = [];
      const walk = async p => { const { data } = await sb.storage.from('board-audio').list(p, { limit: 1000 }); for (const x of data || []) { if (x.id) files.push(p + '/' + x.name); else await walk(p + '/' + x.name); } };
      await walk(uid);
      for (let i = 0; i < files.length; i += 100) await sb.storage.from('board-audio').remove(files.slice(i, i + 100));
    } catch (e) { /* لا يمنع حذف الحساب */ }
    const { error } = await sb.rpc('delete_me');
    if (error) return toast(errMsg(error), 4000);
    unsubscribe(); await sb.auth.signOut({ scope: 'local' }).catch(() => {});
    toast('حُذف حسابك', 3000); location.hash = '#/';
  }
  // السبورات في الحساب: صاحبها صاحب رمز السبورات (المعلّم للحلقة، أو أنت إن لم ترتبط)
  async function cloud() {
    if (!sb) return null;
    await Promise.race([readyP, new Promise(r => setTimeout(r, 5000))]);
    if (!A.user || !A.me) return null;
    const t = A.me.role === 'teacher' ? null : (accepted()[0] || {}).teacher_id;
    return { sb, uid: A.user.id, owner: t || A.user.id };
  }
  window.ACCOUNT = { render, link, fill: () => { if (A.ready) fill(); }, get me() { return A.me; }, canShare, shareNote, cloud, spaces,
    presence: () => Object.values(online), invite: (n, to) => invite(n, to),
    teacherName: () => { const l = accepted()[0]; return l ? partner(l).name : ''; } };
})();
