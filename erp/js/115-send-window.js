/* ============================================================
   🪟 SENDING WINDOWS — one frame for ✉ Share by e-mail, 💬 Send by WhatsApp and ⚙ My WhatsApp number
   · a title bar like the page header (icon tile, title, subtitle, accent line)
   · drag the title bar to move · drag any edge / corner to resize (minimum 420 × 300)
   · — minimise (docks at the bottom-left; click it to bring the window back) · ☐ maximise / ❐ restore (or double-click the title) · ✕ close
   · each window remembers its size and place on this browser; on a phone it simply fills the screen
   ============================================================ */
(function () {
  'use strict';
  if (window.ORBSW) return;
  const LSB = typeof LS_BASE !== 'undefined' ? LS_BASE : 'app', GK = id => LSB + '_sw_' + id;
  const Q = (s, r) => (r || document).querySelector(s);
  const MINW = 420, MINH = 300;
  const W = {
    wMailModal: { card: ':scope > .card', head: ':scope > .card-header', titleEl: '#wMailTitle', close: '#wMailClose', icon: '✉', sub: 'Send what is on screen — the table, the Excel file and your message', accent: '#38bdf8', w: 680, h: 640 },
    waShare: { card: ':scope > .wa-c', head: ':scope > .wa-h', close: '[data-wa=x]', icon: '💬', sub: 'Send the report from your own WhatsApp number', accent: '#22c55e', w: 820, h: 720 },
    ibNew: { card: ':scope > .in-card', head: ':scope > .in-h0', close: '[data-n=x]', icon: '✉', sub: 'Sent from your own Microsoft 365 mailbox', accent: '#818cf8', w: 780, h: 720 },
    ibPop: { card: ':scope > .ib-pc', head: ':scope > .ib-p0', close: '[data-pop=x]', icon: '📨', sub: 'Read and reply — opened from the Inbox', accent: '#0ea5e9', w: 860, h: 680 },
    waReg: { card: ':scope > .wa-c', head: ':scope > .wa-h', close: '[data-r=x]', icon: '⚙', sub: 'Your number for automatic sending — kept on this device only', accent: '#22c55e', w: 660, h: 640 }
  };
  const css = document.createElement('style'); css.id = 'swCss';
  css.textContent = `
.sw-ov{padding:0!important;align-items:flex-start!important;justify-content:flex-start!important}
.sw-ov.sw-mini{background:transparent!important;pointer-events:none}
.sw-win{position:fixed!important;margin:0!important;max-width:none!important;max-height:none!important;display:flex!important;flex-direction:column;overflow:visible!important;padding:0!important;border-radius:16px!important;border:1px solid rgba(15,23,42,.18)!important;background:var(--card,#fff)!important;box-shadow:0 30px 80px -20px rgba(2,6,23,.65),0 0 0 1px rgba(255,255,255,.04)!important;pointer-events:auto}
.sw-head{flex:none;border-radius:15px 15px 0 0;display:flex;align-items:center;gap:12px;padding:12px 8px 12px 16px;background:var(--acc-grad,linear-gradient(120deg,#0f2a47,#1e3a8a 55%,#1d4ed8));color:#fff;cursor:move;user-select:none;border-bottom:3px solid var(--sw-acc,#22c55e);touch-action:none}
.sw-ico{width:40px;height:40px;flex:none;border-radius:12px;background:rgba(255,255,255,.16);box-shadow:inset 0 0 0 1px rgba(255,255,255,.22);display:flex;align-items:center;justify-content:center;font-size:20px}
.sw-tt{flex:1;min-width:0}.sw-t{font:700 16px/1.25 "Segoe UI",system-ui,sans-serif;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sw-s{font:12px/1.3 "Segoe UI",system-ui,sans-serif;color:rgba(226,232,240,.85);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sw-ctl{display:flex;flex:none;align-self:flex-start;margin-top:-4px}
.sw-ctl button{all:unset;box-sizing:border-box;width:42px;height:34px;display:inline-flex;align-items:center;justify-content:center;color:#fff;font:400 15px/1 "Segoe UI",system-ui,sans-serif;cursor:pointer;border-radius:8px;transition:background .12s}
.sw-ctl button:hover{background:rgba(255,255,255,.2)}.sw-ctl button.sw-x:hover{background:#e81123}
.sw-body{flex:1;min-height:0;overflow:auto;padding:16px 18px;border-radius:0 0 15px 15px}
.sw-win.sw-max .sw-head,.sw-win.sw-max .sw-body{border-radius:0}.sw-win.sw-mini .sw-head{border-radius:11px}
.sw-win>.sw-hid{display:none!important}
.sw-rz{position:absolute;z-index:3}.sw-rz.n,.sw-rz.s{left:10px;right:10px;height:7px;cursor:ns-resize}.sw-rz.n{top:-3px}.sw-rz.s{bottom:-3px}
.sw-rz.e,.sw-rz.w{top:10px;bottom:10px;width:7px;cursor:ew-resize}.sw-rz.e{right:-3px}.sw-rz.w{left:-3px}
.sw-rz.ne,.sw-rz.nw,.sw-rz.se,.sw-rz.sw{width:14px;height:14px}.sw-rz.ne{top:-3px;right:-3px;cursor:nesw-resize}.sw-rz.sw{bottom:-3px;left:-3px;cursor:nesw-resize}
.sw-rz.nw{top:-3px;left:-3px;cursor:nwse-resize}.sw-rz.se{bottom:-3px;right:-3px;cursor:nwse-resize}
.sw-rz.se::after{content:"";position:absolute;right:6px;bottom:6px;width:9px;height:9px;border-right:2px solid rgba(100,116,139,.55);border-bottom:2px solid rgba(100,116,139,.55);border-radius:0 0 3px 0}
.sw-win.sw-max{border-radius:0!important}.sw-win.sw-max .sw-rz,.sw-win.sw-mini .sw-rz{display:none}
.sw-win.sw-mini{height:auto!important;width:330px!important;border-radius:12px!important}.sw-win.sw-mini .sw-body{display:none}.sw-win.sw-mini .sw-s{display:none}
.sw-win.sw-mini .sw-head{padding:6px 6px 6px 10px;border-bottom:0;cursor:pointer}.sw-win.sw-mini .sw-ico{width:30px;height:30px;font-size:15px;border-radius:9px}.sw-win.sw-mini .sw-t{font-size:13.5px}
body.sw-drag,body.sw-drag *{user-select:none!important}
#wMailStatus:empty,#waStatus:empty{display:none}
@media (max-width:700px){.sw-win:not(.sw-mini){left:0!important;top:0!important;width:100vw!important;height:100vh!important;border-radius:0!important}.sw-win .sw-rz,.sw-ctl .sw-f{display:none}.sw-head{cursor:default}}
html[dir=rtl] .sw-ctl{flex-direction:row-reverse}`;
  document.head.appendChild(css);

  const geoGet = id => { try { return JSON.parse(localStorage.getItem(GK(id)) || 'null'); } catch (e) { return null; } };
  const geoSet = (id, g) => { try { localStorage.setItem(GK(id), JSON.stringify(g)); } catch (e) {} };
  const vw = () => window.innerWidth, vh = () => window.innerHeight;
  function fit(g) {   /* keep the window on screen and at least the minimum size */
    g.w = Math.max(Math.min(g.w, vw() - 8), Math.min(MINW, vw() - 8)); g.h = Math.max(Math.min(g.h, vh() - 8), Math.min(MINH, vh() - 8));
    g.x = Math.min(Math.max(4, g.x), vw() - g.w - 4); g.y = Math.min(Math.max(4, g.y), vh() - g.h - 4); return g; }
  function place(box, g) { box.style.left = g.x + 'px'; box.style.top = g.y + 'px'; box.style.width = g.w + 'px'; box.style.height = g.h + 'px'; }

  function frame(ov) {
    const cfg = W[ov.id]; if (!cfg || ov._sw) return; const box = ov.querySelector(cfg.card); if (!box) return;
    ov._sw = 1; ov.classList.add('sw-ov'); box.classList.add('sw-win'); box.style.setProperty('--sw-acc', cfg.accent);
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'false');
    const oldHead = box.querySelector(cfg.head), titleOf = () => { const t = cfg.titleEl ? Q(cfg.titleEl, box) : oldHead && oldHead.querySelector('b,.card-title,strong'); return ((t && t.textContent) || 'Send').replace(/^\s*[\u{1F300}-\u{1FAFF}\u2600-\u27BF]\uFE0F?\s*/u, '').trim(); };
    /* the new title bar */
    const head = document.createElement('div'); head.className = 'sw-head';
    head.innerHTML = `<div class="sw-ico">${cfg.icon}</div><div class="sw-tt"><div class="sw-t"></div><div class="sw-s"></div></div><div class="sw-ctl"><button type="button" class="sw-m" title="Minimise">—</button><button type="button" class="sw-f" title="Maximise">☐</button><button type="button" class="sw-x" title="Close">✕</button></div>`;
    head.querySelector('.sw-t').textContent = titleOf(); head.querySelector('.sw-s').textContent = cfg.sub;
    /* the rest of the window goes into a scrolling body; the old header row is hidden (its Close button still does the closing) */
    const body = document.createElement('div'); body.className = 'sw-body';
    [...box.childNodes].forEach(n => { if (n !== oldHead) body.appendChild(n); });
    if (oldHead) { oldHead.classList.add('sw-hid'); box.appendChild(oldHead); }
    box.insertBefore(head, box.firstChild); box.appendChild(body);
    ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'].forEach(d => { const h = document.createElement('div'); h.className = 'sw-rz ' + d; h.dataset.rz = d; box.appendChild(h); });
    if (cfg.titleEl) { const t = Q(cfg.titleEl, box); if (t) new MutationObserver(() => { head.querySelector('.sw-t').textContent = titleOf(); }).observe(t, { childList: true, characterData: true, subtree: true }); }
    /* size & place */
    let g = geoGet(ov.id); if (!g || !g.w) { const w = Math.min(cfg.w, vw() - 24), h = Math.min(cfg.h, vh() - 24); g = { w, h, x: Math.round((vw() - w) / 2), y: Math.max(12, Math.round((vh() - h) / 2)) }; }
    place(box, fit(g)); if (g.max) setMax(true);
    function setMax(on) { box.classList.toggle('sw-max', on); const f = head.querySelector('.sw-f'); f.textContent = on ? '❐' : '☐'; f.title = on ? 'Restore down' : 'Maximise';
      if (on) { box.style.left = '0px'; box.style.top = '0px'; box.style.width = vw() + 'px'; box.style.height = vh() + 'px'; } else place(box, fit(g)); g.max = on; geoSet(ov.id, g); }
    function setMini(on) { box.classList.toggle('sw-mini', on); ov.classList.toggle('sw-mini', on);
      if (on) { box.style.left = '12px'; box.style.top = ''; box.style.bottom = '12px'; box.style.height = ''; }
      else { box.style.bottom = ''; if (g.max) setMax(true); else place(box, fit(g)); } }
    function doClose() { setMini(false); const c = box.querySelector(cfg.close); if (c) c.click(); else ov.style.display = 'none'; }
    head.querySelector('.sw-ctl').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; e.stopPropagation();
      if (b.classList.contains('sw-m')) setMini(!box.classList.contains('sw-mini')); else if (b.classList.contains('sw-f')) { if (box.classList.contains('sw-mini')) setMini(false); else setMax(!box.classList.contains('sw-max')); } else doClose(); });
    head.addEventListener('dblclick', e => { if (e.target.closest('.sw-ctl')) return; if (box.classList.contains('sw-mini')) setMini(false); else setMax(!box.classList.contains('sw-max')); });
    head.addEventListener('click', e => { if (box.classList.contains('sw-mini') && !e.target.closest('.sw-ctl')) setMini(false); });
    /* move */
    head.addEventListener('pointerdown', e => {
      if (e.button !== 0 || e.target.closest('.sw-ctl') || box.classList.contains('sw-mini') || vw() <= 700) return;
      const sx = e.clientX, sy = e.clientY; let moved = false, base = null;
      const mv = ev => { const dx = ev.clientX - sx, dy = ev.clientY - sy; if (!moved && Math.abs(dx) + Math.abs(dy) < 4) return;
        if (!moved) { moved = true; document.body.classList.add('sw-drag'); if (box.classList.contains('sw-max')) { const r = (sx) / vw(); box.classList.remove('sw-max'); g.max = false; head.querySelector('.sw-f').textContent = '☐'; g.x = Math.round(sx - g.w * r); g.y = 4; } base = { x: g.x, y: g.y }; }
        g.x = base.x + dx; g.y = base.y + dy; place(box, fit(g)); };
      const up = () => { document.removeEventListener('pointermove', mv); document.removeEventListener('pointerup', up); document.body.classList.remove('sw-drag'); if (moved) { geoSet(ov.id, g); busy(); } };
      document.addEventListener('pointermove', mv); document.addEventListener('pointerup', up); });
    /* resize */
    box.addEventListener('pointerdown', e => {
      const h = e.target.closest('.sw-rz'); if (!h || e.button !== 0) return; e.preventDefault(); const d = h.dataset.rz, sx = e.clientX, sy = e.clientY, s = Object.assign({}, g);
      document.body.classList.add('sw-drag');
      const mv = ev => { const dx = ev.clientX - sx, dy = ev.clientY - sy;
        if (d.includes('e')) g.w = Math.max(MINW, s.w + dx); if (d.includes('s')) g.h = Math.max(MINH, s.h + dy);
        if (d.includes('w')) { const w = Math.max(MINW, s.w - dx); g.x = s.x + (s.w - w); g.w = w; }
        if (d.includes('n')) { const hh = Math.max(MINH, s.h - dy); g.y = s.y + (s.h - hh); g.h = hh; }
        place(box, fit(g)); };
      const up = () => { document.removeEventListener('pointermove', mv); document.removeEventListener('pointerup', up); document.body.classList.remove('sw-drag'); geoSet(ov.id, g); busy(); };
      document.addEventListener('pointermove', mv); document.addEventListener('pointerup', up); });
    window.addEventListener('resize', () => { if (!box.isConnected) return; if (box.classList.contains('sw-max')) setMax(true); else if (!box.classList.contains('sw-mini')) place(box, fit(g)); });
    /* clicking the dimmed background no longer closes the window by accident while it is being moved / resized */
    function busy() { ov._swBusy = Date.now(); }
    ov.addEventListener('click', e => { if (e.target === ov && (document.body.classList.contains('sw-drag') || Date.now() - (ov._swBusy || 0) < 400)) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);
    /* a window that is opened again comes back full size, where it was */
    let shown = getComputedStyle(ov).display !== 'none';
    new MutationObserver(() => { const now = getComputedStyle(ov).display !== 'none'; if (now && !shown && box.classList.contains('sw-mini')) setMini(false); shown = now; }).observe(ov, { attributes: true, attributeFilter: ['style', 'class'] });
    ov._swApi = { setMini, setMax };
  }
  function scan() { Object.keys(W).forEach(id => { const ov = document.querySelector('#' + id); if (ov && ov.isConnected && !ov._sw && ov.querySelector(W[id].card)) frame(ov); }); }
  let t = 0; new MutationObserver(() => { if (!t) t = requestAnimationFrame(() => { t = 0; scan(); }); }).observe(document.documentElement, { childList: true, subtree: true });
  window.ORBSW = { frame, scan };
  scan();
})();
