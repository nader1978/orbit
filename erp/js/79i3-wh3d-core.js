/* ============================================================
   ORBIT 3D WAREHOUSE — rules only (no screens, no storage) · window.WH3D in the browser, require() in Node
   A warehouse layout = the building (length × width × clear height), dock doors, floor zones and rack rows.
   Each rack row has bays × levels; one bin = one bay at one level and holds `pos` pallet places.
   Bin code: ROW-BAY-LEVEL, e.g. A-03-2 (row A, bay 3, level 2 · level 1 = floor).
   Stock comes from the inventory ledger (INV.position) of one warehouse; each item has a home bin and units per pallet
   (the "placement"), so the 3D view shows how many pallets sit in every bin, what is over capacity and what has no bin.
   ============================================================ */
(function (root, factory) { const api = factory(); if (typeof module === 'object' && module.exports) module.exports = api; else root.WH3D = api; })(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const num = v => { const n = Number(String(v == null ? '' : v).replace(/[,\s]/g, '')); return isFinite(n) ? n : 0; };
  const r2 = n => Math.round(n * 100) / 100;
  const pad = n => String(n).padStart(2, '0');
  const J = (s, d) => { try { return s ? (typeof s === 'string' ? JSON.parse(s) : s) : d; } catch (e) { return d; } };
  const ROW_ID = /^[A-Z][A-Z0-9]{0,3}$/;
  const SIDES = { s: 'Front (south)', n: 'Back (north)', w: 'Left (west)', e: 'Right (east)' };
  const ZONE_COLORS = ['#60a5fa', '#34d399', '#fbbf24', '#f87171', '#a78bfa', '#22d3ee', '#fb923c', '#94a3b8'];
  const LIST = 'Inv_Layout3D';

  /* ---------- defaults & generator ---------- */
  const DEF = { rows: 6, bays: 10, levels: 4, pos: 3, bw: 2.7, d: 1.1, lh: 1.8, aisle: 3.2, margin: 3, dockDepth: 8 };
  function blank() { return { v: 1, b: { L: 40, W: 30, H: 10 }, dock: { side: 's', n: 3 }, rows: [], zones: [] }; }
  /* rows parallel to the length, back-to-back pairs with an aisle between pairs (a single row at the end if the count is odd);
     a loading / staging strip is kept free in front of the dock side; the building grows if the racks do not fit */
  function generate(o) {
    o = Object.assign({}, DEF, o || {}); const n = Math.max(1, Math.min(52, Math.round(num(o.rows)))), bays = Math.max(1, Math.min(99, Math.round(num(o.bays)))), lv = Math.max(1, Math.min(12, Math.round(num(o.levels))));
    const bw = num(o.bw) || DEF.bw, d = num(o.d) || DEF.d, lh = num(o.lh) || DEF.lh, aisle = num(o.aisle) || DEF.aisle, m = num(o.margin) || DEF.margin, dockD = num(o.dockDepth) || DEF.dockDepth;
    const rows = [], ids = rowIds(n); let y = dockD;
    for (let i = 0; i < n; i++) { rows.push({ id: ids[i], x: m, y: r2(y), dir: 'x', bays, levels: lv, pos: Math.max(1, Math.round(num(o.pos)) || 1), bw, d, lh });
      y += d; if (i % 2 === 1 || i === n - 1) y += aisle; }
    const L = Math.max(num(o.L) || 0, r2(m * 2 + bays * bw)), W = Math.max(num(o.W) || 0, r2(y - aisle + m)), H = Math.max(num(o.H) || 0, r2(lv * lh + 1));
    return { v: 1, b: { L, W, H }, dock: { side: o.side || 's', n: Math.max(0, Math.round(num(o.docks != null ? o.docks : 3))) }, rows, zones: [{ id: 'z1', name: 'Loading & staging', color: '#fbbf24', x: 0, y: 0, w: L, d: r2(dockD - 1) }] };
  }
  function rowIds(n) { const out = []; for (let i = 0; out.length < n; i++) out.push(i < 26 ? String.fromCharCode(65 + i) : String.fromCharCode(65 + Math.floor(i / 26) - 1) + String.fromCharCode(65 + (i % 26))); return out; }

  /* ---------- clean a layout read from storage or typed in ---------- */
  function norm(l) {
    l = J(l, null) || blank(); const b = l.b || {};
    return { v: 1, b: { L: Math.max(1, num(b.L) || 40), W: Math.max(1, num(b.W) || 30), H: Math.max(1, num(b.H) || 10) }, dock: { side: SIDES[(l.dock || {}).side] ? l.dock.side : 's', n: Math.max(0, Math.min(40, Math.round(num((l.dock || {}).n)))) },
      rows: (l.rows || []).map(r => ({ id: String(r.id || '').toUpperCase().trim(), x: num(r.x), y: num(r.y), dir: r.dir === 'y' ? 'y' : 'x', bays: Math.max(1, Math.round(num(r.bays)) || 1), levels: Math.max(1, Math.round(num(r.levels)) || 1), pos: Math.max(1, Math.round(num(r.pos)) || 1), bw: num(r.bw) || DEF.bw, d: num(r.d) || DEF.d, lh: num(r.lh) || DEF.lh })),
      zones: (l.zones || []).map((z, i) => ({ id: String(z.id || 'z' + (i + 1)), name: String(z.name || 'Zone ' + (i + 1)).slice(0, 40), color: /^#[0-9a-f]{6}$/i.test(z.color || '') ? z.color : ZONE_COLORS[i % ZONE_COLORS.length], x: num(z.x), y: num(z.y), w: Math.max(0, num(z.w)), d: Math.max(0, num(z.d)) })) };
  }
  /* footprint of a row on the floor */
  const foot = r => r.dir === 'y' ? { x: r.x, y: r.y, w: r.d, d: r.bays * r.bw } : { x: r.x, y: r.y, w: r.bays * r.bw, d: r.d };
  const overlap = (a, b) => a.x < b.x + b.w - 1e-6 && b.x < a.x + a.w - 1e-6 && a.y < b.y + b.d - 1e-6 && b.y < a.y + a.d - 1e-6;

  /* ---------- checks: errors stop saving, warnings are shown ---------- */
  function validate(l) {
    l = norm(l); const E = [], W = [], seen = new Set();
    l.rows.forEach((r, i) => { const t = 'Row ' + (r.id || '#' + (i + 1)), f = foot(r);
      if (!ROW_ID.test(r.id)) E.push(t + ': the row name must be 1–4 capital letters / digits starting with a letter (e.g. A, B2)');
      else if (seen.has(r.id)) E.push(t + ': this row name is used twice'); seen.add(r.id);
      if (f.x < -1e-6 || f.y < -1e-6 || f.x + f.w > l.b.L + 1e-6 || f.y + f.d > l.b.W + 1e-6) E.push(t + ': it goes outside the building (' + l.b.L + ' × ' + l.b.W + ' m)');
      if (r.levels * r.lh > l.b.H + 1e-6) E.push(t + ': ' + r.levels + ' levels × ' + r.lh + ' m = ' + r2(r.levels * r.lh) + ' m is higher than the building (' + l.b.H + ' m)');
      for (let j = 0; j < i; j++) if (overlap(f, foot(l.rows[j]))) E.push(t + ' overlaps row ' + l.rows[j].id);
      if (r.bw < 0.8 || r.d < 0.6 || r.lh < 0.5) W.push(t + ': bay ' + r.bw + ' m / depth ' + r.d + ' m / level ' + r.lh + ' m look too small for pallets'); });
    if (!l.rows.length) W.push('No rack rows yet — use the generator or add a row.');
    l.zones.forEach(z => { if (z.x + z.w > l.b.L + 1e-6 || z.y + z.d > l.b.W + 1e-6) W.push('Zone ' + z.name + ' goes outside the building'); });
    return { ok: !E.length, errors: E, warnings: W, layout: l };
  }

  /* ---------- bins ---------- */
  function bins(l) {
    l = norm(l); const out = [];
    l.rows.forEach(r => { for (let i = 1; i <= r.bays; i++) for (let lv = 1; lv <= r.levels; lv++) {
      const g = r.dir === 'y' ? { x: r.x, y: r.y + (i - 1) * r.bw, w: r.d, d: r.bw } : { x: r.x + (i - 1) * r.bw, y: r.y, w: r.bw, d: r.d };
      out.push(Object.assign({ code: r.id + '-' + pad(i) + '-' + lv, row: r.id, bay: i, lv, z: (lv - 1) * r.lh, h: r.lh, cap: r.pos }, g)); } });
    return out;
  }
  const binRe = /^([A-Z][A-Z0-9]{0,3})-(\d{1,2})-(\d{1,2})$/;
  const normBin = s => { const m = binRe.exec(String(s || '').toUpperCase().replace(/\s+/g, '').replace(/[._/]/g, '-')); return m ? m[1] + '-' + pad(+m[2]) + '-' + (+m[3]) : ''; };
  /* the dock: centre of the dock side (used to put fast movers near the doors) */
  function dockPoint(l) { const b = l.b, s = (l.dock || {}).side; return s === 'n' ? { x: b.L / 2, y: b.W } : s === 'w' ? { x: 0, y: b.W / 2 } : s === 'e' ? { x: b.L, y: b.W / 2 } : { x: b.L / 2, y: 0 }; }
  function doors(l) { const b = l.b, n = (l.dock || {}).n || 0, s = (l.dock || {}).side, len = s === 'n' || s === 's' ? b.L : b.W, out = [];
    for (let i = 0; i < n; i++) { const c = len * (i + 1) / (n + 1), w = Math.min(3.5, len / (n + 1) * 0.7); out.push(s === 'n' ? { x: c - w / 2, y: b.W, w, d: 0 } : s === 'w' ? { x: 0, y: c - w / 2, w: 0, d: w } : s === 'e' ? { x: b.L, y: c - w / 2, w: 0, d: w } : { x: c - w / 2, y: 0, w, d: 0 }); }
    return out; }

  /* ---------- placement (item → home bin, units per pallet) ---------- */
  function normPlacement(p) { const o = J(p, {}) || {}, out = {}; Object.keys(o).forEach(c => { const x = o[c] || {}, bin = normBin(x.bin), per = Math.max(0, num(x.per)); if (bin || per) out[String(c)] = { bin, per }; }); return out; }
  const palletsOf = (qty, per) => qty <= 0 ? 0 : per > 0 ? Math.ceil(qty / per - 1e-9) : 1;

  /* ---------- fill: the stock of one warehouse in its bins ----------
     P = INV.position(moves) (Map code → { qty, wh: { WH: qty } }); items = [{ code, name, category, uom }] */
  function fill(l, placement, P, wh, items) {
    l = norm(l); placement = normPlacement(placement); const B = new Map(bins(l).map(b => [b.code, Object.assign(b, { items: [], pal: 0, qty: 0 })])), unplaced = [], byItem = new Map((items || []).map(i => [String(i.code), i]));
    const codes = new Set(); (P instanceof Map ? P : new Map()).forEach((p, code) => { if (num((p.wh || {})[wh]) > 0) codes.add(code); });
    codes.forEach(code => { const qty = num(P.get(code).wh[wh]), it = byItem.get(code) || { code, name: code }, pl = placement[code] || {}, pal = palletsOf(qty, pl.per), row = { code, name: it.name || code, category: it.category || '', uom: it.uom || '', qty, per: pl.per || 0, pal };
      const b = pl.bin && B.get(pl.bin); if (b) { b.items.push(row); b.pal += pal; b.qty += qty; } else unplaced.push(Object.assign(row, { bin: pl.bin || '', why: pl.bin ? 'bin ' + pl.bin + ' is not in this layout' : 'no bin' })); });
    let used = 0, cap = 0, pal = 0, over = 0; B.forEach(b => { cap += b.cap; pal += b.pal; if (b.pal) used++; b.over = b.pal > b.cap; if (b.over) over++; b.util = b.cap ? Math.min(9.99, b.pal / b.cap) : 0; });
    const inBins = Math.min(pal, cap);
    return { bins: B, unplaced: unplaced.sort((a, b) => b.qty - a.qty), kpi: { bins: B.size, used, empty: B.size - used, cap, pallets: pal, util: cap ? Math.round(inBins * 1000 / cap) / 10 : 0, over, unplaced: unplaced.length, unplacedPal: unplaced.reduce((s, x) => s + x.pal, 0) } };
  }

  /* ---------- auto-place: items without a home bin get the best free bin ----------
     biggest stock first · floor level first (forklift-friendly) · closest to the dock · a bin with room for all its pallets if there is one */
  function autoPlace(l, placement, P, wh, items, opt) {
    l = norm(l); opt = opt || {}; const pl = normPlacement(placement), f = fill(l, pl, P, wh, items), dp = dockPoint(l);
    const free = [...f.bins.values()].filter(b => !b.pal).map(b => Object.assign({}, b, { dist: Math.hypot(b.x + b.w / 2 - dp.x, b.y + b.d / 2 - dp.y) })).sort((a, b) => a.lv - b.lv || a.dist - b.dist || a.code.localeCompare(b.code));
    const done = [], skipped = [];
    f.unplaced.forEach(u => { if (opt.only && !opt.only.includes(u.code)) return; let k = free.findIndex(b => b.cap >= u.pal); if (k < 0) k = free.length ? 0 : -1;
      if (k < 0) { skipped.push(u.code); return; } const b = free.splice(k, 1)[0]; pl[u.code] = { bin: b.code, per: (pl[u.code] || {}).per || 0 }; done.push({ code: u.code, bin: b.code, pal: u.pal, cap: b.cap }); });
    return { placement: pl, done, skipped };
  }

  /* ---------- reports ---------- */
  function byRow(f) { const R = new Map(); f.bins.forEach(b => { const r = R.get(b.row) || { row: b.row, bins: 0, used: 0, cap: 0, pal: 0, over: 0 }; r.bins++; r.cap += b.cap; r.pal += b.pal; if (b.pal) r.used++; if (b.over) r.over++; R.set(b.row, r); }); return [...R.values()].map(r => Object.assign(r, { util: r.cap ? Math.round(Math.min(r.pal, r.cap) * 1000 / r.cap) / 10 : 0 })); }
  function find(f, q) { q = String(q || '').trim().toLowerCase(); if (!q) return []; const out = []; f.bins.forEach(b => { if (b.code.toLowerCase() === q || b.items.some(i => i.code.toLowerCase().includes(q) || String(i.name).toLowerCase().includes(q))) out.push(b.code); }); return out; }

  /* ---------- storage rows (one per warehouse) ---------- */
  const fromRow = r => ({ id: Number(r.id), wh: String(r.wh || r.title || ''), layout: norm(r.layoutjson), placement: normPlacement(r.placement) });
  const toFields = (wh, layout, placement) => ({ Title: wh, Wh: wh, LayoutJson: JSON.stringify(norm(layout)), Placement: JSON.stringify(normPlacement(placement)) });
  const LISTS = { [LIST]: [{ name: 'Wh', text: {} }, { name: 'LayoutJson', text: { allowMultipleLines: true, textType: 'plain' } }, { name: 'Placement', text: { allowMultipleLines: true, textType: 'plain' } }] };

  return { LIST, LISTS, DEF, SIDES, ZONE_COLORS, blank, generate, norm, validate, bins, foot, normBin, dockPoint, doors, normPlacement, palletsOf, fill, autoPlace, byRow, find, fromRow, toFields, rowIds };
});
