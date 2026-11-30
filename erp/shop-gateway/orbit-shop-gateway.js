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
   Same messages as the Power Automate flow, so ORBIT and the website work with either.
   Settings (Cloudflare → Worker → Settings → Variables and Secrets):
     TENANT_ID, CLIENT_ID, CLIENT_SECRET (secret), SITE_URL (https://<tenant>.sharepoint.com/sites/<site>)
     optional: ALLOWED_ORIGIN (your shop address, e.g. https://orbit.alnajjar.in), LIBRARY_PATH (default "OrbitShop")
     card (optional): CARD_PROVIDER = stripe | ngenius | telr
       stripe:  STRIPE_SECRET (secret)
       ngenius: NGENIUS_API_KEY (secret), NGENIUS_OUTLET, NGENIUS_HOST (api-gateway.sandbox.ngenius-payments.com for tests)
       telr:    TELR_STORE, TELR_KEY (secret), TELR_TEST = 1 for tests
     customer accounts (optional): SHOP_MAILBOX (the mailbox that sends the codes, e.g. shop@yourcompany.com — the app needs
       the Microsoft Graph application permission Mail.Send), SESSION_SECRET (secret, 32+ random characters)
   ============================================================ */
const VERSION = '1.1.0';
let TOKEN = null, SITE = null, LISTS = {};
const HITS = new Map();   /* simple per-address limit inside one Worker instance */

export default {
  async fetch(request, env) {
    const cors = { 'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN || '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Vary': 'Origin' };
    const json = (o, status = 200, extra = {}) => new Response(JSON.stringify(o), { status, headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, cors, extra) });
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    try {
      const url = new URL(request.url), ip = request.headers.get('cf-connecting-ip') || 'x';
      if (!limit(ip, request.method === 'GET' ? 300 : 40)) return json({ error: 'Too many requests — try again in a minute' }, 429);
      const need = ['TENANT_ID', 'CLIENT_ID', 'CLIENT_SECRET', 'SITE_URL'].filter(k => !env[k]);
      if (request.method === 'GET') {
        const a = url.searchParams.get('a');
        if (!a) return json({ ok: !need.length, service: 'orbit-shop-gateway', version: VERSION, missing: need, card: env.CARD_PROVIDER || '', accounts: accReady(env) });
        if (a === 'img') { const f = url.searchParams.get('f') || ''; if (!/^[A-Za-z0-9._-]{1,120}$/.test(f)) return json({ error: 'bad name' }, 400);
          const r = await file(env, 'img/' + f); if (!r) return json({ error: 'not found' }, 404);
          return new Response(r.body, { headers: Object.assign({ 'Content-Type': /\.png$/i.test(f) ? 'image/png' : /\.jpe?g$/i.test(f) ? 'image/jpeg' : /\.svg$/i.test(f) ? 'image/svg+xml' : 'image/webp', 'Cache-Control': 'public, max-age=604800' }, cors) }); }
        return json({ error: 'unknown' }, 400);
      }
      if (request.method !== 'POST') return json({ error: 'method' }, 405);
      if (need.length) return json({ error: 'Gateway not configured: ' + need.join(', ') }, 503);
      const raw = await request.text(); if (raw.length > 6e6) return json({ error: 'too large' }, 413);
      let b; try { b = JSON.parse(raw); } catch (e) { return json({ error: 'bad json' }, 400); }
      const a = String(b.a || (b.k ? 'hit' : '')), no = String(b.no || '');
      const noOk = /^[A-Z0-9]{1,6}-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(no);
      switch (a) {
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
          await inbox(env, { Title: no, Kind: a, Ref: no, Payload: payload }); return json({ ok: true });
        }
        case 'proof': {
          if (!noOk) return json({ error: 'bad order number' }, 400); const type = String(b.type || ''), data = String(b.data || '');
          if (!/^(image\/(jpeg|png|webp)|application\/pdf)$/.test(type) || !data || data.length > 5.6e6) return json({ error: 'The proof must be a picture or PDF up to 4 MB' }, 400);
          const name = no + '-' + new Date().toISOString().replace(/\D/g, '').slice(0, 14) + '.' + (type === 'application/pdf' ? 'pdf' : type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : 'jpg');
          await put(env, 'proofs/' + name, b64bytes(data), type);
          await inbox(env, { Title: no, Kind: 'proof', Ref: no, Payload: JSON.stringify({ a: 'proof', no, phone: String(b.phone || ''), file: name, type }) }); return json({ ok: true });
        }
        case 'pay': { if (!noOk) return json({ error: 'bad order number' }, 400); const amt = Number(b.amount); if (!(amt > 0 && amt < 1e6)) return json({ error: 'bad amount' }, 400); return json(await cardPay(env, b, amt)); }
        case 'hit': {
          if (!['view', 'end'].includes(b.k)) return json({ error: 'bad hit' }, 400);
          const t = (v, n) => String(v == null ? '' : v).slice(0, n || 120), arr = (v, n) => JSON.stringify((Array.isArray(v) ? v : []).slice(0, n || 40).map(x => t(x, 60)));
          const ctry = request.headers.get('cf-ipcountry') || (request.cf && request.cf.country) || '', f = { Title: t(b.k + ' ' + (b.page || '/'), 200), Site: t(b.site || 'website', 20), Kind: b.k, VisitId: t(b.vid, 40), VisitorId: t(b.uid, 40), Page: t(b.page, 200), At: new Date().toISOString(), Lang: t(b.lang, 5) };
          if (b.k === 'view') Object.assign(f, { Referrer: t(b.ref, 300), Source: t(b.src, 60), Medium: t(b.med, 60), Campaign: t(b.cmp, 80), Device: t(b.dev, 20), Browser: t(b.br, 20), OS: t(b.os, 20), Country: t(COUNTRY[ctry] || b.ctry || ctry, 40), Tz: t(b.tz, 50), Screen: t(b.scr, 20), NewVisitor: b.nw ? '1' : '' });
          else Object.assign(f, { Duration: Math.min(86400, Math.max(0, Number(b.dur) || 0)), Scroll: Math.min(100, Math.max(0, Number(b.sc) || 0)), Sections: arr(b.secs, 60), Clicks: arr(b.clk, 60) });
          await addRow(env, 'Web_Visits', f); return new Response(null, { status: 204, headers: cors });
        }
        case 'acc_signup': case 'acc_login': case 'acc_verify': case 'acc_me': case 'acc_save': case 'acc_out': {
          if (!limit(ip + '|acc', 12)) return json({ error: 'Too many tries — wait a minute', code: 'wait' }, 429);
          try { return json(await account(env, a, b)); } catch (e) { if (e.code) return json(Object.assign({ error: e.message, code: e.code }, e.extra || {}), e.st || 400); throw e; }
        }
        case 'paycheck': { if (!b.ref) return json({ paid: false, state: 'no reference' }); return json(await cardCheck(env, String(b.ref))); }
        default: return json({ error: 'unknown message' }, 400);
      }
    } catch (e) { return json({ error: String(e && e.message || e).slice(0, 300) }, 500); }
  }
};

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
  const r = await g(env, '/sites/' + u.hostname + (p ? ':' + p : '')); const j = await r.json(); if (!r.ok) throw new Error('SharePoint site not found (' + r.status + ') — check SITE_URL and the app permission');
  SITE = j.id; return SITE;
}
const folder = env => String(env.LIBRARY_PATH || 'OrbitShop').replace(/^\/+|\/+$/g, '');
const enc = p => p.split('/').map(encodeURIComponent).join('/');
async function file(env, path) { const r = await g(env, `/sites/${await site(env)}/drive/root:/${enc(folder(env) + '/' + path)}:/content`); if (r.status === 404) return null; if (!r.ok) throw new Error('SharePoint file ' + r.status); return r; }
async function put(env, path, bytes, type) { const r = await g(env, `/sites/${await site(env)}/drive/root:/${enc(folder(env) + '/' + path)}:/content`, { method: 'PUT', headers: { 'Content-Type': type }, body: bytes }); if (!r.ok) throw new Error('Saving the file failed (' + r.status + ')'); }
const inbox = (env, fields) => addRow(env, 'Shop_Inbox', fields);
async function listId(env, list) {
  const s = await site(env);
  if (!LISTS[list]) { const r = await g(env, `/sites/${s}/lists?$filter=displayName eq '${list}'&$select=id`); const j = await r.json(); if (!r.ok || !j.value || !j.value[0]) throw new Error('The ' + list + ' list was not found — set it up in ORBIT'); LISTS[list] = j.value[0].id; }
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
const clean = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const mask = e => { const [u, d] = e.split('@'); return u.slice(0, 2) + '•••@' + d; };
const fail = (msg, code, st, extra) => { const e = new Error(msg); e.code = code; e.st = st || 400; e.extra = extra; throw e; };
const detailsOf = b => ({ name: clean(b.name, 80), phone: phoneOf(b.phone), emirate: String(b.emirate || '').toUpperCase().slice(0, 3), area: clean(b.area, 80), line: clean(b.line, 200), landmark: clean(b.landmark, 120) });
const detailsHash = (env, email, d) => hmac(env, 'data|' + email + (d ? '|' + [d.name.toLowerCase(), d.phone, d.emirate, d.area.toLowerCase(), d.line.toLowerCase(), d.landmark.toLowerCase()].join('|') : '|login'));
const profile = r => { let ad = {}; try { ad = JSON.parse(r.f.Address || '{}'); } catch (e) {} return { name: r.f.Title || '', email: r.f.Email || '', phone: r.f.Phone || '', emirate: r.f.Emirate || '', area: r.f.Area || '', line: ad.line || '', landmark: ad.landmark || '', status: r.f.Status || '' }; };

async function account(env, a, b) {
  if (!accReady(env)) fail('Customer accounts are not set up on the gateway yet', 'off', 503);
  const cfg = await shopCfg(env); if (cfg.acc === 'off') fail('Customer accounts are switched off', 'off', 403);
  const now = new Date().toISOString();
  if (a === 'acc_me' || a === 'acc_save' || a === 'acc_out') {
    const ss = await session(env, b.s).catch(() => fail('Please sign in again', 'session', 401));
    if (a === 'acc_out') { await updRow(env, 'Shop_Accounts', ss.id, { SessVer: (Number(ss.f.SessVer) || 0) + 1 }); return { ok: true }; }
    if (a === 'acc_save') { const d = detailsOf(Object.assign({}, b, { phone: ss.f.Phone })); if (d.name.length < 2 || !EMIR.includes(d.emirate) || !d.area) fail('Please check your details', 'bad_data');
      await updRow(env, 'Shop_Accounts', ss.id, { Title: d.name, Emirate: d.emirate, Area: d.area, Address: JSON.stringify({ line: d.line, landmark: d.landmark }) }); return { ok: true, me: profile(await getRow(env, 'Shop_Accounts', ss.id)) }; }
    let orders = []; try { orders = (await findRows(env, 'Shop_Orders', 'Email', ss.f.Email, 40)).map(r => ({ no: r.f.OrderNo || r.f.Title, status: r.f.Status, total: Number(r.f.Total) || 0, at: r.f.PlacedAt || '' })).sort((x, y) => String(y.at).localeCompare(String(x.at))); } catch (e) {}
    return { ok: true, me: profile(ss), orders };
  }
  const email = mailOf(b.email); if (!mailOk(email)) fail('Enter a valid e-mail address', 'bad_email');
  const row = (await findRows(env, 'Shop_Accounts', 'Email', email, 5))[0] || null, st = row ? row.f.Status : '';
  if (a === 'acc_signup') {
    const d = detailsOf(b), bad = [];
    if (d.name.length < 2) bad.push('name'); if (!mobileOk(d.phone)) bad.push('phone'); if (!EMIR.includes(d.emirate)) bad.push('emirate'); if (!d.area) bad.push('area'); if (!d.line) bad.push('line'); if (!b.agree) bad.push('agree');
    if (bad.length) fail('Please check: ' + bad.join(', '), 'bad_data', 400, { fields: bad });
    if (st === 'blocked') fail('This account is blocked — please contact us', 'blocked', 403);
    if (st && st !== 'otp') fail('This e-mail already has an account — sign in instead', 'exists', 409);
    if ((await findRows(env, 'Shop_Accounts', 'Phone', d.phone, 10)).some(r => r.f.Email !== email && r.f.Status !== 'otp')) fail('This mobile number is already registered with another e-mail', 'phone_used', 409);
    await sendCode(env, cfg, row, email, 'signup', await detailsHash(env, email, d), { Title: d.name, Email: email, Phone: d.phone, Emirate: d.emirate, Area: d.area, Address: JSON.stringify({ line: d.line, landmark: d.landmark }), Lang: b.lang === 'ar' ? 'ar' : 'en', Status: 'otp' }, b.lang);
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
    const code = String(b.code || '').replace(/\D/g, '');
    if (!same(await hmac(env, 'otp|' + email + '|' + code + '|' + row.f.OtpExp), row.f.OtpHash)) { await updRow(env, 'Shop_Accounts', row.id, { OtpTries: tries + 1 }); fail('The code is not right', 'bad_code', 400, { left: Math.max(0, 4 - tries) }); }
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
async function sendCode(env, cfg, row, email, purpose, dataHash, fields, lang) {
  const now = Date.now(), last = row && Date.parse(row.f.OtpSentAt), day = last && now - last < 864e5;
  if (last && now - last < 60000) fail('Please wait a minute before asking for another code', 'wait', 429, { wait: Math.ceil((60000 - (now - last)) / 1000) });
  const sends = day ? Number(row.f.OtpSends) || 0 : 0; if (sends >= 8) fail('Too many codes today — please try tomorrow or contact us', 'wait', 429);
  const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, '0'), exp = new Date(now + 600000).toISOString();
  const f = Object.assign({}, fields, { OtpPurpose: purpose, OtpExp: exp, OtpHash: await hmac(env, 'otp|' + email + '|' + code + '|' + exp), OtpTries: 0, OtpSentAt: new Date(now).toISOString(), OtpSends: sends + 1, DataHash: dataHash });
  if (row) await updRow(env, 'Shop_Accounts', row.id, f); else await addRow(env, 'Shop_Accounts', Object.assign({ CreatedAt: new Date(now).toISOString(), SessVer: 0 }, f));
  const ar = lang === 'ar', shop = (ar && cfg.ar) || cfg.name || 'Shop', color = /^#[0-9a-f]{3,8}$/i.test(cfg.color || '') ? cfg.color : '#6d3fd9';
  const subj = ar ? `${code} رمز التحقق — ${shop}` : `${code} is your ${shop} code`;
  const why = purpose === 'signup' ? (ar ? 'لإكمال إنشاء حسابك أدخل هذا الرمز:' : 'To finish creating your account, enter this code:') : (ar ? 'لتسجيل الدخول أدخل هذا الرمز:' : 'To sign in, enter this code:');
  const html = `<div dir="${ar ? 'rtl' : 'ltr'}" style="font-family:Segoe UI,Tahoma,Arial,sans-serif;max-width:480px;margin:auto;color:#1f2937"><div style="background:${color};color:#fff;padding:16px 20px;border-radius:12px 12px 0 0"><b style="font-size:17px">${esc(shop)}</b></div><div style="border:1px solid #e5e7eb;border-top:0;padding:22px;border-radius:0 0 12px 12px"><p>${why}</p><p style="font-size:32px;letter-spacing:8px;font-weight:800;margin:10px 0">${code}</p><p style="color:#6b7280;font-size:13px">${ar ? 'الرمز صالح لمدة 10 دقائق. لا تشاركه مع أي شخص. إذا لم تطلب هذا الرمز فتجاهل هذه الرسالة.' : 'The code works for 10 minutes. Never share it with anyone. If you did not ask for it, ignore this e-mail.'}</p></div></div>`;
  const r = await g(env, '/users/' + encodeURIComponent(env.SHOP_MAILBOX) + '/sendMail', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: { subject: subj, body: { contentType: 'HTML', content: html }, toRecipients: [{ emailAddress: { address: email } }] }, saveToSentItems: false }) });
  if (!r.ok) fail('The code could not be e-mailed (' + r.status + ') — check SHOP_MAILBOX and the Mail.Send permission', 'mail', 502);
}
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
async function newSession(env, row) { const p = b64u(JSON.stringify({ i: row.id, e: row.f.Email, v: Number(row.f.SessVer) || 0, x: Date.now() + 30 * 864e5 })); return p + '.' + await hmac(env, 'ses|' + p); }
async function session(env, s) {
  if (!accReady(env)) throw new Error('off'); const [p, sig] = String(s || '').split('.'); if (!p || !sig || !same(await hmac(env, 'ses|' + p), sig)) throw new Error('bad key');
  const x = JSON.parse(unb64u(p)); if (!(x.x > Date.now())) throw new Error('expired');
  const r = await getRow(env, 'Shop_Accounts', x.i); if (!r || r.f.Status !== 'active' || mailOf(r.f.Email) !== x.e || (Number(r.f.SessVer) || 0) !== x.v) throw new Error('not active');
  return r;
}

