/* ORBIT online shop — the website as an app (Android, iPhone, computer)
   - Installable: the app name, colour and icon come from ORBIT → Online Shop → Settings (the published catalogue),
     so every shop gets its own branded app without editing files.
   - Works offline for what was already seen (sw.js), always loads the newest version when online.
   - An "Install the app" chip: Android / computer use the browser's install window; iPhone shows
     "Share → Add to Home Screen" (Safari has no install window).
   - Inside the store app (Capacitor) it handles the Android back button, the status bar and opening
     WhatsApp / phone / map links outside the app.
   SHOPAPP.init({ kind: 'shop' | 'seller', shop: catalogue.shop, lang: 'en' | 'ar' })  */
(function () {
  'use strict';
  const W = window, D = document, NATIVE = !!(W.Capacitor && W.Capacitor.isNativePlatform && W.Capacitor.isNativePlatform());
  const STANDALONE = () => NATIVE || (W.matchMedia && W.matchMedia('(display-mode: standalone)').matches) || W.navigator.standalone === true;
  const IOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const LSK = 'orbit_shop_app_';
  const ls = { get: k => { try { return localStorage.getItem(LSK + k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(LSK + k, v); } catch (e) {} } };
  let PROMPT = null, OPT = { kind: 'shop', shop: {}, lang: 'en' }, ICONS = null;

  /* ---------- icons: the shop logo on its colour, or the initials ---------- */
  const initials = n => String(n || 'Shop').trim().split(/\s+/).slice(0, 2).map(w => Array.from(w)[0] || '').join('').toUpperCase() || 'S';
  function loadImg(src) { return new Promise(ok => { if (!src) return ok(null); const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; setTimeout(() => ok(null), 4000); }); }
  function draw(size, logo, color, name, pad, round) {
    const c = D.createElement('canvas'); c.width = c.height = size; const x = c.getContext('2d');
    x.fillStyle = color; if (round) { const r = size * 0.22; x.beginPath(); x.moveTo(r, 0); x.arcTo(size, 0, size, size, r); x.arcTo(size, size, 0, size, r); x.arcTo(0, size, 0, 0, r); x.arcTo(0, 0, size, 0, r); x.fill(); } else x.fillRect(0, 0, size, size);
    const inner = size * (1 - 2 * pad);
    if (logo) { const s = Math.min(inner / logo.width, inner / logo.height), w = logo.width * s, h = logo.height * s;
      x.fillStyle = '#fff'; const b = inner * 0.06; x.fillRect((size - w) / 2 - b, (size - h) / 2 - b, w + 2 * b, h + 2 * b); x.drawImage(logo, (size - w) / 2, (size - h) / 2, w, h); }
    else { x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle'; const t = initials(name); x.font = '800 ' + Math.round(inner * (t.length > 1 ? 0.46 : 0.58)) + 'px system-ui,-apple-system,Segoe UI,Roboto,sans-serif'; x.fillText(t, size / 2, size / 2 + size * 0.02); }
    try { return c.toDataURL('image/png'); } catch (e) { return null; }   /* a logo from another site without CORS → initials */
  }
  async function makeIcons(shop) {
    const color = /^#[0-9a-f]{3,8}$/i.test(shop.color || '') ? shop.color : '#0f766e', name = shop.name || 'Shop', key = [color, name, shop.logo || ''].join('|');
    const cached = ls.get('icons'); if (cached) { try { const j = JSON.parse(cached); if (j.key === key) return j; } catch (e) {} }
    let logo = await loadImg(shop.logo); let i192 = draw(192, logo, color, name, 0.12, false);
    if (!i192) { logo = null; i192 = draw(192, null, color, name, 0.12, false); }
    const out = { key, color, i192, i512: draw(512, logo, color, name, 0.12, false), mask: draw(512, logo, color, name, 0.22, false), apple: draw(180, logo, color, name, 0.1, false), fav: draw(64, logo, color, name, 0.08, true) };
    if (JSON.stringify(out).length < 1.5e6) ls.set('icons', JSON.stringify(out)); return out;
  }

  /* ---------- the app description (manifest) — built from the shop settings ---------- */
  function manifest(shop, ic) {
    const ar = OPT.lang === 'ar', seller = OPT.kind === 'seller', base = new URL('./', location.href).href;
    const nm = (ar && shop.ar ? shop.ar : shop.name) || (seller ? 'Sellers' : 'Shop');
    const name = seller ? nm + (ar ? ' · البائعون' : ' · Sellers') : nm;
    const short = Array.from(seller ? (ar ? 'البائعون' : 'Sellers') : nm).slice(0, 12).join('');
    const start = new URL(seller ? 'seller.html?source=app' : './?source=app', base).href;
    return { name, short_name: short, id: new URL(seller ? 'seller.html' : './', base).href, start_url: start, scope: base, display: 'standalone', display_override: ['standalone', 'minimal-ui'],
      orientation: 'portrait', background_color: '#ffffff', theme_color: ic.color, lang: ar ? 'ar' : 'en', dir: ar ? 'rtl' : 'ltr',
      description: seller ? (ar ? 'إدارة منتجاتك وطلباتك' : 'Manage your products, orders and payouts') : (ar ? 'تسوّق واطلب وتتبّع طلباتك' : 'Shop, order and track your orders'),
      categories: ['shopping'],
      icons: [{ src: ic.i192, sizes: '192x192', type: 'image/png', purpose: 'any' }, { src: ic.i512, sizes: '512x512', type: 'image/png', purpose: 'any' }, { src: ic.mask, sizes: '512x512', type: 'image/png', purpose: 'maskable' }],
      shortcuts: seller ? [] : [{ name: ar ? 'العروض' : 'Deals', url: new URL('./#/deals', base).href }, { name: ar ? 'تتبّع الطلب' : 'Track my order', url: new URL('./#/track', base).href }, { name: ar ? 'حسابي' : 'My account', url: new URL('./#/account', base).href }] };
  }
  function setLink(rel, href, extra) { let l = D.querySelector('link[rel="' + rel + '"]' + (extra ? '[' + extra + ']' : '')); if (!l) { l = D.createElement('link'); l.rel = rel; D.head.appendChild(l); } l.href = href; return l; }
  function setMeta(name, content) { let m = D.querySelector('meta[name="' + name + '"]'); if (!m) { m = D.createElement('meta'); m.name = name; D.head.appendChild(m); } m.content = content; }

  /* ---------- install chip ---------- */
  const TX = { en: { inst: 'Install the app', how: 'Install on iPhone', s1: 'Tap the Share button', s2: 'Choose “Add to Home Screen”', s3: 'Tap “Add” — the shop opens like an app', ok: 'Got it', later: 'Not now' },
    ar: { inst: 'ثبّت التطبيق', how: 'التثبيت على الآيفون', s1: 'اضغط زر المشاركة', s2: 'اختر «إضافة إلى الشاشة الرئيسية»', s3: 'اضغط «إضافة» — يفتح المتجر كتطبيق', ok: 'حسناً', later: 'ليس الآن' } };
  const tx = k => (TX[OPT.lang] || TX.en)[k];
  function css() { if (D.getElementById('sa-css')) return; const s = D.createElement('style'); s.id = 'sa-css';
    s.textContent = `.sa-chip{position:fixed;inset-inline-end:14px;bottom:calc(var(--sa-b,14px) + env(safe-area-inset-bottom));z-index:2147483000;display:flex;align-items:center;gap:8px;background:#111827;color:#fff;border-radius:999px;padding:8px 8px 8px 14px;box-shadow:0 12px 30px rgba(0,0,0,.25);font:600 14px system-ui,-apple-system,Segoe UI,Roboto,sans-serif;animation:saIn .35s ease}
.sa-chip img{width:26px;height:26px;border-radius:7px}.sa-chip button{border:0;cursor:pointer;font:inherit;border-radius:999px}.sa-chip .go{background:var(--c,#0f766e);color:#fff;padding:7px 14px}.sa-chip .x{background:transparent;color:#9ca3af;padding:6px 8px;font-size:16px}
.sa-ios{position:fixed;inset:0;z-index:2147483001;background:rgba(15,23,42,.5);display:flex;align-items:flex-end;justify-content:center}.sa-ios>div{background:#fff;color:#111;width:100%;max-width:460px;border-radius:20px 20px 0 0;padding:22px 22px calc(22px + env(safe-area-inset-bottom));font:15px system-ui,-apple-system,sans-serif;animation:saUp .3s ease}
.sa-ios h3{margin:0 0 14px;font-size:19px;display:flex;align-items:center;gap:10px}.sa-ios h3 img{width:40px;height:40px;border-radius:10px}.sa-ios ol{margin:0 0 18px;padding-inline-start:22px;line-height:2}.sa-ios .sh{display:inline-block;vertical-align:middle;width:22px;height:22px}.sa-ios button{width:100%;border:0;border-radius:12px;padding:13px;font:700 15px inherit;background:var(--c,#0f766e);color:#fff;cursor:pointer}
@keyframes saIn{from{opacity:0;transform:translateY(20px)}}@keyframes saUp{from{transform:translateY(100%)}}html.sa-app body{-webkit-tap-highlight-color:transparent;overscroll-behavior-y:none}`;
    D.head.appendChild(s); }
  function chip() {
    if (STANDALONE() || D.querySelector('.sa-chip') || Number(ls.get('nope') || 0) > Date.now() || /^#\/(checkout|done)/.test(location.hash)) return;
    if (!PROMPT && !IOS) return; css();
    const c = D.createElement('div'); c.className = 'sa-chip'; c.innerHTML = `${ICONS && ICONS.i192 ? `<img src="${ICONS.i192}" alt="">` : ''}<span>${tx('inst')}</span><button class="go" type="button">⬇</button><button class="x" type="button" aria-label="${tx('later')}">✕</button>`;
    c.querySelector('.x').onclick = () => { c.remove(); ls.set('nope', String(Date.now() + 14 * 864e5)); };   /* asked again after two weeks */
    c.querySelector('.go').onclick = () => install(); c.querySelector('span').onclick = () => install(); D.body.appendChild(c);
  }
  const SHARE = '<svg class="sh" viewBox="0 0 24 24" fill="none" stroke="#0a84ff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V3M8 7l4-4 4 4"/><path d="M5 11v8a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-8"/></svg>';
  async function install() {
    if (PROMPT) { const p = PROMPT; PROMPT = null; p.prompt(); try { const r = await p.userChoice; if (r && r.outcome === 'accepted') { const c = D.querySelector('.sa-chip'); c && c.remove(); } } catch (e) {} return true; }
    if (IOS && !STANDALONE()) { css(); const m = D.createElement('div'); m.className = 'sa-ios'; m.innerHTML = `<div><h3>${ICONS && ICONS.apple ? `<img src="${ICONS.apple}" alt="">` : ''}${tx('how')}</h3><ol><li>${tx('s1')} ${SHARE}</li><li>${tx('s2')} ➕</li><li>${tx('s3')}</li></ol><button type="button">${tx('ok')}</button></div>`;
      m.onclick = e => { if (e.target === m || e.target.tagName === 'BUTTON') m.remove(); }; D.body.appendChild(m); return true; }
    return false;
  }
  W.addEventListener('beforeinstallprompt', e => { e.preventDefault(); PROMPT = e; if (D.readyState !== 'loading') setTimeout(chip, 1500); });
  W.addEventListener('hashchange', () => { const c = D.querySelector('.sa-chip'); if (c && /^#\/(checkout|done)/.test(location.hash)) c.remove(); });
  W.addEventListener('appinstalled', () => { const c = D.querySelector('.sa-chip'); c && c.remove(); PROMPT = null; });

  /* ---------- inside the store app (Capacitor) ---------- */
  function native() {
    D.documentElement.classList.add('sa-app');
    const P = (W.Capacitor && W.Capacitor.Plugins) || {};
    try { P.StatusBar && P.StatusBar.setBackgroundColor && P.StatusBar.setBackgroundColor({ color: (ICONS && ICONS.color) || '#0f766e' }); P.StatusBar && P.StatusBar.setStyle && P.StatusBar.setStyle({ style: 'DARK' }); } catch (e) {}
    try { P.SplashScreen && P.SplashScreen.hide && P.SplashScreen.hide(); } catch (e) {}
    try { P.App && P.App.addListener && P.App.addListener('backButton', ({ canGoBack }) => { const m = D.querySelector('.sa-ios,#cpk:not([hidden]),.drawer.on,.mdl.on'); if (m) { m.hidden = true; m.classList && m.classList.remove('on'); return; } if (canGoBack || history.length > 1) history.back(); else P.App.exitApp(); }); } catch (e) {}
    /* WhatsApp, phone, e-mail and maps open in their own apps */
    D.addEventListener('click', e => { const a = e.target.closest && e.target.closest('a[href]'); if (!a) return; const h = a.getAttribute('href') || '';
      if (/^(tel:|mailto:|sms:|whatsapp:|https:\/\/(wa\.me|api\.whatsapp\.com|maps\.|www\.google\.com\/maps|goo\.gl))/i.test(h) || (a.target === '_blank' && /^https?:/i.test(h) && new URL(h, location.href).host !== location.host)) {
        e.preventDefault(); if (P.Browser && /^https?:/i.test(h) && !/wa\.me|whatsapp/i.test(h)) P.Browser.open({ url: h }); else location.href = h.replace(/^https:\/\/wa\.me\//i, 'https://wa.me/'); } }, true);
  }

  /* ---------- service worker (offline) ---------- */
  function sw() { if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
    navigator.serviceWorker.register(new URL('sw.js', new URL('./', location.href)).href, { scope: './' }).catch(e => console.warn('[app] offline cache', e.message)); }

  async function init(o) {
    OPT = Object.assign(OPT, o || {}); const shop = OPT.shop || {};
    try { ICONS = await makeIcons(shop); } catch (e) { ICONS = null; }
    if (ICONS && ICONS.i192) {
      const m = manifest(shop, ICONS); setLink('manifest', 'data:application/manifest+json;charset=utf-8,' + encodeURIComponent(JSON.stringify(m)));
      setLink('apple-touch-icon', ICONS.apple || ICONS.i192); if (ICONS.fav) setLink('icon', ICONS.fav);
      setMeta('apple-mobile-web-app-capable', 'yes'); setMeta('mobile-web-app-capable', 'yes'); setMeta('apple-mobile-web-app-title', m.short_name); setMeta('apple-mobile-web-app-status-bar-style', 'default'); setMeta('application-name', m.short_name);
    }
    if (NATIVE) native(); else { sw(); if (PROMPT || IOS) setTimeout(chip, IOS ? 4000 : 1500); }
    return { native: NATIVE, standalone: STANDALONE(), ios: IOS };
  }
  W.SHOPAPP = { init, install, canInstall: () => !!PROMPT || (IOS && !STANDALONE()), standalone: STANDALONE, native: NATIVE };
})();
