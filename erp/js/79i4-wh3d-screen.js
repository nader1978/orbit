/* ============================================================
   ORBIT 3D WAREHOUSE — screen x_inv3d (Warehouse → Inventory → 3D Warehouse · same screen on the phone and the web app)
   🧊 3D view   — racks and pallets of one warehouse from the inventory ledger; drag to turn, wheel / pinch to zoom, tap a bin
   📐 Layout    — building size, dock doors, zones and rack rows (generator + row editor), checked before saving
   📦 Placement — each item's home bin and units per pallet; auto-place puts items without a bin in the best free bin
   Storage: Inv_Layout3D (one row per warehouse) — created with the inventory lists. Uses WH3D (79i3) and INV (79i0).
   ============================================================ */
(function () {
  'use strict';
  const K = window.MOBXK, W = window.WH3D, I = window.INV, IS = window.INVSTORE, S = window.FINSTORE, FU = window.FIN_UI;
  if (!K || !W || !I || !IS || !S || !FU) return;
  const { reg, D, H, esc, str, num, toast, V, render, cur } = K;
  const KEY = 'x_inv3d', CAM = { yaw: Math.PI - 0.62, pitch: 0.6, zoom: 1.1, px: 0, py: 0 };
  const fq = n => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
  const css = document.createElement('style'); css.textContent = `
#mob .w3-wrap{position:relative;border:1px solid var(--cardb,#e2e8f0);border-radius:16px;overflow:hidden;background:var(--w3bg,#f1f5f9);margin-bottom:12px}
#mob .w3-cv{display:block;width:100%;height:540px;touch-action:none;cursor:grab}#mob .w3-cv:active{cursor:grabbing}
#mob .w3-tools{position:absolute;top:10px;inset-inline-end:10px;display:flex;flex-direction:column;gap:6px}
#mob .w3-tools button{width:40px;height:40px;border-radius:10px;border:1px solid var(--cardb,#cbd5e1);background:var(--card,#fff);color:inherit;font-size:16px;cursor:pointer;box-shadow:0 1px 3px rgba(0,0,0,.12)}
#mob .w3-leg{position:absolute;bottom:10px;inset-inline-start:10px;display:flex;flex-wrap:wrap;gap:10px;font-size:12px;background:var(--card,#fff);border:1px solid var(--cardb,#e2e8f0);border-radius:10px;padding:6px 10px;max-width:calc(100% - 80px)}
#mob .w3-leg i{display:inline-block;width:11px;height:11px;border-radius:3px;margin-inline-end:5px;vertical-align:-1px;background:var(--c)}
#mob .w3-hint{position:absolute;top:10px;inset-inline-start:12px;font-size:12px;color:#64748b;background:var(--card,#fff);border-radius:8px;padding:4px 8px;opacity:.92}
#mob .w3-rows div{display:grid;grid-template-columns:52px 1fr 120px;gap:10px;align-items:center;font-size:13px;margin:6px 0}#mob .w3-rows b{font-weight:700}
#mob .w3-rows span.bar{height:10px;border-radius:6px;background:#e2e8f0;overflow:hidden}#mob .w3-rows span.bar i{display:block;height:100%;background:var(--c,#22c55e)}
#mob .w3-tbl{width:100%;border-collapse:collapse;font-size:13px}#mob .w3-tbl th,#mob .w3-tbl td{padding:6px 6px;border-bottom:1px solid var(--cardb,#eef2f7);text-align:start;vertical-align:middle}
#mob .w3-tbl input,#mob .w3-tbl select{width:100%;min-width:56px;box-sizing:border-box;padding:6px 7px;border:1px solid var(--cardb,#cbd5e1);border-radius:8px;background:var(--card,#fff);color:inherit;font:inherit}
#mob .w3-tbl td.n,#mob .w3-tbl th.n{text-align:end}#mob .w3-scroll{overflow-x:auto}
#mob .w3-g{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:8px}
#mob .w3-bad{color:#dc2626;font-weight:700}#mob .w3-ok{color:#15803d;font-weight:700}
@media (max-width:640px){#mob .w3-cv{height:400px}#mob .w3-rows div{grid-template-columns:44px 1fr 92px}}`;
  document.head.appendChild(css);

  /* ---------- data ---------- */
  function load(force) {
    const d = D[KEY] = D[KEY] || {}; d.busy = 1; d.err = ''; if (cur() === KEY) render();
    S.settings(force).catch(() => ({})).then(() => Promise.all([
      IS.settings(force).catch(() => ({})), IS.items(force).catch(e => { if (/not found/i.test(e.message)) d.missing = true; return []; }), IS.whs(force).catch(() => []), IS.moves(force).catch(() => []),
      S.list(W.LIST, force).then(r => { d.missing3d = false; return r.map(W.fromRow); }).catch(e => { if (/not found/i.test(e.message)) d.missing3d = true; else d.err = e.message; return []; })
    ])).then(([set, items, whs, moves, lay]) => { Object.assign(d, { set, items, whs, moves, lay, P: I.position(moves) }); })
      .catch(e => { d.err = e.message; }).finally(() => { d.busy = 0; if (cur() === KEY) render(); });
  }
  const whList = d => { const w = (d.whs || []).filter(x => x.active).map(x => [x.code, x.code + ' · ' + x.name]); return w.length ? w : [[(d.set && d.set.wh) || 'MAIN', (d.set && d.set.wh) || 'MAIN']]; };
  const rowOf = (d, wh) => (d.lay || []).find(x => x.wh === wh);
  const savedLayout = (d, wh) => { const r = rowOf(d, wh); return r ? r.layout : null; };
  const savedPlacement = (d, wh) => { const r = rowOf(d, wh); return r ? r.placement : {}; };
  /* the layout being edited (Layout tab) */
  function draftLayout(v) { return W.norm({ b: { L: v.bL, W: v.bW, H: v.bH }, dock: { side: v.dside, n: v.dn }, rows: v.rows || [], zones: v.zones || [] }); }
  function putDraft(v, l) { l = W.norm(l); Object.assign(v, { bL: String(l.b.L), bW: String(l.b.W), bH: String(l.b.H), dside: l.dock.side, dn: String(l.dock.n), rows: l.rows.map(r => Object.assign({}, r)), zones: l.zones.map(z => Object.assign({}, z)) }); }
  function draftPlacement(v, d) { const out = Object.assign({}, savedPlacement(d, v.wh)); Object.keys(v).forEach(k => { const m = /^p([bp])_(.+)$/.exec(k); if (!m) return; const c = m[2], o = out[c] = Object.assign({ bin: '', per: 0 }, out[c]); if (m[1] === 'b') o.bin = W.normBin(v[k]) || ''; else o.per = Math.max(0, num(v[k])); }); return W.normPlacement(out); }
  function prepare(v, d) {
    if (!v.wh) v.wh = (d.set && d.set.wh) || (whList(d)[0] || [])[0] || 'MAIN';
    if (v.__w !== v.wh && !d.busy && d.lay) { v.__w = v.wh; Object.keys(v).filter(k => /^p[bp]_/.test(k)).forEach(k => delete v[k]); v.bin = ''; v.ap = null;
      putDraft(v, savedLayout(d, v.wh) || W.generate({ rows: 4, bays: 10, levels: 4, pos: 2 })); }
  }

  /* ---------- 3D drawing (canvas, isometric camera that turns around the building) ---------- */
  const shade = (hex, k) => { const n = parseInt(hex.slice(1), 16), c = [n >> 16, (n >> 8) & 255, n & 255].map(x => Math.max(0, Math.min(255, Math.round(k > 1 ? x + (255 - x) * (k - 1) : x * k)))); return 'rgb(' + c.join(',') + ')'; };
  const hue = s => { let h = 0; for (const ch of String(s || '')) h = (h * 31 + ch.charCodeAt(0)) % 360; return h; };
  const hsl2hex = (h, s, l) => { s /= 100; l /= 100; const k = n => (n + h / 30) % 12, a = s * Math.min(l, 1 - l), f = n => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)))); return '#' + [f(0), f(8), f(4)].map(x => x.toString(16).padStart(2, '0')).join(''); };
  const COLORS = { ok: '#22c55e', mid: '#f59e0b', over: '#ef4444', hit: '#2563eb', dim: '#cbd5e1', sel: '#7c3aed' };
  let HITS = [];
  function colorOf(b, it, o) { if (o.hits && o.hits.size) return o.hits.has(b.code) ? COLORS.hit : COLORS.dim; if (o.mode === 'cat') return hsl2hex(hue(it.category || it.code), 62, 55); if (o.mode === 'item') return hsl2hex(hue(it.code), 65, 52); return b.over ? COLORS.over : b.util >= 0.7 ? COLORS.mid : COLORS.ok; }
  function draw(cv, l, f, o) {
    if (!cv || !cv.isConnected) return; const dpr = window.devicePixelRatio || 1, Wd = cv.clientWidth || 600, Hd = cv.clientHeight || 400; cv.width = Math.round(Wd * dpr); cv.height = Math.round(Hd * dpr);
    const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); const dark = document.body.classList.contains('dark');
    const bg = dark ? '#0f172a' : '#f1f5f9', ink = dark ? '#cbd5e1' : '#334155', floorC = dark ? '#1e293b' : '#e2e8f0', gridC = dark ? 'rgba(148,163,184,.12)' : 'rgba(100,116,139,.16)', frame = dark ? '#64748b' : '#94a3b8';
    g.fillStyle = bg; g.fillRect(0, 0, Wd, Hd);
    const cx = l.b.L / 2, cy = l.b.W / 2, ca = Math.cos(CAM.yaw), sa = Math.sin(CAM.yaw), sp = Math.sin(CAM.pitch), cp = Math.cos(CAM.pitch);
    const rot = (x, y, z) => { const X = (x - cx) * ca - (y - cy) * sa, Y = (x - cx) * sa + (y - cy) * ca; return [X, Y * sp - z * cp, Y]; };
    let mnx = 1e9, mxx = -1e9, mny = 1e9, mxy = -1e9; [[0, 0], [l.b.L, 0], [0, l.b.W], [l.b.L, l.b.W]].forEach(([x, y]) => [0, l.b.H].forEach(z => { const r = rot(x, y, z); mnx = Math.min(mnx, r[0]); mxx = Math.max(mxx, r[0]); mny = Math.min(mny, r[1]); mxy = Math.max(mxy, r[1]); }));
    const s = Math.min((Wd - 60) / (mxx - mnx || 1), (Hd - 70) / (mxy - mny || 1)) * CAM.zoom, ox = Wd / 2 - (mnx + mxx) / 2 * s + CAM.px, oy = Hd / 2 - (mny + mxy) / 2 * s + CAM.py + 8;
    const P = (x, y, z) => { const r = rot(x, y, z); return [ox + r[0] * s, oy + r[1] * s]; };
    const poly = (pts, fill, stroke, lw) => { g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); g.closePath(); if (fill) { g.fillStyle = fill; g.fill(); } if (stroke) { g.strokeStyle = stroke; g.lineWidth = lw || 1; g.stroke(); } };
    const rect = (x, y, w, d, z) => [P(x, y, z), P(x + w, y, z), P(x + w, y + d, z), P(x, y + d, z)];
    /* floor, grid, zones, doors */
    poly(rect(0, 0, l.b.L, l.b.W, 0), floorC, frame, 1.5);
    g.strokeStyle = gridC; g.lineWidth = 1; for (let x = 5; x < l.b.L; x += 5) { const a = P(x, 0, 0), b = P(x, l.b.W, 0); g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); }
    for (let y = 5; y < l.b.W; y += 5) { const a = P(0, y, 0), b = P(l.b.L, y, 0); g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); }
    g.font = '600 11px Inter, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    l.zones.forEach(z => { if (!z.w || !z.d) return; poly(rect(z.x, z.y, z.w, z.d, 0.01), z.color + '44', z.color, 1.2); const c = P(z.x + z.w / 2, z.y + z.d / 2, 0); g.fillStyle = ink; g.fillText(z.name, c[0], c[1]); });
    W.doors(l).forEach((dr, i) => { const a = P(dr.x, dr.y, 0), b = P(dr.x + dr.w, dr.y + dr.d, 0), a2 = P(dr.x, dr.y, 3), b2 = P(dr.x + dr.w, dr.y + dr.d, 3); poly([a, b, b2, a2], dark ? '#334155cc' : '#64748bcc', null); g.fillStyle = '#fff'; const m = P(dr.x + dr.w / 2, dr.y + dr.d / 2, 1.5); g.fillText('D' + (i + 1), m[0], m[1]); });
    /* boxes: empty bin cells + pallets, far to near, low to high */
    const boxes = [];
    f.bins.forEach(b => { const inset = 0.06, sel = o.sel === b.code;
      boxes.push({ b, x0: b.x, y0: b.y, z0: b.z, x1: b.x + b.w, y1: b.y + b.d, z1: b.z + b.h, cell: 1, sel });
      if (!b.pal) return; const n = Math.max(1, Math.min(b.cap, b.pal)), along = b.w >= b.d, len = (along ? b.w : b.d) - inset * 2, step = len / Math.max(b.cap, n), its = b.items.slice().sort((a2, b2) => b2.pal - a2.pal);
      const seq = []; its.forEach(it => { for (let k = 0; k < it.pal && seq.length < n; k++) seq.push(it); });
      seq.forEach((it, k) => { const a = inset + k * step + step * 0.06, w2 = step * 0.88, hgt = b.h * 0.78; const x0 = along ? b.x + a : b.x + inset, y0 = along ? b.y + inset : b.y + a, x1 = along ? x0 + w2 : b.x + b.w - inset, y1 = along ? b.y + b.d - inset : y0 + w2;
        boxes.push({ b, x0, y0, z0: b.z + 0.12, x1, y1, z1: b.z + 0.12 + hgt, col: colorOf(b, it, o), sel }); }); });
    boxes.forEach(x => { x.k = rot((x.x0 + x.x1) / 2, (x.y0 + x.y1) / 2, 0)[2] * 1000 + x.z0 * 10 + (x.cell ? 0 : 1); }); boxes.sort((a, b) => a.k - b.k);
    HITS = [];
    const sides = [[-1, 0], [1, 0], [0, -1], [0, 1]];
    boxes.forEach(x => {
      const c = { a: P(x.x0, x.y0, x.z0), b: P(x.x1, x.y0, x.z0), c: P(x.x1, x.y1, x.z0), d: P(x.x0, x.y1, x.z0), A: P(x.x0, x.y0, x.z1), B: P(x.x1, x.y0, x.z1), C: P(x.x1, x.y1, x.z1), D: P(x.x0, x.y1, x.z1) };
      if (x.cell) { /* rack cell: beam outline at the bottom + uprights at the front; selected or found bins glow */
        const hit = o.hits && o.hits.has(x.b.code); g.strokeStyle = x.sel ? COLORS.sel : hit ? COLORS.hit : frame; g.lineWidth = x.sel || hit ? 2.2 : 0.8; poly([c.a, c.b, c.c, c.d], x.sel ? 'rgba(124,58,237,.18)' : hit && !x.b.pal ? 'rgba(37,99,235,.15)' : null, g.strokeStyle, g.lineWidth);
        HITS.push({ code: x.b.code, poly: [c.A, c.B, c.C, c.D], base: [c.a, c.b, c.c, c.d] }); return; }
      const vis = sides.map(([nx, ny]) => ({ nx, ny, f: nx * sa + ny * ca })).filter(q => q.f > 0.001);
      vis.forEach(q => { const face = q.nx === -1 ? [c.a, c.d, c.D, c.A] : q.nx === 1 ? [c.b, c.c, c.C, c.B] : q.ny === -1 ? [c.a, c.b, c.B, c.A] : [c.d, c.c, c.C, c.D]; poly(face, shade(x.col, 0.62 + 0.25 * Math.abs(q.nx ? ca : sa)), 'rgba(0,0,0,.18)', 0.6); });
      poly([c.A, c.B, c.C, c.D], shade(x.col, 1.12), x.sel ? COLORS.sel : 'rgba(0,0,0,.18)', x.sel ? 2 : 0.6);
      HITS.push({ code: x.b.code, poly: [c.A, c.B, c.C, c.D] });
    });
    /* rack uprights (posts at every bay corner, full height) */
    g.strokeStyle = frame; g.lineWidth = 1.1;
    l.rows.forEach(r => { const f2 = W.foot(r), top = r.levels * r.lh; for (let i = 0; i <= r.bays; i++) { const pts = r.dir === 'y' ? [[f2.x, f2.y + i * r.bw], [f2.x + f2.w, f2.y + i * r.bw]] : [[f2.x + i * r.bw, f2.y], [f2.x + i * r.bw, f2.y + f2.d]];
      pts.forEach(([x, y]) => { const a = P(x, y, 0), b = P(x, y, top); g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); }); }
      const lab = r.dir === 'y' ? P(f2.x + f2.w / 2, f2.y - 0.8, 0) : P(f2.x - 0.9, f2.y + f2.d / 2, 0); g.fillStyle = dark ? '#e2e8f0' : '#0f172a'; g.font = '800 13px Inter, system-ui, sans-serif'; g.fillText(r.id, lab[0], lab[1]); });
    g.textAlign = 'start'; g.font = '11px Inter, system-ui, sans-serif'; g.fillStyle = ink; g.fillText(l.b.L + ' × ' + l.b.W + ' m · height ' + l.b.H + ' m', 12, Hd - 14 - (o.legend ? 34 : 0));
  }
  const inPoly = (pt, ps) => { let c = false; for (let i = 0, j = ps.length - 1; i < ps.length; j = i++) { const [xi, yi] = ps[i], [xj, yj] = ps[j]; if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < (xj - xi) * (pt[1] - yi) / (yj - yi) + xi) c = !c; } return c; };
  function pickAt(x, y) { for (let i = HITS.length - 1; i >= 0; i--) { const h = HITS[i]; if ((h.poly.length && inPoly([x, y], h.poly)) || (h.base && inPoly([x, y], h.base))) return h.code; } return ''; }
  /* attach mouse / touch once per canvas: drag = turn, shift-drag or two fingers = move, wheel / pinch = zoom, tap = choose bin */
  function wire(cv, redraw) {
    if (cv.dataset.on) return; cv.dataset.on = '1'; const pts = new Map(); let moved = 0, last = null, pinch = 0;
    cv.addEventListener('pointerdown', e => { cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); moved = 0; last = [e.clientX, e.clientY]; if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); } });
    cv.addEventListener('pointermove', e => { if (!pts.has(e.pointerId)) return; const p = [e.clientX, e.clientY]; pts.set(e.pointerId, p);
      if (pts.size === 2) { const [a, b] = [...pts.values()], dd = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) CAM.zoom = Math.max(0.4, Math.min(8, CAM.zoom * dd / pinch)); pinch = dd; moved += 5; redraw(); return; }
      const dx = p[0] - last[0], dy = p[1] - last[1]; last = p; moved += Math.abs(dx) + Math.abs(dy);
      if (e.shiftKey || e.buttons === 2) { CAM.px += dx; CAM.py += dy; } else { CAM.yaw += dx * 0.008; CAM.pitch = Math.max(0.18, Math.min(1.5, CAM.pitch - dy * 0.005)); } redraw(); });
    const up = e => { const was = pts.has(e.pointerId); pts.delete(e.pointerId); if (pts.size < 2) pinch = 0; if (!was || moved > 6) return; const r = cv.getBoundingClientRect(), code = pickAt(e.clientX - r.left, e.clientY - r.top); const v = V(); v.bin = code === v.bin ? '' : code; render(); };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', e => { pts.delete(e.pointerId); });
    cv.addEventListener('wheel', e => { e.preventDefault(); CAM.zoom = Math.max(0.4, Math.min(8, CAM.zoom * Math.exp(-e.deltaY * 0.0012))); redraw(); }, { passive: false });
    cv.addEventListener('contextmenu', e => e.preventDefault());
  }
  let PEND = null;
  function paint(l, f, o) { PEND = { l, f, o }; setTimeout(() => { const cv = document.querySelector('#mob .w3-cv'); if (!cv || !PEND) return; const p = PEND, redraw = () => draw(cv, p.l, p.f, p.o); wire(cv, () => { const q = PEND; if (q) draw(cv, q.l, q.f, q.o); }); redraw(); }, 0); }
  window.addEventListener('resize', () => { const cv = document.querySelector('#mob .w3-cv'); if (cv && PEND) draw(cv, PEND.l, PEND.f, PEND.o); });
  function canvasBox(o) {
    const leg = o.legend ? `<div class="w3-leg">${o.legend.map(([c, t]) => `<span><i style="--c:${c}"></i>${esc(t)}</span>`).join('')}</div>` : '';
    return `<div class="w3-wrap"><canvas class="w3-cv" role="img" aria-label="3D view of the warehouse racks and pallets"></canvas><div class="w3-hint">Drag to turn · wheel or pinch to zoom · shift-drag to move · tap a bin</div>
      <div class="w3-tools"><button type="button" data-x="w3cam" data-c="in" title="Zoom in" aria-label="Zoom in">＋</button><button type="button" data-x="w3cam" data-c="out" title="Zoom out" aria-label="Zoom out">－</button><button type="button" data-x="w3cam" data-c="l" title="Turn left" aria-label="Turn left">⟲</button><button type="button" data-x="w3cam" data-c="r" title="Turn right" aria-label="Turn right">⟳</button><button type="button" data-x="w3cam" data-c="top" title="Top view" aria-label="Top view">⊤</button><button type="button" data-x="w3cam" data-c="home" title="Reset view" aria-label="Reset view">⌂</button></div>${leg}</div>`;
  }

  /* ---------- screen ---------- */
  const needSetup = d => d.missing || d.missing3d ? H.card('', `<div class="mb-hint mb-bad">${d.missing ? 'The inventory lists are not set up yet.' : 'The 3D warehouse list (Inv_Layout3D) is not in SharePoint yet.'}</div>${H.btn(V().su ? '⏳ ' + esc(V().su) : '⚙️ Set up the 3D warehouse list', 'w3setup')}`) : '';
  reg(KEY, {
    load(v, force) { load(force); },
    onChange(k, val, v) { if (k === 'wh') { v.__w = null; } },
    view(v, d) {
      prepare(v, d); const tab = v.tab || 'view', head = H.head('🧊', '3D Warehouse', 'Racks, bins and pallets of each warehouse — from the stock ledger', '#0e7490')
        + (d.busy ? `<div class="mx-ld"><i></i><i></i><i></i> Loading…</div>` : d.err ? `<div class="mb-hint mb-bad" style="margin:0 4px 10px">⚠ ${esc(d.err)}</div>` : '')
        + H.card('', `<div class="fin-row">${H.f('Warehouse', H.sel('wh', whList(d), { ph: false }))}</div>`) + H.tabs('tab', [['view', '🧊 3D view'], ['layout', '📐 Layout'], ['place', '📦 Placement'], ['rows', '📊 Rows']], 'view');
      if (d.missing || d.missing3d) return head + needSetup(d);
      if (!d.lay) return head;
      const saved = savedLayout(d, v.wh), pl = savedPlacement(d, v.wh);
      if (tab === 'layout') return head + layoutTab(v, d);
      if (tab === 'place') return head + placeTab(v, d);
      if (!saved) return head + H.card('No layout for ' + esc(v.wh) + ' yet', `<span class="mb-hint">Draw the warehouse first: building size, dock doors and rack rows. The generator makes a complete layout in one step.</span>${H.btn('📐 Make the layout', 'w3tab', 'p', 'data-t="layout"')}`);
      const f = W.fill(saved, pl, d.P, v.wh, d.items), k = f.kpi, hits = new Set(W.find(f, v.q));
      if (tab === 'rows') return head + H.kpis([['Capacity', fq(k.cap) + ' pallets'], ['In bins', fq(k.pallets) + ' pallets'], ['Used', k.util + '%', k.util > 90 ? 'bad' : k.util > 75 ? 'warn' : ''], ['Over capacity', String(k.over), k.over ? 'bad' : '']])
        + H.card('Utilisation by row', `<div class="w3-rows">${W.byRow(f).map(r => `<div><b>${esc(r.row)}</b><span class="bar"><i style="width:${Math.min(100, r.util)}%;--c:${r.over ? COLORS.over : r.util >= 70 ? COLORS.mid : COLORS.ok}"></i></span><span>${r.util}% · ${r.used}/${r.bins} bins${r.over ? ' · <span class="w3-bad">' + r.over + ' over</span>' : ''}</span></div>`).join('')}</div>`)
        + H.bar(H.btn('⬇ Bin list (CSV)', 'w3csv', 's'));
      const mode = v.mode || 'fill', legend = hits.size ? [[COLORS.hit, 'Found: ' + hits.size + ' bin(s)'], [COLORS.dim, 'Other']] : mode === 'fill' ? [[COLORS.ok, 'Under 70%'], [COLORS.mid, '70–100%'], [COLORS.over, 'Over capacity']] : [['#94a3b8', mode === 'cat' ? 'Colour = category' : 'Colour = item']];
      paint(saved, f, { mode, hits, sel: v.bin, legend });
      const b = v.bin && f.bins.get(v.bin);
      return head + H.kpis([['Bins', fq(k.bins)], ['Used', fq(k.used) + ' · ' + k.util + '%', k.util > 90 ? 'bad' : k.util > 75 ? 'warn' : ''], ['Empty', fq(k.empty)], ['Over capacity', String(k.over), k.over ? 'bad' : ''], ['No bin', k.unplaced ? k.unplaced + ' item(s)' : '0', k.unplaced ? 'warn' : '']])
        + H.card('', `<div class="fin-row">${H.f('Colour by', H.seg('mode', [['fill', 'Fill'], ['cat', 'Category'], ['item', 'Item']], 'fill'))}<div style="flex:1;min-width:220px">${H.search('q', 'Find an item or a bin (e.g. A-03-2)…')}</div></div>`)
        + canvasBox({ legend })
        + (b ? H.card('Bin ' + esc(b.code), `<div class="w3-g">${[['Row', b.row], ['Bay', b.bay], ['Level', b.lv + (b.lv === 1 ? ' (floor)' : '')], ['Pallet places', b.cap], ['Pallets', b.pal], ['Free', Math.max(0, b.cap - b.pal)]].map(([a, x]) => `<div class="ei-kv"><span>${a}</span><b class="${a === 'Pallets' && b.over ? 'w3-bad' : ''}">${esc(String(x))}</b></div>`).join('')}</div>`
            + (b.items.length ? `<div class="w3-scroll"><table class="w3-tbl"><thead><tr><th>Item</th><th class="n">Quantity</th><th class="n">Per pallet</th><th class="n">Pallets</th></tr></thead><tbody>${b.items.map(i => `<tr><td><b>${esc(i.code)}</b> · ${esc(i.name)}</td><td class="n">${fq(i.qty)} ${esc(i.uom)}</td><td class="n">${i.per ? fq(i.per) : '—'}</td><td class="n">${i.pal}</td></tr>`).join('')}</tbody></table></div>` : H.empty('Empty bin.'))
            + (b.over ? `<div class="mb-hint mb-bad">${b.pal} pallets in ${b.cap} place(s) — move some stock or give an item another home bin (Placement).</div>` : '') + H.btn('📦 Placement', 'w3tab', 's', 'data-t="place"')) : '')
        + (f.unplaced.length ? H.card('Stock without a bin (' + f.unplaced.length + ')', f.unplaced.slice(0, 12).map(u => `<div class="ei-kv"><span><b>${esc(u.code)}</b> · ${esc(u.name)} <small>(${esc(u.why)})</small></span><b>${fq(u.qty)} ${esc(u.uom)} · ${u.pal} pallet(s)</b></div>`).join('') + (f.unplaced.length > 12 ? `<span class="mb-hint">…and ${f.unplaced.length - 12} more.</span>` : '') + H.btn('✨ Auto-place them', 'w3auto', 's')) : '');
    },
    act: {
      w3tab(t, v) { v.tab = t.dataset.t; render(); },
      w3cam(t) { const c = t.dataset.c; if (c === 'in') CAM.zoom = Math.min(8, CAM.zoom * 1.25); else if (c === 'out') CAM.zoom = Math.max(0.4, CAM.zoom / 1.25); else if (c === 'l') CAM.yaw -= Math.PI / 8; else if (c === 'r') CAM.yaw += Math.PI / 8; else if (c === 'top') { CAM.pitch = 1.5; CAM.yaw = 0; } else Object.assign(CAM, { yaw: Math.PI - 0.62, pitch: 0.6, zoom: 1.1, px: 0, py: 0 });
        const cv = document.querySelector('#mob .w3-cv'); if (cv && PEND) draw(cv, PEND.l, PEND.f, PEND.o); },
      async w3setup(t, v) { if (v.su) return; v.su = 'Creating…'; render(); try { await FU.setupLists(d0().missing ? Object.assign({}, I.LISTS) : W.LISTS, n => { v.su = n + '…'; render(); }); K.drop(W.LIST); toast('✅ 3D warehouse list is ready', 'success'); } catch (e) { toast(e.message, 'error'); } v.su = ''; load(true); },
      /* layout tab */
      w3gen(t, v) { if ((v.rows || []).length && !confirm('Replace the rack rows and zones of this layout with the generated ones?')) return;
        putDraft(v, W.generate({ rows: v.g_rows, bays: v.g_bays, levels: v.g_lv, pos: v.g_pos, bw: v.g_bw, d: v.g_d, lh: v.g_lh, aisle: v.g_aisle, L: v.bL, W: v.bW, H: v.bH, side: v.dside, docks: v.dn })); toast('📐 Layout generated — check it, then Save', 'success'); render(); },
      w3rowAdd(t, v) { const rows = v.rows = v.rows || [], last = rows[rows.length - 1], ids = W.rowIds(rows.length + 30).filter(x => !rows.some(r => r.id === x));
        rows.push(last ? Object.assign({}, last, { id: ids[0], y: String(num(last.y) + num(last.d) + W.DEF.aisle) }) : { id: 'A', x: 3, y: 8, dir: 'x', bays: 10, levels: 4, pos: 2, bw: 2.7, d: 1.1, lh: 1.8 }); render(); },
      w3rowDel(t, v) { v.rows.splice(+t.dataset.i, 1); render(); },
      w3zoneAdd(t, v) { (v.zones = v.zones || []).push({ id: 'z' + Date.now(), name: 'New zone', color: W.ZONE_COLORS[(v.zones.length) % 8], x: 0, y: 0, w: 10, d: 5 }); render(); },
      w3zoneDel(t, v) { v.zones.splice(+t.dataset.i, 1); render(); },
      async w3saveLay(t, v, d) { const r = W.validate(draftLayout(v)); if (!r.ok) { toast('Please fix the layout first', 'warn'); v.chk = 1; render(); return; }
        const placed = Object.values(savedPlacement(d, v.wh)).filter(p => p.bin), codes = new Set(W.bins(r.layout).map(b => b.code)), lost = placed.filter(p => !codes.has(p.bin)).length;
        if (lost && !confirm(lost + ' item(s) have a home bin that is not in the new layout — they will show as "no bin". Save anyway?')) return;
        await saveRow(v, d, r.layout, savedPlacement(d, v.wh)); toast('✅ Layout of ' + v.wh + ' saved', 'success'); v.tab = 'view'; load(true); },
      w3copy(t, v, d) { const from = rowOf(d, v.cfrom); if (!from) return toast('Choose a warehouse that has a layout', 'warn'); putDraft(v, from.layout); toast('Copied from ' + v.cfrom + ' — Save to keep it', 'success'); render(); },
      /* placement tab */
      async w3auto(t, v, d) { const lay = savedLayout(d, v.wh); if (!lay) return; const r = W.autoPlace(lay, draftPlacement(v, d), d.P, v.wh, d.items);
        if (!r.done.length) return toast(r.skipped.length ? 'No free bins left for ' + r.skipped.length + ' item(s)' : 'Every item with stock already has a bin', 'warn');
        r.done.forEach(x => { v['pb_' + x.code] = x.bin; }); v.ap = r; v.tab = 'place'; toast('✨ ' + r.done.length + ' item(s) placed' + (r.skipped.length ? ' · ' + r.skipped.length + ' left (no free bins)' : '') + ' — check and Save', 'success'); render(); },
      async w3savePl(t, v, d) { const lay = savedLayout(d, v.wh); if (!lay) return toast('Save the layout first', 'warn'); const pl = draftPlacement(v, d), codes = new Set(W.bins(lay).map(b => b.code));
        const bad = Object.entries(pl).filter(([, p]) => p.bin && !codes.has(p.bin)).map(([c, p]) => c + ' → ' + p.bin);
        const typed = Object.keys(v).filter(k => /^pb_/.test(k) && str(v[k]) && !W.normBin(v[k])).map(k => k.slice(3) + ' → "' + v[k] + '"');
        if (typed.length || bad.length) return toast('Not a bin of this layout: ' + typed.concat(bad).slice(0, 4).join(', ') + ' (format ROW-BAY-LEVEL, e.g. A-03-2)', 'warn');
        await saveRow(v, d, lay, pl); toast('✅ Placement saved', 'success'); Object.keys(v).filter(k => /^p[bp]_/.test(k)).forEach(k => delete v[k]); v.ap = null; v.tab = 'view'; load(true); },
      w3csv(t, v, d) { const lay = savedLayout(d, v.wh); if (!lay) return; const f = W.fill(lay, savedPlacement(d, v.wh), d.P, v.wh, d.items), q = s => '"' + String(s == null ? '' : s).replace(/"/g, '""').replace(/^([=+\-@])/, "'$1") + '"';
        const rows = [['Bin', 'Row', 'Bay', 'Level', 'Pallet places', 'Pallets', 'Over', 'Items']].concat([...f.bins.values()].map(b => [b.code, b.row, b.bay, b.lv, b.cap, b.pal, b.over ? 'yes' : '', b.items.map(i => i.code + ' ' + i.qty).join('; ')]));
        const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + rows.map(r => r.map(q).join(',')).join('\r\n')], { type: 'text/csv' })); a.download = '3d_bins_' + v.wh + '.csv'; document.body.appendChild(a); a.click(); a.remove(); }
    }
  });
  const d0 = () => D[KEY] || {};
  async function saveRow(v, d, layout, placement) { const r = rowOf(d, v.wh), f = W.toFields(v.wh, layout, placement); if (r) await S.upd(W.LIST, r.id, f); else await S.add(W.LIST, f); K.drop(W.LIST); }

  /* ---------- Layout tab ---------- */
  function layoutTab(v, d) {
    const l = draftLayout(v), chk = W.validate(l), others = (d.lay || []).filter(x => x.wh !== v.wh);
    ['g_rows', 'g_bays', 'g_lv', 'g_pos', 'g_bw', 'g_d', 'g_lh', 'g_aisle'].forEach((k, i) => { if (v[k] == null) v[k] = String([4, 10, 4, 2, 2.7, 1.1, 1.8, 3.2][i]); });
    const f = W.fill(l, savedPlacement(d, v.wh), d.P || new Map(), v.wh, d.items); paint(l, f, { mode: 'fill', hits: new Set(), sel: '' });
    const ln = (a, i, k, val, w) => `<input data-ln="${a}:${i}:${k}" data-r="1" value="${esc(String(val == null ? '' : val))}"${w ? ` style="min-width:${w}px"` : ''}>`;
    const lsel = (a, i, k, val, opts) => `<select data-ln="${a}:${i}:${k}" data-r="1">${opts.map(([c, t]) => `<option value="${c}"${String(val) === c ? ' selected' : ''}>${t}</option>`).join('')}</select>`;
    const binsN = W.bins(l).length, cap = W.bins(l).reduce((s, b) => s + b.cap, 0);
    return H.card('Building', `<div class="w3-g">${H.f('Length (m)', H.num('bL', { r: 1 }))}${H.f('Width (m)', H.num('bW', { r: 1 }))}${H.f('Clear height (m)', H.num('bH', { r: 1 }))}${H.f('Dock side', H.sel('dside', Object.entries(W.SIDES), { ph: false }))}${H.f('Dock doors', H.num('dn', { r: 1 }))}</div>`)
      + H.card('Quick layout generator', `<span class="mb-hint">Rows run along the length in back-to-back pairs with an aisle between pairs; a loading strip stays free at the dock. The building grows if needed.</span><div class="w3-g">${H.f('Rack rows', H.num('g_rows'))}${H.f('Bays per row', H.num('g_bays'))}${H.f('Levels', H.num('g_lv'))}${H.f('Pallets per bin', H.num('g_pos'))}${H.f('Bay width (m)', H.num('g_bw'))}${H.f('Rack depth (m)', H.num('g_d'))}${H.f('Level height (m)', H.num('g_lh'))}${H.f('Aisle (m)', H.num('g_aisle'))}</div>${H.btn('⚡ Generate layout', 'w3gen', 's')}`
        + (others.length ? `<div class="fin-row" style="margin-top:10px">${H.f('…or copy the layout of', H.sel('cfrom', others.map(x => [x.wh, x.wh])))}${H.btn('📋 Copy', 'w3copy', 's')}</div>` : ''))
      + canvasBox({}) + H.kpis([['Rows', String(l.rows.length)], ['Bins', fq(binsN)], ['Pallet places', fq(cap)], ['Check', chk.ok ? '✓ OK' : chk.errors.length + ' problem(s)', chk.ok ? '' : 'bad']])
      + (chk.errors.length || chk.warnings.length ? H.card('Check', chk.errors.map(e => `<div class="mb-hint mb-bad">✘ ${esc(e)}</div>`).join('') + chk.warnings.map(e => `<div class="mb-hint">⚠ ${esc(e)}</div>`).join('')) : '')
      + H.card('Rack rows', `<div class="w3-scroll"><table class="w3-tbl"><thead><tr><th>Row</th><th>X (m)</th><th>Y (m)</th><th>Runs along</th><th>Bays</th><th>Levels</th><th>Pallets / bin</th><th>Bay width</th><th>Depth</th><th>Level height</th><th></th></tr></thead><tbody>${(v.rows || []).map((r, i) => `<tr><td>${ln('rows', i, 'id', r.id, 52)}</td><td>${ln('rows', i, 'x', r.x)}</td><td>${ln('rows', i, 'y', r.y)}</td><td>${lsel('rows', i, 'dir', r.dir, [['x', 'Length'], ['y', 'Width']])}</td><td>${ln('rows', i, 'bays', r.bays)}</td><td>${ln('rows', i, 'levels', r.levels)}</td><td>${ln('rows', i, 'pos', r.pos)}</td><td>${ln('rows', i, 'bw', r.bw)}</td><td>${ln('rows', i, 'd', r.d)}</td><td>${ln('rows', i, 'lh', r.lh)}</td><td><button type="button" class="mb-btn s" data-x="w3rowDel" data-i="${i}" aria-label="Remove row ${esc(r.id)}">✕</button></td></tr>`).join('')}</tbody></table></div>${H.btn('➕ Add a row', 'w3rowAdd', 's')}`)
      + H.card('Floor zones', `<span class="mb-hint">Coloured areas on the floor: cold room, staging, returns, quarantine…</span><div class="w3-scroll"><table class="w3-tbl"><thead><tr><th>Name</th><th>Colour</th><th>X</th><th>Y</th><th>Width</th><th>Depth</th><th></th></tr></thead><tbody>${(v.zones || []).map((z, i) => `<tr><td>${ln('zones', i, 'name', z.name, 120)}</td><td><input type="color" data-ln="zones:${i}:color" data-r="1" value="${esc(z.color)}" aria-label="Zone colour"></td><td>${ln('zones', i, 'x', z.x)}</td><td>${ln('zones', i, 'y', z.y)}</td><td>${ln('zones', i, 'w', z.w)}</td><td>${ln('zones', i, 'd', z.d)}</td><td><button type="button" class="mb-btn s" data-x="w3zoneDel" data-i="${i}" aria-label="Remove zone">✕</button></td></tr>`).join('')}</tbody></table></div>${H.btn('➕ Add a zone', 'w3zoneAdd', 's')}`)
      + H.bar(H.btn('💾 Save layout', 'w3saveLay'));
  }

  /* ---------- Placement tab ---------- */
  function placeTab(v, d) {
    const lay = savedLayout(d, v.wh); if (!lay) return H.card('', `<div class="mb-hint">Save a layout for ${esc(v.wh)} first.</div>${H.btn('📐 Layout', 'w3tab', 'p', 'data-t="layout"')}`);
    const pl = draftPlacement(v, d), f = W.fill(lay, pl, d.P, v.wh, d.items), all = [], seen = new Set();
    f.bins.forEach(b => b.items.forEach(i => { all.push(Object.assign({ bin: b.code, over: b.over }, i)); seen.add(i.code); })); f.unplaced.forEach(u => { all.push(Object.assign({ bin: '' }, u)); seen.add(u.code); });
    const q = str(v.pq).toLowerCase(), rows = all.filter(r => !q || (r.code + ' ' + r.name + ' ' + r.bin).toLowerCase().includes(q)).sort((a, b) => (a.bin ? 1 : 0) - (b.bin ? 1 : 0) || a.code.localeCompare(b.code));
    const list = `<datalist id="w3bins">${[...f.bins.values()].filter(b => b.pal < b.cap).slice(0, 600).map(b => `<option value="${b.code}">${b.cap - b.pal} free</option>`).join('')}</datalist>`;
    return H.kpis([['Items with stock', String(all.length)], ['With a bin', String(all.length - f.unplaced.length)], ['No bin', String(f.unplaced.length), f.unplaced.length ? 'warn' : ''], ['Bins over capacity', String(f.kpi.over), f.kpi.over ? 'bad' : '']])
      + (v.ap ? H.card('Auto-place', `<span class="mb-hint">${v.ap.done.length} item(s) got a bin (floor level first, nearest the dock). Not saved yet.</span>`) : '')
      + H.card('', `<div class="fin-row"><div style="flex:1;min-width:220px">${H.search('pq', 'Filter items or bins…')}</div>${H.btn('✨ Auto-place items without a bin', 'w3auto', 's')}</div>`)
      + H.card('Home bin and units per pallet', list + (rows.length ? `<div class="w3-scroll"><table class="w3-tbl"><thead><tr><th>Item</th><th class="n">Stock</th><th>Home bin</th><th class="n">Units / pallet</th><th class="n">Pallets</th></tr></thead><tbody>${rows.slice(0, 400).map(r => {
          const bk = 'pb_' + r.code, pk = 'pp_' + r.code; if (v[bk] == null) v[bk] = r.bin || (pl[r.code] || {}).bin || ''; if (v[pk] == null) v[pk] = (pl[r.code] || {}).per ? String(pl[r.code].per) : '';
          return `<tr><td><b>${esc(r.code)}</b> · ${esc(r.name)}${r.bin ? '' : ' <span class="w3-bad">· no bin</span>'}</td><td class="n">${fq(r.qty)} ${esc(r.uom)}</td><td><input data-v="${esc(bk)}" list="w3bins" value="${esc(v[bk])}" placeholder="A-01-1" style="min-width:96px;text-transform:uppercase" aria-label="Home bin of ${esc(r.code)}"></td><td class="n"><input data-v="${esc(pk)}" value="${esc(v[pk])}" inputmode="decimal" placeholder="e.g. 120" style="text-align:end" aria-label="Units per pallet of ${esc(r.code)}"></td><td class="n${r.over ? ' w3-bad' : ''}">${r.pal}</td></tr>`; }).join('')}</tbody></table></div>${rows.length > 400 ? `<span class="mb-hint">Showing 400 of ${rows.length} — filter to find the rest.</span>` : ''}` : H.empty('No stock in ' + esc(v.wh) + '.')))
      + H.bar(H.btn('💾 Save placement', 'w3savePl'));
  }
})();
