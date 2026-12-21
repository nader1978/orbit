/* ============================================================
   ORBIT SHOP GATEWAY — the free replacement for the Power Automate Premium flow
   A Cloudflare Worker (free plan: 100,000 requests a day) that stands between the anonymous shop website and
   your SharePoint. It signs in to Microsoft 365 as an app (client credentials) and:
     GET  ?a=img&f=<name>        → a product photo from SharePoint  Documents/OrbitShop/img/
     POST {a:'catalog'}          → OrbitShop/catalog.json
     POST {a:'track', id}        → OrbitShop/track/<id>.json (404 if not there yet)
     POST {a:'order'|'cancel'|'paid', no, …} → a new row in the Shop_Inbox list (ORBIT takes it from there)
     POST {a:'proof', no, phone, type, data} → the file into OrbitShop/proofs/ + a Shop_Inbox row
     POST {a:'pay', no, amount, …}  → card payment page (Stripe / Network International / Telr) → {url, ref}
     POST {a:'paycheck', ref}       → {paid, amount, state}
     POST {k:'view'|'end', …}       → a row in the Web_Visits list (visitor statistics of the shop and the Orbit website)
     customer accounts (list Shop_Accounts; codes are e-mailed from SHOP_MAILBOX through Microsoft 365):
     POST {a:'acc_signup', name, email, phone, emirate, area, line, landmark, agree, lang} → 6-digit code by e-mail (10 minutes)
     POST {a:'acc_verify', email, code, + the same sign-up details} → the code AND the details must match what the code was sent for
                                    → account active (or waiting for approval in ORBIT) + a sign-in key
     POST {a:'acc_login', email} → code by e-mail · then acc_verify {email, code} → sign-in key
     POST {a:'acc_me'|'acc_save'|'acc_out', s} → profile + orders · save address · sign out on all devices
   marketplace sellers (the shop's seller page; ORBIT approves sellers and their products):
     POST {a:'sel_signup', company, contact, email, phone, license, licenseExp, trn, emirate, city, line, agree, termsVer} → e-mail code
     POST {a:'sel_login', email} → e-mail code · {a:'sel_verify', email, code (+ sign-up details)} → seller key
     POST {a:'sel_me'|'sel_products'|'sel_orders'|'sel_statements'|'sel_out', s} · {a:'sel_product', s, …, photos} · {a:'sel_order', s, id, to, tracking}
     POST {a:'sel_payout', s, method, iban, bank, holder} (waits for approval in ORBIT) · {a:'sel_terms', s, ver}
   Same messages as the Power Automate flow, so ORBIT and the website work with either.
   Settings (Cloudflare → Worker → Settings → Variables and Secrets):
     TENANT_ID, CLIENT_ID, CLIENT_SECRET (secret), SITE_URL (https://<tenant>.sharepoint.com/sites/<site>)
     ALLOWED_ORIGIN (strongly advised): your own site addresses, comma-separated, e.g. https://orbit.alnajjar.net — only these
       may call the shop messages from a browser, and card payments may only return there. LIBRARY_PATH (default "OrbitShop")
     security (optional): RATE_LIMITER (a Cloudflare Rate Limiting binding — limits across all copies of the Worker),
       ALLOW_PRIVATE_URLS = 1 only if a connector really must call a private / local address (Node server on your network)
     card (optional): CARD_PROVIDER = stripe | ngenius | telr
       stripe:  STRIPE_SECRET (secret)
       ngenius: NGENIUS_API_KEY (secret), NGENIUS_OUTLET, NGENIUS_HOST (api-gateway.sandbox.ngenius-payments.com for tests)
       telr:    TELR_STORE, TELR_KEY (secret), TELR_TEST = 1 for tests
     ORBIT API (optional, version 2): see "ORBIT API v1" further down — /api/v1/…, Cron Trigger * * * * *, API_MAILBOX, CONN_… secrets
     customer accounts (optional): SHOP_MAILBOX (the mailbox that sends the codes, e.g. shop@yourcompany.com — the app needs
       the Microsoft Graph application permission Mail.Send), SESSION_SECRET (secret, 32+ random characters)
   ============================================================ */
const VERSION = '2.3.0';
let TOKEN = null, SITE = null, LISTS = {};
const HITS = new Map();   /* simple per-address limit inside one Worker instance */

