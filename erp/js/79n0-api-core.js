/* ============================================================
   ORBIT API — rules (no screen code). Works in the browser (window.ORBAPI_CORE) and in Node (require).
   The public API itself runs in the gateway (shop-gateway/orbit-shop-gateway.js, /api/v1/…); this file holds
   what ORBIT needs: the lists, the resources, API keys, the events ORBIT raises, and how a queued write request
   becomes ORBIT records (customers, items, suppliers, leads, sales orders, purchase orders, bills, journals).
   ============================================================ */
(function (root, factory) { const m = factory(); if (typeof module === 'object' && module.exports) module.exports = m; else root.ORBAPI_CORE = m; })(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const T = n => ({ name: n, text: {} }), M = n => ({ name: n, text: { allowMultipleLines: true, textType: 'plain' } }), N = n => ({ name: n, number: {} });
  const LISTS = {
    Api_Settings: ['GatewayUrl', 'StockEvery', 'Notes'].map(T),
    Api_Clients: ['KeyId', 'KeyHash', 'Status', 'AllowedIps', 'Expires', 'Owner', 'CreatedBy', 'LastUsed'].map(T).concat([N('RateLimit'), M('Scopes'), M('Notes')]),
    Api_Inbox: ['ReqId', 'ClientId', 'ClientName', 'Method', 'Resource', 'RecKey', 'Status', 'IdemKey', 'At', 'DoneAt', 'DocNo', 'ClaimedBy', 'ClaimedAt'].map(T).concat([M('Body'), M('Result')]),
    Api_Log: ['ClientId', 'Method', 'Path', 'Status', 'Country', 'At'].map(T).concat([N('Ms')]),
    Api_Events: ['Event', 'Resource', 'RecordId', 'Status', 'At', 'NextTry', 'DoneAt', 'SubId'].map(T).concat([N('Tries'), M('Payload'), M('Results')]),
    Api_Subscriptions: ['Events', 'Url', 'ConnectorId', 'Path', 'Method', 'Active', 'Secret', 'LastAt', 'LastStatus'].map(T).concat(['Sent', 'Failed'].map(N)).concat([M('Template'), M('Notes')]),
    Api_Connectors: ['BaseUrl', 'AuthType', 'AuthHeader', 'Username', 'SecretName', 'TokenUrl', 'Scope', 'TestPath', 'LastTest'].map(T).concat([M('Notes')]),
    Api_Exports: ['Resource', 'Filter', 'Format', 'Every', 'At', 'Weekday', 'Dest', 'Target', 'ConnectorId', 'Since', 'Active', 'LastRun', 'NextRun', 'LastResult'].map(T)
  };
  const GROUPS = { sales: 'Sales & customers', stock: 'Items & stock', purchasing: 'Purchasing & suppliers', finance: 'Finance & e-invoices' };
  /* resource → [list, group, key, writable, ORBIT event name] — the same names the gateway uses */
  const RES = {
    customers: ['EInv_Customers', 'sales', 'id', 'cu', 'customer'], customer_accounts: ['Sal_Accounts', 'sales', 'customerId', '', 'customer_account'], leads: ['Sal_Leads', 'sales', 'leadNo', 'cu', 'lead'],
    quotations: ['Sal_Quotes', 'sales', 'qtNo', '', 'quotation'], sales_orders: ['Sal_Orders', 'sales', 'soNo', 'c', 'sales_order'], deliveries: ['Sal_Deliveries', 'sales', 'dnNo', '', 'delivery'],
    shop_orders: ['Shop_Orders', 'sales', 'orderNo', '', 'shop_order'], price_lists: ['Sal_PriceLists', 'sales', 'id', '', 'price_list'],
    items: ['Inv_Items', 'stock', 'code', 'cu', 'item'], warehouses: ['Inv_Warehouses', 'stock', 'code', '', 'warehouse'], stock_documents: ['Inv_Docs', 'stock', 'docNo', '', 'stock_document'], stock_moves: ['Inv_Moves', 'stock', 'id', '', ''],
    suppliers: ['Fin_Suppliers', 'purchasing', 'id', 'cu', 'supplier'], purchase_requests: ['Pur_Requests', 'purchasing', 'reqNo', '', 'purchase_request'], purchase_orders: ['Pur_Orders', 'purchasing', 'poNo', 'c', 'purchase_order'], goods_receipts: ['Pur_Receipts', 'purchasing', 'grnNo', '', 'goods_receipt'],
    accounts: ['Fin_Accounts', 'finance', 'code', '', 'account'], journals: ['Fin_Journal', 'finance', 'entryNo', 'c', 'journal'], journal_lines: ['Fin_JournalLines', 'finance', 'id', '', ''], supplier_bills: ['Fin_Bills', 'finance', 'billNo', 'c', 'supplier_bill'],
    payments: ['Fin_Payments', 'finance', 'payNo', '', 'payment'], einvoices: ['EInv_Documents', 'finance', 'docNumber', '', 'einvoice'], einvoice_products: ['EInv_Products', 'finance', 'id', '', 'einvoice_product']
  };
  const LIST_RES = {}; Object.entries(RES).forEach(([r, x]) => { if (x[4]) LIST_RES[x[0]] = { res: r, ev: x[4], group: x[1] }; });
  /* every event ORBIT can raise (for the subscription picker and the docs) */
  const EVENTS = [].concat(...Object.values(LIST_RES).map(x => [x.ev + '.created', x.ev + '.updated', x.ev + '.status_changed']), ['item.low_stock', 'request.done', 'request.failed']);
  const EXTRA_EVENTS = { 'item.low_stock': 'An item went down to its reorder level (checked every 10 minutes)', 'request.done': 'A write request from the API was applied', 'request.failed': 'A write request from the API was refused' };
  const r2 = n => Math.round((Number(n) || 0) * 100) / 100, num = v => { const n = Number(v); return isFinite(n) ? n : 0; }, s = v => String(v == null ? '' : v).trim(), lc = v => s(v).toLowerCase();
  const J = (v, d) => { if (v && typeof v === 'object') return v; try { return v ? JSON.parse(v) : d; } catch (e) { return d; } };

  /* which events a write to a list raises */
  function eventsFor(list, op, fields) {
    const x = LIST_RES[list]; if (!x) return []; const f = fields || {};
    if (op === 'add') return [x.ev + '.created']; const out = [x.ev + '.updated']; if ('Status' in f || 'Stage' in f) out.push(x.ev + '.status_changed'); return out;
  }
  const matches = (pat, ev) => String(pat || '').split(/[\s,]+/).filter(Boolean).some(p => p === '*' || p === ev || (p.endsWith('.*') && ev.startsWith(p.slice(0, -1))));

  /* ---------- API keys: orbit_<8 id>_<40 secret>; only the SHA-256 of the whole key is stored ---------- */
  const ALNUM = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789', LOW = 'abcdefghijkmnpqrstuvwxyz23456789';
  function rnd(n, set) { const a = new Uint8Array(n); (globalThis.crypto || require('crypto').webcrypto).getRandomValues(a); return [...a].map(x => set[x % set.length]).join(''); }
  const newKey = () => { const id = rnd(8, LOW); return { id, key: 'orbit_' + id + '_' + rnd(40, ALNUM) }; };
  const newSecret = () => 'whsec_' + rnd(32, ALNUM);
  const scopeText = sc => { sc = sc || {}; if (sc.admin === 'write') return 'Admin (everything)'; const a = Object.keys(GROUPS).filter(g => sc[g] && sc[g] !== 'none').map(g => GROUPS[g].split(' ')[0] + ' ' + (sc[g] === 'write' ? 'read + write' : 'read')); return a.join(' · ') || 'No access'; };

  /* ---------- row mappers ---------- */
  const clientFromRow = r => ({ id: Number(r.id), name: r.title || '', keyId: r.keyid || '', status: r.status || 'active', scopes: J(r.scopes, {}), ips: r.allowedips || '', expires: r.expires || '', owner: r.owner || '', createdBy: r.createdby || '', created: r.created || '', rate: num(r.ratelimit) || 120, notes: r.notes || '' });
  const reqFromRow = r => ({ id: Number(r.id), reqId: r.reqid || r.title || '', clientId: String(r.clientid || ''), client: r.clientname || '', method: r.method || 'POST', resource: r.resource || '', key: r.reckey || '', status: r.status || 'queued', at: r.at || r.created || '', doneAt: r.doneat || '', docNo: r.docno || '', body: J(r.body, {}), result: J(r.result, null), claimedBy: r.claimedby || '', claimedAt: r.claimedat || '' });
  const subFromRow = r => ({ id: Number(r.id), name: r.title || '', events: r.events || '', url: r.url || '', connectorId: String(r.connectorid || ''), path: r.path || '', method: r.method || 'POST', active: r.active === 'yes', secret: r.secret || '', lastAt: r.lastat || '', lastStatus: r.laststatus || '', sent: num(r.sent), failed: num(r.failed), template: r.template || '', notes: r.notes || '' });
  const connFromRow = r => ({ id: Number(r.id), name: r.title || '', baseUrl: r.baseurl || '', auth: r.authtype || 'none', header: r.authheader || '', user: r.username || '', secretName: r.secretname || '', tokenUrl: r.tokenurl || '', scope: r.scope || '', testPath: r.testpath || '', lastTest: r.lasttest || '', notes: r.notes || '' });
  const expFromRow = r => ({ id: Number(r.id), name: r.title || '', resource: r.resource || '', filter: r.filter || '', format: r.format || 'csv', every: r.every || 'day', at: r.at || '06:00', weekday: r.weekday || '1', dest: r.dest || 'sharepoint', target: r.target || '', connectorId: String(r.connectorid || ''), since: r.since || '', active: r.active === 'yes', lastRun: r.lastrun || '', nextRun: r.nextrun || '', lastResult: r.lastresult || '' });
  const evFromRow = r => ({ id: Number(r.id), event: r.event || '', resource: r.resource || '', recordId: r.recordid || '', status: r.status || 'new', at: r.at || r.created || '', tries: num(r.tries), results: J(r.results, {}), nextTry: r.nexttry || '' });
  const logFromRow = r => ({ id: Number(r.id), client: r.title || '', clientId: String(r.clientid || ''), method: r.method || '', path: r.path || '', status: r.status || '', ms: num(r.ms), country: r.country || '', at: r.at || r.created || '' });

  /* ---------- a queued write → ORBIT fields (numbering, approvals and posting stay in ORBIT) ----------
     ctx: { items: [{code,name,uom,vat,price,kind}], customers: [{id,title,email,trn}], suppliers: [{id,title,trn}], accounts: Set of codes, client }
     returns { list, fields, extra } or throws Error(list of problems) */
  function fail(E) { const e = new Error(E.join(' · ')); e.details = E; throw e; }
  const pickF = (b, map) => { const f = {}; Object.entries(map).forEach(([k, col]) => { if (b[k] !== undefined && b[k] !== null) f[col] = typeof b[k] === 'number' ? b[k] : s(b[k]); }); return f; };
  const PARTY_MAP = { name: 'Title', nameAr: 'NameAr', trn: 'TRN', legalId: 'LegalId', legalIdType: 'LegalIdType', authorityName: 'AuthorityName', addressLine: 'AddressLine', city: 'City', emirate: 'Emirate', country: 'Country', email: 'Email' };
  function plan(res, op, b, ctx) {
    ctx = ctx || {}; b = b || {}; const E = [], items = new Map((ctx.items || []).map(i => [i.code, i]));
    const note = 'API · ' + (ctx.client || 'client');
    switch (res + ':' + op) {
      case 'customers:c': case 'customers:u': { const f = pickF(b, PARTY_MAP); if (op === 'c') { if (!f.Title) E.push('name is required'); if (!f.Country) f.Country = 'AE';
          const dup = (ctx.customers || []).find(c => (f.TRN && c.trn === f.TRN) || (f.Email && lc(c.email) === lc(f.Email))); if (dup) E.push('A customer with this ' + (f.TRN && dup.trn === f.TRN ? 'TRN' : 'e-mail') + ' already exists (id ' + dup.id + ')'); }
        if (E.length) fail(E); const acc = pickF(b, { phone: 'Phone', priceList: 'PriceList', salesperson: 'Salesperson', creditLimit: 'CreditLimit', payDays: 'PayDays' }); return { list: 'EInv_Customers', fields: f, account: Object.keys(acc).length ? acc : null }; }
      case 'suppliers:c': case 'suppliers:u': { const f = Object.assign(pickF(b, PARTY_MAP), pickF(b, { paymentTerms: 'PaymentTerms', defaultAccount: 'DefaultAccount', endpointId: 'EndpointId' })); if (op === 'c') { if (!f.Title) E.push('name is required'); if (!f.Country) f.Country = 'AE';
          const dup = (ctx.suppliers || []).find(x => f.TRN && x.trn === f.TRN); if (dup) E.push('A supplier with this TRN already exists (id ' + dup.id + ')'); }
        if (f.PaymentTerms !== undefined) f.PaymentTerms = num(f.PaymentTerms); if (E.length) fail(E); return { list: 'Fin_Suppliers', fields: f }; }
      case 'items:c': case 'items:u': { const f = pickF(b, { code: 'Code', name: 'Title', nameAr: 'NameAr', kind: 'Kind', category: 'Category', uom: 'UoM', vatCat: 'VatCat', barcode: 'Barcode', active: 'Active', salesPrice: 'SalesPrice', stdCost: 'StdCost', reorder: 'Reorder' });
        ['SalesPrice', 'StdCost', 'Reorder'].forEach(k => { if (f[k] !== undefined) { if (!isFinite(Number(f[k])) || Number(f[k]) < 0) E.push(k.charAt(0).toLowerCase() + k.slice(1) + ' must be 0 or more'); f[k] = num(f[k]); } });
        if (f.Kind && !['goods', 'raw', 'finished', 'service'].includes(f.Kind)) E.push('kind: goods, raw, finished or service'); if (f.VatCat && !['S', 'Z', 'E', 'O'].includes(f.VatCat)) E.push('vatCat: S, Z, E or O'); if (f.Active !== undefined) f.Active = /^(no|false|0)$/i.test(f.Active) ? 'no' : 'yes';
        if (op === 'c') { if (!f.Code) E.push('code is required'); if (!f.Title) E.push('name is required'); if (f.Code && items.has(f.Code)) E.push('Item ' + f.Code + ' already exists'); Object.assign(f, Object.assign({ Kind: 'goods', UoM: 'pcs', VatCat: 'S', Active: 'yes', Source: 'api' }, f)); }
        if (op === 'u' && f.Code && ctx.key && f.Code !== ctx.key) E.push('The code cannot be changed'); if (E.length) fail(E); return { list: 'Inv_Items', fields: f }; }
      case 'leads:c': case 'leads:u': { const f = pickF(b, { company: 'Company', contact: 'Contact', phone: 'Phone', email: 'Email', emirate: 'Emirate', source: 'Source', campaign: 'Campaign', owner: 'Owner', stage: 'Stage', closeDate: 'CloseDate', notes: 'Notes' });
        if (op === 'c') { if (!f.Company && !f.Contact) E.push('company or contact is required'); f.Title = f.Company || f.Contact; f.Stage = f.Stage || 'new'; f.Source = f.Source || 'api'; } if (E.length) fail(E); return { list: 'Sal_Leads', fields: f }; }
      case 'sales_orders:c': { const cu = (ctx.customers || []).find(c => String(c.id) === s(b.customerId)); if (!cu && !(b.customer && s(b.customer.name))) E.push('Customer ' + s(b.customerId) + ' not found');
        const lines = (b.lines || []).map((l, i) => { const code = s(l.itemCode || l.code), it = code ? items.get(code) : null; if (code && !it) E.push('lines[' + i + ']: item ' + code + ' not found');
          const price = l.price != null ? num(l.price) : it ? num(it.price) : NaN; if (!isFinite(price)) E.push('lines[' + i + ']: price is required for an item without a sales price');
          return { code, description: s(l.description) || (it ? it.name : ''), qty: num(l.qty), uom: s(l.uom) || (it ? it.uom : ''), price: isFinite(price) ? price : 0, disc: num(l.disc), vat: l.vat || (it ? it.vat : 'S'), stock: !!(it && it.kind !== 'service'), delivered: 0, invoiced: 0 }; });
        if (!lines.length) E.push('lines: at least one'); if (E.length) fail(E);
        return { list: 'Sal_Orders', lines, customer: cu || null, newCustomer: cu ? null : b.customer, fields: { SoDate: s(b.date) || '', DeliveryDate: s(b.deliveryDate), CustRef: s(b.custRef || b.reference), Wh: s(b.warehouse), Salesperson: lc(b.salesperson), Status: 'draft' }, note }; }
      case 'purchase_orders:c': { const su = (ctx.suppliers || []).find(x => String(x.id) === s(b.supplierId)); if (!su) E.push('Supplier ' + s(b.supplierId) + ' not found');
        const lines = (b.lines || []).map((l, i) => { const code = s(l.itemCode || l.code), it = code ? items.get(code) : null; if (code && !it) E.push('lines[' + i + ']: item ' + code + ' not found'); const stock = !!(it && it.kind !== 'service');
          if (!stock && !s(l.accountCode)) E.push('lines[' + i + ']: accountCode is required for a line without a stock item'); if (!stock && l.accountCode && ctx.accounts && !ctx.accounts.has(s(l.accountCode))) E.push('lines[' + i + ']: account ' + s(l.accountCode) + ' not found');
          return { code, description: s(l.description) || (it ? it.name : ''), qty: num(l.qty), uom: s(l.uom) || (it ? it.uom : ''), price: num(l.price), vat: l.vat || 'S', account: stock ? '' : s(l.accountCode), stock, received: 0, billed: 0 }; });
        if (!lines.length) E.push('lines: at least one'); if (E.length) fail(E);
        return { list: 'Pur_Orders', lines, supplier: su, fields: { SupplierId: String(su.id), SupplierName: su.title, SupplierTrn: su.trn || '', PoDate: s(b.date) || '', DeliveryDate: s(b.deliveryDate), DeliverTo: s(b.deliverTo || b.warehouse), Department: s(b.department), CostCenter: s(b.costCenter), PayTerms: s(b.payTerms), Terms: s(b.terms), Status: 'draft' }, note }; }
      case 'supplier_bills:c': { const su = (ctx.suppliers || []).find(x => String(x.id) === s(b.supplierId)); if (!su) E.push('Supplier ' + s(b.supplierId) + ' not found');
        if (!/^\d{4}-\d\d-\d\d$/.test(s(b.billDate))) E.push('billDate: YYYY-MM-DD');
        const lines = (b.lines || []).map((l, i) => { if (!s(l.accountCode)) E.push('lines[' + i + ']: accountCode is required'); else if (ctx.accounts && !ctx.accounts.has(s(l.accountCode))) E.push('lines[' + i + ']: account ' + s(l.accountCode) + ' not found');
          return { account: s(l.accountCode), description: s(l.description), quantity: num(l.qty) || 1, unit_price: num(l.price), vat_category: l.vat || 'S' }; });
        if (!lines.length) E.push('lines: at least one'); if (E.length) fail(E);
        let sub = 0, vat = 0; lines.forEach(l => { const n = r2(l.quantity * l.unit_price); sub += n; vat += r2(n * (l.vat_category === 'S' ? 5 : 0) / 100); }); sub = r2(sub); vat = r2(vat);
        return { list: 'Fin_Bills', fields: { Title: s(b.supplierInvNo), BillNo: '', SupplierId: String(su.id), SupplierName: su.title, SupplierInvNo: s(b.supplierInvNo), BillDate: s(b.billDate), DueDate: s(b.dueDate), Currency: s(b.currency) || 'AED', Status: 'draft', Notes: s(b.notes) || note, Subtotal: sub, VatTotal: vat, Total: r2(sub + vat), LinesJson: JSON.stringify(lines) } }; }
      case 'journals:c': { if (!/^\d{4}-\d\d-\d\d$/.test(s(b.date))) E.push('date: YYYY-MM-DD'); let d = 0, c = 0;
        const lines = (b.lines || []).map((l, i) => { if (ctx.accounts && !ctx.accounts.has(s(l.accountCode))) E.push('lines[' + i + ']: account ' + s(l.accountCode) + ' not found'); d += num(l.debit); c += num(l.credit); return { account: s(l.accountCode), description: s(l.description), debit: num(l.debit) ? String(r2(l.debit)) : '', credit: num(l.credit) ? String(r2(l.credit)) : '', costCenter: s(l.costCenter) }; });
        if (lines.length < 2) E.push('lines: at least two'); if (r2(d) !== r2(c) || !d) E.push('debits and credits must be equal'); if (E.length) fail(E);
        return { list: 'Fin_Journal', fields: { Title: 'Draft', EntryDate: s(b.date), Memo: s(b.memo) || note, Source: 'api', Status: 'draft', LinesJson: JSON.stringify(lines) } }; }
    }
    fail([res + (op === 'c' ? ' cannot be created' : ' cannot be changed') + ' through the API']);
  }

  /* stock on hand for the API (from the stock position): [{itemCode, name, warehouse, qty, uom}] + items at or below reorder */
  function stockRows(position, items) {
    const I = new Map((items || []).map(i => [i.code, i])), out = [], low = [];
    (position instanceof Map ? [...position.entries()] : Object.entries(position || {})).forEach(([code, p]) => { const it = I.get(code) || {};
      Object.entries(p.wh || {}).forEach(([wh, q]) => { if (Math.abs(q) > 0.0005) out.push({ itemCode: code, name: it.name || '', warehouse: wh, qty: Math.round(q * 1000) / 1000, uom: it.uom || '' }); });
      if (num(it.reorder) > 0 && num(p.qty) <= num(it.reorder)) low.push({ itemCode: code, name: it.name || '', qty: num(p.qty), reorder: num(it.reorder) }); });
    out.sort((a, b) => (a.itemCode + a.warehouse).localeCompare(b.itemCode + b.warehouse)); return { rows: out, low };
  }
  return { LISTS, LIST_NAMES: Object.keys(LISTS), GROUPS, RES, LIST_RES, EVENTS, EXTRA_EVENTS, eventsFor, matches, newKey, newSecret, scopeText, plan, stockRows,
    clientFromRow, reqFromRow, subFromRow, connFromRow, expFromRow, evFromRow, logFromRow, J, r2, version: '1.0.0' };
});
