/* ───────────── السبورة المدمجة ─────────────
 * سبورة لكل سورة داخل المنصة (#/board/N): رسم، أشكال، نص، بطاقات آيات حيّة، وشروح صوتية.
 * - الحفظ: IndexedDB على كل جهاز (العناصر + التسجيلات الصوتية).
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
    const r = indexedDB.open('tarteel-board', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('boards'); r.result.createObjectStore('audio'); };
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  });
  const store = (name, mode, f) => idb().then(d => new Promise((ok, no) => {
    const t = d.transaction(name, mode), req = f(t.objectStore(name));
    t.oncomplete = () => ok(req && req.result); t.onerror = () => no(t.error);
  }));
  const dbGet = (st, k) => store(st, 'readonly', s => s.get(k));
  const dbPut = (st, k, v) => store(st, 'readwrite', s => s.put(v, k));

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
  const live = () => [...B.items.values()].filter(it => !it.del).sort((a, b) => a.z - b.z || (a.id > b.id ? 1 : -1));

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
      it.text.split('\n').forEach((line, i) => { const sp = svgEl('tspan', { x: 0, dy: i ? it.s * 1.5 : it.s }); sp.textContent = line || ' '; t.append(sp); });
      g.append(t);
    } else if (it.t === 'ayah') {
      const s = T.bySurah(it.n);
      const fo = svgEl('foreignObject', { width: it.w, height: it.h });
      fo.innerHTML = `<div xmlns="http://www.w3.org/1999/xhtml" class="bd-card">${s ? T.ayahCardHTML(s, it.ai, it.mode, it.wajh) : ''}</div>`;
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
      const after = [...B.els.entries()].find(([id]) => { const o = B.items.get(id); return o && (o.z > it.z || (o.z === it.z && id > it.id)); });
      after ? B.layer.insertBefore(g, after[1]) : B.layer.append(g);
    }
    B.els.set(it.id, g);
    if (B.sel === it.id) showSel();
  }
  const fmtDur = ms => { const s = Math.round(ms / 1000); return AR(Math.floor(s / 60)) + ':' + AR(String(s % 60).padStart(2, '0')); };
  function drawAll() { B.layer.textContent = ''; B.els.clear(); live().forEach(draw); showSel(); }

  /* ── تطبيق التغييرات ── */
  function apply(it, { remote = false, undoable = true, quiet = false } = {}) {
    const prev = B.items.get(it.id);
    if (remote && !newer(it, prev)) return false;
    if (!remote) { it.v = Math.max(Date.now(), prev ? prev.v + 1 : 0); it.by = ME; }
    B.items.set(it.id, it);
    draw(it);
    if (!remote && undoable) { B.undo.push({ before: prev ? clone(prev) : null, after: clone(it) }); B.redo = []; }
    if (!quiet) { if (!remote) send({ type: 'op', it }); persist(); }
    if (it.del && B.sel === it.id) select(null);
    return true;
  }
  const clone = o => JSON.parse(JSON.stringify(o));
  const del = it => ({ id: it.id, z: it.z, del: true });
  function persist() { clearTimeout(B.saveT); const n = B.n; const snap = [...B.items.values()]; B.saveT = setTimeout(() => dbPut('boards', n, snap).catch(() => {}), 300); }
  function undoRedo(from, to) {
    const op = from.pop(); if (!op) return;
    const target = from === B.undo ? op.before : op.after;
    const cur = B.items.get(op.after.id);
    const next = target ? clone(target) : del(op.after);
    next.v = Math.max(Date.now(), (cur ? cur.v : 0) + 1); next.by = ME;
    B.items.set(next.id, next); draw(next); send({ type: 'op', it: next }); persist();
    to.push(op);
  }

  /* ── الإحداثيات والكاميرا ── */
  function toWorld(cx, cy) { const r = B.svg.getBoundingClientRect(); return [(cx - r.left - B.cam.x) / B.cam.z, (cy - r.top - B.cam.y) / B.cam.z]; }
  function setCam() { B.cam_g.setAttribute('transform', `translate(${B.cam.x},${B.cam.y}) scale(${B.cam.z})`); cams[B.n] = { ...B.cam }; const zl = $('#bdZoom'); if (zl) zl.textContent = AR(Math.round(B.cam.z * 100)) + '٪'; updateGrid(); }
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
    const it = B.sel && B.items.get(B.sel); if (!it || it.del) return;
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
    const tool = (e.button === 1 || spaceDown) ? 'hand' : B.tool;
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
  function addAyah(n, ai, at) {
    const s = T.bySurah(n); if (!s) return;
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
    const rec = await dbGet('audio', it.aid).catch(() => null);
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
      sendAudio(aid);
    };
    mr.start(); btn.classList.add('rec'); send({ type: 'rec', on: true });
    REC.timer = setInterval(() => { btn.querySelector('span').textContent = 'إيقاف ' + fmtDur(Date.now() - REC.t0); }, 250);
    btn.querySelector('span').textContent = 'إيقاف ' + fmtDur(0);
  }

  /* ── الاتصال المباشر (PeerJS) ── */
  const NET = { peer: null, conns: new Set(), host: false, room: '', retry: 0, alive: false, cursors: new Map() };
  const hex = b => b.toString(16).padStart(2, '0');
  function status(kind, text) {
    const e = $('#bdNet'); if (e) { e.className = 'bd-net ' + kind; e.querySelector('span').textContent = text; }
    const inv = $('#bdInvite'); if (inv) inv.classList.toggle('primary', kind === 'wait' && NET.host && !NET.conns.size);
  }
  function send(msg, except) { NET.conns.forEach(c => { if (c !== except && c.open) try { c.send(msg); } catch (e) { /* يتجاهل */ } }); }
  async function connect(n) {
    if (!window.Peer) { status('off', 'المشاركة غير متاحة — السبورة محفوظة على جهازك'); return; }
    if (!crypto.subtle) { status('off', 'المشاركة تحتاج https'); return; }
    NET.alive = true;
    NET.room = 'tarteel-' + [...(await T.sha(`tarteel-board|${T.boardCode()}|${n}`)).slice(0, 12)].map(hex).join('');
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
      else if (['network', 'server-error', 'socket-error', 'socket-closed', 'browser-incompatible'].includes(err.type)) { status('off', 'لا اتصال بالإنترنت — السبورة محفوظة على جهازك'); later(n); }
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
      (m.items || []).forEach(it => { if (it && it.id && newer(it, B.items.get(it.id))) { B.items.set(it.id, it); changed = true; } });
      if (changed) { drawAll(); persist(); }
      fetchMissingAudio();
    } else if (m.type === 'op' && m.it && m.it.id) {
      if (apply(m.it, { remote: true, quiet: !!m.live })) { if (!m.live) persist(); if (m.it.t === 'voice' && !m.live) fetchMissingAudio(); }
    } else if (m.type === 'cur') showCursor(c.peer, c.peerName, m.x, m.y);
    else if (m.type === 'getAudio') sendAudio(m.aid, c);
    else if (m.type === 'audio' && m.aid && m.buf) dbPut('audio', m.aid, { mime: m.mime, buf: m.buf }).catch(() => {});
    else if (m.type === 'rec') remoteRec(c, !!m.on);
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
    const rec = await dbGet('audio', aid).catch(() => null); if (!rec) return;
    const msg = { type: 'audio', aid, mime: rec.mime, buf: rec.buf };
    to ? to.send(msg) : send(msg);
  }
  async function fetchMissingAudio() {
    for (const it of live()) if (it.t === 'voice' && !(await dbGet('audio', it.aid).catch(() => null))) send({ type: 'getAudio', aid: it.aid });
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
  function pageHTML(s) {
    const st = T.state.settings;
    return `
      <div class="bd-page">
        <div class="bd-head">
          <a class="btn small" href="#/surah/${s.n}">→ سورة ${esc(s.name)}</a>
          <h1>سبورة سورة ${esc(s.name)}</h1>
          <div class="bd-net wait" id="bdNet"><i></i><span>جارٍ الاتصال…</span></div>
          <label class="bd-name">اسمك: <input id="bdName" value="${esc(st.name || '')}" placeholder="مثلًا: المعلّم" maxlength="24"></label>
          <button class="btn small" id="bdInvite" title="أرسل هذا الرابط إلى معلّمك مرة واحدة ليفتح السبورات نفسها">رابط الدعوة</button>
          <button class="btn small" id="bdExc" title="فتح سبورة Excalidraw الخارجية لهذه السورة">Excalidraw ↗</button>
        </div>
        <div class="bd-remote" id="bdRemote" hidden></div>
        <div class="bd-main${st.bdSide === false ? ' noside' : ''}" id="bdMain">
          <aside class="bd-side card">
            <h3>آيات السورة</h3>
            <p class="muted">اضغط على آية لإضافتها إلى السبورة بألوان العرض الحالي.</p>
            <div class="bd-ayat">${s.ayat.map((_, ai) => `<button data-add="${ai}"><b>${AR(ai + 1)}</b><span class="q">${esc(T.segsFor(s, st.wajh)[ai].map(o => o.text).join(''))}</span></button>`).join('')}</div>
            <h3>شرح صوتي</h3>
            <button class="btn bd-rec" id="bdRec">${ico('<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0014 0M12 18v3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>')}<span>سجّل شرحًا</span></button>
            <p class="muted">يظهر التسجيل على السبورة، ويستمع إليه الطرف الآخر بالضغط عليه.</p>
          </aside>
          <section class="bd-board">
            <div class="bd-tools">
              <div class="bd-group"><button id="bdSide" title="إظهار/إخفاء قائمة الآيات">${ico('<path d="M4 5h16v14H4zM15 5v14" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>')}</button></div>
              <div class="bd-group">${TOOLS.map(([id, l, k, p]) => `<button data-tool="${id}" title="${l} (${k})" class="${B.tool === id ? 'on' : ''}">${ico(p)}</button>`).join('')}</div>
              <div class="bd-group">${COLORS.map(c => `<button data-color="${c}" class="sw ${B.color === c ? 'on' : ''}" style="--c:${c}" title="لون"></button>`).join('')}</div>
              <div class="bd-group">${WIDTHS.map(w => `<button data-width="${w}" class="${B.width === w ? 'on' : ''}" title="سُمك"><i style="width:${w + 3}px;height:${w + 3}px"></i></button>`).join('')}</div>
              <div class="bd-group">
                <button id="bdUndo" title="تراجع (Ctrl+Z)">${ico('<path d="M9 7l5-4M9 7l5 4M9 7h6a6 6 0 010 12H8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>')}</button>
                <button id="bdRedo" title="إعادة (Ctrl+Y)">${ico('<path d="M15 7l-5-4M15 7l-5 4M15 7H9a6 6 0 000 12h7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>')}</button>
                <button id="bdDel" title="حذف المحدَّد (Delete)" disabled>${ico('<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>')}</button>
              </div>
              <div class="bd-group">
                <button data-zoom="-1" title="تصغير">−</button><span id="bdZoom" class="bd-zoom"></span><button data-zoom="1" title="تكبير">+</button>
                <button id="bdFit" title="إظهار الكل">${ico('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none" stroke="currentColor" stroke-width="2"/>')}</button>
                <button id="bdClear" title="مسح السبورة">مسح</button>
                <button id="bdFull" title="ملء الشاشة">${ico('<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>')}</button>
                <button id="bdHelp" title="نصائح سريعة">؟</button>
              </div>
            </div>
            <div class="bd-wrap" id="bdWrap">
              <div class="bd-tips" id="bdTips" ${st.bdTipsSeen ? 'hidden' : ''}>
                <button class="bd-x" id="bdTipsX" title="إغلاق">×</button>
                <h4>نصائح سريعة</h4>
                <ul>
                  <li>اختر <b>القلم</b> وارسم؛ يراه الطرف الآخر وأنت ترسم، ويرى مؤشّرك واسمك.</li>
                  <li>أضف <b>آية</b> من القائمة، واضغط ▶ على بطاقتها لسماع التلاوة.</li>
                  <li><b>سجّل شرحًا</b> صوتيًا ليُسمع نطق الكلمة أو الحكم متى شاء.</li>
                  <li>حرّك السبورة بـ <kbd>مسافة</kbd> + السحب، وكبّر بـ <kbd>Ctrl</kbd> + العجلة. تراجع بـ <kbd>Ctrl+Z</kbd>.</li>
                  <li>انقر مرتين على نص أو تسجيل لتعديله.</li>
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
  function setTool(t) { B.tool = t; if (B.textBox) commitText(); $$('[data-tool]').forEach(b => b.classList.toggle('on', b.dataset.tool === t)); B.svg.setAttribute('class', 'bd-svg tool-' + t); if (t !== 'select') select(null); }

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
    $$('[data-color]').forEach(b => b.onclick = () => {
      B.color = b.dataset.color; $$('[data-color]').forEach(x => x.classList.toggle('on', x === b));
      const it = B.sel && B.items.get(B.sel); if (it && 'c' in it) apply({ ...clone(it), c: B.color });
      if (['select', 'hand', 'eraser'].includes(B.tool)) { if (!it) setTool('pen'); }
    });
    $$('[data-width]').forEach(b => b.onclick = () => { B.width = +b.dataset.width; $$('[data-width]').forEach(x => x.classList.toggle('on', x === b)); });
    $('#bdUndo').onclick = () => undoRedo(B.undo, B.redo);
    $('#bdRedo').onclick = () => undoRedo(B.redo, B.undo);
    $('#bdDel').onclick = () => { const it = B.sel && B.items.get(B.sel); if (it) apply(del(it)); };
    $$('[data-zoom]').forEach(b => b.onclick = () => zoomAt(+b.dataset.zoom > 0 ? 1.25 : .8));
    $('#bdFit').onclick = fitAll;
    $('#bdClear').onclick = async () => {
      if (!live().length) return;
      if (await T.dialogBox({ title: 'مسح السبورة؟', body: '<p>سيُمسح كل ما على سبورة هذه السورة عندك وعند الطرف الآخر. يمكنك التراجع بـ Ctrl+Z.</p>', ok: 'امسح الكل', danger: true })) live().forEach(it => apply(del(it)));
    };
    $('#bdSide').onclick = () => { const m = $('#bdMain'); m.classList.toggle('noside'); T.state.settings.bdSide = !m.classList.contains('noside'); T.save(); };
    $('#bdFull').onclick = () => { const pg = $('.bd-page'); document.fullscreenElement ? document.exitFullscreen() : pg.requestFullscreen && pg.requestFullscreen().catch(() => {}); };
    $('#bdHelp').onclick = () => { $('#bdTips').hidden = !$('#bdTips').hidden; };
    $('#bdTipsX').onclick = () => { $('#bdTips').hidden = true; T.state.settings.bdTipsSeen = true; T.save(); };
    $$('[data-add]').forEach(b => b.onclick = () => addAyah(s.n, +b.dataset.add));
    $('#bdRec').onclick = toggleRecord;
    $('#bdName').onchange = e => { T.state.settings.name = e.target.value.trim(); T.save(); send({ type: 'name', name: T.state.settings.name }); };
    $('#bdInvite').onclick = () => T.copyText(T.inviteLink(s.n), 'نُسخ رابط الدعوة — أرسله إلى معلّمك ليفتحه مرة واحدة');
    $('#bdExc').onclick = () => T.openBoard(s.n);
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
    if (name) { st.name = name; T.save(); const i = $('#bdName'); if (i) i.value = name; send({ type: 'name', name }); }
  }
  function onKey(e) {
    if (!B.active || e.target.closest('input, textarea, select, dialog')) return;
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

  async function open(n, app) {
    const s = T.bySurah(n); if (!s) { location.hash = '#/'; return; }
    B.n = s.n; B.active = true; B.items = new Map(); B.els = new Map(); B.undo = []; B.redo = []; B.sel = null;
    app.innerHTML = pageHTML(s);
    bindPage(s);
    await document.fonts.ready;
    const saved = await dbGet('boards', s.n).catch(() => null);
    if (B.n !== s.n || !B.active) return;
    (saved || []).forEach(it => B.items.set(it.id, it));
    drawAll();
    if (cams[s.n]) { B.cam = { ...cams[s.n] }; setCam(); } else fitAll();
    if (queued && queued.n === s.n) { addAyah(s.n, queued.ai); queued = null; }
    connect(s.n);
    askNameOnce();
  }
  function leave() {
    if (!B.active) return;
    B.active = false; if (B.textBox) commitText();
    if (REC.mr) REC.mr.stop();
    AUD.pause(); clearTimeout(B.saveT); dbPut('boards', B.n, [...B.items.values()]).catch(() => {});
    disconnect(); B.n = null;
  }
  window.BOARD = { open, leave, queueAyah: (n, ai) => { queued = { n: +n, ai }; } };
})();