export default {
  async scheduled(event, env, ctx) { ctx.waitUntil(runJobs(env, { cron: 1 })); },   /* Cron Trigger: webhooks, connector flows, exports */
  async fetch(request, env, ctx) {
    const reqUrl = new URL(request.url), isApi = reqUrl.pathname === '/api' || reqUrl.pathname.startsWith('/api/');
    const cors = Object.assign({ 'Access-Control-Allow-Origin': isApi ? '*' : corsOrigin(env, request), 'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Authorization, Idempotency-Key, X-API-Key', 'Access-Control-Max-Age': '600', 'Vary': 'Origin' }, SEC_HEADERS);
    const json = (o, status = 200, extra = {}) => new Response(JSON.stringify(o), { status, headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, cors, extra) });
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    try {
      const url = reqUrl, ip = request.headers.get('cf-connecting-ip') || 'x';
      if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return apiHandle(request, env, ctx, json);   /* ORBIT API v1 */
      if (!(await rl(env, ip, request.method === 'GET' ? 300 : 40))) return json({ error: 'Too many requests — try again in a minute' }, 429);
      const need = ['TENANT_ID', 'CLIENT_ID', 'CLIENT_SECRET', 'SITE_URL'].filter(k => !env[k]);
      if (request.method === 'GET') {
        const a = url.searchParams.get('a');
        if (!a) return json({ ok: !need.length, service: 'orbit-shop-gateway', version: VERSION, missing: need, card: env.CARD_PROVIDER || '', accounts: accReady(env) });
        if (a === 'img') { const f = url.searchParams.get('f') || ''; if (!/^[A-Za-z0-9._-]{1,120}$/.test(f)) return json({ error: 'bad name' }, 400);
          const r = await file(env, 'img/' + f); if (!r) return json({ error: 'not found' }, 404);
          return new Response(r.body, { headers: Object.assign({ 'Content-Type': /\.png$/i.test(f) ? 'image/png' : /\.jpe?g$/i.test(f) ? 'image/jpeg' : /\.svg$/i.test(f) ? 'image/svg+xml' : 'image/webp', 'Cache-Control': 'public, max-age=604800', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox" }, cors) }); }
        return json({ error: 'unknown' }, 400);
      }
      if (request.method !== 'POST') return json({ error: 'method' }, 405);
      if (need.length) return json({ error: 'Gateway not configured: ' + need.join(', ') }, 503);
      const raw = await request.text(); if (raw.length > 6e6) return json({ error: 'too large' }, 413);
      let b; try { b = JSON.parse(raw); } catch (e) { return json({ error: 'bad json' }, 400); }
      const a = String(b.a || (b.k ? 'hit' : '')), no = String(b.no || '');
      const noOk = /^[A-Z0-9]{1,6}-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(no);
      switch (a) {
        /* the visitor's country (Cloudflare knows it from the address) — the website shows that country's prices when the shop serves it */
        case 'geo': return json({ country: String(request.headers.get('cf-ipcountry') || (request.cf && request.cf.country) || '').toUpperCase().slice(0, 2) });
        case 'catalog': { const r = await file(env, 'catalog.json'); if (!r) return json({ error: 'The shop is not published yet' }, 404); return new Response(r.body, { headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=60' }, cors) }); }
        case 'track': { const id = String(b.id || ''); if (!/^[0-9a-f]{32}$/.test(id)) return json({ error: 'bad id' }, 400); const r = await file(env, 'track/' + id + '.json'); if (!r) return json({ error: 'not found' }, 404); return new Response(r.body, { headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, cors) }); }
        case 'order': case 'cancel': case 'paid': {
          if (!noOk) return json({ error: 'bad order number' }, 400);
          if (a === 'order' && (!b.customer || !Array.isArray(b.cart) || !b.cart.length || b.cart.length > 200)) return json({ error: 'bad order' }, 400);
          if (a === 'order') {   /* a signed-in customer: the verified e-mail and mobile number go with the order */
            let acct = null; if (b.s) { try { acct = await session(env, b.s); } catch (e) { return json({ error: 'Please sign in again', code: 'session' }, 401); } }
            if (!acct && (await shopCfg(env).catch(() => ({}))).acc === 'required') return json({ error: 'Please sign in to place an order', code: 'required' }, 401);
            delete b.s; if (acct) { const f = acct.f; b.acct = { id: acct.id, email: f.Email, phone: f.Phone, name: f.Title, cust: f.CustomerId || '' }; b.customer = Object.assign({}, b.customer, { email: f.Email, phone: f.Phone }); }
          } else delete b.s;
          const payload = JSON.stringify(b); if (payload.length > 60000) return json({ error: 'order too large' }, 413);
          await inbox(env, { Title: no, Kind: a, Ref: no, Payload: payload });
          if (a === 'order' && env.SHOP_MAILBOX && String(env.ORDER_ALERTS || '').toLowerCase() !== 'off') { const p = orderAlert(env, no, b).catch(e => console.warn('order alert', e.message)); if (ctx && ctx.waitUntil) ctx.waitUntil(p); else await p; }
          return json({ ok: true });
        }
        case 'proof': {
          if (!(await rl(env, ip + '|proof', 6))) return json({ error: 'Too many uploads — wait a minute' }, 429);
          if (!noOk) return json({ error: 'bad order number' }, 400); const type = String(b.type || ''), data = String(b.data || '');
          if (!/^(image\/(jpeg|png|webp)|application\/pdf)$/.test(type) || !data || data.length > 5.6e6) return json({ error: 'The proof must be a picture or PDF up to 4 MB' }, 400);
          const name = no + '-' + new Date().toISOString().replace(/\D/g, '').slice(0, 14) + '.' + (type === 'application/pdf' ? 'pdf' : type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : 'jpg');
          await put(env, 'proofs/' + name, b64bytes(data), type);
          await inbox(env, { Title: no, Kind: 'proof', Ref: no, Payload: JSON.stringify({ a: 'proof', no, phone: String(b.phone || ''), file: name, type }) }); return json({ ok: true });
        }
        case 'pay': { if (!(await rl(env, ip + '|pay', 10))) return json({ error: 'Too many tries — wait a minute' }, 429); if (!noOk) return json({ error: 'bad order number' }, 400); const amt = Number(b.amount); if (!(amt > 0 && amt < 1e6)) return json({ error: 'bad amount' }, 400); return json(await cardPay(env, b, amt)); }
        case 'hit': {
          if (!['view', 'end'].includes(b.k)) return json({ error: 'bad hit' }, 400);
          const t = (v, n) => String(v == null ? '' : v).slice(0, n || 120), arr = (v, n) => JSON.stringify((Array.isArray(v) ? v : []).slice(0, n || 40).map(x => t(x, 60)));
          const ctry = request.headers.get('cf-ipcountry') || (request.cf && request.cf.country) || '', f = { Title: t(b.k + ' ' + (b.page || '/'), 200), Site: t(b.site || 'website', 20), Kind: b.k, VisitId: t(b.vid, 40), VisitorId: t(b.uid, 40), Page: t(b.page, 200), At: new Date().toISOString(), Lang: t(b.lang, 5) };
          if (b.k === 'view') Object.assign(f, { Referrer: t(b.ref, 300), Source: t(b.src, 60), Medium: t(b.med, 60), Campaign: t(b.cmp, 80), Device: t(b.dev, 20), Browser: t(b.br, 20), OS: t(b.os, 20), Country: t(COUNTRY[ctry] || b.ctry || ctry, 40), Tz: t(b.tz, 50), Screen: t(b.scr, 20), NewVisitor: b.nw ? '1' : '' });
          else Object.assign(f, { Duration: Math.min(86400, Math.max(0, Number(b.dur) || 0)), Scroll: Math.min(100, Math.max(0, Number(b.sc) || 0)), Sections: arr(b.secs, 60), Clicks: arr(b.clk, 60) });
          await addRow(env, 'Web_Visits', f); return new Response(null, { status: 204, headers: cors });
        }
        case 'acc_signup': case 'acc_login': case 'acc_verify': case 'acc_me': case 'acc_save': case 'acc_out': {
          if (!(await rl(env, ip + '|acc', 12))) return json({ error: 'Too many tries — wait a minute', code: 'wait' }, 429);
          try { return json(await account(env, a, b)); } catch (e) { if (e.code) return json(Object.assign({ error: e.message, code: e.code }, e.extra || {}), e.st || 400); throw e; }
        }
        case 'sel_signup': case 'sel_login': case 'sel_verify': case 'sel_me': case 'sel_products': case 'sel_product': case 'sel_orders': case 'sel_order': case 'sel_statements': case 'sel_payout': case 'sel_store': case 'sel_terms': case 'sel_out': {
          if (!(await rl(env, ip + '|sel', a === 'sel_product' ? 10 : 30))) return json({ error: 'Too many tries — wait a minute', code: 'wait' }, 429);
          try { return json(await seller(env, a, b)); } catch (e) { if (e.code) return json(Object.assign({ error: e.message, code: e.code }, e.extra || {}), e.st || 400); throw e; }
        }
        case 'paycheck': { if (!b.ref) return json({ paid: false, state: 'no reference' }); if (!noOk) return json({ error: 'bad order number' }, 400); return json(await cardCheck(env, String(b.ref).slice(0, 200), no)); }
        default: return json({ error: 'unknown message' }, 400);
      }
    } catch (e) { return json({ error: safeErr(e) }, 500); }
  }
};
/* ---------- hardening helpers ---------- */
const SEC_HEADERS = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'Strict-Transport-Security': 'max-age=31536000; includeSubDomains', 'Cross-Origin-Resource-Policy': 'cross-origin' };
/* ALLOWED_ORIGIN may list several addresses separated by commas (shop, website, ORBIT). Not set = any origin (set it!). */
function origins(env) { return String(env.ALLOWED_ORIGIN || '').split(/[\s,]+/).map(x => x.replace(/\/+$/, '')).filter(Boolean); }
function corsOrigin(env, req) { const list = origins(env); if (!list.length) return '*'; const o = (req.headers.get('origin') || '').replace(/\/+$/, ''); return list.includes(o) ? o : list[0]; }
/* a return address after card payment must be on one of our own sites (no open redirects) */
function ownUrl(env, u) { let x; try { x = new URL(String(u || '')); } catch (e) { return false; } if (x.protocol !== 'https:' && !(x.protocol === 'http:' && /^(localhost|127\.0\.0\.1)$/.test(x.hostname))) return false; const list = origins(env); return !list.length || list.some(o => { try { return new URL(o).host === x.host; } catch (e) { return false; } }); }
/* errors to the public: our own messages pass, anything unexpected is hidden behind a reference that is in the Worker log */
function safeErr(e) { const m = String(e && e.message || e); if (e && e.pub) return m.slice(0, 300); const ref = rid(8); console.error('[' + ref + ']', m); return 'Something went wrong on the server (ref ' + ref + ')'; }
const pub = msg => { const e = new Error(msg); e.pub = true; return e; };
/* rate limits: a Cloudflare Rate Limiting binding when there is one (RATE_LIMITER), else per Worker instance */
async function rl(env, key, per) { try { if (env.RATE_LIMITER && env.RATE_LIMITER.limit) { const r = await env.RATE_LIMITER.limit({ key: key + '|' + per }); if (!r.success) return false; } } catch (e) {} return limit(key, per); }

/* ---------- Microsoft Graph (app sign-in) ---------- */
async function token(env) {
  if (TOKEN && TOKEN.exp > Date.now() + 60000) return TOKEN.t;
  const r = await fetch(`https://login.microsoftonline.com/${env.TENANT_ID}/oauth2/v2.0/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env.CLIENT_ID, client_secret: env.CLIENT_SECRET, scope: 'https://graph.microsoft.com/.default', grant_type: 'client_credentials' }) });
  const j = await r.json(); if (!r.ok) throw new Error('Microsoft sign-in failed: ' + (j.error_description || j.error || r.status).toString().split('\n')[0]);
  TOKEN = { t: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 }; return TOKEN.t;
}
async function g(env, path, opt) {
  const r = await fetch('https://graph.microsoft.com/v1.0' + path, Object.assign({}, opt, { headers: Object.assign({ Authorization: 'Bearer ' + await token(env) }, (opt || {}).headers) }));
  return r;
}
async function site(env) {
  if (SITE) return SITE; const u = new URL(env.SITE_URL), p = u.pathname.replace(/\/+$/, '');
  const r = await g(env, '/sites/' + u.hostname + (p ? ':' + p : '')); const j = await r.json(); if (!r.ok) throw new Error('SharePoint site not found (' + r.status + ') — check SITE_URL and the app permission · Microsoft says: ' + String((j.error && (j.error.code + ': ' + j.error.message)) || '').slice(0, 300) + ' · asked for ' + u.hostname + (p ? ':' + p : '') + ' · tenant ' + String(env.TENANT_ID || '').slice(0, 8) + '…');
  SITE = j.id; return SITE;
}
const folder = env => String(env.LIBRARY_PATH || 'OrbitShop').replace(/^\/+|\/+$/g, '');
const enc = p => p.split('/').map(encodeURIComponent).join('/');
async function file(env, path) { const r = await g(env, `/sites/${await site(env)}/drive/root:/${enc(folder(env) + '/' + path)}:/content`); if (r.status === 404) return null; if (!r.ok) throw new Error('SharePoint file ' + r.status); return r; }
async function put(env, path, bytes, type) { const r = await g(env, `/sites/${await site(env)}/drive/root:/${enc(folder(env) + '/' + path)}:/content`, { method: 'PUT', headers: { 'Content-Type': type }, body: bytes }); if (!r.ok) throw new Error('Saving the file failed (' + r.status + ')'); }
const inbox = (env, fields) => addRow(env, 'Shop_Inbox', fields);
async function listId(env, list) {
  const s = await site(env);
  if (!LISTS[list]) { const r = await g(env, `/sites/${s}/lists?$filter=displayName eq '${list}'&$select=id`); const j = await r.json(); if (!r.ok || !j.value || !j.value[0]) throw pub('The ' + list + ' list was not found — set it up in ORBIT'); LISTS[list] = j.value[0].id; }
  return { s, l: LISTS[list] };
}
async function addRow(env, list, fields) {
  const { s, l } = await listId(env, list);
  const r = await g(env, `/sites/${s}/lists/${l}/items`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fields }) });
  if (!r.ok) { let m = ''; try { m = (await r.json()).error.message; } catch (e) {} throw new Error('Saving to ' + list + ' failed (' + r.status + ') ' + m); }
  try { return (await r.json()).id; } catch (e) { return ''; }
}
async function updRow(env, list, id, fields) {
  const { s, l } = await listId(env, list);
  const r = await g(env, `/sites/${s}/lists/${l}/items/${encodeURIComponent(id)}/fields`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(fields) });
  if (!r.ok) throw new Error('Updating ' + list + ' failed (' + r.status + ')');
}
/* rows where a column equals a value (small lists — SharePoint is told it may filter a column without an index) */
async function findRows(env, list, col, value, top) {
  const { s, l } = await listId(env, list), v = String(value).replace(/'/g, "''");
  const r = await g(env, `/sites/${s}/lists/${l}/items?$expand=fields&$top=${top || 50}&$filter=fields/${col} eq '${encodeURIComponent(v)}'`, { headers: { Prefer: 'HonorNonIndexedQueriesWarningMayFailRandomly' } });
  if (!r.ok) throw new Error('Reading ' + list + ' failed (' + r.status + ')'); const j = await r.json();
  return (j.value || []).map(x => ({ id: String(x.id), f: x.fields || {} }));
}
async function getRow(env, list, id) {
  const { s, l } = await listId(env, list), r = await g(env, `/sites/${s}/lists/${l}/items/${encodeURIComponent(id)}?$expand=fields`);
  if (r.status === 404) return null; if (!r.ok) throw new Error('Reading ' + list + ' failed (' + r.status + ')'); const x = await r.json(); return { id: String(x.id), f: x.fields || {} };
}
/* the shop's own settings, from the published catalogue (accounts on/off/required, approval) */
let CFG = null;
async function shopCfg(env) { if (CFG && CFG.t > Date.now() - 60000) return CFG.v; const r = await file(env, 'catalog.json'); let v = {}; if (r) { try { v = (await r.json()).shop || {}; } catch (e) {} } CFG = { t: Date.now(), v }; return v; }
const COUNTRY = { AE: 'United Arab Emirates', SA: 'Saudi Arabia', QA: 'Qatar', KW: 'Kuwait', BH: 'Bahrain', OM: 'Oman', EG: 'Egypt', JO: 'Jordan', LB: 'Lebanon', IQ: 'Iraq', SY: 'Syria', MA: 'Morocco', TN: 'Tunisia', DZ: 'Algeria', IN: 'India', PK: 'Pakistan', BD: 'Bangladesh', PH: 'Philippines', LK: 'Sri Lanka', NP: 'Nepal', GB: 'United Kingdom', US: 'United States', FR: 'France', DE: 'Germany', TR: 'Türkiye', IR: 'Iran', SG: 'Singapore', CN: 'China', AU: 'Australia', CA: 'Canada' };
function b64bytes(s) { const bin = atob(s), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
function limit(ip, per) { const now = Date.now(), h = (HITS.get(ip) || []).filter(t => now - t < 60000); h.push(now); HITS.set(ip, h); if (HITS.size > 5000) HITS.clear(); return h.length <= per; }

/* ---------- customer accounts ----------
   Sign-up: the customer's details + a 6-digit code e-mailed to them. The code is kept only as a keyed hash, bound to the
   e-mail address, its expiry time and a hash of the details it was sent for. Verifying needs the right code (5 tries,
   10 minutes) AND exactly the same details — so nobody can verify one e-mail and register other data with it.
   The mobile number may belong to one account only. With "approval in ORBIT" a verified account waits for staff.
   Sign-in: a new code to the registered e-mail (no passwords to leak). The sign-in key is signed with SESSION_SECRET,
   lasts 30 days and stops working when the account is blocked or "sign out everywhere" is used. */
const EMIR = ['AUH', 'DXB', 'SHJ', 'AJM', 'UAQ', 'RAK', 'FUJ'];
const accReady = env => !!(env.SESSION_SECRET && String(env.SESSION_SECRET).length >= 24 && env.SHOP_MAILBOX);
const u8 = s => new TextEncoder().encode(s), hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const b64u = s => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = s => decodeURIComponent(escape(atob(String(s).replace(/-/g, '+').replace(/_/g, '/'))));
async function hmac(env, msg) { const k = await crypto.subtle.importKey('raw', u8(env.SESSION_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']); return hex(await crypto.subtle.sign('HMAC', k, u8(msg))); }
const same = (a, b) => { a = String(a || ''); b = String(b || ''); if (!a || a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };
const mailOf = v => String(v || '').trim().toLowerCase(), mailOk = v => v.length <= 120 && /^[^\s@,;<>"']{1,64}@[^\s@,;<>"']+\.[a-z]{2,}$/i.test(v);
function phoneOf(p) { let d = String(p || '').replace(/[^\d+]/g, ''); if (d.startsWith('+')) d = d.slice(1); if (d.startsWith('00')) d = d.slice(2); if (/^0?5\d{8}$/.test(d)) d = '971' + d.replace(/^0/, ''); return d; }
const mobileOk = d => /^9715\d{8}$/.test(d);
/* countries the website can serve: dial code + mobile rule (same as shop-core.js) — a region is checked by its form, the shop's own list is in the catalogue */
const CTRY = { AE: ['971', /^5\d{8}$/], SA: ['966', /^5\d{8}$/], KW: ['965', /^[569]\d{7}$/], QA: ['974', /^[3567]\d{7}$/], BH: ['973', /^3\d{7}$/], OM: ['968', /^[79]\d{7}$/], EG: ['20', /^1[0125]\d{8}$/], JO: ['962', /^7[789]\d{7}$/],
  IN: ['91', /^[6-9]\d{9}$/], PK: ['92', /^3\d{9}$/], BD: ['880', /^1[3-9]\d{8}$/], LK: ['94', /^7\d{8}$/], NP: ['977', /^9[78]\d{8}$/], PH: ['63', /^9\d{9}$/], GB: ['44', /^7\d{9}$/], US: ['1', /^[2-9]\d{9}$/] };
const ccOf = v => { const c = String(v || 'AE').toUpperCase().slice(0, 2); return CTRY[c] ? c : ''; };
function phoneIn(p, cc) { if (!cc || cc === 'AE') return phoneOf(p); let d = String(p || '').replace(/[^\d+]/g, ''); const intl = d.startsWith('+') || d.startsWith('00'); if (d.startsWith('+')) d = d.slice(1); if (d.startsWith('00')) d = d.slice(2); if (intl) return d;
  const [dial, mob] = CTRY[cc]; if (d.startsWith(dial) && mob.test(d.slice(dial.length))) return d; return dial + (dial === '1' ? d.replace(/^1(?=\d{10}$)/, '') : d.replace(/^0+/, '')); }
const mobileIn = (d, cc) => !cc || cc === 'AE' ? mobileOk(d) : !!CTRY[cc] && d.startsWith(CTRY[cc][0]) && CTRY[cc][1].test(d.slice(CTRY[cc][0].length));
const regionOk = (r, cc) => !cc || cc === 'AE' ? EMIR.includes(r) : /^[A-Z0-9]{1,4}$/.test(r);
const clean = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const mask = e => { const [u, d] = e.split('@'); return u.slice(0, 2) + '•••@' + d; };
const fail = (msg, code, st, extra) => { const e = new Error(msg); e.code = code; e.st = st || 400; e.extra = extra; throw e; };
const detailsOf = b => ({ country: ccOf(b.country), name: clean(b.name, 80), phone: phoneIn(b.phone, ccOf(b.country)), emirate: String(b.emirate || '').toUpperCase().slice(0, 4), area: clean(b.area, 80), line: clean(b.line, 200), landmark: clean(b.landmark, 120) });
const detailsHash = (env, email, d) => hmac(env, 'data|' + email + (d ? '|' + [d.name.toLowerCase(), d.phone, d.emirate, d.area.toLowerCase(), d.line.toLowerCase(), d.landmark.toLowerCase()].concat(d.country && d.country !== 'AE' ? [d.country] : []).join('|') : '|login'));
const profile = r => { let ad = {}; try { ad = JSON.parse(r.f.Address || '{}'); } catch (e) {} return { country: ad.country || 'AE', name: r.f.Title || '', email: r.f.Email || '', phone: r.f.Phone || '', emirate: r.f.Emirate || '', area: r.f.Area || '', line: ad.line || '', landmark: ad.landmark || '', status: r.f.Status || '' }; };

async function account(env, a, b) {
  if (!accReady(env)) fail('Customer accounts are not set up on the gateway yet', 'off', 503);
  const cfg = await shopCfg(env); if (cfg.acc === 'off') fail('Customer accounts are switched off', 'off', 403);
  const now = new Date().toISOString();
  if (a === 'acc_me' || a === 'acc_save' || a === 'acc_out') {
    const ss = await session(env, b.s).catch(() => fail('Please sign in again', 'session', 401));
    if (a === 'acc_out') { await updRow(env, 'Shop_Accounts', ss.id, { SessVer: (Number(ss.f.SessVer) || 0) + 1 }); return { ok: true }; }
    if (a === 'acc_save') { let ad0 = {}; try { ad0 = JSON.parse(ss.f.Address || '{}'); } catch (e) {} const d = detailsOf(Object.assign({}, b, { phone: ss.f.Phone, country: b.country || ad0.country || 'AE' })); d.phone = ss.f.Phone; if (d.name.length < 2 || !regionOk(d.emirate, d.country) || !d.area) fail('Please check your details', 'bad_data');
      await updRow(env, 'Shop_Accounts', ss.id, { Title: d.name, Emirate: d.emirate, Area: d.area, Address: JSON.stringify(Object.assign({ line: d.line, landmark: d.landmark }, d.country && d.country !== 'AE' ? { country: d.country } : {})) }); return { ok: true, me: profile(await getRow(env, 'Shop_Accounts', ss.id)) }; }
    let orders = []; try { orders = (await findRows(env, 'Shop_Orders', 'Email', ss.f.Email, 40)).map(r => ({ no: r.f.OrderNo || r.f.Title, status: r.f.Status, total: Number(r.f.Total) || 0, at: r.f.PlacedAt || '' })).sort((x, y) => String(y.at).localeCompare(String(x.at))); } catch (e) {}
    return { ok: true, me: profile(ss), orders };
  }
  const email = mailOf(b.email); if (!mailOk(email)) fail('Enter a valid e-mail address', 'bad_email');
  const row = (await findRows(env, 'Shop_Accounts', 'Email', email, 5))[0] || null, st = row ? row.f.Status : '';
  if (a === 'acc_signup') {
    const d = detailsOf(b), bad = [];
    if (!d.country) bad.push('country'); if (d.name.length < 2) bad.push('name'); if (!mobileIn(d.phone, d.country)) bad.push('phone'); if (!regionOk(d.emirate, d.country)) bad.push('emirate'); if (!d.area) bad.push('area'); if (!d.line) bad.push('line'); if (!b.agree) bad.push('agree');
    if (bad.length) fail('Please check: ' + bad.join(', '), 'bad_data', 400, { fields: bad });
    if (st === 'blocked') fail('This account is blocked — please contact us', 'blocked', 403);
    if (st && st !== 'otp') fail('This e-mail already has an account — sign in instead', 'exists', 409);
    if ((await findRows(env, 'Shop_Accounts', 'Phone', d.phone, 10)).some(r => r.f.Email !== email && r.f.Status !== 'otp')) fail('This mobile number is already registered with another e-mail', 'phone_used', 409);
    await sendCode(env, cfg, row, email, 'signup', await detailsHash(env, email, d), { Title: d.name, Email: email, Phone: d.phone, Emirate: d.emirate, Area: d.area, Address: JSON.stringify(Object.assign({ line: d.line, landmark: d.landmark }, d.country && d.country !== 'AE' ? { country: d.country } : {})), Lang: b.lang === 'ar' ? 'ar' : 'en', Status: 'otp' }, b.lang);
    return { ok: true, sent: true, to: mask(email), ttl: 600 };
  }
  if (a === 'acc_login') {
    if (!row || st === 'otp') fail('There is no account with this e-mail — create one', 'no_account', 404);
    if (st === 'blocked') fail('This account is blocked — please contact us', 'blocked', 403);
    if (st === 'pending') fail('Your account is waiting for approval — we will e-mail you', 'pending', 403);
    await sendCode(env, cfg, row, email, 'login', await detailsHash(env, email, null), {}, b.lang || row.f.Lang);
    return { ok: true, sent: true, to: mask(email), ttl: 600 };
  }
  if (a === 'acc_verify') {
    if (!row || !row.f.OtpHash) fail('Please ask for a new code', 'expired');
    if (!(Date.parse(row.f.OtpExp) > Date.now())) fail('The code has expired — ask for a new one', 'expired');
    const tries = Number(row.f.OtpTries) || 0; if (tries >= 5) fail('Too many wrong codes — ask for a new one', 'locked', 429);
    const signup = row.f.OtpPurpose === 'signup', d = signup ? detailsOf(b) : null;
    if (!same(await detailsHash(env, email, d), row.f.DataHash)) fail('Your details changed after the code was sent — ask for a new code', 'changed', 409);
    const code = String(b.code || '').replace(/\D/g, '').slice(0, 6);
    await updRow(env, 'Shop_Accounts', row.id, { OtpTries: tries + 1 });   /* counted first, so guesses sent at the same time still count */
    if (code.length !== 6 || !same(await hmac(env, 'otp|' + email + '|' + code + '|' + row.f.OtpExp), row.f.OtpHash)) fail('The code is not right', 'bad_code', 400, { left: Math.max(0, 4 - tries) });
    if (signup) {
      if ((await findRows(env, 'Shop_Accounts', 'Phone', d.phone, 10)).some(r => r.id !== row.id && r.f.Status !== 'otp')) fail('This mobile number is already registered with another e-mail', 'phone_used', 409);
      const ns = cfg.accAppr === 'manual' ? 'pending' : 'active';
      await updRow(env, 'Shop_Accounts', row.id, { Status: ns, VerifiedAt: now, LastLogin: ns === 'active' ? now : '', OtpHash: '', OtpTries: 0 });
      await inbox(env, { Title: email, Kind: 'account', Ref: email, Payload: JSON.stringify({ a: 'account', id: row.id, email, status: ns, name: d.name, phone: d.phone, address: { emirate: d.emirate, area: d.area, line: d.line, landmark: d.landmark }, at: now }) });
      if (ns === 'pending') return { ok: true, status: 'pending' };
    } else await updRow(env, 'Shop_Accounts', row.id, { LastLogin: now, OtpHash: '', OtpTries: 0 });
    const fresh = await getRow(env, 'Shop_Accounts', row.id);
    return { ok: true, status: 'active', s: await newSession(env, fresh), me: profile(fresh) };
  }
  fail('unknown', 'unknown');
}
/* 🛒 the owner hears about each new order at once (phone mail app), even with ORBIT closed.
   To: ORDER_ALERT_TO (comma-separated, a Cloudflare variable) or the shop mailbox itself. ORDER_ALERTS=off stops it. */
async function orderAlert(env, no, b) {
  const to = String(env.ORDER_ALERT_TO || env.SHOP_MAILBOX).split(/[,;\s]+/).filter(x => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x)).slice(0, 5); if (!to.length) return;
  const c = b.customer || {}, ad = b.address || {}, cart = (b.cart || []).slice(0, 40), n = cart.reduce((t, l) => t + (Number(l.q) || 0), 0);
  const cur = String(b.cur || '').toUpperCase().slice(0, 3), total = Number(b.total) || 0, pay = String(b.pay || '').toUpperCase().slice(0, 10);
  const subj = '🛒 New web order ' + no + (c.name ? ' · ' + String(c.name).slice(0, 60) : '') + (total ? ' · ' + (cur ? cur + ' ' : '') + total.toFixed(2) : '');
  const html = `<div style="font:14px Segoe UI,Arial,sans-serif;color:#1f2937"><h2 style="margin:0 0 8px">🛒 New order ${esc(no)}</h2>
    <p style="margin:0 0 10px">${esc(c.name || '')}${c.phone ? ' · ' + esc(c.phone) : ''}${ad.area ? ' · ' + esc(ad.area) : ''}${ad.emirate ? ' · ' + esc(ad.emirate) : ''}${ad.country && ad.country !== 'AE' ? ' · ' + esc(ad.country) : ''}</p>
    <table cellpadding="6" style="border-collapse:collapse;border:1px solid #e5e7eb">${cart.map(l => `<tr><td style="border-bottom:1px solid #f1f5f9">${esc(l.c)}</td><td style="border-bottom:1px solid #f1f5f9;text-align:right">× ${esc(l.q)}</td></tr>`).join('')}</table>
    <p style="margin:10px 0 0">${n} item(s)${pay ? ' · payment: ' + esc(pay) : ''}${total ? ' · total ' + esc(cur) + ' ' + total.toFixed(2) : ''}</p>
    <p style="color:#64748b;font-size:12px">ORBIT takes the order in automatically (Online Shop). Open ORBIT to confirm and deliver it.</p></div>`;
  await g(env, '/users/' + encodeURIComponent(env.SHOP_MAILBOX) + '/sendMail', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: { subject: subj.slice(0, 200), body: { contentType: 'HTML', content: html }, toRecipients: to.map(address => ({ emailAddress: { address } })), importance: 'high' }, saveToSentItems: false }) });
}
async function sendCode(env, cfg, row, email, purpose, dataHash, fields, lang, list) {
  list = list || 'Shop_Accounts';
  const now = Date.now(), last = row && Date.parse(row.f.OtpSentAt), day = last && now - last < 864e5;
  if (last && now - last < 60000) fail('Please wait a minute before asking for another code', 'wait', 429, { wait: Math.ceil((60000 - (now - last)) / 1000) });
  const sends = day ? Number(row.f.OtpSends) || 0 : 0; if (sends >= 8) fail('Too many codes today — please try tomorrow or contact us', 'wait', 429);
  const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, '0'), exp = new Date(now + 600000).toISOString();
  const f = Object.assign({}, fields, { OtpPurpose: purpose, OtpExp: exp, OtpHash: await hmac(env, 'otp|' + email + '|' + code + '|' + exp), OtpTries: 0, OtpSentAt: new Date(now).toISOString(), OtpSends: sends + 1, DataHash: dataHash });
  if (row) await updRow(env, list, row.id, f); else await addRow(env, list, Object.assign({ CreatedAt: new Date(now).toISOString(), SessVer: 0 }, f));
  const ar = lang === 'ar', shop = (ar && cfg.ar) || cfg.name || 'Shop', color = /^#[0-9a-f]{3,8}$/i.test(cfg.color || '') ? cfg.color : '#6d3fd9';
  const subj = ar ? `${code} رمز التحقق — ${shop}` : `${code} is your ${shop} code`;
  const why = list === 'Shop_Sellers' ? (purpose === 'signup' ? (ar ? 'لإكمال تسجيلك كبائع أدخل هذا الرمز:' : 'To finish registering as a seller, enter this code:') : (ar ? 'لتسجيل الدخول إلى صفحة البائع أدخل هذا الرمز:' : 'To sign in to your seller page, enter this code:')) : purpose === 'signup' ? (ar ? 'لإكمال إنشاء حسابك أدخل هذا الرمز:' : 'To finish creating your account, enter this code:') : (ar ? 'لتسجيل الدخول أدخل هذا الرمز:' : 'To sign in, enter this code:');
  const html = `<div dir="${ar ? 'rtl' : 'ltr'}" style="font-family:Segoe UI,Tahoma,Arial,sans-serif;max-width:480px;margin:auto;color:#1f2937"><div style="background:${color};color:#fff;padding:16px 20px;border-radius:12px 12px 0 0"><b style="font-size:17px">${esc(shop)}</b></div><div style="border:1px solid #e5e7eb;border-top:0;padding:22px;border-radius:0 0 12px 12px"><p>${why}</p><p style="font-size:32px;letter-spacing:8px;font-weight:800;margin:10px 0">${code}</p><p style="color:#6b7280;font-size:13px">${ar ? 'الرمز صالح لمدة 10 دقائق. لا تشاركه مع أي شخص. إذا لم تطلب هذا الرمز فتجاهل هذه الرسالة.' : 'The code works for 10 minutes. Never share it with anyone. If you did not ask for it, ignore this e-mail.'}</p></div></div>`;
  const r = await g(env, '/users/' + encodeURIComponent(env.SHOP_MAILBOX) + '/sendMail', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: { subject: subj, body: { contentType: 'HTML', content: html }, toRecipients: [{ emailAddress: { address: email } }] }, saveToSentItems: false }) });
  if (!r.ok) fail('The code could not be e-mailed (' + r.status + ') — check SHOP_MAILBOX and the Mail.Send permission', 'mail', 502);
}
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
async function newSession(env, row) { const p = b64u(JSON.stringify({ i: row.id, e: row.f.Email, v: Number(row.f.SessVer) || 0, x: Date.now() + 30 * 864e5 })); return p + '.' + await hmac(env, 'ses|' + p); }
async function session(env, s) {
  if (!accReady(env)) throw new Error('off'); const [p, sig] = String(s || '').split('.'); if (!p || !sig || !same(await hmac(env, 'ses|' + p), sig)) throw new Error('bad key');
  const x = JSON.parse(unb64u(p)); if (!x || !(x.x > Date.now()) || !/^\d+$/.test(String(x.i))) throw new Error('expired');
  const r = await getRow(env, 'Shop_Accounts', x.i); if (!r || r.f.Status !== 'active' || mailOf(r.f.Email) !== x.e || (Number(r.f.SessVer) || 0) !== x.v) throw new Error('not active');
  return r;
}

/* ---------- marketplace sellers ----------
   Same e-mail code protocol as customer accounts (code stored as a keyed hash bound to the e-mail, its expiry and the details;
   5 tries; 1 code a minute, 8 a day), in the list Shop_Sellers. A seller key is signed separately ("sel|"), lasts 30 days and stops
   when ORBIT rejects the seller or "sign out everywhere" is used. A seller only ever sees and changes ITS OWN rows; customer contact
   details are shown only for orders the seller ships directly, and only until they are delivered. */
const SEL_OK = ['pending', 'approved', 'suspended'];
const sellTo = (b, cc) => { const l = (Array.isArray(b.sell) ? b.sell : String(b.sell || '').split(',')).map(ccOf).filter(Boolean); return [...new Set(l.length ? l : [cc])].sort(); };
const selDetails = b => ({ country: ccOf(b.country), sell: sellTo(b, ccOf(b.country) || 'AE'), company: clean(b.company, 120), contact: clean(b.contact, 80), phone: phoneIn(b.phone, ccOf(b.country)), license: clean(b.license, 60).toUpperCase(), licenseExp: /^\d{4}-\d\d-\d\d$/.test(String(b.licenseExp || '')) ? b.licenseExp : '', trn: String(b.trn || '').replace(/\s/g, '').slice(0, 20),
  emirate: String(b.emirate || '').toUpperCase().slice(0, 4), city: clean(b.city, 60), line: clean(b.line, 200), ship: b.ship === 'warehouse' ? 'warehouse' : 'direct' });
const selHash = (env, email, d) => hmac(env, 'sdata|' + email + (d ? '|' + [d.company.toLowerCase(), d.contact.toLowerCase(), d.phone, d.license, d.licenseExp, d.trn, d.emirate, d.city.toLowerCase(), d.line.toLowerCase(), d.ship].concat(d.country && d.country !== 'AE' ? [d.country] : []).concat(d.sell.join(',') !== (d.country || 'AE') ? [d.sell.join(',')] : []).join('|') : '|login'));
const selPublic = (r, cfg) => { const f = r.f; let ad = {}, pay = null, req = null, plan = null; try { ad = JSON.parse(f.Address || '{}'); } catch (e) {} try { pay = JSON.parse(f.Payout || 'null'); } catch (e) {} try { req = JSON.parse(f.PayoutReq || 'null'); } catch (e) {} try { plan = JSON.parse(f.Plan || 'null'); } catch (e) {}
  const m = p => p ? { method: p.method, bank: p.bank || '', holder: p.holder || '', iban: p.iban ? String(p.iban).slice(0, 4) + ' •••• ' + String(p.iban).slice(-4) : '' } : null, mk = (cfg && cfg.mkt) || {};
  return { code: f.Code || '', company: f.Title || '', contact: f.Contact || '', email: f.Email || '', phone: f.Phone || '', license: f.TradeLicense || '', licenseExp: f.LicenseExpiry || '', trn: f.TRN || '', country: ad.country || 'AE', sell: Array.isArray(ad.sell) && ad.sell.length ? ad.sell : [ad.country || 'AE'], emirate: f.Emirate || '', city: f.City || '', line: ad.line || '', status: f.Status || '', why: f.Status === 'suspended' || f.Status === 'rejected' ? f.StatusWhy || '' : '',
    ship: f.ShipMode || '', plan, payout: f.PayoutOk === '1' ? m(pay) : null, payoutReq: m(req), termsVer: f.TermsVer || '', termsNeed: !!mk.tv && String(f.TermsVer || '') !== String(mk.tv), store: { slug: f.StoreSlug || '', logo: f.StoreLogo || '', about: f.StoreAbout || '', cover: f.StoreCover || '', theme: (() => { try { return JSON.parse(f.StoreTheme || '{}'); } catch (e) { return {}; } })() } }; };
const STORE_RESERVED = ['admin', 'api', 'shop', 'orbit', 'store', 'stores', 'sellers', 'seller', 'cart', 'checkout', 'account', 'help', 'support', 'login', 'new'];
async function newSelSession(env, row) { const p = b64u(JSON.stringify({ i: row.id, e: row.f.Email, v: Number(row.f.SessVer) || 0, x: Date.now() + 30 * 864e5, k: 's' })); return p + '.' + await hmac(env, 'sel|' + p); }
async function selSession(env, s) {
  if (!accReady(env)) throw new Error('off'); const [p, sig] = String(s || '').split('.'); if (!p || !sig || !same(await hmac(env, 'sel|' + p), sig)) throw new Error('bad key');
  const x = JSON.parse(unb64u(p)); if (!x || x.k !== 's' || !(x.x > Date.now()) || !/^\d+$/.test(String(x.i))) throw new Error('expired');
  const r = await getRow(env, 'Shop_Sellers', x.i); if (!r || !SEL_OK.includes(r.f.Status) || mailOf(r.f.Email) !== x.e || (Number(r.f.SessVer) || 0) !== x.v) throw new Error('not active');
  return r;
}
const SO_SELLER = { direct: { new: ['accepted', 'cancelled'], accepted: ['shipped', 'cancelled'], shipped: ['delivered'] }, warehouse: { new: ['accepted', 'cancelled'], accepted: ['shipped', 'cancelled'] } };
const IBAN_OK = iban => { const s = String(iban || '').replace(/\s/g, '').toUpperCase(); if (!/^AE\d{21}$/.test(s)) return false; const t = (s.slice(4) + s.slice(0, 4)).replace(/[A-Z]/g, c => String(c.charCodeAt(0) - 55)); let m = 0; for (const ch of t) m = (m * 10 + Number(ch)) % 97; return m === 1; };
async function seller(env, a, b) {
  if (!accReady(env)) fail('Seller sign-in is not set up on the gateway yet', 'off', 503);
  const cfg = await shopCfg(env), mk = cfg.mkt || {}; if (!mk.on) fail('The marketplace is not open for sellers yet', 'off', 403);
  const now = new Date().toISOString();
  if (!['sel_signup', 'sel_login', 'sel_verify'].includes(a)) {
    const ss = await selSession(env, b.s).catch(() => fail('Please sign in again', 'session', 401)), f = ss.f, code = f.Code || '', ok = f.Status === 'approved';
    const need = () => { if (!ok) fail(f.Status === 'pending' ? 'Your seller account is waiting for approval' : 'Your seller account is suspended', f.Status, 403); if (mk.tv && String(f.TermsVer || '') !== String(mk.tv)) fail('Please accept the updated seller terms first', 'terms', 409); };
    if (a === 'sel_out') { await updRow(env, 'Shop_Sellers', ss.id, { SessVer: (Number(f.SessVer) || 0) + 1 }); return { ok: true }; }
    if (a === 'sel_me') return { ok: true, me: selPublic(ss, cfg), mkt: { terms: mk.terms || '', tv: mk.tv || '', pay: mk.pay || ['bank'], cats: (mk.cats || []).slice(0, 200) } };
    if (a === 'sel_terms') { if (String(b.ver || '') !== String(mk.tv || '')) fail('These are not the current terms — reload the page', 'terms_old', 409); await updRow(env, 'Shop_Sellers', ss.id, { TermsVer: String(mk.tv), TermsAt: now }); return { ok: true }; }
    if (a === 'sel_payout') { const m = String(b.method || ''), allowed = mk.pay || ['bank'], p = { method: m, bank: clean(b.bank, 80), holder: clean(b.holder, 120), iban: String(b.iban || '').replace(/\s/g, '').toUpperCase().slice(0, 34), at: now };
      if (!allowed.includes(m)) fail('This payout method is not offered', 'bad_data'); if (m === 'bank' && (!IBAN_OK(p.iban) || p.bank.length < 2 || p.holder.length < 2)) fail('Enter a valid UAE IBAN, the bank and the account holder', 'bad_data'); if (m !== 'bank') p.iban = '';
      await updRow(env, 'Shop_Sellers', ss.id, { PayoutReq: JSON.stringify(p) }); return { ok: true, me: selPublic(await getRow(env, 'Shop_Sellers', ss.id), cfg) }; }
    if (a === 'sel_store') {   /* the seller's own page on the shop: #/store/<slug> */
      const slug = String(b.slug || '').trim().toLowerCase(), about = String(b.about || '').slice(0, 1500).replace(/[<>]/g, '').trim(), up = {};
      if (!/^[a-z0-9](?:[a-z0-9-]{1,38})[a-z0-9]$/.test(slug) || /--/.test(slug)) fail('The page address must be 3–40 letters, numbers or dashes', 'bad_data', 400, { fields: ['slug'] });
      if (STORE_RESERVED.includes(slug)) fail('This page address is reserved — choose another', 'bad_data', 400, { fields: ['slug'] });
      if (slug !== String(f.StoreSlug || '')) { const same = (await findRows(env, 'Shop_Sellers', 'StoreSlug', slug, 5)).filter(x => String(x.id) !== String(ss.id)); if (same.length) fail('Another seller already uses this page address', 'taken', 409, { fields: ['slug'] }); }
      up.StoreSlug = slug; up.StoreAbout = about;
      /* the look of the page: layout, colour, one-line tagline, cover picture */
      const lay = ['showcase', 'boutique', 'market', 'spotlight'].includes(b.lay) ? b.lay : 'showcase', color = /^#[0-9a-f]{6}$/i.test(String(b.color || '')) ? String(b.color) : '', tag = String(b.tag || '').replace(/[<>]/g, '').trim().slice(0, 90);
      up.StoreTheme = JSON.stringify({ lay, color, tag });
      if (b.dropCover) up.StoreCover = '';
      if (b.cover && b.cover.data) { const type = String(b.cover.type || ''), data = String(b.cover.data || ''); if (!/^image\/(jpeg|png|webp)$/.test(type) || data.length > 4.2e6) fail('The cover picture must be JPG, PNG or WebP up to 3 MB', 'bad_data', 400, { fields: ['cover'] });
        const name = 's-' + (code ? code.toLowerCase() : 'id' + ss.id) + '-cover-' + rid(8) + (type === 'image/png' ? '.png' : type === 'image/webp' ? '.webp' : '.jpg'); await put(env, 'img/' + name, b64bytes(data), type); up.StoreCover = name; }
      if (b.dropLogo) up.StoreLogo = '';
      if (b.logo && b.logo.data) { const type = String(b.logo.type || ''), data = String(b.logo.data || ''); if (!/^image\/(jpeg|png|webp)$/.test(type) || data.length > 2.8e6) fail('The logo must be JPG, PNG or WebP up to 2 MB', 'bad_data', 400, { fields: ['logo'] });
        const name = 's-' + (code ? code.toLowerCase() : 'id' + ss.id) + '-logo-' + rid(8) + (type === 'image/png' ? '.png' : type === 'image/webp' ? '.webp' : '.jpg'); await put(env, 'img/' + name, b64bytes(data), type); up.StoreLogo = name; }
      await updRow(env, 'Shop_Sellers', ss.id, up); return { ok: true, me: selPublic(await getRow(env, 'Shop_Sellers', ss.id), cfg) }; }
    if (!code) { if (a === 'sel_product' || a === 'sel_order') need(); return { ok: true, list: [] }; }   /* a seller gets its code when ORBIT approves it */
    if (a === 'sel_products') { const rows = await findRows(env, 'Shop_SellerProducts', 'SellerCode', code, 300);
      return { ok: true, list: rows.map(r => { let im = []; try { im = JSON.parse(r.f.Images || '[]'); } catch (e) {} return { id: r.id, name: r.f.Title || '', nameAr: r.f.NameAr || '', sku: r.f.Sku || '', category: r.f.Category || '', brand: r.f.Brand || '', price: Number(r.f.Price) || 0, wasPrice: Number(r.f.WasPrice) || 0, ...(c => ({ prices: c.p || {}, was: c.w || {} }))((() => { try { return JSON.parse(r.f.CountryPrices || '{}') || {}; } catch (e) { return {}; } })()), available: r.f.Available !== '0', leadDays: Number(r.f.LeadDays) || 0, minQty: Number(r.f.MinQty) || 0, maxQty: Number(r.f.MaxQty) || 0, uom: r.f.Uom || '', descEn: r.f.DescEn || '', descAr: r.f.DescAr || '', images: im, status: r.f.Status || 'pending', reason: r.f.Reason || '', code: r.f.ItemCode || '' }; }) }; }
    if (a === 'sel_product') { need();
      const d = { name: clean(b.name, 120), nameAr: clean(b.nameAr, 120), sku: clean(b.sku, 40), category: clean(b.category, 40), brand: clean(b.brand, 60), price: Math.round(Number(b.price) * 100) / 100, wasPrice: Math.round((Number(b.wasPrice) || 0) * 100) / 100, available: b.available === false ? '0' : '1',
        leadDays: Math.max(0, Math.min(60, Math.round(Number(b.leadDays) || 0))), minQty: Math.max(0, Math.round(Number(b.minQty) || 0)), maxQty: Math.max(0, Math.round(Number(b.maxQty) || 0)), uom: clean(b.uom, 12) || 'pcs', descEn: String(b.descEn || '').slice(0, 4000).replace(/[<>]/g, ''), descAr: String(b.descAr || '').slice(0, 4000).replace(/[<>]/g, '') };
      /* prices in the other countries the seller sells to (their own currency) */
      let sad = {}; try { sad = JSON.parse(ss.f.Address || '{}'); } catch (e) {} const sell = Array.isArray(sad.sell) && sad.sell.length ? sad.sell : [sad.country || 'AE'], cp = { p: {}, w: {} }, badC = [];
      for (const c of sell) { const v = Math.round((Number((b.prices || {})[c]) || 0) * 100) / 100, w = Math.round((Number((b.was || {})[c]) || 0) * 100) / 100; if (v > 0 && v < 1e9) { cp.p[c] = v; if (w > v) cp.w[c] = w; else if (w) badC.push('was_' + c); } }
      const cpJson = Object.keys(cp.p).length ? JSON.stringify(Object.assign(cp, { o: sell })) : (sell.length === 1 && sell[0] === 'AE' ? '' : JSON.stringify({ p: {}, w: {}, o: sell }));
      const bad = badC.slice(); if (d.name.length < 3) bad.push('name'); if (!(d.price > 0 && d.price < 1e6) && !Object.keys(cp.p).length) bad.push('price'); if (d.price < 0) d.price = 0; if (d.wasPrice && d.price && d.wasPrice <= d.price) bad.push('wasPrice'); if (!d.category) bad.push('category'); if (bad.length) fail('Please check: ' + bad.join(', '), 'bad_data', 400, { fields: bad });
      let old = null; if (b.id) { old = await getRow(env, 'Shop_SellerProducts', String(b.id).replace(/\D/g, '')); if (!old || old.f.SellerCode !== code) fail('Not your product', 'not_found', 404); }
      let keep = []; try { keep = old ? JSON.parse(old.f.Images || '[]') : []; } catch (e) {} keep = keep.filter(x => (b.keep || []).includes(x.f));
      const add = Array.isArray(b.photos) ? b.photos.slice(0, 6) : [];
      if (keep.length + add.length < 1) fail('Add at least one photo', 'bad_data', 400, { fields: ['photos'] }); if (keep.length + add.length > 6) fail('At most 6 photos', 'bad_data');
      for (const ph of add) { const type = String(ph.type || ''), data = String(ph.data || ''); if (!/^image\/(jpeg|png|webp)$/.test(type) || !data || data.length > 2.8e6) fail('Photos must be JPG, PNG or WebP up to 2 MB', 'bad_data');
        const name = 's-' + code.toLowerCase() + '-' + rid(10) + (type === 'image/png' ? '.png' : type === 'image/webp' ? '.webp' : '.jpg'); await put(env, 'img/' + name, b64bytes(data), type); keep.push({ f: name }); }
      const fields = { Title: d.name, NameAr: d.nameAr, Sku: d.sku, Category: d.category, Brand: d.brand, Price: d.price, WasPrice: d.wasPrice, Available: d.available, LeadDays: d.leadDays, MinQty: d.minQty, MaxQty: d.maxQty, Uom: d.uom, DescEn: d.descEn, DescAr: d.descAr, Images: JSON.stringify(keep), Status: 'pending', Reason: '', SubmittedAt: now };
      if (cpJson || (old && old.f.CountryPrices)) fields.CountryPrices = cpJson;
      /* availability alone (in stock / not now) goes live without a new review */
      if (old && old.f.Status === 'approved' && ['Title', 'NameAr', 'Sku', 'Category', 'Brand', 'Price', 'WasPrice', 'LeadDays', 'MinQty', 'MaxQty', 'Uom', 'DescEn', 'DescAr', 'CountryPrices'].every(k => String(old.f[k] == null ? '' : old.f[k]) === String(fields[k] == null ? '' : fields[k])) && JSON.stringify(keep) === (old.f.Images || '[]')) { await updRow(env, 'Shop_SellerProducts', old.id, { Available: d.available }); return { ok: true, id: old.id, status: 'approved' }; }
      const colErr = e => { if (/CountryPrices|not recognized|does not exist/i.test(String(e && e.message))) fail('The shop is still being set up for selling in more countries — please try again later', 'setup', 503); throw e; };
      if (old) { await updRow(env, 'Shop_SellerProducts', old.id, Object.assign(fields, { Version: (Number(old.f.Version) || 1) + 1 })).catch(colErr); return { ok: true, id: old.id, status: 'pending' }; }
      const id = await addRow(env, 'Shop_SellerProducts', Object.assign(fields, { SellerCode: code, SellerId: String(ss.id), Version: 1 })).catch(colErr); return { ok: true, id, status: 'pending' }; }
    if (a === 'sel_orders') { const rows = await findRows(env, 'Shop_SellerOrders', 'SellerCode', code, 200);
      return { ok: true, list: rows.map(r => { const g = r.f, open = g.ShipMode === 'direct' && ['new', 'accepted', 'shipped'].includes(g.Status); let ad = {}, ln = []; try { ad = JSON.parse(g.Address || '{}'); } catch (e) {} try { ln = JSON.parse(g.LinesJson || '[]'); } catch (e) {}
        return { id: r.id, no: g.OrderNo || '', status: g.Status || 'new', ship: g.ShipMode || 'direct', tracking: g.Tracking || '', placedAt: g.PlacedAt || '', shippedAt: g.ShippedAt || '', deliveredAt: g.DeliveredAt || '', statement: g.StatementNo || '', net: Number(g.Net) || 0, vat: Number(g.Vat) || 0, gross: Number(g.Gross) || 0,
          lines: ln.map(l => ({ code: l.code, description: l.description, qty: l.qty, uom: l.uom, gross: l.gross })), to: open ? { name: g.Customer || '', phone: g.Phone || '', emirate: g.Emirate || '', area: g.Area || '', line: ad.line || '', building: ad.building || '', landmark: ad.landmark || '' } : { emirate: g.Emirate || '', area: g.Area || '' } }; }).sort((x, y) => String(y.placedAt).localeCompare(String(x.placedAt))) }; }
    if (a === 'sel_order') { need(); const r = await getRow(env, 'Shop_SellerOrders', String(b.id || '').replace(/\D/g, '')); if (!r || r.f.SellerCode !== code) fail('Not your order', 'not_found', 404);
      const to = String(b.to || ''), from = r.f.Status || 'new', mode = r.f.ShipMode === 'warehouse' ? 'warehouse' : 'direct'; if (!((SO_SELLER[mode][from] || []).includes(to))) fail('This step is not possible now', 'bad_step', 409);
      let tl = []; try { tl = JSON.parse(r.f.Timeline || '[]'); } catch (e) {} tl.push({ at: now, s: to, t: 'Seller: ' + to + (b.tracking ? ' · ' + clean(b.tracking, 80) : '') + (b.note ? ' · ' + clean(b.note, 160) : '') });
      const upd = { Status: to, Timeline: JSON.stringify(tl.slice(-40)) }; if (to === 'accepted') upd.AcceptedAt = now; if (to === 'shipped') { upd.ShippedAt = now; upd.Tracking = clean(b.tracking, 80); } if (to === 'delivered') upd.DeliveredAt = now;
      await updRow(env, 'Shop_SellerOrders', r.id, upd); await inbox(env, { Title: r.f.OrderNo, Kind: 'seller', Ref: r.f.OrderNo, Payload: JSON.stringify({ a: 'seller', id: r.id, no: r.f.OrderNo, seller: code, to, at: now }) }); return { ok: true, status: to }; }
    if (a === 'sel_statements') { const rows = await findRows(env, 'Shop_SellerStatements', 'SellerCode', code, 120);
      return { ok: true, list: rows.filter(r => ['approved', 'paid'].includes(r.f.Status)).map(r => { let ln = []; try { ln = JSON.parse(r.f.LinesJson || '[]'); } catch (e) {} return { no: r.f.StatementNo || '', from: r.f.PeriodFrom || '', to: r.f.PeriodTo || '', status: r.f.Status, goods: Number(r.f.Goods) || 0, goodsVat: Number(r.f.GoodsVat) || 0, fees: Number(r.f.Fees) || 0, feeVat: Number(r.f.FeeVat) || 0, net: Number(r.f.NetPay) || 0, paidAt: r.f.PaidAt || '', payRef: r.f.PayRef || '', lines: ln }; }).sort((x, y) => String(y.to).localeCompare(String(x.to))) }; }
    fail('unknown', 'unknown');
  }
  const email = mailOf(b.email); if (!mailOk(email)) fail('Enter a valid e-mail address', 'bad_email');
  const row = (await findRows(env, 'Shop_Sellers', 'Email', email, 5))[0] || null, st = row ? row.f.Status : '';
  if (a === 'sel_signup') { const d = selDetails(b), bad = [];
    if (!d.country) bad.push('country'); if (d.company.length < 2) bad.push('company'); if (d.contact.length < 2) bad.push('contact'); if (!mobileIn(d.phone, d.country)) bad.push('phone'); if (d.license.length < 3) bad.push('license'); if (d.licenseExp && d.licenseExp <= now.slice(0, 10)) bad.push('licenseExp');
    if (d.trn && (d.country === 'AE' ? !/^100\d{12}$/.test(d.trn) : !/^[A-Z0-9-]{5,20}$/i.test(d.trn))) bad.push('trn'); if (!regionOk(d.emirate, d.country)) bad.push('emirate'); if (!d.sell.length) bad.push('sell'); if (!b.agree || String(b.termsVer || '') !== String(mk.tv || '')) bad.push('agree');
    if (bad.length) fail('Please check: ' + bad.join(', '), 'bad_data', 400, { fields: bad });
    if (st === 'rejected') fail('This seller registration was not accepted — please contact us', 'blocked', 403); if (st && st !== 'otp') fail('This e-mail is already registered — sign in instead', 'exists', 409);
    await sendCode(env, cfg, row, email, 'signup', await selHash(env, email, d), { Title: d.company, Email: email, Phone: d.phone, Contact: d.contact, TradeLicense: d.license, LicenseExpiry: d.licenseExp, TRN: d.trn, Emirate: d.emirate, City: d.city, Address: JSON.stringify({ line: d.line, country: d.country, sell: d.sell }), ShipMode: d.ship, Lang: b.lang === 'ar' ? 'ar' : 'en', Status: 'otp' }, b.lang, 'Shop_Sellers');
    return { ok: true, sent: true, to: mask(email), ttl: 600 }; }
  if (a === 'sel_login') { if (!row || st === 'otp') fail('There is no seller registration with this e-mail', 'no_account', 404); if (!SEL_OK.includes(st)) fail('This seller account is closed — please contact us', 'blocked', 403);
    await sendCode(env, cfg, row, email, 'login', await selHash(env, email, null), {}, b.lang || row.f.Lang, 'Shop_Sellers'); return { ok: true, sent: true, to: mask(email), ttl: 600 }; }
  if (a === 'sel_verify') {
    if (!row || !row.f.OtpHash) fail('Please ask for a new code', 'expired'); if (!(Date.parse(row.f.OtpExp) > Date.now())) fail('The code has expired — ask for a new one', 'expired');
    const tries = Number(row.f.OtpTries) || 0; if (tries >= 5) fail('Too many wrong codes — ask for a new one', 'locked', 429);
    const signup = row.f.OtpPurpose === 'signup', d = signup ? selDetails(b) : null; if (!same(await selHash(env, email, d), row.f.DataHash)) fail('Your details changed after the code was sent — ask for a new code', 'changed', 409);
    const code = String(b.code || '').replace(/\D/g, '').slice(0, 6); await updRow(env, 'Shop_Sellers', row.id, { OtpTries: tries + 1 });
    if (code.length !== 6 || !same(await hmac(env, 'otp|' + email + '|' + code + '|' + row.f.OtpExp), row.f.OtpHash)) fail('The code is not right', 'bad_code', 400, { left: Math.max(0, 4 - tries) });
    if (signup) { await updRow(env, 'Shop_Sellers', row.id, { Status: 'pending', VerifiedAt: now, LastLogin: now, OtpHash: '', OtpTries: 0, TermsVer: String(mk.tv || ''), TermsAt: now });
      await inbox(env, { Title: email, Kind: 'seller', Ref: email, Payload: JSON.stringify({ a: 'seller_signup', id: row.id, email, company: d.company, at: now }) }); }
    else { if (!SEL_OK.includes(st)) fail('This seller account is closed', 'blocked', 403); await updRow(env, 'Shop_Sellers', row.id, { LastLogin: now, OtpHash: '', OtpTries: 0 }); }
    const fresh = await getRow(env, 'Shop_Sellers', row.id); return { ok: true, status: fresh.f.Status, s: await newSelSession(env, fresh), me: selPublic(fresh, cfg) };
  }
  fail('unknown', 'unknown');
}

/* ---------- card payments (keys only here, never on the website) ---------- */
async function cardPay(env, b, amt) {
  const p = env.CARD_PROVIDER, fils = Math.round(amt * 100), cur = String(b.currency || 'AED').toUpperCase();
  const ok = String(b.ok || ''), cancel = String(b.cancel || ''); if (!ownUrl(env, ok) || !ownUrl(env, cancel)) throw pub('bad return address');
  if (!/^[A-Z]{3}$/.test(cur)) throw pub('bad currency'); if (b.email && !mailOk(mailOf(b.email))) b.email = '';
  if (p === 'stripe') {
    const f = new URLSearchParams({ mode: 'payment', success_url: ok, cancel_url: cancel, client_reference_id: b.no, 'line_items[0][quantity]': '1', 'line_items[0][price_data][currency]': cur.toLowerCase(), 'line_items[0][price_data][unit_amount]': String(fils), 'line_items[0][price_data][product_data][name]': 'Order ' + b.no });
    if (b.email) f.set('customer_email', b.email);
    const r = await fetch('https://api.stripe.com/v1/checkout/sessions', { method: 'POST', headers: { Authorization: 'Bearer ' + env.STRIPE_SECRET, 'Content-Type': 'application/x-www-form-urlencoded' }, body: f }), j = await r.json();
    if (!r.ok) throw new Error('Stripe: ' + ((j.error || {}).message || r.status)); return { url: j.url, ref: j.id };
  }
  if (p === 'ngenius') {
    const host = env.NGENIUS_HOST || 'api-gateway.ngenius-payments.com', t = await ngToken(env, host);
    const r = await fetch(`https://${host}/transactions/outlets/${env.NGENIUS_OUTLET}/orders`, { method: 'POST', headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/vnd.ni-payment.v2+json', Accept: 'application/vnd.ni-payment.v2+json' },
      body: JSON.stringify({ action: 'PURCHASE', amount: { currencyCode: cur, value: fils }, merchantOrderReference: b.no, emailAddress: b.email || undefined, merchantAttributes: { redirectUrl: ok, cancelUrl: cancel } }) }), j = await r.json();
    if (!r.ok) throw new Error('N-Genius: ' + (j.message || r.status)); return { url: j._links && j._links.payment && j._links.payment.href, ref: j.reference };
  }
  if (p === 'telr') {
    const r = await fetch('https://secure.telr.com/gateway/order.json', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ method: 'create', store: Number(env.TELR_STORE), authkey: env.TELR_KEY, framed: 0,
      order: { cartid: b.no + '-' + Date.now().toString(36), test: env.TELR_TEST === '1' ? '1' : '0', amount: amt.toFixed(2), currency: cur, description: 'Order ' + b.no }, return: { authorised: ok, declined: cancel, cancelled: cancel }, customer: b.email ? { email: b.email } : undefined }) }), j = await r.json();
    if (!r.ok || !j.order) throw new Error('Telr: ' + ((j.error || {}).message || r.status)); return { url: j.order.url, ref: j.order.ref };
  }
  throw pub('Card payment is not set up (CARD_PROVIDER)');
}
/* paid only when the payment belongs to THIS order — a paid reference of another order cannot be reused */
async function cardCheck(env, ref, no) {
  const r = await cardCheck0(env, ref); if (r.paid && no && r.order !== no) return { paid: false, amount: 0, state: 'this payment belongs to another order' }; delete r.order; return r;
}
async function cardCheck0(env, ref) {
  const p = env.CARD_PROVIDER;
  if (p === 'stripe') { const r = await fetch('https://api.stripe.com/v1/checkout/sessions/' + encodeURIComponent(ref), { headers: { Authorization: 'Bearer ' + env.STRIPE_SECRET } }), j = await r.json(); if (!r.ok) return { paid: false, state: 'unknown' }; return { paid: j.payment_status === 'paid', amount: (j.amount_total || 0) / 100, state: j.payment_status, order: j.client_reference_id || '' }; }
  if (p === 'ngenius') { const host = env.NGENIUS_HOST || 'api-gateway.ngenius-payments.com', t = await ngToken(env, host), r = await fetch(`https://${host}/transactions/outlets/${env.NGENIUS_OUTLET}/orders/${encodeURIComponent(ref)}`, { headers: { Authorization: 'Bearer ' + t, Accept: 'application/vnd.ni-payment.v2+json' } }), j = await r.json();
    const pay = ((j._embedded || {}).payment || [])[0] || {}, st = pay.state || ''; return { paid: ['PURCHASED', 'CAPTURED'].includes(st), amount: ((j.amount || {}).value || 0) / 100, state: st, order: j.merchantOrderReference || '' }; }
  if (p === 'telr') { const r = await fetch('https://secure.telr.com/gateway/order.json', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ method: 'check', store: Number(env.TELR_STORE), authkey: env.TELR_KEY, order: { ref } }) }), j = await r.json();
    const o = j.order || {}, code = String(((o.status || {}).code) || ''); return { paid: code === '3', amount: Number(o.amount || 0), state: (o.status || {}).text || code, order: String(o.cartid || '').replace(/-[a-z0-9]+$/, '') }; }
  return { paid: false, state: 'card not set up' };
}
async function ngToken(env, host) {
  const r = await fetch(`https://${host}/identity/auth/access-token`, { method: 'POST', headers: { Authorization: 'Basic ' + env.NGENIUS_API_KEY, 'Content-Type': 'application/vnd.ni-identity.v1+json', Accept: 'application/vnd.ni-identity.v1+json' } }), j = await r.json();
  if (!r.ok) throw new Error('N-Genius sign-in failed'); return j.access_token;
}

