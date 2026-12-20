/* ============================================================
   ORBIT MARKETPLACE — screen x_shopmkt (Distributions → Online Shop → Marketplace) + the order sync
   Overview · Sellers (approve, fee plan, delivery mode, payout method) · Products (approve → inventory item + shop product)
   · Seller orders · Statements (automatic fees → posted to the books → payout) · Settings · Set up
   MKT_UI.sync(set) runs with the shop's inbox check: web orders with seller items → seller orders; seller progress → the customer's order.
   Uses MKT (79m7), SHOP / SHOP_UI (79m4 / 79m5), FIN / FINSTORE / FIN_UI (finance), INV (items).
   ============================================================ */
(function () {
  'use strict';
  const K = window.MOBXK, M = window.MKT, P = window.SHOP, U = window.SHOP_UI, F = window.FIN, S = window.FINSTORE, FU = window.FIN_UI, I = window.INV;
  if (!K || !M || !P || !U || !F || !S || !FU) return;
  const { reg, D, H, esc, str, num, toast, V, render, cur, A, get, drop, iso, me, today, dmy } = K, { table, n2, money, acctOpts } = FU;
  const KEY = 'x_shopmkt', r2 = n => Math.round((n + Number.EPSILON) * 100) / 100;
  const COL = { otp: '#94a3b8', pending: '#d97706', approved: '#15803d', suspended: '#dc2626', rejected: '#64748b', new: '#d97706', accepted: '#2563eb', shipped: '#0891b2', received: '#7c3aed', delivered: '#15803d', cancelled: '#64748b', returned: '#475569', changes: '#c2410c', draft: '#64748b', paid: '#15803d', void: '#94a3b8' };
  const pill = (s, words) => `<span class="mb-pill ei-st" style="--c:${COL[s] || '#64748b'}">${esc((words || {})[s] || s)}</span>`;
  const hist = (h, t) => JSON.stringify((h || []).concat([{ at: iso(), by: me(), text: t }]).slice(-40));
  const L = (n, map, force) => get(n, null, force).then(r => r.map(map));
  const css = document.createElement('style'); css.textContent = `
#mob .mk-ims{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0}#mob .mk-ims img{width:96px;height:96px;object-fit:cover;border-radius:10px;border:1px solid var(--cardb,#e2e8f0);background:#f8fafc}
#mob .mk-tbl{width:100%;border-collapse:collapse;font-size:13px}#mob .mk-tbl th,#mob .mk-tbl td{padding:6px;border-bottom:1px solid var(--cardb,#eef2f7);text-align:start}#mob .mk-tbl td.n,#mob .mk-tbl th.n{text-align:end}
#mob .mk-g{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:8px}#mob .mk-tot b{font-size:16px}#mob .mk-scroll{overflow-x:auto}
#mob .mk-chk label{display:inline-flex;align-items:center;gap:8px;margin:4px 14px 4px 0;font-weight:500}#mob .mk-chk input{width:18px;height:18px}`;
  document.head.appendChild(css);

  /* ---------- data ---------- */
  async function data(force) {
    const b = await U.bundle(force, { cat: 1, stock: 1 }); if (b.missing) return b;
    const j = [], add = (k, p) => j.push(p.then(x => { b[k] = x; }));
    add('sellers', L('Shop_Sellers', M.sellerFromRow, force).catch(e => { if (/not found/i.test(e.message)) b.mkMissing = true; return []; }));
    add('sprods', L('Shop_SellerProducts', M.prodFromRow, force).catch(() => []));
    add('sos', L('Shop_SellerOrders', M.soFromRow, force).catch(() => []));
    add('stmts', L('Shop_SellerStatements', M.stmtFromRow, force).catch(() => []));
    await Promise.all(j); b.mset = M.settings(b.set.market); return b;
  }
  function load(force) { const d = D[KEY] = D[KEY] || {}; d.busy = 1; if (cur() === KEY) render(); data(force).then(b => { Object.keys(d).forEach(k => { if (k !== 'busy') delete d[k]; }); Object.assign(d, b); }).catch(e => { d.err = e.message; }).finally(() => { d.busy = 0; if (cur() === KEY) render(); }); }
  const sellerOf = (d, code) => (d.sellers || []).find(s => s.code === code);
  async function mailSeller(s, subj, html) { const mset = M.settings((D[KEY] && D[KEY].set || {}).market); if (!s || !s.email || typeof mailSend_send !== 'function' || mset.mailSellers === false) return; try { await mailSend_send({ to: s.email, subject: subj, html: `<div style="font-family:Segoe UI,Arial,sans-serif;max-width:560px;color:#1f2937">${html}</div>` }); } catch (e) { console.warn('[marketplace] mail', e.message); } }

  /* ---------- the sync (runs with the shop's inbox check every minute while the shop pages are open) ---------- */
  let SYNC = null;
  async function sync(set) { while (SYNC) { try { await SYNC; } catch (e) {} } SYNC = sync0(set); try { return await SYNC; } finally { SYNC = null; } }   /* one at a time: a second call waits, then runs */
  async function sync0(set) {
    let n = 0;
    {
      const mset = M.settings(set.market); if (!mset.on) return 0;
      const [orders, sos, prods, sellers] = await Promise.all([L('Shop_Orders', P.ordFromRow, true), L('Shop_SellerOrders', M.soFromRow, true).catch(() => null), L('Shop_Products', P.prodFromRow, true).catch(() => []), L('Shop_Sellers', M.sellerFromRow, true).catch(() => [])]);
      if (!sos) return 0; const isSeller = l => l.code && (l.seller || (prods.find(p => p.code === l.code) || {}).sellerCode);
      for (const o of orders) {
        if (!(o.lines || []).some(isSeller)) continue; let parts = sos.filter(s => s.no === o.no);
        /* 1. a confirmed order with seller items → one seller order per seller, the customer's order waits for them */
        if (!parts.length && o.status === 'confirmed') {
          for (const so of M.sellerOrdersFor(o, prods, sellers)) { const id = Number((await A().add('Shop_SellerOrders', M.soToFields(so))).id); so.id = id; sos.push(so); parts.push(so); const s = sellerOf({ sellers }, so.seller);
            await mailSeller(s, 'New order ' + so.no + ' · ' + set.shopName, `<h2>New order ${esc(so.no)}</h2><p>${so.lines.map(l => esc(l.description) + ' × ' + l.qty).join('<br>')}</p><p>${so.ship === 'direct' ? 'Please accept it and ship it to the customer.' : 'Please accept it and send it to our warehouse.'} Open your seller page to see the details.</p>`); }
          await U.move(o, 'sourcing', set); n++; drop('Shop_SellerOrders'); continue; }
        if (!parts.length) continue;
        /* 2. the customer's order was cancelled / delivered / returned on our side → the seller orders follow */
        const upd = async (so, to, extra) => { const f = Object.assign({ Status: to, Timeline: JSON.stringify((so.timeline || []).concat([{ at: iso(), s: to, t: 'ORBIT: ' + to }]).slice(-40)) }, extra || {}); await A().upd('Shop_SellerOrders', so.id, f); so.status = to; Object.assign(so, { deliveredAt: f.DeliveredAt || so.deliveredAt }); n++; };
        if (o.status === 'cancelled') { for (const so of parts.filter(x => ['new', 'accepted'].includes(x.status))) await upd(so, 'cancelled'); continue; }
        if (o.status === 'delivered') { for (const so of parts.filter(x => ['shipped', 'received', 'accepted'].includes(x.status))) await upd(so, 'delivered', { DeliveredAt: iso() }); continue; }
        if (o.status === 'returned') { for (const so of parts.filter(x => x.status === 'delivered')) await upd(so, 'returned'); continue; }
        /* 3. the sellers moved → the customer's order moves (at most two steps: shipped → out for delivery → delivered) */
        for (let k = 0; k < 2; k++) { const nx = M.customerNext(o, parts, prods); if (!nx || !P.canGo(o.status, nx.to)) break;
          await U.move(o, nx.to, set); o.timeline = (o.timeline || []).concat([Object.assign(P.tl(nx.to, nx.why, ''), { internal: 1 })]); await U.save(o, set, null, {}); n++; }
      }
      if (n) drop('Shop_SellerOrders', 'Shop_Orders');
      /* 4. a seller changed its store page (address, logo, about) → publish again so the website shows it */
      try { const sig = JSON.stringify(sellers.filter(x => x.status === 'approved').map(x => [x.code, x.name, x.store])), key = 'orbit_mkt_store_sig', old = localStorage.getItem(key);
        if (old !== sig) { localStorage.setItem(key, sig); if (old != null || sellers.some(x => x.store && x.store.slug)) await U.publish('orders'); } } catch (e) {}
    }
    return n;
  }

  /* ---------- actions on sellers ---------- */
  async function approveSeller(d, s, v) {
    const mset = d.mset, code = s.code || M.nextCode(mset.prefix || 'SLR', (d.sellers || []).map(x => x.code).filter(Boolean)); let sup = s.supplierId;
    if (!sup) sup = String((await S.add('Fin_Suppliers', { Title: s.name, TRN: s.trn || '', LegalId: s.license || '', LegalIdType: 'TL', Email: s.email, Emirate: s.emirate || '', City: s.city || '', Country: s.country || 'AE', AddressLine: (s.address || {}).line || '', PaymentTerms: 0 })).id);
    const plan = v.plan || s.plan || mset.plan;
    await A().upd('Shop_Sellers', s.id, { Code: code, Status: 'approved', SupplierId: sup, Plan: JSON.stringify(M.normPlan(plan)), ShipMode: s.ship || mset.ship, ApprovedBy: me(), ApprovedAt: iso(), StatusWhy: '', History: hist(s.history, 'Approved as ' + code) });
    drop('Shop_Sellers'); S.drop('Fin_Suppliers');
    await mailSeller(s, 'Your seller account is approved · ' + d.set.shopName, `<h2>Welcome, ${esc(s.name)}!</h2><p>Your seller code is <b>${esc(code)}</b>. You can now add products on your seller page — we review each one before it goes on the website.</p><p>Fees: ${esc(M.planText(plan))}.</p>`);
    return code;
  }
  async function setSellerStatus(d, s, to, why) { await A().upd('Shop_Sellers', s.id, { Status: to, StatusWhy: why || '', History: hist(s.history, to + (why ? ' · ' + why : '')) }); drop('Shop_Sellers');
    if (to === 'suspended' || to === 'approved') await U.publish('orders');   /* a suspended seller's products leave the website at once */
    await mailSeller(s, 'Your seller account · ' + d.set.shopName, `<p>Your seller account is now <b>${esc(M.SELLER_STATUS[to])}</b>.${why ? '<br>' + esc(why) : ''}</p>`); }

  /* ---------- product approval → inventory item + shop product ---------- */
  async function approveProduct(d, p) {
    const s = sellerOf(d, p.seller); if (!s || s.status !== 'approved') throw new Error('The seller ' + p.seller + ' is not approved');
    /* a seller who sells only in other countries gives no base price: the books use the first country's price at the shop's rate */
    const CS = (d.set && d.set.countries) || {}, CSB = String(CS.base || 'AE').toUpperCase(), on = (CS.on || []).map(x => String(x).toUpperCase());
    let basePrice = num(p.price); if (!(basePrice > 0)) { const c = Object.keys(p.prices || {}).find(k => num(p.prices[k]) > 0 && num(((CS.c || {})[k] || {}).rate) > 0); if (!c) throw new Error('This product has no price in ' + CSB + ' and no country with a rate — set the rates in Online Shop → Settings → 🌍 Countries'); basePrice = r2(num(p.prices[c]) * num(CS.c[c].rate)); }
    const sold = (p.only && p.only.length ? p.only : s.sell || [CSB]).filter(c => c === CSB || on.includes(c));
    const items = d.items || [], code = p.itemCode || M.itemCode(s.code, p.sku, p.id), it = items.find(x => x.code === code), plan = M.normPlan(s.plan || d.mset.plan), ex = P.exVat(basePrice, p.vat || 'S');
    const itemF = { Title: p.name, Code: code, NameAr: p.nameAr || '', Kind: 'goods', Category: p.category || '', UoM: p.uom || 'pcs', VatCat: p.vat || 'S', Source: 'seller', SrcId: s.code, Active: '1', SalesPrice: r2(basePrice) };
    if (it) await S.upd('Inv_Items', it.id, itemF); else await S.add('Inv_Items', Object.assign(itemF, { StdCost: 0, Reorder: 0 }));
    const old = (d.prods || []).find(x => x.code === code), cost = plan.type === 'fixed' ? ex : r2(ex * (1 - M.pctFor(plan, p.category) / 100));
    const prod = Object.assign({}, old || {}, { code, name: p.name, nameAr: p.nameAr, published: true, category: p.category, brand: p.brand, price: basePrice, wasPrice: num(p.price) > 0 ? p.wasPrice : 0, prices: p.prices || {}, was: p.was || {}, only: sold.length && sold.length < new Set([CSB].concat(on)).size ? sold : [], minQty: p.minQty, maxQty: p.maxQty, descEn: p.descEn, descAr: p.descAr, images: p.images,
      supplierId: s.supplierId, supplierName: s.name, supplierSku: p.sku, dropShip: s.ship !== 'warehouse', available: p.available, cost, leadDays: p.leadDays, sellerCode: s.code, tags: (old && old.tags) || [], specs: (old && old.specs) || [] });
    if (old) await A().upd('Shop_Products', old.id, P.prodToFields(prod)); else await A().add('Shop_Products', P.prodToFields(prod));
    await A().upd('Shop_SellerProducts', p.id, { Status: 'approved', ItemCode: code, Reason: '', ReviewedBy: me(), ReviewedAt: iso() });
    drop('Shop_Products', 'Shop_SellerProducts'); S.drop('Inv_Items'); await U.publish('orders');
    await mailSeller(s, 'Product approved: ' + p.name, `<p>Your product <b>${esc(p.name)}</b> is approved and on the website (item ${esc(code)}).</p>`);
    return code;
  }
  async function reviewProduct(d, p, to, why) { await A().upd('Shop_SellerProducts', p.id, { Status: to, Reason: why || '', ReviewedBy: me(), ReviewedAt: iso() }); drop('Shop_SellerProducts');
    const s = sellerOf(d, p.seller); await mailSeller(s, (to === 'rejected' ? 'Product not accepted: ' : 'Changes needed: ') + p.name, `<p><b>${esc(p.name)}</b> — ${esc(M.PROD_STATUS[to])}.</p><p>${esc(why || '')}</p>`); }
  /* the availability switch the seller changes on its page goes live at the next publish */
  async function syncAvailability(d) { let n = 0; for (const p of (d.sprods || []).filter(x => x.status === 'approved' && x.itemCode)) { const sp = (d.prods || []).find(x => x.code === p.itemCode); if (sp && sp.available !== p.available) { await A().upd('Shop_Products', sp.id, { Available: p.available ? '1' : '0' }); n++; } } if (n) { drop('Shop_Products'); await U.publish('orders'); } return n; }

  /* ---------- statements ---------- */
  async function makeStatements(d, upto) {
    const out = []; for (const s of (d.sellers || []).filter(x => x.status === 'approved' || x.status === 'suspended')) {
      if ((d.stmts || []).some(x => x.seller === s.code && x.status === 'draft')) continue;
      const per = M.nextPeriod(s, d.stmts, d.mset, upto || today()); if (per.from > per.to) continue;
      const st = M.statement(s, d.sos, d.stmts, per.from, per.to, d.mset); if (st.empty) continue;
      const no = await S.next('mkt-stmt', d.mset.stmtPrefix || 'MST');
      await A().add('Shop_SellerStatements', { Title: no, StatementNo: no, SellerCode: s.code, SellerId: String(s.id), PeriodFrom: st.from, PeriodTo: st.to, Status: 'draft', Goods: st.goods, GoodsVat: st.goodsVat, Fees: st.fees, FeeVat: st.feeVat, NetPay: st.net, LinesJson: JSON.stringify(st.lines), History: hist([], 'Made') });
      out.push(no + ' · ' + s.name + ' · ' + n2(st.net)); }
    drop('Shop_SellerStatements'); return out;
  }
  async function approveStatement(d, st) {
    const s = sellerOf(d, st.seller); if (!s || !s.supplierId) throw new Error('The seller has no supplier account'); const fb = await FU.bundle(true, {});
    if (!fb.accts.some(a => a.code === String(d.mset.feeAccount))) throw new Error('The fee account ' + d.mset.feeAccount + ' is not in the chart — Marketplace → Set up → Add the fee account');
    /* the orders on it must still be as they were (nobody changed them meanwhile) */
    for (const l of st.lines.filter(x => x.so)) { const so = (d.sos || []).find(x => x.id === l.so); if (!so) throw new Error('Seller order ' + l.order + ' is gone'); if (l.type === 'sale' && (so.statement || so.status !== 'delivered')) throw new Error(l.order + ' changed — void this statement and make it again'); }
    const map = Object.assign({}, I && I.defaultMap ? I.defaultMap(fb.accts) : {}, fb.map), e = M.statementEntry(st, s, map, d.mset, today()), chk = F.checkEntry(e, fb.accts, fb.set); if (!chk.ok) throw new Error(chk.errors.join(' · '));
    const r = await S.post(Object.assign(e, { lines: chk.lines }));
    for (const l of st.lines.filter(x => x.so)) await A().upd('Shop_SellerOrders', l.so, l.type === 'sale' ? { StatementNo: st.no } : { AdjNo: st.no });
    await A().upd('Shop_SellerStatements', st.id, { Status: 'approved', JournalNo: r.no, History: hist(st.history, 'Approved · journal ' + r.no) }); drop('Shop_SellerStatements', 'Shop_SellerOrders');
    await mailSeller(s, 'Statement ' + st.no + ' · ' + d.set.shopName, `<h2>Statement ${esc(st.no)}</h2><p>${esc(st.from)} to ${esc(st.to)}</p><p>Sales ${n2(st.goods)} · VAT ${n2(st.goodsVat)} · fees ${n2(st.fees)} · VAT on fees ${n2(st.feeVat)}</p><p><b>${st.net >= 0 ? 'To be paid to you' : 'You owe us'}: ${esc(d.set.currency || 'AED')} ${n2(Math.abs(st.net))}</b></p>`);
    return r.no;
  }
  async function payStatement(d, st, acc, ref) {
    const s = sellerOf(d, st.seller); if (!s.payoutOk || !s.payout) throw new Error('The seller has no approved payout method yet'); if (!acc) throw new Error('Choose the bank / cash account the money goes from');
    const fb = await FU.bundle(true, {}), e = M.payoutEntry(st, s, fb.map, acc, today(), ref), chk = F.checkEntry(e, fb.accts, fb.set); if (!chk.ok) throw new Error(chk.errors.join(' · '));
    const r = await S.post(Object.assign(e, { lines: chk.lines }));
    await A().upd('Shop_SellerStatements', st.id, { Status: 'paid', PayMethod: s.payout.method, PayRef: ref || '', PaidAt: iso(), PayJournal: r.no, PayAccount: acc, History: hist(st.history, 'Paid · ' + (ref || '') + ' · journal ' + r.no) }); drop('Shop_SellerStatements');
    await mailSeller(s, 'Payment sent · ' + st.no, `<p>We paid statement <b>${esc(st.no)}</b>: ${esc(d.set.currency || 'AED')} ${n2(st.net)} by ${esc(M.PAYOUT[s.payout.method] || s.payout.method)}${ref ? ' (ref ' + esc(ref) + ')' : ''}.</p>`);
    return r.no;
  }

  /* ---------- screen ---------- */
  reg(KEY, {
    load(v, f) { load(f); },
    view(v, d) {
      const tab = v.tab || 'home', mset = d.mset || M.settings(''), sellers = d.sellers || [], sp = d.sprods || [], sos = d.sos || [], st = d.stmts || [];
      const pendS = sellers.filter(s => s.status === 'pending'), pendP = sp.filter(p => p.status === 'pending'), openO = sos.filter(s => ['new', 'accepted', 'shipped'].includes(s.status)), due = st.filter(x => x.status === 'approved'), reqP = sellers.filter(s => s.payoutReq && (!s.payoutOk || JSON.stringify(s.payoutReq.iban || s.payoutReq.method) !== JSON.stringify((s.payout || {}).iban || (s.payout || {}).method)));
      const head = H.head('🤝', 'Marketplace', 'Other sellers on your online shop — approvals, orders, fees and payouts', '#9333ea') + (d.busy && !d.set ? `<div class="mx-ld"><i></i><i></i><i></i> Loading…</div>` : d.err ? `<div class="mb-hint mb-bad">⚠ ${esc(d.err)}</div>` : '')
        + H.tabs('tab', [['home', '📊 Overview'], ['sellers', '🏪 Sellers', pendS.length || null], ['prods', '📦 Products', pendP.length || null], ['orders', '🧾 Seller orders', openO.length || null], ['stmts', '💰 Statements', due.length || null], ['set', '⚙️ Settings'], ['setup', '🧰 Set up']], 'home');
      if (!d.set) return head; if (d.missing) return head + H.card('', '<div class="mb-hint mb-bad">Set up the online shop first.</div>');
      if (d.mkMissing && tab !== 'setup') return head + H.card('', `<div class="mb-hint mb-bad">The marketplace lists are not in SharePoint yet.</div>${H.btn('🧰 Set up', 'mkTab', 'p', 'data-t="setup"')}`);
      if (tab === 'setup') return head + setupTab(v, d);
      if (tab === 'set') return head + settingsTab(v, d);
      if (tab === 'sellers') return head + sellersTab(v, d);
      if (tab === 'prods') return head + prodsTab(v, d);
      if (tab === 'orders') return head + ordersTab(v, d);
      if (tab === 'stmts') return head + stmtsTab(v, d);
      const link = d.set.siteUrl ? d.set.siteUrl.replace(/#.*$/, '').replace(/[^/]*$/, '') + 'seller.html' : '';
      const sales = r2(sos.filter(s => ['delivered', 'shipped', 'received'].includes(s.status) && String(s.placedAt).slice(0, 7) === today().slice(0, 7)).reduce((x, s) => x + s.gross, 0));
      const fees = r2(st.filter(x => x.status !== 'void' && x.status !== 'draft').reduce((x, s) => x + s.fees, 0));
      return head + (!mset.on ? H.card('', `<div class="mb-hint">The marketplace is <b>closed</b> — sellers cannot register yet. Turn it on in Settings.</div>${H.btn('⚙️ Settings', 'mkTab', 'p', 'data-t="set"')}`) : '')
        + H.kpis([['Sellers', String(sellers.filter(s => s.status === 'approved').length)], ['Waiting approval', String(pendS.length), pendS.length ? 'o' : ''], ['Products to review', String(pendP.length), pendP.length ? 'o' : ''], ['Open seller orders', String(openO.length)], ['Seller sales this month', n2(sales)], ['Fees earned', n2(fees)], ['Statements to pay', String(due.length), due.length ? 'o' : ''], ['Payout methods to approve', String(reqP.length), reqP.length ? 'o' : '']])
        + H.card('Seller page', link ? `<div class="ei-kv"><span>Sellers register and sign in here</span><b><a href="${esc(link)}" target="_blank" rel="noopener">${esc(link)}</a></b></div>` : '<span class="mb-hint">Set the website address in Online Shop → Settings to see the seller page link.</span>')
        + H.card('How it works', `<ol style="margin:0;padding-inline-start:18px;line-height:1.7"><li>A seller registers on the seller page (e-mail code) and accepts your terms.</li><li>You approve the seller here, set the fee plan, the delivery mode and approve the payout method.</li><li>The seller adds products; you approve each one — it becomes an item and goes on the website ("Sold by …").</li><li>A web order with the seller's items creates a seller order; the seller accepts and ships.</li><li>After the return window, statements work out the fees automatically; approving posts them to the books; paying posts the payout.</li></ol>`);
    },
    act: {
      mkTab(t, v) { v.tab = t.dataset.t; v.sel = null; render(); },
      mkBack(t, v) { v.sel = null; render(); },
      mkOpen(t, v) { v.sel = t.dataset.i; render(); },
      async mkSetup(t, v, d) { if (v.su) return; v.su = 'Creating…'; render(); try { v.out = await FU.setupLists(Object.assign({}, M.LISTS, { Shop_Settings: P.LISTS.Shop_Settings, Shop_Products: P.LISTS.Shop_Products }), x => { v.su = x + '…'; render(); }); drop(...M.LIST_NAMES, 'Shop_Settings', 'Shop_Products'); toast('✅ Marketplace lists are ready', 'success'); } catch (e) { v.out = ['✘ ' + e.message]; toast(e.message, 'error'); } v.su = ''; load(true); },
      async mkAcc(t, v, d) { try { const fb = await FU.bundle(true, {}); const a = M.COA_ADD[0]; if (fb.accts.some(x => x.code === a.code)) return toast('Account ' + a.code + ' is already in the chart', 'info'); await S.add('Fin_Accounts', F.acctToFields(a)); S.drop('Fin_Accounts'); toast('✅ Account ' + a.code + ' ' + a.name + ' added', 'success'); } catch (e) { toast(e.message, 'error'); } },
      async mkSaveSet(t, v, d) { const m = readSettings(v, d); if (!d.set.row) return toast('Save the shop settings first', 'warn');
        await A().upd('Shop_Settings', d.set.row.id, { Market: JSON.stringify(m) }); drop('Shop_Settings'); toast('✅ Marketplace settings saved', 'success'); v.__s = 0; await U.publish('orders'); load(true); },
      mkTermsUp(t, v) { v.m_tv = String((Number(v.m_tv) || 1) + 1); toast('Terms version ' + v.m_tv + ' — sellers accept it at their next sign-in (after you Save)', 'info'); render(); },
      mkPayTog(t, v) { const k = t.dataset.k, a = (v.m_pay || []).slice(); const i = a.indexOf(k); if (i >= 0) a.splice(i, 1); else a.push(k); v.m_pay = a; render(); },
      /* sellers */
      async mkApprove(t, v, d) { const s = (d.sellers || []).find(x => String(x.id) === v.sel); try { const plan = planFromV(v); const code = await approveSeller(d, s, { plan }); toast('✅ ' + s.name + ' approved as ' + code, 'success'); load(true); } catch (e) { toast(e.message, 'error'); } },
      async mkSStatus(t, v, d) { const s = (d.sellers || []).find(x => String(x.id) === v.sel), to = t.dataset.to; if ((to === 'rejected' || to === 'suspended') && !str(v.why)) return toast('Write the reason (the seller sees it)', 'warn'); try { await setSellerStatus(d, s, to, str(v.why)); toast('Seller ' + M.SELLER_STATUS[to].toLowerCase(), 'success'); v.why = ''; load(true); } catch (e) { toast(e.message, 'error'); } },
      async mkSave(t, v, d) { const s = (d.sellers || []).find(x => String(x.id) === v.sel); const plan = planFromV(v); try { await A().upd('Shop_Sellers', s.id, { Plan: JSON.stringify(plan), ShipMode: v.s_ship || 'direct', Notes: str(v.s_notes), History: hist(s.history, 'Plan: ' + M.planText(plan) + ' · ' + (v.s_ship || 'direct')) }); drop('Shop_Sellers'); toast('✅ Saved', 'success'); load(true); } catch (e) { toast(e.message, 'error'); } },
      async mkPayOk(t, v, d) { const s = (d.sellers || []).find(x => String(x.id) === v.sel), req = s.payoutReq, err = M.checkPayout(req, d.mset.payouts); if (err.length) return toast(err.join(' · '), 'warn');
        try { await A().upd('Shop_Sellers', s.id, { Payout: JSON.stringify(req), PayoutOk: '1', History: hist(s.history, 'Payout method approved: ' + M.PAYOUT[req.method] + (req.iban ? ' ' + M.maskIban(req.iban) : '')) }); drop('Shop_Sellers'); await mailSeller(s, 'Payout method approved', `<p>Your payout method is approved: ${esc(M.PAYOUT[req.method])}${req.iban ? ' · ' + esc(M.maskIban(req.iban)) : ''}.</p>`); toast('✅ Payout method approved', 'success'); load(true); } catch (e) { toast(e.message, 'error'); } },
      /* products */
      async mkPApprove(t, v, d) { const p = (d.sprods || []).find(x => String(x.id) === v.sel); if (v.pb) return; v.pb = 1; render(); try { const code = await approveProduct(d, p); toast('✅ Approved · item ' + code + ' is on the website', 'success'); v.sel = null; } catch (e) { toast(e.message, 'error'); } v.pb = 0; load(true); },
      async mkPReview(t, v, d) { const p = (d.sprods || []).find(x => String(x.id) === v.sel); if (!str(v.why)) return toast('Write what the seller should change / why', 'warn'); try { await reviewProduct(d, p, t.dataset.to, str(v.why)); v.why = ''; v.sel = null; toast('Sent to the seller', 'success'); load(true); } catch (e) { toast(e.message, 'error'); } },
      async mkAvail(t, v, d) { try { const n = await syncAvailability(d); toast(n ? '✅ ' + n + ' product(s) updated on the website' : 'Nothing to update', n ? 'success' : 'info'); load(true); } catch (e) { toast(e.message, 'error'); } },
      /* seller orders (ORBIT side) */
      async mkSo(t, v, d) { const so = (d.sos || []).find(x => String(x.id) === t.dataset.i), to = t.dataset.to; if (!M.soCanGo(so.status, to)) return toast('Not possible from ' + so.status, 'warn');
        const f = { Status: to, Timeline: JSON.stringify((so.timeline || []).concat([{ at: iso(), s: to, t: 'ORBIT (' + me() + '): ' + to }]).slice(-40)) }; if (to === 'received') f.ReceivedAt = iso(); if (to === 'delivered') f.DeliveredAt = iso();
        try { await A().upd('Shop_SellerOrders', so.id, f); drop('Shop_SellerOrders'); await sync(d.set); toast('✅ ' + so.no + ' · ' + to, 'success'); load(true); } catch (e) { toast(e.message, 'error'); } },
      async mkSync(t, v, d) { try { const n = await sync(d.set); toast(n ? '🔄 ' + n + ' change(s)' : 'Everything is up to date', n ? 'success' : 'info'); load(true); } catch (e) { toast(e.message, 'error'); } },
      /* statements */
      async mkMake(t, v, d) { if (v.mb) return; v.mb = 1; render(); try { const out = await makeStatements(d, v.upto || today()); toast(out.length ? '🧾 ' + out.length + ' statement(s) made' : 'Nothing to settle yet (orders must be delivered and past the return window)', out.length ? 'success' : 'info'); } catch (e) { toast(e.message, 'error'); } v.mb = 0; load(true); },
      async mkStApprove(t, v, d) { const x = (d.stmts || []).find(y => String(y.id) === v.sel); try { const no = await approveStatement(d, x); toast('✅ Posted · journal ' + no, 'success'); load(true); } catch (e) { toast(e.message, 'error'); } },
      async mkStVoid(t, v, d) { const x = (d.stmts || []).find(y => String(y.id) === v.sel); if (x.status !== 'draft') return toast('Only a draft can be voided', 'warn'); await A().upd('Shop_SellerStatements', x.id, { Status: 'void', History: hist(x.history, 'Voided') }); drop('Shop_SellerStatements'); v.sel = null; toast('Voided', 'success'); load(true); },
      async mkStPay(t, v, d) { const x = (d.stmts || []).find(y => String(y.id) === v.sel); try { const no = await payStatement(d, x, v.payAcc, str(v.payRef)); toast('✅ Paid · journal ' + no, 'success'); load(true); } catch (e) { toast(e.message, 'error'); } }
    }
  });

  /* ---------- tabs ---------- */
  function setupTab(v, d) {
    return H.card('1 · Lists', `<span class="mb-hint">Creates the marketplace lists (sellers, seller products, seller orders, statements) and adds the new columns to the shop lists. Never deletes data.</span>${M.LIST_NAMES.map(n => `<div class="ei-kv"><span class="ei-mono">${n}</span></div>`).join('')}${H.btn(v.su ? '⏳ ' + esc(v.su) : '🧰 Create / update the lists', 'mkSetup')}`)
      + H.card('2 · Fee income account', `<span class="mb-hint">Fees and commission are posted to ${esc(M.COA_ADD[0].code)} ${esc(M.COA_ADD[0].name)}.</span>${H.btn('📥 Add the fee account', 'mkAcc', 's')}`)
      + H.card('3 · Gateway', `<span class="mb-hint">Sellers sign in through the shop gateway (version 2.2.0 or later) with the same SESSION_SECRET and SHOP_MAILBOX as customer accounts. Upload <b>seller.html</b> next to the shop's index.html.</span>`)
      + (v.out ? H.card('Result', v.out.map(x => `<div class="ei-kv"><b>${esc(x)}</b></div>`).join('')) : '');
  }
  function readSettings(v, d) { return M.settings({ on: v.m_on === '1', prefix: str(v.m_pre).toUpperCase() || 'SLR', stmtPrefix: str(v.m_spre).toUpperCase() || 'MST', plan: planFromV(v, 'm_'), ship: v.m_ship, payouts: v.m_pay, holdDays: v.m_hold, cycle: v.m_cyc, feeVat: v.m_fv, goodsVat: v.m_gv !== '0', feeAccount: v.m_acc || '4150', terms: v.m_terms || '', termsVer: v.m_tv || '1', mailSellers: v.m_mail !== '0' }); }
  function planFromV(v, p) { p = p || 's_'; const cats = {}; String(v[p + 'cats'] || '').split(/[,\n]/).forEach(x => { const m = /^\s*([^:=]+?)\s*[:=]\s*([\d.]+)\s*%?\s*$/.exec(x); if (m) cats[m[1]] = Number(m[2]); }); return M.normPlan({ type: v[p + 'type'], pct: v[p + 'pct'], monthly: v[p + 'mon'], fixed: v[p + 'fix'], cats }); }
  const planInputs = (v, p) => `${H.f('Plan', H.seg(p + 'type', Object.entries(M.PLAN_TYPES), 'commission'))}<div class="mk-g">${v[p + 'type'] !== 'fixed' ? H.f('Commission %', H.num(p + 'pct')) : ''}${v[p + 'type'] === 'monthly' ? H.f('Monthly fee', H.num(p + 'mon')) : ''}${v[p + 'type'] === 'fixed' ? H.f('Fee per order', H.num(p + 'fix')) : ''}</div>${v[p + 'type'] !== 'fixed' ? H.f('Commission by category (optional)', H.inp(p + 'cats', { ph: 'electronics: 8, fashion: 15' }), 'Category code: % — other categories use the commission % above') : ''}`;
  const planToV = (v, p, plan) => { Object.assign(v, { [p + 'type']: plan.type, [p + 'pct']: String(plan.pct), [p + 'mon']: String(plan.monthly), [p + 'fix']: String(plan.fixed), [p + 'cats']: Object.entries(plan.cats).map(([k, x]) => k + ': ' + x).join(', ') }); };
  function settingsTab(v, d) {
    const m = d.mset; if (!v.__s) { v.__s = 1; Object.assign(v, { m_on: m.on ? '1' : '0', m_pre: m.prefix, m_spre: m.stmtPrefix, m_ship: m.ship, m_pay: m.payouts.slice(), m_hold: String(m.holdDays), m_cyc: m.cycle, m_fv: String(m.feeVat), m_gv: m.goodsVat ? '1' : '0', m_acc: m.feeAccount, m_terms: m.terms, m_tv: m.termsVer, m_mail: m.mailSellers === false ? '0' : '1' }); planToV(v, 'm_', m.plan); }
    return H.card('Marketplace', H.f('Open for sellers', H.seg('m_on', [['0', 'Closed'], ['1', 'Open']], '0')) + `<div class="mk-g">${H.f('Seller code prefix', H.inp('m_pre'))}${H.f('Statement prefix', H.inp('m_spre'))}</div>`)
      + H.card('Default fee plan (each seller can have its own)', planInputs(v, 'm_'))
      + H.card('Delivery & money', `${H.f('Default delivery', H.seg('m_ship', Object.entries(M.SHIP), 'direct'))}<div class="mb-f"><label>Payout methods you offer</label><div class="mk-chk">${Object.entries(M.PAYOUT).map(([k, t]) => `<label><input type="checkbox" data-x="mkPayTog" data-k="${k}"${(v.m_pay || []).includes(k) ? ' checked' : ''}> ${esc(t)}</label>`).join('')}</div></div>
        <div class="mk-g">${H.f('Return window (days before a sale is settled)', H.num('m_hold'))}${H.f('Statement cycle', H.sel('m_cyc', [['weekly', 'Weekly'], ['biweekly', 'Every 2 weeks'], ['monthly', 'Monthly']], { ph: false }))}${H.f('VAT on fees %', H.num('m_fv'))}</div>
        ${H.f('Pay the goods VAT to sellers that have a TRN', H.seg('m_gv', [['1', 'Yes'], ['0', 'No']], '1'))}${H.f('Fee income account', H.inp('m_acc'))}${H.f('E-mail sellers about orders, approvals and payments', H.seg('m_mail', [['1', 'Yes'], ['0', 'No']], '1'))}`)
      + H.card('Seller terms & conditions · version ' + esc(v.m_tv), `<span class="mb-hint">Sellers accept these when they register. Raise the version when you change them — every seller must accept the new version before adding products or handling orders.</span>${H.txt('m_terms', 'Commission, payment terms, delivery times, returns, prohibited goods, …')}${H.btn('⬆ New version', 'mkTermsUp', 's')}`)
      + H.bar(H.btn('💾 Save settings', 'mkSaveSet'));
  }
  function sellersTab(v, d) {
    const list = d.sellers || [], s = v.sel && list.find(x => String(x.id) === v.sel);
    if (s) { if (v.__sid !== s.id) { v.__sid = s.id; planToV(v, 's_', M.normPlan(s.plan || d.mset.plan)); v.s_ship = s.ship || d.mset.ship; v.s_notes = s.notes; v.why = ''; }
      const sum = M.sellerSummary(s, d.sos, d.stmts, d.mset), req = s.payoutReq, pay = s.payout;
      return H.card('', H.btn('← All sellers', 'mkBack', 's')) + H.card(esc(s.name) + ' ' + pill(s.status, M.SELLER_STATUS), `<div class="mk-g">${[['Code', s.code || '—'], ['Contact', s.contact], ['E-mail', s.email], ['Mobile', s.phone], ['Trade licence', s.license + (s.licenseExp ? ' · expires ' + s.licenseExp : '')], ['TRN / tax no.', s.trn || '— (not VAT registered)'], ['Country', ((window.SHOP && SHOP.countryInfo(s.country)) || {}).en || s.country || 'AE'], ['Sells to', (s.sell || []).map(c => ((window.SHOP && SHOP.countryInfo(c)) || {}).en || c).join(', ') || '—'], ['Emirate', s.emirate + (s.city ? ' · ' + s.city : '')], ['Address', (s.address || {}).line || ''], ['Store page', (s.store || {}).slug ? '#/store/' + s.store.slug : '— (not set yet)'], ['Registered', s.createdAt ? dmy(s.createdAt) : ''], ['Terms accepted', s.termsVer ? 'v' + s.termsVer + ' · ' + dmy(s.termsAt) : 'no'], ['Supplier account', s.supplierId || '—']].map(([a, b]) => `<div class="ei-kv"><span>${a}</span><b>${esc(String(b || ''))}</b></div>`).join('')}</div>`
          + (s.licenseExp && s.licenseExp < today() ? '<div class="mb-hint mb-bad">⚠ The trade licence has expired.</div>' : '') + (s.why ? `<div class="mb-hint">${esc(s.why)}</div>` : ''))
        + (s.status === 'approved' ? H.kpis([['Orders', String(sum.orders)], ['Open', String(sum.open)], ['Sales', n2(sum.sales)], ['Not yet settled', n2(sum.unsettled)], ['To pay', n2(sum.due)], ['Paid', n2(sum.paid)]]) : '')
        + H.card('Fee plan & delivery', planInputs(v, 's_') + H.f('Delivery', H.seg('s_ship', Object.entries(M.SHIP), 'direct')) + H.f('Notes (only staff see them)', H.txt('s_notes')) + (s.status === 'approved' ? H.btn('💾 Save plan & delivery', 'mkSave', 's') : ''))
        + H.card('Payout method', (pay && s.payoutOk ? `<div class="ei-kv"><span>Approved</span><b>${esc(M.PAYOUT[pay.method] || pay.method)}${pay.iban ? ' · ' + esc(pay.iban) : ''}${pay.bank ? ' · ' + esc(pay.bank) : ''}${pay.holder ? ' · ' + esc(pay.holder) : ''}</b></div>` : '<span class="mb-hint">No approved payout method yet — statements cannot be paid.</span>')
          + (req && JSON.stringify(req) !== JSON.stringify(pay) ? `<div class="ei-kv"><span>Requested ${req.at ? dmy(req.at) : ''}</span><b>${esc(M.PAYOUT[req.method] || req.method)}${req.iban ? ' · ' + esc(req.iban) + (M.ibanOk(req.iban) ? ' ✓' : ' ✘ not valid') : ''}${req.bank ? ' · ' + esc(req.bank) : ''}${req.holder ? ' · ' + esc(req.holder) : ''}</b></div>${H.btn('✅ Approve this payout method', 'mkPayOk', 's')}` : ''))
        + H.card('Decision', H.f('Reason (sent to the seller when rejecting / suspending)', H.inp('why')) + `<div class="fin-row">${s.status !== 'approved' ? H.btn('✅ Approve seller', 'mkApprove') : ''}${s.status === 'pending' ? H.btn('✘ Reject', 'mkSStatus', 's', 'data-to="rejected"') : ''}${s.status === 'approved' ? H.btn('⏸ Suspend', 'mkSStatus', 's', 'data-to="suspended"') : ''}${s.status === 'suspended' ? H.btn('▶ Re-activate', 'mkSStatus', 's', 'data-to="approved"') : ''}</div>`)
        + H.card('History', (s.history || []).slice().reverse().map(h => `<div class="ei-kv"><span>${esc(dmy(h.at))} · ${esc(h.by || '')}</span><b>${esc(h.text)}</b></div>`).join('') || H.empty('—')); }
    const f = v.sf || 'pending', rows = list.filter(x => x.status !== 'otp' && (f === 'all' || x.status === f));
    return H.tabs('sf', [['pending', 'Waiting', list.filter(x => x.status === 'pending').length], ['approved', 'Approved', list.filter(x => x.status === 'approved').length], ['suspended', 'Suspended'], ['rejected', 'Rejected'], ['all', 'All']], 'pending')
      + H.card('', rows.length ? rows.map(s => H.li({ x: 'mkOpen', i: s.id, ic: '🏪', c: COL[s.status], t: s.name + (s.code ? ' · ' + s.code : ''), s: s.email + ' · ' + (M.SELLER_STATUS[s.status] || s.status) + (s.plan ? ' · ' + M.planText(s.plan) : '') + (s.payoutReq && !s.payoutOk ? ' · payout to approve' : '') })).join('') : H.empty('No sellers here.'));
  }
  const imgs = (list, d) => { setTimeout(async () => { for (const el of document.querySelectorAll('#mob img[data-mkf]')) { if (el.dataset.ok) continue; el.dataset.ok = '1'; try { el.src = await U.fileUrl('img/' + el.dataset.mkf); } catch (e) {} } }, 0); return `<div class="mk-ims">${(list || []).map(m => `<img data-mkf="${esc(m.f || '')}" alt="">`).join('')}</div>`; };
  function prodsTab(v, d) {
    const list = d.sprods || [], p = v.sel && list.find(x => String(x.id) === v.sel);
    if (p) { const s = sellerOf(d, p.seller) || {}, plan = M.normPlan(s.plan || d.mset.plan), ex = P.exVat(num(p.price) || (k => k ? r2(num(p.prices[k]) * num((((d.set || {}).countries || {}).c || {})[k] && d.set.countries.c[k].rate)) : 0)(Object.keys(p.prices || {})[0]), p.vat), fee = r2(plan.type === 'fixed' ? plan.fixed : ex * M.pctFor(plan, p.category) / 100), cats = (d.cats || []).map(c => c.code);
      return H.card('', H.btn('← All products', 'mkBack', 's')) + H.card(esc(p.name) + ' ' + pill(p.status, M.PROD_STATUS), imgs(p.images) + `<div class="mk-g">${[['Seller', (s.name || p.seller) + ' · ' + p.seller], ['SKU', p.sku], ['Category', p.category + (cats.length && !cats.includes(p.category) ? ' ⚠ not a shop category' : '')], ['Brand', p.brand], ['Price (incl. VAT)', num(p.price) > 0 ? n2(p.price) : '— (not sold in the main country)'], ['Was', p.wasPrice ? n2(p.wasPrice) : '—'], ...Object.keys(p.prices || {}).map(c => ['Price in ' + (((window.SHOP && SHOP.countryInfo(c)) || {}).en || c), (((window.SHOP && SHOP.countryInfo(c)) || {}).cur || '') + ' ' + n2(p.prices[c]) + ((p.was || {})[c] ? ' (was ' + n2(p.was[c]) + ')' : '')]), ['Available', p.available ? 'Yes' : 'Not now'], ['Ships in', p.leadDays + ' day(s)'], ['Min / max', (p.minQty || 1) + ' / ' + (p.maxQty || '—')], ['Unit', p.uom], ['Version', String(p.version)], ['Fee per unit (estimate)', n2(fee)]].map(([a, b]) => `<div class="ei-kv"><span>${a}</span><b>${esc(String(b))}</b></div>`).join('')}</div>`
          + (p.nameAr ? `<div class="ei-kv"><span>Arabic name</span><b dir="rtl">${esc(p.nameAr)}</b></div>` : '') + (p.descEn ? `<p style="white-space:pre-line">${esc(p.descEn)}</p>` : '') + (p.descAr ? `<p dir="rtl" style="white-space:pre-line">${esc(p.descAr)}</p>` : '') + (p.reason ? `<div class="mb-hint">Last note: ${esc(p.reason)}</div>` : ''))
        + (p.status !== 'approved' || p.version > 1 ? H.card('Decision', H.f('Note to the seller (needed to reject or ask for changes)', H.inp('why')) + `<div class="fin-row">${s.status === 'approved' ? H.btn(v.pb ? '⏳ Approving…' : '✅ Approve & publish', 'mkPApprove') : '<span class="mb-hint mb-bad">Approve the seller first.</span>'}${H.btn('✏ Ask for changes', 'mkPReview', 's', 'data-to="changes"')}${H.btn('✘ Reject', 'mkPReview', 's', 'data-to="rejected"')}</div>`) : ''); }
    const f = v.pf || 'pending', rows = list.filter(x => f === 'all' || x.status === f);
    return H.tabs('pf', [['pending', 'To review', list.filter(x => x.status === 'pending').length], ['approved', 'Approved', list.filter(x => x.status === 'approved').length], ['changes', 'Changes asked'], ['rejected', 'Rejected'], ['all', 'All']], 'pending')
      + H.card('', `<div class="fin-row"><span class="mb-hint" style="flex:1">Sellers can switch a product to "not available now" on their page without a new review.</span>${H.btn('🔄 Apply availability changes', 'mkAvail', 's')}</div>`)
      + H.card('', rows.length ? rows.map(p => H.li({ x: 'mkOpen', i: p.id, ic: '📦', c: COL[p.status], t: p.name, s: p.seller + ' · ' + (num(p.price) > 0 ? n2(p.price) : Object.keys(p.prices || {}).map(c => c + ' ' + n2(p.prices[c])).join(' / ')) + ' · ' + (M.PROD_STATUS[p.status] || p.status) + (p.version > 1 && p.status === 'pending' ? ' · edit v' + p.version : '') + (p.itemCode ? ' · ' + p.itemCode : '') })).join('') : H.empty('Nothing here.'));
  }
  function ordersTab(v, d) {
    const f = v.of || 'open', list = (d.sos || []).filter(s => f === 'all' || (f === 'open' ? ['new', 'accepted', 'shipped'].includes(s.status) : s.status === f)).sort((a, b) => String(b.placedAt).localeCompare(String(a.placedAt)));
    const acts = s => { const out = []; if (s.ship === 'warehouse' && ['accepted', 'shipped'].includes(s.status)) out.push(['received', '📥 Received']); if (s.ship === 'direct' && s.status === 'shipped') out.push(['delivered', '✅ Delivered']); if (['new', 'accepted'].includes(s.status)) out.push(['cancelled', '✘ Cancel']); if (s.status === 'delivered') out.push(['returned', '↩ Returned']);
      return out.map(([to, t]) => `<button type="button" class="mb-btn s" data-x="mkSo" data-i="${s.id}" data-to="${to}">${t}</button>`).join(' '); };
    return H.tabs('of', [['open', 'Open', (d.sos || []).filter(s => ['new', 'accepted', 'shipped'].includes(s.status)).length], ['new', 'New'], ['delivered', 'Delivered'], ['cancelled', 'Cancelled'], ['returned', 'Returned'], ['all', 'All']], 'open')
      + H.card('', `<div class="fin-row"><span class="mb-hint" style="flex:1">Seller progress moves the customer's order automatically (every minute while the shop pages are open).</span>${H.btn('🔄 Sync now', 'mkSync', 's')}</div>`)
      + H.card('', list.length ? `<div class="mk-scroll"><table class="mk-tbl"><thead><tr><th>Order</th><th>Seller</th><th>Items</th><th>Delivery</th><th>Status</th><th class="n">Amount</th><th></th></tr></thead><tbody>${list.map(s => `<tr><td><b>${esc(s.no)}</b><br><small>${esc(dmy(s.placedAt))}</small></td><td>${esc((sellerOf(d, s.seller) || {}).name || s.seller)}</td><td>${s.lines.map(l => esc(l.description) + ' × ' + l.qty).join('<br>')}</td><td>${s.ship === 'direct' ? 'Seller → customer' : 'Via our warehouse'}${s.tracking ? '<br><small>' + esc(s.tracking) + '</small>' : ''}</td><td>${pill(s.status, M.SO_STATUS)}${s.statement ? '<br><small>' + esc(s.statement) + '</small>' : ''}</td><td class="n">${n2(s.gross)}</td><td>${acts(s)}</td></tr>`).join('')}</tbody></table></div>` : H.empty('No seller orders here.'));
  }
  function stmtsTab(v, d) {
    const list = d.stmts || [], x = v.sel && list.find(y => String(y.id) === v.sel);
    if (x) { const s = sellerOf(d, x.seller) || {}, accs = (((d.fin || {}).accts) || []);
      if (!d.fin && !d.__fa) { d.__fa = 1; FU.bundle(false, {}).then(b => { d.fin = b; render(); }).catch(() => {}); }
      const bankOpts = acctOpts(accs.filter(a => ['bank', 'cash'].includes(a.sub) || /^11[12]/.test(a.code)));
      return H.card('', H.btn('← All statements', 'mkBack', 's')) + H.card('Statement ' + esc(x.no) + ' ' + pill(x.status), `<div class="mk-g">${[['Seller', s.name + ' · ' + x.seller], ['Period', x.from + ' → ' + x.to], ['Plan', s.plan ? M.planText(s.plan) : M.planText(d.mset.plan)], ['Journal', x.journal || '—'], ['Paid', x.paidAt ? dmy(x.paidAt) + ' · ' + (x.payRef || '') + ' · ' + (x.payJournal || '') : '—']].map(([a, b]) => `<div class="ei-kv"><span>${a}</span><b>${esc(String(b))}</b></div>`).join('')}</div>`
          + `<div class="mk-scroll"><table class="mk-tbl"><thead><tr><th>Line</th><th>Date</th><th class="n">Goods</th><th class="n">VAT</th><th class="n">Fee</th></tr></thead><tbody>${x.lines.map(l => `<tr><td>${l.type === 'monthly' ? 'Monthly fee ' + esc(l.month) : (l.type === 'return' ? '↩ Return ' : '') + esc(l.order)}</td><td>${esc(l.date)}</td><td class="n">${n2(l.goods)}</td><td class="n">${n2(l.vat)}</td><td class="n">${n2(l.fee)}</td></tr>`).join('')}</tbody></table></div>`
          + `<div class="mk-tot">${[['Goods', x.goods], ['Goods VAT', x.goodsVat], ['Fees', -x.fees], ['VAT on fees', -x.feeVat]].map(([a, b]) => `<div class="ei-kv"><span>${a}</span><b>${n2(b)}</b></div>`).join('')}<div class="ei-kv"><span><b>${x.net >= 0 ? 'Pay the seller' : 'The seller owes us'}</b></span><b>${esc(d.set.currency || 'AED')} ${n2(Math.abs(x.net))}</b></div></div>`)
        + (x.status === 'draft' ? H.bar(H.btn('✅ Approve & post', 'mkStApprove') + H.btn('🗑 Void', 'mkStVoid', 's')) : '')
        + (x.status === 'approved' ? H.card('Pay', (s.payoutOk && s.payout ? `<div class="ei-kv"><span>Approved method</span><b>${esc(M.PAYOUT[s.payout.method])}${s.payout.iban ? ' · ' + esc(s.payout.iban) + ' · ' + esc(s.payout.bank || '') + ' · ' + esc(s.payout.holder || '') : ''}</b></div>` : '<div class="mb-hint mb-bad">The seller has no approved payout method.</div>')
          + `<div class="mk-g">${H.f('From account', H.sel('payAcc', bankOpts))}${H.f('Reference (transfer / cheque no.)', H.inp('payRef'))}</div>${H.btn('💸 Record the payment', 'mkStPay')}`) : ''); }
    const f = v.tf || 'draft', rows = list.filter(y => f === 'all' || y.status === f).sort((a, b) => String(b.to).localeCompare(String(a.to)));
    if (!v.upto) v.upto = today();
    return H.card('Make statements', `<span class="mb-hint">For every approved seller: from the end of its last statement by the cycle (${esc(d.mset.cycle)}), delivered orders older than ${d.mset.holdDays} day(s), returns of settled orders and monthly fees.</span><div class="fin-row">${H.f('Up to', H.date('upto'))}${H.btn(v.mb ? '⏳ Working…' : '🧾 Make statements', 'mkMake')}</div>`)
      + H.tabs('tf', [['draft', 'Drafts', list.filter(y => y.status === 'draft').length], ['approved', 'To pay', list.filter(y => y.status === 'approved').length], ['paid', 'Paid'], ['void', 'Void'], ['all', 'All']], 'draft')
      + H.card('', rows.length ? rows.map(y => H.li({ x: 'mkOpen', i: y.id, ic: '💰', c: COL[y.status], t: y.no + ' · ' + ((sellerOf(d, y.seller) || {}).name || y.seller), s: y.from + ' → ' + y.to + ' · fees ' + n2(y.fees) + ' · ' + (y.net >= 0 ? 'pay ' : 'owes ') + n2(Math.abs(y.net)) })).join('') : H.empty('Nothing here.'));
  }

  window.MKT_UI = { sync, approveSeller, approveProduct, makeStatements, approveStatement, payStatement, data };
})();