/* ---------- card payments (keys only here, never on the website) ---------- */
async function cardPay(env, b, amt) {
  const p = env.CARD_PROVIDER, fils = Math.round(amt * 100), cur = String(b.currency || 'AED').toUpperCase();
  const ok = String(b.ok || ''), cancel = String(b.cancel || ''); if (!/^https?:\/\//.test(ok) || !/^https?:\/\//.test(cancel)) throw new Error('bad return address');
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
  throw new Error('Card payment is not set up (CARD_PROVIDER)');
}
async function cardCheck(env, ref) {
  const p = env.CARD_PROVIDER;
  if (p === 'stripe') { const r = await fetch('https://api.stripe.com/v1/checkout/sessions/' + encodeURIComponent(ref), { headers: { Authorization: 'Bearer ' + env.STRIPE_SECRET } }), j = await r.json(); if (!r.ok) return { paid: false, state: 'unknown' }; return { paid: j.payment_status === 'paid', amount: (j.amount_total || 0) / 100, state: j.payment_status }; }
  if (p === 'ngenius') { const host = env.NGENIUS_HOST || 'api-gateway.ngenius-payments.com', t = await ngToken(env, host), r = await fetch(`https://${host}/transactions/outlets/${env.NGENIUS_OUTLET}/orders/${encodeURIComponent(ref)}`, { headers: { Authorization: 'Bearer ' + t, Accept: 'application/vnd.ni-payment.v2+json' } }), j = await r.json();
    const pay = ((j._embedded || {}).payment || [])[0] || {}, st = pay.state || ''; return { paid: ['PURCHASED', 'CAPTURED'].includes(st), amount: ((j.amount || {}).value || 0) / 100, state: st }; }
  if (p === 'telr') { const r = await fetch('https://secure.telr.com/gateway/order.json', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ method: 'check', store: Number(env.TELR_STORE), authkey: env.TELR_KEY, order: { ref } }) }), j = await r.json();
    const o = j.order || {}, code = String(((o.status || {}).code) || ''); return { paid: code === '3', amount: Number(o.amount || 0), state: (o.status || {}).text || code }; }
  return { paid: false, state: 'card not set up' };
}
async function ngToken(env, host) {
  const r = await fetch(`https://${host}/identity/auth/access-token`, { method: 'POST', headers: { Authorization: 'Basic ' + env.NGENIUS_API_KEY, 'Content-Type': 'application/vnd.ni-identity.v1+json', Accept: 'application/vnd.ni-identity.v1+json' } }), j = await r.json();
  if (!r.ok) throw new Error('N-Genius sign-in failed'); return j.access_token;
}