/* =====================================================================================================================
   ORBIT API v1 — other systems read ORBIT data and send data in; ORBIT sends events, records and files out.
   Same gateway, path /api/v1/… (the shop messages above are untouched). Lists (made by ORBIT → API Portal → Set up):
     Api_Clients (keys: only a SHA-256 hash is stored) · Api_Inbox (writes waiting for ORBIT) · Api_Log (every call)
     Api_Events (what happened in ORBIT) · Api_Subscriptions (webhooks / connector flows) · Api_Connectors · Api_Exports
   Reading is direct from SharePoint, 24 hours a day. Writing is QUEUED: the request is checked here and kept in
   Api_Inbox; ORBIT applies it with its own rules (numbering, credit / stock checks, VAT, approvals) — 202 + a request id.
   Outbound work runs every minute from a Cloudflare Cron Trigger (Settings → Triggers → Cron: * * * * *):
   webhooks and connector flows (signed, retried), and scheduled exports (SharePoint folder, e-mail or a URL).
   Optional settings: API_MAILBOX (sends export e-mails; default SHOP_MAILBOX) · CONN_… secrets (passwords / keys of the
   other systems' APIs — a connector names its secret; only names starting with CONN_ can be used).
   ===================================================================================================================== */
const API = { v: '1', base: '/api/v1' };
const RES = {
  customers:         { l: 'EInv_Customers', g: 'sales', key: 'id', t: 'name', w: 'cu', d: 'Customers — name, TRN, address, e-mail' },
  customer_accounts: { l: 'Sal_Accounts', g: 'sales', key: 'customerId', d: 'Sales terms per customer — price list, credit limit, salesperson' },
  leads:             { l: 'Sal_Leads', g: 'sales', key: 'leadNo', w: 'cu', d: 'Sales leads (CRM)' },
  quotations:        { l: 'Sal_Quotes', g: 'sales', key: 'qtNo', d: 'Quotations with lines' },
  sales_orders:      { l: 'Sal_Orders', g: 'sales', key: 'soNo', w: 'c', d: 'Sales orders with lines, status, invoices' },
  deliveries:        { l: 'Sal_Deliveries', g: 'sales', key: 'dnNo', d: 'Delivery notes' },
  shop_orders:       { l: 'Shop_Orders', g: 'sales', key: 'orderNo', d: 'Online shop orders', hide: ['TrackId'] },
  price_lists:       { l: 'Sal_PriceLists', g: 'sales', key: 'id', t: 'name', d: 'Price lists' },
  items:             { l: 'Inv_Items', g: 'stock', key: 'code', t: 'name', w: 'cu', d: 'Items — code, name, unit, VAT, prices' },
  warehouses:        { l: 'Inv_Warehouses', g: 'stock', key: 'code', t: 'name', d: 'Warehouses' },
  stock_documents:   { l: 'Inv_Docs', g: 'stock', key: 'docNo', d: 'Stock documents (receipts, issues, transfers, counts)' },
  stock_moves:       { l: 'Inv_Moves', g: 'stock', key: 'id', d: 'Posted stock movements' },
  suppliers:         { l: 'Fin_Suppliers', g: 'purchasing', key: 'id', t: 'name', w: 'cu', d: 'Suppliers' },
  purchase_requests: { l: 'Pur_Requests', g: 'purchasing', key: 'reqNo', d: 'Purchase requests' },
  purchase_orders:   { l: 'Pur_Orders', g: 'purchasing', key: 'poNo', w: 'c', d: 'Purchase orders with lines' },
  goods_receipts:    { l: 'Pur_Receipts', g: 'purchasing', key: 'grnNo', d: 'Goods received notes' },
  accounts:          { l: 'Fin_Accounts', g: 'finance', key: 'code', t: 'name', d: 'Chart of accounts' },
  journals:          { l: 'Fin_Journal', g: 'finance', key: 'entryNo', w: 'c', d: 'Journal entries with lines' },
  journal_lines:     { l: 'Fin_JournalLines', g: 'finance', key: 'id', d: 'Posted journal lines (general ledger)' },
  supplier_bills:    { l: 'Fin_Bills', g: 'finance', key: 'billNo', w: 'c', d: 'Purchase bills' },
  payments:          { l: 'Fin_Payments', g: 'finance', key: 'payNo', d: 'Receipts and payments' },
  einvoices:         { l: 'EInv_Documents', g: 'finance', key: 'docNumber', hide: ['Xml', 'Errors'], d: 'E-invoices and credit notes' },
  einvoice_products: { l: 'EInv_Products', g: 'finance', key: 'id', t: 'name', d: 'E-invoicing products and services' }
};
const GROUPS = ['sales', 'stock', 'purchasing', 'finance'];
const SYSF = new Set(['ContentType', '_UIVersionString', 'Attachments', 'Edit', 'LinkTitleNoMenu', 'LinkTitle', 'ItemChildCount', 'FolderChildCount', 'AppAuthorLookupId', 'AppEditorLookupId', 'AuthorLookupId', 'EditorLookupId', 'Created', 'Modified', 'Title', 'ClaimedBy', 'ClaimedAt', 'id']);
const lcf = k => k.charAt(0).toLowerCase() + k.slice(1), ucf = k => k.charAt(0).toUpperCase() + k.slice(1);
function toApi(r, x) {
  const f = x.fields || {}, o = { id: Number(x.id) }; if (f.Title !== undefined) o[r.t || 'title'] = f.Title;
  for (const k in f) { if (SYSF.has(k) || k[0] === '_' || k[0] === '@' || (r.hide || []).includes(k)) continue;
    let v = f[k]; const n = /Json$/.test(k) && k !== 'Json' ? lcf(k.slice(0, -4)) : lcf(k);
    if (typeof v === 'string' && /^\s*[[{]/.test(v)) { try { v = JSON.parse(v); } catch (e) {} } o[n] = v; }
  o.createdAt = f.Created || x.createdDateTime || ''; o.updatedAt = f.Modified || x.lastModifiedDateTime || ''; return o;
}
const colOf = (r, n) => n === (r.t || 'title') ? 'Title' : n === 'updatedAt' ? 'Modified' : n === 'createdAt' ? 'Created' : ucf(n);
class ApiErr extends Error { constructor(st, code, msg, extra) { super(msg); this.st = st; this.code = code; this.extra = extra; } }
const aerr = (st, code, msg, extra) => { throw new ApiErr(st, code, msg, extra); };
async function sha256hex(s) { return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))); }
const rid = n => { const a = crypto.getRandomValues(new Uint8Array(n || 12)); return [...a].map(x => 'abcdefghijkmnpqrstuvwxyz23456789'[x % 32]).join(''); };
const APIROOT = 'OrbitApi';
async function apiFile(env, path) { const r = await g(env, `/sites/${await site(env)}/drive/root:/${enc(APIROOT + '/' + path)}:/content`); if (r.status === 404) return null; if (!r.ok) throw new Error('SharePoint file ' + r.status); return r; }
async function apiPut(env, path, body, type) { const r = await g(env, `/sites/${await site(env)}/drive/root:/${enc(APIROOT + '/' + path)}:/content`, { method: 'PUT', headers: { 'Content-Type': type || 'application/json' }, body }); if (!r.ok) throw new Error('Saving ' + path + ' failed (' + r.status + ')'); return r.json().catch(() => ({})); }

