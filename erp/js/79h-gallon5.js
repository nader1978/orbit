
/* ORBIT MOBILE — 5 Gallon daily entry (port of the Power Apps screen scrN_5Gallon): DC's & Plant bottles, Oasis | Aqua | Oasis Zero.
   Lists: Bottle_Sites_tbl · Btl_DC_Daily_tbl · Btl_Plant_Daily_tbl. Save draft / Submit day; a Locked day is view-only. */
(function () {
  'use strict';
  const K = window.MOBXK; if (!K) return;
  const { reg, need, user, put, patch, saved, fail, prog, H, esc, nz, num, str, fmtN, today, toast, V, render, dOnly, dmy } = K;
  const BR = [['Oasis', 'Oas'], ['Aqua', 'Aqu'], ['Oasis Zero', 'Zer']];
  const I = (k, l, g) => ({ k, l, g });
  const DEF = {
    DC: [I('FG_Recv_BU', "Receive from BU's", 'FG'), I('FG_Rel_Sales', 'Release to Sales', 'FG'), I('FG_Stock_Good', 'Stock in hand - good to release', 'FG'),
      ...['Usable:Empty usable', 'OCS:OCS', 'Leaked:Leaked', 'Disposed:Dispose', 'CustRet:Customer return'].map(x => I('EMP_RcvSales_' + x.split(':')[0], x.split(':')[1], 'EMP from sales')),
      I('EMP_Return_Plant', 'Return to Plant', 'EMP return & stock'), I('EMP_Stock_Usable', 'Stock - empty usable', 'EMP return & stock'), I('EMP_Stock_OCS', 'Stock - OCS', 'EMP return & stock'), I('EMP_Stock_Leaked', 'Stock - leaked', 'EMP return & stock'),
      I('RM_Empty_Racks', 'Empty racks', 'Racks'), I('RM_Racks_Basis', 'Racks basis', 'Racks')],
    Plant: [I('FG_Recv_Prod', 'Received from production', 'FG'), I('FG_Rel_Sales', 'Release to Sales', 'FG'), I('FG_Rls_DCs', "Release to DC's", 'FG'), I('FG_Stock_Good', 'Stock - good to release', 'FG'), I('FG_Stock_QCHold', 'Stock - QC hold', 'FG'),
      I('EMP_RcvDC_Usable', 'Empty usable', "EMP from DC's"), I('EMP_RcvDC_OCS', 'OCS', "EMP from DC's"), I('EMP_RcvDC_Leaked', 'Leaked', "EMP from DC's"),
      ...['Usable:Empty usable', 'OCS:OCS', 'Leaked:Leaked', 'Disposed:Dispose', 'CustRet:Customer return'].map(x => I('EMP_RcvSales_' + x.split(':')[0], x.split(':')[1], 'EMP from sales')),
      I('EMP_Recv_NewBtls', 'Received new bottles', 'EMP new & production'), I('EMP_Rel_Prod', 'Release to production', 'EMP new & production'),
      I('EMP_Stock_Usable', 'Empty usable', 'EMP stock'), I('EMP_Stock_OCS', 'OCS', 'EMP stock'), I('EMP_Stock_Leaked', 'Leaked', 'EMP stock'), I('EMP_Stock_ProdReject', 'Production reject', 'EMP stock'), I('EMP_Stock_QCHold', 'QC hold', 'EMP stock'),
      I('RM_Empty_Racks', 'Empty racks', 'Racks'), I('RM_Racks_Basis', 'Racks basis', 'Racks')]
  };
  const LIST = { DC: 'Btl_DC_Daily_tbl', Plant: 'Btl_Plant_Daily_tbl' };
  const type = v => v.g5t === 'Plant' ? 'Plant' : 'DC';
  const rowsOf = (d, v) => (d[type(v) === 'DC' ? 'dc' : 'pl'] || []);
  const find = (d, v, brand) => rowsOf(d, v).find(r => dOnly(r.entrydate) === (v.g5d || today()) && str(r.site) === (v.g5s || '') && str(r.brand) === brand);
  const sites = (d, v) => (d.s || []).filter(s => str(s.sitetype) === (type(v) === 'DC' ? 'DC' : 'Plant') && String(s.active) !== 'false' && String(s.active) !== '0').sort((a, b) => num(a.sortorder) - num(b.sortorder)).map(s => str(s.title)).filter((x, i, a) => x && a.indexOf(x) === i);
  const sum = (v, keys, b) => keys.reduce((s, k) => s + num(((v.g5in || {})[k] || {})[b]), 0);
  const groupTot = (v, g) => BR.map(([b, c]) => c + ' ' + fmtN(sum(v, DEF[type(v)].filter(i => i.g === g).map(i => i.k), c))).join(' · ');

  function fill(v, d) {   /* load the saved figures of the day into the screen */
    const T = type(v), st = {}, o = {}; let status = 'New', lock = false;
    BR.forEach(([b, c]) => { const r = find(d, v, b); if (r) { status = str(r.status) || status; if (/^locked$/i.test(str(r.status))) lock = true; } DEF[T].forEach(i => { (o[i.k] = o[i.k] || {})[c] = r && r[nz(i.k)] != null && r[nz(i.k)] !== '' ? String(r[nz(i.k)]) : ''; }); });
    v.g5in = o; v.g5lock = lock; v.g5st = status; v.g5ok = (v.g5s || '') + '|' + (v.g5d || '') + '|' + T;
  }

  async function save(v, d, st) {
    const T = type(v), site = v.g5s; if (!site) return toast('Choose the site first.', 'warn');
    if (v.g5lock) return toast('This day is locked.', 'warn');
    const u = await user(), loc = str(((d.s || []).find(s => str(s.title) === site) || {}).locationid), date = v.g5d || today(); let made = 0;
    prog(3, '5 Gallon ' + site);
    try {
      for (const [b, c] of BR) {
        const vals = {}; DEF[T].forEach(i => { const x = ((v.g5in || {})[i.k] || {})[c]; vals[i.k] = x === '' || x == null || !isFinite(+x) ? null : Math.max(0, Math.round(+x)); });
        const ex = find(d, v, b), any = Object.values(vals).some(x => x != null);
        if (!any && !ex) continue;
        const F = { Title: date + '|' + site + '|' + b, Entry_Date: date, Site: site, Brand: b, Status: st, Entered_By: K.me() || (u.row && str(u.row.username)) || '', Location_ID: loc };
        DEF[T].forEach(i => { if (vals[i.k] != null) F[i.k] = vals[i.k]; });
        const r = ex ? await patch(LIST[T], ex.id, F, '5 Gallon ' + site) : await put(LIST[T], F, '5 Gallon ' + site); made++; saved(r, '5 Gallon ' + (st === 'Submitted' ? 'day submitted' : 'draft') + ' · ' + site + ' · ' + b);
      }
      if (!made) toast('Nothing to save — enter at least one figure.', 'warn');
      v.g5ok = ''; need('x_gallon5', reg_.lists, true);
    } catch (e) { fail('5 Gallon', e); }
  }

  const reg_ = { lists: { s: ['Bottle_Sites_tbl'], dc: ['Btl_DC_Daily_tbl'], pl: ['Btl_Plant_Daily_tbl'] } };
  reg('x_gallon5', {
    lists: reg_.lists,
    load(v, f) { if (!v.g5d) v.g5d = today(); need('x_gallon5', this.lists, f); },
    view(v, d) {
      const T = type(v), st = sites(d, v), key = (v.g5s || '') + '|' + (v.g5d || '') + '|' + T;
      if (v.g5s && !d.busy && v.g5ok !== key) fill(v, d);
      const lock = !!v.g5lock, groups = [...new Set(DEF[T].map(i => i.g))];
      let h = H.head('🫙', '5 Gallon', "DC's & Plant bottles · Oasis | Aqua | Oasis Zero", '#0ea5e9') + H.load(d)
        + H.card('', H.seg('g5t', [['DC', "🏬 DC's"], ['Plant', '🏭 Plant']], 'DC')
          + H.f('Date', H.date('g5d')) + H.f('Site', H.sel('g5s', st, { ph: st.length ? '— choose the site —' : 'No site found in Bottle_Sites_tbl' }))
          + (v.g5s ? `<div style="margin-top:8px">${H.pill(lock ? '🔒 Locked' : v.g5st || 'New', lock ? 'b' : /submitted/i.test(v.g5st) ? 'g' : 'o')}</div>` : ''));
      if (!v.g5s) return h + H.card('', H.empty('Choose the site to enter the day.'));
      groups.forEach(g => {
        h += H.card(esc(g), `<div style="display:grid;grid-template-columns:1fr repeat(3,64px);gap:6px;align-items:center;font-size:11px;color:var(--mut);margin-bottom:4px"><span></span>${BR.map(([b]) => `<b style="text-align:center">${esc(b)}</b>`).join('')}</div>`
          + DEF[T].filter(i => i.g === g).map(i => `<div style="display:grid;grid-template-columns:1fr repeat(3,64px);gap:6px;align-items:center;margin-bottom:6px"><span style="font-size:12.5px">${esc(i.l)}</span>${BR.map(([b, c]) => `<input class="g5in" inputmode="numeric" pattern="[0-9]*" data-k="${i.k}" data-c="${c}" value="${esc(((v.g5in || {})[i.k] || {})[c] || '')}" placeholder="-" ${lock ? 'disabled' : ''} style="width:100%;text-align:center;padding:8px 2px">`).join('')}</div>`).join('')
          + `<div class="mb-hint" data-g5tot="${esc(g)}" style="margin-top:6px">Total · ${esc(groupTot(v, g))}</div>`);
      });
      if (lock) h += `<div class="mb-hint" style="margin:6px 4px">🔒 This day is locked — ask an administrator to change it.</div>`;
      else h += `<div style="margin:4px 0 16px;display:flex;flex-direction:column;gap:8px">${H.btn('💾 Save draft', 'g5Draft', 's')}${H.btn('✔ Submit day', 'g5Submit', 'p')}</div>`;
      return h;
    },
    onChange(k, val, v) { if (k === 'g5t') { v.g5s = ''; v.g5ok = ''; } if (k === 'g5d' || k === 'g5s') v.g5ok = ''; },
    act: {
      g5Draft(t, v, d) { return save(v, d, 'Draft'); },
      g5Submit(t, v, d) { if (!confirm('Submit ' + v.g5s + ' for ' + dmy(v.g5d) + '? Blank figures are left empty.')) return; return save(v, d, 'Submitted'); }
    }
  });

  /* the figure boxes keep their value in v.g5in (they are not data-v fields); totals refresh while typing */
  document.addEventListener('input', e => {
    const i = e.target.closest && e.target.closest('input.g5in'); if (!i) return;
    const v = V(); if (!v) return; v.g5in = v.g5in || {}; (v.g5in[i.dataset.k] = v.g5in[i.dataset.k] || {})[i.dataset.c] = i.value.replace(/[^0-9]/g, '');
    document.querySelectorAll('[data-g5tot]').forEach(n => { n.textContent = 'Total · ' + groupTot(v, n.dataset.g5tot); });
  }, true);
})();

