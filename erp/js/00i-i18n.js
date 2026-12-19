/* ============================================================
   🌐 ORBIT LANGUAGES — English, العربية (right-to-left) and more
   - Arabic (every screen) and Tagalog, Malayalam, Tamil, Hindi, Urdu (core list: sign-in, menus, buttons, phone app)
     are built in (js/i18n/<code>.js) and work on every device, phones included.
   - Other languages use the translator built into Chrome / Edge on a computer (on-device: no text leaves the PC).
     The same translator also fills any Arabic text the built-in list does not cover yet.
   - Only ORBIT's own screen text is translated — never your data (names, items, codes…): a text is translated
     only if it is in the built-in list or its fingerprint is in js/i18n/ui-keys.js (made from ORBIT's code).
   - The choice is kept per browser (localStorage "orbit_lang"); ?lang=ar in the address also sets it.
   - Mark any element with data-no-i18n (or translate="no") to keep it untouched.
   ============================================================ */
(function () {
  'use strict';
  if (window.ORBIT_I18N) return;
  const LS = 'orbit_lang';
  /* code, own name, English name, built-in list?, right-to-left? */
  const LANGS = [
    ['en', 'English', 'English', 1, 0], ['ar', 'العربية', 'Arabic', 1, 1],
    ['tl', 'Tagalog', 'Filipino', 1, 0], ['ml', 'മലയാളം', 'Malayalam', 1, 0], ['ta', 'தமிழ்', 'Tamil', 1, 0],
    ['hi', 'हिन्दी', 'Hindi', 1, 0], ['ur', 'اردو', 'Urdu', 1, 1],
    ['bn', 'বাংলা', 'Bengali'], ['fr', 'Français', 'French'], ['es', 'Español', 'Spanish'],
    ['de', 'Deutsch', 'German'], ['it', 'Italiano', 'Italian'], ['pt', 'Português', 'Portuguese'], ['tr', 'Türkçe', 'Turkish'],
    ['ru', 'Русский', 'Russian'], ['zh', '中文', 'Chinese'], ['ja', '日本語', 'Japanese'], ['ko', '한국어', 'Korean'],
    ['id', 'Bahasa Indonesia', 'Indonesian'], ['vi', 'Tiếng Việt', 'Vietnamese'], ['th', 'ไทย', 'Thai'], ['he', 'עברית', 'Hebrew', 0, 1]];
  const L = c => LANGS.find(x => x[0] === c);
  const me = document.currentScript, base = me ? me.src.replace(/00i-i18n\.js.*$/, '') : 'js/', ver = me && /[?&]v=([^&]+)/.test(me.src) ? RegExp.$1 : '';
  const get = () => { try { const q = new URLSearchParams(location.search).get('lang'); if (q && L(q)) { localStorage.setItem(LS, q); return q; } const s = localStorage.getItem(LS); return s && L(s) ? s : 'en'; } catch (e) { return 'en'; } };
  const lang = get(), info = L(lang), rtl = !!info[4], hasMT = typeof self !== 'undefined' && 'Translator' in self;
  const de = document.documentElement; de.lang = lang; de.dir = rtl ? 'rtl' : 'ltr'; de.classList.toggle('i18n-rtl', rtl);
  /* the built-in word list is loaded while the page is still being read, so the first screen already shows in Arabic */
  if (info[3] && lang !== 'en' && !((window.ORBIT_I18N_DICT || {})[lang])) { try { document.write('<script src="' + base + 'i18n/' + lang + '.js' + (ver ? '?v=' + ver : '') + '"><\/script>'); } catch (e) {} }

  /* ---------- right-to-left look ---------- */
  const css = document.createElement('style'); css.id = 'i18nCss';
  css.textContent = `
html[dir=rtl] body{font-family:"Segoe UI",Tahoma,"Noto Sans Arabic","Geeza Pro",Arial,sans-serif}
html[dir=rtl] canvas,html[dir=rtl] svg,html[dir=rtl] .chart-wrap,html[dir=rtl] [data-ltr]{direction:ltr}
html[dir=rtl] input[type=number],html[dir=rtl] input[type=email],html[dir=rtl] input[type=url],html[dir=rtl] input[type=tel],html[dir=rtl] code,html[dir=rtl] pre{direction:ltr;text-align:right}
html[dir=rtl] th,html[dir=rtl] td{text-align:start}
html[dir=rtl] .sb-toggle{right:auto;left:8px}
@media (max-width:820px){html[dir=rtl] .sidebar,html[dir=rtl] body.sb-mini .sidebar{left:auto!important;right:0!important;transform:translateX(102%)}html[dir=rtl] body.m-nav-open .sidebar{transform:translateX(0)}}
#mob.ei-dock .mb-lang{display:none!important}
html:not([lang=en]) #mob .mb-nav button{min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;font-size:10px;letter-spacing:-.1px}
#langBtn{width:auto!important;padding:0 10px!important;font-size:13px!important;font-weight:700;white-space:nowrap}
html #loginScreen>#langLogin{position:absolute!important;top:14px;inset-inline-end:14px;z-index:50!important;border:1px solid rgba(255,255,255,.35);background:rgba(15,23,42,.35);color:#fff;border-radius:999px;padding:6px 12px;font:600 13px system-ui,sans-serif;cursor:pointer;backdrop-filter:blur(6px)}
#i18nMenu{position:fixed;z-index:2147483000;background:#fff;color:#0f172a;border:1px solid #e2e8f0;border-radius:14px;box-shadow:0 18px 50px rgba(15,23,42,.25);padding:8px;width:min(300px,calc(100vw - 16px));max-height:min(70vh,560px);overflow:auto;font:14px system-ui,"Segoe UI",Tahoma,sans-serif;direction:ltr}
#i18nMenu .i18n-h{font-size:11px;font-weight:800;letter-spacing:.4px;text-transform:uppercase;color:#64748b;padding:6px 10px 4px}
#i18nMenu button{display:flex;align-items:center;gap:10px;width:100%;border:0;background:none;padding:9px 10px;border-radius:9px;cursor:pointer;font:inherit;color:inherit;text-align:left}
#i18nMenu button:hover{background:#f1f5f9}#i18nMenu button.on{background:#eef2ff;font-weight:700}
#i18nMenu button[disabled]{opacity:.45;cursor:not-allowed}
#i18nMenu .i18n-n{flex:1}#i18nMenu small{color:#64748b;font-size:11px}
#i18nMenu .i18n-msg{font-size:12px;color:#334155;background:#f8fafc;border-radius:9px;padding:8px 10px;margin:6px 2px 2px;line-height:1.45}
html.dark #i18nMenu,body.dark-mode #i18nMenu{background:#0f172a;color:#e2e8f0;border-color:#334155}html.dark #i18nMenu button:hover,body.dark-mode #i18nMenu button:hover{background:#1e293b}`;
  (document.head || de).appendChild(css);

  /* ---------- the translation ---------- */
  let D = null, DL = null;
  const dict = () => { if (!D) { D = (window.ORBIT_I18N_DICT || {})[lang] || null; if (D) { DL = {}; for (const k in D) if (k.indexOf(' ') > 0) DL[k.toLowerCase()] = D[k]; } } return D; };
  const MTK = 'orbit_i18n_mt_' + lang;
  let MT = {}; try { MT = JSON.parse(localStorage.getItem(MTK) || '{}') || {}; } catch (e) { MT = {}; }
  const SPLIT = /^([^A-Za-z]*)([\s\S]*?)([\s:：…*▾›→—·,.(]*)$/;
  const look = s => { const d = dict(); return (d && (d[s] || (s.indexOf(' ') > 0 && DL[s.toLowerCase()]))) || MT[s] || null; };
  function tr(t) {
    if (!t || t.length > 400 || !/[A-Za-z]/.test(t)) return null;
    const m = t.match(SPLIT); if (!m || !m[2]) return null;
    const lead = m[1], core = m[2], trail = m[3];
    let r = look(core + trail.trimEnd()); if (r) return lead + r + (trail.match(/\s*$/)[0]);
    r = look(core); if (r) return lead + r + trail;
    /* "Good afternoon, Administrator", "Status: Open" … — translate the label part and keep the rest (a name, a number) */
    const cut = core.search(/, |: /);
    if (cut > 0) { const a = look(core.slice(0, cut)); if (a) return lead + a + core.slice(cut) + trail; }
    want(core); return null;
  }
  const ST = { cb: 0, set: 0, ms: 0 };
  const done = new WeakMap(), bounce = new WeakMap();
  const BAD = 'script,style,textarea,code,pre,noscript,[data-no-i18n],[translate=no],[contenteditable=""],[contenteditable=true],#i18nMenu';
  function txt(n) {
    const v = n.data; if (done.get(n) === v) return; const bc = bounce.get(n) || 0; if (bc > 4) return; const p = n.parentElement; if (!p || p.closest(BAD)) return;
    const o = tr(v); if (o != null && o !== v) { done.set(n, o); bounce.set(n, bc + 1); n.data = o; ST.set++; if (bc + 1 > 4) { ST.bounce = (ST.bounce || 0) + 1; const p2 = n.parentElement; ST.hot = (p2.id ? '#' + p2.id : p2.tagName + '.' + p2.className).slice(0, 80) + ' ← ' + v.slice(0, 40); } } }
  const ATTRS = ['placeholder', 'title', 'aria-label'];
  function el(e) {
    if (e.closest(BAD)) return;
    for (const a of ATTRS) { const v = e.getAttribute(a); if (v) { const o = tr(v); if (o != null && o !== v) e.setAttribute(a, o); } }
    if (e.tagName === 'INPUT' && /^(button|submit|reset)$/i.test(e.type) && e.value) { const o = tr(e.value); if (o != null) e.value = o; } }
  function walk(root) {
    if (!root) return;
    if (root.nodeType === 3) return txt(root);
    if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) return;
    if (root.nodeType === 1) { if (root.closest(BAD)) return; el(root); }
    const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, { acceptNode: n => n.nodeType === 1 && n.matches(BAD) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
    let n; while ((n = tw.nextNode())) { if (n.nodeType === 3) txt(n); else if (n.attributes.length) el(n); } }
  let titleBusy = false;
  function title() { if (titleBusy) return; const o = tr(document.title); if (o) { titleBusy = true; document.title = o; titleBusy = false; } }

  /* ---------- browser translator (Chrome / Edge on a computer): languages without a built-in list, and gaps ---------- */
  let tor = null, keys = null, queue = new Set(), running = false, saveT = 0, rescanT = 0;
  const fnv = s => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h >>> 0; };
  function loadKeys() { if (keys || !window.ORBIT_I18N_UIKEYS) return keys; try { const b = atob(window.ORBIT_I18N_UIKEYS), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); keys = new Set(new Uint32Array(u.buffer)); } catch (e) { keys = new Set(); } return keys; }
  const isUi = s => { const k = loadKeys(); return !!k && (k.has(fnv(s)) || k.has(fnv(s.replace(/[\s:：….*▾›→—\-·,(]+$/, '')))); };
  function want(core) { if (!tor || lang === 'en' || core.length < 2 || MT[core] || queue.has(core)) return; if (!isUi(core)) return; queue.add(core); pump(); }
  async function pump() {
    if (running || !tor) return; running = true;
    try { while (queue.size) { const s = queue.values().next().value; queue.delete(s); try { const r = await tor.translate(s); if (r && r !== s) { MT[s] = r; saveSoon(); rescanSoon(); } } catch (e) {} } }
    finally { running = false; } }
  function saveSoon() { clearTimeout(saveT); saveT = setTimeout(() => { try { const ks = Object.keys(MT); if (ks.length > 6000) ks.slice(0, ks.length - 6000).forEach(k => delete MT[k]); localStorage.setItem(MTK, JSON.stringify(MT)); } catch (e) {} }, 800); }
  function rescanSoon() { clearTimeout(rescanT); rescanT = setTimeout(() => { walk(document.body); title(); }, 400); }
  function addScript(src) { return new Promise(r => { const s = document.createElement('script'); s.src = src; s.onload = s.onerror = () => r(); document.head.appendChild(s); }); }
  async function mtStart(gesture, onProgress) {
    if (!hasMT || lang === 'en') return 'none';
    const opt = { sourceLanguage: 'en', targetLanguage: lang };
    let a = 'unavailable'; try { a = await Translator.availability(opt); } catch (e) {}
    if (a === 'unavailable') return 'unavailable';
    if (a !== 'available' && !gesture) return 'needs-click';
    try { tor = await Translator.create(Object.assign({}, opt, { monitor(m) { m.addEventListener('downloadprogress', e => onProgress && onProgress(e.loaded)); } })); } catch (e) { return 'failed'; }
    if (!window.ORBIT_I18N_UIKEYS) await addScript(base + 'i18n/ui-keys.js' + (ver ? '?v=' + ver : ''));
    rescanSoon(); return 'ready';
  }

  /* ---------- watch the page ---------- */
  let mo = null;
  function start() {
    if (lang === 'en') { buttons(); new MutationObserver(() => buttonsSoon()).observe(document.body, { childList: true, subtree: true }); return; }
    walk(document.body); title();
    /* if another script keeps putting its English text back, the two would wake each other without end: work is then
       done in short timed batches (never more than every 250 ms), and a text that keeps coming back is left alone */
    let pend = [], hot = 0, win = performance.now(), timer = 0;
    const handle = ms => { const t0 = performance.now();
      for (const m of ms) {
        if (m.type === 'characterData') txt(m.target);
        else if (m.type === 'attributes') { if (m.target.nodeType === 1) el(m.target); }
        else for (const n of m.addedNodes) walk(n);
      }
      ST.ms += performance.now() - t0; buttonsSoon(); };
    mo = new MutationObserver(ms => { ST.cb++;
      const now = performance.now(); if (now - win > 1000) { win = now; hot = 0; } hot++;
      if (hot > 60 || timer) { pend.push(...ms); if (!timer) { ST.slow = (ST.slow || 0) + 1; timer = setTimeout(() => { timer = 0; const b = pend; pend = []; handle(b); }, 250); } return; }
      handle(ms); });
    mo.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
    const t = document.querySelector('title'); if (t) new MutationObserver(title).observe(t, { childList: true, characterData: true, subtree: true });
    buttons();
    if (hasMT) mtStart(false).then(st => { if (st === 'needs-click' && !info[3]) note('needs-click'); });
    else if (!info[3]) note('no-mt');
  }

  /* ---------- language buttons: top bar, sign-in page, phone app ---------- */
  const short = c => ({ ar: 'ع', ur: 'اردو', ml: 'മ', ta: 'த', hi: 'हि', tl: 'TL' })[c] || c.toUpperCase();
  let btnT = 0; const buttonsSoon = () => { if (!btnT) btnT = requestAnimationFrame(() => { btnT = 0; buttons(); }); };
  function mk(tag, id, cls, html, ttl) { const b = document.createElement(tag); if (id) b.id = id; if (cls) b.className = cls; b.type = 'button'; b.innerHTML = html; b.title = ttl; b.setAttribute('aria-label', ttl); b.setAttribute('data-no-i18n', ''); b.addEventListener('click', ev => { ev.stopPropagation(); menu(b); }); return b; }
  function buttons() {
    const bar = document.querySelector('.topbar .topbar-actions') || document.querySelector('.topbar-actions');
    if (bar && !document.querySelector('#langBtn')) { const b = mk('button', 'langBtn', 'icon-btn', '🌐 ' + short(lang), 'Language · اللغة'); const tools = document.querySelector('#tbmBtn'); bar.insertBefore(b, tools || bar.firstChild); }
    const ls = document.querySelector('#loginScreen');
    if (ls && !document.querySelector('#langLogin')) ls.appendChild(mk('button', 'langLogin', '', '🌐 ' + info[1], 'Language · اللغة'));
    /* the phone app (#mob full screen) gets its own 🌐; the desktop dock (#mob.ei-dock) uses the top-bar one */
    document.querySelectorAll('#mob:not(.ei-dock) .mb-bar').forEach(bar2 => { if (bar2.querySelector('.mb-lang')) return; const b = mk('button', '', 'mb-ib mb-lang', '🌐', 'Language · اللغة'); const ref = bar2.querySelector('[data-m=refresh]'); bar2.insertBefore(b, ref || null); });
  }
  let menuEl = null;
  function close() { if (menuEl) { menuEl.remove(); menuEl = null; document.removeEventListener('click', outside, true); } }
  const outside = e => { if (menuEl && !menuEl.contains(e.target)) close(); };
  function menu(anchor) {
    if (menuEl) return close();
    const m = menuEl = document.createElement('div'); m.id = 'i18nMenu'; m.setAttribute('data-no-i18n', ''); m.setAttribute('role', 'menu');
    const row = x => `<button data-l="${x[0]}" class="${x[0] === lang ? 'on' : ''}" ${!x[3] && !hasMT ? 'disabled' : ''} dir="auto"><span class="i18n-n">${x[1]}${x[1] !== x[2] ? ` <small>· ${x[2]}</small>` : ''}</span>${x[0] === lang ? '✓' : ''}</button>`;
    m.innerHTML = `<div class="i18n-h">Language · اللغة</div>${LANGS.filter(x => x[3]).map(row).join('')}<div class="i18n-h">More · translated by your browser</div>${LANGS.filter(x => !x[3]).map(row).join('')}`
      + `<div class="i18n-msg">${hasMT ? 'English, العربية, Tagalog, മലയാളം, தமிழ், हिन्दी and اردو are built in and work on every device, phones included (Arabic covers every screen; the others cover sign-in, menus, buttons and the phone app). The other languages use the translator inside Chrome / Edge on this computer — the first time, it downloads the language. Nothing you type leaves your computer.' : 'English, العربية, Tagalog, മലയാളം, தமிழ், हिन्दी and اردو work on every device, phones included. The other languages need Chrome or Edge on a computer (the translator built into those browsers), so they are greyed out here.'}</div>`;
    document.body.appendChild(m);
    const r = anchor.getBoundingClientRect(), w = m.offsetWidth, h = m.offsetHeight;
    m.style.top = Math.min(innerHeight - h - 8, r.bottom + 6) + 'px'; m.style.left = Math.max(8, Math.min(innerWidth - w - 8, (rtl ? r.left : r.right - w))) + 'px';
    m.addEventListener('click', async e => {
      const b = e.target.closest('button[data-l]'); if (!b || b.disabled) return; const c = b.dataset.l; if (c === lang) return close();
      const x = L(c), msg = m.querySelector('.i18n-msg');
      if (!x[3]) {   /* needs the browser translator: start the download now, inside this click */
        msg.textContent = 'Preparing ' + x[2] + '…';
        try { const opt = { sourceLanguage: 'en', targetLanguage: c }, a = await Translator.availability(opt);
          if (a === 'unavailable') { msg.textContent = x[2] + ' is not available in this browser.'; return; }
          if (a !== 'available') await Translator.create(Object.assign({}, opt, { monitor(mm) { mm.addEventListener('downloadprogress', ev => { msg.textContent = 'Downloading ' + x[2] + ' · ' + Math.round((ev.loaded || 0) * 100) + '%'; }); } }));
        } catch (er) { msg.textContent = 'Could not prepare ' + x[2] + ': ' + (er && er.message || er); return; } }
      try { localStorage.setItem(LS, c); } catch (er) {}
      msg.textContent = 'Switching to ' + x[1] + '…';
      const u = new URL(location.href); if (u.searchParams.has('lang')) { u.searchParams.set('lang', c); location.replace(u.toString()); } else location.reload();
    });
    setTimeout(() => document.addEventListener('click', outside, true), 0);
  }
  function note(kind) {
    const t = kind === 'no-mt' ? 'This language needs Chrome or Edge on a computer — on this device ORBIT stays in English. Tap 🌐 to choose a built-in language.'
      : 'Tap here once to finish setting up ' + info[2] + ' (the browser downloads it the first time).';
    const n = document.createElement('div'); n.setAttribute('data-no-i18n', ''); n.style.cssText = 'position:fixed;z-index:2147482000;bottom:16px;inset-inline-start:16px;max-width:360px;background:#1e293b;color:#fff;padding:12px 14px;border-radius:12px;font:13px system-ui,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.3);cursor:pointer';
    n.textContent = t; document.body.appendChild(n);
    n.addEventListener('click', async () => { if (kind === 'needs-click') { n.textContent = 'Downloading ' + info[2] + '…'; const st = await mtStart(true, p => { n.textContent = 'Downloading ' + info[2] + ' · ' + Math.round((p || 0) * 100) + '%'; }); n.textContent = st === 'ready' ? '✓ ' + info[2] + ' ready' : 'Could not set up ' + info[2] + ' (' + st + ')'; } setTimeout(() => n.remove(), 2500); });
    setTimeout(() => { if (kind === 'no-mt') n.remove(); }, 12000);
  }

  /* for ORBIT code that asks "does this element still show text X?" — true also when it shows X translated */
  window.ORBIT_I18N_SAME = (e, t) => { const c = e ? e.textContent : ''; if (c === t) return true; if (lang === 'en' || t == null) return false; const o = tr(String(t)); return o != null && c === o; };
  window.ORBIT_I18N = { lang, rtl, langs: LANGS.map(x => ({ code: x[0], name: x[1], english: x[2], builtIn: !!x[3], rtl: !!x[4] })), t: s => tr(String(s)) || String(s),
    set(c) { if (!L(c)) return; try { localStorage.setItem(LS, c); } catch (e) {} location.reload(); }, translateNow: () => { walk(document.body); title(); }, menu, stats: ST };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
