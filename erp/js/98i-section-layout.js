/* ============================================================
   ✥ Arrange & resize the section blocks of every page (desktop)
   • every block with a title — the cards of the ERP screens (Website traffic, Finance, Shop …) and the cards / sections
     of the classic pages — gets a ⠿ handle (drag it onto another block to move it), a bar on the left and right edges
     (drag left / right = width), a bar on the bottom edge (drag up / down = height) and a ◢ corner (both).
     Double-click a bar or the corner to give the block back its normal size.
   • LOCKED by default: the handles only appear after the "⤢ Resize sections" button in the top bar (or ☰ Sections → Resize sections)
     is pressed; "✅ Done", Esc or opening another page locks it again. Saved layouts always apply.
   • ERP screens: the width moves in twelfths of the page (from 1/6 to full width); classic pages: in 5 % steps
     (20 % … full width). Narrower blocks sit side by side.
   • remembered per user's browser, per page and per block title. "☰ Sections → ↺ Reset the layout of this page" undoes it.
   ============================================================ */
(function () {
  if (window.ORBIT_SL) return;
  const Q = s => document.querySelector(s), QA = (s, r) => [...(r || document).querySelectorAll(s)];
  const KEY = () => (typeof LS_BASE !== 'undefined' ? LS_BASE : 'orbit') + '_sl_';
  const rd = k => { try { return JSON.parse(localStorage.getItem(KEY() + k) || 'null') || { o: [], s: {} }; } catch (e) { return { o: [], s: {} }; } };
  const wr = (k, v) => { try { if (!v.o.length && !Object.keys(v.s).length) localStorage.removeItem(KEY() + k); else localStorage.setItem(KEY() + k, JSON.stringify(v)); } catch (e) { } };
  const SEC = '.wm-sec,.rp-sec,.wd-sec,.md-sec,.g5-sec,.dv-sec,.pg-sec,section.sx';
  const SKIP = '[id$="Modal"],#tblExpandOverlay,.fd-modal,.md-ov,.modal,.overlay,#sxMenu,table';
  const G = 12;   /* ERP screens: the width moves in twelfths of the page */

  const css = document.createElement('style'); css.textContent = `
.sl-blk{position:relative!important}
body:not(.sl-edit) .sl-grip,body:not(.sl-edit) .sl-rz,body:not(.sl-edit) .sl-ex{display:none!important}
body.sl-edit .sl-blk{outline:1.5px dashed rgba(109,93,246,.55);outline-offset:2px}body.sl-edit .sl-grip{opacity:1}body.sl-edit .sl-rz{opacity:.9}body.sl-edit .sl-ex{opacity:.45}
#slBtn{width:auto;padding:0 10px;font-size:13px;white-space:nowrap}body.sl-edit #slBtn{background:#6d5df6!important;color:#fff!important;border-color:#6d5df6!important}
#slBar{position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:2147483500;display:flex;align-items:center;gap:10px;padding:9px 12px 9px 16px;border-radius:14px;background:#0b1230;color:#fff;font:600 13px system-ui,sans-serif;box-shadow:0 14px 34px rgba(0,0,0,.35)}
#slBar button{border:0;border-radius:9px;padding:7px 12px;font:700 12.5px system-ui,sans-serif;cursor:pointer}#slBar .d{background:#22c55e;color:#062b14}#slBar .r{background:rgba(255,255,255,.14);color:#fff}
.sl-grip{cursor:grab;user-select:none;touch-action:none;display:inline-grid;place-items:center;width:22px;height:22px;margin-inline-end:6px;border-radius:6px;color:var(--gray-500,#94a3b8);font-size:15px;line-height:1;vertical-align:middle;opacity:0;transition:opacity .15s;flex:none}
.sl-blk:hover>.sl-grip,.sl-blk:hover>*>.sl-grip,.sl-blk:hover>*>*>.sl-grip,.sl-grip:focus{opacity:1}.sl-grip:hover{background:var(--gray-100,#eef2f7);color:var(--gray-800,#1e293b)}
.sl-rz{position:absolute;right:2px;bottom:2px;width:16px;height:16px;cursor:nwse-resize;touch-action:none;opacity:0;transition:opacity .15s;z-index:3;
  background:linear-gradient(135deg,transparent 0 45%,var(--gray-400,#94a3b8) 45% 52%,transparent 52% 64%,var(--gray-400,#94a3b8) 64% 71%,transparent 71% 83%,var(--gray-400,#94a3b8) 83% 90%,transparent 90%)}
.sl-blk:hover>.sl-rz{opacity:1}
.sl-ex{position:absolute;z-index:2;touch-action:none;opacity:0;transition:opacity .15s}.sl-ex::after{content:"";position:absolute;border-radius:3px;background:#6d5df6}
.sl-ex.r,.sl-ex.l{top:12px;bottom:12px;width:10px;cursor:ew-resize}.sl-ex.r{right:-5px}.sl-ex.l{left:-5px}.sl-ex.r::after,.sl-ex.l::after{left:3px;top:50%;width:4px;height:44px;margin-top:-22px}
.sl-ex.b{left:12px;right:22px;bottom:-5px;height:10px;cursor:ns-resize}.sl-ex.b::after{top:3px;left:50%;height:4px;width:44px;margin-left:-22px}
.sl-blk:hover>.sl-ex{opacity:.55}.sl-ex:hover{opacity:1!important}
.sl-blk.sl-h{overflow:auto}
.sl-drag{opacity:.45}.sl-over{outline:2px dashed #6d5df6!important;outline-offset:3px}
.sl-ghost{position:fixed;z-index:2147483600;pointer-events:none;padding:8px 14px;border-radius:10px;background:#0b1230;color:#fff;font:600 13px system-ui,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.3)}
.sl-tip{position:fixed;z-index:2147483600;pointer-events:none;padding:4px 9px;border-radius:7px;background:#0b1230;color:#fff;font:600 12px system-ui,sans-serif}
.sl-flex{display:flex!important;flex-wrap:wrap;gap:16px;align-items:flex-start}.sl-flex>*{flex:1 1 100%;min-width:0}.sl-flex>.sl-blk{margin-left:0!important;margin-right:0!important}
body.mob-on .sl-grip,body.mob-on .sl-rz,body.mob-on .sl-ex{display:none!important}
@media (max-width:900px),(pointer:coarse){.sl-grip,.sl-rz,.sl-ex{display:none!important}}`;
  document.head.appendChild(css);

  const on = () => innerWidth > 900 && !document.body.classList.contains('mob-on') && !window.ORBIT_MOBILE;
  const txt = h => (h ? h.textContent : '').replace(/[⠿◢▾▸]|Hide|Show/g, '').replace(/\s+/g, ' ').trim().slice(0, 50);

  /* ---------- find the blocks of the page on screen ---------- */
  function titleEl(b) {
    if (b.matches('.mb-card')) return b.querySelector(':scope>h3');
    if (b.matches('.card,.ro-card')) return b.querySelector(':scope>.card-header .card-title,:scope>.card-header h2,:scope>.card-header h3,:scope>.card-title,:scope>h2,:scope>h3');
    return [...b.children].find(c => /^H[1-6]$/.test(c.tagName) || /(^|\s)(card-title|sec-title|sec-h|sx-h)(\s|$)/.test(c.className)) || null;
  }
  function hosts() {
    const v = Q('.view.active'); if (!v) return [];
    const M = new Map(), add = b => { const h = b.parentElement; if (!h || b.closest(SKIP) || !titleEl(b) || !txt(titleEl(b))) return; if (!M.has(h)) M.set(h, []); M.get(h).push(b); };
    const dock = v.querySelector('#mob.ei-dock .mb-body');
    if (dock) [...dock.children].filter(c => c.matches('.mb-card')).forEach(add);
    QA('.card,.ro-card,' + SEC, v).forEach(b => { if (b.closest('#mob')) return; add(b); });
    return [...M.entries()].filter(([h, bs]) => bs.length >= 2 || h.matches('.mb-body,.view')).map(([h, bs]) => ({ h, bs, grid: getComputedStyle(h).display === 'grid' }));
  }
  function hostKey(h) {
    const v = h.closest('.view'), id = v ? v.id : 'page';
    if (h.matches('.mb-body')) { let s = ''; try { s = (window.MOBA && MOBA.S && MOBA.S.page) || ''; } catch (e) { } return id + '|' + s; }
    const all = hosts().map(x => x.h).filter(x => !x.matches('.mb-body')); return id + '|' + Math.max(0, all.indexOf(h)) + '|' + (h.id || h.className.split(' ')[0] || h.tagName);
  }
  const cols = h => { const t = getComputedStyle(h).gridTemplateColumns; return t && t !== 'none' ? t.split(' ').filter(Boolean).length : 1; };

  /* ---------- apply what is saved ---------- */
  /* ERP screens: the page grid becomes 12 fine columns as soon as one block has its own width; every other block keeps the width it had */
  function gridFine(H, st) {
    const here = new Set(H.bs.map(b => txt(titleEl(b)))), want = Object.entries(st.s).some(([k, z]) => z.c && here.has(k));
    if (!want) { if (H.h.dataset.slg) { H.h.style.gridTemplateColumns = ''; [...H.h.children].forEach(c => { if (c.dataset.sln) { c.style.gridColumn = ''; delete c.dataset.sln; } }); delete H.h.dataset.slg; } return; }
    H.h.style.gridTemplateColumns = ''; [...H.h.children].forEach(c => { if (c.dataset.sln) { c.style.gridColumn = ''; } });
    const hw = H.h.getBoundingClientRect().width || 1, n0 = cols(H.h), sp = new Map();
    [...H.h.children].forEach(c => { if (c.nodeType !== 1 || getComputedStyle(c).display === 'none' || /^(STYLE|SCRIPT)$/.test(c.tagName)) return; const w = c.getBoundingClientRect().width; sp.set(c, Math.max(1, Math.min(G, Math.round(w / hw * G)))); });
    H.h.style.gridTemplateColumns = 'repeat(' + G + ',minmax(0,1fr))'; H.h.dataset.slg = n0;
    sp.forEach((n, c) => { c.style.gridColumn = 'span ' + n; c.dataset.sln = n; });
  }
  function applySize(H, b, sz) {
    if (H.grid) { if (sz && sz.c) { b.style.gridColumn = 'span ' + Math.max(2, Math.min(G, sz.c)); b.dataset.sln = sz.c; } }
    else b.style.flex = sz && sz.w && +sz.w < 100 ? '0 0 calc(' + sz.w + '% - 16px)' : '';
    b.style.height = sz && sz.h ? sz.h + 'px' : ''; b.classList.toggle('sl-h', !!(sz && sz.h));
  }
  function apply(H) {
    const k = hostKey(H.h), st = rd(k); H.k = k;
    if (st.o.length) {   /* put the blocks back in the saved order, in the places blocks already take (other content stays where it is) */
      const cur = H.bs.slice(), want = cur.slice().sort((a, b) => { const ia = st.o.indexOf(txt(titleEl(a))), ib = st.o.indexOf(txt(titleEl(b))); return (ia < 0 ? 1e3 + cur.indexOf(a) : ia) - (ib < 0 ? 1e3 + cur.indexOf(b) : ib); });
      if (want.some((b, i) => b !== cur[i])) { const marks = cur.map(b => { const m = document.createComment('sl'); b.before(m); return m; }); want.forEach((b, i) => marks[i].after(b)); marks.forEach(m => m.remove()); H.bs = want; }
    }
    Object.values(st.s).forEach(z => { if (z.w != null && H.grid && !z.c) { z.c = z.w === 'f' ? G : Math.round(+z.w * G / Math.max(1, cols(H.h))); delete z.w; } });   /* layouts saved by build 552 */
    if (H.grid) gridFine(H, st); else H.h.classList.toggle('sl-flex', Object.values(st.s).some(z => z.w && +z.w < 100));
    H.bs.forEach(b => applySize(H, b, st.s[txt(titleEl(b))]));
  }

  /* ---------- handles ---------- */
  function decorate(H) {
    H.bs.forEach(b => {
      b.classList.add('sl-blk'); const t = titleEl(b);
      const many = H.bs.length > 1; if (!many && t) { const g0 = t.querySelector(':scope>.sl-grip'); if (g0) g0.remove(); }
      if (many && t && !t.querySelector('.sl-grip')) { const g = document.createElement('span'); g.className = 'sl-grip'; g.textContent = '⠿'; g.title = 'Drag to move this block'; g.tabIndex = -1; t.prepend(g); g.addEventListener('pointerdown', e => drag(e, b)); g.addEventListener('click', e => { e.stopPropagation(); e.preventDefault(); }); }
      if (!b.querySelector(':scope>.sl-rz')) { const r = document.createElement('i'); r.className = 'sl-rz'; r.title = 'Drag to resize · double-click for the normal size'; b.appendChild(r);
        r.addEventListener('pointerdown', e => resize(e, b, 'xy')); r.addEventListener('dblclick', e => { e.stopPropagation(); const H2 = find(b); if (!H2) return; const st = rd(H2.k); delete st.s[txt(titleEl(b))]; wr(H2.k, st); apply(H2); }); }
      ['r', 'l', 'b'].forEach(m => { if (b.querySelector(':scope>.sl-ex.' + m)) return; const x = document.createElement('i'); x.className = 'sl-ex ' + m; x.title = m === 'b' ? 'Drag up or down to change the height' : 'Drag left or right to change the width';
        x.addEventListener('pointerdown', e => resize(e, b, m === 'b' ? 'y' : m === 'l' ? 'lx' : 'x')); x.addEventListener('dblclick', e => { e.stopPropagation(); b.querySelector(':scope>.sl-rz').dispatchEvent(new MouseEvent('dblclick', { bubbles: false })); }); b.appendChild(x); });
    });
  }
  const find = b => { const H = hosts().find(x => x.bs.includes(b)); if (H) H.k = hostKey(H.h); return H; };

  function drag(e, b) {
    if (e.button || !editing()) return; e.preventDefault(); e.stopPropagation(); const H = find(b); if (!H) return;
    const gh = document.createElement('div'); gh.className = 'sl-ghost'; gh.textContent = '⠿ ' + txt(titleEl(b)); document.body.appendChild(gh); b.classList.add('sl-drag'); document.body.style.cursor = 'grabbing';
    let over = null, after = false;
    const mv = ev => { gh.style.left = ev.clientX + 14 + 'px'; gh.style.top = ev.clientY + 10 + 'px';
      const el = document.elementFromPoint(ev.clientX, ev.clientY), t = el && H.bs.find(x => x !== b && x.contains(el));
      if (over && over !== t) over.classList.remove('sl-over'); over = t || null;
      if (over) { over.classList.add('sl-over'); const r = over.getBoundingClientRect(); after = H.grid ? (ev.clientX > r.left + r.width / 2 || ev.clientY > r.bottom - 12) : ev.clientY > r.top + r.height / 2; }
      if (ev.clientY < 70) scrollBy(0, -18); else if (ev.clientY > innerHeight - 50) scrollBy(0, 18); };
    const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); gh.remove(); b.classList.remove('sl-drag'); document.body.style.cursor = '';
      if (!over) return; over.classList.remove('sl-over');
      const order = H.bs.filter(x => x !== b), i = order.indexOf(over); order.splice(after ? i + 1 : i, 0, b);
      const st = rd(H.k); st.o = order.map(x => txt(titleEl(x))); wr(H.k, st); apply(H); };
    addEventListener('pointermove', mv); addEventListener('pointerup', up); mv(e);
  }

  function resize(e, b, mode) {
    if (e.button || !editing()) return; e.preventDefault(); e.stopPropagation(); const H = find(b); if (!H) return;
    const st = rd(H.k), k = txt(titleEl(b)); let sz = Object.assign({}, st.s[k] || {});
    if (H.grid && mode !== 'y' && !sz.c) { sz.c = Math.max(2, Math.round(b.getBoundingClientRect().width / H.h.getBoundingClientRect().width * G)); st.s[k] = sz; gridFine(H, st); applySize(H, b, sz); }
    if (!H.grid && mode !== 'y') H.h.classList.add('sl-flex');
    const hr = H.h.getBoundingClientRect(), br = b.getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY;
    const tip = document.createElement('div'); tip.className = 'sl-tip'; document.body.appendChild(tip); document.body.style.cursor = mode === 'y' ? 'ns-resize' : mode === 'xy' ? 'nwse-resize' : 'ew-resize'; document.body.style.userSelect = 'none';
    const mv = ev => { const lab = [];
      if (mode !== 'y') { const w = Math.max(160, mode === 'lx' ? br.width + (x0 - ev.clientX) : br.width + (ev.clientX - x0)), p = Math.min(100, w * 100 / hr.width);
        if (H.grid) { sz.c = Math.max(2, Math.min(G, Math.round(p * G / 100))); lab.push(sz.c >= G ? 'Full width' : Math.round(sz.c * 100 / G) + '% wide'); }
        else { const q = Math.max(20, Math.min(100, Math.round(p / 5) * 5)); sz.w = q; lab.push(q >= 100 ? 'Full width' : q + '% wide'); } }
      if (mode === 'y' || mode === 'xy') { if (Math.abs(ev.clientY - y0) > 12 || mode === 'y') sz.h = Math.max(90, Math.round(br.height + (ev.clientY - y0))); if (sz.h) lab.push(sz.h + ' px high'); }
      applySize(H, b, sz); tip.textContent = lab.join(' · '); tip.style.left = ev.clientX + 14 + 'px'; tip.style.top = ev.clientY + 12 + 'px'; };
    const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); tip.remove(); document.body.style.cursor = ''; document.body.style.userSelect = '';
      if (sz.w >= 100) delete sz.w; if (!sz.h) delete sz.h;
      if (Object.keys(sz).length) st.s[k] = sz; else delete st.s[k]; wr(H.k, st); apply(H); };
    addEventListener('pointermove', mv); addEventListener('pointerup', up);
  }

  /* ---------- reset (added to the "☰ Sections" menu) ---------- */
  function reset() { hosts().forEach(H => { try { localStorage.removeItem(KEY() + hostKey(H.h)); } catch (e) { } H.h.classList.remove('sl-flex'); if (H.h.dataset.slg) { H.h.style.gridTemplateColumns = ''; [...H.h.children].forEach(c => { if (c.dataset.sln) { c.style.gridColumn = ''; delete c.dataset.sln; } }); delete H.h.dataset.slg; } H.bs.forEach(b => { b.style.gridColumn = ''; b.style.flex = ''; b.style.height = ''; b.classList.remove('sl-h'); }); });
    if (window.MOBA && MOBA.render) try { MOBA.render(); } catch (e) { } else setTimeout(run, 50); }
  document.addEventListener('click', () => setTimeout(() => { const m = Q('#sxMenu'); if (m && !m.querySelector('[data-sl]')) { const e1 = document.createElement('button'); e1.dataset.sl = 'e'; e1.textContent = editing() ? '✅ Done resizing sections' : '⤢ Resize sections (and move them)'; e1.addEventListener('click', () => { setEdit(!editing()); m.remove(); }); m.appendChild(e1);
    const b = document.createElement('button'); b.dataset.sl = '1'; b.textContent = '↺ Reset the layout of this page (order & sizes)'; b.addEventListener('click', () => { reset(); m.remove(); }); m.appendChild(b); } }, 0), true);

  /* ---------- locked by default: the handles appear only after "✥ Layout" is pressed ---------- */
  const editing = () => document.body.classList.contains('sl-edit');
  function setEdit(onOff) {
    document.body.classList.toggle('sl-edit', !!onOff); const b = Q('#slBtn'); if (b) { b.textContent = onOff ? '✅ Done' : '⤢ Resize'; b.title = onOff ? 'Lock the sections again' : 'Resize and move the sections of this page'; }
    let bar = Q('#slBar'); if (onOff && !bar) { bar = document.createElement('div'); bar.id = 'slBar';
      bar.innerHTML = '<span>⤢ Resizing sections — drag the edges or ◢ of a section to resize it · drag ⠿ to move it</span><button type="button" class="r">↺ Reset this page</button><button type="button" class="d">✅ Done</button>';
      bar.querySelector('.r').addEventListener('click', () => { if (confirm('Put every block of this page back in its normal place and size?')) reset(); }); bar.querySelector('.d').addEventListener('click', () => setEdit(false)); document.body.appendChild(bar); }
    if (!onOff && bar) bar.remove(); if (onOff) run(); }
  function addBtn() { if (Q('#slBtn') || !on()) return; const a = Q('.topbar-actions'); if (!a) return; const b = document.createElement('button'); b.id = 'slBtn'; b.type = 'button'; b.className = 'icon-btn'; b.textContent = editing() ? '✅ Done' : '⤢ Resize'; b.title = 'Resize and move the sections of this page';
    b.addEventListener('click', e => { e.stopPropagation(); setEdit(!editing()); }); const rf = Q('#sectionRefreshBtn'); if (rf && rf.parentElement === a) a.insertBefore(b, rf); else a.appendChild(b); }
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && editing()) setEdit(false); });
  document.addEventListener('click', e => { const n = e.target.closest && e.target.closest('.nav-item'); if (n && editing()) setEdit(false); }, true);   /* opening another page locks it again */

  /* ---------- run after every change of the page ---------- */
  let busy = false;
  /* a page grid that kept the 12 fine columns from another tab of the same screen (its blocks were replaced) goes back to normal */
  function clean(HS) { QA('[data-slg]').forEach(h => { if (HS.some(H => H.h === h)) return; h.style.gridTemplateColumns = ''; [...h.children].forEach(c => { if (c.dataset.sln) { c.style.gridColumn = ''; delete c.dataset.sln; } }); delete h.dataset.slg; }); }
  function run() { if (busy || !on()) return; busy = true; try { addBtn(); const HS = hosts(); clean(HS); HS.forEach(H => { apply(H); decorate(H); }); } catch (e) { console.warn('[ORBIT] section layout', e); } busy = false; }
  let t = null; new MutationObserver(ms => { if (busy) return; if (ms.every(m => [...m.addedNodes, ...m.removedNodes].every(n => n.nodeType !== 1 || /(^|\s)sl-(grip|rz|ex|ghost|tip)(\s|$)/.test(n.className || '')))) return; clearTimeout(t); t = setTimeout(run, 120); })
    .observe(document.body, { childList: true, subtree: true });
  addEventListener('resize', () => { clearTimeout(t); t = setTimeout(run, 200); }); setTimeout(run, 1200);
  window.ORBIT_SL = { run, reset, hosts, edit: setEdit };
})();
