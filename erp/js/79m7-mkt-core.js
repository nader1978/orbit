/* ============================================================
   ORBIT MARKETPLACE — rules only (no screens, no storage) · window.MKT in the browser, require() in Node
   Other sellers sell through the online shop:
   · a seller registers on the shop's seller page (e-mail code), the shop approves the account in ORBIT, sets the fee plan,
     the delivery mode and the approved payout method; the seller accepts the terms (versioned)
   · the seller submits products (price, photos, availability) → approved in ORBIT → an inventory item + a shop product
     marked with the seller → published on the website ("Sold by …")
   · a web order with seller items creates one seller order per seller; the seller accepts and ships (straight to the
     customer, or to our warehouse) — the customer's order moves on when every seller part is done
   · settlement: delivered seller orders past the return window go on a statement; the fees are worked out automatically
     (commission %, monthly fee + commission, or a fixed fee per order), VAT on the fees, the seller's goods VAT when the
     seller has a TRN; approving the statement posts it to the books (seller = supplier); paying it posts the payout
   The shop collects the customer's money; ORBIT keeps the fees and pays the seller the rest.
   ============================================================ */
(function (root, factory) { const api = factory(); if (typeof module === 'object' && module.exports) module.exports = api; else root.MKT = api; })(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const num = v => { const n = Number(String(v == null ? '' : v).replace(/[,\s]/g, '')); return isFinite(n) ? n : 0; };
  const r2 = n => { const v = Math.round((Math.abs(n) + Number.EPSILON) * 100) / 100; return n < 0 ? -v : v; };
  const J = (s, d) => { try { return s ? (typeof s === 'string' ? JSON.parse(s) : s) : d; } catch (e) { return d; } };
  const day = v => String(v || '').slice(0, 10);
  const addDays = (d, n) => { const x = new Date(day(d) + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  const T = n => ({ name: n, text: {} }), M = n => ({ name: n, text: { allowMultipleLines: true, textType: 'plain' } }), N = n => ({ name: n, number: {} });

  /* ---------- lists ---------- */
  const LISTS = {
    /* seller accounts (the gateway writes sign-up and sign-in; ORBIT approves, sets plan / delivery / payout) */
    Shop_Sellers: ['Code', 'Email', 'Phone', 'Status', 'Contact', 'TradeLicense', 'LicenseExpiry', 'TRN', 'Emirate', 'City', 'ShipMode', 'PayoutOk', 'TermsVer', 'TermsAt', 'SupplierId', 'Lang',
      'OtpPurpose', 'OtpExp', 'OtpHash', 'OtpSentAt', 'DataHash', 'CreatedAt', 'VerifiedAt', 'LastLogin', 'ApprovedBy', 'ApprovedAt', 'StatusWhy', 'StoreSlug', 'StoreLogo', 'StoreCover', 'StoreTheme'].map(T)
      .concat(['OtpTries', 'OtpSends', 'SessVer'].map(N)).concat(['Address', 'Plan', 'Payout', 'PayoutReq', 'Notes', 'History', 'StoreAbout'].map(M)),
    /* products the sellers submit (pending → approved / rejected / changes) */
    Shop_SellerProducts: ['SellerCode', 'SellerId', 'Sku', 'NameAr', 'Category', 'Brand', 'Status', 'Reason', 'ItemCode', 'Available', 'VatCat', 'Uom', 'SubmittedAt', 'ReviewedBy', 'ReviewedAt'].map(T)
      .concat(['Price', 'WasPrice', 'LeadDays', 'MinQty', 'MaxQty', 'Version'].map(N)).concat(['DescEn', 'DescAr', 'Images', 'CountryPrices'].map(M)),
    /* one row per seller per web order */
    Shop_SellerOrders: ['OrderNo', 'OrderId', 'SellerCode', 'SellerId', 'Status', 'ShipMode', 'Tracking', 'Customer', 'Phone', 'Emirate', 'Area', 'PlacedAt', 'AcceptedAt', 'ShippedAt', 'ReceivedAt', 'DeliveredAt', 'StatementNo', 'AdjNo'].map(T)
      .concat(['Net', 'Vat', 'Gross'].map(N)).concat(['LinesJson', 'Address', 'Timeline'].map(M)),
    /* settlement statements */
    Shop_SellerStatements: ['StatementNo', 'SellerCode', 'SellerId', 'PeriodFrom', 'PeriodTo', 'Status', 'JournalNo', 'PayMethod', 'PayRef', 'PaidAt', 'PayJournal', 'PayAccount'].map(T)
      .concat(['Goods', 'GoodsVat', 'Fees', 'FeeVat', 'NetPay'].map(N)).concat(['LinesJson', 'History'].map(M)),
  };
  const LIST_NAMES = Object.keys(LISTS);
  /* the marketplace settings live in Shop_Settings (column Market, JSON) */
  const SETTINGS_COL = 'Market';

  /* ---------- words ---------- */
  const SELLER_STATUS = { otp: 'E-mail not verified', pending: 'Waiting for approval', approved: 'Approved', suspended: 'Suspended', rejected: 'Rejected' };
  const PLAN_TYPES = { commission: 'Commission % per sale', monthly: 'Monthly fee + commission %', fixed: 'Fixed fee per order' };
  const SHIP = { direct: 'Seller ships to the customer', warehouse: 'Seller sends to our warehouse — we deliver' };
  const PAYOUT = { bank: 'Bank transfer (IBAN)', cheque: 'Cheque', cash: 'Cash' };
  const PROD_STATUS = { pending: 'Waiting for review', approved: 'Approved', rejected: 'Rejected', changes: 'Changes requested' };
  const SO_STATUS = { new: 'New — waiting for the seller', accepted: 'Accepted', shipped: 'Shipped', received: 'Received in our warehouse', delivered: 'Delivered', cancelled: 'Cancelled', returned: 'Returned' };
  /* what a seller may do, and what ORBIT may do, at each step */
  const SO_NEXT = { new: ['accepted', 'cancelled'], accepted: ['shipped', 'received', 'cancelled'], shipped: ['delivered', 'received', 'returned'], received: ['delivered', 'returned'], delivered: ['returned'], cancelled: [], returned: [] };
  const SELLER_CAN = { direct: { new: ['accepted', 'cancelled'], accepted: ['shipped', 'cancelled'], shipped: ['delivered'] }, warehouse: { new: ['accepted', 'cancelled'], accepted: ['shipped', 'cancelled'] } };
  const soCanGo = (from, to) => (SO_NEXT[from] || []).includes(to);
  const sellerCan = (mode, from, to) => (((SELLER_CAN[mode] || SELLER_CAN.direct)[from]) || []).includes(to);

  /* ---------- settings ---------- */
  const DEF_SET = { on: false, prefix: 'SLR', stmtPrefix: 'MST', plan: { type: 'commission', pct: 10, monthly: 0, fixed: 0, cats: {} }, ship: 'direct', payouts: ['bank'], holdDays: 7, cycle: 'monthly', feeVat: 5, goodsVat: true,
    feeAccount: '4150', terms: '', termsVer: '1', autoApproveProducts: false, mailSellers: true };
  function settings(raw) { const s = Object.assign({}, DEF_SET, J(raw, {}) || {}); s.plan = normPlan(s.plan); s.payouts = (Array.isArray(s.payouts) ? s.payouts : ['bank']).filter(k => PAYOUT[k]); if (!s.payouts.length) s.payouts = ['bank'];
    s.holdDays = Math.max(0, Math.round(num(s.holdDays))); s.feeVat = Math.max(0, num(s.feeVat)); s.ship = SHIP[s.ship] ? s.ship : 'direct'; s.cycle = ['weekly', 'biweekly', 'monthly'].includes(s.cycle) ? s.cycle : 'monthly'; s.termsVer = String(s.termsVer || '1'); return s; }
  function normPlan(p) { p = J(p, {}) || {}; const cats = {}; Object.entries(p.cats || {}).forEach(([k, v]) => { if (k && num(v) >= 0 && String(v) !== '') cats[String(k)] = Math.min(100, num(v)); });
    return { type: PLAN_TYPES[p.type] ? p.type : 'commission', pct: Math.min(100, Math.max(0, num(p.pct))), monthly: Math.max(0, num(p.monthly)), fixed: Math.max(0, num(p.fixed)), cats }; }
  const planText = p => { p = normPlan(p); const pct = p.pct + '%' + (Object.keys(p.cats).length ? ' (' + Object.entries(p.cats).map(([k, v]) => k + ' ' + v + '%').join(', ') + ')' : '');
    return p.type === 'fixed' ? p.fixed + ' per order' : p.type === 'monthly' ? p.monthly + ' a month + ' + pct : pct + ' of sales'; };

  /* ---------- checks (sign-up details, bank details, products) ---------- */
  const mailOk = v => /^[^\s@,;<>"']{1,64}@[^\s@,;<>"']+\.[a-z]{2,}$/i.test(String(v || '')) && String(v).length <= 120;
  function phoneOf(p) { let d = String(p || '').replace(/[^\d+]/g, ''); if (d.startsWith('+')) d = d.slice(1); if (d.startsWith('00')) d = d.slice(2); if (/^0?5\d{8}$/.test(d)) d = '971' + d.replace(/^0/, ''); return d; }
  const trnOk = t => /^100\d{12}$/.test(String(t || '').replace(/\s/g, ''));
  function ibanOk(iban) { const s = String(iban || '').replace(/\s/g, '').toUpperCase(); if (!/^AE\d{21}$/.test(s)) return false;
    const r = (s.slice(4) + s.slice(0, 4)).replace(/[A-Z]/g, c => String(c.charCodeAt(0) - 55)); let m = 0; for (const ch of r) m = (m * 10 + Number(ch)) % 97; return m === 1; }
  const EMIR = ['AUH', 'DXB', 'SHJ', 'AJM', 'UAQ', 'RAK', 'FUJ'];
  function checkSignup(d) { const E = [];
    if (String(d.company || '').trim().length < 2) E.push('company'); if (String(d.contact || '').trim().length < 2) E.push('contact'); if (!mailOk(d.email)) E.push('email');
    if (!/^9715\d{8}$/.test(phoneOf(d.phone))) E.push('phone'); if (String(d.license || '').trim().length < 3) E.push('license');
    if (d.licenseExp && !(day(d.licenseExp) > new Date().toISOString().slice(0, 10))) E.push('licenseExp'); if (d.trn && !trnOk(d.trn)) E.push('trn');
    if (!EMIR.includes(String(d.emirate || '').toUpperCase())) E.push('emirate'); if (!d.agree) E.push('agree'); return E; }
  function checkPayout(p, allowed) { const E = []; p = p || {}; if (!PAYOUT[p.method]) E.push('Choose a payout method'); else if (allowed && !allowed.includes(p.method)) E.push(PAYOUT[p.method] + ' is not offered');
    if (p.method === 'bank') { if (!ibanOk(p.iban)) E.push('The IBAN is not a valid UAE IBAN (AE + 21 digits)'); if (String(p.bank || '').trim().length < 2) E.push('Bank name is missing'); if (String(p.holder || '').trim().length < 2) E.push('Account holder name is missing'); }
    if (p.method === 'cheque' && String(p.holder || '').trim().length < 2) E.push('Name on the cheque is missing'); return E; }
  const maskIban = s => { s = String(s || '').replace(/\s/g, ''); return s ? s.slice(0, 4) + ' •••• ' + s.slice(-4) : ''; };
  function checkProduct(p) { const E = [];
    if (String(p.name || '').trim().length < 3) E.push('Product name (at least 3 letters)'); if (!(num(p.price) > 0)) E.push('Price must be more than 0');
    if (num(p.wasPrice) && num(p.wasPrice) <= num(p.price)) E.push('"Was" price must be higher than the price'); if (!String(p.category || '').trim()) E.push('Category');
    if (num(p.minQty) < 0 || num(p.maxQty) < 0 || (num(p.maxQty) && num(p.minQty) > num(p.maxQty))) E.push('Min / max quantity'); if (num(p.leadDays) < 0 || num(p.leadDays) > 60) E.push('Delivery days 0–60');
    if (!(p.images || []).length) E.push('At least one photo'); if ((p.images || []).length > 6) E.push('At most 6 photos'); if (String(p.descEn || '').length > 4000 || String(p.descAr || '').length > 4000) E.push('Description up to 4000 letters');
    return E; }
  /* the inventory item code of an approved seller product: <SELLER>-<SKU> (unique, readable) */
  const itemCode = (seller, sku, id) => (String(seller || 'S').toUpperCase() + '-' + (String(sku || '').toUpperCase().replace(/[^A-Z0-9]+/g, '').slice(0, 16) || 'P' + id)).slice(0, 30);
  function nextCode(prefix, used) { let n = 1; const set = new Set(used || []); while (set.has(prefix + '-' + String(n).padStart(3, '0'))) n++; return prefix + '-' + String(n).padStart(3, '0'); }

  /* ---------- row mapping ---------- */
  const sellerFromRow = r => ({ id: Number(r.id), code: String(r.code || ''), name: r.title || '', email: String(r.email || '').toLowerCase(), phone: r.phone || '', status: SELLER_STATUS[r.status] ? r.status : 'otp', contact: r.contact || '', license: r.tradelicense || '', licenseExp: day(r.licenseexpiry), trn: r.trn || '',
    emirate: r.emirate || '', city: r.city || '', address: J(r.address, {}), country: String((J(r.address, {}) || {}).country || 'AE').toUpperCase(), sell: (a => Array.isArray(a.sell) && a.sell.length ? a.sell.map(x => String(x).toUpperCase()) : [String(a.country || 'AE').toUpperCase()])(J(r.address, {}) || {}), ship: SHIP[r.shipmode] ? r.shipmode : '', plan: r.plan ? normPlan(r.plan) : null, payout: J(r.payout, null), payoutReq: J(r.payoutreq, null), payoutOk: r.payoutok === '1', termsVer: String(r.termsver || ''), termsAt: r.termsat || '',
    supplierId: String(r.supplierid || ''), createdAt: r.createdat || '', verifiedAt: r.verifiedat || '', lastLogin: r.lastlogin || '', approvedBy: r.approvedby || '', approvedAt: r.approvedat || '', why: r.statuswhy || '', notes: r.notes || '', history: J(r.history, []), lang: r.lang || 'en', store: { slug: String(r.storeslug || ''), logo: String(r.storelogo || ''), about: String(r.storeabout || ''), cover: String(r.storecover || ''), theme: J(r.storetheme, {}) } });
  const prodFromRow = r => ({ id: Number(r.id), seller: String(r.sellercode || ''), sellerId: String(r.sellerid || ''), sku: r.sku || '', name: r.title || '', nameAr: r.namear || '', category: r.category || '', brand: r.brand || '', status: PROD_STATUS[r.status] ? r.status : 'pending', reason: r.reason || '',
    itemCode: r.itemcode || '', available: r.available !== '0', vat: r.vatcat || 'S', uom: r.uom || 'pcs', submittedAt: r.submittedat || '', reviewedBy: r.reviewedby || '', reviewedAt: r.reviewedat || '', price: num(r.price), wasPrice: num(r.wasprice), leadDays: num(r.leaddays), minQty: num(r.minqty), maxQty: num(r.maxqty), version: num(r.version) || 1,
    descEn: r.descen || '', descAr: r.descar || '', images: J(r.images, []), ...(c => ({ prices: c.p || {}, was: c.w || {}, only: (c.o || []).map(x => String(x).toUpperCase()) }))(J(r.countryprices, {}) || {}) });
  const soFromRow = r => ({ id: Number(r.id), no: r.orderno || r.title || '', orderId: String(r.orderid || ''), seller: String(r.sellercode || ''), sellerId: String(r.sellerid || ''), status: SO_STATUS[r.status] ? r.status : 'new', ship: r.shipmode === 'warehouse' ? 'warehouse' : 'direct', tracking: r.tracking || '',
    customer: r.customer || '', phone: r.phone || '', emirate: r.emirate || '', area: r.area || '', placedAt: r.placedat || '', acceptedAt: r.acceptedat || '', shippedAt: r.shippedat || '', receivedAt: r.receivedat || '', deliveredAt: r.deliveredat || '', statement: r.statementno || '', adj: r.adjno || '',
    net: num(r.net), vat: num(r.vat), gross: num(r.gross), lines: J(r.linesjson, []), address: J(r.address, {}), timeline: J(r.timeline, []) });
  const soToFields = s => ({ Title: s.no, OrderNo: s.no, OrderId: String(s.orderId || ''), SellerCode: s.seller, SellerId: String(s.sellerId || ''), Status: s.status, ShipMode: s.ship, Tracking: s.tracking || '', Customer: s.customer || '', Phone: s.phone || '', Emirate: s.emirate || '', Area: s.area || '', PlacedAt: s.placedAt || '',
    AcceptedAt: s.acceptedAt || '', ShippedAt: s.shippedAt || '', ReceivedAt: s.receivedAt || '', DeliveredAt: s.deliveredAt || '', StatementNo: s.statement || '', AdjNo: s.adj || '', Net: r2(s.net), Vat: r2(s.vat), Gross: r2(s.gross), LinesJson: JSON.stringify(s.lines || []), Address: JSON.stringify(s.address || {}), Timeline: JSON.stringify((s.timeline || []).slice(-40)) });
  const stmtFromRow = r => ({ id: Number(r.id), no: r.statementno || r.title || '', seller: String(r.sellercode || ''), sellerId: String(r.sellerid || ''), from: day(r.periodfrom), to: day(r.periodto), status: ['draft', 'approved', 'paid', 'void'].includes(r.status) ? r.status : 'draft', journal: r.journalno || '',
    payMethod: r.paymethod || '', payRef: r.payref || '', paidAt: r.paidat || '', payJournal: r.payjournal || '', payAccount: r.payaccount || '', goods: num(r.goods), goodsVat: num(r.goodsvat), fees: num(r.fees), feeVat: num(r.feevat), net: num(r.netpay), lines: J(r.linesjson, []), history: J(r.history, []) });

  /* ---------- web orders → seller orders ----------
     order: Shop_Orders mapped (lines with code, qty, net, vatAmt, amount) · products: Shop_Products mapped (sellerCode) · sellers: mapped */
  function splitOrder(order, products, sellers) {
    const PR = new Map((products || []).map(p => [p.code, p])), SL = new Map((sellers || []).map(s => [s.code, s])), G = new Map(), own = [];
    /* an order from another country: the seller's share counts in the base currency at the order's rate, as an export (no VAT) */
    const ck = order.checks || {}, fx = num(ck.fx) || 1, abroad = !!ck.country && fx !== 1;
    (order.lines || []).filter(l => l.code).forEach(l => { const p = PR.get(l.code) || {}, code = p.sellerCode || l.seller || ''; if (!code) { own.push(l); return; }
      const s = SL.get(code) || { code, ship: 'direct' }; let g = G.get(code); if (!g) G.set(code, g = { seller: code, sellerId: String(s.id || ''), name: s.name || code, ship: s.ship || 'direct', lines: [], net: 0, vat: 0, gross: 0 });
      let net = num(l.net), vat = num(l.vatAmt), gross = r2(num(l.amount) || net + vat); if (abroad) { gross = r2(gross * fx); net = gross; vat = 0; } g.lines.push({ code: l.code, description: l.description, qty: num(l.qty), uom: l.uom || '', net, vat, gross, category: p.category || '' }); g.net = r2(g.net + net); g.vat = r2(g.vat + vat); g.gross = r2(g.gross + gross); });
    return { groups: [...G.values()], own };
  }
  function sellerOrdersFor(order, products, sellers) {
    return splitOrder(order, products, sellers).groups.map(g => ({ no: order.no, orderId: String(order.id || ''), seller: g.seller, sellerId: g.sellerId, status: 'new', ship: g.ship, customer: order.customer, phone: g.ship === 'direct' ? order.phone : '', emirate: order.emirate, area: order.area,
      address: g.ship === 'direct' ? order.address || {} : {}, placedAt: new Date().toISOString(), net: g.net, vat: g.vat, gross: g.gross, lines: g.lines, timeline: [{ at: new Date().toISOString(), s: 'new', t: 'Order received' }] }));
  }
  /* where the customer's order should go now that its seller parts moved (null = stay) ----------
     all parts shipped direct and no own items → out for delivery (sellers deliver); all direct parts delivered → delivered;
     every part done (direct shipped / warehouse received) and something passes through our warehouse → picking (we prepare and deliver);
     a seller cancelled → back to review (staff decide); */
  function customerNext(order, parts, products) {
    const live = (parts || []).filter(p => p.status !== 'cancelled'), own = splitOrder(order, products, []).own.filter(l => !(parts || []).some(p => (p.lines || []).some(x => x.code === l.code)));
    if ((parts || []).some(p => p.status === 'cancelled')) return order.status === 'review' ? null : { to: 'review', why: 'A seller cancelled part of the order' };
    if (!live.length) return null;
    const direct = live.filter(p => p.ship === 'direct'), wh = live.filter(p => p.ship === 'warehouse');
    const directDone = direct.every(p => ['shipped', 'delivered', 'received'].includes(p.status)), whDone = wh.every(p => ['received', 'delivered'].includes(p.status));
    if (!directDone || !whDone) return null;
    if (!wh.length && !own.length) { if (direct.every(p => p.status === 'delivered') && order.status === 'out_for_delivery') return { to: 'delivered', why: 'Delivered by the seller(s)' };
      return ['out_for_delivery', 'delivered'].includes(order.status) ? null : { to: 'out_for_delivery', why: 'Shipped by the seller(s)' }; }
    return order.status === 'sourcing' ? { to: 'picking', why: 'Seller goods are in — prepare the order' } : null;
  }

  /* ---------- fees ---------- */
  const pctFor = (plan, cat) => plan.cats && plan.cats[cat] != null ? num(plan.cats[cat]) : num(plan.pct);
  function feeForOrder(plan, so) { plan = normPlan(plan); let pct = 0;
    if (plan.type !== 'fixed') pct = r2((so.lines || []).reduce((s, l) => s + num(l.net) * pctFor(plan, l.category) / 100, 0));
    return r2(pct + (plan.type === 'fixed' ? plan.fixed : 0)); }
  const monthsIn = (from, to) => { const out = []; let y = +from.slice(0, 4), m = +from.slice(5, 7); const ey = +to.slice(0, 4), em = +to.slice(5, 7); while (y < ey || (y === ey && m <= em)) { out.push(y + '-' + String(m).padStart(2, '0')); m++; if (m > 12) { m = 1; y++; } } return out; };

  /* ---------- statement for one seller and one period ----------
     sos: that seller's orders · stmts: earlier statements (to know which months already carry the monthly fee) · to: last day
     A delivered order counts once its return window (holdDays) has passed; a return of an order already settled comes back as a minus line. */
  function statement(seller, sos, stmts, from, to, set) {
    set = settings(set); const plan = normPlan(seller.plan || set.plan), lines = [], cut = addDays(to, -set.holdDays), vatOn = set.goodsVat && trnOk(seller.trn);
    (sos || []).filter(s => s.seller === seller.code).forEach(s => {
      if (s.status === 'delivered' && !s.statement && day(s.deliveredAt) && day(s.deliveredAt) <= cut) { const fee = feeForOrder(plan, s); lines.push({ type: 'sale', so: s.id, order: s.no, date: day(s.deliveredAt), goods: s.net, vat: vatOn ? s.vat : 0, fee }); }
      else if (s.status === 'returned' && s.statement && !s.adj) { const fee = feeForOrder(plan, s); lines.push({ type: 'return', so: s.id, order: s.no, date: day(s.deliveredAt) || to, goods: -s.net, vat: vatOn ? -s.vat : 0, fee: -fee }); } });
    if (plan.type === 'monthly' && plan.monthly > 0) { const charged = new Set((stmts || []).filter(x => x.seller === seller.code && x.status !== 'void').flatMap(x => (x.lines || []).filter(l => l.type === 'monthly').map(l => l.month)));
      monthsIn(from, to).filter(m => !charged.has(m) && m + '-01' <= to && (!seller.approvedAt || m >= day(seller.approvedAt).slice(0, 7))).forEach(m => lines.push({ type: 'monthly', month: m, date: m + '-01', goods: 0, vat: 0, fee: plan.monthly })); }
    const goods = r2(lines.reduce((s, l) => s + l.goods, 0)), goodsVat = r2(lines.reduce((s, l) => s + l.vat, 0)), fees = r2(lines.reduce((s, l) => s + l.fee, 0)), feeVat = r2(fees * set.feeVat / 100), net = r2(goods + goodsVat - fees - feeVat);
    return { seller: seller.code, sellerId: String(seller.id || ''), from, to, plan, lines, goods, goodsVat, fees, feeVat, net, orders: lines.filter(l => l.so).length, empty: !lines.length };
  }
  /* the period after the seller's last statement up to today, by the payout cycle */
  function nextPeriod(seller, stmts, set, today) { set = settings(set); const last = (stmts || []).filter(x => x.seller === seller.code && x.status !== 'void').map(x => x.to).sort().pop();
    const from = last ? addDays(last, 1) : day(seller.approvedAt || seller.createdAt || today) || today; let to = today;
    if (set.cycle === 'monthly') { const d = new Date(today + 'T00:00:00Z'); d.setUTCDate(0); to = d.toISOString().slice(0, 10); if (to < from) to = today; }
    else { const len = set.cycle === 'weekly' ? 7 : 14; const end = addDays(from, len - 1); to = end <= today ? end : today; }
    return { from, to }; }

  /* ---------- accounting ----------
     statement approved:  Dr cost of sales (goods) · Dr input VAT (goods VAT) · Cr seller (supplier payable) net · Cr marketplace fees · Cr output VAT on fees
     (a negative statement — the seller owes us — turns the payable line into a debit)
     payout:              Dr seller (supplier payable) · Cr bank / cash */
  const COA_ADD = [{ code: '4150', name: 'Marketplace fees & commission', type: 'income', parent: '4000', sub: 'mkt_fee', group: false }];
  const L = (account, debit, credit, description, party) => Object.assign({ account: String(account || ''), debit: r2(debit), credit: r2(credit), description }, party || {});
  function statementEntry(st, seller, map, set, date) {
    set = settings(set); const party = { partyType: 'supplier', partyId: String(seller.supplierId || ''), partyName: seller.name }, memo = 'Seller statement ' + st.no + ' — ' + seller.name + ' · ' + st.from + ' to ' + st.to, lines = [];
    const put = (acc, amt, desc, p) => { if (!amt) return; lines.push(amt > 0 ? L(acc, amt, 0, desc, p) : L(acc, 0, -amt, desc, p)); };
    put(map.cogs || map.purchases, st.goods, memo + ' · goods'); put(map.vat_in, st.goodsVat, memo + ' · input VAT');
    put(set.feeAccount || '4150', -st.fees, memo + ' · fees'); put(map.vat_out, -st.feeVat, memo + ' · VAT on fees'); put(map.ap, -st.net, memo, party);
    return { date: date || st.to, memo, source: 'marketplace', ref: 'MST:' + st.no, lines: lines.map(l => Object.assign(l, { docRef: st.no })) };
  }
  function payoutEntry(st, seller, map, account, date, ref) {
    const party = { partyType: 'supplier', partyId: String(seller.supplierId || ''), partyName: seller.name }, memo = 'Payout ' + st.no + ' — ' + seller.name + (ref ? ' · ' + ref : ''), amt = r2(st.net);
    const lines = amt >= 0 ? [L(map.ap, amt, 0, memo, party), L(account, 0, amt, memo)] : [L(account, -amt, 0, memo), L(map.ap, 0, -amt, memo, party)];
    return { date, memo, source: 'payment', ref: 'MPY:' + st.no, lines: lines.map(l => Object.assign(l, { docRef: st.no })) };
  }

  /* ---------- a seller's dashboard numbers ---------- */
  function sellerSummary(seller, sos, stmts, set) { set = settings(set); const mine = (sos || []).filter(s => s.seller === seller.code), st = (stmts || []).filter(x => x.seller === seller.code && x.status !== 'void');
    const plan = normPlan(seller.plan || set.plan), unsettled = mine.filter(s => s.status === 'delivered' && !s.statement);
    const pend = r2(unsettled.reduce((s, x) => s + x.net - feeForOrder(plan, x), 0));
    return { orders: mine.length, open: mine.filter(s => ['new', 'accepted', 'shipped'].includes(s.status)).length, newOrders: mine.filter(s => s.status === 'new').length, sales: r2(mine.filter(s => ['delivered', 'shipped', 'received'].includes(s.status)).reduce((x, s) => x + s.gross, 0)),
      unsettled: pend, due: r2(st.filter(x => x.status === 'approved').reduce((s, x) => s + x.net, 0)), paid: r2(st.filter(x => x.status === 'paid').reduce((s, x) => s + x.net, 0)) }; }

  return { LISTS, LIST_NAMES, SETTINGS_COL, SELLER_STATUS, PLAN_TYPES, SHIP, PAYOUT, PROD_STATUS, SO_STATUS, SO_NEXT, DEF_SET, COA_ADD, EMIR,
    settings, normPlan, planText, mailOk, phoneOf, trnOk, ibanOk, maskIban, checkSignup, checkPayout, checkProduct, itemCode, nextCode, soCanGo, sellerCan,
    sellerFromRow, prodFromRow, soFromRow, soToFields, stmtFromRow, splitOrder, sellerOrdersFor, customerNext, feeForOrder, pctFor, monthsIn, statement, nextPeriod, statementEntry, payoutEntry, sellerSummary, addDays };
});
