/* ───────────── السبورة المدمجة ─────────────
 * سبورة لكل سورة داخل المنصة (#/board/N): رسم، أشكال، نص، بطاقات آيات حيّة، وشروح صوتية.
 * - الحفظ: IndexedDB على كل جهاز (العناصر + التسجيلات الصوتية)، وفي الحساب أيضًا لمن سجّل الدخول (Supabase).
 * - المشاركة: اتصال مباشر بين المتصفحين (WebRTC عبر PeerJS)، بلا خادم خاص بنا.
 *   الغرفة مشتقّة من «رمز الحلقة» + رقم السورة؛ أول من يفتح يصبح المضيف ويتصل به الآخر.
 * - الدمج: كل عنصر له نسخة (v)؛ الأحدث يغلب، والحذف علامة {del:true} تُزامَن أيضًا.
 */
(() => {
  const T = window.TARTEEL;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const { AR, esc, toast } = T;
  const NS = 'http://www.w3.org/2000/svg';
  const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  const ME = sessionStorage.getItem('tarteel.client') || (sessionStorage.setItem('tarteel.client', uid()), sessionStorage.getItem('tarteel.client'));

  /* ── التخزين (IndexedDB) ── */
  let dbP = null;
  const idb = () => dbP ||= new Promise((ok, no) => {
    const r = indexedDB.open('tarteel-board', 2);
    r.onupgradeneeded = () => { const d = r.result; for (const st of ['boards', 'audio', 'snaps']) if (!d.objectStoreNames.contains(st)) d.createObjectStore(st); };
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  });
  const store = (name, mode, f) => idb().then(d => new Promise((ok, no) => {
    const t = d.transaction(name, mode), req = f(t.objectStore(name));
    t.oncomplete = () => ok(req && req.result); t.onerror = () => no(t.error);
  }));
  const dbGet = (st, k) => store(st, 'readonly', s => s.get(k));
  const dbPut = (st, k, v) => store(st, 'readwrite', s => s.put(v, k));
  const dbDel = (st, k) => store(st, 'readwrite', s => s.delete(k));
  const dbAll = st => store(st, 'readonly', s => s.getAll());

  /* ── الحالة ── */
  const COLORS = ['#1f2937', '#e11d48', '#2563eb', '#059669', '#ea580c', '#9333ea', '#ca8a04'];
  const WIDTHS = [2, 4, 8];
  const TOOLS = [
    ['select', 'تحديد وتحريك', 'V', '<path d="M5 3l14 8-6 1.5L10 19z"/>'],
    ['hand', 'تحريك السبورة', 'H', '<path d="M8 11V5.5a1.5 1.5 0 013 0V10m0-5a1.5 1.5 0 013 0v5m0-3.5a1.5 1.5 0 013 0V14a7 7 0 01-7 7h-.5a6 6 0 01-4.6-2.2L3 15.5a1.6 1.6 0 012.4-2L8 15V8.5a1.5 1.5 0 013 0" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>'],
    ['pen', 'قلم', 'P', '<path d="M4 20l1.2-4.5L16 4.7a2 2 0 012.8 0l.5.5a2 2 0 010 2.8L8.5 18.8z"/>'],
    ['hl', 'قلم تظليل', 'G', '<path d="M3 21h9M9 16l-3 3H3l3-3m3 0l9-9-4-4-9 9z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>'],
    ['arrow', 'سهم', 'A', '<path d="M5 19L19 5m0 0h-8m8 0v8" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>'],
    ['rect', 'مستطيل', 'R', '<rect x="4" y="6" width="16" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="2.2"/>'],
    ['ellipse', 'دائرة', 'O', '<ellipse cx="12" cy="12" rx="8.5" ry="7" fill="none" stroke="currentColor" stroke-width="2.2"/>'],
    ['text', 'نص', 'T', '<path d="M5 5h14M12 5v15" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>'],
    ['eraser', 'ممحاة', 'E', '<path d="M15 4l5 5-9 9H6l-3-3zM9 18h11" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>'],
  ];
  const B = {
    n: null, items: new Map(), els: new Map(), cam: { x: 0, y: 0, z: 1 },
    tool: 'pen', color: COLORS[1], width: 4, undo: [], redo: [], sel: null,
    svg: null, cam_g: null, layer: null, over: null, saveT: 0, pending: null, active: false,
  };
  const cams = {};          // موضع العرض لكل سورة خلال الجلسة
  let queued = null;        // آية طُلبت إضافتها قبل فتح السبورة

  const svgEl = (tag, attrs = {}) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };
  const newer = (a, b) => !b || a.v > b.v || (a.v === b.v && a.by > b.by);
  const shown = () => B.view ? B.view.map : B.items;     // ما يُرسم: السبورة الحية أو نسخة محفوظة
  const live = () => [...shown().values()].filter(it => !it.del).sort((a, b) => a.z - b.z || (a.id > b.id ? 1 : -1));

  /* ── الرسم ── */
  function smooth(pts) {
    if (!pts.length) return '';
    if (pts.length < 3) return `M${pts[0][0]} ${pts[0][1]}` + pts.slice(1).map(p => `L${p[0]} ${p[1]}`).join('') + (pts.length === 1 ? 'l.01 0' : '');
    let d = `M${pts[0][0]} ${pts[0][1]}`;
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = (pts[i][0] + pts[i + 1][0]) / 2, my = (pts[i][1] + pts[i + 1][1]) / 2;
      d += `Q${pts[i][0]} ${pts[i][1]} ${mx.toFixed(1)} ${my.toFixed(1)}`;
    }
    const l = pts[pts.length - 1]; return d + `L${l[0]} ${l[1]}`;
  }
  function arrowD(dx, dy, w) {
    const len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len, hl = Math.min(18 + w * 2, len * .45), hw = hl * .55;
    const bx = dx - ux * hl, by = dy - uy * hl;
    return `M0 0L${dx} ${dy}M${(bx - uy * hw).toFixed(1)} ${(by + ux * hw).toFixed(1)}L${dx} ${dy}L${(bx + uy * hw).toFixed(1)} ${(by - ux * hw).toFixed(1)}`;
  }
  const strokeAttrs = it => ({ fill: 'none', stroke: it.c, 'stroke-width': it.w, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
  const playBadge = (x, y, r = 15) => {
    const g = svgEl('g', { class: 'bd-play', 'data-play': '1', transform: `translate(${x},${y})` });
    g.append(svgEl('circle', { r }), svgEl('path', { d: `M${-r * .3} ${-r * .45}L${r * .5} 0L${-r * .3} ${r * .45}z` }));
    return g;
  };

  function draw(it) {
    const old = B.els.get(it.id);
    if (!it || it.del) { if (old) old.remove(); B.els.delete(it.id); return; }
    const g = svgEl('g', { 'data-id': it.id, class: 'bd-item bd-' + it.t, transform: `translate(${it.x},${it.y})` });
    if (it.t === 'pen') {
      g.append(svgEl('path', { ...strokeAttrs(it), d: smooth(it.pts), ...(it.hl ? { 'stroke-opacity': .35 } : {}) }));
    } else if (it.t === 'arrow') {
      const [dx, dy] = it.pts[1]; g.append(svgEl('path', { ...strokeAttrs(it), d: arrowD(dx, dy, it.w) }));
    } else if (it.t === 'rect') {
      g.append(svgEl('rect', { ...strokeAttrs(it), x: Math.min(0, it.w2), y: Math.min(0, it.h2), width: Math.abs(it.w2), height: Math.abs(it.h2), rx: 8 }));
    } else if (it.t === 'ellipse') {
      g.append(svgEl('ellipse', { ...strokeAttrs(it), cx: it.w2 / 2, cy: it.h2 / 2, rx: Math.abs(it.w2 / 2), ry: Math.abs(it.h2 / 2) }));
    } else if (it.t === 'text') {
      const t = svgEl('text', { fill: it.c, 'font-size': it.s, direction: 'rtl', 'text-anchor': 'start', class: 'bd-txt' });
      String(it.text ?? '').split('\n').forEach((line, i) => { const sp = svgEl('tspan', { x: 0, dy: i ? it.s * 1.5 : it.s }); sp.textContent = line || ' '; t.append(sp); });
      g.append(t);
    } else if (it.t === 'ayah') {
      const s = T.bySurah(it.n);
      const fo = svgEl('foreignObject', { width: it.w, height: it.h });
      fo.innerHTML = `<div xmlns="http://www.w3.org/1999/xhtml" class="bd-card">${s && s.ayat[it.ai] ? T.ayahCardHTML(s, it.ai, it.mode, it.wajh) : ''}</div>`;
      g.append(fo);
      if (T.hasAudio()) g.append(playBadge(20, 20));
    } else if (it.t === 'voice') {
      g.append(svgEl('rect', { class: 'bd-pill', width: it.w, height: it.h, rx: it.h / 2 }));
      g.append(playBadge(it.w - it.h / 2, it.h / 2, 17));
      const lb = svgEl('text', { x: it.w - it.h - 6, y: 24, class: 'bd-vlabel', direction: 'rtl', 'text-anchor': 'start' }); lb.textContent = it.label;
      const du = svgEl('text', { x: it.w - it.h - 6, y: 44, class: 'bd-vdur', direction: 'rtl', 'text-anchor': 'start' }); du.textContent = '🎙 \u2066' + fmtDur(it.dur) + '\u2069' + (it.who ? ' — ' + it.who : '');
      g.append(lb, du);
    }
    if (old) old.replaceWith(g);
    else {
      const after = [...B.els.entries()].find(([id]) => { const o = shown().get(id); return o && (o.z > it.z || (o.z === it.z && id > it.id)); });
      after ? B.layer.insertBefore(g, after[1]) : B.layer.append(g);
    }
    B.els.set(it.id, g);
    if (B.sel === it.id) showSel();
  }
  const fmtDur = ms => { const s = Math.round(ms / 1000); return AR(Math.floor(s / 60)) + ':' + AR(String(s % 60).padStart(2, '0')); };
  function drawAll() { B.layer.textContent = ''; B.els.clear(); live().forEach(draw); showSel(); }

  /* ── تطبيق التغييرات ── */
  function apply(it, { remote = false, undoable = true, quiet = false } = {}) {
    if (remote && (!it || typeof it !== 'object' || typeof it.id !== 'string' || it.id.length > 64)) return false; // رسالة غير صالحة من الطرف الآخر
    const prev = B.items.get(it.id);
    if (remote && !newer(it, prev)) return false;
    if (!remote) { it.v = Math.max(Date.now(), prev ? prev.v + 1 : 0); it.by = ME; }
    B.items.set(it.id, it);
    if (!B.view) draw(it);
    if (!quiet || (remote && !it.del)) B.dirty = true;
    if (!remote && undoable) { B.undo.push({ before: prev ? clone(prev) : null, after: clone(it) }); B.redo = []; }
    if (!quiet) { if (!remote) send({ type: 'op', it }); persist(); cloudMark(it.id); }
    if (it.del && B.sel === it.id) select(null);
    return true;
  }
  const clone = o => JSON.parse(JSON.stringify(o));
  const del = it => ({ id: it.id, z: it.z, del: true });
  // السبورة على الجهاز لكل حلقة على حدة (رمز السبورات + السورة)، فلا تنتقل محتويات حلقة إلى أخرى
  const kb = (n, code = B.code || T.boardCode()) => code + ':' + n;
  function persist() { clearTimeout(B.saveT); const k = kb(B.n); const snap = [...B.items.values()]; B.saveT = setTimeout(() => dbPut('boards', k, snap).catch(() => {}), 300); }

  /* ── الحفظ في الحساب (Supabase) ──
   * لمن سجّل الدخول: عناصر السبورة ونسخها وتسجيلاتها تُحفظ أيضًا في الحساب، فتظهر على أي جهاز
   * وعند الطرف الآخر ولو لم يكونا متصلين معًا. الدمج في الخادم لكل عنصر: الأحدث يغلب. */
  const CL = { ctx: null, n: null, dirty: new Set(), t: 0, ch: null };
  // السبورة المختارة: «الحلقة» أو «خاصة» (B.sp). صاحبها في الحساب owner، ونوعها space (٠ للحلقة، أو رقم الربط)
  const cloud = async (sp = B.sp) => {
    const A = window.ACCOUNT; if (!A || !A.cloud || !sp || !sp.owner) return null;
    const c = await A.cloud().catch(() => null); if (!c) return null;
    return { sb: c.sb, uid: c.uid, owner: sp.owner, space: sp.space || 0, pre: sp.space ? `${sp.owner}/p${sp.space}` : sp.owner };
  };
  const localSpace = () => ({ key: 'c', space: 0, owner: null, code: T.boardCode(), label: '', short: '' });
  // يختار السبورة: من الرابط (?sp=)، ثم آخر اختيار، ثم الخاصة إن كان الربط واحدًا، ثم الحلقة
  async function pickSpace(key) {
    const A = window.ACCOUNT, opts = A && A.spaces ? await A.spaces().catch(() => []) : [];
    B.spaces = opts;
    if (!opts.length) return localSpace();
    const want = key || T.state.settings.boardSpace;
    return opts.find(o => o.key === want) || (opts.filter(o => o.space).length === 1 ? opts.find(o => o.space) : opts.find(o => !o.space)) || opts[0];
  }
  function spaceSelect(cur, id, short) {
    if (!B.spaces || B.spaces.length < 2) return '';
    return `<label class="bd-space" title="${esc(cur.label)} — اختر السبورة: الخاصة بينكما، أو سبورة الحلقة التي يراها كل الطلاب"><span class="sr">السبورة</span>
      <select id="${id}">${B.spaces.map(o => `<option value="${o.key}" ${o.key === cur.key ? 'selected' : ''}>${esc(short ? o.short || o.label : o.label)}</option>`).join('')}</select></label>`;
  }
  const baseMime = m => String(m || 'audio/webm').split(';')[0];
  async function pageAll(q) {         // PostgREST يعيد ١٠٠٠ صف في كل طلب
    const out = [];
    for (let i = 0; ; i += 1000) { const { data, error } = await q().range(i, i + 999); if (error) throw error; out.push(...data); if (data.length < 1000) return out; }
  }
  function cloudMark(id) { if (!CL.ctx || CL.n !== B.n) return; CL.dirty.add(id); clearTimeout(CL.t); CL.t = setTimeout(cloudFlush, 1500); }
  async function cloudFlush() {
    clearTimeout(CL.t);
    const c = CL.ctx, n = CL.n; if (!c || !CL.dirty.size || n !== B.n) return;
    const ids = [...CL.dirty]; CL.dirty.clear();
    const items = ids.map(id => B.items.get(id)).filter(Boolean).map(clone);
    for (let i = 0; i < items.length; i += 200) {
      const part = items.slice(i, i + 200);
      const { error } = await c.sb.rpc('board_push', { owner: c.owner, n, items: part, sp: c.space });
      if (error) { if (CL.n === n) { part.forEach(it => CL.dirty.add(it.id)); CL.t = setTimeout(cloudFlush, 15000); } return; }
    }
  }
  async function cloudOpen(n) {
    const c = await cloud(); if (!c || B.n !== n || !B.active) return;
    CL.ctx = c; CL.n = n; CL.dirty.clear();
    let rows;
    try { rows = await pageAll(() => c.sb.from('board_items').select('data').eq('owner_id', c.owner).eq('space', c.space).eq('surah', n).order('id')); }
    catch (e) { return; }
    if (B.n !== n || !B.active) return;
    const remote = new Map(rows.map(r => [r.data.id, r.data]));
    let changed = false;
    remote.forEach(it => { if (newer(it, B.items.get(it.id))) { B.items.set(it.id, it); changed = true; } });
    B.items.forEach((it, id) => { const r = remote.get(id); if (!r || newer(it, r)) CL.dirty.add(id); });
    if (changed) { if (!B.view) drawAll(); persist(); }
    cloudFlush(); uploadMissingAudio(n);
    // احتياط إن تعذّر الاتصال المباشر: تغييرات الطرف الآخر تصل عبر الحساب أيضًا
    CL.ch = c.sb.channel('board-' + c.owner + '-' + n + '-' + uid())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'board_items', filter: 'owner_id=eq.' + c.owner }, ({ new: r }) => {
        if (!r || r.surah !== n || +r.space !== c.space || B.n !== n || !r.data) return;
        if (apply(r.data, { remote: true, quiet: true })) { persist(); B.dirty = true; if (r.data.t === 'voice') fetchMissingAudio(); }
      }).subscribe();
  }
  function cloudClose() {
    cloudFlush();
    if (CL.ch && CL.ctx) CL.ctx.sb.removeChannel(CL.ch);
    CL.ch = null; CL.n = null; CL.ctx = null;
  }
  async function audioUp(aid) {
    const c = await cloud(); if (!c) return;
    const rec = await dbGet('audio', aid).catch(() => null); if (!rec || rec.up === c.pre) return;
    const { error } = await c.sb.storage.from('board-audio').upload(`${c.pre}/${aid}`, new Blob([rec.buf], { type: baseMime(rec.mime) }), { contentType: baseMime(rec.mime), upsert: false });
    if (!error || /exist|duplicate|409/i.test(error.message + (error.statusCode || ''))) dbPut('audio', aid, { ...rec, up: c.pre }).catch(() => {});
  }
  async function uploadMissingAudio(n) {
    for (const it of live()) if (it.t === 'voice' && B.n === n) await audioUp(it.aid);
  }
  // التسجيل: من الجهاز، ثم من الحساب
  async function audioGet(aid) {
    const rec = await dbGet('audio', aid).catch(() => null); if (rec) return rec;
    const c = await cloud(); if (!c) return null;
    let { data, error } = await c.sb.storage.from('board-audio').download(`${c.pre}/${aid}`);
    // ما سُجّل قبل فصل السبورة الخاصة محفوظ في مجلد الحلقة
    if ((error || !data) && c.space) ({ data, error } = await c.sb.storage.from('board-audio').download(`${c.owner}/${aid}`));
    if (error || !data) return null;
    const got = { mime: data.type || 'audio/webm', buf: await data.arrayBuffer(), up: c.pre };
    dbPut('audio', aid, got).catch(() => {});
    return got;
  }
  /* النسخ المحفوظة في الحساب */
  const snapRow = (c, s) => ({ owner_id: c.owner, space: c.space, id: s.id, surah: s.n, name: (s.name || '').slice(0, 80), auto: !!s.auto, by_name: (s.by || '').slice(0, 40), count: s.items.length, items: s.items, at: new Date(s.at).toISOString() });
  async function snapUp(s) {
    const c = await cloud(); if (!c || !s || !s.items) return;
    const { error } = await c.sb.from('board_snaps').upsert(snapRow(c, s));
    if (!error) dbPut('snaps', s.id, { ...s, code: B.code, up: c.pre }).catch(() => {});
  }
  async function snapDel(id) {
    await dbDel('snaps', id).catch(() => {});
    const c = await cloud(); if (c) await c.sb.from('board_snaps').delete().eq('owner_id', c.owner).eq('space', c.space).eq('id', id);
  }
  async function snapGet(id) {
    const s = await dbGet('snaps', id).catch(() => null); if (s) return s;
    const c = await cloud(); if (!c) return null;
    const { data } = await c.sb.from('board_snaps').select('*').eq('owner_id', c.owner).eq('space', c.space).eq('id', id).maybeSingle();
    if (!data) return null;
    const got = { id: data.id, n: data.surah, code: B.code, name: data.name, auto: data.auto, by: data.by_name, at: Date.parse(data.at), items: data.items, up: c.pre };
    dbPut('snaps', got.id, got).catch(() => {});
    return got;
  }
  // كل النسخ: ما على الجهاز + ما في الحساب. يُرفع ما لم يُرفع، ويُحذف من الجهاز ما حُذف من الحساب
  async function allSnaps(n) {
    const code = B.code, adopt = B.sp && B.sp.adopt;   // نسخ هذه السبورة فقط (والقديمة بلا رمز، ونسخ الحلقة إن كانت السبورة الخاصة وريثتها)
    const local = ((await dbAll('snaps').catch(() => [])) || []).filter(x => (n == null || x.n === n) && (!x.code || x.code === code || (adopt && x.code === adopt)));
    const c = await cloud(); if (!c) return local;
    const q = () => { const b = c.sb.from('board_snaps').select('id,surah,name,auto,by_name,count,at').eq('owner_id', c.owner).eq('space', c.space); return (n != null ? b.eq('surah', n) : b).order('id'); };
    let rows; try { rows = await pageAll(q); } catch (e) { return local; }
    const ids = new Set(rows.map(r => r.id)), out = new Map();
    for (const x of local) {
      if (x.up === c.pre && !ids.has(x.id)) { dbDel('snaps', x.id).catch(() => {}); continue; }
      if (x.up !== c.pre) snapUp(x);
      out.set(x.id, x);
    }
    rows.forEach(r => { if (!out.has(r.id)) out.set(r.id, { id: r.id, n: r.surah, name: r.name, auto: r.auto, by: r.by_name, at: Date.parse(r.at), count: r.count, cloud: true }); });
    return [...out.values()];
  }
  const where = () => CL.ctx ? 'في حسابك' : 'على جهازك';
  const cnt = x => x.items ? x.items.length : x.count || 0;
  function undoRedo(from, to) {
    const op = from.pop(); if (!op) return;
    const target = from === B.undo ? op.before : op.after;
    const cur = B.items.get(op.after.id);
    const next = target ? clone(target) : del(op.after);
    next.v = Math.max(Date.now(), (cur ? cur.v : 0) + 1); next.by = ME;
    B.items.set(next.id, next); draw(next); send({ type: 'op', it: next }); persist(); B.dirty = true;
    to.push(op);
  }

  /* ── الإحداثيات والكاميرا ── */
  function toWorld(cx, cy) { const r = B.svg.getBoundingClientRect(); return [(cx - r.left - B.cam.x) / B.cam.z, (cy - r.top - B.cam.y) / B.cam.z]; }
  function setCam() { B.cam_g.setAttribute('transform', `translate(${B.cam.x},${B.cam.y}) scale(${B.cam.z})`); cams[B.n] = { ...B.cam }; $$('[data-zoomlabel]').forEach(zl => { zl.textContent = AR(Math.round(B.cam.z * 100)) + '٪'; }); updateGrid(); }
  function zoomAt(f, cx, cy) {
    const r = B.svg.getBoundingClientRect(); cx ??= r.left + r.width / 2; cy ??= r.top + r.height / 2;
    const z = Math.max(.2, Math.min(4, B.cam.z * f)), k = z / B.cam.z;
    B.cam.x = cx - r.left - (cx - r.left - B.cam.x) * k; B.cam.y = cy - r.top - (cy - r.top - B.cam.y) * k; B.cam.z = z; setCam();
  }
  function updateGrid() { const p = $('#bdGrid'); if (!p) return; const s = 24 * B.cam.z; p.setAttribute('width', s); p.setAttribute('height', s); p.setAttribute('x', B.cam.x % s); p.setAttribute('y', B.cam.y % s); $('circle', p).setAttribute('cx', s / 2); $('circle', p).setAttribute('cy', s / 2); }
  function viewCenter() { const r = B.svg.getBoundingClientRect(); return toWorld(r.left + r.width / 2, r.top + r.height / 2); }
  function fitAll() {
    const its = live(); if (!its.length) { B.cam = { x: B.svg.clientWidth / 2, y: 120, z: 1 }; return setCam(); }
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    its.forEach(it => { const b = bbox(it); x1 = Math.min(x1, b[0]); y1 = Math.min(y1, b[1]); x2 = Math.max(x2, b[2]); y2 = Math.max(y2, b[3]); });
    const W = B.svg.clientWidth, H = B.svg.clientHeight, z = Math.max(.2, Math.min(1.5, Math.min(W / (x2 - x1 + 120), H / (y2 - y1 + 120))));
    B.cam = { z, x: W / 2 - (x1 + x2) / 2 * z, y: H / 2 - (y1 + y2) / 2 * z }; setCam();
  }

  /* ── الاختيار والممحاة ── */
  function bbox(it) {
    if (it.t === 'pen' || it.t === 'arrow') {
      const xs = it.pts.map(p => p[0]), ys = it.pts.map(p => p[1]), m = it.w / 2 + 2;
      return [it.x + Math.min(...xs) - m, it.y + Math.min(...ys) - m, it.x + Math.max(...xs) + m, it.y + Math.max(...ys) + m];
    }
    if (it.t === 'rect' || it.t === 'ellipse') return [it.x + Math.min(0, it.w2), it.y + Math.min(0, it.h2), it.x + Math.max(0, it.w2), it.y + Math.max(0, it.h2)];
    if (it.t === 'text') { const e = B.els.get(it.id); const b = e ? e.getBBox() : { x: -40, y: 0, width: 40, height: it.s }; return [it.x + b.x, it.y + b.y, it.x + b.x + b.width, it.y + b.y + b.height]; }
    return [it.x, it.y, it.x + it.w, it.y + it.h];
  }
  const segDist = (px, py, ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l)) : 0; return Math.hypot(px - ax - t * dx, py - ay - t * dy); };
  function hit(wx, wy, strokesOnlyOnLine = true) {
    const tol = 6 / B.cam.z, its = live().reverse();
    for (const it of its) {
      if (it.t === 'pen' || it.t === 'arrow') {
        const p = it.pts, lx = wx - it.x, ly = wy - it.y, r = it.w / 2 + tol;
        if (p.length === 1 ? Math.hypot(lx - p[0][0], ly - p[0][1]) <= r : p.some((q, i) => i && segDist(lx, ly, p[i - 1][0], p[i - 1][1], q[0], q[1]) <= r)) return it;
      } else if ((it.t === 'rect' || it.t === 'ellipse') && strokesOnlyOnLine) {
        const [x1, y1, x2, y2] = bbox(it), r = it.w / 2 + tol;
        const inO = wx >= x1 - r && wx <= x2 + r && wy >= y1 - r && wy <= y2 + r, inI = wx > x1 + r && wx < x2 - r && wy > y1 + r && wy < y2 - r;
        if (inO && !inI) return it;
      } else {
        const [x1, y1, x2, y2] = bbox(it);
        if (wx >= x1 - tol && wx <= x2 + tol && wy >= y1 - tol && wy <= y2 + tol) return it;
      }
    }
    return null;
  }
  function select(id) { B.sel = id; showSel(); const d = $('#bdDel'); if (d) d.disabled = !id; }
  function showSel() {
    if (!B.over) return; $$('.bd-selbox', B.over).forEach(e => e.remove());
    const it = B.sel && shown().get(B.sel); if (!it || it.del) return;
    const [x1, y1, x2, y2] = bbox(it), m = 6;
    B.over.append(svgEl('rect', { class: 'bd-selbox', x: x1 - m, y: y1 - m, width: x2 - x1 + 2 * m, height: y2 - y1 + 2 * m, rx: 6, 'stroke-width': 1.5 / B.cam.z }));
  }

  /* ── أدوات المؤشر ── */
  let act = null, spaceDown = false;
  function onDown(e) {
    if (e.button === 2) return;
    if (B.textBox) commitText();
    const [wx, wy] = toWorld(e.clientX, e.clientY);
    const pl = e.target.closest && e.target.closest('[data-play]');
    if (pl && B.tool !== 'eraser') { const id = pl.closest('[data-id]').dataset.id; playItem(B.items.get(id)); e.preventDefault(); return; }
    B.svg.setPointerCapture(e.pointerId);
    const tool = (e.button === 1 || spaceDown || B.view) ? 'hand' : B.tool;
    if (tool === 'hand') { act = { t: 'pan', sx: e.clientX, sy: e.clientY, cx: B.cam.x, cy: B.cam.y }; B.svg.classList.add('grabbing'); return; }
    if (tool === 'select') {
      const it = hit(wx, wy, false); select(it ? it.id : null);
      if (it) act = { t: 'move', it, before: clone(it), sx: wx, sy: wy, ox: it.x, oy: it.y, last: 0 };
      else act = { t: 'pan', sx: e.clientX, sy: e.clientY, cx: B.cam.x, cy: B.cam.y };
      return;
    }
    if (tool === 'eraser') { act = { t: 'erase' }; eraseAt(wx, wy); return; }
    if (tool === 'text') { e.preventDefault(); openText(wx, wy, e.clientX, e.clientY); return; }
    const base = { id: uid(), z: Date.now(), x: Math.round(wx), y: Math.round(wy), c: B.color, w: B.width };
    let it;
    if (tool === 'pen' || tool === 'hl') it = { ...base, t: 'pen', pts: [[0, 0]], ...(tool === 'hl' ? { hl: 1, w: B.width * 4, c: B.color === COLORS[0] ? '#facc15' : B.color } : {}) };
    else if (tool === 'arrow') it = { ...base, t: 'arrow', pts: [[0, 0], [0, 0]] };
    else it = { ...base, t: tool, w2: 0, h2: 0 };
    act = { t: 'draw', it, last: 0 };
    apply(it, { undoable: false, quiet: true });
  }
  function onMove(e) {
    const [wx, wy] = toWorld(e.clientX, e.clientY);
    sendCursor(wx, wy);
    if (!act) return;
    if (act.t === 'pan') { B.cam.x = act.cx + e.clientX - act.sx; B.cam.y = act.cy + e.clientY - act.sy; setCam(); return; }
    if (act.t === 'erase') { eraseAt(wx, wy); return; }
    if (act.t === 'move') {
      const it = { ...act.it, x: Math.round(act.ox + wx - act.sx), y: Math.round(act.oy + wy - act.sy) };
      act.it = it; apply(it, { undoable: false, quiet: true }); throttleSend(act, it); return;
    }
    const it = act.it, lx = Math.round(wx - it.x), ly = Math.round(wy - it.y);
    if (it.t === 'pen') { const l = it.pts[it.pts.length - 1]; if (Math.hypot(lx - l[0], ly - l[1]) < 1.5 / B.cam.z) return; it.pts.push([lx, ly]); }
    else if (it.t === 'arrow') it.pts[1] = [lx, ly];
    else { it.w2 = lx; it.h2 = ly; }
    draw(it); throttleSend(act, it);
  }
  function onUp() {
    B.svg.classList.remove('grabbing');
    const a = act; act = null; if (!a) return;
    if (a.t === 'draw') {
      const it = a.it;
      const tiny = it.t === 'pen' ? false : it.t === 'arrow' ? Math.hypot(...it.pts[1]) < 6 : Math.abs(it.w2) < 4 && Math.abs(it.h2) < 4;
      if (tiny) { B.items.delete(it.id); draw(del(it)); send({ type: 'op', it: { ...del(it), v: Date.now(), by: ME } }); return; }
      B.items.delete(it.id); apply(clone(it));      // نسخة نهائية قابلة للتراجع
    } else if (a.t === 'move' && (a.it.x !== a.before.x || a.it.y !== a.before.y)) {
      B.items.set(a.it.id, a.before); apply(clone(a.it));
    }
  }
  function throttleSend(a, it) { const now = performance.now(); if (now - a.last > 45) { a.last = now; send({ type: 'op', it: { ...it, v: Date.now(), by: ME }, live: 1 }); } }
  function eraseAt(wx, wy) { const it = hit(wx, wy); if (it) apply(del(it)); }

  /* ── النص ── */
  function openText(wx, wy, cx, cy, edit) {
    const r = B.svg.getBoundingClientRect(), fs = (edit ? edit.s : 14 + B.width * 4);
    const ta = document.createElement('textarea');
    ta.className = 'bd-textbox'; ta.dir = 'rtl'; ta.placeholder = 'اكتب هنا…'; ta.value = edit ? edit.text : '';
    Object.assign(ta.style, { right: (r.right - cx) + 'px', top: (cy - r.top - 4) + 'px', fontSize: fs * B.cam.z + 'px', color: edit ? edit.c : B.color });
    B.wrap.append(ta); ta.focus();
    B.textBox = { ta, wx, wy, edit, fs };
    ta.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); commitText(); } if (e.key === 'Escape') { ta.value = edit ? edit.text : ''; commitText(); } });
    ta.addEventListener('blur', () => setTimeout(commitText, 0));
  }
  function commitText() {
    const tb = B.textBox; if (!tb) return; B.textBox = null;
    const text = tb.ta.value.replace(/\s+$/, ''); tb.ta.remove();
    if (tb.edit) { if (!text) apply(del(tb.edit)); else if (text !== tb.edit.text) apply({ ...clone(tb.edit), text }); return; }
    if (!text) return;
    apply({ id: uid(), z: Date.now(), t: 'text', x: Math.round(tb.wx), y: Math.round(tb.wy), c: B.color, s: tb.fs, text });
  }

  /* ── الآيات ── */
  // مكان في وسط العرض لا يغطّي بطاقة أو تسجيلًا أو نصًّا (ننزل تحتها)
  function freeSpot(w, h, at) {
    const [cx, cy] = at || viewCenter();
    const x = Math.round(cx - w / 2); let y = Math.round(cy - h / 2);
    const blocks = live().filter(it => ['ayah', 'voice', 'text'].includes(it.t)).map(bbox);
    for (let k = 0; k < 60; k++) {
      const b = blocks.find(b => x < b[2] + 12 && x + w > b[0] - 12 && y < b[3] + 12 && y + h > b[1] - 12);
      if (!b) break; y = Math.round(b[3] + 16);
    }
    return [x, y];
  }
  const viewOnly = () => { if (B.view) toast('هذه نسخة للمراجعة — ارجع إلى السبورة الحية للتعديل', 3000); return !!B.view; };
  function addAyah(n, ai, at) {
    const s = T.bySurah(n); if (!s || viewOnly()) return;
    const { mode, wajh } = T.state.settings;
    const { w, h } = T.measureCard(T.ayahCardHTML(s, ai, mode, wajh));
    const [x, y] = freeSpot(w, h, at);
    apply({ id: uid(), z: Date.now(), t: 'ayah', n: +n, ai, mode, wajh, w, h, x, y });
  }

  /* ── الشروح الصوتية ── */
  const AUD = new Audio(); let playingId = null;
  AUD.onended = AUD.onpause = () => { if (playingId) { const e = B.els.get(playingId); if (e) e.classList.remove('playing'); playingId = null; } };
  async function playItem(it) {
    if (!it) return;
    if (it.t === 'ayah') { T.playRange(it.n, it.ai, it.ai); return; }
    if (playingId === it.id) { AUD.pause(); return; }
    AUD.pause();
    const rec = await audioGet(it.aid);
    if (!rec) { send({ type: 'getAudio', aid: it.aid }); toast('التسجيل لم يصل بعد — نطلبه من الطرف الآخر…'); return; }
    T.stopAudio();
    if (AUD.src) URL.revokeObjectURL(AUD.src);
    AUD.src = URL.createObjectURL(new Blob([rec.buf], { type: rec.mime }));
    playingId = it.id; const e = B.els.get(it.id); if (e) e.classList.add('playing');
    AUD.play().catch(() => toast('تعذّر تشغيل التسجيل'));
  }
  const REC = { mr: null, chunks: [], t0: 0, timer: 0 };
  async function toggleRecord() {
    const btn = $('#bdRec');
    if (REC.mr) { REC.mr.stop(); return; }
    if (viewOnly()) return;
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
    catch (e) { toast('لم يُسمح باستعمال الميكروفون', 3000); return; }
    const mime = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg'].find(m => window.MediaRecorder && MediaRecorder.isTypeSupported(m)) || '';
    const mr = new MediaRecorder(stream, mime ? { mimeType: mime } : {});
    REC.mr = mr; REC.chunks = []; REC.t0 = Date.now(); REC.at = viewCenter();
    mr.ondataavailable = e => e.data.size && REC.chunks.push(e.data);
    mr.onstop = async () => {
      stream.getTracks().forEach(t => t.stop()); clearInterval(REC.timer);
      const dur = Date.now() - REC.t0, type = mr.mimeType || 'audio/webm';
      REC.mr = null; btn.classList.remove('rec'); send({ type: 'rec', on: false }); btn.querySelector('span').textContent = 'سجّل شرحًا';
      if (dur < 400) return;
      const buf = await new Blob(REC.chunks, { type }).arrayBuffer();
      const aid = uid(); await dbPut('audio', aid, { mime: type, buf });
      const k = live().filter(it => it.t === 'voice').length + 1, name = (T.state.settings.name || '').trim();
      const [x, y] = freeSpot(230, 56, REC.at);
      apply({ id: uid(), z: Date.now(), t: 'voice', aid, dur, label: 'شرح صوتي ' + AR(k), who: name, w: 230, h: 56, x, y });
      sendAudio(aid); audioUp(aid);
    };
    mr.start(); btn.classList.add('rec'); send({ type: 'rec', on: true });
    REC.timer = setInterval(() => { btn.querySelector('span').textContent = 'إيقاف ' + fmtDur(Date.now() - REC.t0); }, 250);
    btn.querySelector('span').textContent = 'إيقاف ' + fmtDur(0);
  }

  /* ── الاتصال المباشر (PeerJS) ── */
  const NET = { peer: null, conns: new Set(), host: false, room: '', retry: 0, alive: false, cursors: new Map() };
  const hex = b => b.toString(16).padStart(2, '0');
  function status(kind, text) {
    const e = $('#bdNet');
    if (e) {
      e.className = 'bd-net ' + kind; e.title = text; $('.long', e).textContent = text;
      $('.short', e).textContent = kind === 'on' ? text.replace('متصل مع ', 'مع ') : kind === 'off' ? 'غير متصل' : NET.host && !NET.conns.size ? 'وحدك' : 'اتصال…';
    }
    NET.kind = kind; peerUI();
  }
  // مع الحساب: إن كان الطرف الآخر متصلًا بالمنصة (في صفحة أخرى) تصير «دعوة» دعوةً فورية باسمه
  function peerUI() {
    const inv = $('#bdInvite'); if (!inv || !B.active) return;
    const A = window.ACCOUNT, alone = NET.host && !NET.conns.size;
    const p = alone && A && A.presence ? A.presence().find(x => (!B.sp || !B.sp.with || x.uid === B.sp.with) && (x.board !== B.n || x.sp !== B.sp.key)) : null;
    inv.dataset.live = p ? p.uid : '';
    inv.innerHTML = p ? `ادعُ <span class="inv-name">${esc(p.name)}</span>` : 'دعوة';
    inv.title = p ? `${p.name} متصل الآن — أرسل له دعوة فورية إلى هذه السبورة` : 'انسخ رابطًا يرسَل إلى الطرف الآخر ليدخل إلى هذه السبورة';
    inv.classList.toggle('primary', !!p || (NET.kind === 'wait' && alone));
    const e = $('#bdNet');
    if (e && p) { $('.long', e).textContent = `وحدك — ${p.name} متصل الآن`; e.title = $('.long', e).textContent; e.classList.add('peer'); }
    else if (e) e.classList.remove('peer');
  }
  document.addEventListener('tarteel:presence', peerUI);
  function send(msg, except) { NET.conns.forEach(c => { if (c !== except && c.open) try { c.send(msg); } catch (e) { /* يتجاهل */ } }); }
  async function connect(n) {
    if (!window.Peer) { status('off', 'المشاركة غير متاحة — السبورة محفوظة ' + where()); return; }
    if (!crypto.subtle) { status('off', 'المشاركة تحتاج https'); return; }
    NET.alive = true;
    NET.room = 'tarteel-' + [...(await T.sha(`tarteel-board|${B.code}|${n}`)).slice(0, 12)].map(hex).join('');
    if (!NET.alive || B.n !== n) return;
    tryHost(n);
  }
  function newPeer(id) { return new window.Peer(id, { debug: 0 }); }
  function tryHost(n) {
    if (!NET.alive || B.n !== n) return;
    status('wait', 'جارٍ الاتصال…');
    const p = NET.peer = newPeer(NET.room);
    p.on('open', () => { NET.host = true; NET.retry = 0; waiting(); });
    p.on('connection', c => wire(c, n));
    p.on('error', err => {
      if (NET.peer !== p) return;
      if (err.type === 'unavailable-id') { p.destroy(); join(n); }
      else if (['network', 'server-error', 'socket-error', 'socket-closed', 'browser-incompatible'].includes(err.type)) { status('off', 'لا اتصال بالإنترنت — السبورة محفوظة ' + where()); later(n); }
    });
    p.on('disconnected', () => { if (NET.peer === p && NET.alive) try { p.reconnect(); } catch (e) { later(n); } });
  }
  function join(n) {
    if (!NET.alive || B.n !== n) return;
    const p = NET.peer = newPeer();
    NET.host = false;
    p.on('open', () => { const c = p.connect(NET.room, { reliable: true }); wire(c, n); });
    p.on('error', err => { if (NET.peer !== p) return; if (err.type === 'peer-unavailable') { p.destroy(); later(n, 300); } else { status('off', 'تعذّر الاتصال'); later(n); } });
  }
  function later(n, ms) { const p = NET.peer; setTimeout(() => { if (NET.alive && B.n === n && NET.peer === p) { try { p && p.destroy(); } catch (e) { /* */ } tryHost(n); } }, ms ?? Math.min(15000, 1500 * ++NET.retry)); }
  function waiting() { if (!NET.conns.size) status('wait', 'وحدك الآن — أرسل رابط الدعوة، أو انتظر أن يفتح الطرف الآخر سبورة هذه السورة'); }
  function wire(c, n) {
    c.on('open', () => {
      NET.conns.add(c);
      c.send({ type: 'hello', name: (T.state.settings.name || '').trim(), items: [...B.items.values()] });
    });
    c.on('data', m => onMsg(m, c));
    c.on('close', () => {
      NET.conns.delete(c); dropCursor(c.peer); remoteRec(c, false);
      if (!NET.alive || B.n !== n) return;
      if (c.peerName) toast(`غادر ${c.peerName} السبورة`, 3000);
      if (NET.host) waiting();
      else { status('wait', 'انقطع الاتصال — نعيد المحاولة…'); const p = NET.peer; setTimeout(() => { if (NET.peer === p && NET.alive) { try { p.destroy(); } catch (e) { /* */ } tryHost(n); } }, 400 + Math.random() * 1200); }
    });
    c.on('error', () => {});
  }
  function onMsg(m, c) {
    if (!m || typeof m !== 'object') return;
    if (NET.host && m.type !== 'hello') send(m, c);      // المضيف يمرّر الرسائل لبقية المتصلين
    if (m.type === 'hello') {
      const first = !c.peerName;
      c.peerName = m.name || 'الطرف الآخر';
      status('on', 'متصل مع ' + c.peerName);
      if (first) toast(`${c.peerName} معك على السبورة الآن`, 3000);
      let changed = false;
      (m.items || []).forEach(it => { if (it && it.id && newer(it, B.items.get(it.id))) { B.items.set(it.id, it); cloudMark(it.id); changed = true; } });
      if (changed) { if (!B.view) drawAll(); persist(); B.dirty = true; }
      fetchMissingAudio();
    } else if (m.type === 'op' && m.it && m.it.id) {
      if (apply(m.it, { remote: true, quiet: !!m.live })) { if (!m.live) persist(); if (m.it.t === 'voice' && !m.live) fetchMissingAudio(); }
    } else if (m.type === 'cur') showCursor(c.peer, c.peerName, m.x, m.y);
    else if (m.type === 'getAudio') sendAudio(m.aid, c);
    else if (m.type === 'audio' && m.aid && m.buf) dbPut('audio', m.aid, { mime: m.mime, buf: m.buf }).catch(() => {});
    else if (m.type === 'rec') remoteRec(c, !!m.on);
    else if (m.type === 'snap' && m.snap && m.snap.id) { dbPut('snaps', m.snap.id, { ...m.snap, code: B.code, up: undefined }).catch(() => {}); toast(`حفظ ${c.peerName || 'الطرف الآخر'} نسخة: ${m.snap.name}`, 3500); }
    else if (m.type === 'name') { c.peerName = m.name || 'الطرف الآخر'; status('on', 'متصل مع ' + c.peerName); }
  }
  // «فلان يسجّل شرحًا…» عند الطرف الآخر
  function remoteRec(c, on) {
    const e = $('#bdRemote'); if (!e) return;
    c.recOn = on;
    const who = [...NET.conns].filter(x => x.recOn).map(x => x.peerName || 'الطرف الآخر');
    e.hidden = !who.length; e.textContent = who.length ? `🎙 ${who.join('، ')} يسجّل شرحًا صوتيًا…` : '';
  }
  async function sendAudio(aid, to) {
    const rec = await audioGet(aid); if (!rec) return;
    const msg = { type: 'audio', aid, mime: rec.mime, buf: rec.buf };
    to ? to.send(msg) : send(msg);
  }
  async function fetchMissingAudio() {
    for (const it of live()) if (it.t === 'voice' && !(await audioGet(it.aid))) send({ type: 'getAudio', aid: it.aid });
  }
  let curT = 0;
  function sendCursor(x, y) { const now = performance.now(); if (NET.conns.size && now - curT > 50) { curT = now; send({ type: 'cur', x: Math.round(x), y: Math.round(y) }); } }
  function showCursor(id, name, x, y) {
    let c = NET.cursors.get(id);
    if (!c) {
      const g = svgEl('g', { class: 'bd-cursor' });
      g.append(svgEl('path', { d: 'M0 0L0 17L4.5 13L8 20.5L11 19L7.6 11.8L13.5 11.5z' }));
      const t = svgEl('text', { x: 14, y: 30 }); g.append(t);
      c = { g, t, timer: 0 }; NET.cursors.set(id, c); B.over.append(g);
    }
    c.t.textContent = name || 'الطرف الآخر';
    c.g.setAttribute('transform', `translate(${x},${y}) scale(${1 / B.cam.z})`); c.g.style.opacity = 1;
    clearTimeout(c.timer); c.timer = setTimeout(() => { c.g.style.opacity = 0; }, 4000);
  }
  function dropCursor(id) { const c = NET.cursors.get(id); if (c) { c.g.remove(); NET.cursors.delete(id); } }
  function disconnect() {
    NET.alive = false; NET.conns.forEach(c => { try { c.close(); } catch (e) { /* */ } }); NET.conns.clear(); NET.cursors.clear();
    if (NET.peer) { try { NET.peer.destroy(); } catch (e) { /* */ } NET.peer = null; }
  }

  /* ── الصفحة ── */
  const ico = p => `<svg viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
  const I = {
    side: '<path d="M4 5h16v14H4zM15 5v14" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
    undo: '<path d="M9 7l5-4M9 7l5 4M9 7h6a6 6 0 010 12H8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    redo: '<path d="M15 7l-5-4M15 7l-5 4M15 7H9a6 6 0 000 12h7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    del: '<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
    clear: '<path d="M4 20h16M6 16l9-11 4 3-9 11H6z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
    fit: '<circle cx="11" cy="11" r="5.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M15 15l5 5M3 7V3h4M3 15v4h4M19 7V3h-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    full: '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    snaps: '<path d="M12 7v5l3 2M4.5 8A8.5 8.5 0 1 1 3.5 12M3 4v4h4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0014 0M12 18v3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0116 0z"/>',
  };
  const SHAPES = ['arrow', 'rect', 'ellipse'];
  const toolBtn = ([id, l, k, p]) => `<button data-tool="${id}" title="${l} (${k})" class="${B.tool === id ? 'on' : ''}">${ico(p)}</button>`;
  // مجموعة «منتقاة»: في الشاشات الضيقة تُطوى إلى زر واحد يعرض الاختيار الحالي وتفتح عند المرور أو النقر
  // نقطة «النمط»: باللون الحالي، وحجمها يدلّ على السُّمك
  const dotStyle = () => `--c:${B.color};width:${12 + B.width}px;height:${12 + B.width}px`;
  async function clearBoard() {
    if (viewOnly() || !live().length) { if (!live().length) toast('السبورة فارغة'); return; }
    if (await T.dialogBox({ title: 'مسح السبورة؟', body: '<p>سيُمسح كل ما على سبورة هذه السورة عندك وعند الطرف الآخر. يمكنك التراجع بـ Ctrl+Z.</p>', ok: 'امسح الكل', danger: true })) live().forEach(it => apply(del(it)));
  }
  const pick = (name, title, cur, opts) => `<div class="bd-group bd-pick" data-pick="${name}"><button class="bd-cur" title="${title}" aria-haspopup="true">${cur}</button><div class="bd-opts">${opts}</div></div>`;
  const shapeTool = () => TOOLS.find(t => t[0] === (SHAPES.includes(B.tool) ? B.tool : B.lastShape || 'arrow'));
  // على الهاتف تُطوى قائمة الآيات افتراضيًا (إعداد مستقل عن الحاسوب)
  const isPhone = () => matchMedia('(max-width: 700px)').matches;
  const sideShown = () => isPhone() ? T.state.settings.bdSideM === true : T.state.settings.bdSide !== false;
  function topHTML(s) {
    const st = T.state.settings;
    return `
      <a class="ts-back" href="#/surah/${s.n}" title="العودة إلى صفحة سورة ${esc(s.name)}">→</a>
      <h1 class="ts-title" title="سبورة سورة ${esc(s.name)}"><span class="ts-pre">سبورة سورة </span>${esc(s.name)}</h1>
      <span id="bdSpaceSlot"></span>
      <div class="bd-net wait" id="bdNet" title=""><i></i><span class="long">جارٍ الاتصال…</span><span class="short">اتصال…</span></div>
      <div class="ts-actions">
        <button class="btn small" id="bdSnaps" title="احفظ نسخة من السبورة أو راجع النسخ السابقة (Ctrl+S)">${ico(I.snaps)}<span>النسخ</span></button>
        <button class="btn small" id="bdInvite" title="انسخ رابطًا يرسَل إلى الطرف الآخر ليدخل إلى هذه السبورة">دعوة</button>
        <button class="btn small ts-me" id="bdMe" title="اسمك كما يظهر للطرف الآخر — اضغط لتغييره">${ico(I.user)}<span>${esc(st.name || 'اسمك؟')}</span></button>
        <button class="btn small ts-more" id="bdMore" title="المزيد" aria-haspopup="true">⋯</button>
      </div>`;
  }
  function pageHTML(s) {
    const st = T.state.settings;
    return `
      <div class="bd-page">
        <div class="bd-main${sideShown() ? '' : ' noside'}" id="bdMain">
          <aside class="bd-side card">
            <h3 title="اضغط على آية لإضافتها إلى السبورة بألوان العرض الحالي">آيات السورة <small>اضغط لإضافتها</small></h3>
            <div class="bd-ayat">${s.ayat.map((_, ai) => `<button data-add="${ai}" title="أضف الآية ${AR(ai + 1)} إلى السبورة"><b>${AR(ai + 1)}</b><span class="q">${esc(T.segsFor(s, st.wajh)[ai].map(o => o.text).join(''))}</span></button>`).join('')}</div>
            <h3>شرح صوتي</h3>
            <button class="btn bd-rec" id="bdRec" title="سجّل شرحًا يظهر على السبورة ويسمعه الطرف الآخر">${ico(I.mic)}<span>سجّل شرحًا</span></button>
          </aside>
          <section class="bd-board">
            <div class="bd-wrap" id="bdWrap">
              <div class="bd-tools" role="toolbar" aria-label="أدوات السبورة">
                <div class="bd-group bd-toolset">
                  ${TOOLS.filter(t => !SHAPES.includes(t[0])).slice(0, 4).map(toolBtn).join('')}
                  <div class="bd-pick bd-inpick" data-pick="shape"><button class="bd-cur ${SHAPES.includes(B.tool) ? 'on' : ''}" title="الأشكال">${ico(shapeTool()[3])}</button><div class="bd-opts">${TOOLS.filter(t => SHAPES.includes(t[0])).map(toolBtn).join('')}</div></div>
                  ${TOOLS.filter(t => !SHAPES.includes(t[0])).slice(4).map(toolBtn).join('')}
                </div>
                ${pick('style', 'اللون والسُّمك', `<i class="sw-dot" style="${dotStyle()}"></i>`,
                  `<div class="bd-row">${COLORS.map(c => `<button data-color="${c}" class="sw ${B.color === c ? 'on' : ''}" style="--c:${c}" title="لون"></button>`).join('')}</div>
                   <div class="bd-row">${WIDTHS.map(w => `<button data-width="${w}" class="${B.width === w ? 'on' : ''}" title="${['رفيع', 'متوسط', 'عريض'][WIDTHS.indexOf(w)]}"><i style="width:${w + 3}px;height:${w + 3}px"></i></button>`).join('')}</div>`)}
                <div class="bd-group bd-edit">
                  <button id="bdUndo" title="تراجع (Ctrl+Z)">${ico(I.undo)}</button>
                  <button id="bdRedo" title="إعادة (Ctrl+Y)">${ico(I.redo)}</button>
                  <button id="bdDel" title="حذف المحدَّد (Delete)" disabled>${ico(I.del)}</button>
                </div>
              </div>
              <div class="bd-group bd-corner bd-c-side"><button id="bdSide" title="إظهار/إخفاء قائمة الآيات">${ico(I.side)}</button></div>
              <div class="bd-group bd-corner bd-c-end"><button id="bdFull" title="ملء الشاشة">${ico(I.full)}</button></div>
              <div class="bd-group bd-zoombar"><button data-zoom="-1" title="تصغير">−</button><button class="bd-zoom" id="bdFit" title="إظهار كل ما على السبورة"><span data-zoomlabel></span></button><button data-zoom="1" title="تكبير">+</button></div>
              <div class="bd-remote" id="bdRemote" hidden></div>
              <div class="bd-viewbar" id="bdViewbar" hidden></div>
              <div class="bd-tips" id="bdTips" ${st.bdTipsSeen ? 'hidden' : ''}>
                <button class="bd-x" id="bdTipsX" title="إغلاق">×</button>
                <h4>نصائح سريعة</h4>
                <ul>
                  <li>اختر <b>القلم</b> وارسم؛ يراه الطرف الآخر وأنت ترسم، ويرى مؤشّرك واسمك.</li>
                  <li>أضف <b>آية</b> من القائمة، واضغط ▶ على بطاقتها لسماع التلاوة.</li>
                  <li><b>سجّل شرحًا</b> صوتيًا ليُسمع نطق الكلمة أو الحكم متى شاء.</li>
                  <li>السبورة تُحفظ وحدها، وتُحفظ <b>نسخة لكل يوم</b> تلتقيان فيه؛ راجعها من زر «النسخ».</li>
                  <li>حرّك السبورة بـ <kbd>مسافة</kbd> + السحب، وكبّر بـ <kbd>Ctrl</kbd> + العجلة. تراجع بـ <kbd>Ctrl+Z</kbd>.</li>
                </ul>
              </div>
              <svg class="bd-svg tool-${B.tool}" id="bdSvg">
                <defs><pattern id="bdGrid" patternUnits="userSpaceOnUse" width="24" height="24"><circle cx="12" cy="12" r="1" /></pattern></defs>
                <rect width="100%" height="100%" fill="url(#bdGrid)" class="bd-gridbg"/>
                <g id="bdCam"><g id="bdLayer"></g><g id="bdOver"></g></g>
              </svg>
            </div>
          </section>
        </div>
      </div>`;
  }
  function setTool(t) {
    if (B.view) return;
    B.tool = t; if (B.textBox) commitText();
    $$('[data-tool]').forEach(b => b.classList.toggle('on', b.dataset.tool === t));
    if (SHAPES.includes(t)) B.lastShape = t;
    const sc = $('[data-pick=shape] .bd-cur'); if (sc) { sc.innerHTML = ico(shapeTool()[3]); sc.classList.toggle('on', SHAPES.includes(t)); }
    B.svg.setAttribute('class', 'bd-svg tool-' + t); if (t !== 'select') select(null);
  }

  function bindPage(s) {
    B.svg = $('#bdSvg'); B.cam_g = $('#bdCam'); B.layer = $('#bdLayer'); B.over = $('#bdOver'); B.wrap = $('#bdWrap');
    B.svg.addEventListener('pointerdown', onDown);
    B.svg.addEventListener('pointermove', onMove);
    B.svg.addEventListener('pointerup', onUp);
    B.svg.addEventListener('pointercancel', onUp);
    B.svg.addEventListener('contextmenu', e => e.preventDefault());
    B.svg.addEventListener('dblclick', e => {
      const [wx, wy] = toWorld(e.clientX, e.clientY), it = hit(wx, wy, false);
      if (it && it.t === 'text') openText(it.x, it.y, e.clientX, e.clientY, it);
      else if (it && it.t === 'voice') renameVoice(it);
    });
    B.svg.addEventListener('wheel', e => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) zoomAt(Math.exp(-e.deltaY * .0025), e.clientX, e.clientY);
      else { B.cam.x -= e.deltaX; B.cam.y -= e.deltaY; setCam(); }
    }, { passive: false });
    $$('[data-tool]').forEach(b => b.onclick = () => setTool(b.dataset.tool));
    $('[data-pick=shape] .bd-cur').onclick = e => { if (!e.currentTarget.parentElement.classList.contains('open')) setTool(shapeTool()[0]); };
    // المجموعات المطويّة: نقرة تفتح/تغلق (للّمس)، واختيار عنصر يغلقها
    $$('.bd-pick').forEach(pk => {
      const cur = $('.bd-cur', pk);
      cur.addEventListener('click', () => { if (getComputedStyle(cur).display === 'none') return; const o = !pk.classList.contains('open'); $$('.bd-pick.open').forEach(x => x.classList.remove('open')); pk.classList.toggle('open', o); pk.classList.remove('shut'); });
      $('.bd-opts', pk).addEventListener('click', e => { if (e.target.closest('button') && getComputedStyle(cur).display !== 'none') { pk.classList.remove('open'); pk.classList.add('shut'); } });
      pk.addEventListener('mouseleave', () => pk.classList.remove('shut'));
    });
    document.addEventListener('pointerdown', B.closePicks = e => { if (!e.target.closest('.bd-pick')) $$('.bd-pick.open').forEach(x => x.classList.remove('open')); });
    $$('[data-color]').forEach(b => b.onclick = () => {
      B.color = b.dataset.color; $$('[data-color]').forEach(x => x.classList.toggle('on', x === b));
      $('[data-pick=style] .sw-dot').setAttribute('style', dotStyle());
      const it = B.sel && B.items.get(B.sel); if (it && 'c' in it) apply({ ...clone(it), c: B.color });
      if (['select', 'hand', 'eraser'].includes(B.tool)) { if (!it) setTool('pen'); }
    });
    $$('[data-width]').forEach(b => b.onclick = () => { B.width = +b.dataset.width; $$('[data-width]').forEach(x => x.classList.toggle('on', x === b)); $('[data-pick=style] .sw-dot').setAttribute('style', dotStyle()); });
    $('#bdUndo').onclick = () => undoRedo(B.undo, B.redo);
    $('#bdRedo').onclick = () => undoRedo(B.redo, B.undo);
    $('#bdDel').onclick = () => { const it = B.sel && B.items.get(B.sel); if (it) apply(del(it)); };
    $$('[data-zoom]').forEach(b => b.onclick = () => zoomAt(+b.dataset.zoom > 0 ? 1.25 : .8));
    $('#bdFit').onclick = fitAll;
    $('#bdSide').onclick = () => { const m = $('#bdMain'); m.classList.toggle('noside'); T.state.settings[isPhone() ? 'bdSideM' : 'bdSide'] = !m.classList.contains('noside'); T.save(); };
    $('#bdFull').onclick = () => { const pg = $('.bd-page'); document.fullscreenElement ? document.exitFullscreen() : pg.requestFullscreen && pg.requestFullscreen().catch(() => {}); };
    $('#bdTipsX').onclick = () => { $('#bdTips').hidden = true; T.state.settings.bdTipsSeen = true; T.save(); };
    $$('[data-add]').forEach(b => b.onclick = () => { addAyah(s.n, +b.dataset.add); if (isPhone()) $('#bdMain').classList.add('noside'); });
    $('#bdRec').onclick = toggleRecord;
    $('#bdInvite').onclick = e => {
      const to = e.currentTarget.dataset.live, p = to && window.ACCOUNT.presence().find(x => x.uid === to);
      if (p && window.ACCOUNT.invite(s.n, to)) T.toast(`أُرسلت الدعوة إلى ${p.name}`, 3000);
      else if (B.sp && B.sp.space) T.copyText(`${location.href.split('#')[0]}#/board/${s.n}?sp=${B.sp.key}`, 'نُسخ رابط هذه السبورة الخاصة — يفتحه الطرف الآخر من حسابه');
      else T.copyText(T.inviteLink(s.n), 'نُسخ رابط الدعوة — أرسله إلى الطرف الآخر ليدخل إلى هذه السبورة');
    };
    $('#bdMe').onclick = async () => {
      const f = await T.dialogBox({ title: 'اسمك', body: '<p>يظهر للطرف الآخر بجانب مؤشّرك وعلى تسجيلاتك.</p>' + T.nameField(), ok: 'حفظ' });
      if (f) setName((f.get('name') || '').trim().slice(0, 24));
    };
    $('#bdSnaps').onclick = () => snapsDialog(s);
    $('#bdMore').onclick = e => { e.stopPropagation(); const pop = $('#popover'); if (!pop.hidden && $('[data-m=exc]', pop)) pop.hidden = true; else moreMenu(s, e.currentTarget); };
  }
  function setName(name) {
    T.state.settings.name = name; T.save(); send({ type: 'name', name });
    const b = $('#bdMe span'); if (b) b.textContent = name || 'اسمك؟';
  }
  function moreMenu(s, btn) {
    const pop = $('#popover'), r = btn.getBoundingClientRect();
    pop.innerHTML = `<div class="menu" role="menu">
      <button role="menuitem" data-m="me" class="m-only"><span>اسمك: ${esc(T.state.settings.name || 'لم تحدّده')}<small>كما يظهر للطرف الآخر</small></span></button>
      <button role="menuitem" data-m="tips"><span>نصائح سريعة</span></button>
      <button role="menuitem" data-m="clear" class="danger-item"><span>امسح السبورة<small>كل ما عليها، عندك وعند الطرف الآخر</small></span></button>
      <button role="menuitem" data-m="exc"><span>افتح في Excalidraw ↗<small>سبورة خارجية في تبويب جديد</small></span></button></div>`;
    pop.hidden = false; pop.style.width = '230px';
    pop.style.left = Math.max(8, Math.min(innerWidth - 238, r.left)) + 'px'; pop.style.top = r.bottom + 6 + 'px';
    $('[data-m=tips]', pop).onclick = () => { pop.hidden = true; $('#bdTips').hidden = false; };
    $('[data-m=clear]', pop).onclick = () => { pop.hidden = true; clearBoard(); };
    $('[data-m=me]', pop).onclick = () => { pop.hidden = true; $('#bdMe').click(); };
    $('[data-m=exc]', pop).onclick = () => { pop.hidden = true; T.openBoard(s.n); };
    setTimeout(() => { const off = e => { if (!pop.contains(e.target)) { pop.hidden = true; document.removeEventListener('pointerdown', off); } }; document.addEventListener('pointerdown', off); });
  }

  /* ── النسخ المحفوظة (للمراجعة) ──
   * يدويًا: «احفظ نسخة» (Ctrl+S) وتصل النسخة إلى الطرف الآخر أيضًا.
   * تلقائيًا: نسخة واحدة لكل سورة في كل يوم تتغيّر فيه السبورة («لقاء <التاريخ>»)، تُحدَّث عند المغادرة. */
  const dayKey = (d = new Date()) => d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
  const fmtDate = (ms, time) => new Date(ms).toLocaleDateString('ar-u-nu-arab', { weekday: 'long', day: 'numeric', month: 'long', ...(time ? { hour: 'numeric', minute: '2-digit' } : {}) });
  const nItems = k => k === 1 ? 'عنصر واحد' : k === 2 ? 'عنصران' : k <= 10 ? `${AR(k)} عناصر` : `${AR(k)} عنصرًا`;
  const nCopies = k => k === 1 ? 'نسخة واحدة' : k === 2 ? 'نسختان' : k <= 10 ? `${AR(k)} نسخ` : `${AR(k)} نسخة`;
  const snapOf = (n, extra) => ({ n, code: B.code, at: Date.now(), by: (T.state.settings.name || '').trim(), items: [...B.items.values()].filter(it => !it.del).map(clone), ...extra });
  async function autoSnap() {
    if (!B.dirty || B.n == null) return;
    B.dirty = false;
    const snap = snapOf(B.n, { id: `auto-${B.n}-${dayKey()}`, auto: true, name: 'لقاء ' + fmtDate(Date.now()) });
    if (!snap.items.length) return;
    await dbPut('snaps', snap.id, snap).catch(() => {});
    snapUp(snap);
  }
  async function saveSnap(name) {
    const snap = snapOf(B.n, { id: 'snap-' + uid(), name });
    await dbPut('snaps', snap.id, snap); send({ type: 'snap', snap }); snapUp(snap);
    toast('حُفظت النسخة: ' + name, 3000);
  }
  async function saveSnapDialog() {
    if (B.view || !live().length) { toast(B.view ? 'أنت تعرض نسخة محفوظة' : 'السبورة فارغة'); return; }
    const s = T.bySurah(B.n);
    const f = await T.dialogBox({ title: 'احفظ نسخة', body: `<p>تُحفظ صورة من السبورة الآن كما هي (مع التسجيلات) لتراجعها لاحقًا، وتصل إلى الطرف الآخر إن كان متصلًا.</p>
      <label class="dlg-field">اسم النسخة<input name="name" value="${esc('سورة ' + s.name + ' — ' + fmtDate(Date.now()))}" maxlength="60"></label>`, ok: 'احفظ' });
    const name = f && (f.get('name') || '').trim(); if (name) saveSnap(name);
  }
  async function snapsDialog(s) {
    await autoSnap();
    const all = (await allSnaps(s.n)).sort((a, b) => b.at - a.at);
    const row = x => `<li><div><b>${esc(x.name)}</b>${x.auto ? '<em>تلقائية</em>' : ''}<small>${fmtDate(x.at, true)} · ${nItems(cnt(x))}${x.by ? ' · ' + esc(x.by) : ''}</small></div>
      <button type="button" class="btn small primary" data-view="${x.id}">راجِع</button><button type="button" class="btn small" data-rm="${x.id}" title="حذف النسخة">حذف</button></li>`;
    await T.dialogBox({
      title: 'نسخ سبورة سورة ' + esc(s.name), wide: true, ok: null, cancel: 'إغلاق',
      body: `<button type="button" class="btn primary" data-savenow>${ico(I.snaps)}احفظ نسخة الآن</button>
        ${all.length ? `<ul class="snaps">${all.map(row).join('')}</ul>` : '<p class="muted">لا نسخ بعد. تُحفظ نسخة تلقائية لكل يوم تُستعمل فيه السبورة، ويمكنك حفظ نسخة باسم متى شئت.</p>'}`,
      onOpen: d => {
        $('[data-savenow]', d).onclick = () => { d.close(); saveSnapDialog(); };
        $$('[data-view]', d).forEach(b => b.onclick = async () => { d.close(); const x = await snapGet(b.dataset.view); if (x) viewSnap(x); else toast('تعذّر تحميل النسخة'); });
        $$('[data-rm]', d).forEach(b => b.onclick = async () => { await snapDel(b.dataset.rm); b.closest('li').remove(); toast('حُذفت النسخة'); });
      },
    });
  }
  function viewSnap(snap) {
    if (!snap) return;
    if (B.textBox) commitText();
    B.view = { snap, map: new Map(snap.items.map(it => [it.id, it])) }; B.liveCam = { ...B.cam };
    select(null); drawAll(); fitAll();
    $('.bd-page').classList.add('viewing');
    const vb = $('#bdViewbar');
    vb.innerHTML = `<span>📖 تراجع نسخة: <b>${esc(snap.name)}</b> — للقراءة فقط</span>
      <button class="btn small" data-v="restore" title="اجعل السبورة الحية مثل هذه النسخة">استعِد هذه النسخة</button>
      <button class="btn small primary" data-v="back">عودة إلى السبورة الحية</button>`;
    vb.hidden = false;
    $('[data-v=back]', vb).onclick = exitView;
    $('[data-v=restore]', vb).onclick = async () => {
      if (!await T.dialogBox({ title: 'استعادة النسخة؟', body: '<p>ستصبح السبورة الحية (عندك وعند الطرف الآخر) مثل هذه النسخة. تُحفظ نسخة من الحالية أولًا.</p>', ok: 'استعِد' })) return;
      const keep = snapOf(B.n, { id: 'snap-' + uid(), name: 'قبل الاستعادة — ' + fmtDate(Date.now(), true) });
      if (keep.items.length) { await dbPut('snaps', keep.id, keep); snapUp(keep); }
      const ids = new Set(snap.items.map(it => it.id));
      exitView();
      [...B.items.values()].filter(it => !it.del && !ids.has(it.id)).forEach(it => apply(del(it)));
      snap.items.forEach(it => apply(clone(it)));
      fitAll(); toast('استُعيدت النسخة', 3000);
    };
  }
  function exitView() {
    if (!B.view) return;
    B.view = null; $('.bd-page').classList.remove('viewing'); $('#bdViewbar').hidden = true;
    if (location.hash.includes('?snap=')) history.replaceState(null, '', '#/board/' + B.n);
    drawAll(); if (B.liveCam) { B.cam = B.liveCam; setCam(); }
  }
  async function renameVoice(it) {
    const f = await T.dialogBox({ title: 'اسم التسجيل', body: `<label class="dlg-field">الاسم<input name="label" value="${esc(it.label)}" maxlength="40"></label>`, ok: 'حفظ' });
    const l = f && (f.get('label') || '').trim(); if (l) apply({ ...clone(B.items.get(it.id) || it), label: l });
  }
  // أول فتح للسبورة بلا اسم: نسأل عنه مرة واحدة
  async function askNameOnce() {
    const st = T.state.settings; if (st.name || st.bdWelcomed) return;
    st.bdWelcomed = true; T.save();
    const f = await T.dialogBox({ title: 'ما اسمك؟', body: '<p>يظهر اسمك للطرف الآخر بجانب مؤشّرك وعلى تسجيلاتك الصوتية.</p>' + T.nameField(), ok: 'حفظ', cancel: 'لاحقًا' });
    const name = f && (f.get('name') || '').trim().slice(0, 24);
    if (name) setName(name);
  }
  function onKey(e) {
    if (!B.active || e.target.closest('input, textarea, select, dialog')) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); saveSnapDialog(); return; }
    if (B.view && e.code !== 'Space') { if (e.key === 'Escape') exitView(); return; }
    if (e.code === 'Space') { if (!spaceDown) { spaceDown = true; B.svg.classList.add('panning'); } e.preventDefault(); return; }
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && (k === 'z' || k === 'y')) { e.preventDefault(); (k === 'y' || e.shiftKey) ? undoRedo(B.redo, B.undo) : undoRedo(B.undo, B.redo); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Delete' || e.key === 'Backspace') { const it = B.sel && B.items.get(B.sel); if (it) { e.preventDefault(); apply(del(it)); } return; }
    const t = TOOLS.find(x => x[2].toLowerCase() === k || ({ 'ف': 'select', 'ح': 'pen', 'ن': 'text' }[e.key] === x[0]));
    if (t) setTool(t[0]);
  }
  document.addEventListener('keydown', onKey);
  document.addEventListener('keyup', e => { if (e.code === 'Space') { spaceDown = false; if (B.svg) B.svg.classList.remove('panning'); } });

  async function open(n, app, q = {}) {
    const s = T.bySurah(n); if (!s) { location.hash = '#/'; return; }
    B.n = s.n; B.active = true; B.items = new Map(); B.els = new Map(); B.undo = []; B.redo = []; B.sel = null;
    B.view = null; B.dirty = false;
    app.innerHTML = pageHTML(s);
    $('#topSlot').innerHTML = topHTML(s);
    bindPage(s);
    await document.fonts.ready;
    const sp = await pickSpace(q.sp);
    if (B.n !== s.n || !B.active) return;
    B.sp = sp; B.code = sp.code;
    const slot = $('#bdSpaceSlot'); if (slot) { slot.innerHTML = spaceSelect(sp, 'bdSpace', true); const sel = $('#bdSpace'); if (sel) sel.onchange = () => { T.state.settings.boardSpace = sel.value; T.save(); location.hash = `#/board/${s.n}?sp=${sel.value}`; }; }
    if (q.sp && sp.key === q.sp && T.state.settings.boardSpace !== sp.key) { T.state.settings.boardSpace = sp.key; T.save(); }
    let saved = await dbGet('boards', kb(s.n)).catch(() => null);
    // السبورة الخاصة الأولى ترث ما كان على سبورة الحلقة حين كان الربط واحدًا (قبل الفصل)
    if (!saved && sp.adopt) { const old = await dbGet('boards', kb(s.n, sp.adopt)).catch(() => null); if (old) { saved = old; await dbPut('boards', kb(s.n), old).catch(() => {}); dbDel('boards', kb(s.n, sp.adopt)).catch(() => {}); } }
    // ما حُفظ قبل الفصل بين الحلقات (برقم السورة وحده) تتبنّاه أول حلقة تفتحه، ثم يُحذف
    if (!saved) { saved = await dbGet('boards', s.n).catch(() => null); if (saved) { await dbPut('boards', kb(s.n), saved).catch(() => {}); dbDel('boards', s.n).catch(() => {}); } }
    if (B.n !== s.n || !B.active) return;
    (saved || []).forEach(it => B.items.set(it.id, it));
    drawAll();
    if (cams[s.n]) { B.cam = { ...cams[s.n] }; setCam(); } else fitAll();
    if (queued && queued.n === s.n) { addAyah(s.n, queued.ai); queued = null; }
    connect(s.n);
    cloudOpen(s.n);
    askNameOnce();
    if (q.snap) { const snap = await snapGet(q.snap); if (snap && B.n === s.n) viewSnap(snap); else if (!snap) toast('لم نجد هذه النسخة'); }
  }

  /* ── صفحة «السبورات»: كل السبورات ونسخها المحفوظة ── */
  async function renderBoards(app) {
    app.innerHTML = '<div class="boards-page"><p class="muted">جارٍ التحميل…</p></div>';
    const sp = await pickSpace(); B.sp = sp; B.code = sp.code;
    if (!location.hash.startsWith('#/boards')) return;
    const spq = B.spaces && B.spaces.length > 1 ? '?sp=' + sp.key : '', spq2 = spq ? '&sp=' + sp.key : '';
    const [snaps, lives, inCloud] = await Promise.all([
      allSnaps(),
      Promise.all(SURAHS_LIST().map(x => dbGet('boards', kb(x.n, sp.code)).then(v => v || (sp.adopt ? dbGet('boards', kb(x.n, sp.adopt)) : null)).then(v => v || dbGet('boards', x.n)).then(v => [x.n, (v || []).filter(it => !it.del).length]).catch(() => [x.n, 0]))),
      cloud(sp).then(c => c ? pageAll(() => c.sb.from('board_items').select('surah').eq('owner_id', c.owner).eq('space', c.space).eq('del', false).order('surah').order('id')) : []).catch(() => []),
    ]);
    if (!location.hash.startsWith('#/boards')) return;
    const liveCount = Object.fromEntries(lives), cc = {};
    inCloud.forEach(r => cc[r.surah] = (cc[r.surah] || 0) + 1);
    for (const k in cc) liveCount[k] = Math.max(liveCount[k] || 0, cc[k]);
    const by = {}; (snaps || []).forEach(x => (by[x.n] ||= []).push(x));
    const used = SURAHS_LIST().filter(x => liveCount[x.n] || by[x.n]);
    const total = (snaps || []).length;
    const row = x => `<li><a class="snap-main" href="#/board/${x.n}?snap=${encodeURIComponent(x.id)}${spq2}" title="افتح النسخة للمراجعة">
        <b>${esc(x.name)}</b>${x.auto ? '<em>تلقائية</em>' : ''}<small>${fmtDate(x.at, true)} · ${nItems(cnt(x))}${x.by ? ' · ' + esc(x.by) : ''}</small></a>
        <a class="btn small primary" href="#/board/${x.n}?snap=${encodeURIComponent(x.id)}${spq2}">راجِع</a>
        <button class="btn small" data-rm="${esc(x.id)}" title="حذف النسخة">حذف</button></li>`;
    app.innerHTML = `
      <div class="boards-page">
        <div class="boards-head">
          <h1>السبورات</h1>
          <p class="muted">سبورة لكل سورة، ونسخة محفوظة لكل لقاء — للمراجعة متى شئت.${total ? ` لديك ${nCopies(total)}.` : ''}</p>
          ${spaceSelect(sp, 'bdsSpace')}
        </div>
        ${used.length ? used.map(x => {
          const list = (by[x.n] || []).sort((a, b) => b.at - a.at);
          return `<section class="card boards-card">
            <div class="boards-card-head">
              <h2>سورة ${esc(x.name)}</h2>
              <span class="muted">${liveCount[x.n] ? `على السبورة الآن ${nItems(liveCount[x.n])}` : 'السبورة فارغة الآن'}</span>
              <a class="btn small primary" href="#/board/${x.n}${spq}">افتح السبورة</a>
            </div>
            ${list.length ? `<ul class="snaps">${list.map(row).join('')}</ul>` : '<p class="muted">لا نسخ محفوظة لهذه السورة بعد.</p>'}
          </section>`;
        }).join('') : `<div class="card boards-empty"><h2>لا سبورات بعد</h2><p class="muted">افتح أي سورة ثم اضغط «السبورة» لتبدأ. تُحفظ تلقائيًا نسخة لكل يوم تستعملها فيه.</p><a class="btn primary" href="#/surah/${SURAHS_LIST()[0].n}">ابدأ بسورة ${esc(SURAHS_LIST()[0].name)}</a></div>`}
      </div>`;
    { const sel = $('#bdsSpace', app); if (sel) sel.onchange = () => { T.state.settings.boardSpace = sel.value; T.save(); renderBoards(app); }; }
    $$('[data-rm]', app).forEach(b => b.onclick = async () => {
      if (!await T.dialogBox({ title: 'حذف النسخة؟', body: '<p>لن تستطيع مراجعتها بعد الحذف.</p>', ok: 'احذف', danger: true })) return;
      await snapDel(b.dataset.rm); renderBoards(app); toast('حُذفت النسخة');
    });
  }
  const SURAHS_LIST = () => window.SURAHS || [];
  function leave() {
    if (!B.active) return;
    B.active = false; if (B.textBox) commitText();
    if (REC.mr) REC.mr.stop();
    AUD.pause(); clearTimeout(B.saveT); dbPut('boards', kb(B.n), [...B.items.values()]).catch(() => {});
    autoSnap(); cloudClose(); B.view = null;
    document.removeEventListener('pointerdown', B.closePicks);
    $('#topSlot').innerHTML = '';
    disconnect(); B.n = null;
  }
  // إغلاق التبويب أو إخفاؤه: نحفظ السبورة ونسخة اليوم
  addEventListener('visibilitychange', () => { if (document.hidden && B.active) { dbPut('boards', kb(B.n), [...B.items.values()]).catch(() => {}); autoSnap(); cloudFlush(); } });
  window.BOARD = { open, leave, renderBoards, spaceKey: () => (B.active && B.sp && B.spaces && B.spaces.length ? B.sp.key : null), queueAyah: (n, ai) => { queued = { n: +n, ai }; } };
})();