/* ---------- reading (direct from the SharePoint lists) ---------- */
async function readList(env, r, q) {
  const { s, l } = await listId(env, r.l), top = Math.min(500, Math.max(1, parseInt(q.limit, 10) || 100)), F = [];
  if (q.cursor) { let p = ''; try { p = unb64u(q.cursor); } catch (e) {} if (!p.startsWith(`/sites/${s}/lists/${l}/items?`) || /[#\s]|\$select|\.\./i.test(p)) aerr(400, 'bad_cursor', 'The cursor does not belong to this resource');
    return pageOf(env, r, p); }
  if (q.updated_since) { const d = new Date(q.updated_since); if (isNaN(d)) aerr(400, 'bad_filter', 'updated_since must be a date / time (ISO 8601)'); F.push(`fields/Modified ge '${d.toISOString()}'`); }
  const fl = Object.keys(q).filter(k => !['limit', 'cursor', 'updated_since', 'fields'].includes(k));
  if (fl.length > 3) aerr(400, 'bad_filter', 'Use up to 3 field filters');
  fl.forEach(k => { if (!/^[a-zA-Z][a-zA-Z0-9]{0,40}$/.test(k) || (r.hide || []).includes(colOf(r, k)) || SYSF.has(colOf(r, k)) && !['Title', 'Created', 'Modified'].includes(colOf(r, k))) aerr(400, 'bad_filter', 'Unknown filter ' + k); const v = String(q[k]).slice(0, 200).replace(/'/g, "''"); F.push(`fields/${colOf(r, k)} eq '${v}'`); });
  const p = `/sites/${s}/lists/${l}/items?$expand=fields&$top=${top}` + (F.length ? '&$filter=' + encodeURIComponent(F.join(' and ')) : '') + '&$orderby=' + encodeURIComponent('fields/Modified desc');
  return pageOf(env, r, p, q.fields);
}
async function pageOf(env, r, p, fields) {
  let res = await g(env, p, { headers: { Prefer: 'HonorNonIndexedQueriesWarningMayFailRandomly' } });
  if (res.status === 400 && /orderby/.test(p)) res = await g(env, p.replace(/&\$orderby=[^&]*/, ''), { headers: { Prefer: 'HonorNonIndexedQueriesWarningMayFailRandomly' } });
  if (res.status === 400) { let m = ''; try { m = (await res.json()).error.message; } catch (e) {} aerr(400, 'bad_filter', 'SharePoint refused the filter — check the field names' + (m ? ' (' + m.slice(0, 160) + ')' : '')); }
  if (!res.ok) aerr(502, 'sharepoint', 'Reading SharePoint failed (' + res.status + ')');
  const j = await res.json(), pick = fields ? String(fields).split(',').map(x => x.trim()).filter(Boolean) : null;
  let data = (j.value || []).map(x => toApi(r, x)); if (pick) data = data.map(o => { const z = { id: o.id }; pick.forEach(k => { if (k in o) z[k] = o[k]; }); return z; });
  const nl = j['@odata.nextLink'] ? j['@odata.nextLink'].replace(/^https:\/\/graph\.microsoft\.com\/v1\.0/, '') : '';
  return { data, count: data.length, next: nl ? b64u(nl) : null };
}
async function readOne(env, r, key) {   /* by the resource's key (code, number…) first, then by the SharePoint id */
  if (r.key !== 'id') { const rows = await findRows(env, r.l, colOf(r, r.key), key, 2); if (rows[0]) return toApi(r, { id: rows[0].id, fields: rows[0].f }); }
  if (!/^\d+$/.test(key)) return null; const x = await getRow(env, r.l, key); return x ? toApi(r, { id: x.id, fields: x.f }) : null;
}
async function readAll(env, r, q, max) { let out = [], pg = await readList(env, r, Object.assign({}, q, { limit: 500 })); out = out.concat(pg.data);
  while (pg.next && out.length < (max || 5000)) { pg = await readList(env, r, { cursor: pg.next }); out = out.concat(pg.data); } return out; }

/* ---------- API keys ---------- */
const CLIENTS = new Map();
async function apiClient(env, req) {
  const h = req.headers.get('authorization') || '', k = ((/^Bearer\s+(.+)$/i.exec(h) || [])[1] || req.headers.get('x-api-key') || '').trim();
  const m = /^orbit_([a-z0-9]{8})_([A-Za-z0-9]{32,64})$/.exec(k); if (!m) aerr(401, 'unauthorized', 'Send your API key: "Authorization: Bearer orbit_…"');
  let c = CLIENTS.get(m[1]); if (!c || c.t < Date.now() - 30000) { const rows = await findRows(env, 'Api_Clients', 'KeyId', m[1], 2).catch(() => []); c = { t: Date.now(), row: rows[0] || null }; CLIENTS.set(m[1], c); }
  const row = c.row, f = row ? row.f : {};
  if (!row || !same(await sha256hex(k), f.KeyHash)) aerr(401, 'invalid_key', 'This API key is not valid');
  if (f.Status !== 'active') aerr(403, 'key_disabled', 'This API key is switched off');
  if (f.Expires && Date.parse(f.Expires) < Date.now()) aerr(403, 'key_expired', 'This API key has expired');
  const ip = req.headers.get('cf-connecting-ip') || '', ips = String(f.AllowedIps || '').split(/[\s,;]+/).filter(Boolean);
  if (ips.length && !ips.some(p => p === ip || (p.endsWith('*') && ip.startsWith(p.slice(0, -1))))) aerr(403, 'ip_blocked', 'Calls are not allowed from ' + ip);
  let sc = {}; try { sc = JSON.parse(f.Scopes || '{}'); } catch (e) {}
  return { id: row.id, keyId: m[1], name: f.Title || '', scopes: sc, admin: sc.admin === 'write', rate: Number(f.RateLimit) || 120 };
}
const canDo = (c, grp, w) => c.admin || c.scopes[grp] === 'write' || (!w && c.scopes[grp] === 'read');

/* ---------- writing: checked here, applied by ORBIT ---------- */
const S_ = v => String(v == null ? '' : v).trim(), N_ = v => Number(v), okNum = v => v !== '' && v != null && isFinite(Number(v));
function checkWrite(name, op, b, key) {
  const E = [], need = (k, label) => { if (!S_(b[k])) E.push((label || k) + ' is required'); };
  const lines = (min, price) => { if (!Array.isArray(b.lines) || b.lines.length < (min || 1)) { E.push('lines: at least one line'); return; } if (b.lines.length > 500) E.push('lines: up to 500');
    b.lines.forEach((l, i) => { if (!S_(l.itemCode || l.code) && !S_(l.description)) E.push(`lines[${i}]: itemCode or description`); if (!(N_(l.qty) > 0)) E.push(`lines[${i}].qty must be more than 0`); if (price && l.price != null && !(N_(l.price) >= 0)) E.push(`lines[${i}].price must be 0 or more`); if (l.vat && !['S', 'Z', 'E', 'O'].includes(l.vat)) E.push(`lines[${i}].vat: S, Z, E or O`); }); };
  if (op === 'u' && !key) E.push('Give the record in the address: PATCH /api/v1/' + name + '/{id or key}');
  if (b.email && !mailOk(mailOf(b.email))) E.push('email is not valid'); if (b.trn && !/^\d{15}$/.test(S_(b.trn))) E.push('trn: 15 digits');
  switch (name + ':' + op) {
    case 'customers:c': case 'suppliers:c': need('name'); break;
    case 'leads:c': if (!S_(b.company) && !S_(b.contact)) E.push('company or contact is required'); break;
    case 'items:c': need('code'); need('name'); if (b.salesPrice != null && !okNum(b.salesPrice)) E.push('salesPrice must be a number'); break;
    case 'sales_orders:c': if (!S_(b.customerId) && !(b.customer && S_(b.customer.name))) E.push('customerId or customer.name is required'); lines(1, true); break;
    case 'purchase_orders:c': need('supplierId'); lines(1, true); break;
    case 'supplier_bills:c': need('supplierId'); need('supplierInvNo'); need('billDate'); lines(1, true); break;
    case 'journals:c': { need('date'); if (!Array.isArray(b.lines) || b.lines.length < 2) { E.push('lines: at least two'); break; } let d = 0, c = 0; b.lines.forEach((l, i) => { if (!S_(l.accountCode)) E.push(`lines[${i}].accountCode is required`); d += N_(l.debit) || 0; c += N_(l.credit) || 0; }); if (Math.round(d * 100) !== Math.round(c * 100) || !d) E.push('debits and credits must be equal and more than 0'); break; }
  }
  if (E.length) aerr(422, 'invalid', 'Please check the data', { details: E });
}

/* ---------- the API entry ---------- */
async function apiHandle(request, env, ctx, json) {
  const t0 = Date.now(), url = new URL(request.url), path = url.pathname.replace(/\/+$/, '') || '/', m = request.method;
  const out = (o, st, cl) => { const res = json(o, st || 200); if (cl && ctx && ctx.waitUntil) ctx.waitUntil(addRow(env, 'Api_Log', { Title: cl.name, ClientId: String(cl.id), Method: m, Path: (path + url.search).slice(0, 250), Status: String(st || 200), Ms: Date.now() - t0, Country: request.headers.get('cf-ipcountry') || '', At: new Date().toISOString() }).catch(() => {})); return res; };
  let cl = null;
  try {
    if (path === API.base && m === 'GET') return out({ name: 'ORBIT API', version: API.v, gateway: VERSION, docs: API.base + '/openapi.json', resources: Object.keys(RES).concat(['stock']), auth: 'Authorization: Bearer orbit_…' });
    if (path === API.base + '/openapi.json') return out(openapi(url.origin));
    if (['TENANT_ID', 'CLIENT_ID', 'CLIENT_SECRET', 'SITE_URL'].some(k => !env[k])) aerr(503, 'not_configured', 'The gateway is not configured');
    cl = await apiClient(env, request);
    if (!limit('api|' + cl.keyId, cl.rate)) aerr(429, 'rate_limited', 'Too many calls — this key may make ' + cl.rate + ' a minute');
    const parts = path.slice(API.base.length + 1).split('/').map(decodeURIComponent), name = parts[0] || '', key = parts[1] || '', q = Object.fromEntries(url.searchParams);
    if (name === 'me') return out({ client: cl.name, keyId: cl.keyId, scopes: cl.scopes, ratePerMinute: cl.rate }, 200, cl);
    if (name === 'admin') return out(await apiAdmin(env, cl, key, m === 'POST' ? await request.json().catch(() => ({})) : {}), 200, cl);
    if (name === 'requests') { if (!key) aerr(400, 'bad_request', 'GET /api/v1/requests/{id}'); const rows = await findRows(env, 'Api_Inbox', 'ReqId', key, 2); const x = rows[0]; if (!x || (x.f.ClientId !== String(cl.id) && !cl.admin)) aerr(404, 'not_found', 'No such request');
      let res = null; try { res = JSON.parse(x.f.Result || 'null'); } catch (e) {} return out({ id: key, status: x.f.Status, resource: x.f.Resource, method: x.f.Method, receivedAt: x.f.At, doneAt: x.f.DoneAt || null, result: res }, 200, cl); }
    if (name === 'stock') { if (!canDo(cl, 'stock')) aerr(403, 'scope', 'This key cannot read stock'); const r = await apiFile(env, 'stock.json'); if (!r) aerr(404, 'not_ready', 'ORBIT has not published the stock yet (it does every 10 minutes while ORBIT is open)');
      const s = await r.json(); let rows = s.data || []; if (q.item) rows = rows.filter(x => x.itemCode === q.item); if (q.warehouse) rows = rows.filter(x => x.warehouse === q.warehouse); return out({ asOf: s.asOf, data: rows, count: rows.length }, 200, cl); }
    const r = RES[name]; if (!r) aerr(404, 'not_found', 'Unknown resource "' + name + '" — see ' + API.base);
    if (m === 'GET') { if (!canDo(cl, r.g)) aerr(403, 'scope', 'This key cannot read ' + r.g);
      if (key) { const o = await readOne(env, r, key); if (!o) aerr(404, 'not_found', name + ' ' + key + ' not found'); return out({ data: o }, 200, cl); }
      return out(await readList(env, r, q), 200, cl); }
    if (m === 'POST' || m === 'PATCH') {
      const op = m === 'POST' ? 'c' : 'u'; if (!(r.w || '').includes(op)) aerr(405, 'read_only', name + (op === 'c' ? ' cannot be created' : ' cannot be changed') + ' through the API');
      if (!canDo(cl, r.g, true)) aerr(403, 'scope', 'This key cannot write ' + r.g);
      const raw = await request.text(); if (raw.length > 200000) aerr(413, 'too_large', 'Up to 200 KB'); let b; try { b = JSON.parse(raw); } catch (e) { aerr(400, 'bad_json', 'The body is not valid JSON'); }
      if (!b || typeof b !== 'object' || Array.isArray(b)) aerr(400, 'bad_json', 'Send one JSON object'); checkWrite(name, op, b, key);
      const idem = S_(request.headers.get('idempotency-key')).slice(0, 80);
      if (idem) { const prev = (await findRows(env, 'Api_Inbox', 'IdemKey', idem, 5)).find(x => x.f.ClientId === String(cl.id)); if (prev) return out({ request: { id: prev.f.ReqId, status: prev.f.Status, statusUrl: API.base + '/requests/' + prev.f.ReqId, repeated: true } }, 202, cl); }
      const id = 'R' + Date.now().toString(36).toUpperCase() + rid(6).toUpperCase();
      await addRow(env, 'Api_Inbox', { Title: id, ReqId: id, ClientId: String(cl.id), ClientName: cl.name, Method: m, Resource: name, RecKey: key, Body: raw, Status: 'queued', IdemKey: idem, At: new Date().toISOString() });
      return out({ request: { id, status: 'queued', statusUrl: API.base + '/requests/' + id, note: 'ORBIT applies the request with its own rules within about a minute while ORBIT is open; poll the status or subscribe to request.done' } }, 202, cl);
    }
    aerr(405, 'method', 'Use GET, POST or PATCH');
  } catch (e) { if (e instanceof ApiErr) return out({ error: Object.assign({ code: e.code, message: e.message }, e.extra || {}) }, e.st, cl); return out({ error: { code: 'server', message: cl && cl.admin ? String(e && e.message || e).slice(0, 300) : safeErr(e) } }, 500, cl); }
}

/* ---------- admin calls (keys with the admin scope — the ORBIT API Portal uses one) ---------- */
async function apiAdmin(env, cl, what, b) {
  if (!cl.admin) aerr(403, 'scope', 'Admin key needed');
  if (what === 'health') { const lists = {}; for (const n of ['Api_Clients', 'Api_Inbox', 'Api_Log', 'Api_Events', 'Api_Subscriptions', 'Api_Connectors', 'Api_Exports']) lists[n] = await listId(env, n).then(() => true, () => false);
    return { ok: true, gateway: VERSION, lists, mailbox: env.API_MAILBOX || env.SHOP_MAILBOX || '', secrets: Object.keys(env).filter(k => /^CONN_[A-Z0-9_]+$/.test(k)), lastCron: await cronSeen(env) }; }
  if (what === 'test-connector') { const c = await getRow(env, 'Api_Connectors', String(b.id || '')); if (!c) aerr(404, 'not_found', 'No such connector');
    const r = await callOut(env, c.f, { method: S_(b.method) || 'GET', path: S_(b.path) || S_(c.f.TestPath), body: b.body }); return { status: r.status, ok: r.ok, ms: r.ms, body: r.text.slice(0, 2000) }; }
  if (what === 'run') { const r = await runJobs(env, { exportId: b.exportId, force: !!b.exportId }); return r; }
  if (what === 'preview') { const res = RES[b.resource]; if (!res) aerr(400, 'bad_request', 'resource'); const rows = (await readList(env, res, { limit: 1 })).data; const ctx = { event: b.resource + '.preview', at: new Date().toISOString(), data: rows[0] || {} }; let t = {}; try { t = JSON.parse(b.template || '{}'); } catch (e) { aerr(400, 'bad_template', 'The mapping is not valid JSON'); } return { sample: ctx, output: Object.keys(t).length ? mapT(t, ctx) : ctx }; }
  aerr(404, 'not_found', 'Unknown admin call');
}

/* ---------- outbound: connectors, mapping, webhooks, exports ---------- */
const OAUTH = new Map(), CRON = { last: null };
async function connHeaders(env, c) {
  const sn = S_(c.SecretName); if (sn && !/^CONN_[A-Z0-9_]{1,40}$/.test(sn)) throw new Error('A connector secret name must start with CONN_');
  const sec = sn ? env[sn] || '' : ''; if (sn && !sec) throw new Error('Secret ' + sn + ' is not set in the gateway');
  switch (c.AuthType) {
    case 'header': return { [S_(c.AuthHeader) || 'X-API-Key']: sec };
    case 'bearer': return { Authorization: 'Bearer ' + sec };
    case 'basic': return { Authorization: 'Basic ' + btoa(S_(c.Username) + ':' + sec) };
    case 'oauth2': { const ck = S_(c.TokenUrl) + '|' + S_(c.Username); let t = OAUTH.get(ck); if (!t || t.exp < Date.now() + 60000) {
        const r = await fetch(safeUrl(S_(c.TokenUrl), env), { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(Object.assign({ grant_type: 'client_credentials', client_id: S_(c.Username), client_secret: sec }, S_(c.Scope) ? { scope: S_(c.Scope) } : {})) });
        const j = await r.json().catch(() => ({})); if (!r.ok || !j.access_token) throw new Error('OAuth sign-in to ' + S_(c.Title) + ' failed (' + r.status + ')'); t = { v: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 }; OAUTH.set(ck, t); }
      return { Authorization: 'Bearer ' + t.v }; }
    default: return {};
  }
}
const PRIVATE = /^(localhost|.*\.localhost|.*\.local|.*\.internal|0\.0\.0\.0|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|169\.254\.\d+\.\d+|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+|\[.*\]|metadata\.google\.internal)$/i;
function safeUrl(u, env) { let x; try { x = new URL(u); } catch (e) { throw new Error('Not a valid address'); } if (x.username || x.password) throw new Error('No user names inside addresses');
  if (PRIVATE.test(x.hostname) || /^\d+$/.test(x.hostname) || /^0x/i.test(x.hostname)) { if (!(env && env.ALLOW_PRIVATE_URLS === '1')) throw new Error('Private / internal addresses are not allowed'); }
  else if (x.protocol !== 'https:') throw new Error('Only https:// addresses'); return x.toString(); }
async function callOut(env, conn, o) {
  const t0 = Date.now(), base = conn ? S_(conn.BaseUrl).replace(/\/+$/, '') : '', url = safeUrl(o.url || (base + (o.path ? '/' + S_(o.path).replace(/^\/+/, '') : '')), env);
  const h = Object.assign({ 'User-Agent': 'ORBIT-gateway/' + VERSION }, conn ? await connHeaders(env, conn) : {}, o.headers || {}); let body = o.body;
  if (body != null && typeof body !== 'string') { body = JSON.stringify(body); h['Content-Type'] = h['Content-Type'] || 'application/json'; }
  const ac = new AbortController(), tm = setTimeout(() => ac.abort(), 15000);
  try { const r = await fetch(url, { method: o.method || 'POST', headers: h, body: ['GET', 'HEAD'].includes(o.method) ? undefined : body, signal: ac.signal, redirect: 'manual' }); const text = await r.text().catch(() => ''); return { ok: r.ok, status: r.status, text, ms: Date.now() - t0 }; }
  catch (e) { return { ok: false, status: 0, text: e.name === 'AbortError' ? 'timed out after 15 s' : String(e.message || e), ms: Date.now() - t0 }; } finally { clearTimeout(tm); }
}
/* mapping: a JSON shape whose strings "$.path" are taken from the record; ["$.data.lines", {…}] maps each line; "$.x|number" etc. */
function pick(o, p) { const [path, fn] = p.split('|').map(s => s.trim()); let v = path.split('.').reduce((a, k) => a == null ? undefined : a[k], o);
  switch (fn) { case 'number': v = Number(v) || 0; break; case 'string': v = v == null ? '' : String(v); break; case 'upper': v = String(v == null ? '' : v).toUpperCase(); break; case 'lower': v = String(v == null ? '' : v).toLowerCase(); break; case 'date': v = v ? String(v).slice(0, 10) : ''; break; case 'bool': v = !!v && v !== 'no' && v !== '0'; break; case 'json': v = JSON.stringify(v); break; }
  return v === undefined ? null : v; }
function mapT(t, ctx) {
  if (typeof t === 'string') return t.startsWith('$.') ? pick(ctx, t.slice(2)) : t.startsWith('\\$') ? t.slice(1) : t;
  if (Array.isArray(t)) { if (t.length === 2 && typeof t[0] === 'string' && t[0].startsWith('$.') && t[1] && typeof t[1] === 'object' && !Array.isArray(t[1])) { const a = pick(ctx, t[0].slice(2)); return Array.isArray(a) ? a.map((x, i) => mapT(t[1], Object.assign({}, ctx, x, { $index: i + 1, $item: x }))) : []; } return t.map(x => mapT(x, ctx)); }
  if (t && typeof t === 'object') { const o = {}; for (const k in t) o[k] = mapT(t[k], ctx); return o; } return t;
}
const matches = (pat, ev) => String(pat || '').split(/[\s,]+/).filter(Boolean).some(p => p === '*' || p === ev || (p.endsWith('.*') && ev.startsWith(p.slice(0, -1))));
const BACKOFF = [60, 300, 900, 3600, 10800, 43200];
async function deliverEvents(env, done) {
  const subs = (await allRows(env, 'Api_Subscriptions')).filter(x => x.f.Active === 'yes'), conns = new Map((await allRows(env, 'Api_Connectors')).map(x => [x.id, x.f]));
  const evs = (await findRows(env, 'Api_Events', 'Status', 'new', 40)).concat((await findRows(env, 'Api_Events', 'Status', 'retry', 40)).filter(x => !(Date.parse(x.f.NextTry) > Date.now())));
  for (const e of evs) {
    const name = e.f.Event, targets = subs.filter(s => e.f.SubId ? s.id === String(e.f.SubId) : matches(s.f.Events, name)); let res = {}; try { res = JSON.parse(e.f.Results || '{}'); } catch (x) {}
    let data = null; try { data = JSON.parse(e.f.Payload || 'null'); } catch (x) {}
    if (!data && RES[e.f.Resource] && e.f.RecordId) data = await readOne(env, RES[e.f.Resource], String(e.f.RecordId)).catch(() => null);
    const ctx = { id: e.f.Title, event: name, resource: e.f.Resource, at: e.f.At, data: data || {} };
    for (const s of targets) { if (res[s.id] && res[s.id].ok) continue; const f = s.f, conn = f.ConnectorId ? conns.get(String(f.ConnectorId)) : null; let tmpl = null; try { tmpl = f.Template ? JSON.parse(f.Template) : null; } catch (x) {}
      const body = JSON.stringify(tmpl ? mapT(tmpl, ctx) : ctx), ts = Math.floor(Date.now() / 1000), hd = { 'Content-Type': 'application/json', 'X-Orbit-Event': name, 'X-Orbit-Delivery': ctx.id };
      if (f.Secret) hd['X-Orbit-Signature'] = 't=' + ts + ',v1=' + await hmacWith(f.Secret, ts + '.' + body);
      let r; try { r = await callOut(env, conn, { url: conn ? '' : f.Url, path: f.Path, method: f.Method || 'POST', headers: hd, body }); } catch (x) { r = { ok: false, status: 0, text: x.message, ms: 0 }; }
      res[s.id] = { ok: r.ok, status: r.status, at: new Date().toISOString(), ms: r.ms, reply: r.ok ? '' : r.text.slice(0, 300) };
      try { await updRow(env, 'Api_Subscriptions', s.id, { LastAt: res[s.id].at, LastStatus: String(r.status), Sent: (Number(f.Sent) || 0) + (r.ok ? 1 : 0), Failed: (Number(f.Failed) || 0) + (r.ok ? 0 : 1) }); f.Sent = (Number(f.Sent) || 0) + (r.ok ? 1 : 0); f.Failed = (Number(f.Failed) || 0) + (r.ok ? 0 : 1); } catch (x) {} }
    const allOk = targets.every(s => res[s.id] && res[s.id].ok), tries = (Number(e.f.Tries) || 0) + 1;
    await updRow(env, 'Api_Events', e.id, allOk ? { Status: 'done', Tries: tries, Results: JSON.stringify(res), DoneAt: new Date().toISOString() } : tries > BACKOFF.length ? { Status: 'failed', Tries: tries, Results: JSON.stringify(res) } : { Status: 'retry', Tries: tries, Results: JSON.stringify(res), NextTry: new Date(Date.now() + BACKOFF[tries - 1] * 1000).toISOString() });
    done.events++; }
}
async function hmacWith(secret, msg) { const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']); return hex(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(msg))); }
async function allRows(env, list) { const { s, l } = await listId(env, list); let p = `/sites/${s}/lists/${l}/items?$expand=fields&$top=500`, out = []; while (p && out.length < 5000) { const r = await g(env, p); if (!r.ok) throw new Error('Reading ' + list + ' failed (' + r.status + ')'); const j = await r.json(); out = out.concat((j.value || []).map(x => ({ id: String(x.id), f: x.fields || {} }))); p = j['@odata.nextLink'] ? j['@odata.nextLink'].replace(/^https:\/\/graph\.microsoft\.com\/v1\.0/, '') : ''; } return out; }
/* exports: every hour / day / week at a Dubai time (UTC+4) */
function nextRun(f, from) { const now = from || Date.now(), [hh, mm] = (S_(f.At) || '06:00').split(':').map(Number), off = 4 * 3600e3;
  if (f.Every === 'hour') { const d = new Date(now); d.setUTCMinutes(mm || 0, 0, 0); if (d.getTime() <= now) d.setUTCHours(d.getUTCHours() + 1); return d.toISOString(); }
  const loc = new Date(now + off); loc.setUTCHours(hh || 0, mm || 0, 0, 0); let t = loc.getTime() - off; if (t <= now) t += 864e5;
  if (f.Every === 'week') { const want = Number(f.Weekday) || 1; while (new Date(t + off).getUTCDay() !== want % 7) t += 864e5; } return new Date(t).toISOString(); }
const csvCell = v => { if (v == null) return ''; if (typeof v === 'object') v = JSON.stringify(v); v = String(v); if (/^[=+\-@]/.test(v)) v = "'" + v; return /[",\n\r;]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
function toCsv(rows) { const cols = []; rows.forEach(r => Object.keys(r).forEach(k => { if (!cols.includes(k)) cols.push(k); })); return '﻿' + [cols.join(',')].concat(rows.map(r => cols.map(k => csvCell(r[k])).join(','))).join('\r\n'); }
async function runExports(env, done, only) {
  const rows = (await allRows(env, 'Api_Exports')).filter(x => only ? x.id === String(only) : x.f.Active === 'yes' && !(Date.parse(x.f.NextRun) > Date.now()));
  for (const x of rows) { const f = x.f, now = new Date(); let result = '';
    try { const r = RES[f.Resource]; if (!r && f.Resource !== 'stock') throw new Error('Unknown resource ' + f.Resource); const q = {}; new URLSearchParams(S_(f.Filter)).forEach((v, k) => { q[k] = v; });
      let data; if (f.Resource === 'stock') { const s = await apiFile(env, 'stock.json'); data = s ? (await s.json()).data || [] : []; } else { if (S_(f.Since) === 'last' && f.LastRun) q.updated_since = f.LastRun; data = await readAll(env, r, q, 20000); }
      const csv = f.Format !== 'json', body = csv ? toCsv(data) : JSON.stringify({ exportedAt: now.toISOString(), resource: f.Resource, count: data.length, data }, null, 1);
      const stamp = new Date(now.getTime() + 4 * 3600e3).toISOString().slice(0, 16).replace(/[-:T]/g, ''), fname = (S_(f.Title).replace(/[^A-Za-z0-9_-]+/g, '_') || f.Resource) + '-' + stamp + (csv ? '.csv' : '.json'), type = csv ? 'text/csv; charset=utf-8' : 'application/json';
      if (f.Dest === 'email') { const to = S_(f.Target).split(/[\s,;]+/).filter(mailOk); if (!to.length) throw new Error('No e-mail address'); const mb = env.API_MAILBOX || env.SHOP_MAILBOX; if (!mb) throw new Error('Set API_MAILBOX in the gateway');
        if (body.length > 3e6) throw new Error('Too large for e-mail (' + Math.round(body.length / 1e6) + ' MB) — use the SharePoint folder');
        const gr = await g(env, '/users/' + encodeURIComponent(mb) + '/sendMail', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: { subject: 'ORBIT export · ' + (f.Title || f.Resource) + ' · ' + data.length + ' rows', body: { contentType: 'Text', content: 'Attached: ' + fname + ' (' + data.length + ' rows) from ORBIT.' }, toRecipients: to.map(a => ({ emailAddress: { address: a } })), attachments: [{ '@odata.type': '#microsoft.graph.fileAttachment', name: fname, contentType: type, contentBytes: btoa(unescape(encodeURIComponent(body))) }] }, saveToSentItems: false }) });
        if (!gr.ok) throw new Error('E-mail failed (' + gr.status + ')'); result = '✓ ' + data.length + ' rows e-mailed'; }
      else if (f.Dest === 'url') { const conn = f.ConnectorId ? (await getRow(env, 'Api_Connectors', String(f.ConnectorId)) || {}).f : null; const r2 = await callOut(env, conn, { url: conn ? '' : S_(f.Target), path: conn ? S_(f.Target) : '', method: 'POST', headers: { 'Content-Type': type, 'X-Orbit-Export': fname }, body });
        if (!r2.ok) throw new Error('The address answered ' + r2.status + ' ' + r2.text.slice(0, 120)); result = '✓ ' + data.length + ' rows sent (' + r2.status + ')'; }
      else { const dir = (S_(f.Target) || 'exports/' + (S_(f.Title).replace(/[^A-Za-z0-9_-]+/g, '_') || f.Resource)).replace(/^\/+|\/+$/g, '').replace(/\.\./g, ''); await apiPut(env, dir + '/' + fname, body, type); result = '✓ ' + data.length + ' rows → ' + APIROOT + '/' + dir + '/' + fname; }
    } catch (e) { result = '✕ ' + String(e.message || e).slice(0, 250); }
    await updRow(env, 'Api_Exports', x.id, { LastRun: now.toISOString(), LastResult: result, NextRun: nextRun(f, now.getTime()) }); done.exports++; done.results.push(f.Title + ': ' + result); }
}
async function runJobs(env, o) {
  o = o || {}; const done = { events: 0, exports: 0, results: [], errors: [] };
  if (['TENANT_ID', 'CLIENT_ID', 'CLIENT_SECRET', 'SITE_URL'].some(k => !env[k])) return done;
  if (!o.exportId) { try { await deliverEvents(env, done); } catch (e) { if (!/not found/.test(e.message)) done.errors.push('events: ' + e.message); } }
  try { await runExports(env, done, o.exportId); } catch (e) { if (!/not found/.test(e.message)) done.errors.push('exports: ' + e.message); }
  CRON.last = { at: new Date().toISOString(), events: done.events, exports: done.exports, errors: done.errors.length };
  if (o.cron) await cronMark(env, CRON.last).catch(() => {});
  return done;
}
/* the scheduled run happens in another copy of the Worker than the API calls, so its time is kept in SharePoint
   (Api_Settings → Notes, at most every 5 minutes) — "Check the gateway" reads it from there */
async function apiSettingsRow(env) { const s = await site(env), l = await listId(env, 'Api_Settings'), r = await g(env, `/sites/${s}/lists/${l}/items?$top=1&$expand=fields`); if (!r.ok) return null; const j = await r.json(); return (j.value || [])[0] || null; }
async function cronMark(env, last) { if (CRON.saved && Date.now() - CRON.saved < 5 * 60e3) return; CRON.saved = Date.now(); const it = await apiSettingsRow(env); if (!it) return; let n = {}; try { n = JSON.parse((it.fields || {}).Notes || '{}'); } catch (e) {} n.lastCron = last; await updRow(env, 'Api_Settings', it.id, { Notes: JSON.stringify(n).slice(0, 250) }); }
async function cronSeen(env) { if (CRON.last) return CRON.last; try { const it = await apiSettingsRow(env); const n = JSON.parse(((it || {}).fields || {}).Notes || '{}'); return n.lastCron || null; } catch (e) { return null; } }

/* ---------- OpenAPI 3 description (the API Portal shows it; tools like Postman import it) ---------- */
function openapi(origin) {
  const P = {}, err = { description: 'Error', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } };
  P[API.base + '/me'] = { get: { tags: ['General'], summary: 'Who am I — key name and scopes', responses: { 200: { description: 'OK' }, 401: err } } };
  P[API.base + '/stock'] = { get: { tags: ['stock'], summary: 'Stock on hand per item and warehouse (published by ORBIT every 10 minutes)', parameters: [{ name: 'item', in: 'query', schema: { type: 'string' } }, { name: 'warehouse', in: 'query', schema: { type: 'string' } }], responses: { 200: { description: 'OK' } } } };
  P[API.base + '/requests/{id}'] = { get: { tags: ['General'], summary: 'Status of a write request (queued → done / failed, with the new document number)', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'OK' }, 404: err } } };
  for (const [n, r] of Object.entries(RES)) {
    const lp = [{ name: 'limit', in: 'query', schema: { type: 'integer', maximum: 500, default: 100 } }, { name: 'cursor', in: 'query', schema: { type: 'string' }, description: 'from "next" of the previous page' }, { name: 'updated_since', in: 'query', schema: { type: 'string', format: 'date-time' } }, { name: 'fields', in: 'query', schema: { type: 'string' }, description: 'comma-separated field names' }];
    P[API.base + '/' + n] = { get: { tags: [r.g], summary: r.d, description: 'Any field can be used as an equality filter, e.g. ?status=approved (up to 3).', parameters: lp, responses: { 200: { description: 'OK', content: { 'application/json': { schema: { $ref: '#/components/schemas/Page' } } } }, 403: err } } };
    if ((r.w || '').includes('c')) P[API.base + '/' + n].post = { tags: [r.g], summary: 'Create — queued and applied by ORBIT', parameters: [{ name: 'Idempotency-Key', in: 'header', schema: { type: 'string' } }], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object' }, example: EXAMPLES[n] || {} } } }, responses: { 202: { description: 'Queued', content: { 'application/json': { schema: { $ref: '#/components/schemas/Queued' } } } }, 422: err } };
    P[API.base + '/' + n + '/{key}'] = { get: { tags: [r.g], summary: 'One ' + n.replace(/s$/, '').replace(/_/g, ' ') + ' by ' + (r.key === 'id' ? 'id' : r.key + ' or id'), parameters: [{ name: 'key', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'OK' }, 404: err } } };
    if ((r.w || '').includes('u')) P[API.base + '/' + n + '/{key}'].patch = { tags: [r.g], summary: 'Change fields — queued and applied by ORBIT', parameters: [{ name: 'key', in: 'path', required: true, schema: { type: 'string' } }], requestBody: { required: true, content: { 'application/json': { schema: { type: 'object' } } } }, responses: { 202: { description: 'Queued' }, 422: err } };
  }
  return { openapi: '3.0.3', info: { title: 'ORBIT API', version: API.v, description: 'Read ORBIT data and send data in. Authorization: Bearer orbit_… (create keys in ORBIT → Integration → API Portal). Writes are queued and applied by ORBIT with its own rules; follow the request status or subscribe to the request.done event.' },
    servers: [{ url: origin }], components: { securitySchemes: { key: { type: 'http', scheme: 'bearer' } }, schemas: { Error: { type: 'object', properties: { error: { type: 'object', properties: { code: { type: 'string' }, message: { type: 'string' }, details: { type: 'array', items: { type: 'string' } } } } } }, Page: { type: 'object', properties: { data: { type: 'array', items: { type: 'object' } }, count: { type: 'integer' }, next: { type: 'string', nullable: true } } }, Queued: { type: 'object', properties: { request: { type: 'object', properties: { id: { type: 'string' }, status: { type: 'string' }, statusUrl: { type: 'string' } } } } } } },
    security: [{ key: [] }], paths: P };
}
const EXAMPLES = {
  customers: { name: 'Al Noor Trading LLC', nameAr: 'النور للتجارة', trn: '100123456700003', email: 'accounts@alnoor.ae', phone: '0501234567', addressLine: 'Office 12, Al Qusais', city: 'Dubai', emirate: 'DXB' },
  leads: { company: 'Blue Sea Restaurants', contact: 'Omar', phone: '0551234567', email: 'omar@bluesea.ae', source: 'website', notes: 'Wants a price list' },
  items: { code: 'MLK-1L', name: 'Fresh milk 1 L', nameAr: 'حليب طازج 1 لتر', uom: 'PCS', vatCat: 'S', salesPrice: 6.5, barcode: '6291000000011', category: 'Dairy' },
  suppliers: { name: 'Gulf Packaging FZE', trn: '100987654300003', email: 'sales@gulfpack.ae', paymentTerms: 30 },
  sales_orders: { customerId: '12', custRef: 'PO-7781', deliveryDate: '2026-12-05', lines: [{ itemCode: 'MLK-1L', qty: 120, price: 6.19, disc: 0, vat: 'S' }], notes: 'Deliver before 9 am' },
  purchase_orders: { supplierId: '4', deliveryDate: '2026-12-10', lines: [{ itemCode: 'BOT-1L', qty: 5000, price: 0.42, vat: 'S' }, { description: 'Freight', qty: 1, price: 350, vat: 'S', accountCode: '5300' }] },
  supplier_bills: { supplierId: '4', supplierInvNo: 'INV-5521', billDate: '2026-12-01', lines: [{ description: 'Cartons', qty: 1, price: 1200, vat: 'S', accountCode: '5100' }] },
  journals: { date: '2026-12-01', memo: 'Bank charges November', lines: [{ accountCode: '6200', debit: 52.5, description: 'Charges' }, { accountCode: '1120', credit: 52.5 }] }
};
