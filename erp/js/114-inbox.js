/* ============================================================
   📥 Inbox — incoming WhatsApp messages + the user's Outlook e-mails, inside ORBIT
   · WhatsApp: Meta posts every incoming message to a Power Automate flow which stores it in the SharePoint list WA_Inbox; ORBIT reads that list (📘 Receiving setup explains the 4 steps)
   · replies go out from the user's registered WhatsApp number (see 💬 Send via WhatsApp → ⚙ My WhatsApp number) and from his own mailbox
   · e-mail: Microsoft Graph (Mail.Read — Microsoft asks the user once)
   ============================================================ */
(function () {
  'use strict';
  if (window.ORBINBOX) return;
  const LSB = typeof LS_BASE !== 'undefined' ? LS_BASE : 'app';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const Q = s => document.querySelector(s);
  const jget = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || 'null') || d; } catch (e) { return d; } };
  const jset = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } };
  const digits = v => String(v || '').replace(/\D/g, '');
  const lc = v => String(v == null ? '' : v).trim().toLowerCase();
  const meK = () => { try { return lc((typeof orbMyEmail === 'function' && orbMyEmail()) || (currentUser && (currentUser.email || currentUser.username)) || 'user').replace(/[^a-z0-9@._-]/g, '_'); } catch (e) { return 'user'; } };
  const SEEN = () => LSB + '_inb_seen_' + meK(), OUT = () => LSB + '_inb_out_' + meK(), LN = LSB + '_inb_list', MK = () => LSB + '_inb_mail_' + meK();
  const listName = () => { try { return localStorage.getItem(LN) || 'WA_Inbox'; } catch (e) { return 'WA_Inbox'; } };
  const DK = LSB + '_inb_days', BK = LSB + '_inb_box', BL = LSB + '_inb_boxes';
  const S = { mode: 'in', days: +(jget(DK, 30)) || 30, box: (() => { try { return localStorage.getItem(BK) || 'me'; } catch (e) { return 'me'; } })(), tab: 'all', wa: [], mail: [], sentMail: [], sentLoaded: false, sel: null, waLoaded: false, mailLoaded: false, loading: false, waErr: '', mailErr: '', q: '', all: false, body: {}, known: null, t: 0 };
  const toast = (t, k) => { try { sectionToast(t, k || 'info'); } catch (e) { } };
  const getF = (f, n) => { if (f[n] !== undefined) return f[n]; const t = lc(n).replace(/_/g, ''); for (const k in f) if (lc(k).replace(/_/g, '') === t) return f[k]; return undefined; };
  const reg = () => { try { return window.ORBWA && ORBWA.getReg ? ORBWA.getReg() : null; } catch (e) { return null; } };
  const myNum = () => { const r = reg(); return r && r.num ? digits(r.num) : ''; };
  const fmtT = d => { if (!d || isNaN(d)) return ''; const n = new Date(), same = d.toDateString() === n.toDateString(); return same ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }) + (d.getFullYear() !== n.getFullYear() ? ' ' + d.getFullYear() : '') + ' ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); };
  const seen = () => new Set(jget(SEEN(), []));
  const markSeen = ids => { const s = seen(); ids.forEach(i => s.add(String(i))); jset(SEEN(), [...s].slice(-4000)); };

  /* ---------------- WhatsApp (SharePoint list WA_Inbox) ---------------- */
  async function loadWA() {
    const token = typeof getGlobalAccessToken === 'function' ? getGlobalAccessToken() : '', site = typeof getGlobalSiteUrl === 'function' ? getGlobalSiteUrl() : '';
    if (!token || !site) throw new Error('Sign-in / Site URL is not ready.');
    const r = await resolveIds(site, listName(), token), items = await fetchAllItems(r.siteId, r.listId, token);
    const arr = items.map(it => { const f = it.fields || {}, t = new Date(getF(f, 'WA_Time') || it.createdDateTime || 0);
      return { id: String(getF(f, 'Title') || it.id), from: digits(getF(f, 'WA_From')), name: String(getF(f, 'WA_Name') || '').trim(), to: digits(getF(f, 'WA_To')), body: String(getF(f, 'WA_Body') || ''), type: lc(getF(f, 'WA_Type')) || 'text', media: String(getF(f, 'WA_MediaId') || ''), t: isNaN(t) ? new Date(0) : t, dir: 'in' }; }).filter(m => m.from).sort((a, b) => a.t - b.t);
    const fresh = S.known ? arr.filter(m => !S.known.has(m.id) && inMine(m)) : [];
    S.known = new Set(arr.map(m => m.id)); S.wa = arr; S.waLoaded = true; S.waErr = '';
    if (fresh.length) { const m = fresh[fresh.length - 1]; toast('💬 New WhatsApp from ' + (m.name || '+' + m.from) + (fresh.length > 1 ? ' (+' + (fresh.length - 1) + ' more)' : ''), 'info'); }
  }
  const inMine = m => { const n = myNum(); return S.all || !n || !m.to || m.to === n; };
  function convs() {
    const map = new Map(), sn = seen(), out = jget(OUT(), []);
    S.wa.filter(inMine).forEach(m => { let c = map.get(m.from); if (!c) { c = { k: 'wa', id: m.from, name: '', msgs: [], unread: 0 }; map.set(m.from, c); } if (m.name) c.name = m.name; c.msgs.push(m); if (!sn.has(m.id)) c.unread++; });
    out.forEach(o => { const c = map.get(o.to); if (c) c.msgs.push({ id: 'o' + o.t, from: o.to, body: o.body, type: 'text', t: new Date(o.t), dir: 'out', ok: o.ok, err: o.err }); });
    map.forEach(c => { c.msgs.sort((a, b) => a.t - b.t); c.last = c.msgs[c.msgs.length - 1]; c.t = c.last ? c.last.t : new Date(0); c.title = c.name || '+' + c.id; });
    return [...map.values()].sort((a, b) => b.t - a.t);
  }
  /* true / false = the 24-hour reply window of this number is open / closed, null = not known yet */
  function windowOpen(to) { if (!S.waLoaded) return null; const n = digits(to); let last = 0; S.wa.forEach(m => { if (m.from === n && inMine(m) && +m.t > last) last = +m.t; }); return last ? (Date.now() - last) < 86400000 : false; }
  const typeLbl = m => ({ text: '', image: '📷 Image', document: '📎 Document', audio: '🎤 Voice message', video: '🎬 Video', sticker: 'Sticker', location: '📍 Location', contacts: '👤 Contact', button: 'Button reply', interactive: 'Reply' }[m.type] || '');

  /* ---------------- e-mail (Microsoft Graph) ---------------- */
  const shared = () => S.box && S.box !== 'me';
  const base = () => shared() ? 'users/' + encodeURIComponent(S.box) : 'me';
  async function mailTok(send) {
    const app = await ms_init(), acct = ms_activeAcct(app); if (!acct) throw new Error('Sign in to Microsoft 365 first (Tools → Re-login).');
    if (send && !shared()) return mailSend_graphToken();
    const sc = 'https://graph.microsoft.com/Mail.' + (send ? 'Send' : 'Read') + (shared() ? '.Shared' : ''), req = { scopes: [sc] };
    try { return (await app.acquireTokenSilent({ ...req, account: acct })).accessToken; } catch (e) { return (await app.acquireTokenPopup({ ...req, account: acct })).accessToken; }   // Microsoft asks once for the Mail.Read (and, for a shared mailbox, Mail.Read.Shared) permission
  }
  const since = () => new Date(Date.now() - S.days * 86400000);
  /* all messages of the chosen period (newest first), up to 300 */
  async function gpaged(url, tok) { let out = [], u = url; while (u && out.length < 300) { const j = await gget(u, tok); out = out.concat(j.value || []); u = j['@odata.nextLink']; } return out; }
  async function loadMail() {
    const tok = await mailTok(), j = { value: await gpaged('https://graph.microsoft.com/v1.0/' + base() + '/mailFolders/inbox/messages?$top=100&$filter=receivedDateTime ge ' + since().toISOString() + '&$orderby=receivedDateTime desc&$select=id,subject,from,receivedDateTime,bodyPreview,isRead,webLink', tok) };
    S.mail = (j.value || []).map(m => ({ k: 'mail', id: m.id, subject: m.subject || '(no subject)', from: m.from && m.from.emailAddress ? (m.from.emailAddress.name || m.from.emailAddress.address) : '', addr: m.from && m.from.emailAddress ? m.from.emailAddress.address : '', t: new Date(m.receivedDateTime), prev: m.bodyPreview || '', read: !!m.isRead, link: m.webLink || '' }));
    S.mailLoaded = true; S.mailErr = ''; jset(MK(), 1);
  }
  async function loadSent() {
    const tok = await mailTok(), j = { value: await gpaged('https://graph.microsoft.com/v1.0/' + base() + '/mailFolders/sentitems/messages?$top=100&$filter=sentDateTime ge ' + since().toISOString() + '&$orderby=sentDateTime desc&$select=id,subject,toRecipients,sentDateTime,bodyPreview,webLink', tok) };
    S.sentMail = (j.value || []).map(m => { const to = (m.toRecipients || []).map(x => x.emailAddress && (x.emailAddress.name || x.emailAddress.address)).filter(Boolean).join(', '); return { k: 'ms', id: m.id, subject: m.subject || '(no subject)', from: 'To: ' + (to || '—'), addr: '', t: new Date(m.sentDateTime), prev: m.bodyPreview || '', read: true, link: m.webLink || '', sent: true }; });
    S.sentLoaded = true; S.mailErr = ''; jset(MK(), 1);
  }
  /* what ORBIT sent by WhatsApp: replies from the Inbox and reports from 💬 Send via WhatsApp */
  function logOut(o) { const a = jget(OUT(), []); a.push({ to: digits(o.to), name: o.name || '', body: o.body || '', file: o.file || '', t: o.t || Date.now(), ok: o.ok !== false, err: o.err || '' }); jset(OUT(), a.slice(-400)); }
  const nameOf = n => { const m = S.wa.find(x => x.from === n && x.name); return m ? m.name : ''; };
  async function mailBody(id) {
    if (S.body[id]) return S.body[id]; const tok = await mailTok(), j = await gget('https://graph.microsoft.com/v1.0/' + base() + '/messages/' + encodeURIComponent(id) + '?$select=body,toRecipients,ccRecipients', tok, { Prefer: 'outlook.body-content-type="html"' });
    const names = a => (a || []).map(x => x.emailAddress && (x.emailAddress.name || x.emailAddress.address)).filter(Boolean).join(', ');
    return (S.body[id] = { html: j.body && j.body.content || '', isHtml: !j.body || j.body.contentType !== 'text', to: names(j.toRecipients), cc: names(j.ccRecipients) });
  }

  /* ---------------- load / badge ---------------- */
  async function refresh(quiet) {
    if (S.loading) return; S.loading = true; if (!quiet) paint();
    try { await loadWA(); } catch (e) { S.waErr = e.message || String(e); }
    if (S.tab !== 'wa' && (jget(MK(), 0) || S.mailLoaded || S.tab === 'mail')) { try { if (S.mode === 'sent') await loadSent(); else await loadMail(); } catch (e) { S.mailErr = e.message || String(e); } }
    S.loading = false; S.t = Date.now(); badge(); if (Q('#view-inb.active') || !quiet) paint();
  }
  function unreadN() { const sn = seen(); return convs().reduce((a, c) => a + c.unread, 0) + S.mail.filter(m => !m.read && !sn.has('m' + m.id)).length; }
  function badge() { const b = Q('#inbBadge'); if (!b) return; const n = unreadN(); b.textContent = n > 99 ? '99+' : n; b.style.display = n ? '' : 'none'; }

  /* ---------------- screen ---------------- */
  function items() {
    const sn = seen(), q = lc(S.q); let L = [];
    const from = +since();
    if (S.mode === 'sent') {
      L = (S.tab === 'mail' ? [] : jget(OUT(), [])).filter(o => o.t >= from).map(o => ({ k: 'wo', id: String(o.t), title: 'To: ' + (o.name || nameOf(o.to) || '+' + o.to), sub: (o.ok === false ? '✘ not sent — ' : '') + (o.file ? '📎 ' + o.file + ' · ' : '') + (o.body || ''), t: new Date(o.t), unread: 0, ic: '💬' }))
        .concat((S.tab === 'wa' ? [] : S.sentMail).map(m => ({ k: 'ms', id: m.id, title: m.from, sub: m.subject + ' — ' + m.prev, t: m.t, unread: 0, ic: '✉' })));
      if (q) L = L.filter(x => lc(x.title + ' ' + x.sub).includes(q)); return L.sort((a, b) => b.t - a.t);
    }
    if (S.tab !== 'mail') L = L.concat(convs().filter(c => +c.t >= from).map(c => ({ k: 'wa', id: c.id, title: c.title, sub: (c.last ? (c.last.dir === 'out' ? 'You: ' : '') + (c.last.body || typeLbl(c.last) || '…') : ''), t: c.t, unread: c.unread })));
    if (S.tab !== 'wa') L = L.concat(S.mail.map(m => ({ k: 'mail', id: m.id, title: m.from || m.addr, sub: m.subject + ' — ' + m.prev, t: m.t, unread: (!m.read && !sn.has('m' + m.id)) ? 1 : 0 })));
    if (q) L = L.filter(x => lc(x.title + ' ' + x.sub).includes(q)); return L.sort((a, b) => b.t - a.t);
  }
  function listHtml() {
    const L = items(); if (!L.length) return '<div class="ib-empty">' + (S.loading ? '⏳ Loading…' : 'No messages here yet.') + '</div>';
    return L.map(x => `<div class="ib-it${x.unread ? ' un' : ''}${S.sel && S.sel.k === x.k && S.sel.id === x.id ? ' on' : ''}" data-k="${x.k}" data-id="${esc(x.id)}"><div class="ib-ic">${x.ic || (x.k === 'wa' ? '💬' : '✉')}</div><div class="ib-tx"><div class="ib-t1"><b>${esc(x.title)}</b><span>${esc(fmtT(x.t))}</span></div><div class="ib-t2">${esc(String(x.sub).slice(0, 120))}</div></div>${x.unread ? `<i class="ib-n">${x.unread}</i>` : ''}</div>`).join('');
  }
  function waPane(c) {
    const w = windowOpen(c.id), r = reg(), ok = r && r.num;
    const msgs = c.msgs.map(m => `<div class="ib-m ${m.dir}"><div class="ib-b">${typeLbl(m) ? `<div class="ib-ty">${typeLbl(m)}${m.media ? ' · file not stored' : ''}</div>` : ''}${esc(m.body).replace(/\n/g, '<br>')}${m.dir === 'out' && m.ok === false ? `<div class="ib-er">✘ ${esc(m.err || 'not sent')}</div>` : ''}<span>${esc(fmtT(m.t))}</span></div></div>`).join('');
    return `<div class="ib-ph"><div><b>${esc(c.title)}</b><div class="ib-s">+${esc(c.id)} · WhatsApp${w === true ? ' · <span style="color:#16a34a">reply window open</span>' : w === false ? ' · <span style="color:#b45309">24 h window closed — only a template can be sent</span>' : ''}</div></div></div>
      <div class="ib-ms" id="ibMs">${msgs}</div>
      <div class="ib-rp">${ok ? `<textarea id="ibTx" rows="2" placeholder="Reply from +${esc(digits(r.num))}…"></textarea><button type="button" class="success" data-a="wsend">Send</button>` : '<div class="ib-s">To reply, register your WhatsApp number: 💬 Send via WhatsApp → ⚙ My WhatsApp number. <button type="button" class="secondary small" data-a="reg">⚙ Register</button></div>'}</div><div class="ib-s" id="ibSt"></div>`;
  }
  function woPane(id) {
    const o = jget(OUT(), []).find(x => String(x.t) === id); if (!o) return '<div class="ib-empty">Select a message on the left.</div>'; const nm = o.name || nameOf(o.to) || '';
    return `<div class="ib-ph"><div><b>To: ${esc(nm || '+' + o.to)}</b><div class="ib-s">+${esc(o.to)} · WhatsApp · ${esc(new Date(o.t).toLocaleString('en-GB'))}</div></div></div><div class="ib-ms"><div class="ib-m out"><div class="ib-b">${o.file ? `<div class="ib-ty">📎 ${esc(o.file)}</div>` : ''}${esc(o.body).replace(/\n/g, '<br>')}${o.ok === false ? `<div class="ib-er">✘ ${esc(o.err || 'not sent')}</div>` : `<div class="ib-s">✔ accepted by WhatsApp</div>`}<span>${esc(fmtT(new Date(o.t)))}</span></div></div></div>`;
  }
  async function mailPane(m) {
    let b; try { b = await mailBody(m.id); } catch (e) { return `<div class="ib-ph"><b>${esc(m.subject)}</b></div><div class="ib-er" style="padding:12px">✘ ${esc(e.message)}</div>`; }
    const doc = b.isHtml ? b.html : '<pre style="white-space:pre-wrap;font:13px Segoe UI,Arial">' + esc(b.html) + '</pre>';
    return `<div class="ib-ph"><div><b>${esc(m.subject)}</b><div class="ib-s">${m.sent ? '' : 'From <b>' + esc(m.from) + '</b> &lt;' + esc(m.addr) + '&gt; · '}${esc(m.t.toLocaleString('en-GB'))}<br>To ${esc(b.to)}${b.cc ? ' · Cc ' + esc(b.cc) : ''}</div></div>${m.link ? `<a class="ib-lk" href="${esc(m.link)}" target="_blank" rel="noopener">Open in Outlook ↗</a>` : ''}</div>
      <iframe class="ib-fr" sandbox="allow-popups" referrerpolicy="no-referrer" srcdoc="${esc('<base target="_blank"><style>body{font:13px Segoe UI,Arial,sans-serif;margin:12px;word-wrap:break-word}img{max-width:100%;height:auto}</style>' + doc)}"></iframe>
      ${m.sent ? '' : `<div class="ib-rp"><textarea id="ibTx" rows="3" placeholder="Reply to ${esc(m.from)}…"></textarea><button type="button" class="success" data-a="msend">Reply</button></div><div class="ib-s" id="ibSt"></div>`}`;
  }
  async function paneHtml() {
    if (!S.sel) return '<div class="ib-empty">Select a message on the left.</div>';
    if (S.sel.k === 'wa') { const c = convs().find(x => x.id === S.sel.id); if (!c) return '<div class="ib-empty">Select a message on the left.</div>'; markSeen(c.msgs.filter(m => m.dir === 'in').map(m => m.id)); badge(); return waPane(c); }
    if (S.sel.k === 'wo') return woPane(S.sel.id);
    const m = (S.sel.k === 'ms' ? S.sentMail : S.mail).find(x => x.id === S.sel.id); if (!m) return '<div class="ib-empty">Select a message on the left.</div>'; if (!m.sent) { markSeen(['m' + m.id]); badge(); } return mailPane(m);
  }
  let _pn = 0;
  async function paint() {
    const v = Q('#ibBody'); if (!v) return; const ps = ++_pn;
    const tabs = [['all', S.mode === 'sent' ? '📤 All' : '📥 All'], ['wa', '💬 WhatsApp'], ['mail', '✉ E-mail']].map(([k, l]) => `<button type="button" data-tab="${k}" class="${S.tab === k ? 'on' : ''}">${l}</button>`).join('');
    const err = [(S.tab === 'all' || S.tab === 'wa') && S.waErr ? 'WhatsApp: ' + S.waErr + ' — open 📘 Receiving setup if the WA_Inbox list does not exist yet.' : '', S.tab !== 'wa' && S.mailErr ? 'E-mail: ' + S.mailErr : ''].filter(Boolean);
    const loaded = S.mode === 'sent' ? S.sentLoaded : S.mailLoaded;
    const mailHint = S.tab !== 'wa' && !loaded && !S.mailErr ? '<div class="ib-hint">✉ Press <b>Load my e-mails</b> — Microsoft asks once for permission to read your mailbox.</div>' : '';
    const per = [[1, 'Today'], [7, 'Last 7 days'], [30, 'Last 30 days (max)']].map(([d, l]) => `<option value="${d}"${S.days === d ? ' selected' : ''}>${l}</option>`).join('');
    const boxes = jget(BL, []), box = ['<option value="me">My mailbox</option>'].concat(boxes.map(b => `<option value="${esc(b)}"${S.box === b ? ' selected' : ''}>${esc(b)}</option>`), '<option value="+">➕ Add a shared mailbox…</option>').join('');
    const hd = `<div class="ib-tabs"><button type="button" class="success small" data-a="new">✉ New e-mail</button>${tabs}<input type="search" id="ibQ" placeholder="Search…" value="${esc(S.q)}">${S.mode === 'sent' ? '' : '<button type="button" class="secondary small ib-ol" data-a="markall">✔ Mark all read</button>'}${S.mode !== 'sent' && typeof isAdmin === 'function' && isAdmin() ? `<label class="ib-s"><input type="checkbox" data-a="all"${S.all ? ' checked' : ''}> all numbers</label>` : ''}<span class="ib-sp"></span>
      <label class="ib-sel"><span>📅</span><select id="ibDays" title="Period">${per}</select></label><label class="ib-sel"><span>📬</span><select id="ibBox" title="Mailbox">${box}</select></label>
      ${S.tab !== 'wa' && !loaded ? '<button type="button" class="success small" data-a="loadmail">✉ Load my e-mails</button>' : ''}<button type="button" class="secondary small ib-ol" data-a="refresh">🔄 Refresh</button></div>${err.map(e => `<div class="ib-warn">${esc(e)}</div>`).join('')}${mailHint}`;
    const right = await paneHtml(); if (ps !== _pn) return;
    const keepQ = document.activeElement && document.activeElement.id === 'ibQ', tx = Q('#ibTx') ? Q('#ibTx').value : '';
    v.innerHTML = hd + `<div class="ib-g"><div class="ib-l" id="ibL">${listHtml()}</div><div class="ib-r" id="ibR">${right}</div></div>`;
    if (tx && Q('#ibTx')) Q('#ibTx').value = tx; if (keepQ && Q('#ibQ')) { const x = Q('#ibQ'); x.focus(); x.setSelectionRange(x.value.length, x.value.length); }
    const ms = Q('#ibMs'); if (ms) ms.scrollTop = ms.scrollHeight;
  }

  /* ---------------- actions ---------------- */
  const st = (t, bad) => { const e = Q('#ibSt'); if (e) e.innerHTML = t ? `<span style="color:${bad ? '#dc2626' : '#16a34a'}">${t}</span>` : ''; };
  async function waSend() {
    const tx = Q('#ibTx'), t = tx && tx.value.trim(); if (!t || !S.sel) return; const r = reg(), to = S.sel.id; st('⏳ Sending…'); const rec = { to, body: t, t: Date.now() };
    try { await ORBWA.sendText(r, to, t); logOut(rec); tx.value = ''; try { addActivity('whatsapp', 'WhatsApp reply → +' + to); } catch (e) { } await paint(); st('✔ Accepted by WhatsApp — sent from +' + digits(r.num)); }
    catch (e) { st('✘ ' + esc(e.message) + (windowOpen(to) === false ? ' — the 24 h window is closed; ask them to write to the number first, or send your approved template.' : ''), true); }
  }
  async function mailSend() {
    const tx = Q('#ibTx'), t = tx && tx.value.trim(); if (!t || !S.sel) return; st('⏳ Sending…');
    try { const tok = await mailTok(true), r = await fetch('https://graph.microsoft.com/v1.0/' + base() + '/messages/' + encodeURIComponent(S.sel.id) + '/reply', { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify({ comment: t }) });
      if (!r.ok) { let m = ''; try { m = (await r.json()).error.message; } catch (e) { } throw new Error('HTTP ' + r.status + (m ? ': ' + m : '')); } tx.value = ''; st('✔ Reply sent'); }
    catch (e) { st('✘ ' + esc(e.message), true); }
  }
  /* ---------------- write a new e-mail ---------------- */
  const MAXATT = 3 * 1024 * 1024;
  function compose(pre) {
    pre = pre || {}; const old = Q('#ibNew'); if (old) old.remove(); cssNew();
    const me = (() => { try { return (typeof orbMyEmail === 'function' && orbMyEmail()) || ''; } catch (e) { return ''; } })();
    const meName = (() => { try { return (currentUser && (currentUser.displayName || currentUser.username)) || ''; } catch (e) { return ''; } })();
    const book = (() => { try { return ((typeof users !== 'undefined' && users.list) || []).filter(u => u.email && /@/.test(u.email)).map(u => ({ e: String(u.email).trim(), n: String(u.displayName || u.username || '').trim() })); } catch (e) { return []; } })();
    const opts = book.map(u => `<option value="${esc(u.e)}">${esc(u.n)}</option>`).join('');
    const m = document.createElement('div'); m.id = 'ibNew'; m.dataset.modal = '1'; m.dataset.nohc = '1'; m.dataset.noct = '1'; m.style.cssText = 'position:fixed;inset:0;background:rgba(15,23,42,.55);z-index:2147483600;display:flex;align-items:center;justify-content:center;padding:16px';
    const ini = (meName || me || '?').trim().charAt(0).toUpperCase();
    m.innerHTML = `<div class="ib-card in-card"><div class="in-h0"><b>${pre.subject && /^re:/i.test(pre.subject) ? '↩ Reply' : '✉ New e-mail'}</b><button type="button" class="ghost small" data-n="x">✖ Close</button></div>
      <div class="in-from"><div class="in-av">${esc(ini)}</div><div><div class="in-lb">From</div><b>${esc(meName || 'Me')}</b> <span>&lt;${esc(me || 'your Microsoft 365 account')}&gt;</span></div><div class="in-tag">📤 saved in your Outlook Sent Items</div></div>
      <datalist id="ibDl">${opts}</datalist>
      <div class="in-row"><span class="in-k">To</span><div class="in-chips" data-f="to"><input type="text" id="inToI" list="ibDl" autocomplete="off" placeholder="Name or e-mail — press Enter"></div><button type="button" class="in-cc" data-n="cc"${pre.cc ? ' hidden' : ''}>+ Cc</button></div>
      <div class="in-row" id="inCcRow"${pre.cc ? '' : ' hidden'}><span class="in-k">Cc</span><div class="in-chips" data-f="cc"><input type="text" id="inCcI" list="ibDl" autocomplete="off" placeholder="Name or e-mail"></div></div>
      <input type="text" id="inSb" class="in-sb" placeholder="Subject" value="${esc(pre.subject || '')}">
      <textarea id="inBd" class="in-bd" placeholder="Write your message…">${esc(pre.body || '')}</textarea>
      <div class="in-drop" id="inDrop"><input type="file" id="inFl" multiple hidden><span class="in-di">📎</span><div><b>Attach files</b> — drop them here or <u>browse</u><div class="in-lb" id="inMeter">Up to 3 MB in total</div></div></div>
      <div class="in-files" id="inFiles"></div>
      <div class="in-ft"><button type="button" class="success in-send" data-n="send">✉ Send</button><button type="button" class="ghost" data-n="x">Cancel</button><div id="inSt" class="in-st"></div><span class="in-lb in-hk">Ctrl + Enter to send</span></div></div>`;
    document.body.appendChild(m); const q = i => m.querySelector(i), say = (t, bad) => { q('#inSt').innerHTML = t ? `<span style="color:${bad ? '#dc2626' : '#16a34a'}">${t}</span>` : ''; };
    const okA = t => typeof orbEmailOf === 'function' ? orbEmailOf(t) : (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(t) ? t : '');
    const nameOfA = a => { const u = book.find(x => lc(x.e) === lc(a)); return u && u.n ? u.n : ''; };
    /* ---- recipient chips ---- */
    const R = { to: [], cc: [] };
    function chips(f) { const box = q(`.in-chips[data-f=${f}]`), inp = box.querySelector('input'); box.querySelectorAll('.in-chip').forEach(c => c.remove());
      R[f].forEach((r, i) => { const c = document.createElement('span'); c.className = 'in-chip' + (r.a ? '' : ' bad'); c.title = r.a || 'No e-mail address found for “' + r.t + '”'; c.innerHTML = `<i>${esc((r.n || r.a || r.t).charAt(0).toUpperCase())}</i>${esc(r.n || r.a || r.t)}<button type="button" data-rm="${f}:${i}" title="Remove">✕</button>`; box.insertBefore(c, inp); }); }
    function add(f, v) { String(v || '').split(/[;,\n]+/).map(x => x.trim()).filter(Boolean).forEach(t => { const a = okA(t); if (a && R[f].some(r => lc(r.a) === lc(a))) return; R[f].push({ t, a, n: a ? nameOfA(a) : '' }); }); chips(f); }
    ['to', 'cc'].forEach(f => { const box = q(`.in-chips[data-f=${f}]`), inp = box.querySelector('input');
      inp.addEventListener('keydown', e => { if ((e.key === 'Enter' && !e.ctrlKey && !e.metaKey) || e.key === ';' || e.key === ',' || e.key === 'Tab' && inp.value.trim()) { if (inp.value.trim()) { e.preventDefault(); add(f, inp.value); inp.value = ''; } else if (e.key === 'Enter') e.preventDefault(); }
        else if (e.key === 'Backspace' && !inp.value && R[f].length) { R[f].pop(); chips(f); } });
      inp.addEventListener('change', () => { if (inp.value.includes('@')) { add(f, inp.value); inp.value = ''; } });
      inp.addEventListener('blur', () => { if (inp.value.trim()) { add(f, inp.value); inp.value = ''; } });
      inp.addEventListener('paste', e => { const t = (e.clipboardData || window.clipboardData).getData('text'); if (/[;,\n]/.test(t)) { e.preventDefault(); add(f, t); } });
      box.addEventListener('click', e => { if (!e.target.closest('button')) inp.focus(); }); });
    add('to', pre.to); add('cc', pre.cc);
    /* ---- attachments ---- */
    let FL = []; const kb = n => n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
    const ico = f => /image\//.test(f.type) ? '🖼' : /pdf/.test(f.type) ? '📕' : /sheet|excel|csv/.test(f.type + f.name) ? '📊' : /word|document/.test(f.type) ? '📝' : '📄';
    function files() { const tot = FL.reduce((a, f) => a + f.size, 0), pct = Math.min(100, Math.round(tot / MAXATT * 100));
      q('#inFiles').innerHTML = FL.map((f, i) => `<span class="in-file"><b>${ico(f)}</b>${esc(f.name)} <em>${kb(f.size)}</em><button type="button" data-rf="${i}" title="Remove">✕</button></span>`).join('');
      q('#inMeter').innerHTML = FL.length ? `<span class="in-bar"><span style="width:${pct}%;background:${tot > MAXATT ? '#dc2626' : '#16a34a'}"></span></span> ${kb(tot)} of 3 MB${tot > MAXATT ? ' — too large' : ''}` : 'Up to 3 MB in total'; }
    const addF = list => { [...(list || [])].forEach(f => { if (!FL.some(x => x.name === f.name && x.size === f.size)) FL.push(f); }); files(); };
    const dz = q('#inDrop'); dz.addEventListener('click', () => q('#inFl').click()); q('#inFl').addEventListener('change', e => { addF(e.target.files); e.target.value = ''; });
    ['dragenter', 'dragover'].forEach(k => m.addEventListener(k, e => { e.preventDefault(); dz.classList.add('on'); })); ['dragleave', 'drop'].forEach(k => m.addEventListener(k, e => { e.preventDefault(); if (k === 'drop' || e.target === m) dz.classList.remove('on'); }));
    m.addEventListener('drop', e => { if (e.dataTransfer && e.dataTransfer.files.length) addF(e.dataTransfer.files); });
    const send = async () => {
      ['to', 'cc'].forEach(f => { const i = q(`.in-chips[data-f=${f}] input`); if (i.value.trim()) { add(f, i.value); i.value = ''; } });
      const bad = R.to.concat(R.cc).filter(r => !r.a).map(r => r.t), to = { out: [...new Set(R.to.filter(r => r.a).map(r => r.a))] }, cc = { out: [...new Set(R.cc.filter(r => r.a).map(r => r.a))] }, sb = q('#inSb').value.trim(), bd = q('#inBd').value;
      if (bad.length) return say('No e-mail address found for: ' + esc(bad.join(', ')) + ' — remove the red chip(s).', true); if (!to.out.length) return say('Add at least one recipient in “To”.', true); if (!sb && !bd.trim()) return say('Write a subject or a message.', true);
      if (FL.reduce((a, f) => a + f.size, 0) > MAXATT) return say('The attachments are over 3 MB — remove some files.', true);
      const btn = q('[data-n=send]'); btn.disabled = true; say('⏳ Sending…');
      try { const att = []; for (const f of FL) att.push({ '@odata.type': '#microsoft.graph.fileAttachment', name: f.name, contentType: f.type || 'application/octet-stream', contentBytes: await new Promise((ok, no) => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result).split(',')[1] || ''); fr.onerror = () => no(fr.error); fr.readAsDataURL(f); }) });
        const tok = await mailSend_graphToken(), body = { message: { subject: sb || '(no subject)', body: { contentType: 'Text', content: bd }, toRecipients: to.out.map(a => ({ emailAddress: { address: a } })), ccRecipients: cc.out.map(a => ({ emailAddress: { address: a } })) }, saveToSentItems: true }; if (att.length) body.message.attachments = att;
        const r = await fetch('https://graph.microsoft.com/v1.0/me/sendMail', { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        if (!r.ok) { let t = ''; try { t = (await r.json()).error.message; } catch (e) { } throw new Error('Microsoft Graph said HTTP ' + r.status + (t ? ': ' + t : '') + (r.status === 403 ? ' — the Mail.Send permission is missing.' : '')); }
        try { addActivity('email', 'E-mail → ' + to.out.join('; ') + ' · ' + (sb || '(no subject)')); } catch (e) { } say('✔ Sent to ' + esc(to.out.join(', '))); S.sentLoaded = false; setTimeout(() => { m.remove(); toast('✔ E-mail sent', 'ok'); if (S.mode === 'sent') refresh(true); }, 900); }
      catch (e) { btn.disabled = false; say('✘ ' + esc(e.message), true); } };
    m.addEventListener('click', e => {
      if (e.target === m || e.target.closest('[data-n="x"]')) return m.remove();
      const rm = e.target.closest('[data-rm]'); if (rm) { const [f, i] = rm.dataset.rm.split(':'); R[f].splice(+i, 1); chips(f); return; }
      const rf = e.target.closest('[data-rf]'); if (rf) { e.stopPropagation(); FL.splice(+rf.dataset.rf, 1); files(); return; }
      if (e.target.closest('[data-n="cc"]')) { q('#inCcRow').hidden = false; e.target.closest('[data-n="cc"]').hidden = true; q('#inCcI').focus(); return; }
      if (e.target.closest('[data-n="send"]')) send(); });
    m.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(); } if (e.key === 'Escape') m.remove(); });
    if (window.ORBSW && ORBSW.scan) ORBSW.scan(); setTimeout(() => (R.to.length ? q('#inSb') : q('#inToI')).focus(), 50);
  }
  function cssNew() {
    if (Q('#inCss')) return; const s = document.createElement('style'); s.id = 'inCss'; s.textContent = `
#ibNew .in-card{background:var(--card,#fff);color:var(--text,#0f172a);border-radius:16px;width:min(760px,100%);font-size:13.5px}
#ibNew .sw-body{display:flex;flex-direction:column;gap:10px;padding:16px 20px 0!important}
#ibNew .in-from{display:flex;align-items:center;gap:12px;padding:10px 12px;border-radius:12px;background:linear-gradient(120deg,rgba(14,165,233,.09),rgba(99,102,241,.07));border:1px solid rgba(14,165,233,.22)}
#ibNew .in-from span{color:#64748b}#ibNew .in-av{width:36px;height:36px;border-radius:50%;flex:none;display:flex;align-items:center;justify-content:center;font-weight:800;color:#fff;background:linear-gradient(135deg,#0ea5e9,#6366f1)}
#ibNew .in-tag{margin-left:auto;font-size:11.5px;color:#0369a1;background:rgba(255,255,255,.7);border-radius:999px;padding:3px 10px;white-space:nowrap}
#ibNew .in-lb{font-size:11px;color:#64748b;font-weight:600;letter-spacing:.2px}
#ibNew .in-row{display:flex;align-items:flex-start;gap:10px;border-bottom:1px solid var(--border,#e2e8f0);padding:4px 0 6px}
#ibNew .in-k{width:30px;flex:none;font-weight:700;color:#475569;padding-top:8px}
#ibNew .in-chips{flex:1;display:flex;flex-wrap:wrap;gap:6px;align-items:center;min-height:36px;cursor:text}
#ibNew .in-chips input{flex:1;min-width:180px;border:0!important;outline:0;background:transparent!important;padding:6px 2px!important;margin:0!important;font:inherit;color:inherit;box-shadow:none!important}
#ibNew .in-chip{display:inline-flex;align-items:center;gap:6px;background:#eef2ff;color:#3730a3;border:1px solid #c7d2fe;border-radius:999px;padding:3px 4px 3px 4px;font-weight:600;font-size:12.5px;max-width:100%}
#ibNew .in-chip i{font-style:normal;width:20px;height:20px;border-radius:50%;background:#6366f1;color:#fff;display:inline-flex;align-items:center;justify-content:center;font-size:11px}
#ibNew .in-chip.bad{background:#fef2f2;color:#b91c1c;border-color:#fecaca}#ibNew .in-chip.bad i{background:#dc2626}
#ibNew .in-chip button,#ibNew .in-file button{all:unset;cursor:pointer;width:18px;height:18px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;font-size:10px;color:inherit;opacity:.7}#ibNew .in-chip button:hover,#ibNew .in-file button:hover{background:rgba(0,0,0,.1);opacity:1}
#ibNew .in-cc{all:unset;cursor:pointer;color:#4f46e5;font-weight:700;font-size:12.5px;padding:8px 6px}
#ibNew .in-sb{border:0!important;border-bottom:1px solid var(--border,#e2e8f0)!important;border-radius:0!important;padding:10px 2px!important;margin:0!important;font:600 17px/1.3 "Segoe UI",system-ui,sans-serif!important;background:transparent!important;color:inherit;outline:0;box-shadow:none!important}
#ibNew .in-sb:focus{border-bottom-color:#6366f1!important}
#ibNew .in-bd{flex:1;min-height:180px;resize:vertical;border:1px solid var(--border,#e2e8f0)!important;border-radius:12px!important;padding:12px 14px!important;margin:0!important;font:14px/1.55 "Segoe UI",system-ui,sans-serif!important;background:var(--card,#fff)!important;color:inherit;outline:0}
#ibNew .in-bd:focus,#ibNew .in-row:focus-within{border-color:#818cf8!important;box-shadow:0 0 0 3px rgba(99,102,241,.12)!important}#ibNew .in-row:focus-within{box-shadow:none!important}
#ibNew .in-drop{display:flex;align-items:center;gap:12px;border:2px dashed #cbd5e1;border-radius:12px;padding:10px 14px;cursor:pointer;color:#475569;transition:.15s}
#ibNew .in-drop:hover,#ibNew .in-drop.on{border-color:#6366f1;background:rgba(99,102,241,.06);color:#3730a3}#ibNew .in-di{font-size:22px}
#ibNew .in-bar{display:inline-block;width:120px;height:6px;border-radius:999px;background:#e2e8f0;vertical-align:middle;overflow:hidden;margin-right:6px}#ibNew .in-bar span{display:block;height:100%;border-radius:999px}
#ibNew .in-files{display:flex;flex-wrap:wrap;gap:6px}#ibNew .in-files:empty{display:none}
#ibNew .in-file{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--border,#e2e8f0);background:var(--gray-50,#f8fafc);border-radius:10px;padding:5px 6px 5px 9px;font-size:12.5px;max-width:100%}#ibNew .in-file em{font-style:normal;color:#64748b;font-size:11.5px}
#ibNew .in-ft{position:sticky;bottom:0;display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:4px -20px 0;padding:12px 20px;background:var(--card,#fff);border-top:1px solid var(--border,#e2e8f0)}
#ibNew .in-send{padding:9px 22px!important;font-size:14px!important;border-radius:10px!important}#ibNew .in-st{flex:1;min-width:120px;font-size:12.5px}#ibNew .in-hk{margin-left:auto}
@media (max-width:600px){#ibNew .in-tag,#ibNew .in-hk{display:none}}
html.dark #ibNew .in-chip,body.dark-mode #ibNew .in-chip{background:#312e81;color:#e0e7ff;border-color:#4338ca}`; document.head.appendChild(s);
  }
  function setup() {
    const old = Q('#ibSetup'); if (old) old.remove(); const m = document.createElement('div'); m.id = 'ibSetup'; m.dataset.modal = '1'; m.dataset.nohc = '1'; m.dataset.noct = '1'; m.style.cssText = 'position:fixed;inset:0;background:rgba(15,23,42,.55);z-index:2147483600;display:flex;align-items:center;justify-content:center;padding:16px';
    const code = s => `<code style="background:rgba(100,116,139,.15);padding:1px 5px;border-radius:5px;word-break:break-all">${s}</code>`;
    m.innerHTML = `<div class="ib-card" data-nohc data-noct style="background:var(--card,#fff);color:var(--text,#0f172a);border-radius:14px;width:min(760px,100%);max-height:92vh;overflow:auto;padding:16px 20px;font-size:13px;line-height:1.55"><div style="display:flex;align-items:center;margin-bottom:6px"><b style="flex:1;font-size:16px">📘 Receiving WhatsApp messages in ORBIT — one-time setup (admin)</b><button type="button" class="ghost small" data-a="sx">✖ Close</button></div>
      <p>WhatsApp sends every incoming message to a web address (webhook). ORBIT has no server, so a <b>Power Automate flow</b> receives it and saves it in a <b>SharePoint list</b> that this page reads.</p>
      <b>1 · SharePoint list</b> named ${code(esc(listName()))} (same site as the other ORBIT lists). Keep <b>Title</b> and add these columns (all “Single line of text”, except WA_Body = “Multiple lines of text”): ${code('WA_From')} ${code('WA_Name')} ${code('WA_To')} ${code('WA_Body')} ${code('WA_Type')} ${code('WA_MediaId')} ${code('WA_Time')}
      <p><b>2 · Flow</b> in Power Automate → Create → Instant cloud flow → trigger <b>When an HTTP request is received</b> (Who can trigger: <i>Anyone</i>; leave Method empty). Then:</p>
      <ol style="margin:4px 0 8px 18px;padding:0"><li><b>Condition</b>: ${code("triggerOutputs()?['queries']?['hub.mode']")} is equal to ${code('subscribe')}.</li>
      <li><b>Yes</b> → <b>Response</b>: Status 200, Body ${code("@{triggerOutputs()?['queries']?['hub.challenge']}")} (this lets Meta verify the address).</li>
      <li><b>No</b> → first a <b>Response</b> (Status 200, empty body), then <b>Apply to each</b> on ${code("@coalesce(triggerBody()?['entry']?[0]?['changes']?[0]?['value']?['messages'], json('[]'))")} → <b>Create item</b> in ${code(esc(listName()))}:
        <ul style="margin:3px 0 3px 16px"><li>Title: ${code("@{items('Apply_to_each')?['id']}")}</li><li>WA_From: ${code("@{items('Apply_to_each')?['from']}")} · WA_Type: ${code("@{items('Apply_to_each')?['type']}")}</li>
        <li>WA_Name: ${code("@{triggerBody()?['entry']?[0]?['changes']?[0]?['value']?['contacts']?[0]?['profile']?['name']}")}</li><li>WA_To: ${code("@{triggerBody()?['entry']?[0]?['changes']?[0]?['value']?['metadata']?['display_phone_number']}")}</li>
        <li>WA_Body: ${code("@{coalesce(items('Apply_to_each')?['text']?['body'], items('Apply_to_each')?['image']?['caption'], items('Apply_to_each')?['document']?['caption'], '')}")}</li>
        <li>WA_MediaId: ${code("@{coalesce(items('Apply_to_each')?['image']?['id'], items('Apply_to_each')?['document']?['id'], items('Apply_to_each')?['audio']?['id'], items('Apply_to_each')?['video']?['id'], '')}")}</li>
        <li>WA_Time: ${code("@{addSeconds('1970-01-01T00:00:00Z', int(items('Apply_to_each')?['timestamp']))}")}</li></ul></li></ol>
      Save the flow and copy the <b>HTTP POST URL</b> it shows.
      <p><b>3 · Meta</b> → developers.facebook.com → your app → WhatsApp → <b>Configuration</b> → Webhook: <i>Callback URL</i> = the flow URL, <i>Verify token</i> = any word (the Yes-branch above answers the check) → <b>Verify and save</b>, then under <i>Webhook fields</i> subscribe to <b>messages</b>.</p>
      <p><b>4 · Test</b>: send “hi” from your phone to the WhatsApp number — it appears here within a minute (this page refreshes by itself). Using another list name? ${code('localStorage.setItem("' + esc(LN) + '","MyListName")')}</p>
      <div class="ib-s">Only text, captions and the type of a file are stored: pictures, documents and voice notes are shown as “📷 Image”, “📎 Document”… without the file. E-mails need no setup: press <b>Load my e-mails</b>.</div></div>`;
    m.addEventListener('click', e => { if (e.target === m || e.target.closest('[data-a="sx"]')) m.remove(); }); document.body.appendChild(m);
  }
  function css() {
    if (Q('#ibCss')) return; const s = document.createElement('style'); s.id = 'ibCss'; s.textContent = `#view-inb .ib-tabs{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin:8px 0}#view-inb .ib-tabs button{border-radius:999px}#view-inb .ib-tabs button[data-tab]{background:var(--gray-100,#f1f5f9);color:inherit;border:1px solid var(--border);padding:6px 14px;cursor:pointer;font-weight:600}#view-inb .ib-tabs button.on{background:var(--primary,#0e7490);color:#fff;border-color:transparent}#view-inb .ib-tabs input[type=search]{flex:1;min-width:140px;max-width:260px;margin:0;padding:6px 10px;border:1px solid var(--border);border-radius:8px}
#view-inb .ib-g{display:grid;grid-template-columns:minmax(260px,360px) 1fr;gap:12px;height:68vh;min-height:380px}#view-inb .ib-l,#view-inb .ib-r{border:1px solid var(--border);border-radius:12px;overflow:auto;background:var(--card,#fff)}#view-inb .ib-r{display:flex;flex-direction:column}
#view-inb .ib-it{display:flex;gap:9px;padding:9px 11px;border-bottom:1px solid var(--border);cursor:pointer;align-items:flex-start}#view-inb .ib-it:hover{background:rgba(14,116,144,.06)}#view-inb .ib-it.on{background:rgba(14,116,144,.13)}#view-inb .ib-tx{flex:1;min-width:0}#view-inb .ib-t1{display:flex;gap:8px;justify-content:space-between}#view-inb .ib-t1 b{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}#view-inb .ib-t1 span{font-size:11px;color:#64748b;white-space:nowrap}#view-inb .ib-t2{font-size:12px;color:#64748b;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}#view-inb .ib-it.un .ib-t2,#view-inb .ib-it.un .ib-t1 b{color:inherit;font-weight:800}
#view-inb .ib-n{background:#16a34a;color:#fff;border-radius:999px;font-size:11px;font-style:normal;min-width:18px;text-align:center;padding:1px 6px;font-weight:700}#view-inb .ib-empty{padding:24px;color:#64748b;text-align:center}
#view-inb .ib-ph{padding:10px 14px;border-bottom:1px solid var(--border);display:flex;gap:10px;align-items:flex-start;justify-content:space-between}#view-inb .ib-s{font-size:11.5px;color:#64748b}#view-inb .ib-lk{font-size:12px;white-space:nowrap}
#view-inb .ib-ms{flex:1;overflow:auto;padding:12px 14px;background:rgba(100,116,139,.06)}#view-inb .ib-m{display:flex;margin:5px 0}#view-inb .ib-m.out{justify-content:flex-end}#view-inb .ib-b{max-width:78%;padding:7px 10px;border-radius:12px;background:#fff;color:#0f172a;box-shadow:0 1px 2px rgba(0,0,0,.12);font-size:13px;word-wrap:break-word}#view-inb .ib-m.out .ib-b{background:#dcf8c6}#view-inb .ib-b span{display:block;font-size:10.5px;color:#64748b;text-align:right;margin-top:2px}#view-inb .ib-ty{font-size:11px;font-weight:700;color:#0e7490}#view-inb .ib-er{color:#dc2626;font-size:11.5px}
#view-inb .ib-rp{display:flex;gap:8px;padding:8px 10px;border-top:1px solid var(--border);align-items:flex-end}#view-inb .ib-rp textarea{flex:1;margin:0;padding:7px 9px;border:1px solid var(--border);border-radius:8px;font:inherit;background:var(--card,#fff);color:inherit}#view-inb .ib-r>.ib-s{padding:0 12px 8px}#view-inb .ib-fr{flex:1;border:0;width:100%;background:#fff;min-height:200px}
#view-inb .ib-ch{display:flex;align-items:center;justify-content:space-between;gap:10px}#view-inb .ib-ch>.card-title{flex:1;min-width:0}#view-inb .ib-act{position:relative}#view-inb .ib-menu{position:absolute;right:0;top:calc(100% + 6px);z-index:50;background:var(--card,#fff);border:1px solid var(--border);border-radius:12px;box-shadow:0 14px 34px rgba(15,23,42,.18);padding:6px;min-width:260px}#view-inb .ib-menu button{display:block;width:100%;text-align:left;border:0;background:none;padding:8px 10px;border-radius:8px;cursor:pointer;color:inherit;font:inherit}#view-inb .ib-menu button:hover{background:rgba(14,116,144,.08)}#view-inb .ib-menu hr{border:0;border-top:1px solid var(--border);margin:4px 0}
#view-inb .ib-sp{flex:1}#view-inb .ib-sel{display:inline-flex;align-items:center;gap:4px;margin:0}#view-inb .ib-sel select{margin:0;padding:6px 8px;border:1px solid var(--border);border-radius:8px;background:var(--card,#fff);color:inherit;font:inherit;max-width:220px}#view-inb .ib-ol{border-radius:999px}#view-inb .ib-g{height:calc(100vh - 330px)}
#view-inb .ib-warn,#view-inb .ib-hint{background:#fef3c7;border:1px solid #f59e0b;color:#78350f;border-radius:10px;padding:7px 12px;margin:6px 0;font-size:12.5px}#view-inb .ib-hint{background:#e0f2fe;border-color:#38bdf8;color:#075985}
@media(max-width:820px){#view-inb .ib-g{grid-template-columns:1fr;height:auto}#view-inb .ib-l{max-height:34vh}#view-inb .ib-r{min-height:48vh}}`;
    /* the same look inside the pop-out message window */
    s.textContent += '\n' + s.textContent.replace(/@media[^{]*\{([^{}]*\{[^{}]*\})*\}/g, '').replace(/#view-inb/g, '#ibPop') + '\n#ibPop .ib-pc{background:var(--card,#fff);color:var(--text,#0f172a)}#ibPop .ib-pr{height:100%;display:flex;flex-direction:column;border:0;border-radius:0}#ibPop .sw-body{padding:0!important;display:flex;flex-direction:column}#ibPop .ib-fr{min-height:300px}';
    document.head.appendChild(s);
  }
  let _init = 0;
  function titleSet() { const t = Q('#ibTitle'); if (t) t.innerHTML = S.mode === 'sent' ? '📤 Sent box <span class="text-sm" style="font-weight:400">— what you sent by WhatsApp from ORBIT and the e-mails in your Sent Items · double-click a message to open it in a window</span>' : '📥 Inbox <span class="text-sm" style="font-weight:400">— incoming WhatsApp messages and your e-mails · double-click a message to open it in a window</span>'; }
  const okBox = b => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(b);
  function addBox() { const b = lc(prompt('E-mail address of a shared mailbox you have access to (e.g. sales@company.com):') || ''); if (!b) return ''; if (!okBox(b)) { toast('That is not an e-mail address.', 'warn'); return ''; } const L = jget(BL, []); if (!L.includes(b)) { L.push(b); jset(BL, L); } return b; }
  function setBox(b) { S.box = b || 'me'; try { localStorage.setItem(BK, S.box); } catch (e) { } S.mail = []; S.sentMail = []; S.body = {}; S.mailLoaded = S.sentLoaded = false; S.sel = null; S.mailErr = ''; refresh(); }
  function manageBoxes() { const L = jget(BL, []); const r = prompt('Shared mailboxes shown in the 📬 list (one per line is not possible here — separate them with commas). Leave empty to remove all:', L.join(', ')); if (r === null) return; const N = [...new Set(r.split(/[,;\s]+/).map(lc).filter(okBox))]; jset(BL, N); if (S.box !== 'me' && !N.includes(S.box)) setBox('me'); else paint(); }
  function exportList() {
    const L = items(); if (!L.length) return toast('Nothing to export.', 'warn');
    const rows = [['Type', 'From / To', 'Subject / message', 'Date']].concat(L.map(x => [x.k === 'wa' || x.k === 'wo' ? 'WhatsApp' : 'E-mail', x.title, x.sub, x.t ? new Date(x.t).toLocaleString('en-GB') : '']));
    const csv = '\ufeff' + rows.map(r => r.map(c => '"' + String(c == null ? '' : c).replace(/"/g, '""') + '"').join(',')).join('\r\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })); a.download = (S.mode === 'sent' ? 'Sent_box_' : 'Inbox_') + new Date().toISOString().slice(0, 10) + '.csv'; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  /* double-click: the message in its own window (move / resize / minimise / maximise / close — js/115) */
  async function popOut() {
    if (!S.sel) return; const sel = Object.assign({}, S.sel), x = items().find(i => i.k === sel.k && i.id === sel.id), html = await paneHtml();
    let m = Q('#ibPop'); if (m) m.remove(); m = document.createElement('div'); m.id = 'ibPop'; m.dataset.nohc = '1'; m.dataset.noct = '1';
    m.style.cssText = 'position:fixed;inset:0;z-index:2147483300;background:rgba(15,23,42,.35);display:flex';
    m.innerHTML = `<div class="ib-pc"><div class="ib-p0"><b>${esc((x && x.title) || 'Message')}</b><button type="button" class="ghost small" data-pop="x">✖ Close</button></div><div class="ib-r ib-pr">${html}</div></div>`;
    document.body.appendChild(m);
    m.addEventListener('click', ev => { if (ev.target === m || ev.target.closest('[data-pop=x]')) { m.remove(); return; } const a = ev.target.closest('[data-a]'); if (!a) return; const sv = S.sel; S.sel = sel; if (a.dataset.a === 'wsend') waSend().then(() => { S.sel = sv; }); else if (a.dataset.a === 'msend') mailSend().then(() => { S.sel = sv; }); });
    if (window.ORBSW && ORBSW.scan) ORBSW.scan();
  }
  function init() {
    const v = Q('#view-inb'); if (!v || v._i) return; v._i = 1; css();
    v.innerHTML = '<div class="card" id="inbCard"><div class="card-header ib-ch"><div class="card-title" id="ibTitle"></div><div class="ib-act"><button type="button" class="primary small" data-a="acts">⚙ Actions ▾</button><div class="ib-menu" id="ibMenu" hidden><button type="button" data-a="refresh">🔄 Refresh</button><button type="button" data-a="markall">✔ Mark all read</button><button type="button" data-a="xls">⬇ Export this list (Excel)</button><button type="button" data-a="pop">🗗 Open the selected message in a window</button><hr><button type="button" data-a="reg">⚙ My WhatsApp number</button><button type="button" data-a="setup">📘 Receiving setup (WhatsApp)</button><button type="button" data-a="boxes">📬 Shared mailboxes…</button></div></div></div><div id="ibBody"></div></div>';
    titleSet();
    v.addEventListener('click', async e => {
      const mn = Q('#ibMenu'); if (mn && !e.target.closest('.ib-act')) mn.hidden = true;
      const it = e.target.closest('.ib-it'); if (it) { const key = it.dataset.k + '|' + it.dataset.id, now = Date.now(), dbl = S._lc && S._lc.key === key && now - S._lc.t < 450; S._lc = { key, t: now }; S.sel = { k: it.dataset.k, id: it.dataset.id }; if (dbl) { S._lc = null; return popOut(); } return paint(); }
      const t = e.target.closest('[data-tab]'); if (t) { S.tab = t.dataset.tab; S.sel = null; if (S.tab !== 'wa' && !(S.mode === 'sent' ? S.sentLoaded : S.mailLoaded) && jget(MK(), 0)) { await refresh(); return; } return paint(); }
      const a = e.target.closest('[data-a]'); if (!a) return; const k = a.dataset.a;
      if (k === 'acts') { const mn = Q('#ibMenu'); if (mn) mn.hidden = !mn.hidden; return; } { const mn = Q('#ibMenu'); if (mn) mn.hidden = true; }
      if (k === 'xls') return exportList(); if (k === 'pop') return S.sel ? popOut() : toast('Select a message first.', 'warn'); if (k === 'boxes') return manageBoxes();
      if (k === 'new') return compose(); if (k === 'refresh') return refresh(); if (k === 'setup') return setup(); if (k === 'wsend') return waSend(); if (k === 'msend') return mailSend();
      if (k === 'reg') return window.ORBWA && ORBWA.register();
      if (k === 'markall') { markSeen(S.wa.map(m => m.id).concat(S.mail.map(m => 'm' + m.id))); badge(); return paint(); }
      if (k === 'loadmail') { S.mailErr = ''; try { if (S.mode === 'sent') await loadSent(); else await loadMail(); } catch (x) { S.mailErr = x.message || String(x); } badge(); return paint(); } });
    v.addEventListener('change', e => { if (e.target.dataset.a === 'all') { S.all = e.target.checked; badge(); paint(); }
      if (e.target.id === 'ibDays') { S.days = +e.target.value || 30; jset(DK, S.days); S.mailLoaded = S.sentLoaded = false; S.sel = null; refresh(); }
      if (e.target.id === 'ibBox') { let b = e.target.value; if (b === '+') { b = addBox(); if (!b) { paint(); return; } } setBox(b); } });

    v.addEventListener('input', e => { if (e.target.id === 'ibQ') { S.q = e.target.value; clearTimeout(S._q); S._q = setTimeout(paint, 250); } });
    v.addEventListener('keydown', e => { if (e.target.id === 'ibTx' && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); S.sel && S.sel.k === 'wa' ? waSend() : mailSend(); } });
    paint(); refresh();
  }
  function mount() {
    if (!Q('#view-inb')) { const ref = Q('#view-tt') || Q('#view-prj'), d = document.createElement('div'); d.className = 'view'; d.id = 'view-inb'; if (ref) ref.insertAdjacentElement('afterend', d); else document.body.appendChild(d); }
    if (!Q('.nav-item[data-view="inb"]')) { const ref = Q('.nav-item[data-view="tt"]') || Q('.nav-item[data-view="prj"]'); if (ref) { const n = document.createElement('div'); n.className = 'nav-item'; n.dataset.view = 'inb'; n.innerHTML = '<span class="icon">📥</span><span>Inbox</span><span class="badge new" id="inbBadge" style="display:none"></span>'; ref.insertAdjacentElement('afterend', n); } }
    try { const el = Q('.nav-item[data-view="inb"]'); if (el && typeof navOrig !== 'undefined' && navOrig && !navMeta.inb) { navMeta.inb = { el, name: 'Inbox' }; const g = navOrig.groups.find(x => x.items.includes('tt')) || navOrig.groups.find(x => x.items.includes('prj')); if (g && !g.items.includes('inb')) g.items.splice(g.items.indexOf(g.items.includes('tt') ? 'tt' : 'prj') + 1, 0, 'inb'); navApply(true); } } catch (e) { }
    if (!Q('.nav-item[data-view="inbs"]')) { const ref = Q('.nav-item[data-view="inb"]'); if (ref) { const n = document.createElement('div'); n.className = 'nav-item'; n.dataset.view = 'inbs'; n.innerHTML = '<span class="icon">📤</span><span>Sent box</span>'; ref.insertAdjacentElement('afterend', n); } }
    try { const el = Q('.nav-item[data-view="inbs"]'); if (el && typeof navOrig !== 'undefined' && navOrig && !navMeta.inbs) { navMeta.inbs = { el, name: 'Sent box' }; const g = navOrig.groups.find(x => x.items.includes('inb')); if (g && !g.items.includes('inbs')) g.items.splice(g.items.indexOf('inb') + 1, 0, 'inbs'); navApply(true); } } catch (e) { }
    try { VIEW_META.inb = { title: 'Inbox', sub: 'Incoming WhatsApp messages and your e-mails — read and reply' }; VIEW_META.inbs = { title: 'Sent box', sub: 'What you sent by WhatsApp from ORBIT and your sent e-mails' }; } catch (e) { }
    /* Inbox and Sent box are one screen in two modes */
    if (!document._ibNav) { document._ibNav = 1; document.addEventListener('click', e => {
      const nav = e.target.closest('.nav-item[data-view="inb"],.nav-item[data-view="inbs"]'); if (!nav || nav.classList.contains('locked')) return; const mode = nav.dataset.view === 'inbs' ? 'sent' : 'in';
      setTimeout(() => {
        document.querySelectorAll('.nav-item').forEach(n => n.classList.toggle('active', n.dataset.view === nav.dataset.view)); document.querySelectorAll('.view').forEach(v => v.classList.remove('active')); const v = Q('#view-inb'); if (v) v.classList.add('active');
        try { Q('#topbarTitle').textContent = VIEW_META[nav.dataset.view].title; Q('#topbarSub').textContent = VIEW_META[nav.dataset.view].sub; } catch (x) { }
        const ch = S.mode !== mode; S.mode = mode; if (ch) { S.sel = null; S.tab = 'all'; } init(); titleSet();
        if (ch && mode === 'sent' && !S.sentLoaded && jget(MK(), 0)) refresh(); else if (Date.now() - S.t > 15000) refresh(true); else paint();
      }, 0); }); }
  }
  /* background: the badge and the "new message" notice — only once the user is signed in */
  function bg() { if (document.hidden || !currentUser || typeof getGlobalAccessToken !== 'function' || !getGlobalAccessToken() || !getGlobalSiteUrl()) return; if (!Q('#inbBadge')) mount(); if (S.loading) return; refresh(true); }
  setInterval(() => { if (Q('#view-inb.active') || Date.now() - S.t > 150000) bg(); }, 60000); setTimeout(bg, 6000); setTimeout(bg, 15000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - S.t > 60000) bg(); });
  mount();
  window.ORBINBOX = { S, logOut, compose, refresh, windowOpen, convs, loadWA, loadMail };
})();
