
/* ORBIT MOBILE — Tasks (port of the Power Apps screens scrNTasks + scrNTaskAssign): "My tasks" (see, start, finish with a note and photos) and
   "Assign task" (one-off or recurring, to chosen members / my team / my whole location, attachment Not required | Optional | Mandatory).
   SharePoint lists: Tasks_tbl · Task_Templates_tbl (the same model the web Team Tasks page uses) · Trls_Daily_Activity_tbl (planned trips of a driver). */
(function () {
  'use strict';
  const K = window.MOBXK; if (!K) return;
  const { A, reg, need, drop, user, put, patch, saved, fail, prog, attachAll, H, esc, nz, num, str, fmtN, today, addD, toast, V, render, dOnly, dmy, me, isMe } = K;
  const MODS = ['General', 'Trls', 'FLO', 'WHs', 'Inspection', 'Facilities', 'OT', 'RMPM', 'Stock', 'HSE'], PRI = ['Low', 'Normal', 'High', 'Urgent'];
  const LINKS = [['trlsPlan', 'Trip plan (Trls)', 'x_trplan'], ['rackCount', 'Rack stock count', 'x_rackbatch'], ['rackBatch', 'Rack count by batch', 'x_rackbatch'], ['rackInsp', 'Rack inspection', 'x_rackinsp'], ['putaway', 'Put away pallets', 'put'],
    ['stockSum', 'Rack stock summary', 'x_stocksum'], ['temp', 'WHs temperature', 'temp'], ['fuel', 'Fuel refill', 'x_fuel'], ['energy', 'FL energy / LPG', 'x_energy'], ['whsInput', 'Daily WHs input', 'x_daily'], ['ot', 'OT replacement', 'x_otstaff'],
    ['inspPoints', 'Open inspection points', 'x_inspwh'], ['inspReg', 'Register inspection', 'x_insp'], ['vehicle', 'Vehicle ODO', 'veh'], ['checker', 'Checker orders review', 'x_checker']];
  const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const PC = { Urgent: '#dc2626', High: '#ea580c', Normal: '#2563eb', Low: '#64748b' }, SC = { New: '#2563eb', Seen: '#7c3aed', 'In progress': '#ea580c', Done: '#16a34a' };
  const lc = x => String(x == null ? '' : x).trim().toLowerCase();
  const OPEN = s => /^(new|seen|in progress)$/i.test(s || 'New');
  const when = x => { if (!x) return null; const d = new Date(x); return isNaN(d) ? null : d; };
  const hm = d => d ? String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') : '';
  const ymdL = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const attMode = t => { const m = lc(t.attachmode); return m === 'mandatory' ? 'Mandatory' : m === 'optional' ? 'Optional' : 'None'; };
  const LT = { t: ['Tasks_tbl'], tp: ['Task_Templates_tbl'], tr: ['Trls_Daily_Activity_tbl', ['Driver_FileNr', 'Task_Source', 'Trip_Status', 'Trans_Date', 'Distn_From', 'Distn_To', 'Unit_Nr', 'Trailer_Nr', 'Location_To']] };
  const mineOf = (d, u) => (d.t || []).filter(t => isMe(t.assignedto) && (OPEN(str(t.taskstatus)) || (/^done$/i.test(str(t.taskstatus)) && dOnly(t.doneat) >= addD(today(), -1))));
  const tripsOf = (d, u) => !u.emp ? [] : (d.tr || []).filter(t => str(t.driverfilenr) === u.emp && str(t.tasksource) === 'Plan Upload' && /^(planned|started)$/i.test(str(t.tripstatus)) && dOnly(t.transdate) >= addD(today(), -1))
    .map(t => ({ src: 'Trip', id: 'trip' + t.id, title: 'Trip  ' + str(t.distnfrom) + '  →  ' + str(t.distnto), sub: 'Unit ' + (str(t.unitnr) || '–') + '  ·  trailer ' + (str(t.trailernr) || '–') + (str(t.locationto) ? '  ·  ' + str(t.locationto) : ''), mod: 'Trls', st: /^started$/i.test(str(t.tripstatus)) ? 'In progress' : 'New', due: dOnly(t.transdate), pri: 'Normal', link: 'trlsPlan', by: 'Trip plan', kind: 'Trip' }));
  const taskRow = t => ({ src: 'Task', id: String(t.id), raw: t, title: str(t.title), sub: str(t.taskdetails), mod: str(t.module) || 'General', st: str(t.taskstatus) || 'New', dueD: when(t.dueat), due: dOnly(t.dueat), pri: str(t.priority) || 'Normal', link: str(t.screenlink), by: str(t.assignedby), kind: str(t.taskkind) || 'One-off', am: attMode(t), ac: num(t.attachcount) || 1, note: str(t.donenote) });

  /* ---- recurring tasks: the templates that apply to me create today's task (same rule as the Power App) ---- */
  const MADE = new Set();
  const weekNum = d => { const j = new Date(d.getFullYear(), 0, 1); return Math.floor((Math.floor((d - j) / 864e5) + j.getDay()) / 7) + 1; };
  async function generate(d, u) {
    if (!navigator.onLine) return; const now = new Date(), td = ymdL(now), dn = now.toLocaleDateString('en-US', { weekday: 'short' }), dim = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate(); let n = 0;
    const gen = (d.t || []).filter(t => isMe(t.assignedto) && num(t.templateid) > 0);
    for (const t of (d.tp || [])) {
      if (String(t.active) === 'false' || String(t.active) === '0') continue;
      const mode = str(t.assignmode), mineT = (mode === 'User' && lc(t.assignedto) === lc(me())) || (mode === 'Team' && lc(t.teamleader) === lc(u.lm)) || (mode === 'Location' && str(t.locationid) && str(t.locationid) === u.loc);
      if (!mineT) continue; const sd = dOnly(t.startdate), ed = dOnly(t.enddate); if ((sd && sd > td) || (ed && ed < td)) continue;
      const rec = str(t.recurrence), wd = str(t.weekdays);
      const ok = (rec === 'Daily' || rec === 'Weekly') ? (!wd || wd.includes(dn)) : rec === 'Monthly' ? now.getDate() >= Math.min(num(t.monthday) || 1, dim) : false; if (!ok) continue;
      const key = rec === 'Monthly' ? td.slice(0, 7) : rec === 'Weekly' && !wd ? now.getFullYear() + '-W' + String(weekNum(now)).padStart(2, '0') : td, mk = t.id + '|' + key;
      if (MADE.has(mk) || gen.some(g => String(num(g.templateid)) === String(t.id) && str(g.periodkey) === key)) continue; MADE.add(mk);
      try { const due = new Date(td + 'T' + (str(t.duetime) || '23:59')); await put('Tasks_tbl', { Title: str(t.title), Task_Details: str(t.taskdetails), Task_Kind: 'Recurring', Module: str(t.module), Screen_Link: str(t.screenlink), Assigned_To: me(), Assigned_By: str(t.createdby) || 'Recurring', Assigned_At: td, Location_ID: u.loc, Due_At: due.toISOString(), Priority: str(t.priority) || 'Normal', Task_Status: 'New', Template_ID: num(t.id), Period_Key: key, Attach_Mode: str(t.attachmode) || 'None', Attach_Count: num(t.attachcount) || 0 }, 'Recurring task'); n++; } catch (e) { MADE.delete(mk); }
    }
    if (n) { drop('Tasks_tbl'); need('x_mytasks', LT, true); }
  }

  /* ================= ✅ My tasks ================= */
  reg('x_mytasks', { lists: LT,
    load(v, f) { need('x_mytasks', LT, f).then(async d => { const u = await user(); if (!v._gen) { v._gen = 1; generate(d, u); } }); },
    view(v, d) {
      let h = H.head('✅', 'My tasks', 'Tasks assigned to you · start, finish with a note & photos', '#7c3aed') + H.load(d);
      const rows = mineOf(d, UX).map(taskRow).concat(tripsOf(d, UX)), tab = v.tkTab || 'open', sel = v.tkSel && rows.find(r => r.id === v.tkSel);
      if (sel) return h + detail(v, sel);
      const open = rows.filter(r => OPEN(r.st)), done = rows.filter(r => /^done$/i.test(r.st)), now = new Date();
      const L = (tab === 'done' ? done : open).slice().sort((a, b) => (a.due || '9').localeCompare(b.due || '9') || PRI.indexOf(b.pri) - PRI.indexOf(a.pri));
      h += H.kpis([['Open', open.length], ['New', open.filter(r => r.st === 'New').length, open.some(r => r.st === 'New') ? 'o' : ''], ['Overdue', open.filter(r => r.dueD && r.dueD < now).length, open.some(r => r.dueD && r.dueD < now) ? 'r' : ''], ['Done (24 h)', done.length, 'g']])
        + H.tabs('tkTab', [['open', 'Open', open.length], ['done', 'Done', done.length]], 'open');
      h += L.length ? L.map(r => { const over = r.dueD && r.dueD < now && OPEN(r.st); return H.li({ x: 'tkOpen', i: r.id, ic: r.src === 'Trip' ? '🚛' : r.pri === 'Urgent' ? '🔴' : '📌', c: PC[r.pri] || '#2563eb', t: r.title, s: [r.mod, r.kind, r.by ? 'by ' + r.by : ''].filter(Boolean).join(' · '), s2: (r.due ? 'Due ' + dmy(r.due) + (r.dueD && hm(r.dueD) !== '00:00' ? ' ' + hm(r.dueD) : '') : '') + (over ? ' · OVERDUE' : ''), p: [r.st === 'Done' ? 'g' : over ? 'r' : r.st === 'New' ? 'b' : 'o', r.st] }); }).join('') : H.empty(tab === 'done' ? 'Nothing finished in the last 24 hours.' : '🎉 No open tasks.');
      return h; },
    act: {
      tkOpen(t, v, d) { const id = t.dataset.i; v.tkSel = id; v.dn = ''; v.tkph = []; render();
        const r = mineOf(d, UX).find(x => String(x.id) === id); if (r && /^new$/i.test(str(r.taskstatus) || 'New')) patch('Tasks_tbl', r.id, { Task_Status: 'Seen', Seen_At: new Date().toISOString() }, 'Task seen').then(() => { r.taskstatus = 'Seen'; render(); }, () => {}); },
      tkBack(t, v) { v.tkSel = ''; render(); },
      async tkStart(t, v, d) { const r = mineOf(d, UX).find(x => String(x.id) === v.tkSel); if (!r) return; prog(1, 'Task');
        try { const x = await patch('Tasks_tbl', r.id, { Task_Status: 'In progress' }, 'Task started'); r.taskstatus = 'In progress'; saved(x, 'Task started'); drop('Tasks_tbl'); render(); } catch (e) { fail('Task', e); } },
      async tkDone(t, v, d) { const r = mineOf(d, UX).find(x => String(x.id) === v.tkSel); if (!r) return; const T = taskRow(r), ph = v.tkph || [];
        if (T.am === 'Mandatory' && ph.length < T.ac) return toast('Attach ' + T.ac + ' photo(s) first — this task requires ' + (T.ac === 1 ? 'an attachment' : T.ac + ' attachments') + ' (you added ' + ph.length + ').', 'warn');
        prog(1 + ph.length, 'Task done');
        try { const x = await patch('Tasks_tbl', r.id, { Task_Status: 'Done', Done_At: today(), Done_Note: String(v.dn || '') }, 'Task done'); let n = 0;
          if (ph.length && x && !x.queued) n = await attachAll('Tasks_tbl', r.id, ph, 'Task_' + r.id);
          r.taskstatus = 'Done'; r.doneat = today(); saved(x, 'Task done' + (n ? ' · ' + n + ' file(s)' : '')); drop('Tasks_tbl'); v.tkSel = ''; render(); } catch (e) { fail('Task', e); } },
      tkGo(t, v) { const L = LINKS.find(x => x[0] === t.dataset.l); if (L) A().go(L[2]); } } });
  let UX = { emp: '', loc: '', lm: '', rows: [] };
  user().then(u => { UX = u; });
  function detail(v, r) {
    const over = r.dueD && r.dueD < new Date() && OPEN(r.st), L = LINKS.find(x => x[0] === r.link), ph = v.tkph || [];
    let h = `<div style="margin:2px 0 8px">${H.btn('‹ Back to my tasks', 'tkBack', 's')}</div>`
      + H.card(esc(r.title), `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px">${H.pill(r.st, r.st === 'Done' ? 'g' : r.st === 'New' ? 'b' : 'o')}${H.pill(r.pri, r.pri === 'Urgent' ? 'r' : '')}${H.pill(r.mod)}${over ? H.pill('OVERDUE', 'r') : ''}</div>`
        + (r.sub ? `<div style="white-space:pre-wrap;margin-bottom:8px">${esc(r.sub)}</div>` : '') + `<div class="mb-hint">${r.by ? 'Assigned by <b>' + esc(r.by) + '</b> · ' : ''}${r.due ? 'Due <b>' + dmy(r.due) + (r.dueD && hm(r.dueD) !== '00:00' ? ' ' + hm(r.dueD) : '') + '</b>' : 'No due date'} · ${esc(r.kind)}</div>`
        + (r.am && r.am !== 'None' ? `<div class="mb-hint" style="margin-top:6px">📎 Attachment ${r.am === 'Mandatory' ? '<b>required</b> (' + r.ac + ')' : 'optional'}</div>` : '')
        + (L ? `<div style="margin-top:10px">${H.btn('➡ Open ' + esc(L[1]), 'tkGo', 's', `data-l="${esc(L[0])}"`)}</div>` : ''));
    if (r.src === 'Trip') return h + H.card('', `<div class="mb-hint">Planned trips are started and finished from <b>Trailers → Planned Trips</b>.</div><div style="margin-top:8px">${H.btn('🗺️ Open planned trips', 'tkGo', 'p', 'data-l="trlsPlan"')}</div>`);
    if (/^done$/i.test(r.st)) return h + (r.note ? H.card('Your note', `<div style="white-space:pre-wrap">${esc(r.note)}</div>`) : '');
    h += H.card('Finish the task', H.f('Note (optional)', H.txt('dn', 'What was done?')) + H.f('📷 ' + (r.am === 'Mandatory' ? 'Photos (required)' : 'Photos (optional)'), H.photos('tkph', Math.max(6, r.ac))));
    h += `<div style="margin:4px 0 16px;display:flex;flex-direction:column;gap:8px">${/^(new|seen)$/i.test(r.st) ? H.btn('▶ Start', 'tkStart', 's') : ''}${H.btn('✔ Mark done', 'tkDone', 'p')}</div>`;
    return h;
  }

  /* ================= ➕ Assign task ================= */
  const TA = { lists: { u: ['LoginUserList'] } };
  reg('x_taskassign', { lists: TA.lists,
    load(v, f) { if (!v.tpri) Object.assign(v, { tpri: 'Normal', tas: 'members', trep: 'Once', tam: 'None', tan: 1, tmod: 'General', tdate: today(), ttime: '17:00', mem: [], tdays: [] }); need('x_taskassign', TA.lists, f); user().then(u => { UX = u; render(); }); },
    onChange(k, val, v) { },
    view(v, d) {
      const u = UX, users = (d.u || []).filter(x => str(x.username)), team = users.filter(x => lc(x.linemngr) === lc(me())), loc = users.filter(x => str(x.locationid) === u.loc);
      const who = v.tas === 'team' ? team : v.tas === 'location' ? loc : users.filter(x => (v.mem || []).includes(str(x.username))), q = lc(v.mq), pick = users.filter(x => (!q || lc(x.username).includes(q)) && (!u.loc || !str(x.locationid) || str(x.locationid) === u.loc)).slice(0, 40);
      let h = H.head('➕', 'Assign task', 'Send a task or a recurring task to your people', '#7c3aed') + H.load(d)
        + H.card('Task', H.f('Title *', H.inp('ttl', { ph: 'What has to be done?' })) + H.f('Details', H.txt('tdet', 'Optional details')) + `<div class="mb-row">${H.f('Module', H.sel('tmod', MODS, { ph: false, r: false }))}${H.f('Opens screen (optional)', H.sel('tlink', LINKS.map(x => [x[0], x[1]]), { ph: '— none —', r: false }))}</div>`
          + H.f('Priority', H.seg('tpri', PRI, 'Normal')));
      h += H.card('Assign to', H.seg('tas', [['members', '👤 Members'], ['team', '👥 My team (' + team.length + ')'], ['location', '🏬 My location (' + loc.length + ')']], 'members')
        + (v.tas === 'members' ? H.search('mq', 'Search people…') + `<div style="max-height:240px;overflow:auto;margin-top:6px">${pick.map(x => { const n = str(x.username), on = (v.mem || []).includes(n); return `<div class="mb-li mx-li tap" data-x="tkMem" data-i="${esc(n)}"><span class="mx-av" style="--a:${on ? '#16a34a' : '#94a3b8'}">${on ? '✓' : '○'}</span><div class="d"><b>${esc(n)}</b><small>${esc(str(x.locationid))}</small></div></div>`; }).join('') || H.empty('No people found.')}</div>` : `<div class="mb-hint" style="margin-top:8px">${v.tas === 'team' ? 'Everyone whose line manager is you' : 'Everyone at ' + esc(u.loc || 'your location')} — ${who.length} person(s).</div>`));
      h += H.card('When', H.f('Repeat', H.seg('trep', ['Once', 'Daily', 'Weekly', 'Monthly'], 'Once')) + `<div class="mb-row">${H.f(v.trep === 'Once' ? 'Due date' : 'Starts on', H.inp('tdate', { type: 'date', val: v.tdate || today() }))}${H.f('Due time', H.inp('ttime', { type: 'time', val: v.ttime || '17:00' }))}</div>`
        + (v.trep !== 'Once' ? H.f('Ends on (optional)', H.inp('tend', { type: 'date', val: v.tend || '' })) : '')
        + (v.trep === 'Daily' || v.trep === 'Weekly' ? H.f('On these days (none = every day)', `<div class="mb-seg" style="flex-wrap:wrap">${DAYS.map(x => `<button type="button" data-x="tkDay" data-i="${x}" class="${(v.tdays || []).includes(x) ? 'on' : ''}">${x}</button>`).join('')}</div>`) : '')
        + (v.trep === 'Monthly' ? H.f('Day of the month', H.num('tmd', { ph: '1' })) : ''));
      h += H.card('Attachments (upload)', H.seg('tam', [['None', 'Not required'], ['Optional', 'Optional'], ['Mandatory', 'Mandatory']], 'None')
        + (v.tam !== 'None' ? `<div style="display:flex;align-items:center;gap:12px;margin-top:10px"><span>Number of files required</span><div class="mx-step"><button type="button" data-x="tkAn" data-d="-1">−</button><b>${v.tan || 1} ${(v.tan || 1) === 1 ? 'file' : 'files'}</b><button type="button" data-x="tkAn" data-d="1">+</button></div></div>` : ''));
      const n = who.length, once = v.trep === 'Once';
      return h + H.bar(H.btn(once ? '✓ Send to ' + n + ' person(s)' : '✓ Save ' + lc(v.trep) + ' task', 'tkSend')); },
    act: {
      tkMem(t, v) { v.mem = v.mem || []; const n = t.dataset.i, i = v.mem.indexOf(n); if (i < 0) v.mem.push(n); else v.mem.splice(i, 1); render(); },
      tkDay(t, v) { v.tdays = v.tdays || []; const n = t.dataset.i, i = v.tdays.indexOf(n); if (i < 0) v.tdays.push(n); else v.tdays.splice(i, 1); render(); },
      tkAn(t, v) { v.tan = Math.max(1, Math.min(10, (v.tan || 1) + num(t.dataset.d))); render(); },
      async tkSend(t, v, d) {
        const u = await user(), users = (d.u || []).filter(x => str(x.username)), team = users.filter(x => lc(x.linemngr) === lc(me())), loc = users.filter(x => str(x.locationid) === u.loc);
        const who = v.tas === 'team' ? team : v.tas === 'location' ? loc : users.filter(x => (v.mem || []).includes(str(x.username)));
        if (!navigator.onLine) return toast('You are offline – connect to the network first', 'error'); if (!String(v.ttl || '').trim()) return toast('Enter a task title', 'warn');
        if (v.tas !== 'location' && !who.length) return toast(v.tas === 'team' ? 'You have no team members (Line_Mngr)' : 'Choose at least one member', 'warn'); if (!v.tdate) return toast('Pick a date', 'warn');
        const base = { Title: String(v.ttl).trim(), Task_Details: v.tdet || '', Module: v.tmod || 'General', Screen_Link: v.tlink || '', Priority: v.tpri || 'Normal', Attach_Mode: v.tam || 'None', Attach_Count: (v.tam || 'None') === 'None' ? 0 : (v.tan || 1) };
        const tm = v.ttime || '17:00'; prog(Math.max(1, who.length), 'Assign task');
        try { if (v.trep === 'Once') { const due = new Date(v.tdate + 'T' + tm).toISOString();
            for (const x of who) await put('Tasks_tbl', Object.assign({}, base, { Task_Kind: 'One-off', Assigned_To: str(x.username), Assigned_By: me(), Assigned_At: today(), Location_ID: str(x.locationid) || u.loc, Due_At: due, Task_Status: 'New', Template_ID: 0, Period_Key: '' }), 'Task');
            saved({}, 'Task sent to ' + who.length + ' person(s)'); }
          else { const tpl = Object.assign({}, base, { Recurrence: v.trep, Week_Days: (v.tdays || []).join(','), Month_Day: num(v.tmd) || undefined, Due_Time: tm, Start_Date: v.tdate, End_Date: v.tend || undefined, Active: true, Created_By: me() });
            if (v.tas === 'members') { for (const x of who) await put('Task_Templates_tbl', Object.assign({}, tpl, { Assign_Mode: 'User', Assigned_To: str(x.username), Location_ID: str(x.locationid) || u.loc }), 'Recurring task'); saved({}, 'Recurring task saved for ' + who.length + ' person(s)'); }
            else { await put('Task_Templates_tbl', Object.assign({}, tpl, { Assign_Mode: v.tas === 'team' ? 'Team' : 'Location', Team_Leader: v.tas === 'team' ? me() : '', Location_ID: u.loc }), 'Recurring task'); saved({}, 'Recurring task saved'); } }
          drop('Tasks_tbl', 'Task_Templates_tbl'); A().S.v = {}; K.X.x_taskassign.load(A().S.v); render();
        } catch (e) { fail('Assign task', e); } } } });
})();

