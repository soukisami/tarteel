(() => {
  'use strict';
  const RULES = window.RULES, SURAHS = window.SURAHS, GROUPS = window.RULE_GROUPS;
  const RULE_IDS = Object.keys(RULES);
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const AR = n => String(n).replace(/\d/g, d => '٠١٢٣٤٥٦٧٨٩'[d]);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const app = $('#app');

  /* ───────────── الحفظ المحلي ───────────── */
  const KEY = 'tarteel.v1';
  const defaults = () => ({ surahs: {}, words: {}, settings: { mode: 'lesson', custom: null, wajh: 'iskan', size: null, theme: null, reciter: null, speed: 1, repeat: 1, echo: false } });
  let state = defaults();
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) { const s = JSON.parse(raw); state = { ...defaults(), ...s, settings: { ...defaults().settings, ...(s.settings || {}) } }; }
  } catch (e) { /* يعمل بدون حفظ */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { toast('تعذّر الحفظ في هذا المتصفح'); } };
  const sState = n => (state.surahs[n] ||= { status: 'new', notes: [] });

  /* ───────────── مساعدات الدروس ───────────── */
  const bySurah = n => SURAHS.find(s => s.n === +n);
  const focusOf = s => (state.surahs[s.n] && state.surahs[s.n].focus) || s.focus;
  const indexOf = s => SURAHS.indexOf(s);
  function learnedBefore(s) {
    const set = new Set();
    SURAHS.slice(0, indexOf(s)).forEach(p => focusOf(p).forEach(r => set.add(r)));
    focusOf(s).forEach(r => set.delete(r));
    return [...set];
  }
  function firstTaught(ruleId) { return SURAHS.find(s => focusOf(s).includes(ruleId)); }
  const statusName = { new: 'لم تبدأ', learning: 'قيد التعلّم', done: 'أُتقنت' };

  /* ───────────── تحليل نص الآية ───────────── */
  // الكلمة القرآنية المشكولة بين «» في الشرح تُعرض بخط المصحف: خط الواجهة لا يرسم علامات ضبط قالون
  const qz = t => t.replace(/«([^»]*[\u064B-\u0652\u0670][^»]*)»/g, '«<span class="qz">$1</span>»');
  const TAG = /\{([a-z+]+):([^}|]*)(?:\|([^}]*))?\}/g;
  function parseAyah(src) {
    const segs = []; let last = 0, m;
    TAG.lastIndex = 0;
    while ((m = TAG.exec(src))) {
      if (m.index > last) segs.push({ text: src.slice(last, m.index), rules: [] });
      segs.push({ text: m[2], alt: m[3], rules: m[1].split('+') });
      last = TAG.lastIndex;
    }
    if (last < src.length) segs.push({ text: src.slice(last), rules: [] });
    return segs;
  }
  const parsed = new Map();
  function getParsed(s) {
    if (!parsed.has(s.n)) parsed.set(s.n, s.ayat.map(parseAyah));
    return parsed.get(s.n);
  }
  // يرجع الأجزاء حسب الوجه المختار (إسكان/صلة) مع الكلمة التي يقع فيها كل جزء
  function segsFor(s, wajh) {
    return getParsed(s).map(ayah => {
      let plain = '';
      const out = ayah.map(seg => {
        let text = seg.text, rules = seg.rules;
        if (rules.includes('sl') && wajh === 'silah') { text = seg.alt || text; rules = ['sl']; }
        const start = plain.length; plain += text;
        return { text, rules, start, end: plain.length };
      });
      out.forEach(o => {
        if (!o.rules.length) return;
        const a = plain.lastIndexOf(' ', o.start - 1) + 1;
        let b = plain.indexOf(' ', o.end); if (b < 0) b = plain.length;
        o.word = plain.slice(a, b).trim();
      });
      return out;
    });
  }

  function visibleRules(s, mode) {
    const focus = focusOf(s);
    if (mode === 'lesson') return focus.length ? focus : learnedBefore(s);   // لقاء المراجعة: ما سبق تعلّمه
    if (mode === 'review') return [...focus, ...learnedBefore(s)];
    if (mode === 'all') return [...focus, ...RULE_IDS.filter(r => !focus.includes(r))];
    if (mode === 'custom') return customRules(s);   // ما اختاره القارئ بنفسه للقراءة أو التدريب
    return [];
  }
  // الاختيار المخصّص واحد لكل السور (ليتدرّب القارئ على أحكام بعينها أينما قرأ)؛ أول مرة يبدأ بأحكام الدرس وما سبقه
  function customRules(s) {
    const c = state.settings.custom;
    return Array.isArray(c) ? RULE_IDS.filter(r => c.includes(r)) : [...new Set([...focusOf(s), ...learnedBefore(s)])];
  }
  function customMenu(btn, s) {
    const pop = $('#popover'), counts = rulesInSurah(s);
    if (!Array.isArray(state.settings.custom)) { state.settings.custom = customRules(s); save(); }
    const draw = () => {
      const cur = state.settings.custom, here = RULE_IDS.filter(id => counts[id]);
      pop.innerHTML = `<div class="custom-menu" role="group" aria-label="اختر الأحكام">
        <div class="cm-head"><b>لوّن هذه الأحكام فقط</b><span><button class="btn small" data-cm="all">الكل</button><button class="btn small" data-cm="none">لا شيء</button></span></div>
        ${GROUPS.map(g => { const ids = here.filter(id => RULES[id].group === g.id); return ids.length ? `<div class="cm-group"><span>${g.name}</span><div>${ids.map(id => `<label class="cm-item ${cur.includes(id) ? 'on' : ''}" style="--c:${RULES[id].color}"><input type="checkbox" value="${id}" ${cur.includes(id) ? 'checked' : ''}><i></i>${RULES[id].name} <small>${AR(counts[id])}</small></label>`).join('')}</div></div>` : ''; }).join('')}
        <p class="muted cm-note">يبقى اختيارك في كل السور، فتتدرّب على هذه الأحكام أينما قرأت. ولا تظهر هنا إلا أحكام هذه السورة.</p></div>`;
      $$('input', pop).forEach(i => i.onchange = () => {
        const set = new Set(state.settings.custom); i.checked ? set.add(i.value) : set.delete(i.value);
        state.settings.custom = RULE_IDS.filter(r => set.has(r)); save(); paintColours(s); draw();
      });
      $$('[data-cm]', pop).forEach(b => b.onclick = e => {
        e.stopPropagation(); const set = new Set(state.settings.custom);
        here.forEach(id => b.dataset.cm === 'all' ? set.add(id) : set.delete(id));
        state.settings.custom = RULE_IDS.filter(r => set.has(r)); save(); paintColours(s); draw();
      });
    };
    draw();
    const r = btn.getBoundingClientRect(), w = Math.min(340, innerWidth - 16);
    pop.hidden = false; pop.style.width = w + 'px';
    pop.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.right - w)) + 'px'; pop.style.top = r.bottom + 6 + 'px';
  }
  // يعيد تلوين المصحف ومفتاح الأحكام فقط، دون إعادة بناء الصفحة (لتبقى قائمة الاختيار مفتوحة)
  function paintColours(s) {
    spot = null; spotIdx = -1; const st = $('#stepper'); if (st) st.hidden = true;
    $('#quran').innerHTML = quranHTML(s);
    const lg = $('.legend'); if (lg) { lg.innerHTML = legendHTML(s); bindSpots(s, lg); }
  }
  function legendHTML(s) {
    const { mode } = state.settings, counts = rulesInSurah(s);
    const ids = visibleRules(s, mode === 'none' ? 'lesson' : mode).filter(r => counts[r]);
    return `<span class="lbl">${ids.length ? 'اضغط على حكم لإظهار مواضعه:' : 'لم تختر حكمًا موجودًا في هذه السورة.'}</span>` +
      ids.map(r => `<button class="chip" data-spot="${r}" style="--c:${RULES[r].color}">${RULES[r].name} (${AR(counts[r])})</button>`).join('');
  }
  function bindSpots(s, root = document) {
    $$('[data-spot]', root).forEach(b => b.onclick = () => { if (narrow() && surahTab !== 'mushaf') setSurahTab('mushaf'); setSpot(s, spot === b.dataset.spot ? null : b.dataset.spot); });
  }
  function rulesInSurah(s) {
    const count = {};
    segsFor(s, state.settings.wajh).flat().forEach(o => o.rules.forEach(r => { count[r] = (count[r] || 0) + 1; }));
    return count;
  }

  /* ───────────── الصوت (مقدار الحركات تقريبي) ───────────── */
  const HARAKA = 480; // مدة الحركة بالمللي ثانية (تقريبية)
  let actx = null;
  function audio() { try { actx ||= new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === 'suspended') actx.resume(); return actx; } catch (e) { return null; } }
  function hum(ms, nasal = true) {
    const c = audio(); if (!c) return;
    const o = c.createOscillator(), f = c.createBiquadFilter(), g = c.createGain();
    o.type = nasal ? 'sawtooth' : 'triangle'; o.frequency.value = nasal ? 150 : 220;
    f.type = 'lowpass'; f.frequency.value = nasal ? 520 : 1200;
    const t = c.currentTime;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.18, t + .05);
    g.gain.setValueAtTime(.18, t + ms / 1000 - .08); g.gain.linearRampToValueAtTime(0, t + ms / 1000);
    o.connect(f).connect(g).connect(c.destination); o.start(t); o.stop(t + ms / 1000 + .05);
  }
  function tick() {
    const c = audio(); if (!c) return;
    const o = c.createOscillator(), g = c.createGain(), t = c.currentTime;
    o.frequency.value = 880; g.gain.setValueAtTime(.12, t); g.gain.exponentialRampToValueAtTime(.001, t + .08);
    o.connect(g).connect(c.destination); o.start(t); o.stop(t + .1);
  }

  /* ───────────── مؤقتات الرسوم (تُنظَّف عند تغيير الصفحة) ───────────── */
  const intervals = new Set(), timeouts = new Set();
  const every = (fn, ms) => { const id = setInterval(fn, ms); intervals.add(id); return id; };
  const later = (fn, ms) => { const id = setTimeout(() => { timeouts.delete(id); fn(); }, ms); timeouts.add(id); return id; };
  const clearTimers = () => { intervals.forEach(clearInterval); timeouts.forEach(clearTimeout); intervals.clear(); timeouts.clear(); };

  /* ───────────── رسومات SVG صغيرة ───────────── */
  const STAR = '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M32 3l7.7 11.5 13.6-2.6-2.6 13.6L62 33l-11.3 7.6 2.6 13.6-13.6-2.6L32 63l-7.7-11.4-13.6 2.6 2.6-13.6L2 33l11.3-7.5-2.6-13.6 13.6 2.6z"/></svg>';
  const AYAH_MARK = '<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M20 2l4.6 6.2 7.6-1.4-1.4 7.6L37 20l-6.2 4.6 1.4 7.6-7.6-1.4L20 37l-4.6-6.2-7.6 1.4 1.4-7.6L3 20l6.2-4.6-1.4-7.6 7.6 1.4z"/><circle class="in" cx="20" cy="19.5" r="11"/></svg>';
  const SUN = '<svg viewBox="0 0 40 40"><g class="sun-ico"><circle cx="20" cy="20" r="8"/>' + [...Array(8)].map((_, i) => `<rect x="19" y="2" width="2" height="7" rx="1" transform="rotate(${i * 45} 20 20)"/>`).join('') + '</g></svg>';
  const MOON = '<svg viewBox="0 0 40 40"><path class="moon-ico" d="M26 6a14 14 0 1 0 8 22A12 12 0 0 1 26 6z"/></svg>';
  const NOSE = '<svg class="nose" viewBox="0 0 40 30"><path d="M20 2c-2 8-8 14-8 20a4 4 0 0 0 8 0a4 4 0 0 0 8 0c0-6-6-12-8-20"/></svg>';

  /* ───────────── الرسوم المتحركة لكل حكم ───────────── */
  const beatsHTML = n => `<div class="beats">${'<i></i>'.repeat(n)}</div><div class="beats-label">${AR(n)} ${n === 2 ? 'حركتان' : 'حركات'}</div>`;
  // sound: null (صامت) | 'hum' (غنة) | 'tone' (مد)
  function runBeats(el, n, sound) {
    const dots = $$('.beats i', el);
    dots.forEach(d => d.classList.remove('on'));
    const bar = $('.bar b', el);
    if (bar) { bar.style.transition = 'none'; bar.style.width = '0'; void bar.offsetWidth; bar.style.transition = `width ${n * HARAKA}ms linear`; bar.style.width = '100%'; }
    if (sound) hum(n * HARAKA, sound === 'hum');
    for (let i = 0; i < n; i++) later(() => { if (dots[i]) dots[i].classList.add('on'); if (sound) tick(); }, i * HARAKA + 40);
  }

  function visualHTML(id) {
    const r = RULES[id], a = r.anim;
    let stage = '', extra = '';
    switch (a.type) {
      case 'nasal':
        stage = `<div class="stage">${NOSE}<div class="waves"><i></i><i></i><i></i></div><div class="tile hl">${a.letter}</div></div>`;
        extra = beatsHTML(a.counts) + `<div class="controls"><button class="btn small" data-act="hum">${playIco}اسمع مقدار الغنة</button></div>`;
        return wrap(stage, 'صوتٌ يخرج من الخيشوم — حركتان', extra);
      case 'bounce':
        stage = `<div class="stage" style="gap:8px">${a.letters.map((l, i) => `<div class="tile bounce" data-i="${i}" style="width:54px;height:54px;font-size:32px;border-radius:14px">${l}ْ</div>`).join('')}</div>`;
        return wrap(stage, '', `<div class="mnemonic">${a.mnemonic}</div>`);
      case 'merge':
        stage = `<div class="stage">${a.ghunna ? '<div class="waves"><i></i><i></i><i></i></div>' : ''}<div class="tile merge-a">${a.from}</div><span class="plus">+</span><div class="tile merge-b"><span class="orig">${a.to}</span><span class="res">${a.result}</span></div></div>`;
        return wrap(stage, '', a.ghunna ? beatsHTML(2) : '');
      case 'hide':
        stage = `<div class="stage"><div class="waves"><i></i><i></i><i></i></div><div class="tile hide-a hl">${a.from}</div><div class="tile">${a.to}</div></div>`;
        return wrap(stage, '', beatsHTML(2));
      case 'clear':
        stage = `<div class="stage"><div class="tile clear-a hl">${a.from}</div><span class="gap-mark"></span><div class="tile">${a.to}</div></div>`;
        return wrap(stage, '', '');
      case 'sunmoon':
        return `<div class="visual" data-rule="${id}" style="--c:${r.color}"><div class="sm-wrap">
          <div class="sm-box sun play ${a.sun ? 'act' : ''}">${SUN}<div class="bigword">ا۬<span class="lam">ل</span>شَّمْسُ</div><small>شمسية: اللام لا تُنطق</small></div>
          <div class="sm-box moon play ${!a.sun ? 'act' : ''}" style="--c:${RULES.qm.color}">${MOON}<div class="bigword">ا۬<span class="lam">لْ</span>قَمَرُ</div><small>قمرية: اللام واضحة</small></div>
        </div></div>`;
      case 'stretch':
        stage = `<div class="stretch-word">${a.words.map((w, i) => (i && a.split ? '<span class="split"></span>' : '') + `<span>${w}</span>`).join('')}</div>`;
        extra = `<div class="bar"><b></b></div>${beatsHTML(a.counts[0])}<div class="controls">${a.counts.map((c, i) => `<button class="btn small ${i ? '' : 'primary'}" data-count="${c}">${playIco}${AR(c)} ${c === 2 ? 'حركتان' : 'حركات'}</button>`).join('')}</div>`;
        return wrap(stage, a.split ? 'كلمتان: المدّ في الأولى والهمزة في الثانية' : '', extra);
      case 'morph':
        stage = `<div class="stage" style="flex-direction:column;gap:0"><div class="morph"><span class="h">أ</span><span class="a">ا</span></div><div class="scale"><span class="s1">همزة</span><span class="s2">ألف</span><i></i></div></div>`;
        return wrap(stage, '<span class="qz">أَرَا۬يْتَ</span> ← الهمزة الثانية بين بين', '');
      case 'silah':
        stage = `<div class="stage"><div class="silah-word"><span data-silah>عَلَيْهِمْ</span> طَيْرًا</div></div>`;
        return wrap(stage, '', `<div class="controls"><button class="btn small primary" data-wajh="iskan">الإسكان</button><button class="btn small" data-wajh="silah">الصلة</button></div>`);
    }
    return '';
    function wrap(st, cap, ex) { return `<div class="visual play" data-rule="${id}" style="--c:${r.color}"><div>${st}<div class="caption">${cap}</div>${ex}</div></div>`; }
  }
  const playIco = '<svg viewBox="0 0 24 24"><path d="M17 5v14L6 12z"/></svg>';

  function initVisuals(root) {
    $$('.visual', root).forEach(el => {
      const id = el.dataset.rule, r = RULES[id], a = r.anim, cap = $('.caption', el);
      if (a.type === 'nasal') {
        $('[data-act="hum"]', el).onclick = () => runBeats(el, a.counts, 'hum');
        every(() => runBeats(el, a.counts, null), 3200); runBeats(el, a.counts, null);
      }
      if (a.type === 'bounce') {
        const tiles = $$('.tile', el); let i = 0;
        const step = () => { tiles.forEach((t, k) => t.style.animation = k === i ? '' : 'none'); cap.textContent = `«${a.letters[i]}» ساكنة: نبرة واهتزاز`; i = (i + 1) % tiles.length; };
        step(); every(step, 1200);
      }
      if (a.type === 'merge') {
        const st = $('.stage', el); let on = false;
        const step = () => {
          on = !on; st.classList.toggle('merged', on);
          cap.textContent = on ? `«${a.from}» دخلت في «${a.to}» ← «${a.result}» ${a.ghunna ? 'مع غنة' : 'بلا غنة'}` : `«${a.from}» + «${a.to}»`;
          if (on && a.ghunna) later(() => runBeats(el, 2, null), 700);
        };
        cap.textContent = `«${a.from}» + «${a.to}»`; later(step, 900); every(step, 2600);
      }
      if (a.type === 'hide') {
        const st = $('.stage', el); let on = false;
        const step = () => { on = !on; st.classList.toggle('hidden', on); cap.textContent = on ? `«${a.from}» مُخفاة: بين الإظهار والإدغام، مع غنة` : `«${a.from}» قبل «${a.to}»`; if (on) later(() => runBeats(el, 2, null), 300); };
        cap.textContent = `«${a.from}» قبل «${a.to}»`; later(step, 800); every(step, 2800);
      }
      if (a.type === 'clear') {
        const st = $('.stage', el);
        st.classList.add('shown'); cap.textContent = `«${a.from}» واضحة كاملة ثم «${a.to}» — بلا غنة زائدة`;
      }
      if (a.type === 'stretch') {
        let n = a.counts[0];
        const btns = $$('[data-count]', el);
        const setN = (c, play) => {
          n = c; btns.forEach(b => b.classList.toggle('primary', +b.dataset.count === c));
          $('.beats', el).innerHTML = '<i></i>'.repeat(c); $('.beats-label', el).textContent = `${AR(c)} ${c === 2 ? 'حركتان' : 'حركات'}`;
          runBeats(el, c, play ? 'tone' : null);
        };
        btns.forEach(b => b.onclick = () => setN(+b.dataset.count, true));
        setN(n, false);
        const loop = () => later(() => { runBeats(el, n, null); loop(); }, n * HARAKA + 1800);
        loop();
      }
      if (a.type === 'silah') {
        const w = $('[data-silah]', el), btns = $$('[data-wajh]', el);
        let on = false;
        const show = v => {
          on = v; btns.forEach(b => b.classList.toggle('primary', (b.dataset.wajh === 'silah') === v));
          w.style.opacity = 0;
          later(() => { w.innerHTML = v ? `عَلَيْهِ<span style="color:var(--c)">مُو</span>` : 'عَلَيْهِ<span style="color:var(--c)">مْ</span>'; w.style.opacity = 1; }, 250);
          cap.textContent = v ? 'الصلة: ضمّ الميم ووصلها بواوٍ حركتين' : 'الإسكان: الميم ساكنة';
        };
        w.style.transition = 'opacity .25s';
        btns.forEach(b => b.onclick = () => { auto = false; show(b.dataset.wajh === 'silah'); });
        let auto = true; show(false); every(() => auto && show(!on), 2600);
      }
    });
  }

  /* ───────────── بطاقة الحكم ───────────── */
  function ruleCardHTML(id, s, opts = {}) {
    const r = RULES[id];
    const ex = s ? examplesIn(s, id) : [];
    return `<article class="card rule-card" id="rule-${id}" style="--c:${r.color}">
      <div class="rc-head"><h3>${r.name}</h3><button class="chip" data-spot="${id}" style="--c:${r.color}">أين في السورة؟</button></div>
      ${visualHTML(id)}
      <div class="body">
        <p class="short">${r.short}</p>
        <div>${qz(r.when)}</div>
        <div class="letters">${r.letters.map((l, i) => `<span class="${l.length > 3 ? 'txt' : ''}" style="animation-delay:${i * 40}ms">${l}</span>`).join('')}</div>
        ${r.mnemonic ? `<div class="mnemonic">${r.mnemonic}</div>` : ''}
        <ul>${r.how.map(h => `<li>${qz(h)}</li>`).join('')}</ul>
        ${r.qalun ? `<ul class="qalun-notes"><li>${qz(r.qalun)}</li></ul>` : ''}
        ${ex.length ? `<div class="examples">${ex.map(e => `<button data-goto="${e.k}" data-rule="${id}">${e.word}</button>`).join('')}</div>` : ''}
        ${r.later && !opts.noLater ? `<div class="later"><b>لاحقًا:</b> ${qz(r.later)}</div>` : ''}
      </div>
    </article>`;
  }
  function examplesIn(s, id) {
    const seen = new Set(), out = [];
    segsFor(s, state.settings.wajh).forEach((ayah, ai) => ayah.forEach((o, si) => {
      if (o.rules.includes(id) && !seen.has(o.word)) { seen.add(o.word); out.push({ word: o.word, k: `${ai}:${si}` }); }
    }));
    return out;
  }

  /* ───────────── نص السورة ───────────── */
  function shownRules(o, vis, wajh) {
    let shown = vis.filter(r => o.rules.includes(r));
    if (wajh === 'iskan' && shown.length > 1 && shown.includes('sl')) shown = shown.filter(r => r !== 'sl').concat('sl');
    return shown;
  }
  function quranHTML(s) {
    const { mode, wajh } = state.settings;
    const vis = visibleRules(s, mode);
    const segs = segsFor(s, wajh);
    return segs.map((ayah, ai) => `<span class="ayah" data-a="${ai}">` + ayah.map((o, si) => {
      if (!o.rules.length) return esc(o.text);
      const shown = shownRules(o, vis, wajh);
      const c = shown.length ? RULES[shown[0]].color : '';
      return `<span class="t${shown.length ? '' : ' plain'}" data-k="${ai}:${si}" data-r="${o.rules.join(' ')}" style="--c:${c || 'inherit'}">${esc(o.text)}</span>`;
    }).join('') + `</span> <span class="amark" data-a="${ai}" title="استمع للآية ${AR(ai + 1)} — بالزر الأيمن: مزيد من الخيارات">${AYAH_MARK}<i>${AR(ai + 1)}</i></span> `).join('');
  }

  const countWord = n => n === 1 ? 'موضع واحد' : n === 2 ? 'موضعان' : n <= 10 ? `${AR(n)} مواضع` : `${AR(n)} موضعًا`;


  /* ───────────── التلاوة الصوتية (قرّاء برواية قالون) ─────────────
   * ملف صوتي لكل سورة + توقيت كل آية (js/data-audio.js).
   * يُشغَّل الملف المحلي من audio/ إن وُجد، وإلا من الإنترنت (mp3quran.net).
   * قرّاء يوتيوب (aligned) ملفاتهم في assets/recitations/ مع الموقع. */
  const RECS = window.RECITERS || [];
  const pad3 = n => String(n).padStart(3, '0');
  // على الإنترنت (github.io) لا توجد ملفات صوت محلية: نطلب من الخادم مباشرة
  const HOSTED = /^https?:$/.test(location.protocol) && !/^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  const srcOf = (r, n) => (HOSTED ? r.base : r.local) + pad3(n) + '.mp3';
  const P = { el: new Audio(), n: null, recId: null, ai: -1, from: 0, to: 0, reps: 1, raf: 0, echoT: 0, echoing: false, fellBack: false, startT: 0 };
  P.el.preload = 'auto';
  const recOf = () => RECS.find(r => r.id === state.settings.reciter) || RECS[0];
  const timingOf = n => { const r = recOf(); return r && r.timing[n]; };
  const isPlaying = () => !P.el.paused || P.echoing;

  P.el.addEventListener('error', () => {
    const r = RECS.find(x => x.id === P.recId);
    if (r && !P.fellBack) { P.fellBack = true; const t = P.startT; P.el.src = r.base + pad3(P.n) + '.mp3'; P.el.addEventListener('loadedmetadata', () => { P.el.currentTime = t; P.el.play().catch(() => {}); }, { once: true }); }
    else { stopAudio(); toast('تعذّر تشغيل التلاوة: لا يوجد ملف محلي ولا اتصال بالإنترنت'); }
  });
  // نهاية الملف: قد يتجاوز توقيت الآية الأخيرة طول الملف بأجزاء من الثانية
  P.el.addEventListener('ended', () => { if (P.ai >= 0 && !P.echoing) ayahEnded(timingOf(P.n)); });
  P.el.addEventListener('pause', syncPlayer);
  P.el.addEventListener('play', syncPlayer);

  function loadAudio(n) {
    const r = recOf();
    if (P.n === n && P.recId === r.id) return false;
    P.n = n; P.recId = r.id; P.fellBack = HOSTED;
    P.el.src = srcOf(r, n);
    return true;
  }
  // تشغيل من الآية from إلى الآية to (فهارس تبدأ من ٠). withIntro: ابدأ من أول الملف (الاستعاذة والبسملة)
  function playRange(n, from, to, withIntro) {
    const tm = timingOf(n); if (!tm) return toast('لا توجد تلاوة لهذه السورة');
    clearTimeout(P.echoT); P.echoing = false;
    const fresh = loadAudio(n);
    Object.assign(P, { from, to, ai: from, reps: state.settings.repeat });
    P.startT = withIntro ? 0 : tm[from][0] / 1000;
    const go = () => {
      P.el.currentTime = P.startT;
      P.el.playbackRate = P.el.defaultPlaybackRate = state.settings.speed;
      P.el.play().catch(() => {}); tickLoop();
    };
    if (fresh || P.el.readyState < 1) P.el.addEventListener('loadedmetadata', go, { once: true }); else go();
    syncPlayer();
  }
  function stopAudio() {
    P.el.pause(); cancelAnimationFrame(P.raf); clearTimeout(P.echoT); P.echoing = false; P.ai = -1; syncPlayer();
  }
  function tickLoop() {
    cancelAnimationFrame(P.raf);
    const step = () => {
      const tm = timingOf(P.n); if (!tm || P.ai < 0) return;
      const t = P.el.currentTime * 1000;
      if (!P.el.paused && t >= tm[P.ai][1] - 30) return ayahEnded(tm);
      syncPlayer();
      P.raf = requestAnimationFrame(step);
    };
    P.raf = requestAnimationFrame(step);
  }
  function ayahEnded(tm) {
    const s = state.settings;
    const cont = () => { P.el.play().catch(() => {}); tickLoop(); };
    if (P.reps > 1) { P.reps--; P.el.currentTime = tm[P.ai][0] / 1000; return s.echo ? echoPause(tm[P.ai], cont, P.ai) : cont(); }
    if (P.ai >= P.to) { stopAudio(); return; }
    P.ai++; P.reps = s.repeat;
    const next = tm[P.ai][0] / 1000;
    if (s.echo || Math.abs(P.el.currentTime - next) > .35) P.el.currentTime = next;
    if (s.echo) return echoPause(tm[P.ai - 1], cont, P.ai - 1);
    cont();
  }
  // وضع «ردّد بعده»: يتوقف بقدر طول الآية ليقرأها الطالب
  function echoPause([a, b], then, ai) {
    P.el.pause(); P.echoing = true; P.echoAi = ai; syncPlayer();
    P.echoT = setTimeout(() => { P.echoing = false; then(); }, (b - a) / state.settings.speed + 700);
  }

  function playerHTML(s) {
    const st = state.settings, r = recOf();
    if (!r) return '';
    return `<div class="player" id="player">
      <button class="btn primary" data-pl="toggle">${playIco}<span>تلاوة السورة</span></button>
      <div class="seg"><button data-pl="prev" title="الآية السابقة">→</button><button data-pl="stop" title="إيقاف">■</button><button data-pl="next" title="الآية التالية">←</button></div>
      <span class="pl-status" id="plStatus">${r.name}</span>
      <details class="pl-more">
        <summary>إعدادات التلاوة</summary>
        <div class="pl-grid">
          <label>القارئ <select data-pl="reciter">${RECS.map(x => `<option value="${x.id}" ${x.id === r.id ? 'selected' : ''}>${x.name}</option>`).join('')}</select></label>
          <div>التكرار <div class="seg">${[1, 3, 5].map(k => `<button data-rep="${k}" class="${st.repeat === k ? 'on' : ''}">${k === 1 ? 'مرة' : AR(k) + ' مرات'}</button>`).join('')}</div></div>
          <div>السرعة <div class="seg">${[.75, 1, 1.25].map(k => `<button data-speed="${k}" class="${st.speed === k ? 'on' : ''}">${AR(String(k).replace('.', '٫'))}×</button>`).join('')}</div></div>
          <label class="pl-echo"><input type="checkbox" data-pl="echo" ${st.echo ? 'checked' : ''}> ردّد بعده: يتوقف بعد كل آية لتقرأها أنت</label>
        </div>
        <div class="pl-src muted">رواية ${r.rewaya} — المصدر: ${r.source}. اضغط رقم أي آية للاستماع إليها وحدها.</div>
        <a class="btn small" style="margin-top:8px" href="#/mark/${s.n}">تحديد توقيت الكلمات (${AR(markedCount(r.id, s))}/${AR(s.ayat.length)})</a>
      </details>
    </div>`;
  }
  function bindPlayer(s) {
    const box = $('#player'); if (!box) return;
    const n = s.n, tm = () => timingOf(n), cur = () => (P.n === n && P.ai >= 0 ? P.ai : -1);
    $('[data-pl="toggle"]', box).onclick = () => {
      if (P.n === n && P.ai >= 0) { if (P.echoing) { clearTimeout(P.echoT); P.echoing = false; syncPlayer(); } else if (P.el.paused) { P.el.play(); tickLoop(); } else P.el.pause(); }
      else playRange(n, 0, s.ayat.length - 1, true);
    };
    $('[data-pl="stop"]', box).onclick = stopAudio;
    $('[data-pl="next"]', box).onclick = () => playRange(n, Math.min(cur() + 1, s.ayat.length - 1), s.ayat.length - 1);
    $('[data-pl="prev"]', box).onclick = () => playRange(n, Math.max(cur() - 1, 0), s.ayat.length - 1);
    $('[data-pl="reciter"]', box).onchange = e => { stopAudio(); state.settings.reciter = e.target.value; save(); syncPlayer(); toast('القارئ: ' + recOf().name); };
    $$('[data-rep]', box).forEach(b => b.onclick = () => { state.settings.repeat = +b.dataset.rep; P.reps = Math.min(P.reps, state.settings.repeat); save(); $$('[data-rep]', box).forEach(x => x.classList.toggle('on', x === b)); });
    $$('[data-speed]', box).forEach(b => b.onclick = () => { state.settings.speed = +b.dataset.speed; P.el.playbackRate = state.settings.speed; save(); $$('[data-speed]', box).forEach(x => x.classList.toggle('on', x === b)); });
    $('[data-pl="echo"]', box).onchange = e => { state.settings.echo = e.target.checked; save(); };
    $('#quran').addEventListener('click', e => {
      const m = e.target.closest('.amark'); if (!m) return;
      const ai = +m.dataset.a; playRange(n, ai, ai);
    });
    $('.basmala').onclick = () => playRange(n, 0, s.ayat.length - 1, true);
    let mini = $('#miniPlayer');
    if (!mini) { mini = document.createElement('div'); mini.id = 'miniPlayer'; mini.className = 'mini-player'; mini.hidden = true; document.body.append(mini); }
    mini.innerHTML = `<button class="btn primary small" data-mp="toggle"></button><span class="mp-status"></span><button class="btn small" data-mp="stop" title="إيقاف">■</button><button class="btn small ghost" data-mp="up" title="إلى المشغّل">↑</button>`;
    $('[data-mp=toggle]', mini).onclick = () => $('[data-pl="toggle"]', box).click();
    $('[data-mp=stop]', mini).onclick = stopAudio;
    $('[data-mp=up]', mini).onclick = () => box.scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (plObs) plObs.disconnect();
    plObs = new IntersectionObserver(([e]) => { plVisible = e.isIntersecting; syncPlayer(); }, { rootMargin: '-70px 0px 0px 0px' });
    plObs.observe(box); plVisible = true;
    syncPlayer();
  }
  let plObs = null, plVisible = true;
  let lastAi = -2;
  function syncPlayer() {
    const box = $('#player'); if (!box) return;
    const here = P.n === currentSurah() && P.ai >= 0;
    const tm = here && timingOf(P.n);
    const intro = here && P.el.currentTime * 1000 < tm[P.from][0] - 50;
    const btn = $('[data-pl="toggle"]', box);
    const playing = here && isPlaying();
    const bh = playing && !P.echoing ? `${pauseIco}<span>إيقاف مؤقت</span>` : `${playIco}<span>${here ? 'متابعة' : 'تلاوة السورة'}</span>`;
    if (btn.dataset.h !== bh) { btn.innerHTML = bh; btn.dataset.h = bh; }
    const r = RECS.find(x => x.id === (P.recId || recOf().id)) || recOf();
    const stEl = $('#plStatus'), sh = !here ? esc(recOf().name)
      : P.echoing ? `<b class="echo">دورك: ردّد الآية ${AR(P.echoAi + 1)}</b>`
      : intro ? `${esc(r.name)} — الاستعاذة والبسملة`
      : `${esc(r.name)} — الآية ${AR(P.ai + 1)} من ${AR(timingOf(P.n).length)}${state.settings.repeat > 1 ? ` (التكرار ${AR(state.settings.repeat - P.reps + 1)}/${AR(state.settings.repeat)})` : ''}`;
    if (stEl.dataset.h !== sh) { stEl.innerHTML = sh; stEl.dataset.h = sh; }
    const mini = $('#miniPlayer');
    if (mini) {
      const show = here && !plVisible && (playing || P.echoing || P.el.currentTime > 0);
      if (mini.hidden === show) mini.hidden = !show;
      if (show) { const mt = $('[data-mp=toggle]', mini), mh = playing && !P.echoing ? pauseIco : playIco; if (mt.dataset.h !== mh) { mt.innerHTML = mh; mt.dataset.h = mh; }
        const ms = $('.mp-status', mini); if (ms.dataset.h !== sh) { ms.innerHTML = sh; ms.dataset.h = sh; } }
    }
    const hl = !here ? -1 : P.echoing ? P.echoAi : intro ? 'b' : P.ai;
    if (hl !== lastAi) {
      lastAi = hl;
      $$('.quran .ayah.playing, .quran .amark.playing, .basmala.playing').forEach(x => x.classList.remove('playing'));
      if (hl === 'b') $('.basmala').classList.add('playing');
      else if (hl >= 0) {
        const a = $(`.quran .ayah[data-a="${hl}"]`), m = $(`.quran .amark[data-a="${hl}"]`);
        if (a) { a.classList.add('playing'); const rc = a.getBoundingClientRect(); if (rc.top < 70 || rc.bottom > innerHeight - 20) a.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
        if (m) m.classList.add('playing');
      }
    }
  }
  const pauseIco = '<svg viewBox="0 0 24 24"><path d="M7 5h3v14H7zM14 5h3v14h-3z"/></svg>';
  const currentSurah = () => { const m = location.hash.match(/^#\/surah\/(\d+)/); return m ? +m[1] : null; };


  /* ───────────── تحديد توقيت الكلمات (للاستعمال لاحقًا) ─────────────
   * يستمع الطالب للآية ويضغط لحظة بدء كل كلمة. تُحفظ البدايات بالمللي ثانية داخل ملف السورة:
   * state.words[القارئ][السورة][رقم الآية-١] = [بداية الكلمة ١, بداية الكلمة ٢, ...]  (نهاية آخر كلمة = نهاية الآية) */
  const LEAD = 400; // نبدأ قبل الآية بقليل حتى لا تفوت بداية الكلمة الأولى
  const M = { el: new Audio(), n: null, recId: null, ai: 0, marks: [], mode: 'idle', raf: 0, fellBack: false };
  M.el.preload = 'auto';
  M.el.addEventListener('error', () => {
    const r = RECS.find(x => x.id === M.recId);
    if (r && !M.fellBack) { M.fellBack = true; M.el.src = r.base + pad3(M.n) + '.mp3'; }
    else { markStop(); toast('تعذّر تحميل التلاوة'); }
  });
  const wordsOf = (s, ai) => segsFor(s, 'iskan')[ai].map(o => o.text).join('').trim().split(/\s+/);
  const wordStore = (recId, n) => ((state.words[recId] ||= {})[n] ||= {});
  const markedCount = (recId, s) => Object.keys((state.words[recId] || {})[s.n] || {}).filter(k => k < s.ayat.length).length;
  const fmtSec = ms => AR((ms / 1000).toFixed(2)).replace('.', '٫');

  function markLoad(n) {
    const r = recOf();
    if (M.n === n && M.recId === r.id) return Promise.resolve();
    M.n = n; M.recId = r.id; M.fellBack = HOSTED; M.el.src = srcOf(r, n);
    return new Promise(res => M.el.addEventListener('loadedmetadata', res, { once: true }));
  }
  function markStop() { M.el.pause(); cancelAnimationFrame(M.raf); M.mode = 'idle'; }

  function renderMark(n) {
    const s = bySurah(n); if (!s || !RECS.length) return renderHome();
    const r = recOf(), tm = timingOf(s.n), store = wordStore(r.id, s.n);
    markStop();
    if (M.n !== s.n) M.ai = Math.max(0, s.ayat.findIndex((_, i) => !store[i]));
    if (M.ai < 0 || M.ai >= s.ayat.length) M.ai = 0;
    const done = markedCount(r.id, s);
    app.innerHTML = `
      <div class="crumbs">
        <a class="btn small" href="#/surah/${s.n}">→ سورة ${s.name}</a>
        <div class="muted">توقيت الكلمات — ${AR(done)} من ${AR(s.ayat.length)} آيات</div>
      </div>
      <div class="card pad mark-card">
        <h1 style="font-family:'AmiriTitle',serif;color:var(--primary);font-size:28px">تحديد توقيت الكلمات: سورة ${s.name}</h1>
        <p class="muted" style="margin:0 0 12px">استمع للآية واضغط زر «علّم» (أو مفتاح المسافة) <b>لحظةَ بدء كل كلمة</b>. التوقيتات تُحفظ لهذا القارئ وتُستعمل في ميزات قادمة.</p>
        <div class="mark-opts">
          <label>القارئ <select data-m="reciter">${RECS.map(x => `<option value="${x.id}" ${x.id === r.id ? 'selected' : ''}>${x.name}</option>`).join('')}</select></label>
          <div>السرعة <div class="seg">${[.5, .75, 1].map(k => `<button data-mspeed="${k}" class="${(state.settings.markSpeed || .75) === k ? 'on' : ''}">${AR(String(k).replace('.', '٫'))}×</button>`).join('')}</div></div>
        </div>
        <div class="mark-ayat">${s.ayat.map((_, i) => `<button data-mai="${i}" class="${i === M.ai ? 'cur' : ''} ${store[i] ? 'ok' : ''}" title="${store[i] ? 'مُحدَّدة' : 'غير مُحدَّدة'}">${AR(i + 1)}</button>`).join('')}</div>
        <div class="mark-ayah q" id="markWords"></div>
        <div class="mark-status" id="markStatus"></div>
        <div class="mark-ctrls">
          <button class="btn primary" data-m="start">${playIco}ابدأ الآية</button>
          <button class="btn mark-tap" data-m="tap" disabled>علّم الكلمة <kbd>مسافة</kbd></button>
          <button class="btn" data-m="undo" disabled>↶ تراجع</button>
          <button class="btn" data-m="review" ${store[M.ai] ? '' : 'disabled'}>${playIco}راجع التحديد</button>
          <button class="btn" data-m="clear" ${store[M.ai] ? '' : 'disabled'}>حذف توقيت الآية</button>
          <button class="btn" data-m="next">الآية التالية ←</button>
        </div>
      </div>
      <div class="card backup">
        <p>التوقيتات محفوظة في هذا المتصفح، وتدخل في «النسخة الاحتياطية». ويمكن تصديرها وحدها ملفًّا لتُضاف إلى المنصة لاحقًا.</p>
        <button class="btn" data-m="export">تصدير توقيتات ${esc(r.name)}</button>
      </div>`;

    const box = $('#markWords'), stEl = $('#markStatus');
    const btn = k => $(`[data-m="${k}"]`);
    const words = () => wordsOf(s, M.ai);
    const paint = (active = -1) => {
      const w = words(), saved = store[M.ai], marks = M.mode === 'marking' ? M.marks : saved || [];
      box.innerHTML = w.map((x, i) => `<span class="mw ${i < marks.length ? 'done' : ''} ${i === active ? 'now' : ''} ${M.mode === 'marking' && i === M.marks.length ? 'next' : ''}"><span>${esc(x)}</span>${marks[i] != null ? `<small>${fmtSec(marks[i])}</small>` : ''}</span>`).join(' ');
    };
    const status = html => { stEl.innerHTML = html; };
    const ctrls = () => {
      const marking = M.mode === 'marking', busy = M.mode !== 'idle';
      btn('tap').disabled = !marking; btn('undo').disabled = !marking || !M.marks.length;
      btn('review').disabled = busy || !store[M.ai]; btn('clear').disabled = busy || !store[M.ai];
      btn('start').innerHTML = marking ? `■ إيقاف` : `${playIco}${store[M.ai] ? 'أعد تحديد الآية' : 'ابدأ الآية'}`;
      $$('[data-mai]').forEach(b => { const i = +b.dataset.mai; b.classList.toggle('cur', i === M.ai); b.classList.toggle('ok', !!store[i]); });
      $('.crumbs .muted').textContent = `توقيت الكلمات — ${AR(markedCount(r.id, s))} من ${AR(s.ayat.length)} آيات`;
    };
    const idleStatus = () => status(store[M.ai] ? `<b class="okt">✓ الآية ${AR(M.ai + 1)} مُحدَّدة</b> — ${AR(words().length)} كلمات. يمكنك مراجعتها أو إعادة تحديدها.` : `الآية ${AR(M.ai + 1)}: ${AR(words().length)} كلمات. اضغط «ابدأ الآية» ثم علّم بداية كل كلمة.`);
    const playFrom = async (t0) => {
      await markLoad(s.n);
      M.el.currentTime = Math.max(0, t0) / 1000;
      M.el.playbackRate = M.el.defaultPlaybackRate = state.settings.markSpeed || .75;
      await M.el.play().catch(() => {});
    };
    const loop = fn => { cancelAnimationFrame(M.raf); const st = () => { if (fn(M.el.currentTime * 1000) !== false) M.raf = requestAnimationFrame(st); }; M.raf = requestAnimationFrame(st); };

    const start = async () => {
      if (M.mode === 'marking') { markStop(); paint(); ctrls(); return status('أُوقف التحديد ولم يُحفظ شيء لهذه الآية.'); }
      M.mode = 'marking'; M.marks = []; paint(); ctrls();
      status('استمع… واضغط «علّم» عند بداية الكلمة الأولى.');
      await playFrom(tm[M.ai][0] - LEAD);
      loop(t => {
        if (M.mode !== 'marking') return false;
        if (t >= tm[M.ai][1] || M.el.ended) { finish(); return false; }
      });
    };
    const finish = () => {
      const w = words();
      markStop();
      if (M.marks.length === w.length) {
        store[M.ai] = M.marks.slice(); save();
        status(`<b class="okt">✓ حُفظ توقيت ${AR(w.length)} كلمات للآية ${AR(M.ai + 1)}.</b> راجعه أو انتقل للآية التالية.`);
      } else status(`<b class="warn">انتهت الآية وعلّمت ${AR(M.marks.length)} من ${AR(w.length)} كلمات — لم يُحفظ.</b> أعد المحاولة (جرّب سرعة أبطأ).`);
      paint(); ctrls();
    };
    const tap = () => {
      if (M.mode !== 'marking') return;
      const w = words(); if (M.marks.length >= w.length) return;
      const t = Math.round(M.el.currentTime * 1000);
      M.marks.push(Math.max(t, (M.marks[M.marks.length - 1] || 0) + 1));
      paint(); ctrls();
      status(M.marks.length === w.length ? 'علّمت كل الكلمات — تُحفظ عند انتهاء الآية…' : `الكلمة ${AR(M.marks.length + 1)} من ${AR(w.length)}: «${esc(w[M.marks.length])}»`);
    };
    const undo = () => { if (M.mode === 'marking' && M.marks.length) { M.marks.pop(); paint(); ctrls(); } };
    const review = async () => {
      const marks = store[M.ai]; if (!marks) return;
      M.mode = 'review'; ctrls(); status('مراجعة: تُظلَّل كل كلمة لحظة بدايتها. إن لم تطابق التلاوة أعد التحديد.');
      await playFrom(marks[0] - 250);
      loop(t => {
        if (M.mode !== 'review') return false;
        if (t >= tm[M.ai][1] || M.el.ended) { markStop(); paint(); ctrls(); idleStatus(); return false; }
        let k = -1; marks.forEach((m, i) => { if (t >= m) k = i; });
        if (k !== M.lastK) { M.lastK = k; paint(k); }
      });
    };
    const goto = i => { markStop(); M.ai = i; M.lastK = -2; paint(); ctrls(); idleStatus(); };

    btn('start').onclick = start; btn('tap').onclick = tap; btn('undo').onclick = undo; btn('review').onclick = review;
    btn('next').onclick = () => goto((M.ai + 1) % s.ayat.length);
    btn('clear').onclick = () => { if (confirm(`حذف توقيت كلمات الآية ${AR(M.ai + 1)}؟`)) { delete store[M.ai]; save(); goto(M.ai); } };
    $$('[data-mai]').forEach(b => b.onclick = () => goto(+b.dataset.mai));
    $$('[data-mspeed]').forEach(b => b.onclick = () => { state.settings.markSpeed = +b.dataset.mspeed; save(); M.el.playbackRate = state.settings.markSpeed; $$('[data-mspeed]').forEach(x => x.classList.toggle('on', x === b)); });
    btn('reciter').onchange = e => { markStop(); state.settings.reciter = e.target.value; save(); M.n = null; route(); };
    btn('export').onclick = () => {
      const data = { format: 'tarteel-words-v1', note: 'بداية كل كلمة بالمللي ثانية داخل ملف السورة؛ نهاية آخر كلمة = نهاية الآية', reciter: r.id, reciterName: r.name, rewaya: r.rewaya, words: state.words[r.id] || {} };
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }));
      a.download = `توقيت-الكلمات-${r.id}.json`; a.click(); URL.revokeObjectURL(a.href);
    };
    markKeys = e => {
      if (e.target.closest('input, textarea, select')) return;
      if (e.code === 'Space') { e.preventDefault(); M.mode === 'marking' ? tap() : M.mode === 'idle' && start(); }
      else if (e.code === 'Backspace') { e.preventDefault(); undo(); }
      else if (e.code === 'Enter' && M.mode === 'idle') { e.preventDefault(); btn('next').click(); }
    };
    paint(); ctrls(); idleStatus();
  }
  let markKeys = null;
  document.addEventListener('keydown', e => { if (markKeys && location.hash.startsWith('#/mark/')) markKeys(e); });

  /* ───────────── الصفحة الرئيسية ───────────── */
  function renderHome() {
    const done = SURAHS.filter(s => sState(s.n).status === 'done');
    const learned = new Set(); done.forEach(s => focusOf(s).forEach(r => learned.add(r)));
    const openMistakes = Object.values(state.surahs).reduce((n, x) => n + (x.notes || []).filter(t => t.type === 'mistake' && !t.done).length, 0);
    const next = SURAHS.find(s => sState(s.n).status !== 'done') || SURAHS[SURAHS.length - 1];
    const learning = SURAHS.filter(s => sState(s.n).status === 'learning').length, pct = done.length / SURAHS.length;
    // «طريقة اللقاء» في الأعلى أول مرة فقط، ثم تُطوى أسفل الصفحة
    const firstVisit = !state.settings.seenHome;
    const methodHTML = `<div class="method">
        ${[['أقرأ السورة', 'أقرأ على شيخي السورة كاملة.'], ['حكم أو حكمان', 'يشرح لي حكم اللقاء بالألوان والحركة.'], ['أصحّح', 'أسجّل أخطائي في الملاحظات وأعيد.'], ['أنتقل', 'أضع علامة الإتقان وأنتقل للسورة التالية.']]
          .map((m, i) => `<div class="card step"><div class="num">${AR(i + 1)}</div><h3>${m[0]}</h3><p>${m[1]}</p></div>`).join('')}
      </div>`;
    if (firstVisit) { state.settings.seenHome = true; save(); }
    app.innerHTML = `
      <div class="acct-slot" id="acctSlot" data-acct="home"></div>
      <section class="hero">
        <div class="card hero-main">
          <svg class="pattern" viewBox="0 0 64 64"><path d="M32 3l7.7 11.5 13.6-2.6-2.6 13.6L62 33l-11.3 7.6 2.6 13.6-13.6-2.6L32 63l-7.7-11.4-13.6 2.6 2.6-13.6L2 33l11.3-7.5-2.6-13.6 13.6 2.6z"/></svg>
          <h1>رحلة الترتيل</h1>
          <div class="hero-ayah q">وَرَتِّلِ اِ۬لْقُرْءَانَ تَرْتِيلًا</div>
          <p>نقرأ من سورة الناس صعودًا نحو البقرة، برواية قالون عن نافع. في كل سورة نركّز على حكمٍ أو حكمين فقط، نصحّح ثم ننتقل — والألوان في المصحف تزداد كلما تعلّمنا حكمًا جديدًا.</p>
          <a class="btn primary" href="#/surah/${next.n}">${playIco}تابع: سورة ${next.name}</a>
        </div>
        <div class="card stats">
          <div class="ring" role="img" aria-label="أتقنت ${AR(done.length)} من ${AR(SURAHS.length)}">
            <svg viewBox="0 0 120 120"><circle class="rbg" cx="60" cy="60" r="52"/><circle class="rfg" cx="60" cy="60" r="52" style="stroke-dasharray:${(pct * 326.7).toFixed(1)} 326.7"/></svg>
            <div><b>${AR(done.length)}</b><span>من ${AR(SURAHS.length)}</span></div>
          </div>
          <div class="ring-side">
            <h3>${done.length ? 'سور أتقنتها' : 'رحلتك تبدأ الآن'}</h3>
            <p>${done.length === SURAHS.length ? 'أتممت المسار كله — بارك الله فيك.' : learning ? `قيد التعلّم الآن: ${SURAHS.filter(s => sState(s.n).status === 'learning').map(s => 'سورة ' + s.name).join('، ')}` : `الخطوة التالية: سورة ${next.name}`}</p>
            <div class="mini-stats"><span><b>${AR(learned.size)}</b> ${learned.size === 1 ? 'حكم تعلّمته' : 'أحكام تعلّمتها'}</span><a href="#/notes"><b>${AR(openMistakes)}</b> ${openMistakes === 1 ? 'خطأ للتصحيح' : 'أخطاء للتصحيح'}</a></div>
          </div>
        </div>
      </section>
      ${firstVisit ? `<h2 class="section-title">طريقة اللقاء</h2>${methodHTML}` : ''}

      <h2 class="section-title">المسار: من الناس إلى البقرة</h2>
      <div class="journey">
        ${SURAHS.map((s, i) => {
          const st = sState(s.n).status;
          const here = s === next && st !== 'done';
          return `<a class="card jnode ${st}${here ? ' here' : ''}" href="#/surah/${s.n}">
            <div class="jbadge">${STAR}<b>${AR(i + 1)}</b></div>
            <div><h3>سورة ${s.name}${here ? '<small class="here-tag">أنت هنا</small>' : ''}</h3><div class="meta">رقمها ${AR(s.n)} — آياتها ${AR(s.ayat.length)}<span class="jtask" data-jtask="${s.n}"></span></div>
              <div class="chips">${focusOf(s).length ? focusOf(s).map(r => `<span class="chip" style="--c:${RULES[r].color}">${RULES[r].name}</span>`).join('') : '<span class="chip review-chip">مراجعة</span>'}</div></div>
            <span class="status-pill ${st}">${statusName[st]}</span>
          </a>`;
        }).join('')}
        ${window.UPCOMING.map(s => `<div class="card jnode locked"><div class="jbadge">${STAR}<b>…</b></div><div><h3>سورة ${s.name}</h3><div class="meta">قريبًا</div></div></div>`).join('')}
      </div>
      ${firstVisit ? '' : `<details class="method-more"><summary>كيف نستعمل المنصة؟</summary>${methodHTML}</details>`}`;
    if (window.ACCOUNT) window.ACCOUNT.fill();
  }

  /* ───────────── صفحة السورة ───────────── */
  let spot = null, spotIdx = -1, surahTab = 'mushaf';
  const gearIco = '<svg viewBox="0 0 24 24"><path d="M4 7h10M18 7h2M4 17h4M12 17h8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="16" cy="7" r="2.2" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="10" cy="17" r="2.2" fill="none" stroke="currentColor" stroke-width="2"/></svg>';
  const narrow = () => matchMedia('(max-width: 980px)').matches;
  function setSurahTab(t) {
    surahTab = t; const L = $('.surah-layout'); if (L) L.dataset.stab = t;
    $$('.stabs [data-stab]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.stab === t)));
  }
  // إعدادات العرض (ميم الجمع وحجم الخط) في نافذة صغيرة بدل سطر أزرار
  function viewMenu(btn) {
    const pop = $('#popover'), r = btn.getBoundingClientRect(), { wajh } = state.settings;
    pop.innerHTML = `<div class="view-menu">
      <div><span>ميم الجمع</span><div class="seg"><button data-wajh="iskan" class="${wajh === 'iskan' ? 'on' : ''}">إسكان</button><button data-wajh="silah" class="${wajh === 'silah' ? 'on' : ''}">صلة</button></div></div>
      <div><span>حجم الخط</span><div class="seg"><button data-size="-1" title="تصغير الخط">أ−</button><button data-size="1" title="تكبير الخط">أ+</button></div></div></div>`;
    pop.hidden = false; pop.style.width = '250px';
    pop.style.left = Math.max(8, Math.min(innerWidth - 258, r.left)) + 'px'; pop.style.top = r.bottom + 6 + 'px';
    $$('[data-wajh]', pop).forEach(b => b.onclick = () => { state.settings.wajh = b.dataset.wajh; save(); pop.hidden = true; rerender(); });
    $$('[data-size]', pop).forEach(b => b.onclick = () => {
      const cur = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--quran-size'));
      state.settings.size = Math.max(20, Math.min(60, cur + (+b.dataset.size) * 3)); save(); applySettings();
    });
  }
  function renderSurah(n, q) {
    const s = bySurah(n); if (!s) return renderHome();
    const ss = sState(s.n), i = indexOf(s);
    const prev = SURAHS[i - 1], next = SURAHS[i + 1];
    const focus = focusOf(s), review = learnedBefore(s);
    const counts = rulesInSurah(s);
    const { mode, wajh } = state.settings;
    spot = null; spotIdx = -1;
    if (q.tab === 'notes' || q.tab === 'rules') surahTab = q.tab;

    app.innerHTML = `
      <div class="crumbs">
        <div class="muted">اللقاء ${AR(i + 1)} من ${AR(SURAHS.length)}</div>
        <div class="nav-surah">
          <a class="btn small primary" href="#/board/${s.n}" title="سبورة مشتركة لهذه السورة، يرسم عليها المعلّم وتراها معه">${boardIco}السبورة</a>
          <button class="btn small" data-invite title="أرسل هذا الرابط إلى معلّمك مرة واحدة ليفتح السبورات نفسها">رابط الدعوة</button>
          <span class="sep"></span>
          ${prev ? `<a class="btn small" href="#/surah/${prev.n}">→ ${prev.name}</a>` : ''}
          ${next ? `<a class="btn small" href="#/surah/${next.n}">${next.name} ←</a>` : ''}
        </div>
      </div>
      <div class="acct-slot" id="acctSlot" data-acct="surah" data-n="${s.n}"></div>
      <div class="stabs" role="tablist">${[['mushaf', 'المصحف'], ['rules', 'الأحكام'], ['notes', 'ملاحظاتي']].map(([k, l]) => `<button type="button" role="tab" data-stab="${k}" aria-selected="${k === surahTab}">${l}</button>`).join('')}</div>
      <div class="surah-layout" data-stab="${surahTab}">
        <section class="pane-mushaf">
          <div class="card mushaf">
            <div class="toolbar">
              <div class="seg" role="group" aria-label="التلوين">
                ${[['lesson', 'أحكام الدرس', 'الدرس'], ['review', 'مع المراجعة', 'المراجعة'], ['all', 'كل الأحكام', 'الكل'], ['custom', 'مخصّص', 'مخصّص'], ['none', 'بلا ألوان', 'بلا']].map(([k, l, sh]) => `<button data-mode="${k}" class="${mode === k ? 'on' : ''}" aria-label="${l}"${k === 'custom' ? ' aria-haspopup="true" title="اختر الأحكام التي تريد تلوينها"' : ''}><span class="m-long">${l}</span><span class="m-short" aria-hidden="true">${sh}</span></button>`).join('')}
              </div>
              <button class="btn small" data-view title="ميم الجمع وحجم الخط" aria-haspopup="true">${gearIco}العرض</button>
            </div>
            ${playerHTML(s)}
            <div class="surah-frame">
              <div class="medal">${STAR}<span>ترتيبها<b>${AR(s.n)}</b></span></div>
              <h1 class="title">سورة ${s.name}</h1>
              <div class="medal">${STAR}<span>آياتها<b>${AR(s.ayat.length)}</b></span></div>
            </div>
            <div class="basmala q">${window.BASMALA}</div>
            <div class="quran q" id="quran">${quranHTML(s)}</div>
            <div class="stepper" id="stepper" hidden></div>
            <div class="legend">
              ${legendHTML(s)}
            </div>
          </div>
        </section>

        <aside class="side">
          <div class="card lesson-head">
            <h2>${focus.length ? 'أحكام هذا اللقاء' : 'لقاء مراجعة'}</h2>
            ${focus.length ? `<div class="chips" style="display:flex;gap:6px;flex-wrap:wrap">${focus.map(r => `<button class="chip" data-jump="${r}" style="--c:${RULES[r].color}">${RULES[r].name}</button>`).join('')}</div>` : '<p class="muted review-note">لا حكم جديد في هذه السورة: نطبّق ما تعلّمناه، وتظهر أحكامه ملوّنة.</p>'}
            ${s.tip ? `<p class="tip"><b>توجيه:</b> ${qz(s.tip)}</p>` : ''}
            ${s.qalun.length ? `<ul class="qalun-notes">${s.qalun.map(x => `<li>${qz(x)}</li>`).join('')}</ul>` : ''}
            ${review.length ? `<div style="margin-top:12px;font-size:13px" class="muted">للمراجعة مما سبق:</div><div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px">${review.filter(r => counts[r]).map(r => `<button class="chip" data-spot="${r}" data-review style="--c:${RULES[r].color}">${RULES[r].name}</button>`).join('') || '<span class="muted" style="font-size:13px">لا مواضع في هذه السورة</span>'}</div>` : ''}
            <div class="status-row">
              <span class="muted" style="font-size:13px">الحالة:</span>
              ${Object.entries(statusName).map(([k, l]) => `<button class="btn small ${ss.status === k ? 'primary' : ''}" data-status="${k}">${l}</button>`).join('')}
              <button class="btn small" data-edit title="غيّر أحكام هذا اللقاء">تعديل الأحكام</button>
            </div>
            <div id="editor"></div>
          </div>
          ${focus.map(r => ruleCardHTML(r, s)).join('')}
          ${notesCardHTML(s)}
        </aside>
      </div>`;

    bindSurah(s);
    lastAi = -2; bindPlayer(s);
    if (window.ACCOUNT) window.ACCOUNT.fill();
    initVisuals(app);
    if (q.spot && RULES[q.spot]) setSpot(s, q.spot, q.k);
    if (q.tab === 'notes') setTimeout(() => { const t = $('#noteForm textarea'); if (t) { t.scrollIntoView({ block: 'center' }); t.focus(); } }, 100);
  }

  function bindSurah(s) {
    $$('[data-mode]').forEach(b => b.onclick = e => {
      const k = b.dataset.mode;
      if (k === 'custom') {
        e.stopPropagation(); const pop = $('#popover');
        if (state.settings.mode === 'custom') { if (!pop.hidden && $('.custom-menu', pop)) pop.hidden = true; else customMenu(b, s); return; }
        state.settings.mode = 'custom'; save(); rerender(); setTimeout(() => { const nb = $('[data-mode=custom]'); if (nb) customMenu(nb, s); }, 60); return;
      }
      state.settings.mode = k; save(); rerender();
    });
    $('[data-view]').onclick = e => { e.stopPropagation(); const pop = $('#popover'); if (!pop.hidden && $('.view-menu', pop)) pop.hidden = true; else viewMenu(e.currentTarget); };
    $$('.stabs [data-stab]').forEach(b => b.onclick = () => { setSurahTab(b.dataset.stab); window.scrollTo({ top: 0 }); });
    $$('[data-status]').forEach(b => b.onclick = () => { sState(s.n).status = b.dataset.status; save(); rerender(); toast('تم حفظ الحالة'); });
    bindSpots(s);
    $$('[data-jump]').forEach(b => b.onclick = () => { const el = $('#rule-' + b.dataset.jump); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
    $$('[data-goto]').forEach(b => b.onclick = () => setSpot(s, b.dataset.rule, b.dataset.goto));
    $('[data-edit]').onclick = () => toggleEditor(s);
    $('#quran').onclick = e => {
      const t = e.target.closest('.t'); if (!t) return;
      showPopover(t, s);
    };
    $('#quran').oncontextmenu = e => {
      const m = e.target.closest('.amark'); if (!m) return;
      e.preventDefault(); showAyahMenu(s, +m.dataset.a, e.clientX, e.clientY);
    };
    $('[data-invite]').onclick = () => copyText(inviteLink(s.n), 'نُسخ رابط الدعوة — أرسله إلى معلّمك ليفتحه مرة واحدة');
    bindNotes(s);
  }
  function rerender() {
    const sc = window.scrollY; const sideSc = $('.side') ? $('.side').scrollTop : 0;
    route(); window.scrollTo(0, sc); if ($('.side')) $('.side').scrollTop = sideSc;
  }

  function setSpot(s, id, key) {
    const qd = $('#quran'), st = $('#stepper');
    spot = id;
    $$('.legend [data-spot], .lesson-head [data-spot], .rule-card [data-spot]').forEach(b => b.classList.toggle('on', b.dataset.spot === id));
    $$('.t', qd).forEach(t => { t.classList.remove('lit', 'current'); });
    if (!id) { qd.classList.remove('spot'); st.hidden = true; restoreColors(); return; }
    const r = RULES[id];
    const list = $$('.t', qd).filter(t => t.dataset.r.split(' ').includes(id));
    qd.classList.add('spot');
    list.forEach(t => { t.classList.add('lit'); t.style.setProperty('--c', r.color); });
    st.hidden = false; st.style.setProperty('--c', r.color);
    if (!list.length) { st.innerHTML = `<div class="info">لا توجد مواضع لـ«${r.name}» في هذه السورة${state.settings.wajh === 'silah' && ['iks', 'igs', 'izs'].includes(id) ? ' على وجه الصلة' : ''}.</div><button class="btn small" data-close>إغلاق</button>`; $('[data-close]', st).onclick = () => setSpot(s, null); return; }
    spotIdx = key ? Math.max(0, list.findIndex(t => t.dataset.k === key)) : -1;
    const words = segsFor(s, state.settings.wajh);
    const draw = () => {
      list.forEach(t => t.classList.remove('current'));
      let info;
      if (spotIdx < 0) info = `<b style="color:var(--c)">${r.name}</b>: ${countWord(list.length)} في السورة. اضغط «التالي» للتنقل بينها.`;
      else {
        const t = list[spotIdx]; t.classList.add('current');
        const [ai, si] = t.dataset.k.split(':').map(Number);
        info = `الموضع ${AR(spotIdx + 1)} من ${AR(list.length)} — الآية ${AR(ai + 1)}: <span class="w">${esc(words[ai][si].word)}</span>`;
        t.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      st.innerHTML = `<div class="info">${info}</div>
        ${spotIdx >= 0 && RECS.length ? '<button class="btn small" data-listen>' + playIco + 'استمع للآية</button>' : ''}<button class="btn small" data-prev>→ السابق</button><button class="btn small primary" data-next>التالي ←</button><button class="btn small" data-close>إغلاق</button>`;
      const L = $('[data-listen]', st); if (L) L.onclick = () => { const ai = +list[spotIdx].dataset.k.split(':')[0]; playRange(s.n, ai, ai); };
      $('[data-next]', st).onclick = () => { spotIdx = (spotIdx + 1) % list.length; draw(); };
      $('[data-prev]', st).onclick = () => { spotIdx = (spotIdx - 1 + list.length) % list.length; draw(); };
      $('[data-close]', st).onclick = () => setSpot(s, null);
    };
    draw();
    function restoreColors() { qd.innerHTML = quranHTML(s); lastAi = -2; syncPlayer(); }
  }

  function showPopover(t, s) {
    const pop = $('#popover');
    const rules = t.dataset.r.split(' ');
    const focus = focusOf(s), known = [...focus, ...learnedBefore(s)];
    pop.innerHTML = `<div class="rows">${rules.map(id => {
      const r = RULES[id];
      const status = focus.includes(id) ? 'حكم هذا اللقاء' : known.includes(id) ? 'تعلّمته سابقًا' : 'سنتعلّمه لاحقًا';
      return `<div style="--c:${r.color}"><h4>${r.name} <small class="muted" style="font-size:11px;font-weight:600">— ${status}</small></h4><p>${r.short}</p>
        <button class="btn small" data-p-spot="${id}">مواضعه</button> <a class="btn small" href="#/rule/${id}">الشرح الكامل</a></div>`;
    }).join('')}${RECS.length ? `<button class="btn small primary" data-p-listen>${playIco}استمع للآية ${AR(+t.dataset.k.split(':')[0] + 1)}</button>` : ''}</div>`;
    pop.hidden = false;
    const b = t.getBoundingClientRect(), pw = Math.min(300, innerWidth - 24);
    pop.style.width = pw + 'px';
    let left = b.left + b.width / 2 - pw / 2; left = Math.max(12, Math.min(innerWidth - pw - 12, left));
    pop.style.left = left + 'px';
    const ph = pop.offsetHeight;
    pop.style.top = (b.bottom + 8 + ph > innerHeight ? b.top - ph - 8 : b.bottom + 8) + 'px';
    $$('[data-p-spot]', pop).forEach(x => x.onclick = () => { hidePopover(); setSpot(s, x.dataset.pSpot, t.dataset.k); });
    const pl = $('[data-p-listen]', pop); if (pl) pl.onclick = () => { hidePopover(); const ai = +t.dataset.k.split(':')[0]; playRange(s.n, ai, ai); };
  }
  const hidePopover = () => { $('#popover').hidden = true; };
  document.addEventListener('click', e => { if (!e.target.closest('#popover') && !e.target.closest('.quran .t')) hidePopover(); });
  window.addEventListener('scroll', hidePopover, { passive: true });

  /* ───────────── السبورة المشتركة (Excalidraw) ─────────────
   * لكل سورة غرفة رسم حيّة على excalidraw.com (مشفّرة من طرف إلى طرف).
   * الغرفة مشتقّة من «رمز الحلقة» + رقم السورة، فمن يملك الرمز نفسه يفتح الغرف نفسها.
   * يُنشأ الرمز عند أول استعمال، ويُنقل إلى المعلّم عبر «رابط الدعوة» (#/join/الرمز). */
  const BOARD = 'https://excalidraw.com/';
  const SITE = HOSTED ? location.origin + location.pathname : 'https://soukisami.github.io/tarteel/';
  const boardIco = '<svg viewBox="0 0 24 24"><path d="M3 4h18v12H3zM8 20l4-4 4 4" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>';
  const copyIco = '<svg viewBox="0 0 24 24"><path d="M8 8h12v12H8zM4 16V4h12" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>';
  const hex = b => b.toString(16).padStart(2, '0');
  function boardCode() {
    if (!state.settings.boardCode) { state.settings.boardCode = [...crypto.getRandomValues(new Uint8Array(12))].map(hex).join(''); save(); }
    return state.settings.boardCode;
  }
  const inviteLink = n => `${SITE}#/join/${boardCode()}${n ? '/' + n : ''}`;
  async function sha(str) { return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str))); }
  async function boardUrl(n) {
    const c = boardCode();
    const room = [...(await sha(`tarteel-room|${c}|${n}`)).slice(0, 10)].map(hex).join('');
    const key = btoa(String.fromCharCode(...(await sha(`tarteel-key|${c}|${n}`)).slice(0, 16))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    return `${BOARD}#room=${room},${key}`;
  }
  // نافذة مسمّاة لكل سورة: فتحها مرة أخرى يعيد إظهار التبويب نفسه بدل فتح تبويب جديد
  async function openBoard(n) {
    if (!crypto.subtle) { toast('السبورة تحتاج اتصالًا آمنًا (https)'); return null; }
    const w = window.open(await boardUrl(n), 'tarteel-board-' + n);
    if (!w) toast('منع المتصفح فتح السبورة — اسمح بالنوافذ المنبثقة لهذا الموقع', 4000);
    return w;
  }
  // رابط الدعوة: #/join/الرمز[/رقم السورة] ← نافذة ترحيب تطلب الاسم ثم تفتح السبورة مباشرة
  async function joinBoard(code, n) {
    const s = bySurah(n);
    renderHome();
    if (!/^[0-9a-f]{24}$/.test(code || '')) { location.replace('#/'); toast('رابط الدعوة غير صحيح', 3000); return; }
    const old = state.settings.boardCode, other = old && old !== code;
    const f = await dialogBox({
      title: 'أهلًا بك في الحلقة',
      body: `<p>دُعيت إلى السبورات المشتركة${s ? ` — <b>سورة ${esc(s.name)}</b>` : ''}. ما ترسمه أو تسجّله يظهر للطرف الآخر مباشرة.</p>
        ${nameField()}
        ${other ? '<p class="dlg-warn">على هذا الجهاز سبورات من حلقة أخرى؛ بالانضمام ستنتقل إلى سبورات هذا الرابط.</p>' : ''}`,
      ok: s ? 'ادخل إلى السبورة' : 'انضم', cancel: other ? 'إلغاء' : null,
    });
    if (!f) { if (location.hash.startsWith('#/join')) location.replace('#/'); return; }
    state.settings.boardCode = code; state.settings.name = (f.get('name') || '').trim().slice(0, 24); state.settings.bdWelcomed = true; save();
    location.replace(s ? '#/board/' + s.n : '#/');
    toast(state.settings.name ? `أهلًا ${state.settings.name} — أصبحت السبورات مشتركة بينكما` : 'تم الانضمام: أصبحت السبورات مشتركة بينكما', 3500);
  }
  const nameField = (v = state.settings.name || '') => `<label class="dlg-field">اسمك (يظهر للطرف الآخر)
      <input name="name" value="${esc(v)}" maxlength="24" placeholder="مثلًا: الشيخ أحمد، أو يوسف" autocomplete="name"></label>
      <div class="dlg-chips">${['المعلّم', 'الطالب'].map(x => `<button type="button" class="chip" data-fill="${x}">${x}</button>`).join('')}</div>`;

  // نافذة حوار موحّدة (بدل prompt/confirm)؛ تعيد FormData عند التأكيد وnull عند الإلغاء
  function dialogBox({ title, body, ok = 'حسنًا', cancel = 'إلغاء', danger = false, onOpen, wide = false }) {
    return new Promise(res => {
      const d = document.createElement('dialog'); d.className = 'dlg' + (wide ? ' wide' : '');
      d.innerHTML = `<form method="dialog"><h2>${title}</h2>${body}<div class="dlg-actions">
        ${ok ? `<button value="ok" class="btn ${danger ? 'danger' : 'primary'}">${ok}</button>` : ''}${cancel ? `<button value="cancel" class="btn" formnovalidate>${cancel}</button>` : ''}</div></form>`;
      document.body.append(d);
      $$('[data-fill]', d).forEach(b => b.onclick = () => { const i = $('input[name=name]', d); i.value = b.dataset.fill; i.focus(); });
      d.addEventListener('cancel', e => { if (!cancel) e.preventDefault(); });
      d.addEventListener('close', () => { const v = d.returnValue === 'ok' ? new FormData($('form', d)) : null; d.remove(); res(v); });
      d.showModal();
      if (onOpen) onOpen(d);
      const i = $('input', d); if (i) { i.focus(); i.select(); }
    });
  }

  // رسم الآية صورةً بألوان العرض الحالي: HTML داخل SVG ← لوحة رسم ← PNG
  let fontP = null;
  function quranFont() {
    return fontP ||= new Promise((ok, no) => {
      if (window.QURAN_FONT_B64) return ok(window.QURAN_FONT_B64);
      const sc = document.createElement('script'); sc.src = 'js/font-quran.js';
      sc.onload = () => ok(window.QURAN_FONT_B64); sc.onerror = () => { fontP = null; no(new Error('font')); };
      document.head.append(sc);
    });
  }
  const IMG_CSS = `.card{display:inline-block;box-sizing:border-box;max-width:960px;padding:18px 30px 22px;background:#fffdf7;border:3px solid #d9b45a;border-radius:22px;
    direction:rtl;text-align:center;color:#1f2937;font-family:'QImg','AmiriQuran',serif}
    .txt{font-size:44px;line-height:2.1}.cap{font-size:22px;color:#8a6d1f;line-height:1.6}`;
  function ayahCardHTML(s, ai, mode = state.settings.mode, wajh = state.settings.wajh) {
    const vis = visibleRules(s, mode);
    const body = segsFor(s, wajh)[ai].map(o => {
      const sh = shownRules(o, vis, wajh);
      return sh.length ? `<span style="color:${RULES[sh[0]].color}">${esc(o.text)}</span>` : esc(o.text);
    }).join('');
    return `<div class="card"><div class="cap">سورة ${esc(s.name)} — الآية ${AR(ai + 1)}</div><div class="txt">${body} \uFD3F${AR(ai + 1)}\uFD3E</div></div>`;
  }
  // القياس في الصفحة نفسها (بالخط نفسه) لمعرفة أبعاد البطاقة
  function measureCard(html) {
    const probe = document.createElement('div');
    probe.style.cssText = 'position:fixed;left:-9999px;top:0;visibility:hidden';
    probe.innerHTML = `<style>${IMG_CSS.replace(/\.(card|txt|cap)/g, '.probe-$1')}</style>` + html.replace(/class="(card|txt|cap)"/g, 'class="probe-$1"');
    document.body.append(probe);
    const box = probe.lastElementChild.getBoundingClientRect(); probe.remove();
    return { w: Math.ceil(box.width) + 2, h: Math.ceil(box.height) + 2 };
  }
  async function ayahPNG(s, ai) {
    const font = await quranFont();
    const html = ayahCardHTML(s, ai);
    await document.fonts.ready;
    const { w, h } = measureCard(html);
    const sc = 2;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w * sc}" height="${h * sc}" viewBox="0 0 ${w} ${h}"><foreignObject width="${w}" height="${h}">` +
      `<div xmlns="http://www.w3.org/1999/xhtml"><style>@font-face{font-family:'QImg';src:url(data:font/woff2;base64,${font}) format('woff2')}${IMG_CSS}</style>${html}</div></foreignObject></svg>`;
    const img = new Image(); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    await img.decode();
    const cv = document.createElement('canvas'); cv.width = w * sc; cv.height = h * sc;
    cv.getContext('2d').drawImage(img, 0, 0);
    return new Promise((ok, no) => cv.toBlob(b => b ? ok(b) : no(new Error('png')), 'image/png'));
  }
  async function copyAyahImage(s, ai) {
    const png = ayahPNG(s, ai);
    try {
      // يُستدعى write فورًا (داخل نقرة المستخدم) مع وعد بالصورة — شرط Safari
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
    } catch (e) {
      // لا حافظة صور: نحفظ الصورة ملفًّا ليسحبها إلى السبورة
      try {
        const a = document.createElement('a'); a.href = URL.createObjectURL(await png);
        a.download = `سورة-${s.name}-الآية-${ai + 1}.png`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
        toast('حُفظت صورة الآية — اسحبها إلى السبورة', 4000);
      } catch (e2) { toast('تعذّر تجهيز صورة الآية'); }
      return;
    }
    toast('نُسخت صورة الآية — الصقها بـ Ctrl+V حيث تريد', 4000);
  }
  async function copyText(t, msg) {
    try { await navigator.clipboard.writeText(t); toast(msg, 3500); }
    catch (e) { prompt('انسخ:', t); }
  }
  function showAyahMenu(s, ai, x, y) {
    const pop = $('#popover');
    pop.innerHTML = `<div class="menu" role="menu"><div class="menu-h">الآية ${AR(ai + 1)}</div>
      <button role="menuitem" data-act="board">${boardIco}<span>أضف إلى السبورة<small>بألوان العرض الحالي</small></span></button>
      <button role="menuitem" data-act="image">${copyIco}<span>انسخ صورة الآية<small>للصقها في Excalidraw أو غيره</small></span></button>
      ${RECS.length ? `<button role="menuitem" data-act="listen">${playIco}<span>استمع للآية</span></button>` : ''}
      <button role="menuitem" data-act="copy">${copyIco}<span>انسخ نص الآية</span></button></div>`;
    pop.hidden = false;
    const pw = 240; pop.style.width = pw + 'px';
    const ph = pop.offsetHeight;
    pop.style.left = Math.max(8, Math.min(innerWidth - pw - 8, x - pw)) + 'px';
    pop.style.top = Math.max(8, Math.min(innerHeight - ph - 8, y)) + 'px';
    const act = { board: () => { window.BOARD.queueAyah(s.n, ai); location.hash = '#/board/' + s.n; }, image: () => copyAyahImage(s, ai), listen: () => playRange(s.n, ai, ai),
      copy: () => copyText(segsFor(s, state.settings.wajh)[ai].map(o => o.text).join('') + ` \uFD3F${AR(ai + 1)}\uFD3E [${s.name}]`, 'نُسخ نص الآية') };
    $$('[data-act]', pop).forEach(b => b.onclick = () => { hidePopover(); act[b.dataset.act](); });
    $('[data-act]', pop).focus();
  }
  document.addEventListener('contextmenu', e => { if (!e.target.closest('.quran .amark')) hidePopover(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') hidePopover(); });

  function toggleEditor(s) {
    const box = $('#editor');
    if (box.innerHTML) { box.innerHTML = ''; return; }
    const cur = focusOf(s);
    box.innerHTML = `<div class="editor">
      <div style="font-size:13px" class="muted">اختر الأحكام التي شرحها الشيخ في هذا اللقاء (يُفضّل حكم أو حكمان):</div>
      ${GROUPS.map(g => `<div><b style="font-size:13px">${g.name}</b><div class="grid">${RULE_IDS.filter(id => RULES[id].group === g.id).map(id => `<label><input type="checkbox" value="${id}" ${cur.includes(id) ? 'checked' : ''}><span class="chip" style="--c:${RULES[id].color}">${RULES[id].name}</span></label>`).join('')}</div></div>`).join('')}
      <div class="row" style="display:flex;gap:6px;margin-top:6px"><button class="btn small primary" data-save>حفظ</button><button class="btn small" data-reset>الافتراضي</button></div>
    </div>`;
    $('[data-save]', box).onclick = () => {
      const v = $$('input:checked', box).map(i => i.value);
      if (!v.length) return toast('اختر حكمًا واحدًا على الأقل');
      sState(s.n).focus = v; save(); rerender(); toast('تم تعديل أحكام اللقاء');
    };
    $('[data-reset]', box).onclick = () => { delete sState(s.n).focus; save(); rerender(); toast('أعيدت الأحكام الافتراضية'); };
  }

  /* ───────────── الملاحظات ───────────── */
  const NOTE_TYPES = { 'note-t': 'ملاحظة', mistake: 'خطأ أصحّحه', question: 'سؤال للشيخ' };
  const fmtDate = ts => new Date(ts).toLocaleDateString('ar-EG', { weekday: 'long', day: 'numeric', month: 'long' });
  function noteHTML(nt, n, showSurah) {
    const r = nt.rule && RULES[nt.rule];
    return `<div class="note ${nt.type} ${nt.done ? 'fixed' : ''}" data-id="${nt.id}" data-n="${n}">
      <div class="nmeta"><span class="type-badge ${nt.type}">${NOTE_TYPES[nt.type]}</span>${r ? `<span class="chip" style="--c:${r.color};font-size:11px">${r.name}</span>` : ''}${showSurah ? `<a href="#/surah/${n}" class="chip" style="--c:var(--primary);font-size:11px">سورة ${bySurah(n).name}</a>` : ''}<span>${fmtDate(nt.at)}</span></div>
      <div class="ntext">${esc(nt.text)}</div>
      <div class="nreply" data-reply="${nt.id}"></div>
      <div class="nact">${nt.type !== 'note-t' ? `<button data-toggle>${nt.done ? 'إلغاء' : nt.type === 'mistake' ? '✓ صحّحته' : '✓ أُجيب'}</button>` : ''}<button data-del>حذف</button>
        ${window.ACCOUNT && window.ACCOUNT.canShare() ? `<button data-share class="${nt.shared ? 'on' : ''}" title="${nt.shared ? 'يراها معلّمك ويمكنه الرد — اضغط لإيقاف المشاركة' : 'لا يراها أحد غيرك — اضغط ليراها معلّمك'}">${nt.shared ? '✓ يراها ' + esc(window.ACCOUNT.teacherName() || 'معلّمك') : 'شاركها مع معلّمي'}</button>` : ''}</div>
    </div>`;
  }
  function notesCardHTML(s) {
    const notes = sState(s.n).notes;
    return `<div class="card notes-card" id="notes">
      <h3>ملاحظات اللقاء <span class="muted" style="font-size:13px;font-weight:500">(${AR(notes.length)})</span></h3>
      <form class="note-form" id="noteForm">
        <textarea name="text" placeholder="اكتب ملاحظة، أو خطأً وقعت فيه، أو سؤالًا للشيخ…" required></textarea>
        <div class="row">
          <select name="type">${Object.entries(NOTE_TYPES).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select>
          <select name="rule"><option value="">بدون حكم</option>${focusOf(s).concat(RULE_IDS.filter(x => !focusOf(s).includes(x))).map(id => `<option value="${id}">${RULES[id].name}</option>`).join('')}</select>
          <button class="btn primary small" type="submit">إضافة</button>
        </div>
      </form>
      <div class="note-list">${notes.length ? notes.slice().reverse().map(nt => noteHTML(nt, s.n)).join('') : '<div class="empty">لا ملاحظات بعد. سجّل ما يقوله شيخك هنا.</div>'}</div>
    </div>`;
  }
  function bindNotes(s) {
    const f = $('#noteForm'); if (!f) return;
    f.onsubmit = e => {
      e.preventDefault();
      const text = f.text.value.trim(); if (!text) return;
      sState(s.n).notes.push({ id: Date.now().toString(36), text, type: f.type.value, rule: f.rule.value || null, at: Date.now(), done: false });
      save(); rerender(); toast('أُضيفت الملاحظة');
    };
    f.text.onkeydown = e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) f.requestSubmit(); };
    bindNoteActions(app);
  }
  function bindNoteActions(root) {
    $$('.note', root).forEach(el => {
      const list = sState(+el.dataset.n).notes, nt = list.find(x => x.id === el.dataset.id);
      const t = $('[data-toggle]', el), d = $('[data-del]', el);
      const n = +el.dataset.n, A = window.ACCOUNT, sh = $('[data-share]', el);
      if (t) t.onclick = () => { nt.done = !nt.done; save(); rerender(); if (nt.shared && A) A.shareNote(n, nt, true); };
      d.onclick = () => { if (confirm('حذف هذه الملاحظة؟')) { list.splice(list.indexOf(nt), 1); save(); rerender(); if (nt.shared && A) A.shareNote(n, nt, false); } };
      if (sh) sh.onclick = async () => { sh.disabled = true; const on = !nt.shared;
        if (await A.shareNote(n, nt, on)) { nt.shared = on; save(); rerender(); toast(on ? 'يرى معلّمك هذه الملاحظة الآن' : 'أُوقفت المشاركة'); } else sh.disabled = false; };
    });
  }

  /* ───────────── صفحة الأحكام ───────────── */
  // بحث يتجاهل التشكيل وصور الألف والتاء المربوطة
  const norm = t => String(t || '').replace(/[\u064B-\u0655\u0670\u0640\u06D6-\u06ED\u08F0-\u08F2]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').toLowerCase();
  const ruleLevel = id => { const t = firstTaught(id); return !t ? 'later' : sState(t.n).status === 'done' ? 'done' : sState(t.n).status === 'learning' ? 'learning' : 'new'; };
  let ruleQuery = '';
  function renderRules() {
    const taught = RULE_IDS.filter(id => firstTaught(id)), learned = taught.filter(id => ruleLevel(id) === 'done');
    app.innerHTML = `<div class="rules-head"><div><h1 style="font-family:'AmiriTitle',serif;color:var(--primary);margin:0">مكتبة الأحكام</h1>
        <p class="muted" style="margin:4px 0 0">كل الأحكام التي سنمرّ بها في رحلتنا. الأحكام التي لم يأتِ دورها بعد تبقى هنا حتى نصل إليها.</p></div>
        <div class="rules-progress"><b>${AR(learned.length)}</b><span>من ${AR(taught.length)} ${taught.length > 10 ? 'حكمًا' : 'أحكام'} — ${learned.length === 1 ? 'تعلّمته' : 'تعلّمتها'}</span><i style="--p:${taught.length ? learned.length / taught.length : 0}"></i></div></div>
      <label class="rule-search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg><input type="search" id="ruleQ" placeholder="ابحث عن حكم، مثلًا: إخفاء" value="${esc(ruleQuery)}" autocomplete="off"></label>
      <div id="rulesList"></div>`;
    const draw = () => {
      const q = norm(ruleQuery.trim());
      const html = GROUPS.map(g => {
        const ids = RULE_IDS.filter(id => RULES[id].group === g.id && (!q || norm(RULES[id].name + ' ' + RULES[id].short + ' ' + g.name).includes(q)));
        if (!ids.length) return '';
        return `<h2 class="section-title">${g.name}</h2><div class="rules-grid">${ids.map(id => {
          const r = RULES[id], t = firstTaught(id), lv = ruleLevel(id);
          return `<a class="card rule-tile lv-${lv}" href="#/rule/${id}" style="--c:${r.color}"><h3>${r.name}${lv === 'done' ? '<span class="lv-badge">✓ تعلّمته</span>' : lv === 'learning' ? '<span class="lv-badge l">قيد التعلّم</span>' : ''}</h3><p>${r.short}</p>
            <div class="where">${t ? `يُدرَّس في: <b>سورة ${t.name}</b>` : 'لاحقًا في الرحلة'}</div></a>`;
        }).join('')}</div>`;
      }).join('');
      $('#rulesList').innerHTML = html || `<div class="card pad empty">لا حكم يطابق «${esc(ruleQuery)}».</div>`;
    };
    $('#ruleQ').oninput = e => { ruleQuery = e.target.value; draw(); };
    draw();
  }
  function renderRule(id) {
    const r = RULES[id]; if (!r) return renderRules();
    const t = firstTaught(id);
    const all = SURAHS.map(s => ({ s, ex: examplesIn(s, id) })).filter(x => x.ex.length);
    app.innerHTML = `<div class="crumbs"><a class="btn small" href="#/rules">→ كل الأحكام</a>${t ? `<a class="btn small primary" href="#/surah/${t.n}">درسه في سورة ${t.name}</a>` : ''}</div>
      <div class="rule-detail">
        <div>${ruleCardHTML(id, null)}</div>
        <div class="rule-col"><div class="card pad" style="--c:${r.color}">
          <h2 style="color:var(--c)">أمثلة من السور</h2>
          ${all.length ? all.map(({ s, ex }) => `<div style="margin-top:12px"><b>سورة ${s.name}</b><div class="examples">${ex.map(e => `<a class="btn" style="font-family:'AmiriQuran',serif;font-size:20px;padding:0 12px" href="#/surah/${s.n}?spot=${id}&k=${e.k}">${e.word}</a>`).join('')}</div></div>`).join('')
            : '<p class="muted">لا أمثلة في السور الموجودة حاليًا.</p>'}
        </div>
        ${all.length ? `<div class="card pad quiz" id="quiz" style="--c:${r.color}"></div>` : ''}</div>
      </div>`;
    $$('.rule-card [data-spot]').forEach(b => b.remove());
    initVisuals(app);
    const qz = $('#quiz'); if (qz) quiz(id, qz);
  }
  // «تدرّب»: أي هذه الكلمات فيها الحكم؟ (من السور الموجودة)
  function quizQuestions(id) {
    const yes = [], other = [], plain = [], seen = new Set();
    SURAHS.forEach(s => segsFor(s, state.settings.wajh).forEach(ayah => ayah.forEach(o => {
      const w = (o.word || '').trim(); if (!w || seen.has(w)) return; seen.add(w);
      (o.rules.includes(id) ? yes : o.rules.length ? other : plain).push({ w, s, rules: o.rules });
    })));
    const shuf = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
    if (!yes.length || other.length + plain.length < 3) return [];
    return shuf(yes).slice(0, 5).map(c => {
      const o2 = shuf(other), wrong = o2.slice(0, 2).concat(shuf(plain), o2.slice(2)).slice(0, 3);
      return { right: c, opts: shuf([c, ...wrong]) };
    });
  }
  function quiz(id, box) {
    const r = RULES[id];
    let qs = [], i = 0, score = 0;
    const start = () => { qs = quizQuestions(id); i = 0; score = 0; step(); };
    const intro = () => { box.innerHTML = `<h2 style="color:var(--c)">تدرّب</h2><p class="muted">${AR(5)} أسئلة قصيرة: أي الكلمات فيها «${r.name}»؟</p><button class="btn primary" data-qstart>ابدأ التدريب</button>`; $('[data-qstart]', box).onclick = start; };
    const step = () => {
      if (!qs.length) { box.innerHTML = `<h2 style="color:var(--c)">تدرّب</h2><p class="muted">لا أمثلة كافية لهذا الحكم في السور الموجودة بعد.</p>`; return; }
      if (i >= qs.length) {
        box.innerHTML = `<h2 style="color:var(--c)">تدرّب</h2><div class="quiz-end"><b>${AR(score)} من ${AR(qs.length)}</b><p>${score === qs.length ? 'ممتاز — أتقنت تمييز هذا الحكم.' : score >= qs.length - 1 ? 'أحسنت، راجع ما فاتك.' : 'راجع الأمثلة أعلاه ثم أعد المحاولة.'}</p></div><button class="btn primary" data-qstart>مرة أخرى</button>`;
        $('[data-qstart]', box).onclick = start; return;
      }
      const q = qs[i];
      box.innerHTML = `<div class="quiz-top"><h2 style="color:var(--c);margin:0">تدرّب</h2><span class="muted">السؤال ${AR(i + 1)} من ${AR(qs.length)}</span></div>
        <p>أي هذه الكلمات فيها <b style="color:var(--c)">${r.name}</b>؟</p>
        <div class="quiz-opts">${q.opts.map((o, k) => `<button class="quiz-opt q" data-k="${k}">${o.w}<small>سورة ${o.s.name}</small></button>`).join('')}</div>
        <div class="quiz-fb" hidden></div>`;
      $$('.quiz-opt', box).forEach(b => b.onclick = () => {
        const pick = q.opts[+b.dataset.k], ok = pick === q.right; if (ok) score++;
        $$('.quiz-opt', box).forEach(x => { x.disabled = true; const o = q.opts[+x.dataset.k]; if (o === q.right) x.classList.add('right'); else if (x === b) x.classList.add('wrong'); });
        const fb = $('.quiz-fb', box); fb.hidden = false;
        fb.innerHTML = `<span>${ok ? 'أحسنت ✓' : `الصواب: «<span class="q">${q.right.w}</span>»`}${!ok && pick.rules.length ? ` — وفي «<span class="q">${pick.w}</span>»: ${pick.rules.map(x => RULES[x] ? RULES[x].name : '').filter(Boolean).join('، ')}` : ''}</span><button class="btn small primary" data-qnext>${i + 1 < qs.length ? 'التالي' : 'النتيجة'}</button>`;
        $('[data-qnext]', box).onclick = () => { i++; step(); };
      });
    };
    intro();
  }

  /* ───────────── صفحة الملاحظات ───────────── */
  let noteFilter = 'all', noteSurah = '', noteQuery = '';
  function renderNotes() {
    const total = SURAHS.reduce((k, s) => k + sState(s.n).notes.length, 0);
    const next = SURAHS.find(s => sState(s.n).status !== 'done') || SURAHS[0];
    if (!total) {
      app.innerHTML = `<h1 style="font-family:'AmiriTitle',serif;color:var(--primary)">دفتر الملاحظات</h1>
        <div class="card notes-empty"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 12h7M9 16h5"/></svg>
          <h2>دفترك فارغ</h2><p>اكتب في صفحة كل سورة ما يقوله شيخك: <b>خطأ</b> وقعت فيه لتصحّحه، أو <b>سؤالًا</b> تريد أن تسأله، أو <b>ملاحظة</b> تريد تذكّرها. تجتمع كلها هنا.</p>
          <a class="btn primary" href="#/surah/${next.n}?tab=notes">اكتب أول ملاحظة في سورة ${next.name}</a></div>`;
      return;
    }
    const q = norm(noteQuery.trim());
    const groups = SURAHS.filter(s => !noteSurah || String(s.n) === noteSurah).map(s => ({ s, notes: sState(s.n).notes.filter(nt =>
      (noteFilter === 'all' || (noteFilter === 'open' ? (nt.type !== 'note-t' && !nt.done) : nt.type === noteFilter)) && (!q || norm(nt.text + ' ' + (nt.rule && RULES[nt.rule] ? RULES[nt.rule].name : '')).includes(q))) })).filter(g => g.notes.length);
    const withNotes = SURAHS.filter(s => sState(s.n).notes.length);
    app.innerHTML = `<h1 style="font-family:'AmiriTitle',serif;color:var(--primary)">دفتر الملاحظات</h1>
      <div class="notes-tools"><label class="rule-search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg><input type="search" id="noteQ" placeholder="ابحث في ملاحظاتك" value="${esc(noteQuery)}" autocomplete="off"></label>
        <select id="noteS" aria-label="السورة"><option value="">كل السور</option>${withNotes.map(s => `<option value="${s.n}" ${String(s.n) === noteSurah ? 'selected' : ''}>سورة ${s.name} (${AR(sState(s.n).notes.length)})</option>`).join('')}</select></div>
      <div class="filters">${[['all', 'الكل'], ['open', 'لم تُحلّ بعد'], ['mistake', 'الأخطاء'], ['question', 'الأسئلة'], ['note-t', 'الملاحظات']].map(([k, l]) => `<button class="btn small ${noteFilter === k ? 'primary' : ''}" data-f="${k}">${l}</button>`).join('')}</div>
      <div id="notesList">${groups.length ? groups.map(({ s, notes }) => `<div class="notes-group"><h3><a href="#/surah/${s.n}">سورة ${s.name}</a></h3><div class="note-list">${notes.slice().reverse().map(nt => noteHTML(nt, s.n)).join('')}</div></div>`).join('')
        : '<div class="card pad empty">لا ملاحظات تطابق هذا البحث.</div>'}</div>
      <div class="card backup">
        <p>الملاحظات والتقدّم محفوظة في هذا المتصفح، إلا ما تختار مشاركته مع معلّمك فتُحفظ نسخته في حسابك. احفظ نسخة احتياطية لتنقلها إلى جهاز آخر؛ وفيها رمز حلقتك فلا ترسلها إلا لمن تثق به. <a href="#/sources?s=data">ما يُحفظ وأين</a></p>
        <button class="btn" data-export>تصدير نسخة احتياطية</button>
        <label class="btn" style="cursor:pointer">استيراد نسخة<input type="file" accept="application/json,.json" hidden data-import></label>
      </div>`;
    $$('[data-f]').forEach(b => b.onclick = () => { noteFilter = b.dataset.f; renderNotes(); });
    $('#noteS').onchange = e => { noteSurah = e.target.value; renderNotes(); };
    let qt; $('#noteQ').oninput = e => { noteQuery = e.target.value; clearTimeout(qt); qt = setTimeout(() => { const pos = e.target.selectionStart; renderNotes(); const i = $('#noteQ'); i.focus(); i.setSelectionRange(pos, pos); }, 200); };
    bindNoteActions(app);
    $('[data-export]').onclick = () => {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
      a.download = `ترتيل-نسخة-${new Date().toISOString().slice(0, 10)}.json`; a.click(); URL.revokeObjectURL(a.href);
    };
    $('[data-import]').onchange = e => {
      const file = e.target.files[0]; if (!file) return;
      file.text().then(txt => {
        const s = JSON.parse(txt); if (!s.surahs) throw 0;
        if (!confirm('سيُستبدل التقدّم والملاحظات الحالية بالنسخة المستوردة. متابعة؟')) return;
        state = { ...defaults(), ...s, settings: { ...defaults().settings, ...(s.settings || {}) } }; save(); applySettings(); route(); toast('تم الاستيراد');
      }).catch(() => toast('الملف غير صالح'));
    };
  }

  /* ───────────── المصادر والخصوصية (#/sources) ─────────────
   * التفاصيل الكاملة للتدقيق في docs/audit/ */
  function renderSources() {
    const L = (u, t) => `<a href="${u}" target="_blank" rel="noopener">${t}</a>`;
    const sec = (id, title, body) => `<section class="card pad src-sec" id="src-${id}"><h2>${title}</h2>${body}</section>`;
    const gen = SURAHS.filter(s => s.n <= 104).length;
    app.innerHTML = `<div class="sources">
      <h1 style="font-family:'AmiriTitle',serif;color:var(--primary)">المصادر والخصوصية</h1>
      <p class="src-lead">من أين جاء كل ما في «ترتيل»، ولماذا نثق به، وما الذي يُحفظ وأين.</p>
      <nav class="src-toc">${[['text', 'النص القرآني'], ['rules', 'أحكام التجويد'], ['qalun', 'فروق قالون'], ['audio', 'التلاوة'], ['font', 'الخط'], ['data', 'ما يُحفظ وأين'], ['tools', 'الأدوات']].map(([k, t]) => `<a class="chip" href="#/sources?s=${k}">${t}</a>`).join('')}</nav>
      ${sec('text', 'النص القرآني', `
        <p>المرجع: نص <b>مصحف المدينة النبوية برواية قالون عن نافع</b> الذي يصدره <b>مجمع الملك فهد لطباعة المصحف الشريف</b> (${L('https://qurancomplex.gov.sa/techquran/dev/', 'صفحة المطوّرين في المجمع')})، وهو مراجَع من لجنة علمية ومطابق للمصحف المطبوع.</p>
        <ul>
          <li>السور العشر الأولى (من الناس إلى الفيل) كتبناها بأيدينا لنلوّن أحكامها، ثم قابلناها بنص المجمع حرفًا حرفًا وحركةً حركة، وصحّحنا ما وجدناه.</li>
          <li>بقية جزء عمّ (${AR(gen)} سورة، من الهمزة إلى النبأ) مأخوذة آليًّا من ملف المجمع نفسه، بعد التحقق من بصمته. لم نغيّر فيها إلا طريقة ترميز الحروف لتناسب خطّنا، أما الحروف والحركات فكما هي.</li>
          <li>ترقيم الآيات على <b>العدّ المدني الأخير</b> كما في مصحف قالون، فسورة قريش خمس آيات، والماعون ست آيات.</li>
        </ul>
        <p class="src-note">شكل الكتابة هنا هو ضبط مصحف قالون (الطبعة التونسية)، وقد قابلنا به جزء عمّ كله كلمةً كلمة. فالنقطة على ألف الوصل تدلّك على حركة البدء بها (فوقها فتحة، وتحتها كسرة)، والجرّة الصغيرة بجانبها هي حركة آخر الكلمة التي قبلها. والنقطة الكبيرة مكان الهمزة علامة التسهيل. ولا توضع علامة المد على المنفصل لأن القصر جائز فيه. وعلامات الوقف لم نضعها هنا، فخذها من مصحفك.</p>`)}
      ${sec('rules', 'أحكام التجويد', `
        <p>شرح الأحكام مأخوذ من المتون التي يتعلّم منها طلاب التجويد منذ قرون:</p>
        <ul>
          <li><b>تحفة الأطفال</b> للشيخ سليمان الجمزوري: أحكام النون الساكنة والتنوين، والميم الساكنة، واللام، والمدود.</li>
          <li><b>المقدمة الجزرية</b> للإمام ابن الجزري: الغنة والقلقلة والإخفاء الشفوي.</li>
        </ul>
        <p>بسّطنا العبارة لتناسب البداية، وأشرنا في «لاحقًا» إلى ما سنتوسّع فيه. تلوين السور العشر الأولى يدوي، وتلوين بقية الجزء آلي بقواعد كتبناها، قابلنا نتائجها بالتلوين اليدوي فتطابقا.</p>`)}
      ${sec('qalun', 'فروق رواية قالون', `
        <p>ما تقرؤه في «خاص برواية قالون» وفي ملاحظات كل سورة دليله من:</p>
        <ul>
          <li><b>الشاطبية</b> (حرز الأماني ووجه التهاني) للإمام الشاطبي، وهي المتن الذي يتلقّى منه أكثر القرّاء اليوم رواية قالون (${L('https://github.com/OpenITI/0600AH/tree/master/data/0590IbnFirruhShatibi', 'النص في مشروع OpenITI')}).</li>
          <li><b>النشر في القراءات العشر</b> للإمام ابن الجزري، في مقادير المدود.</li>
        </ul>
        <p>ومواضع الخلاف بين قالون وحفص في كل سورة استخرجناها بمقارنة نصَّي المجمع للروايتين كلمةً كلمة، ثم كتبنا لكل موضع ملاحظة. ومن أمثلتها: لقالون في <b>ميم الجمع</b> وجهان (الإسكان والصلة)، وفي <b>المنفصل</b> القصر والتوسط، و<b>التسهيل</b> في مثل «<span class="qz">أَرَا۬يْتَ</span>»، و<b>البسملة</b> بين كل سورتين.</p>`)}
      ${sec('audio', 'التلاوة', `
        <p>${['', 'تلاوة مرتّلة', 'تلاوتان مرتّلتان', 'ثلاث تلاوات مرتّلة', 'أربع تلاوات مرتّلة', 'خمس تلاوات مرتّلة', 'ست تلاوات مرتّلة'][RECS.length] || AR(RECS.length) + ' تلاوات مرتّلة'} برواية قالون عن نافع:</p>
        <ul>${RECS.map(r => `<li>الشيخ ${esc(r.name)} — ${r.aligned ? L(r.playlist, 'ختمته المنشورة على يوتيوب') : L('https://mp3quran.net', 'المكتبة الصوتية للقرآن الكريم (mp3quran.net)')}</li>`).join('')}</ul>
        <p>تلاوات المكتبة الصوتية تُشغَّل من موقعها مباشرة، لذلك تحتاج اتصالًا بالإنترنت، وأوقات بداية كل آية ونهايتها هي التي تنشرها المكتبة مع كل تلاوة.</p>
        <p>أما تلاوات يوتيوب فقطّعناها سورةً سورة وحفظناها مع المنصة. ولم تُنشر لها أوقات الآيات، فاستخرجناها آليًّا بمطابقة الصوت مع نص قالون حرفًا حرفًا، ثم وضعنا كل فاصل في موضع وقف القارئ، وقارنّا الطريقة نفسها بأوقات المكتبة المنشورة فكان الفرق في بدايات الآيات عُشر ثانية تقريبًا. فإن سمعت آية تبدأ قبل موضعها أو بعده بقليل فذلك من الاستخراج الآلي لا من التلاوة.</p>
        <p>وفي كل التلاوات راجعنا أن عدد الأوقات يطابق عدد الآيات في كل سورة. أما «تحديد توقيت الكلمات» فتمرين تصنعه بيدك ويبقى عندك، وليس توقيتًا رسميًّا.</p>
        <p class="src-note">لكل قارئ أوجه اختارها في المدود وميم الجمع، فإن سمعت وجهًا غير الذي اخترته في الإعدادات فكلاهما صحيح.</p>`)}
      ${sec('font', 'الخط', `
        <p>نص المصحف بخط «أميري قرآن»، والعناوين بخط «أميري»، وكلاهما من تصميم خالد حسني (${L('https://github.com/aliftype/amiri', 'مشروع أميري')}). وبقية الصفحة بخط «القاهرة» لمحمد جابر. كلها خطوط حرّة برخصة الخطوط المفتوحة (SIL OFL 1.1)، وأضفنا إلى خط المصحف علامات ضبط قالون (نقطة همزة الوصل ونقطة التسهيل)، وتحقّقنا أنه يحوي كل علامة في نصوص السور.</p>`)}
      ${sec('data', 'ما يُحفظ، وأين؟', `
        <h3>على جهازك</h3>
        <ul>
          <li>تقدّمك وملاحظاتك وإعداداتك، والتوقيتات التي حدّدتها بنفسك، والسبورات وتسجيلاتها. ولكل حلقة سبوراتها، فلا تنتقل سبورة من حلقة إلى أخرى.</li>
          <li>تنقلها إلى جهاز آخر من «تصدير نسخة احتياطية» في صفحة الملاحظات. في الملف رمز حلقتك، فلا ترسله إلا لمن تثق به.</li>
        </ul>
        <h3>عند فتح سبورة مشتركة</h3>
        <ul>
          <li>ما ترسمه وتسجّله ينتقل مباشرة من جهازك إلى جهاز الطرف الآخر، مشفّرًا.</li>
          <li>لكي يجد الجهازان بعضهما نستعين بخدمة تعارف مجانية (PeerJS)، فترى عنوان جهازك على الشبكة لحظة الاتصال، ولا ترى ما ترسمه. وإن تعذّر الاتصال المباشر مرّت البيانات مشفّرة عبر خادم وسيط للخدمة نفسها.</li>
          <li>من يملك رابط الدعوة يستطيع دخول سبوراتك، فأرسله لمعلّمك وحده.</li>
          <li>لكل سورة سبورتان: <b>خاصة</b> بينك وبين معلّمك لا يراها غيركما، و<b>سبورة الحلقة</b> يراها المعلّم وكل طلابه. تختار بينهما من شريط السبورة.</li>
        </ul>
        <h3>إن أنشأت حسابًا في «حلقتي» (اختياري)</h3>
        <ul>
          <li>يُحفظ على خادم الحسابات (Supabase): بريدك واسمك ودورك، والربط بينك وبين معلّمك، والمهام والمواعيد، وما تختار مشاركته من ملاحظاتك وردّ المعلّم عليه.</li>
          <li>وتُحفظ فيه السبورات ونسخها وتسجيلاتها الصوتية، لتظهر على أي جهاز.</li>
          <li>لا يرى هذه البيانات إلا أنت ومن ارتبطت به. وملاحظاتك غير المشارَكة لا تغادر جهازك.</li>
          <li>تستطيع حذف حسابك وكل بياناته في الخادم من «حلقتي» ← «تعديل» ← «حذف حسابي».</li>
        </ul>
        <h3>إن اخترت «افتح في Excalidraw»</h3>
        <ul><li>تنتقل إلى موقع رسم خارجي (excalidraw.com). الرسم هناك مشفّر، ومفتاحه في رابط الدعوة نفسه، فمن يملك الرابط يرى الرسم.</li></ul>`)}
      ${sec('tools', 'الأدوات', `
        <ul>
          <li>المزامنة المباشرة للسبورة: مكتبة ${L('https://github.com/peers/peerjs', 'PeerJS')} (رخصة MIT).</li>
          <li>الحسابات وحفظ السبورات: ${L('https://github.com/supabase/supabase-js', 'Supabase')} (رخصة MIT).</li>
          <li>السبورة الخارجية الاختيارية: Excalidraw.</li>
          <li>أوقات الآيات لتلاوات يوتيوب: نموذج المحاذاة ${L('https://pytorch.org/audio/stable/tutorials/forced_alignment_for_multilingual_data_tutorial.html', 'MMS')} من Meta عبر torchaudio (رخصة CC BY-NC 4.0)، يعمل عندنا مرة واحدة ولا يُحمَّل مع المنصة.</li>
        </ul>
        <p>جزى الله القائمين على المجمع والمكتبة الصوتية، وناشري ختمتَي الشيخين أحمد صالح رجب ورامي الذويبي، وصانعي هذه الخطوط والأدوات الحرّة، خير الجزاء.</p>`)}
      <div class="card pad src-warn"><h2>تنبيه مهم</h2><p>هذه المنصة تساعدك في دروسك ولا تغني عن الشيخ. القراءة تؤخذ بالسماع والمشافهة، فإذا اختلف ما تراه هنا مع ما يُقرئك به شيخك فاتبع شيخك، وأخبرنا لنراجع.</p></div>
    </div>`;
  }

  /* ───────────── عام ───────────── */
  let toastT;
  function toast(msg, ms = 1800) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, ms); }
  function applySettings() {
    const { size, theme } = state.settings;
    if (size) document.documentElement.style.setProperty('--quran-size', size + 'px');
    if (theme) document.documentElement.dataset.theme = theme; else delete document.documentElement.dataset.theme;
  }
  $('#themeBtn').onclick = () => {
    const dark = state.settings.theme ? state.settings.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
    state.settings.theme = dark ? 'light' : 'dark'; save(); applySettings();
  };

  function route() {
    clearTimers(); hidePopover(); { const mp = document.getElementById('miniPlayer'); if (mp) mp.hidden = true; if (plObs) { plObs.disconnect(); plObs = null; } } markStop(); window.BOARD && window.BOARD.leave();
    $$('dialog.dlg[open]').forEach(d => d.close());
    if (P.n !== null && currentSurah() !== P.n) stopAudio();
    const h = location.hash.replace(/^#/, '') || '/';
    const [path, qs] = h.split('?');
    const q = Object.fromEntries(new URLSearchParams(qs || ''));
    const parts = path.split('/').filter(Boolean);
    const nav = parts[0] === 'rules' || parts[0] === 'rule' ? 'rules' : parts[0] === 'notes' ? 'notes' : parts[0] === 'boards' || parts[0] === 'board' ? 'boards' : parts[0] === 'circle' || parts[0] === 'link' ? 'circle' : 'home';
    $$('[data-nav]').forEach(a => a.classList.toggle('active', a.dataset.nav === nav));
    document.body.classList.toggle('wide', parts[0] === 'board');
    if (parts[0] === 'surah') renderSurah(parts[1], q);
    else if (parts[0] === 'rules') renderRules();
    else if (parts[0] === 'rule') renderRule(parts[1]);
    else if (parts[0] === 'notes') renderNotes();
    else if (parts[0] === 'mark') renderMark(parts[1]);
    else if (parts[0] === 'join') joinBoard(parts[1], parts[2]);
    else if (parts[0] === 'board' && window.BOARD) window.BOARD.open(parts[1], app, q);
    else if (parts[0] === 'boards' && window.BOARD) window.BOARD.renderBoards(app);
    else if (parts[0] === 'circle' && window.ACCOUNT) window.ACCOUNT.render(app);
    else if (parts[0] === 'link' && window.ACCOUNT) window.ACCOUNT.link(parts[1], app);
    else if (parts[0] === 'sources') { renderSources(); if (q.s) setTimeout(() => { const el = document.getElementById('src-' + q.s); if (el) el.scrollIntoView(); }); }
    else renderHome();
  }
  // ما تحتاجه السبورة (js/board.js) من التطبيق
  window.TARTEEL = {
    get state() { return state; }, save, toast, AR, esc, bySurah, segsFor, ayahCardHTML, measureCard, IMG_CSS,
    playRange, stopAudio, boardCode, inviteLink, sha, openBoard, hasAudio: () => RECS.length > 0, copyText, dialogBox, nameField, rerender,
  };
  let lastPath = '';
  window.addEventListener('hashchange', () => { route(); const p = location.hash.split('?')[0]; if (p !== lastPath) window.scrollTo(0, 0); lastPath = p; });
  applySettings();
  lastPath = location.hash.split('?')[0];
  // بعد تحميل كل السكربتات (السبورة في ملف لاحق)
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', route); else route();
})();
