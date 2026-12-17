/* ============================================================
   🧱 Section style — how every section block of the whole system looks
   Normal · Shadowed · Flat · Raised · Sunken · Etched · Chiseled · Floating · Outlined
   • Admin Console → 🧱 Section style: the administrator sets it for all users (saved in SharePoint, Config item
     "SectionStyle") or only for his own view.
   • Every user can also pick his own in ☰ Sections → 🧱 Section style.
   • Applied with html[data-sfx] to the cards of the ERP screens, the cards and sections of the classic pages and the
     KPI tiles. Light and dark mode both have their own shades.
   ============================================================ */
(function () {
  if (window.SFX) return;
  const LB = (typeof LS_BASE !== 'undefined' ? LS_BASE : 'sp_dashboard_secure_v12'), KC = LB + '_sfx_all', KM = LB + '_sfx_me', ITEM = 'SectionStyle';
  const rd = k => { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }, wr = (k, v) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch (e) { } };
  const STY = [
    ['normal', 'Normal', 'The standard ORBIT look'],
    ['shadow', 'Shadowed', 'A soft, deep shadow behind each section'],
    ['flat', 'Flat', 'No shadow — a thin clean border'],
    ['raised', 'Raised', 'Lit from above, stands up from the page'],
    ['sunken', 'Sunken', 'Pressed into the page, shadow inside'],
    ['etched', 'Etched', 'A fine double line cut around the edge'],
    ['chisel', 'Chiseled', 'Bevelled edges: light top-left, dark bottom-right'],
    ['float', 'Floating', 'Lifted high with a wide shadow and a lift on hover'],
    ['outline', 'Outlined', 'A strong coloured outline, no shadow'],
  ];
  const ok = v => STY.some(s => s[0] === v);
  const effective = () => { const m = rd(KM), c = rd(KC); return ok(m) ? m : ok(c) ? c : 'normal'; };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const S = ['#mob.ei-dock .mb-body>.mb-card', '.mb-card', '.card', '.ro-card', '.mx-kpi', '.mb-kpi', '.kpi-card', '.stat-card', '.wm-sec', '.rp-sec', '.wd-sec', '.md-sec', '.g5-sec', '.dv-sec', '.pg-sec', 'section.sx'];
  const R = {};   /* style → [light rules, dark rules] — used for the pages and for the previews in Admin Console */
  const on = (sty, rules, dark) => { R[sty] = [rules, dark]; const a = S.map(x => 'html[data-sfx="' + sty + '"] body:not(.mob-on) ' + x).join(','); const d = S.map(x => 'html[data-sfx="' + sty + '"] body.dark:not(.mob-on) ' + x).join(',');
    return a + '{' + rules + '}' + (dark ? d + '{' + dark + '}' : '') + '.sfx-demo[data-demo="' + sty + '"]{' + rules + '}' + (dark ? 'body.dark .sfx-demo[data-demo="' + sty + '"]{' + dark + '}' : ''); };
  const I = '!important';
  const css = document.createElement('style'); css.id = 'sfxCss'; css.textContent = [
    on('shadow', `box-shadow:0 14px 34px -10px rgba(15,23,42,.30),0 4px 10px -2px rgba(15,23,42,.10)${I};border-color:transparent${I}`,
      `box-shadow:0 16px 38px -10px rgba(0,0,0,.75),0 4px 10px rgba(0,0,0,.4)${I}`),
    on('flat', `box-shadow:none${I};border:1px solid rgba(15,23,42,.12)${I}`, `border-color:rgba(255,255,255,.12)${I}`),
    on('raised', `box-shadow:inset 0 1px 0 rgba(255,255,255,.95),0 1px 0 rgba(15,23,42,.06),0 4px 0 -1px rgba(15,23,42,.10),0 10px 18px -6px rgba(15,23,42,.20)${I};border:1px solid rgba(15,23,42,.10)${I};background-image:linear-gradient(180deg,rgba(255,255,255,.85),rgba(255,255,255,0) 60px)${I}`,
      `box-shadow:inset 0 1px 0 rgba(255,255,255,.10),0 4px 0 -1px rgba(0,0,0,.55),0 10px 18px -6px rgba(0,0,0,.6)${I};border-color:rgba(255,255,255,.08)${I};background-image:linear-gradient(180deg,rgba(255,255,255,.05),rgba(255,255,255,0) 60px)${I}`),
    on('sunken', `box-shadow:inset 0 3px 10px rgba(15,23,42,.14),inset 0 1px 2px rgba(15,23,42,.12)${I};border:1px solid rgba(15,23,42,.10)${I};background-color:color-mix(in srgb,var(--card,#fff) 94%,#64748b)${I}`,
      `box-shadow:inset 0 3px 12px rgba(0,0,0,.6),inset 0 1px 2px rgba(0,0,0,.5)${I};border-color:rgba(255,255,255,.06)${I};background-color:color-mix(in srgb,var(--card,#1e293b) 85%,#000)${I}`),
    on('etched', `box-shadow:0 0 0 1px #fff,0 0 0 2px rgba(15,23,42,.22),inset 0 0 0 1px #fff,inset 0 0 0 2px rgba(15,23,42,.16)${I};border:1px solid rgba(15,23,42,.26)${I}`,
      `box-shadow:0 0 0 1px rgba(255,255,255,.04),0 0 0 2px rgba(0,0,0,.6),inset 0 0 0 1px rgba(0,0,0,.5),inset 0 0 0 2px rgba(255,255,255,.06)${I};border-color:rgba(255,255,255,.14)${I}`),
    on('chisel', `box-shadow:inset 3px 3px 0 rgba(255,255,255,.95),inset -3px -3px 0 rgba(15,23,42,.16),3px 3px 0 rgba(15,23,42,.14),-1px -1px 0 rgba(255,255,255,.9)${I};border:1px solid rgba(15,23,42,.14)${I}`,
      `box-shadow:inset 2px 2px 0 rgba(255,255,255,.08),inset -2px -2px 0 rgba(0,0,0,.55),2px 2px 0 rgba(0,0,0,.5)${I};border-color:rgba(255,255,255,.10)${I}`),
    on('float', `box-shadow:0 24px 50px -16px rgba(15,23,42,.35),0 8px 16px -8px rgba(15,23,42,.18)${I};border-color:transparent${I};transition:transform .18s ease,box-shadow .18s ease`,
      `box-shadow:0 26px 54px -16px rgba(0,0,0,.85),0 8px 16px -8px rgba(0,0,0,.6)${I}`),
    S.map(x => 'html[data-sfx="float"] body:not(.mob-on) ' + x + ':hover').join(',') + `{transform:translateY(-2px)}`,
    on('outline', `box-shadow:none${I};border:2px solid color-mix(in srgb,var(--primary,#6d28d9) 55%,transparent)${I}`, ''),
    /* nested cards inside a section keep a lighter version, so a page does not look heavy */
    ['.mb-card', '.card', '.ro-card'].map(x => 'html[data-sfx] body:not(.mob-on) .card ' + x + ',html[data-sfx] body:not(.mob-on) .mb-card ' + x).join(',') + `{box-shadow:none${I};transform:none${I}}`,
    `.sfx-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:16px;margin:8px 0 12px}
.sfx-pick{display:block!important;width:100%!important;height:auto!important;min-height:0!important;white-space:normal!important;cursor:pointer;border:2px solid var(--border,#e2e8f0)!important;border-radius:14px!important;padding:14px!important;background:var(--gray-50,#f8fafc)!important;text-align:start!important;font:inherit;color:inherit!important;box-shadow:none!important}
.sfx-demo{display:block!important;width:100%!important}
.sfx-pick.on{border-color:var(--primary,#6d28d9)!important;box-shadow:0 0 0 3px color-mix(in srgb,var(--primary,#6d28d9) 18%,transparent)!important}
.sfx-demo{background:var(--card,#fff);border-radius:12px;padding:12px;height:74px;margin-bottom:10px;border:1px solid var(--border,#e2e8f0);box-shadow:0 1px 3px rgba(15,23,42,.08)}
.sfx-demo i{display:block;height:8px;border-radius:4px;background:var(--gray-200,#e2e8f0);margin:6px 0}.sfx-demo i:first-child{width:55%;background:var(--gray-400,#94a3b8)}.sfx-demo i:last-child{width:75%}
.sfx-pick b{display:block;font-size:14px;margin-top:2px}.sfx-pick span{display:block;font-size:12px;font-weight:400;color:var(--gray-500,#64748b);margin-top:2px}
#sxMenu .sfx-sub{display:grid;grid-template-columns:1fr 1fr;gap:2px;padding:2px 4px 6px}#sxMenu .sfx-sub button{font-size:12.5px;padding:6px 8px}#sxMenu .sfx-sub button.on{background:var(--primary,#6d28d9);color:#fff}
#sxMenu .sfx-h{font-size:11.5px;font-weight:700;color:var(--gray-500,#64748b);padding:8px 10px 2px;border-top:1px solid var(--border,#e2e8f0);margin-top:4px}`].join('\n');
  document.head.appendChild(css);

  function apply(v) { const x = ok(v) ? v : 'normal'; if (x === 'normal') document.documentElement.removeAttribute('data-sfx'); else document.documentElement.setAttribute('data-sfx', x); }
  const refresh = () => apply(effective());

  /* ---------- SharePoint (default for everyone) — read by the Admin Console sync with the other look settings ---------- */
  function pull(items) {
    const it = (items || []).find(x => String((x.fields || {}).Title || '').trim() === ITEM); if (!it) return; let v = ''; try { v = JSON.parse(String(it.fields.Config_Value || '')).id; } catch (e) { v = String(it.fields.Config_Value || '').trim(); }
    if (ok(v) && v !== rd(KC)) { wr(KC, v); refresh(); }
  }
  async function push(v) {
    wr(KC, v); const c = await tpCtx(); if (!c) throw new Error('sign in / Site URL is not ready');
    const its = await fetchAllItems(c.siteId, c.listId, c.token), ex = its.find(x => String((x.fields || {}).Title || '').trim() === ITEM), val = JSON.stringify({ id: v, by: (typeof getCurrentUserValue === 'function' ? getCurrentUserValue() : ''), at: new Date().toISOString() });
    if (ex) await updateItem(c.siteId, c.listId, ex.id, spCoerceFields(c.listId, { Config_Value: val }), c.token); else await createItem(c.siteId, c.listId, { Title: ITEM, Config_Value: val }, c.token);
  }

  /* ---------- Admin Console tab ---------- */
  let sel = null, scope = 'all', msg = '';
  const name = v => (STY.find(s => s[0] === v) || STY[0])[1];
  function html() {
    const all = rd(KC) || 'normal', me = rd(KM), eff = effective(); if (!sel) sel = eff;
    return `<div class="text-sm" style="margin-bottom:8px">Choose how every section of the system looks — the cards of every page. Everyone now sees: <b>${esc(name(all))}</b>${me ? ` · your own view: <b>${esc(name(me))}</b>` : ''}. Selected: <b>${esc(name(sel))}</b>.</div>
      <div style="display:flex;gap:14px;flex-wrap:wrap;align-items:center;margin:6px 0 10px"><label><input type="radio" name="sfxScope" value="all"${scope === 'all' ? ' checked' : ''}> <b>For all users</b> (saved in SharePoint)</label><label><input type="radio" name="sfxScope" value="me"${scope === 'me' ? ' checked' : ''}> <b>Only my view</b></label></div>
      <div class="btn-row" style="gap:8px;margin-bottom:8px"><button type="button" class="primary" data-sfa="save">💾 Save</button><button type="button" class="secondary" data-sfa="try">👁 Try it on the page</button><button type="button" class="secondary" data-sfa="stop">↩ Stop trying</button>${me ? '<button type="button" class="ghost" data-sfa="reset-me">Follow the default for everyone</button>' : ''}</div>
      <div id="sfxMsg" class="text-sm" style="min-height:18px;margin-bottom:6px">${esc(msg)}</div>
      <div class="sfx-grid">${STY.map(([k, n, d]) => `<button type="button" class="sfx-pick${k === sel ? ' on' : ''}" data-sfk="${k}"><div class="sfx-demo" data-demo="${k}"><i></i><i></i><i></i></div><b>${esc(n)}${k === all ? ' <small style="color:#16a34a">● everyone</small>' : ''}</b><span>${esc(d)}</span></button>`).join('')}</div>`;
  }
  /* the previews: each one carries its own style (the page itself keeps the saved one) */
  function demos() { }
  function say(t) { msg = t; const m = document.getElementById('sfxMsg'); if (m) m.textContent = t; }
  function redraw() { const host = document.getElementById('adHost'); if (host) { const k = host.scrollTop; host.innerHTML = html(); host.scrollTop = k; demos(host); } }
  function after() {
    const host = document.getElementById('adHost'); demos(host); if (!host || host.dataset.sfxh) return; host.dataset.sfxh = '1';
    host.addEventListener('change', e => { if (e.target.name === 'sfxScope') scope = e.target.value; });
    host.addEventListener('click', async e => {
      const c = e.target.closest('[data-sfk]'); if (c) { sel = c.dataset.sfk; redraw(); return; } const b = e.target.closest('[data-sfa]'); if (!b) return; const a = b.dataset.sfa;
      if (a === 'try') { apply(sel); say('Trying “' + name(sel) + '” — not saved. Press Save to keep it, or Stop trying.'); }
      else if (a === 'stop') { refresh(); say('Back to the saved style.'); }
      else if (a === 'reset-me') { wr(KM, ''); refresh(); sel = effective(); redraw(); say('Your view now follows the default for everyone.'); }
      else if (a === 'save') {
        if (scope === 'me') { wr(KM, sel); refresh(); redraw(); say('✅ Saved for your view only. Other users are not affected.'); try { addActivity('auth', 'Section style (my view) set to ' + name(sel)); } catch (x) { } }
        else { say('⏳ Saving…'); try { await push(sel); wr(KM, ''); refresh(); redraw(); say('✅ Saved for all users — each user gets it within 5 minutes or at the next sign-in.'); try { addActivity('auth', 'Section style (all users) set to ' + name(sel)); } catch (x) { } }
          catch (x) { refresh(); redraw(); say('⚠ Saved on this computer only — SharePoint: ' + x.message); } }
      }
    });
  }

  /* ---------- every user: ☰ Sections → 🧱 Section style ---------- */
  document.addEventListener('click', () => setTimeout(() => { const m = document.getElementById('sxMenu'); if (!m || m.querySelector('.sfx-sub')) return;
    const h = document.createElement('div'); h.className = 'sfx-h'; h.textContent = '🧱 Section style (my view)'; const g = document.createElement('div'); g.className = 'sfx-sub'; const eff = effective();
    STY.forEach(([k, n]) => { const b = document.createElement('button'); b.type = 'button'; b.dataset.sfxm = k; b.textContent = n; if (k === eff) b.className = 'on'; b.addEventListener('click', e => { e.stopPropagation(); wr(KM, k === (rd(KC) || 'normal') ? '' : k); refresh(); g.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); }); g.appendChild(b); });
    m.appendChild(h); m.appendChild(g); }, 0), true);

  window.SFX = { html, after, pull, apply, refresh, effective, STY };
  refresh();
})();
