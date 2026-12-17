/* ============================================================
   ORBIT SALES & MARKETING — Website traffic (Distributions → Sales & Marketing → Website traffic)
   The Orbit website sends anonymous visit data (no cookies, no IP address, no names) to a collector:
   • the ORBIT ERP server  →  POST <server>/v1/site/hit/<tenant>   (stored in the Web_Visits table), or
   • a Power Automate flow (HTTP request → create item in the SharePoint list Web_Visits).
   This page reads Web_Visits: visits, visitors, time on site, sources, devices, languages, countries,
   sections reached, button clicks (login, demo, contact, language), busiest days and hours.
   ============================================================ */
(function () {
  'use strict';
  const K = window.MOBXK, Q = window.SAL, S = window.FINSTORE, FU = window.FIN_UI;
  if (!K || !Q || !S || !FU) return;
  const { reg, esc, num, today, toast, render, cur, H, dmy } = K;
  const J = (s, d) => { try { return s ? JSON.parse(s) : d; } catch (e) { return d; } };
  const SEC = { home: 'Top of page', services: 'Services', solutions: 'Digital solutions', products: 'Our products', finance: 'Finance', tax: 'Tax', 'orbit-erp': 'ORBIT ERP', approach: 'How we work', contact: 'Contact' };
  const CLK = { add: '🛒 Added to cart', order: '✅ Order placed', checkout: '💳 Checkout opened', banner: '📣 Offer banner', coupon: '🎟 Coupon used', shop: '🛍 Online shop link', login: '🔐 ERP login', demo: '🎬 Demo request', contact: '✉️ Contact form sent', book: '📅 Book consultation', lang: '🌐 Language switch', phone: '📞 Phone', email: '📧 E-mail link', product: '🧩 Product opened' };


  /* ---------- the Orbit website's look: Orbit (classic) · Ask Orbit · Bento · Live workflow ----------
     The website reads site.json next to its index.html (repository root). ORBIT writes that file to GitHub with the
     token saved in Online shop → Website connection (kept only in this browser). GitHub Pages updates in about a minute. */
  const LOOKS = [['orbit', '🪐', 'Orbit (classic)', 'Night-blue hero with the moving orbit picture'], ['ask', '✦', 'A · Ask Orbit', 'Dark, a big "ask us" bar that opens WhatsApp'], ['bento', '▦', 'B · Bento grid', 'Light tiles: ERP, shop, tax countdown, WhatsApp'], ['flow', '↯', 'C · Live workflow', 'Calm teal, an animated invoice flow through ORBIT']];
  const BARS = [['pill', 'Floating pill', 'Rounded glass bar floating over the page'], ['clean', 'Clean', 'Flat and airy, one strong button'], ['two', 'Contact strip', 'E-mails, mobile and WhatsApp above the bar'], ['menu', 'Big menu', 'Logo, Menu button, full-screen menu']];
  const ghCfg = () => { try { return JSON.parse(localStorage.getItem((typeof LS_BASE !== 'undefined' ? LS_BASE : 'orbit') + '_shop_github') || 'null'); } catch (e) { return null; } };
  const siteBase = () => location.pathname.replace(/\/erp\/.*$/, '/').replace(/[^/]*$/, '');
  async function lookNow() { try { const r = await fetch(siteBase() + 'site.json', { cache: 'no-store' }); if (r.ok) { const j = await r.json(); return { look: j.look || 'orbit', bar: j.bar || 'pill' }; } } catch (e) {} return { look: 'orbit', bar: 'pill' }; }
  async function lookPublish(look, bar) {
    const c = ghCfg(); if (!c || !c.token || !c.owner || !c.repo) throw new Error('Save the GitHub token first: Online shop → Website connection');
    const api = (m, u, b) => fetch('https://api.github.com/repos/' + encodeURIComponent(c.owner) + '/' + encodeURIComponent(c.repo) + u, { method: m, headers: { Authorization: 'Bearer ' + c.token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' }, body: b ? JSON.stringify(b) : undefined });
    const branch = c.branch || 'main', g = await api('GET', '/contents/site.json?ref=' + encodeURIComponent(branch)), old = g.ok ? await g.json() : null;
    const body = JSON.stringify({ look, bar, at: new Date().toISOString(), by: (typeof currentUser !== 'undefined' && currentUser && currentUser.username) || '' }, null, 1) + '\n';
    const r = await api('PUT', '/contents/site.json', { message: 'Website look: ' + look + ' · top bar: ' + bar + ' (from ORBIT)', content: btoa(unescape(encodeURIComponent(body))), branch, sha: old && old.sha || undefined });
    if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error('GitHub ' + r.status + (j.message ? ': ' + j.message : '') + (r.status === 401 || r.status === 403 ? ' — check the token' : '')); }
  }
  async function load(force) {
    const o = {};
    try { const lk = await lookNow(); o.look = lk.look; o.bar = lk.bar; } catch (e) {}
    try { o.rows = (await S.list('Web_Visits', force)).map(r => ({ id: Number(r.id), kind: r.kind, vid: r.visitid, uid: r.visitorid, page: r.page || '/', ref: r.referrer || '', src: r.source || '', med: r.medium || '', cmp: r.campaign || '', lang: r.lang || '', dev: r.device || '', br: r.browser || '', os: r.os || '', ctry: r.country || '', tz: r.tz || '', at: r.at || r.created || '', nw: r.newvisitor === '1', dur: num(r.duration), sc: num(r.scroll), secs: J(r.sections, []), clk: J(r.clicks, []), site: r.site || 'website' })); }
    catch (e) { o.rows = []; if (/not found/i.test(e.message)) o.missing = true; else o.err = e.message; }
    return o;
  }
  /* one record per visit: the "view" row plus what the "end" row adds */
  function visits(rows, from) {
    const by = new Map();
    rows.forEach(r => { if (!r.vid) return; const v = by.get(r.vid) || { vid: r.vid, dur: 0, sc: 0, secs: new Set(), clk: [] };
      if (r.kind === 'view') Object.assign(v, { site: r.site, uid: r.uid, at: r.at, page: r.page, ref: r.ref, src: r.src, med: r.med, cmp: r.cmp, lang: r.lang, dev: r.dev, br: r.br, os: r.os, ctry: r.ctry, tz: r.tz, nw: r.nw, view: true });
      else { v.dur = Math.max(v.dur, r.dur); v.sc = Math.max(v.sc, r.sc); r.secs.forEach(s => v.secs.add(s)); v.clk = v.clk.concat(r.clk); v.lang = v.lang || r.lang; }
      by.set(r.vid, v); });
    return [...by.values()].filter(v => v.view && String(v.at).slice(0, 10) >= from);
  }
  const srcOf = v => { if (v.src) return v.src + (v.med ? ' / ' + v.med : ''); if (!v.ref) return 'Direct'; try { const h = new URL(v.ref).hostname.replace(/^www\./, ''); if (/google\./.test(h)) return 'Google'; if (/bing\./.test(h)) return 'Bing'; if (/facebook|fb\./.test(h)) return 'Facebook'; if (/instagram/.test(h)) return 'Instagram'; if (/linkedin|lnkd/.test(h)) return 'LinkedIn'; if (/t\.co$|twitter|x\.com/.test(h)) return 'X (Twitter)'; if (/whatsapp|wa\.me/.test(h)) return 'WhatsApp'; return h; } catch (e) { return 'Other'; } };
  const count = (arr, key) => { const m = new Map(); arr.forEach(v => { const k = key(v) || 'Unknown'; m.set(k, (m.get(k) || 0) + 1); }); return [...m.entries()].sort((a, b) => b[1] - a[1]); };
  const pct = (a, b) => b ? Math.round(a * 100 / b) : 0;
  const mmss = s => { s = Math.round(s); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const barList = (rows, total, color, label) => rows.length ? `<div class="ws-bars">${rows.slice(0, 10).map(([k, n]) => `<div class="ws-b"><span title="${esc(k)}">${esc(label ? label(k) : k)}</span><i style="--w:${total ? Math.max(2, n * 100 / total) : 0}%;--c:${color}"></i><b>${n.toLocaleString()} · ${pct(n, total)}%</b></div>`).join('')}</div>` : '<span class="mb-hint">No data yet.</span>';


  /* visits chart: SVG bars that always fit the card (a week per bar for 12 months), a scale, dates under it and a tip on each bar */
  function dayChart(entries, step) {
    const B = []; for (let i = 0; i < entries.length; i += step) { const g = entries.slice(i, i + step); B.push([g[0][0], g[g.length - 1][0], g.reduce((a, x) => a + x[1], 0)]); }
    const mx = Math.max(1, ...B.map(b => b[2])), nice = mx <= 5 ? mx : Math.ceil(mx / (mx > 50 ? 10 : 5)) * (mx > 50 ? 10 : 5), W = 1000, H0 = 200, bw = W / B.length, gap = Math.min(6, bw * .25);
    const tot = B.reduce((a, b) => a + b[2], 0), peak = B.reduce((a, b) => b[2] > a[2] ? b : a, B[0]);
    const lab = (b) => step > 1 ? K.dmy(b[0]) + ' – ' + K.dmy(b[1]) : K.dmy(b[0]);
    const bars = B.map((b, i) => { const h = b[2] ? Math.max(3, b[2] * H0 / nice) : 0, x = i * bw + gap / 2;
      return `<g><rect x="${x.toFixed(1)}" y="0" width="${Math.max(1, bw - gap).toFixed(1)}" height="${H0}" fill="transparent"/>${h ? `<rect class="ws-bar1" x="${x.toFixed(1)}" y="${(H0 - h).toFixed(1)}" width="${Math.max(1, bw - gap).toFixed(1)}" height="${h.toFixed(1)}" rx="${Math.min(4, (bw - gap) / 2).toFixed(1)}"/>` : ''}<title>${lab(b)} · ${b[2]} visit${b[2] === 1 ? '' : 's'}</title></g>`; }).join('');
    const grid = [0, .5, 1].map(f => `<line x1="0" x2="${W}" y1="${(H0 - f * H0).toFixed(1)}" y2="${(H0 - f * H0).toFixed(1)}" class="ws-gl"/>`).join('');
    const ticks = Math.min(5, B.length), xl = Array.from({ length: ticks }, (_, j) => { const i = ticks === 1 ? 0 : Math.round(j * (B.length - 1) / (ticks - 1)); return `<span style="left:${((i + .5) * 100 / B.length).toFixed(2)}%">${step > 1 ? K.dmy(B[i][0]).slice(3) : K.dmy(B[i][0]).slice(0, 5)}</span>`; }).join('');
    return `<div class="ws-chmeta"><span>Total <b>${tot.toLocaleString()}</b></span><span>Average <b>${(tot / B.length).toFixed(1)}</b> per ${step > 1 ? 'week' : 'day'}</span><span>Busiest <b>${lab(peak)}</b> · ${peak[2]}</span></div>
      <div class="ws-ch"><div class="ws-yl"><span>${nice}</span><span>${nice % 2 ? (nice / 2).toFixed(1) : nice / 2}</span><span>0</span></div><div class="ws-plot"><svg viewBox="0 0 ${W} ${H0}" preserveAspectRatio="none">${grid}${bars}</svg><div class="ws-xl">${xl}</div></div></div>`;
  }
  const css = document.createElement('style');
  css.textContent = `.ws-bars{display:grid;gap:8px}.ws-b{display:grid;grid-template-columns:minmax(0,150px) minmax(0,1fr) 110px;gap:10px;align-items:center;font-size:13.5px}
.ws-b span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.ws-b i{display:block;height:12px;border-radius:7px;background:var(--gray-100,#eef2f7);position:relative;overflow:hidden}
.ws-b i::after{content:"";position:absolute;inset:0;width:var(--w);background:var(--c);border-radius:7px}.ws-b b{text-align:end;font-weight:600;white-space:nowrap}
.ws-looks{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:10px;margin:12px 0}
.ws-look{display:flex;flex-direction:column;gap:4px;align-items:flex-start;text-align:start;padding:12px;border:2px solid var(--border,#e2e8f0);border-radius:14px;background:var(--card,#fff);cursor:pointer;color:inherit;font:inherit}.ws-look.on{border-color:#6d5df6;box-shadow:0 0 0 4px rgba(109,93,246,.15)}
.ws-look small{color:var(--gray-500,#64748b);font-size:12px;white-space:normal;line-height:1.35}.ws-look,.ws-look b{white-space:normal}#mob .ws-look.on,.ws-look.on{background:var(--card,#fff)!important;color:inherit!important}.ws-look em{font-style:normal;font-size:11.5px;font-weight:700;color:#15803d}
.ws-bar{width:100%;height:70px;border-radius:10px;background:linear-gradient(180deg,#e2e8f0,#f8fafc);position:relative;margin-bottom:4px;overflow:hidden}.ws-bar i{position:absolute;left:8%;right:8%;top:12px;height:16px;border-radius:999px;background:#0b1230}.ws-bar.clean i{left:0;right:0;top:0;height:20px;border-radius:0;background:#fff;border-bottom:1px solid #cbd5e1}.ws-bar.two i{left:0;right:0;top:0;height:26px;border-radius:0;background:linear-gradient(#475569 0 8px,#0b1230 8px)}.ws-bar.menu i{left:auto;right:8%;width:22%;top:12px}
.ws-lk{width:100%;height:70px;border-radius:10px;display:grid;place-items:center;font-size:26px;color:#fff;margin-bottom:4px}.ws-lk.orbit{background:radial-gradient(circle at 70% 40%,#7c3aed,#0b1230 70%)}.ws-lk.ask{background:radial-gradient(circle at 50% 0,#7C5CFF,#0B0F1A 70%)}.ws-lk.bento{background:linear-gradient(135deg,#F6F7FB,#E4E6EF);color:#4F46E5}.ws-lk.flow{background:linear-gradient(135deg,#FBFBF8 50%,#0F1F1E 50%);color:#2DD4BF}
.ws-days{display:flex;align-items:flex-end;gap:3px;height:170px;padding-top:8px}.ws-days div{flex:1;min-width:3px;background:linear-gradient(180deg,#6d5df6,#14b8a6);border-radius:4px 4px 0 0;position:relative}
.ws-days div:hover::after{content:attr(data-t);position:absolute;bottom:100%;left:50%;transform:translateX(-50%);background:#0b1230;color:#fff;font-size:12px;padding:3px 7px;border-radius:6px;white-space:nowrap}
.ws-ch{display:grid;grid-template-columns:auto minmax(0,1fr);gap:8px;margin-top:6px}.ws-yl{display:flex;flex-direction:column;justify-content:space-between;height:200px;font-size:11.5px;color:var(--gray-500,#64748b);text-align:end;transform:translateY(-6px)}
.ws-plot{min-width:0}.ws-plot svg{display:block;width:100%;height:200px;overflow:visible}.ws-bar1{fill:#6d5df6}.ws-plot g:hover .ws-bar1{fill:#14b8a6}.ws-gl{stroke:var(--gray-200,#e2e8f0);stroke-width:1;vector-effect:non-scaling-stroke}
.ws-xl{position:relative;height:18px;font-size:11.5px;color:var(--gray-500,#64748b)}.ws-xl span{position:absolute;top:3px;transform:translateX(-50%);white-space:nowrap}.ws-xl span:first-child{transform:none}.ws-xl span:last-child{transform:translateX(-100%)}
.ws-chmeta{display:flex;flex-wrap:wrap;gap:6px 18px;font-size:13px;color:var(--gray-600,#475569)}.ws-wide,.ws-lkmin,#mob.ei-dock .ws-wide,#mob.ei-dock .ws-lkmin{grid-column:1/-1!important}
.ws-lkmin{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}.ws-lkhide{float:inline-end}.ws-lkhide .mx-sb,.ws-lkmin .mx-sb{font-size:12.5px}
.ws-axis{display:flex;justify-content:space-between;font-size:12px;color:var(--gray-600,#64748b);margin-top:4px}
.ws-hours{display:grid;grid-template-columns:repeat(24,minmax(0,1fr));gap:3px}.ws-hours div{height:34px;border-radius:5px;background:#6d5df6}
.ws-code{font:12.5px ui-monospace,Consolas,monospace;background:var(--gray-100,#eef2f7);padding:10px;border-radius:9px;word-break:break-all;user-select:all}
@media(max-width:620px){.ws-b{grid-template-columns:90px minmax(0,1fr) 90px}}`;
  document.head.appendChild(css);

  reg('x_webstats', {
    load(v, f) { const d = K.D.x_webstats = K.D.x_webstats || {}; d.busy = 1; if (cur() === 'x_webstats') render(); load(f).then(o => Object.assign(d, o)).finally(() => { d.busy = 0; if (cur() === 'x_webstats') render(); }); },
    view(v, d) {
      const days = num(v.days) || 30, from = K.addD(today(), -(days - 1)), site = v.site || 'all', inSite = x => site === 'all' || (x.site || 'website') === site, all = d.rows || [], V = visits(all, from).filter(inSite), n = V.length;
      const users = new Set(V.map(x => x.uid)).size, newU = V.filter(x => x.nw).length, ended = V.filter(x => x.dur > 0), avg = ended.length ? ended.reduce((s, x) => s + x.dur, 0) / ended.length : 0;
      const bounce = V.filter(x => x.dur < 10 && !x.clk.length && x.secs.size <= 1).length, conv = V.filter(x => x.clk.some(c => site === 'shop' ? /^order/.test(c) : /^(demo|contact|book|login|order)/.test(c))).length;
      /* previous period, for the change */
      const prevFrom = K.addD(from, -days), PV = visits(all, prevFrom).filter(inSite).filter(x => String(x.at).slice(0, 10) < from), ch = (a, b) => b ? (a >= b ? '▲ ' : '▼ ') + Math.abs(Math.round((a - b) * 100 / b)) + '%' : '';
      const dayMap = new Map(); for (let i = 0; i < days; i++) dayMap.set(K.addD(from, i), 0); V.forEach(x => { const k = String(x.at).slice(0, 10); if (dayMap.has(k)) dayMap.set(k, dayMap.get(k) + 1); });
      const dmax = Math.max(1, ...dayMap.values()), hours = Array(24).fill(0); V.forEach(x => { const h = new Date(x.at).getHours(); if (h >= 0) hours[h]++; }); const hmax = Math.max(1, ...hours);
      const secRows = Object.keys(SEC).map(k => [k, V.filter(x => (x.site || 'website') === 'website' && x.secs.has(k)).length]).filter(r => r[1]).sort((a, b) => b[1] - a[1]);
      const SV = V.filter(x => x.site === 'shop'), sn = SV.length, has = (x, re) => [...x.secs].some(z => re.test(z)), did = (x, re) => x.clk.some(z => re.test(String(z)));
      const funnel = [['Visited the shop', sn], ['Viewed a product', SV.filter(x => has(x, /^p:/)).length], ['Added to cart', SV.filter(x => did(x, /^add:/)).length], ['Opened checkout', SV.filter(x => has(x, /^checkout$/) || did(x, /^checkout/)).length], ['Placed an order', SV.filter(x => did(x, /^order/)).length]];
      const topOf = (arr, pre) => count(arr.flatMap(x => pre === 'clk' ? x.clk.map(String) : [...x.secs]).filter(z => z.startsWith(pre === 'clk' ? 'add:' : pre)).map(z => ({ z: z.split(':')[1] })), y => y.z);
      const clkRows = count(V.flatMap(x => x.clk.map(c => ({ c: String(c) }))), x => x.c);
      const setupCard = H.card('Connect the website', (() => { const set = S.set || {}, srv = String(set.server || '').replace(/\/+$/, ''); let tid = ''; try { const t = getGlobalAccessToken(); tid = JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).tid || ''; } catch (e) {}
        return `<span class="mb-hint">The website sends visit data to a collector address, set in the website's <b>index.html</b> (<code>const ANALYTICS_URL = '…'</code>). Use one of these:</span>
          <p style="margin:10px 0 4px"><b>1 · ORBIT ERP server</b> ${srv ? '' : '<span class="mb-hint">(not connected — Finance settings → database server)</span>'}</p><div class="ws-code">${esc((srv || 'https://your-orbit-server') + '/v1/site/hit/' + (tid || 'your-tenant-id'))}</div>
          <p style="margin:12px 0 4px"><b>ORBIT shop gateway (free, recommended)</b></p><span class="mb-hint">If the online shop uses the ORBIT shop gateway (Online Shop → Website connection), the shop sends its visits there automatically. For the Orbit website, put the same gateway address in <code>ANALYTICS_URL</code>.</span>
          <p style="margin:12px 0 4px"><b>2 · Power Automate</b> (SharePoint only, needs a Premium licence)</p><span class="mb-hint">New flow → trigger "When an HTTP request is received" → action "Create item" in the SharePoint list <b>Web_Visits</b>, mapping each field from <code>json(triggerBody())</code>: k→Kind, vid→VisitId, uid→VisitorId, page→Page, ref→Referrer, src→Source, med→Medium, cmp→Campaign, lang→Lang, dev→Device, br→Browser, os→OS, ctry→Country, tz→Tz, scr→Screen, nw→NewVisitor, dur→Duration, sc→Scroll, secs→Sections, clk→Clicks, utcNow()→At. Paste the flow's address into the website.</span>
          <div class="mx-acts" style="margin-top:10px">${H.sbtn(v.busy ? '⏳ ' + esc(v.busy) : '🛠 Create the Web_Visits list', 'setup')}${H.sbtn('🧹 Delete visits older than 1 year', 'purge', '', 'r')}</div>
          <span class="mb-hint">Privacy: no cookies, no IP addresses, no names — only a random visitor number kept in the visitor's own browser, the page, language, device type, time zone country, and which sections and buttons were used.</span>`; })());
      const adm = (() => { try { return typeof isAdmin !== 'function' || isAdmin(); } catch (e) { return false; } })(), pick = v.look || d.look || 'orbit', pbar = v.bar || d.bar || 'pill';
      const lkHide = (() => { try { return localStorage.getItem('orbit_ws_look_hide') === '1'; } catch (e) { return false; } })();
      const lkName = k => ((LOOKS.find(x => x[0] === k) || [])[2] || k), bkName = k => ((BARS.find(x => x[0] === k) || [])[1] || k);
      const lookCard = !adm ? '' : lkHide ? `<div class="mb-card ws-lkmin"><span>🎨 <b>Orbit website look</b> · live now: ${esc(lkName(d.look || 'orbit'))} · ${esc(bkName(d.bar || 'pill'))} top bar</span>${H.sbtn('▸ Show', 'lookToggle')}</div>`
        : H.card('🎨 Orbit website look <span class="ws-lkhide">' + H.sbtn('▾ Hide', 'lookToggle') + '</span>', `<span class="mb-hint">Choose how <b>${esc(location.origin + siteBase())}</b> looks — change it whenever you like. Preview opens the website in that look without changing it for visitors.</span>
        <div class="ws-looks">${LOOKS.map(([k, ic, t, s]) => `<button type="button" class="ws-look${pick === k ? ' on' : ''}" data-x="lookPick" data-i="${k}"><span class="ws-lk ${k}">${ic}</span><b>${esc(t)}</b><small>${esc(s)}</small>${d.look === k ? '<em>● live now</em>' : ''}</button>`).join('')}</div>
        <p style="margin:6px 0 2px"><b>Top bar</b></p><div class="ws-looks">${BARS.map(([k, t, s2]) => `<button type="button" class="ws-look${pbar === k ? ' on' : ''}" data-x="barPick" data-i="${k}"><span class="ws-bar ${k}"><i></i></span><b>${esc(t)}</b><small>${esc(s2)}</small>${d.bar === k ? '<em>● live now</em>' : ''}</button>`).join('')}</div>
        <div class="mx-acts">${H.sbtn('👁 Preview', 'lookPrev')}${pick !== d.look || pbar !== d.bar ? H.sbtn(v.lbusy ? '⏳ Publishing…' : '🚀 Publish to the website', 'lookPub', '', 'p') : ''}</div>`);
      return H.head('📊', 'Website traffic', 'Visitors of the Orbit website and the online shop — sources, devices, products, cart and orders', '#0e7490')
        + (d.busy ? '<div class="mx-ld"><i></i><i></i><i></i> Loading…</div>' : '') + (d.err ? `<div class="mb-hint mb-bad">⚠ ${esc(d.err)}</div>` : '')
        + lookCard + H.tabs('days', [['7', 'Last 7 days'], ['30', '30 days'], ['90', '90 days'], ['365', '12 months']], '30')
        + H.tabs('site', [['all', 'All'], ['website', '🌐 Orbit website'], ['shop', '🛍 Online shop']], 'all')
        + H.kpis([[PV.length ? 'Visits (vs previous period)' : 'Visits', n.toLocaleString() + (PV.length ? ' · ' + ch(n, PV.length) : ''), 'g'], ['Visitors', users.toLocaleString()], ['New visitors', pct(newU, n) + '%'], ['Avg. time on site', mmss(avg)], ['Bounce rate', pct(bounce, n) + '%', pct(bounce, n) > 60 ? 'o' : ''], [site === 'shop' ? 'Orders (conversion)' : 'Leads & orders', conv + ' · ' + pct(conv, n) + '%', conv ? 'g' : '']])
        + (sn ? H.card('🛍 Online shop — from visit to order', barList(funnel.map(f => [f[0], f[1]]), sn, '#0f766e') + `<div class="fin-row" style="margin-top:14px"><div class="mb-f"><label>Most viewed products</label>${barList(topOf(SV, 'p:'), sn, '#6d5df6')}</div><div class="mb-f"><label>Most added to cart</label>${barList(topOf(SV, 'clk'), sn, '#b45309')}</div><div class="mb-f"><label>Categories opened</label>${barList(topOf(SV, 'c:'), sn, '#0e7490')}</div></div>`) : '')
        + (n ? H.card(days > 92 ? 'Visits per week' : 'Visits per day', dayChart([...dayMap.entries()], days > 92 ? 7 : 1), 'ws-wide')
          + H.card('Where visitors come from', barList(count(V, srcOf), n, '#6d5df6'))
          + H.card('Countries', barList(count(V, x => x.ctry), n, '#0e7490'))
          + H.card('Devices', barList(count(V, x => x.dev), n, '#14b8a6')) + H.card('Language', barList(count(V, x => x.lang === 'ar' ? 'Arabic' : x.lang === 'en' ? 'English' : x.lang), n, '#be185d'))
          + H.card('Sections reached', barList(secRows, n, '#4f46e5', k => SEC[k] || k)) + H.card('Buttons and actions', barList(clkRows, n, '#b45309', k => { const [a, b] = String(k).split(':'); return (CLK[a] || a) + (b ? ' · ' + b : ''); }))
          + H.card('Busiest hours', `<div class="ws-hours">${hours.map((c, h) => `<div title="${h}:00 · ${c} visits" style="opacity:${.12 + .88 * c / hmax}"></div>`).join('')}</div><div class="ws-axis"><span>00:00</span><span>12:00</span><span>23:00</span></div>`)
          + H.card('Browsers & systems', barList(count(V, x => (x.br || '?') + ' · ' + (x.os || '?')), n, '#64748b'))
          + H.card('Latest visits', FU.table([{ k: 't', t: 'When' }, { k: 's', t: 'Source' }, { k: 'c', t: 'Country' }, { k: 'd', t: 'Device' }, { k: 'l', t: 'Lang' }, { k: 'u', t: 'Time' }, { k: 'x', t: 'Did' }], V.slice().sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 25).map(x => ({ t: String(x.at).slice(0, 16).replace('T', ' '), s: srcOf(x), c: x.ctry, d: x.dev, l: x.lang, u: x.dur ? mmss(x.dur) : '—', x: x.clk.map(c => (CLK[c.split(':')[0]] || c).replace(/^\S+\s/, '')).join(', ') || [...x.secs].map(s => SEC[s] || s).slice(-1).join('') }))))
          : H.card('', `<div class="mb-hint">${d.missing ? 'The Web_Visits list does not exist yet — create it below, then connect the website.' : 'No visits in this period yet. Once the website is connected, visits appear here within a minute.'}</div>`))
        + setupCard;
    },
    act: {
      lookPick(t, v) { v.look = t.dataset.i; render(); },
      lookToggle() { try { localStorage.setItem('orbit_ws_look_hide', localStorage.getItem('orbit_ws_look_hide') === '1' ? '0' : '1'); } catch (e) {} render(); },
      barPick(t, v) { v.bar = t.dataset.i; render(); },
      lookPrev(t, v, d) { window.open(siteBase() + '?look=' + encodeURIComponent(v.look || d.look || 'orbit') + '&bar=' + encodeURIComponent(v.bar || d.bar || 'pill'), '_blank', 'noopener'); },
      async lookPub(t, v, d) { if (v.lbusy) return; const lk = v.look || d.look || 'orbit', bar = v.bar || d.bar || 'pill'; v.lbusy = 1; render(); try { await lookPublish(lk, bar); d.look = lk; d.bar = bar; toast('🚀 Published — the website changes in about a minute', 'success'); } catch (e) { toast(e.message, 'error'); } v.lbusy = 0; render(); },
      async setup(t, v) { if (v.busy) return; v.busy = 'Starting…'; render(); try { await FU.setupLists({ Web_Visits: Q.LISTS.Web_Visits }, n => { v.busy = n; render(); }); K.drop('Web_Visits'); toast('✅ Web_Visits list is ready', 'success'); } catch (e) { toast(e.message, 'error'); } v.busy = ''; K.A().go('x_webstats'); },
      async purge(t, v, d) { const old = (d.rows || []).filter(r => String(r.at).slice(0, 10) < K.addD(today(), -365)); if (!old.length) return toast('Nothing older than one year', 'info'); if (!confirm('Delete ' + old.length + ' visit row(s) older than one year?')) return;
        try { for (const r of old) await S.del('Web_Visits', r.id); S.drop('Web_Visits'); toast('🧹 Deleted ' + old.length, 'success'); K.A().go('x_webstats'); } catch (e) { toast(e.message, 'error'); } }
    }
  });
})();
