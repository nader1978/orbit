/* ============================================================
   ORBIT API PORTAL — Integration → API Portal (x_api)
   • Keys for other systems (scopes per area, IP allow-list, expiry, rate) — the key is shown once, only its hash is kept
   • Requests: data sent in by other systems (queued by the gateway) → applied here with ORBIT's own rules
   • Webhooks & flows: ORBIT events → a URL (signed) or a connector (their API, with field mapping)
   • Connectors: other systems' APIs (URL + auth; the password / key itself stays in the gateway as CONN_… secret)
   • Exports: CSV / JSON every hour / day / week → SharePoint folder, e-mail or a URL
   • Docs: endpoints, examples, events, signature check, OpenAPI file, try it
   The browser that holds the portal key ("API PC") also: applies queued requests every minute, raises events when
   ORBIT records change, and publishes the stock (OrbitApi/stock.json) every 10 minutes.
   ============================================================ */
(function () {
  'use strict';
  const K = window.MOBXK, C = window.ORBAPI_CORE, FU = window.FIN_UI, S = window.FINSTORE;
  if (!K || !C || !FU || !S) return;
  const { reg, esc, num, today, str, toast, V, render, cur, H, iso, me, get } = K, { table } = FU;
  const A = () => K.A();
  const LSK = (typeof LS_BASE !== 'undefined' ? LS_BASE : 'orbit') + '_api_portal';
  const lsGet = () => { try { return JSON.parse(localStorage.getItem(LSK) || '{}'); } catch (e) { return {}; } };
  const lsSet = o => { try { localStorage.setItem(LSK, JSON.stringify(Object.assign(lsGet(), o))); } catch (e) {} };
  const tm = x => x ? new Date(x).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
  const hist = text => JSON.stringify([{ at: iso(), by: me(), text }]);
  const ST_C = { queued: '#b45309', working: '#2563eb', done: '#15803d', failed: '#dc2626', new: '#b45309', retry: '#c2410c', active: '#15803d', off: '#64748b', revoked: '#dc2626' };
  const pill = (t, c) => `<span class="mb-pill ei-st" style="--c:${c || ST_C[t] || '#64748b'}">${esc(t)}</span>`;
  const RESN = Object.keys(C.RES);

  /* ---------- SharePoint helpers (filtered reads, files) ---------- */
  async function sp() { if (typeof plSp !== 'function') throw new Error('SharePoint access is not available'); return plSp(); }
  const LID = {};
  async function lid(list) { if (LID[list]) return LID[list]; const { siteId, token } = await sp(); const r = await fetch(`https://graph.microsoft.com/v1.0/sites/${siteId}/lists?$filter=displayName eq '${list}'&$select=id`, { headers: { Authorization: 'Bearer ' + token } }); const j = await r.json(); if (!r.ok || !j.value || !j.value[0]) throw new Error('The ' + list + ' list was not found'); return (LID[list] = j.value[0].id); }
  async function spq(list, filter, top, order) {   /* newest first; small result sets (status filters, the last N log rows) */
    const { siteId, token } = await sp(), l = await lid(list), base = `https://graph.microsoft.com/v1.0/sites/${siteId}/lists/${l}/items?$expand=fields&$top=${top || 200}` + (filter ? '&$filter=' + encodeURIComponent(filter) : '');
    let r = await fetch(base + '&$orderby=' + encodeURIComponent(order || 'fields/Modified desc'), { headers: { Authorization: 'Bearer ' + token, Prefer: 'HonorNonIndexedQueriesWarningMayFailRandomly' } });
    if (r.status === 400) r = await fetch(base, { headers: { Authorization: 'Bearer ' + token, Prefer: 'HonorNonIndexedQueriesWarningMayFailRandomly' } });
    if (!r.ok) throw new Error('Reading ' + list + ' failed (' + r.status + ')'); const j = await r.json();
    return (j.value || []).map(x => { const o = { id: x.id }; Object.entries(x.fields || {}).forEach(([k, v]) => { o[k.toLowerCase()] = v; }); return o; }).sort((a, b) => b.id - a.id);
  }
  async function putApiFile(path, body) { const { siteId, token } = await sp(), r = await fetch(`https://graph.microsoft.com/v1.0/sites/${siteId}/drive/root:/OrbitApi/${path.split('/').map(encodeURIComponent).join('/')}:/content?@microsoft.graph.conflictBehavior=replace`, { method: 'PUT', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body }); if (!r.ok) throw new Error('Saving ' + path + ' failed (' + r.status + ')'); }
  const sha = async t => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].map(x => x.toString(16).padStart(2, '0')).join('');

  /* ---------- settings + the portal key of this browser ---------- */
  let CFG = null;
  async function cfg(force) { if (CFG && !force) return CFG; let rows = []; try { rows = await get('Api_Settings', null, force); } catch (e) { if (!/not found/i.test(e.message)) throw e; CFG = { missing: true }; return CFG; }
    const r = rows[0] || {}; CFG = { row: rows[0] || null, url: String(r.gatewayurl || '').replace(/\/+$/, ''), stockEvery: num(r.stockevery) || 10 }; return CFG; }
  const portalKey = () => lsGet().key || '';
  async function adm(path, body) { const c = await cfg(); if (!c.url) throw new Error('Set the gateway address first (Set-up tab)'); const k = portalKey(); if (!k) throw new Error('This browser has no portal key (Set-up tab)');
    const r = await fetch(c.url + '/api/v1/' + path, { method: body ? 'POST' : 'GET', headers: Object.assign({ Authorization: 'Bearer ' + k }, body ? { 'Content-Type': 'application/json' } : {}), body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error((j.error && j.error.message) || 'Gateway answered ' + r.status); return j; }

  /* ---------- events: ORBIT changes → Api_Events (only when a subscription wants them) ---------- */
  let SUBS = { at: 0, pats: [] }, RAW = null;
  async function subPats() { if (Date.now() - SUBS.at < 300000) return SUBS.pats; SUBS.at = Date.now();
    try { SUBS.pats = (await get('Api_Subscriptions', null, true)).map(C.subFromRow).filter(s => s.active).map(s => s.events); } catch (e) { SUBS.pats = []; } return SUBS.pats; }
  async function emit(list, op, id, fields, payload) {
    try { const evs = list === '*' ? [op] : C.eventsFor(list, op, fields); if (!evs.length) return; const pats = await subPats(); if (!pats.length) return;
      const res = list === '*' ? (payload && payload.resource) || '' : C.LIST_RES[list].res;
      for (const e of evs) if (pats.some(p => C.matches(p, e))) await RAW.add('Api_Events', { Title: 'E' + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 6).toUpperCase(), Event: e, Resource: res, RecordId: String(id || ''), Status: 'new', At: iso(), Tries: 0, Payload: payload ? JSON.stringify(payload) : '' });
    } catch (e) { console.warn('[api] event', e.message); } }
  function hook() {   /* wrap ORBIT's SharePoint writes once — every module writes through MOBA.add / MOBA.upd */
    const M = window.MOBA; if (!M || M.__api) return !!(M && M.__api); RAW = { add: M.add, upd: M.upd };
    M.add = async function (n, f) { const r = await RAW.add.apply(this, arguments); if (C.LIST_RES[n]) emit(n, 'add', r && r.id, f); return r; };
    M.upd = async function (n, id, f) { const r = await RAW.upd.apply(this, arguments); if (C.LIST_RES[n]) emit(n, 'upd', id, f); return r; };
    M.__api = true; return true; }

  /* ---------- queued writes from other systems → ORBIT records ---------- */
  const RUN = { busy: false, at: 0, msg: '', stockAt: 0 };
  async function ctxData() {
    const it = window.INVSTORE ? await INVSTORE.items(true).catch(() => []) : [], cu = await get('EInv_Customers', null, true).catch(() => []), su = await get('Fin_Suppliers', null, true).catch(() => []), ac = await get('Fin_Accounts', null, true).catch(() => []);
    return { items: it.map(i => ({ id: i.id, code: i.code, name: i.name, uom: i.uom, vat: i.vat, price: i.price, kind: i.kind })), customers: cu.map(c => ({ id: Number(c.id), title: c.title || '', email: c.email || '', trn: c.trn || '' })), suppliers: su.map(x => ({ id: Number(x.id), title: x.title || '', trn: x.trn || '' })), accounts: new Set(ac.map(a => String(a.code))) };
  }
  const byKey = (rows, col, key) => rows.find(r => String(r[col]) === String(key)) || (/^\d+$/.test(key) ? rows.find(r => String(r.id) === String(key)) : null);
  async function apply(q) {
    const op = q.method === 'PATCH' ? 'u' : 'c', ctx = await ctxData(); ctx.client = q.client; ctx.key = q.key; const p = C.plan(q.resource, op, q.body, ctx), note = 'Created through the API · ' + q.client + ' · ' + q.reqId;
    const upd = async (list, col, f) => { const rows = await get(list, null, true), row = byKey(rows, col, q.key); if (!row) throw new Error(q.resource + ' ' + q.key + ' not found'); await A().upd(list, Number(row.id), f); K.drop(list); return { id: Number(row.id), number: row[col] || '' }; };
    switch (q.resource + ':' + op) {
      case 'customers:c': { const r = await A().add('EInv_Customers', p.fields); K.drop('EInv_Customers'); if (p.account) { await A().add('Sal_Accounts', Object.assign({ Title: p.fields.Title, CustomerId: String(r.id), CustomerName: p.fields.Title }, p.account, { CreditLimit: num(p.account.CreditLimit), PayDays: num(p.account.PayDays) })); K.drop('Sal_Accounts'); } return { id: Number(r.id), customerId: String(r.id) }; }
      case 'customers:u': { const res = await upd('EInv_Customers', 'id', p.fields); return res; }
      case 'suppliers:c': { const r = await A().add('Fin_Suppliers', p.fields); K.drop('Fin_Suppliers'); return { id: Number(r.id), supplierId: String(r.id) }; }
      case 'suppliers:u': return upd('Fin_Suppliers', 'id', p.fields);
      case 'items:c': { const r = await A().add('Inv_Items', Object.assign({ Title: p.fields.Title }, p.fields)); K.drop('Inv_Items'); return { id: Number(r.id), code: p.fields.Code }; }
      case 'items:u': return upd('Inv_Items', 'code', p.fields);
      case 'leads:c': { const ss = window.SAL ? SAL.settingsFromRow((await get('Sal_Settings', null, true).catch(() => []))[0]) : { lead: 'LD' }, no = await S.next('lead', ss.lead || 'LD');
        const r = await A().add('Sal_Leads', Object.assign(p.fields, { LeadNo: no, Activities: JSON.stringify([{ at: iso(), by: me(), text: note }]) })); K.drop('Sal_Leads'); return { id: Number(r.id), leadNo: no }; }
      case 'leads:u': return upd('Sal_Leads', 'leadno', p.fields);
      case 'sales_orders:c': { const Q = window.SAL; if (!Q) throw new Error('The sales module is not loaded'); const ss = Q.settingsFromRow((await get('Sal_Settings', null, true).catch(() => []))[0]);
        let cu = p.customer; if (!cu) { const nc = C.plan('customers', 'c', p.newCustomer, ctx); const r = await A().add('EInv_Customers', nc.fields); K.drop('EInv_Customers'); cu = { id: Number(r.id), title: nc.fields.Title }; }
        const tt = Q.totals(p.lines), no = await S.next('so', ss.so);
        const f = Object.assign({}, p.fields, { Title: no, SoNo: no, CustomerId: String(cu.id), CustomerName: cu.title, SoDate: p.fields.SoDate || today(), Wh: p.fields.Wh || ss.wh || '', Net: tt.net, Vat: tt.vat, Total: tt.total, MaxDisc: typeof Q.maxDisc === 'function' ? Q.maxDisc(p.lines) : 0, LinesJson: JSON.stringify(p.lines), Invoices: '[]', History: hist(note) });
        const r = await S.add('Sal_Orders', f); S.drop('Sal_Orders'); return { id: Number(r.id), soNo: no, total: tt.total, customerId: String(cu.id) }; }
      case 'purchase_orders:c': { const PU = window.PUR; if (!PU) throw new Error('The purchasing module is not loaded'); const ps = PU.settingsFromRow((await get('Pur_Settings', null, true).catch(() => []))[0]), t = PU.totals(p.lines), no = await S.next('po', ps.po);
        const r = await S.add('Pur_Orders', Object.assign({}, p.fields, { Title: no, PoNo: no, PoDate: p.fields.PoDate || today(), DeliverTo: p.fields.DeliverTo || ps.wh || '', Requester: 'api', Net: t.net, Vat: t.vat, Total: t.total, LinesJson: JSON.stringify(p.lines), History: hist(note) })); S.drop('Pur_Orders'); return { id: Number(r.id), poNo: no, total: t.total }; }
      case 'supplier_bills:c': { const r = await S.add('Fin_Bills', Object.assign({}, p.fields, { History: hist(note) })); S.drop('Fin_Bills'); return { id: Number(r.id), status: 'draft', total: p.fields.Total }; }
      case 'journals:c': { const r = await S.add('Fin_Journal', Object.assign({}, p.fields, { History: hist(note) })); S.drop('Fin_Journal'); return { id: Number(r.id), status: 'draft' }; }
    }
    throw new Error('Not supported');
  }
  async function processInbox(manual) {
    if (RUN.busy) return; const c = await cfg().catch(() => ({ missing: true })); if (c.missing || (!manual && !portalKey())) return; RUN.busy = true; let n = 0, bad = 0;
    try {
      const stale = await spq('Api_Inbox', "fields/Status eq 'working'", 50).catch(() => []); for (const x of stale.filter(x => x.status === 'working')) if (Date.now() - Date.parse(x.claimedat || 0) > 600000) await A().upd('Api_Inbox', x.id, { Status: 'queued' });
      const rows = (await spq('Api_Inbox', "fields/Status eq 'queued'", 50)).map(C.reqFromRow).filter(q => q.status === 'queued').sort((a, b) => a.id - b.id);
      for (const q of rows) { await A().upd('Api_Inbox', q.id, { Status: 'working', ClaimedBy: me(), ClaimedAt: iso() });
        let res, ok = true; try { res = await apply(q); } catch (e) { ok = false; res = { error: e.message, details: e.details || [e.message] }; }
        const no = res && (res.soNo || res.poNo || res.leadNo || res.code || res.number || res.customerId || res.supplierId || '') || '';
        await A().upd('Api_Inbox', q.id, { Status: ok ? 'done' : 'failed', Result: JSON.stringify(res), DocNo: String(no), DoneAt: iso() }); ok ? n++ : bad++;
        emit('*', ok ? 'request.done' : 'request.failed', q.id, null, { resource: q.resource, request: q.reqId, client: q.client, status: ok ? 'done' : 'failed', result: res }); }
      K.drop('Api_Inbox'); RUN.msg = rows.length ? n + ' applied' + (bad ? ', ' + bad + ' refused' : '') : '';
    } catch (e) { if (!/not found/i.test(e.message)) RUN.msg = '⚠ ' + e.message; } finally { RUN.busy = false; RUN.at = Date.now(); }
    if (cur() === 'x_api') render(); return n;
  }
  /* the stock for GET /api/v1/stock + item.low_stock events */
  async function publishStock(force) {
    const c = await cfg().catch(() => ({ missing: true })); if (c.missing || !window.INVSTORE || !window.INV) return; if (!force && Date.now() - RUN.stockAt < (c.stockEvery || 10) * 60000) return; RUN.stockAt = Date.now();
    try { const [mv, it] = await Promise.all([INVSTORE.moves(true), INVSTORE.items(true)]), s = C.stockRows(INV.position(mv), it);
      await putApiFile('stock.json', JSON.stringify({ asOf: iso(), data: s.rows })); const prev = new Set(lsGet().low || []), now = s.low.map(x => x.itemCode);
      for (const x of s.low) if (!prev.has(x.itemCode)) await emit('*', 'item.low_stock', '', null, Object.assign({ resource: 'items' }, x)); lsSet({ low: now, stockAt: iso() });
    } catch (e) { console.warn('[api] stock', e.message); } }
  let TIMER = null;
  async function bgTick() { hook(); if (!portalKey()) return; window.__orbBg = (window.__orbBg || 0) + 1;   /* timer work: no progress window */
    try { await processInbox(false); await publishStock(false); } finally { window.__orbBg = Math.max(0, (window.__orbBg || 1) - 1); } }
  function start() { if (TIMER) return; hook(); TIMER = setInterval(bgTick, 60000); setTimeout(bgTick, 8000); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();

  /* ---------- data for the page ---------- */
  async function load(force) {
    const c = await cfg(force); if (c.missing) return { missing: true };
    const L = async n => get(n, null, force).catch(() => null);
    const [cl, su, co, ex] = await Promise.all([L('Api_Clients'), L('Api_Subscriptions'), L('Api_Connectors'), L('Api_Exports')]);
    const [rq, lg, ev] = await Promise.all([spq('Api_Inbox', '', 200).catch(() => []), spq('Api_Log', '', 300).catch(() => []), spq('Api_Events', '', 200).catch(() => [])]);
    return { cfg: c, clients: (cl || []).map(C.clientFromRow), subs: (su || []).map(C.subFromRow), conns: (co || []).map(C.connFromRow), exps: (ex || []).map(C.expFromRow), reqs: rq.map(C.reqFromRow), log: lg.map(C.logFromRow), evs: ev.map(C.evFromRow), missingLists: [cl, su, co, ex].some(x => x === null) };
  }
  const refresh = () => { const d = K.D.x_api = K.D.x_api || {}; d.busy = 1; if (cur() === 'x_api') render(); load(true).then(b => { Object.keys(d).forEach(k => delete d[k]); Object.assign(d, b); }).catch(e => { d.err = e.message; }).finally(() => { d.busy = 0; if (cur() === 'x_api') render(); }); };
  async function doIt(fn, ok) { try { await fn(); if (ok) toast(ok, 'success'); } catch (e) { toast(e.message, 'error'); } refresh(); }
  const copyBtn = (txt, label) => `<button type="button" class="mx-sb" data-x="copy" data-t="${esc(txt)}">${label || '📋 Copy'}</button>`;
  const code = t => `<pre class="api-code">${esc(t)}</pre>`;
  const css = document.createElement('style'); css.textContent = `#mob .api-code{background:#0f172a;color:#e2e8f0;border-radius:10px;padding:12px 14px;font:12.5px/1.5 ui-monospace,Consolas,monospace;white-space:pre-wrap;word-break:break-all;margin:8px 0;max-height:420px;overflow:auto}
#mob .api-key{display:flex;gap:8px;align-items:center;background:#fef9c3;border:1px solid #facc15;border-radius:10px;padding:10px 12px;font:13px ui-monospace,Consolas,monospace;word-break:break-all;margin:8px 0}
#mob .api-sc{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:8px}#mob .api-sc .mb-f{margin:0}#mob .api-ev{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:4px 12px;max-height:260px;overflow:auto;border:1px solid var(--border,#e2e8f0);border-radius:10px;padding:8px 10px;margin:6px 0}#mob .api-ev label{display:flex!important;gap:8px;align-items:center;font-weight:500;font-size:13px}#mob .api-ev input{width:16px!important;min-height:0!important;height:16px;margin:0}
#mob .api-chk div{display:flex;gap:10px;align-items:flex-start;padding:7px 0;border-bottom:1px solid var(--border,#eef2f7);font-size:13.5px}#mob .api-chk b{min-width:22px}`;
  document.head.appendChild(css);

  /* ---------- views ---------- */
  function setupView(v, d) {
    const c = d.cfg || {}, k = portalKey(), ck = (ok, t, sub) => `<div><b>${ok ? '✅' : '⬜'}</b><span>${t}${sub ? `<br><small style="color:#64748b">${sub}</small>` : ''}</span></div>`, hl = v.health;
    if (v.gw == null && c.url != null) v.gw = c.url || (lsGet().shopApi || '');
    return H.card('Set-up checklist', `<div class="api-chk">${ck(!d.missing && !d.missingLists, 'API lists in SharePoint', 'Api_Settings, Api_Clients, Api_Inbox, Api_Log, Api_Events, Api_Subscriptions, Api_Connectors, Api_Exports')}
        ${ck(!!c.url, 'Gateway address saved', 'The same Cloudflare Worker as the online shop (version 2.0.0 or later) — or the Node version on your own server')}
        ${ck(!!k, 'Portal key in this browser', 'Makes this browser the "API PC": it applies requests every minute, raises events and publishes the stock. Keep ORBIT open on it during working hours.')}
        ${ck(hl && hl.ok, 'Gateway answers with the portal key', hl ? 'Gateway ' + esc(hl.gateway) + (hl.lastCron ? ' · last scheduled run ' + tm(hl.lastCron.at) : ' · no scheduled run seen yet') : 'Press “Check the gateway”')}
        ${ck(hl && hl.lastCron, 'Cron Trigger every minute', 'Cloudflare → Worker → Settings → Triggers → Cron Triggers → Add → * * * * * (webhooks, flows and exports run from it)')}</div>
        ${d.missing || d.missingLists ? H.btn(v.busy ? '⏳ ' + esc(v.busy) : '🛠 Create the API lists', 'setup') : ''}`)
      + H.card('Gateway', `${H.f('Gateway address', H.inp('gw', { ph: 'https://orbit-shop-gateway.<you>.workers.dev' }), 'API base: <b>' + esc((v.gw || c.url || '…').replace(/\/+$/, '')) + '/api/v1</b>')}${H.f('Publish the stock every (minutes)', H.num('se', { val: v.se != null ? v.se : String(c.stockEvery || 10) }))}
        <div class="mb-row">${H.btn('💾 Save', 'saveCfg')}${H.btn('🔍 Check the gateway', 'health', 's')}</div>${hl ? code(JSON.stringify(hl, null, 1)) : ''}`)
      + H.card('Portal key for this browser', k ? `<div class="mb-hint">This browser has a portal key (${esc(k.slice(0, 15))}…). It is kept only in this browser.</div><div class="mb-row">${H.btn('🗑 Remove from this browser', 'forget', 's')}</div>`
        : `<div class="mb-hint">Creates an <b>admin</b> key (named “ORBIT portal · ${esc(me())}”) and keeps it only in this browser. Use the PC that stays open with ORBIT.</div>${H.btn('🔑 Create the portal key for this browser', 'mkPortal')}${H.f('…or paste an existing admin key', H.inp('pk', { ph: 'orbit_…' }))}${H.sbtn('Use this key', 'usePk')}`);
  }
  function keysView(v, d) {
    if (v.newKey) return H.card('🔑 The new key — copy it now', `<div class="mb-hint mb-bad">It is shown <b>only once</b>. ORBIT keeps only a fingerprint (hash); if it is lost, rotate the key.</div><div class="api-key"><span style="flex:1">${esc(v.newKey)}</span>${copyBtn(v.newKey)}</div>
      ${code('curl ' + ((d.cfg || {}).url || 'https://…') + '/api/v1/me \\\n  -H "Authorization: Bearer ' + v.newKey + '"')}${H.btn('Done — I saved the key', 'keyDone')}`);
    if (v.kEdit) { const c = v.kEdit === 'new' ? null : d.clients.find(x => x.id === v.kEdit);
      return H.card(c ? 'Key · ' + esc(c.name) : 'New API key', `${H.f('Name (the other system)', H.inp('kn', { ph: 'e.g. Talabat integration, Power BI, Partner ERP' }))}${H.f('Owner / contact', H.inp('ko', { ph: 'person or company responsible' }))}
        <div class="api-sc">${Object.entries(C.GROUPS).map(([g, t]) => H.f(esc(t), H.sel('sc_' + g, [['none', 'No access'], ['read', 'Read'], ['write', 'Read + send data']], { ph: false }))).join('')}${H.f('Admin', H.sel('sc_admin', [['', 'No'], ['write', 'Yes — everything, incl. the portal calls']], { ph: false }))}</div>
        <div class="fin-row">${H.f('Allowed IP addresses (optional)', H.inp('kip', { ph: 'e.g. 20.15.4.10, 51.12.* — empty = any' }))}${H.f('Expires (optional)', H.inp('kex', { type: 'date' }))}${H.f('Calls per minute', H.num('krt', { val: v.krt || '120' }))}</div>
        ${H.f('Notes', H.txt('knote'))}<div class="mb-row">${H.btn(c ? '💾 Save' : '🔑 Create the key', 'kSave')}${H.btn('Cancel', 'kCancel', 's')}${c ? H.btn('♻ Rotate the key', 'kRotate', 's') + H.btn(c.status === 'active' ? '⏸ Switch off' : '▶ Switch on', 'kToggle', 's') : ''}</div>`); }
    const L = d.clients || [], use = id => (d.log || []).filter(x => x.clientId === String(id));
    return H.card('API keys', L.length ? table([{ k: 'n', t: 'Name' }, { k: 's', t: 'Access' }, { k: 'k', t: 'Key' }, { k: 'u', t: 'Last call' }, { k: 'c', t: 'Calls (last 300)', n: 1 }, { k: 'st', t: '', raw: 1 }],
      L.map(c => ({ n: c.name, s: C.scopeText(c.scopes), k: 'orbit_' + c.keyId + '_…', u: tm((use(c.id)[0] || {}).at), c: use(c.id).length, st: pill(c.status), _tap: c.id })), null, 'kOpen') : H.empty('No keys yet')) + H.bar(H.btn('＋ New API key', 'kNew'));
  }
  function reqView(v, d) {
    if (v.rq) { const q = d.reqs.find(x => x.id === v.rq); if (q) return H.card(esc(q.reqId) + ' · ' + pill(q.status), `<div class="ei-kv"><span>From</span><b>${esc(q.client)}</b></div><div class="ei-kv"><span>Request</span><b>${esc(q.method + ' /api/v1/' + q.resource + (q.key ? '/' + q.key : ''))}</b></div><div class="ei-kv"><span>Received</span><b>${tm(q.at)}${q.doneAt ? ' · done ' + tm(q.doneAt) : ''}</b></div>${q.docNo ? `<div class="ei-kv"><span>Record</span><b>${esc(q.docNo)}</b></div>` : ''}
        <h4>Data sent</h4>${code(JSON.stringify(q.body, null, 2))}${q.result ? '<h4>Result</h4>' + code(JSON.stringify(q.result, null, 2)) : ''}`) + H.bar(`<div class="mb-row">${H.btn('← Requests', 'rqBack', 's')}${q.status === 'failed' ? H.btn('↺ Try again', 'rqRetry') : ''}</div>`); }
    const f = v.rf || 'all', L = (d.reqs || []).filter(q => f === 'all' || q.status === f);
    return `<div class="mb-hint" style="margin:0 4px 10px">🔄 ${RUN.busy ? 'Applying…' : 'Requests are applied every minute on the API PC' + (RUN.at ? ' · last ' + tm(new Date(RUN.at).toISOString()) : '')} ${RUN.msg ? '· <b>' + esc(RUN.msg) + '</b>' : ''} ${H.sbtn('▶ Apply now', 'rqRun')}</div>`
      + H.tabs('rf', [['all', 'All', (d.reqs || []).length], ['queued', 'Queued', (d.reqs || []).filter(q => q.status === 'queued').length], ['done', 'Done'], ['failed', 'Refused', (d.reqs || []).filter(q => q.status === 'failed').length]], 'all')
      + H.card('Data sent in by other systems', L.length ? table([{ k: 'i', t: 'Request' }, { k: 'c', t: 'From' }, { k: 'r', t: 'What' }, { k: 'n', t: 'Record' }, { k: 'a', t: 'Received' }, { k: 's', t: '', raw: 1 }], L.map(q => ({ i: q.reqId, c: q.client, r: q.method + ' ' + q.resource + (q.key ? '/' + q.key : ''), n: q.docNo, a: tm(q.at), s: pill(q.status), _tap: q.id })), null, 'rqOpen') : H.empty('Nothing yet'));
  }
  function logView(v, d) {
    const L = d.log || [], day = today(), td = L.filter(x => String(x.at).slice(0, 10) === day), errs = td.filter(x => +x.status >= 400);
    return H.kpis([['Calls today', String(td.length)], ['Errors today', String(errs.length), errs.length ? 'bad' : ''], ['Average time', td.length ? Math.round(td.reduce((s, x) => s + x.ms, 0) / td.length) + ' ms' : '—'], ['Keys used today', String(new Set(td.map(x => x.clientId)).size)]])
      + H.card('Last 300 calls', L.length ? table([{ k: 'a', t: 'Time' }, { k: 'c', t: 'Key' }, { k: 'm', t: 'Call' }, { k: 's', t: 'Result', raw: 1 }, { k: 'ms', t: 'ms', n: 1 }, { k: 'co', t: 'Country' }], L.map(x => ({ a: tm(x.at), c: x.client, m: x.method + ' ' + x.path, s: pill(x.status, +x.status >= 400 ? '#dc2626' : '#15803d'), ms: x.ms, co: x.country }))) : H.empty('No calls yet'));
  }
  const evOpts = () => C.EVENTS;
  function subsView(v, d) {
    if (v.sEdit) { const s = v.sEdit === 'new' ? null : d.subs.find(x => x.id === v.sEdit), sel = new Set(String(v.sev || '').split(/[\s,]+/).filter(Boolean));
      return H.card(s ? 'Webhook / flow · ' + esc(s.name) : 'New webhook or flow', `${H.f('Name', H.inp('sn', { ph: 'e.g. New orders → partner ERP' }))}
        ${H.f('Send to', H.seg('stg', [['url', '🌐 A URL (webhook)'], ['conn', '🔌 A connector (their API)']], 'url'))}
        ${(v.stg || 'url') === 'url' ? H.f('Webhook URL (https://…)', H.inp('su', { ph: 'https://their-system.com/orbit/webhook' })) : `<div class="fin-row">${H.f('Connector', H.sel('sc', (d.conns || []).map(c => [String(c.id), c.name])))}${H.f('Path', H.inp('sp', { ph: 'e.g. /orders' }))}${H.f('Method', H.sel('sm', ['POST', 'PUT', 'PATCH'], { ph: false }))}</div>`}
        ${H.f('Events', `<div class="api-ev"><label><input type="checkbox" data-x="evAll" ${sel.has('*') ? 'checked' : ''}> <b>* every event</b></label>${evOpts().map(e => `<label title="${esc(C.EXTRA_EVENTS[e] || '')}"><input type="checkbox" data-x="evT" data-e="${e}" ${sel.has(e) || sel.has(e.split('.')[0] + '.*') ? 'checked' : ''}> ${esc(e)}</label>`).join('')}</div>`, 'Also possible: patterns like sales_order.* (type them below).')}
        ${H.f('Events (as text)', H.inp('sev', { ph: 'sales_order.created, item.*' }))}
        ${H.f('Field mapping (optional JSON)', H.txt('stp', '{ "externalRef": "$.data.soNo", "customer": "$.data.customerName", "total": "$.data.total|number", "items": ["$.data.lines", { "sku": "$.code", "quantity": "$.qty" }] }'), 'Empty = ORBIT’s standard message {id, event, resource, at, data}. "$.path" takes a value; ["$.data.lines", {…}] maps each line; |number |string |upper |lower |date |bool |json change the format.')}
        <div class="mb-row">${H.sbtn('👁 Preview with a real record', 'sPrev')}${H.f('', H.sel('spr', RESN.map(r => [r, r]), { ph: 'resource for the preview' }))}</div>${v.sPrev ? code(v.sPrev) : ''}
        ${H.f('Signing secret', `<div class="api-key"><span style="flex:1">${esc(v.ssec || '')}</span>${v.ssec ? copyBtn(v.ssec) : ''}</div>`, 'ORBIT signs each call: header X-Orbit-Signature: t=<time>,v1=<HMAC-SHA256 of "time.body"> — give this secret to the receiver to check it.')}
        ${H.f('Active', H.sel('sa', [['yes', 'Yes'], ['no', 'No']], { ph: false }))}
        <div class="mb-row">${H.btn('💾 Save', 'sSave')}${H.btn('Cancel', 'sCancel', 's')}${s ? H.btn('🧪 Send a test event', 'sTest', 's') : ''}</div>`); }
    const L = d.subs || [], pend = (d.evs || []).filter(e => ['new', 'retry'].includes(e.status)).length, failed = (d.evs || []).filter(e => e.status === 'failed');
    return H.kpis([['Active', String(L.filter(s => s.active).length)], ['Waiting to send', String(pend)], ['Failed (gave up)', String(failed.length), failed.length ? 'bad' : ''], ['Sent', String(L.reduce((s, x) => s + x.sent, 0))]])
      + H.card('Webhooks & flows — ORBIT sends when something happens', L.length ? table([{ k: 'n', t: 'Name' }, { k: 'e', t: 'Events' }, { k: 't', t: 'To' }, { k: 'l', t: 'Last' }, { k: 'x', t: 'Sent / failed', n: 1 }, { k: 'a', t: '', raw: 1 }],
        L.map(s => ({ n: s.name, e: s.events, t: s.connectorId ? '🔌 ' + ((d.conns || []).find(c => String(c.id) === s.connectorId) || {}).name + ' ' + s.path : s.url, l: s.lastAt ? tm(s.lastAt) + ' · ' + s.lastStatus : '', x: s.sent + ' / ' + s.failed, a: pill(s.active ? 'active' : 'off'), _tap: s.id })), null, 'sOpen') : H.empty('None yet'))
      + H.card('Latest events', (d.evs || []).length ? table([{ k: 'a', t: 'Time' }, { k: 'e', t: 'Event' }, { k: 'r', t: 'Record' }, { k: 't', t: 'Tries', n: 1 }, { k: 's', t: '', raw: 1 }], (d.evs || []).slice(0, 60).map(e => ({ a: tm(e.at), e: e.event, r: e.recordId, t: e.tries, s: pill(e.status) }))) : H.empty('No events yet'))
      + H.bar(H.btn('＋ New webhook / flow', 'sNew'));
  }
  function connView(v, d) {
    if (v.cEdit) { const c = v.cEdit === 'new' ? null : d.conns.find(x => x.id === v.cEdit), au = v.cau || 'none';
      return H.card(c ? 'Connector · ' + esc(c.name) : 'New connector', `${H.f('Name', H.inp('cn', { ph: 'e.g. Partner ERP, Shopify, Odoo, Zoho' }))}${H.f('Base address', H.inp('cb', { ph: 'https://api.partner.com/v2' }))}
        ${H.f('Sign-in', H.sel('cau', [['none', 'None'], ['header', 'API key in a header'], ['bearer', 'Bearer token'], ['basic', 'User name + password'], ['oauth2', 'OAuth 2 (client credentials)']], { ph: false }))}
        ${au === 'header' ? H.f('Header name', H.inp('ch', { ph: 'X-API-Key' })) : ''}${['basic', 'oauth2'].includes(au) ? H.f(au === 'basic' ? 'User name' : 'Client ID', H.inp('cu')) : ''}${au === 'oauth2' ? `<div class="fin-row">${H.f('Token address', H.inp('ct', { ph: 'https://login.partner.com/oauth/token' }))}${H.f('Scope (optional)', H.inp('cs'))}</div>` : ''}
        ${au !== 'none' ? H.f('Secret name in the gateway', H.inp('csn', { ph: 'CONN_PARTNER' }), 'The key / password / client secret is <b>not</b> stored in ORBIT. Add it in Cloudflare → Worker → Settings → Variables and Secrets as a <b>Secret</b> with this name (must start with CONN_), then Deploy.') : ''}
        ${H.f('Test path (GET)', H.inp('ctp', { ph: 'e.g. /ping or /me' }))}${H.f('Notes', H.txt('cno'))}
        <div class="mb-row">${H.btn('💾 Save', 'cSave')}${H.btn('Cancel', 'cCancel', 's')}${c ? H.btn('🔌 Test the connection', 'cTest', 's') : ''}</div>${v.cRes ? code(v.cRes) : ''}`); }
    const L = d.conns || [];
    return H.card('Connectors — other systems’ APIs', L.length ? table([{ k: 'n', t: 'Name' }, { k: 'b', t: 'Address' }, { k: 'a', t: 'Sign-in' }, { k: 's', t: 'Secret' }, { k: 't', t: 'Last test' }], L.map(c => ({ n: c.name, b: c.baseUrl, a: c.auth, s: c.secretName, t: c.lastTest, _tap: c.id })), null, 'cOpen') : H.empty('None yet'))
      + H.bar(H.btn('＋ New connector', 'cNew'));
  }
  function expView(v, d) {
    if (v.eEdit) { const e = v.eEdit === 'new' ? null : d.exps.find(x => x.id === v.eEdit), dest = v.ed || 'sharepoint';
      return H.card(e ? 'Export · ' + esc(e.name) : 'New scheduled export', `${H.f('Name', H.inp('en', { ph: 'e.g. Daily sales orders to accounting' }))}
        <div class="fin-row">${H.f('Data', H.sel('er', RESN.concat(['stock']).map(r => [r, r]), { ph: false }))}${H.f('Format', H.sel('ef', [['csv', 'CSV (Excel)'], ['json', 'JSON']], { ph: false }))}${H.f('Rows', H.sel('es', [['', 'All rows'], ['last', 'Only changed since the last run']], { ph: false }))}</div>
        ${H.f('Filter (optional)', H.inp('eq', { ph: 'e.g. status=approved&customerId=12' }))}
        <div class="fin-row">${H.f('Every', H.sel('ee', [['hour', 'Hour'], ['day', 'Day'], ['week', 'Week']], { ph: false }))}${H.f((v.ee || 'day') === 'hour' ? 'At minute (00:MM)' : 'At (Dubai time)', H.inp('ea', { ph: '06:00' }))}${(v.ee || 'day') === 'week' ? H.f('Day', H.sel('ew', [['1', 'Monday'], ['2', 'Tuesday'], ['3', 'Wednesday'], ['4', 'Thursday'], ['5', 'Friday'], ['6', 'Saturday'], ['0', 'Sunday']], { ph: false })) : ''}</div>
        ${H.f('Send to', H.seg('ed', [['sharepoint', '📁 SharePoint folder'], ['email', '✉️ E-mail'], ['url', '🌐 A URL / connector']], 'sharepoint'))}
        ${dest === 'sharepoint' ? H.f('Folder under OrbitApi/ (optional)', H.inp('et', { ph: 'exports/daily-orders' })) : dest === 'email' ? H.f('E-mail addresses', H.inp('et', { ph: 'accounts@company.com, boss@company.com' }), 'Sent from API_MAILBOX (or SHOP_MAILBOX) in the gateway; up to 3 MB.') : `<div class="fin-row">${H.f('Connector (optional)', H.sel('ec', (d.conns || []).map(c => [String(c.id), c.name]), { ph: '— a full URL instead —' }))}${H.f(v.ec ? 'Path' : 'URL (https://…)', H.inp('et'))}</div>`}
        ${H.f('Active', H.sel('eac', [['yes', 'Yes'], ['no', 'No']], { ph: false }))}<div class="mb-row">${H.btn('💾 Save', 'eSave')}${H.btn('Cancel', 'eCancel', 's')}${e ? H.btn('▶ Run now', 'eRun', 's') : ''}</div>${v.eRes ? code(v.eRes) : ''}`); }
    const L = d.exps || [];
    return H.card('Scheduled exports', L.length ? table([{ k: 'n', t: 'Name' }, { k: 'r', t: 'Data' }, { k: 'w', t: 'When' }, { k: 'd', t: 'To' }, { k: 'l', t: 'Last run' }, { k: 'x', t: 'Next' }, { k: 'a', t: '', raw: 1 }],
      L.map(e => ({ n: e.name, r: e.resource + ' · ' + e.format.toUpperCase(), w: e.every + ' ' + e.at, d: e.dest + (e.target ? ' · ' + e.target : ''), l: e.lastRun ? tm(e.lastRun) + ' ' + e.lastResult : '', x: tm(e.nextRun), a: pill(e.active ? 'active' : 'off'), _tap: e.id })), null, 'eOpen') : H.empty('None yet'))
      + H.bar(H.btn('＋ New export', 'eNew'));
  }
  function docsView(v, d) {
    const base = ((d.cfg || {}).url || 'https://<gateway>') + '/api/v1', ex = r => ({ customers: '{ "name": "Al Noor Trading LLC", "trn": "100123456700003", "email": "accounts@alnoor.ae", "emirate": "DXB", "phone": "0501234567" }', items: '{ "code": "MLK-1L", "name": "Fresh milk 1 L", "uom": "PCS", "vatCat": "S", "salesPrice": 6.5 }', suppliers: '{ "name": "Gulf Packaging FZE", "trn": "100987654300003", "paymentTerms": 30 }', leads: '{ "company": "Blue Sea Restaurants", "contact": "Omar", "phone": "0551234567", "source": "website" }', sales_orders: '{ "customerId": "12", "custRef": "PO-7781", "deliveryDate": "2026-12-05",\n  "lines": [ { "itemCode": "MLK-1L", "qty": 120, "price": 6.19, "vat": "S" } ] }', purchase_orders: '{ "supplierId": "4", "lines": [ { "itemCode": "BOT-1L", "qty": 5000, "price": 0.42 },\n  { "description": "Freight", "qty": 1, "price": 350, "accountCode": "5300" } ] }', supplier_bills: '{ "supplierId": "4", "supplierInvNo": "INV-5521", "billDate": "2026-12-01",\n  "lines": [ { "description": "Cartons", "qty": 1, "price": 1200, "accountCode": "5100" } ] }', journals: '{ "date": "2026-12-01", "memo": "Bank charges",\n  "lines": [ { "accountCode": "6200", "debit": 52.5 }, { "accountCode": "1120", "credit": 52.5 } ] }' }[r]);
    const rows = Object.entries(C.RES).map(([r, x]) => ({ r: '/' + r, g: C.GROUPS[x[1]], k: x[2], w: x[3].includes('c') ? (x[3].includes('u') ? 'POST · PATCH' : 'POST') : '—' }));
    return H.card('How it works', `<div class="mb-hint">Base address <b>${esc(base)}</b> · every call needs <code>Authorization: Bearer orbit_…</code> (create keys in the <b>Keys</b> tab). JSON in and out.<br>
        <b>Reading</b> comes straight from ORBIT’s SharePoint lists, 24 hours a day: <code>?limit=</code> (≤500), <code>?cursor=</code> (from <code>next</code>), <code>?updated_since=2026-12-01T00:00:00Z</code>, <code>?fields=a,b</code> and up to 3 field filters like <code>?status=approved</code>.<br>
        <b>Sending data</b> (POST / PATCH) is checked at once and <b>queued</b> (answer 202 + a request id); ORBIT applies it with its own rules — numbering, VAT, credit and stock checks, approvals — within about a minute while the API PC is open. Documents arrive as <b>drafts</b> for staff to approve / post. Follow <code>GET /requests/{id}</code> or subscribe to <code>request.done</code>. Send an <code>Idempotency-Key</code> header to make retries safe.</div>
        <div class="mb-row">${H.sbtn('⬇ OpenAPI file (Postman / Swagger)', 'oapi')}${copyBtn(base, '📋 Copy the base address')}</div>`)
      + H.card('Resources', table([{ k: 'r', t: 'Path' }, { k: 'g', t: 'Area (key scope)' }, { k: 'k', t: '/{key}' }, { k: 'w', t: 'Send data' }], rows.concat([{ r: '/stock', g: C.GROUPS.stock, k: '?item= &warehouse=', w: '—' }, { r: '/requests/{id}', g: 'any', k: 'id', w: '—' }, { r: '/me', g: 'any', k: '', w: '—' }])))
      + H.card('Examples', `${H.f('Example for', H.sel('dx', ['sales_orders', 'customers', 'items', 'suppliers', 'leads', 'purchase_orders', 'supplier_bills', 'journals'], { ph: false }))}
        ${code(`# read\ncurl "${base}/${v.dx || 'sales_orders'}?limit=50&updated_since=2026-12-01T00:00:00Z" \\\n  -H "Authorization: Bearer $ORBIT_KEY"\n\n# send\ncurl -X POST "${base}/${v.dx || 'sales_orders'}" \\\n  -H "Authorization: Bearer $ORBIT_KEY" -H "Content-Type: application/json" \\\n  -H "Idempotency-Key: their-unique-id-123" \\\n  -d '${ex(v.dx || 'sales_orders')}'\n\n# → 202 { "request": { "id": "R…", "status": "queued", "statusUrl": "/api/v1/requests/R…" } }`)}`)
      + H.card('Events ORBIT sends (webhooks)', `<div class="mb-hint">Message: <code>{ "id", "event", "resource", "at", "data": { the record } }</code> · headers <code>X-Orbit-Event</code>, <code>X-Orbit-Delivery</code>, <code>X-Orbit-Signature: t=…,v1=…</code>. Answer 2xx within 15 s; otherwise ORBIT retries after 1, 5, 15, 60 min, 3 h and 12 h.</div>
        ${code(C.EVENTS.join('   '))}<b>Check the signature (Node.js)</b>${code("const [t, v1] = req.headers['x-orbit-signature'].match(/t=(\\d+),v1=([0-9a-f]+)/).slice(1);\nconst ok = crypto.createHmac('sha256', SECRET).update(t + '.' + rawBody).digest('hex') === v1\n  && Math.abs(Date.now() / 1000 - t) < 300;")}`)
      + H.card('Try it (with the portal key)', `<div class="fin-row">${H.f('GET', H.sel('tr', RESN.concat(['stock', 'me']).map(r => [r, '/' + r]), { ph: false }))}${H.f('Query (optional)', H.inp('tq', { ph: 'limit=5' }))}</div>${H.btn('▶ Send', 'try')}${v.tres ? code(v.tres) : ''}`);
  }
  function overView(v, d) {
    const td = (d.log || []).filter(x => String(x.at).slice(0, 10) === today()), q = (d.reqs || []).filter(x => x.status === 'queued').length, ev = (d.evs || []).filter(e => ['new', 'retry'].includes(e.status)).length;
    return H.kpis([['Active keys', String((d.clients || []).filter(c => c.status === 'active').length)], ['Calls today', String(td.length)], ['Requests queued', String(q), q ? 'warn' : ''], ['Events waiting', String(ev)], ['Webhooks / flows', String((d.subs || []).filter(s => s.active).length)], ['Exports', String((d.exps || []).filter(e => e.active).length)]])
      + H.card('This browser', portalKey() ? `<div class="mb-hint">✅ This is the <b>API PC</b>: it applies requests every minute${RUN.at ? ' (last ' + tm(new Date(RUN.at).toISOString()) + ')' : ''}, raises events and publishes the stock every ${(d.cfg || {}).stockEvery || 10} minutes${lsGet().stockAt ? ' (last ' + tm(lsGet().stockAt) + ')' : ''}.</div>` : `<div class="mb-hint mb-bad">This browser has no portal key — requests are applied only where one is set (Set-up tab).</div>`)
      + H.card('What other systems can do', `<div class="mb-hint">📥 <b>Read</b> customers, items, stock, orders, purchasing, finance and e-invoices · 📤 <b>Send</b> customers, items, suppliers, leads, sales and purchase orders, supplier bills and journals (as drafts) · 🔔 <b>Get told</b> when things change (webhooks) · 🔌 ORBIT <b>calls their API</b> with mapped fields · 📁 <b>Scheduled files</b> (CSV / JSON) to SharePoint, e-mail or a URL. The same gateway runs on Cloudflare or on your own server (Node.js).</div>`);
  }

  reg('x_api', {
    load(v, f) { refresh(); },
    view(v, d) {
      const tab = v.tab || (d.missing ? 'setup' : 'over'), head = H.head('🔌', 'API Portal', 'Connect other systems — keys, data in, events out, connectors, exports, docs', '#0e7490') + (d.busy && !d.cfg ? `<div class="mx-ld"><i></i><i></i><i></i> Loading…</div>` : '') + (d.err ? `<div class="mb-hint mb-bad">⚠ ${esc(d.err)}</div>` : '')
        + H.tabs('tab', [['over', '📊 Overview'], ['keys', '🔑 Keys', (d.clients || []).length], ['req', '📥 Requests', (d.reqs || []).filter(q => q.status === 'queued' || q.status === 'failed').length || null], ['subs', '🔔 Webhooks & flows'], ['conn', '🔌 Connectors'], ['exp', '📁 Exports'], ['log', '📜 Call log'], ['docs', '📖 Docs'], ['setup', '⚙️ Set-up']], d.missing ? 'setup' : 'over');
      if (d.missing && tab !== 'setup') return head + H.card('', `<div class="mb-hint mb-bad">The API is not set up yet.</div>${H.btn('⚙️ Set-up', 'toSetup')}`);
      return head + ({ over: overView, keys: keysView, req: reqView, subs: subsView, conn: connView, exp: expView, log: logView, docs: docsView, setup: setupView }[tab] || overView)(v, d);
    },
    act: {
      toSetup(t, v) { v.tab = 'setup'; render(); },
      async copy(t) { try { await navigator.clipboard.writeText(t.dataset.t); toast('📋 Copied', 'success'); } catch (e) { prompt('Copy:', t.dataset.t); } },
      async setup(t, v) { v.busy = 'Starting…'; render(); try { await FU.setupLists(Object.assign({}, C.LISTS), n => { v.busy = n; render(); }); K.drop(...C.LIST_NAMES); CFG = null; toast('✅ API lists are ready', 'success'); } catch (e) { toast(e.message, 'error'); } v.busy = ''; refresh(); },
      async saveCfg(t, v, d) { const url = str(v.gw).replace(/\/+$/, '').replace(/\/api(\/v1)?$/, ''); if (url && !/^https:\/\/|^http:\/\/localhost/.test(url)) return toast('The address must start with https://', 'warn');
        const f = { Title: 'settings', GatewayUrl: url, StockEvery: String(Math.max(5, num(v.se) || 10)) }; await doIt(async () => { const c = await cfg(true); if (c.row) await A().upd('Api_Settings', Number(c.row.id), f); else await A().add('Api_Settings', f); K.drop('Api_Settings'); CFG = null; }, '💾 Saved'); },
      async health(t, v) { try { v.health = await adm('admin/health'); } catch (e) { v.health = null; toast(e.message, 'error'); } render(); },
      async mkPortal(t, v) { const nk = C.newKey(); await doIt(async () => { await A().add('Api_Clients', { Title: 'ORBIT portal · ' + me(), KeyId: nk.id, KeyHash: await sha(nk.key), Status: 'active', Scopes: JSON.stringify({ admin: 'write' }), RateLimit: 600, Owner: me(), CreatedBy: me(), Notes: 'Kept only in the browser of ' + me() + ' (API PC)' }); K.drop('Api_Clients'); lsSet({ key: nk.key }); start(); }, '🔑 This browser is now the API PC'); },
      usePk(t, v) { const k = str(v.pk); if (!/^orbit_[a-z0-9]{8}_[A-Za-z0-9]{32,64}$/.test(k)) return toast('That is not an ORBIT key', 'warn'); lsSet({ key: k }); v.pk = ''; toast('Saved in this browser', 'success'); start(); render(); },
      forget(t, v) { if (!confirm('Remove the portal key from this browser? Requests will no longer be applied here.')) return; lsSet({ key: '' }); render(); },
      /* keys */
      kNew(t, v) { Object.assign(v, { kEdit: 'new', kn: '', ko: '', kip: '', kex: '', krt: '120', knote: '', sc_sales: 'read', sc_stock: 'read', sc_purchasing: 'none', sc_finance: 'none', sc_admin: '' }); render(); },
      kOpen(t, v, d) { const c = d.clients.find(x => x.id === +t.dataset.i); Object.assign(v, { kEdit: c.id, kn: c.name, ko: c.owner, kip: c.ips, kex: c.expires, krt: String(c.rate), knote: c.notes, sc_admin: c.scopes.admin || '' }); Object.keys(C.GROUPS).forEach(g => { v['sc_' + g] = c.scopes[g] || 'none'; }); render(); },
      kCancel(t, v) { v.kEdit = null; render(); }, keyDone(t, v) { v.newKey = ''; v.kEdit = null; render(); },
      async kSave(t, v, d) { if (!str(v.kn)) return toast('Give the key a name', 'warn'); const sc = {}; Object.keys(C.GROUPS).forEach(g => { if (v['sc_' + g] && v['sc_' + g] !== 'none') sc[g] = v['sc_' + g]; }); if (v.sc_admin) sc.admin = 'write'; if (!Object.keys(sc).length) return toast('Give the key access to at least one area', 'warn');
        const f = { Title: str(v.kn), Owner: str(v.ko), AllowedIps: str(v.kip), Expires: v.kex || '', RateLimit: Math.min(6000, Math.max(10, num(v.krt) || 120)), Scopes: JSON.stringify(sc), Notes: v.knote || '' };
        if (v.kEdit !== 'new') return doIt(async () => { await A().upd('Api_Clients', v.kEdit, f); K.drop('Api_Clients'); v.kEdit = null; }, '💾 Saved — the gateway uses the change within a minute');
        const nk = C.newKey(); await doIt(async () => { await A().add('Api_Clients', Object.assign(f, { KeyId: nk.id, KeyHash: await sha(nk.key), Status: 'active', CreatedBy: me() })); K.drop('Api_Clients'); v.newKey = nk.key; }, '🔑 Key created'); },
      async kRotate(t, v, d) { const c = d.clients.find(x => x.id === v.kEdit); if (!confirm('Make a new key for ' + c.name + '? The old key stops working within a minute.')) return; const nk = C.newKey();
        await doIt(async () => { await A().upd('Api_Clients', c.id, { KeyId: nk.id, KeyHash: await sha(nk.key), Notes: (c.notes ? c.notes + '\n' : '') + today() + ' rotated by ' + me() }); K.drop('Api_Clients'); v.newKey = nk.key; }, '♻ New key made'); },
      async kToggle(t, v, d) { const c = d.clients.find(x => x.id === v.kEdit); await doIt(async () => { await A().upd('Api_Clients', c.id, { Status: c.status === 'active' ? 'off' : 'active' }); K.drop('Api_Clients'); v.kEdit = null; }, c.status === 'active' ? '⏸ Switched off' : '▶ Switched on'); },
      /* requests */
      rqOpen(t, v) { v.rq = +t.dataset.i; render(); }, rqBack(t, v) { v.rq = null; render(); },
      async rqRun(t, v) { if (!portalKey() && !confirm('This browser is not the API PC. Apply the queued requests here anyway?')) return; const n = await processInbox(true); toast((n || 0) + ' request(s) applied', 'success'); refresh(); },
      async rqRetry(t, v) { await doIt(async () => { await A().upd('Api_Inbox', v.rq, { Status: 'queued', Result: '' }); await processInbox(true); v.rq = null; }, '↺ Tried again'); },
      /* webhooks */
      sNew(t, v) { Object.assign(v, { sEdit: 'new', sn: '', stg: 'url', su: '', sc: '', sp: '', sm: 'POST', sev: '', stp: '', sa: 'yes', ssec: C.newSecret(), sPrev: '' }); render(); },
      sOpen(t, v, d) { const s = d.subs.find(x => x.id === +t.dataset.i); Object.assign(v, { sEdit: s.id, sn: s.name, stg: s.connectorId ? 'conn' : 'url', su: s.url, sc: s.connectorId, sp: s.path, sm: s.method, sev: s.events, stp: s.template, sa: s.active ? 'yes' : 'no', ssec: s.secret, sPrev: '' }); render(); },
      sCancel(t, v) { v.sEdit = null; render(); },
      evAll(t, v) { v.sev = t.checked ? '*' : ''; render(); },
      evT(t, v) { const set = new Set(String(v.sev || '').split(/[\s,]+/).filter(x => x && x !== '*')); t.checked ? set.add(t.dataset.e) : set.delete(t.dataset.e); v.sev = [...set].join(', '); render(); },
      async sPrev(t, v) { if (v.stp) { try { JSON.parse(v.stp); } catch (e) { return toast('The mapping is not valid JSON: ' + e.message, 'warn'); } } try { const r = await adm('admin/preview', { resource: v.spr || 'sales_orders', template: v.stp || '' }); v.sPrev = JSON.stringify(r.output, null, 2); } catch (e) { toast(e.message, 'error'); } render(); },
      async sSave(t, v, d) { const E = []; if (!str(v.sn)) E.push('a name'); if (!str(v.sev)) E.push('at least one event'); if ((v.stg || 'url') === 'url' && !/^https:\/\//.test(str(v.su))) E.push('an https:// URL'); if (v.stg === 'conn' && !v.sc) E.push('the connector');
        if (v.stp) { try { JSON.parse(v.stp); } catch (e) { E.push('valid JSON in the mapping'); } } if (E.length) return toast('Please give ' + E.join(', '), 'warn');
        const f = { Title: str(v.sn), Events: str(v.sev), Url: v.stg === 'conn' ? '' : str(v.su), ConnectorId: v.stg === 'conn' ? String(v.sc) : '', Path: v.stg === 'conn' ? str(v.sp) : '', Method: v.sm || 'POST', Active: v.sa || 'yes', Secret: v.ssec || C.newSecret(), Template: v.stp || '' };
        await doIt(async () => { if (v.sEdit === 'new') await A().add('Api_Subscriptions', Object.assign(f, { Sent: 0, Failed: 0 })); else await A().upd('Api_Subscriptions', v.sEdit, f); K.drop('Api_Subscriptions'); SUBS.at = 0; v.sEdit = null; }, '💾 Saved'); },
      async sTest(t, v, d) { await doIt(async () => { await RAW.add('Api_Events', { Title: 'T' + Date.now().toString(36).toUpperCase(), Event: 'test.ping', Resource: '', Status: 'new', SubId: String(v.sEdit), At: iso(), Tries: 0, Payload: JSON.stringify({ test: true, from: 'ORBIT', by: me() }) }); await adm('admin/run', {}); }, '🧪 Test sent — see “Last” in the list'); },
      /* connectors */
      cNew(t, v) { Object.assign(v, { cEdit: 'new', cn: '', cb: '', cau: 'none', ch: '', cu: '', ct: '', cs: '', csn: '', ctp: '', cno: '', cRes: '' }); render(); },
      cOpen(t, v, d) { const c = d.conns.find(x => x.id === +t.dataset.i); Object.assign(v, { cEdit: c.id, cn: c.name, cb: c.baseUrl, cau: c.auth, ch: c.header, cu: c.user, ct: c.tokenUrl, cs: c.scope, csn: c.secretName, ctp: c.testPath, cno: c.notes, cRes: '' }); render(); },
      cCancel(t, v) { v.cEdit = null; render(); },
      async cSave(t, v) { const E = []; if (!str(v.cn)) E.push('a name'); if (!/^https:\/\//.test(str(v.cb))) E.push('an https:// base address'); if (v.cau !== 'none' && !/^CONN_[A-Z0-9_]{1,40}$/.test(str(v.csn))) E.push('a secret name like CONN_PARTNER'); if (v.cau === 'oauth2' && !/^https:\/\//.test(str(v.ct))) E.push('the token address'); if (E.length) return toast('Please give ' + E.join(', '), 'warn');
        const f = { Title: str(v.cn), BaseUrl: str(v.cb).replace(/\/+$/, ''), AuthType: v.cau || 'none', AuthHeader: str(v.ch), Username: str(v.cu), SecretName: v.cau === 'none' ? '' : str(v.csn), TokenUrl: str(v.ct), Scope: str(v.cs), TestPath: str(v.ctp), Notes: v.cno || '' };
        await doIt(async () => { if (v.cEdit === 'new') await A().add('Api_Connectors', f); else await A().upd('Api_Connectors', v.cEdit, f); K.drop('Api_Connectors'); v.cEdit = null; }, '💾 Saved'); },
      async cTest(t, v) { try { const r = await adm('admin/test-connector', { id: v.cEdit }); v.cRes = 'HTTP ' + r.status + ' · ' + r.ms + ' ms\n' + r.body; await A().upd('Api_Connectors', v.cEdit, { LastTest: today() + ' · ' + r.status }); K.drop('Api_Connectors'); } catch (e) { v.cRes = '✕ ' + e.message; } render(); },
      /* exports */
      eNew(t, v) { Object.assign(v, { eEdit: 'new', en: '', er: 'sales_orders', ef: 'csv', es: '', eq: '', ee: 'day', ea: '06:00', ew: '1', ed: 'sharepoint', et: '', ec: '', eac: 'yes', eRes: '' }); render(); },
      eOpen(t, v, d) { const e = d.exps.find(x => x.id === +t.dataset.i); Object.assign(v, { eEdit: e.id, en: e.name, er: e.resource, ef: e.format, es: e.since, eq: e.filter, ee: e.every, ea: e.at, ew: e.weekday, ed: e.dest, et: e.target, ec: e.connectorId, eac: e.active ? 'yes' : 'no', eRes: '' }); render(); },
      eCancel(t, v) { v.eEdit = null; render(); },
      async eSave(t, v) { const E = []; if (!str(v.en)) E.push('a name'); if (!/^\d\d:\d\d$/.test(str(v.ea))) E.push('the time as HH:MM'); if (v.ed === 'email' && !/@/.test(str(v.et))) E.push('an e-mail address'); if (v.ed === 'url' && !v.ec && !/^https:\/\//.test(str(v.et))) E.push('an https:// URL'); if (E.length) return toast('Please give ' + E.join(', '), 'warn');
        const f = { Title: str(v.en), Resource: v.er, Format: v.ef, Since: v.es || '', Filter: str(v.eq).replace(/^\?/, ''), Every: v.ee, At: str(v.ea), Weekday: v.ew || '1', Dest: v.ed || 'sharepoint', Target: str(v.et), ConnectorId: v.ed === 'url' ? String(v.ec || '') : '', Active: v.eac || 'yes', NextRun: '' };
        await doIt(async () => { if (v.eEdit === 'new') await A().add('Api_Exports', f); else await A().upd('Api_Exports', v.eEdit, f); K.drop('Api_Exports'); v.eEdit = null; }, '💾 Saved — it runs at the next scheduled time'); },
      async eRun(t, v) { v.eRes = '⏳ Running…'; render(); try { const r = await adm('admin/run', { exportId: v.eEdit }); v.eRes = (r.results || []).join('\n') || 'Done'; } catch (e) { v.eRes = '✕ ' + e.message; } render(); },
      /* docs */
      async oapi(t, v, d) { try { const u = ((d.cfg || {}).url || '') + '/api/v1/openapi.json', r = await fetch(u), b = await r.blob(), a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'orbit-openapi.json'; a.click(); } catch (e) { toast(e.message, 'error'); } },
      async try(t, v, d) { v.tres = '⏳'; render(); try { const c = await cfg(), r = await fetch(c.url + '/api/v1/' + (v.tr || 'items') + (v.tq ? '?' + str(v.tq).replace(/^\?/, '') : ''), { headers: { Authorization: 'Bearer ' + portalKey() } }); v.tres = 'HTTP ' + r.status + '\n' + JSON.stringify(await r.json(), null, 2).slice(0, 12000); } catch (e) { v.tres = '✕ ' + e.message; } render(); }
    }
  });
  window.ORBAPI = { processInbox, publishStock, emit, hook, cfg, adm, portalKey, apply, version: '1.0.0' };
})();
