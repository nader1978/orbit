/* ============================================================
   ORBIT BACKUP & RESTORE — screen x_backup (Integration → Data → Backup & Restore · same screen on the phone and the web app)
   Back up: this site, or ANOTHER Microsoft 365 account (old tenant → new tenant move) → one .orbitbak file.
   Restore: the file → the site ORBIT is connected to now; lists are rebuilt and items keep their IDs (see 79o1).
   Administrators only. Nothing is deleted: lists that already hold data are skipped unless the user asks to add to them.
   ============================================================ */
(function () {
  'use strict';
  const K = window.MOBXK, B = window.ORBIT_BAK; if (!K || !B) return;
  const { reg, esc, toast, V, render, cur, H, me } = K;
  const KEY = 'x_backup', LSK = (typeof LS_BASE !== 'undefined' ? LS_BASE : 'orbit') + '_backup_src';
  const lsGet = () => { try { return JSON.parse(localStorage.getItem(LSK) || '{}'); } catch (e) { return {}; } };
  const lsSet = o => { try { localStorage.setItem(LSK, JSON.stringify(Object.assign(lsGet(), o))); } catch (e) {} };
  const admin = () => { try { return typeof isAdmin !== 'function' || isAdmin(); } catch (e) { return false; } };
  const mb = n => n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
  const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  let BAK = null, BAKNAME = '';            /* the opened backup (kept out of the view state: it can be large) */

  /* ---------- tokens ---------- */
  const TT = {};
  async function tokFrom(app, scopes, key, silentOnly) {
    const c = TT[key]; if (c && Date.now() - c.at < 240000) return c.tok;
    let acct = app.getAllAccounts()[0], tok;
    if (!acct) { if (silentOnly) throw new Error('not signed in'); const r = await app.loginPopup({ scopes }); acct = r.account; tok = r.accessToken; if (app.setActiveAccount) app.setActiveAccount(acct); }
    else try { tok = (await app.acquireTokenSilent({ scopes, account: acct })).accessToken; } catch (e) { if (silentOnly) throw e; tok = (await app.acquireTokenPopup({ scopes, account: acct })).accessToken; }
    TT[key] = { tok, at: Date.now() }; return tok;
  }
  async function withSp(conn) { try { if (!(await conn.sp())) conn.sp = null; } catch (e) { conn.sp = null; } return conn; }
  async function hereConn(scope) {
    const site = (typeof getGlobalSiteUrl === 'function' && getGlobalSiteUrl()) || ''; if (!site) throw new Error('Set the SharePoint site first (Settings → Connection)');
    if (typeof ms_init !== 'function' || (typeof ms_configured === 'function' && !ms_configured())) { const t = typeof getGlobalAccessToken === 'function' ? getGlobalAccessToken() : ''; if (!t) throw new Error('Sign in to Microsoft first'); return { siteUrl: site, graph: async () => t, sp: null }; }
    const app = await ms_init();
    return withSp({ siteUrl: site, graph: () => tokFrom(app, ['https://graph.microsoft.com/' + scope], 'h' + scope), sp: () => tokFrom(app, [new URL(site).origin + '/.default'], 'hsp', true) });
  }
  let OAPP = null, OKEY = '';
  async function otherApp(v) {
    const t = String(v.ot || '').trim(), c = String(v.oc || '').trim(), key = t + '|' + c; if (OAPP && OKEY === key) return OAPP;
    if (!t || !(GUID.test(t) || /\.[a-z]{2,}$/i.test(t))) throw new Error('Enter the Directory (tenant) ID of the other account');
    if (!GUID.test(c)) throw new Error('Enter the Application (client) ID of ORBIT in the other account');
    if (!window.msal && typeof ms_loadLib === 'function') await ms_loadLib(); if (!window.msal) throw new Error('The Microsoft sign-in library did not load');
    const app = new msal.PublicClientApplication({ auth: { clientId: c, authority: 'https://login.microsoftonline.com/' + t, redirectUri: location.origin + location.pathname }, cache: { cacheLocation: 'sessionStorage' } });
    if (app.initialize) await app.initialize(); OAPP = app; OKEY = key; Object.keys(TT).filter(k => k[0] === 'o').forEach(k => delete TT[k]); return app;
  }
  async function otherConn(v) {
    const site = String(v.os || '').trim().replace(/\/+$/, ''); if (!/^https:\/\/[^/]+\.sharepoint\.com\/sites\/[^/]+/i.test(site)) throw new Error('Enter the other site address: https://<name>.sharepoint.com/sites/<site>');
    const app = await otherApp(v);
    return withSp({ siteUrl: site, graph: () => tokFrom(app, ['https://graph.microsoft.com/Sites.ReadWrite.All'], 'og'), sp: () => tokFrom(app, [new URL(site).origin + '/.default'], 'osp', true) });
  }
  const srcConn = v => (v.src || 'here') === 'other' ? otherConn(v) : hereConn('Sites.ReadWrite.All');

  /* ---------- running a job with a live line ---------- */
  async function job(v, fn) {
    if (v.busy) return; v.busy = 'Starting…'; v.err = ''; render();
    let last = 0; const step = m => { v.busy = m; if (Date.now() - last > 250 && cur() === KEY) { last = Date.now(); render(); } };
    try { await fn(step); } catch (e) { v.err = e.message || String(e); toast(v.err, 'error'); }
    v.busy = ''; render();
  }
  const busyBox = v => v.busy ? `<div class="bk-busy"><div class="mx-ld"><i></i><i></i><i></i></div><b>${esc(v.busy)}</b><span class="mb-hint">Keep this page open until it finishes.</span></div>` : '';
  const errBox = v => v.err ? `<div class="mb-hint mb-bad" style="margin:0 4px 10px">⚠ ${esc(v.err)}</div>` : '';
  const ck = (x, i, on, label, sub, dis) => `<label class="bk-ck${dis ? ' dis' : ''}"><input type="checkbox" data-x="${x}" data-i="${esc(i)}"${on ? ' checked' : ''}${dis ? ' disabled' : ''}><span><b>${label}</b>${sub ? `<small>${sub}</small>` : ''}</span></label>`;

  /* ---------- BACK UP ---------- */
  function bkView(v) {
    const other = (v.src || 'here') === 'other', here = (typeof getGlobalSiteUrl === 'function' && getGlobalSiteUrl()) || '—', redirect = location.origin + location.pathname;
    let h = H.card('1 · Where from', H.seg('src', [['here', '🏠 This site'], ['other', '🔁 Other account']], 'here')
      + (other ? `<div class="fin-row">${H.f('Directory (tenant) ID', H.inp('ot', { ph: '00000000-0000-…' }))}${H.f('Application (client) ID of ORBIT there', H.inp('oc', { ph: '00000000-0000-…' }))}</div>${H.f('Site address', H.inp('os', { ph: 'https://oldname.sharepoint.com/sites/ORBIT' }))}
          <span class="mb-hint">In that account: Entra → App registrations → its ORBIT app → Authentication → Single-page application → add <b>${esc(redirect)}</b> as a redirect URI. You will sign in there with a pop-up.</span>`
        : `<span class="mb-hint">Site: <b>${esc(here)}</b></span>`)
      + `<div class="mx-acts">${H.sbtn('📋 Show the lists', 'bkLoad')}</div>`);
    if (v.lists) {
      const on = v.lists.filter(l => l.sel).length;
      h += H.card(`2 · What to back up <small style="font-weight:400">${on} of ${v.lists.length}</small>`, `<div class="mx-acts">${H.sbtn('All', 'bkAll')}${H.sbtn('None', 'bkNone')}</div><div class="bk-grid">${v.lists.map(l => ck('bkTg', l.name, l.sel, (l.kind === 'library' ? '📁 ' : '📋 ') + esc(l.name), l.kind === 'library' ? 'library — files' : 'list')).join('')}</div>`
        + ck('bkAtt', '1', v.att !== false, 'Include the item attachments', 'photos and documents attached to list items') + ck('bkFiles', '1', v.files !== false, 'Include the files of libraries', 'shop pictures, catalogue, exports…'))
        + H.bar(H.btn('⬇ Download the backup', 'bkGo', 'p', on ? '' : 'disabled'));
    }
    if (v.bres) h += H.card('Backup ready', H.kpis([['Lists', v.bres.lists], ['Items', v.bres.items], ['Files', v.bres.files], ['Size', mb(v.bres.size)]]) + `<span class="mb-hint">Saved as <b>${esc(v.bres.file)}</b>. Keep it somewhere safe: it holds all the data of these lists.</span>` + warnList(v.bres.warnings));
    return h;
  }
  const warnList = w => w && w.length ? `<div class="bk-warn">${w.slice(0, 12).map(x => `<div>⚠ ${esc(x)}</div>`).join('')}${w.length > 12 ? `<div>… and ${w.length - 12} more</div>` : ''}</div>` : '';

  /* ---------- RESTORE ---------- */
  function rsView(v) {
    const here = (typeof getGlobalSiteUrl === 'function' && getGlobalSiteUrl()) || '—';
    let h = H.card('1 · The backup file', `<input id="bkFile" type="file" accept=".orbitbak,.json,application/json,application/gzip"><span class="mb-hint">Restores into <b>${esc(here)}</b> — the site ORBIT is connected to now.</span>`);
    if (BAK && v.rinfo) {
      const st = v.rstate || [], S = B.summary(BAK), sel = v.rsel || {};
      const badge = s => s === 'new' ? '<span class="bk-b g">new list</span>' : s === 'empty' ? '<span class="bk-b g">empty — IDs kept</span>' : s === 'exists' ? '<span class="bk-b">library exists — files added</span>' : s === 'data' ? `<span class="bk-b o">${v.append ? 'has data — added with new IDs' : 'has data — skipped'}</span>` : '';
      h += H.card('2 · What is in it', `<div class="mb-hint">From <b>${esc(BAK.site && BAK.site.url || '?')}</b> · ${esc(new Date(BAK.at).toLocaleString('en-GB'))}${BAK.by ? ' · by ' + esc(BAK.by) : ''} · ${esc(BAKNAME)}</div>`
        + `<div class="mx-acts">${H.sbtn('All', 'rsAll')}${H.sbtn('None', 'rsNone')}</div><div class="bk-grid">${S.map(s => { const x = st.find(y => y.name === s.name) || {}; return ck('rsTg', s.name, sel[s.name] !== false, (s.kind === 'library' ? '📁 ' : '📋 ') + esc(s.name), (s.kind === 'library' ? s.files + ' files' : s.items + ' items' + (s.att ? ' · ' + s.att + ' attachments' : '')) + ' ' + badge(x.state)); }).join('')}</div>`
        + ck('rsAppend', '1', !!v.append, 'Also add to lists that already have items', 'their items get NEW IDs, so links between records may break — normally leave this off')
        + ck('rsKeep', '1', !!v.keepUrls, 'Keep the old SharePoint addresses inside the data', 'off: links to the old site are changed to this site'))
        + H.bar(H.btn('♻ Restore into this site', 'rsGo', 'p', S.some(s => sel[s.name] !== false) ? '' : 'disabled'));
    }
    if (v.rres) h += H.card('Result', v.rres.map(r => r.skipped ? `<div class="bk-r s">⏭ <b>${esc(r.name)}</b> — skipped: ${esc(r.skipped)}</div>` : r.failed ? `<div class="bk-r e">✘ <b>${esc(r.name)}</b> — ${esc(r.failed)}</div>`
      : `<div class="bk-r ${r.errors.length ? 'w' : 'k'}">${r.errors.length ? '⚠' : '✅'} <b>${esc(r.name)}</b> — ${r.files ? r.files + ' files' : r.items + ' items' + (r.items ? (r.kept ? ' (same IDs)' : ' (new IDs)') : '')}${r.att ? ' · ' + r.att + ' attachments' : ''}${r.errors.length ? ' · ' + r.errors.length + ' not saved' : ''}${warnList(r.warn.concat(r.errors.slice(0, 5)))}</div>`).join('')
      + `<span class="mb-hint">Open each module once and check the figures. The short-lived placeholder items used to keep the IDs are in the site's recycle bin — you can empty it.</span>`);
    return h;
  }

  /* ---------- THIS COMPUTER: the settings kept only in this browser (GitHub token, gateway/connection, layouts, looks …)
     They are lost when the browser data is cleared, on another PC/browser, or when ORBIT moves to a new web address.
     A password-protected file brings them back. ---------- */
  const LKEEP = k => /^(sp_dashboard_secure_v12|orbit)/i.test(k) && !/msal|_token|access_?token|_sp_tok/i.test(k);
  const enc = new TextEncoder(), dec = new TextDecoder(), b64 = u => btoa(String.fromCharCode(...new Uint8Array(u))), unb64 = t => Uint8Array.from(atob(t), c => c.charCodeAt(0));
  async function keyOf(pw, salt) { const km = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveKey']); return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 250000, hash: 'SHA-256' }, km, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']); }
  async function localExport(pw) { const data = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (LKEEP(k)) data[k] = localStorage.getItem(k); }
    const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12)), ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyOf(pw, salt), enc.encode(JSON.stringify({ at: new Date().toISOString(), from: location.origin, data })));
    const blob = new Blob([JSON.stringify({ orbitLocal: 1, salt: b64(salt), iv: b64(iv), ct: b64(ct) })], { type: 'application/json' }), a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'ORBIT-this-computer-' + new Date().toISOString().slice(0, 10) + '.orbitlocal'; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000); return Object.keys(data).length; }
  async function localImport(file, pw) { const j = JSON.parse(await file.text()); if (!j.orbitLocal) throw new Error('This is not an ORBIT "this computer" file');
    let o; try { o = JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(j.iv) }, await keyOf(pw, unb64(j.salt)), unb64(j.ct)))); } catch (e) { throw new Error('Wrong password, or the file is damaged'); }
    let n = 0; Object.entries(o.data || {}).forEach(([k, val]) => { if (LKEEP(k)) { localStorage.setItem(k, val); n++; } }); return { n, at: o.at, from: o.from }; }
  function pcView(v) {
    const n = (() => { let c = 0; for (let i = 0; i < localStorage.length; i++) if (LKEEP(localStorage.key(i))) c++; return c; })();
    return H.card('💻 Settings kept only on this computer', `<div class="mb-hint">Some settings are saved <b>only in this browser</b>, not in SharePoint: the GitHub token of the shop website, the website connection, your layouts and looks, saved filters and more (${n} items now). They disappear when the browser data is cleared, on another PC or browser, and when ORBIT moves to a new web address (for example .in → .net).<br><b>Keep a copy:</b> download a password-protected file now and after every change; bring it back here on a new PC or after clearing the browser.</div>`)
      + H.card('⬇ Save a copy', `<div class="fin-row">${H.f('Password for the file (min. 8 characters)', H.inp('lpw', { ph: '••••••••', type: 'password' }))}</div><div class="mb-row">${H.btn('⬇ Download the file', 'lExp')}</div><span class="mb-hint">Microsoft sign-in tokens are never put in the file. Keep the file and the password safe — the file holds the GitHub token.</span>`)
      + H.card('♻ Bring it back', `<input id="lFile" type="file" accept=".orbitlocal,application/json"><div class="fin-row">${H.f('Password of the file', H.inp('lpw2', { ph: '••••••••', type: 'password' }))}</div><div class="mb-row">${H.btn('♻ Restore on this computer', 'lImp')}</div><span class="mb-hint">Settings in the file replace the same settings here; ORBIT reloads afterwards.</span>`);
  }
  reg(KEY, {
    view(v) {
      if (!v.__i) { v.__i = 1; const s = lsGet(); Object.assign(v, { ot: s.ot || '', oc: s.oc || '', os: s.os || '' }); }
      const head = H.head('🗄', 'Backup & Restore', 'Copy all ORBIT data into one file — or into a new Microsoft 365 account', '#334155');
      if (!admin()) return head + H.card('', '<div class="mb-hint mb-bad">Only administrators can back up or restore the data.</div>');
      const tab = v.tab || 'bk';
      return head + H.tabs('tab', [['bk', '⬇ Back up'], ['rs', '♻ Restore'], ['pc', '💻 This computer']], 'bk') + busyBox(v) + errBox(v) + (tab === 'pc' ? pcView(v) : tab === 'rs' ? rsView(v) : bkView(v));
    },
    onChange(k, val, v) { if (k === 'src' || k === 'ot' || k === 'oc' || k === 'os') { v.lists = null; v.bres = null; if (k !== 'src') lsSet({ [k]: String(val).trim() }); } },
    act: {
      async lExp(t, v) { const pw = String(v.lpw || ''); if (pw.length < 8) return toast('Choose a password of at least 8 characters', 'warn'); try { const n = await localExport(pw); toast('⬇ Saved ' + n + ' settings in the file', 'success'); try { localStorage.setItem(LS_BASE + '_local_backup_at', new Date().toISOString()); } catch (e) {} } catch (e) { toast(e.message, 'error'); } },
      async lImp(t, v) { const f = document.querySelector('#lFile'); if (!f || !f.files || !f.files[0]) return toast('Choose the .orbitlocal file first', 'warn'); try { const r = await localImport(f.files[0], String(v.lpw2 || '')); toast('♻ ' + r.n + ' settings restored (saved ' + new Date(r.at).toLocaleString() + ') — reloading…', 'success'); setTimeout(() => location.reload(), 1500); } catch (e) { toast(e.message, 'error'); } },
      async bkLoad(t, v) { await job(v, async step => { step('Signing in…'); const c = await srcConn(v); step('Reading the lists of ' + c.siteUrl + '…'); const ls = await B.listsOf(c);
        v.lists = ls.map(l => ({ name: l.displayName, kind: l.list.template === 'documentLibrary' ? 'library' : 'list', sel: true })).sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'list' ? -1 : 1) || a.name.localeCompare(b.name)); v.bres = null;
        if (!v.lists.length) toast('No lists found in that site', 'warn'); }); },
      bkTg(t, v) { const l = (v.lists || []).find(x => x.name === t.dataset.i); if (l) l.sel = !l.sel; render(); },
      bkAll(t, v) { (v.lists || []).forEach(l => { l.sel = true; }); render(); },
      bkNone(t, v) { (v.lists || []).forEach(l => { l.sel = false; }); render(); },
      bkAtt(t, v) { v.att = v.att === false; render(); },
      bkFiles(t, v) { v.files = v.files === false; render(); },
      async bkGo(t, v) {
        const names = (v.lists || []).filter(l => l.sel).map(l => l.name); if (!names.length) return toast('Choose at least one list', 'warn');
        await job(v, async step => {
          const c = await srcConn(v), bak = await B.backup(c, { lists: names, attachments: v.att !== false, files: v.files !== false, by: me(), onStep: step, maxFile: 100 * 1048576 });
          step('Packing the file…'); const p = await B.pack(bak), site = (bak.site.name || 'site').replace(/[^\w-]+/g, '-'), file = `ORBIT-backup-${site}-${new Date().toISOString().slice(0, 10)}.${p.gz ? 'orbitbak' : 'json'}`;
          const url = URL.createObjectURL(new Blob([p.bytes], { type: p.gz ? 'application/gzip' : 'application/json' })), a = document.createElement('a'); a.href = url; a.download = file; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
          const S = B.summary(bak); v.bres = { file, size: p.bytes.length, lists: S.length, items: S.reduce((s, x) => s + x.items, 0), files: S.reduce((s, x) => s + x.files + x.att, 0), warnings: bak.warnings };
          toast('✅ Backup downloaded', 'success'); try { if (typeof addActivity === 'function') addActivity('backup', names.length + ' lists from ' + bak.site.url); } catch (e) {}
        }); },
      rsTg(t, v) { v.rsel = v.rsel || {}; const k = t.dataset.i; v.rsel[k] = v.rsel[k] === false; render(); },
      rsAll(t, v) { v.rsel = {}; render(); },
      rsNone(t, v) { v.rsel = {}; (BAK ? BAK.lists : []).forEach(l => { v.rsel[l.displayName] = false; }); render(); },
      rsAppend(t, v) { v.append = !v.append; render(); },
      rsKeep(t, v) { v.keepUrls = !v.keepUrls; render(); },
      async rsGo(t, v) {
        if (!BAK) return; const sel = v.rsel || {}, names = BAK.lists.map(l => l.displayName).filter(n => sel[n] !== false); if (!names.length) return toast('Choose at least one list', 'warn');
        const site = (typeof getGlobalSiteUrl === 'function' && getGlobalSiteUrl()) || '', st = v.rstate || [], skip = names.filter(n => (st.find(x => x.name === n) || {}).state === 'data');
        const msg = `Restore ${names.length} list(s) into ${site}?\n\nNew lists are created; empty lists are filled and keep the same item IDs.` + (skip.length ? `\n${skip.length} list(s) already have data and will be ${v.append ? 'ADDED TO with new IDs' : 'skipped'}.` : '') + '\nNothing is deleted.';
        if (!(await (window.orbAsk ? window.orbAsk({ title: 'Restore the backup?', label: 'Restore', html: esc(msg).replace(/\n/g, '<br>'), yes: 'Yes, restore' }) : Promise.resolve(window.confirm(msg))))) return;
        await job(v, async step => {
          window.__opNoAsk = Date.now() + 6 * 3600000;
          try {
            const c = await hereConn('Sites.Manage.All'); step('Checking this site…'); v.rstate = await B.inspect(c, BAK);
            v.rres = await B.restore(c, BAK, { lists: names, state: v.rstate, append: !!v.append, keepUrls: !!v.keepUrls, onStep: step });
            try { K.drop(...names); } catch (e) {} try { if (typeof listsCache !== 'undefined' && listsCache.clear) listsCache.clear(); } catch (e) {}
            step('Checking this site…'); v.rstate = await B.inspect(c, BAK);
            const bad = v.rres.filter(r => r.failed || (r.errors && r.errors.length)).length; toast(bad ? '⚠ Restored with problems in ' + bad + ' list(s) — see the result' : '✅ Restore finished', bad ? 'warn' : 'success');
            try { if (typeof addActivity === 'function') addActivity('restore', names.length + ' lists from ' + (BAK.site && BAK.site.url)); } catch (e) {}
          } finally { window.__opNoAsk = 0; }
        }); }
    }
  });

  /* the file picker: open the backup, then look at this site */
  document.addEventListener('change', async e => {
    const t = e.target; if (!t || t.id !== 'bkFile' || !t.files || !t.files[0]) return; const v = V(); if (cur() !== KEY) return;
    const f = t.files[0]; BAK = null; v.rinfo = null; v.rres = null; v.rstate = null; v.rsel = {};
    await job(v, async step => { step('Opening ' + f.name + '…'); BAK = await B.unpack(new Uint8Array(await f.arrayBuffer())); BAKNAME = f.name; v.rinfo = 1;
      step('Checking this site…'); const c = await hereConn('Sites.ReadWrite.All'); v.rstate = await B.inspect(c, BAK); });
  });

  const css = document.createElement('style');
  css.textContent = `#mob .bk-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:6px;margin:6px 0 10px}
#mob .bk-ck{display:flex!important;align-items:flex-start;gap:10px;text-align:start;padding:8px 10px;border:1px solid var(--border,#e2e8f0);border-radius:10px;margin:6px 0;cursor:pointer;font-weight:400}
#mob .bk-ck.dis{opacity:.55}#mob .bk-ck input{width:18px!important;height:18px;min-height:0!important;flex:none;margin:2px 0 0;padding:0}
#mob .bk-ck span{display:flex;flex-direction:column;gap:2px;min-width:0}#mob .bk-ck b{font-weight:600;overflow-wrap:anywhere}#mob .bk-ck small{color:var(--gray-500,#64748b);font-size:12px}
#mob .bk-b{display:inline-block;margin-inline-start:4px;padding:1px 7px;border-radius:999px;font-size:11px;background:#e2e8f0;color:#334155}#mob .bk-b.g{background:#dcfce7;color:#166534}#mob .bk-b.o{background:#ffedd5;color:#9a3412}
#mob .bk-busy{display:flex;flex-direction:column;gap:4px;align-items:flex-start;padding:12px 14px;margin:0 0 12px;border-radius:12px;background:#eff6ff;border:1px solid #bfdbfe}
#mob .bk-warn{margin-top:6px;font-size:12.5px;color:#9a3412;display:flex;flex-direction:column;gap:2px}
#mob .bk-r{padding:8px 0;border-bottom:1px solid var(--border,#e2e8f0)}#mob .bk-r.e{color:#b91c1c}#mob .bk-r.s{color:#64748b}`;
  document.head.appendChild(css);
  window.BACKUP_UI = { version: '1' };
})();
