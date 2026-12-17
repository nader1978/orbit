/* ============================================================
   ORBIT BACKUP & RESTORE — core (no screens; also runs in Node for the tests)
   A backup is ONE file (.orbitbak = gzip JSON) with, for each chosen SharePoint list or library of the site:
     • its columns (so the list can be rebuilt anywhere),
     • every item with its SharePoint ID and field values,
     • the item attachments (list items) or the files (libraries), as base64.
   Restore rebuilds each list in the site ORBIT is connected to and KEEPS THE SAME ITEM IDs: ORBIT links records by ID
   (CustomerId, SupplierId, lines inside JSON …), so nothing has to be rewritten. SharePoint gives IDs in order and never
   re-uses one, so gaps in the old IDs are filled with short-lived placeholder items that are deleted at the end.
   This needs an empty, never-used list: a list that already holds items is skipped (or, if the user asks, added to with
   new IDs).
   conn = { siteUrl, graph: async () => token for graph.microsoft.com, sp: async () => token for <tenant>.sharepoint.com (optional) }
   ============================================================ */
(function (root) {
  'use strict';
  const G = 'https://graph.microsoft.com/v1.0';
  const FORMAT = 'orbit-backup', VERSION = 1;
  /* lists a site always has, or that belong to SharePoint itself — never backed up */
  const SKIP_LISTS = new Set(['Site Pages', 'Site Assets', 'Style Library', 'Form Templates', 'Preservation Hold Library', 'Teams Wiki Data', 'Events', 'Microfeed',
    'Converted Forms', 'Web Part Gallery', 'Master Page Gallery', 'Solution Gallery', 'Theme Gallery', 'List Template Gallery', 'User Information List', 'Workflow History',
    'Workflow Tasks', 'Composed Looks', 'Device Channels', 'Maintenance Log Library', 'appdata', 'appfiles', 'TaxonomyHiddenList', 'Access Requests', 'Sharing Links',
    'Content type publishing error log', 'Translation Packages', 'Variation Labels', 'Reusable Content', 'Images', 'Pages', 'Workflows', 'Cache Profiles']);
  /* columns SharePoint fills itself */
  const SYS_COLS = new Set(['ID', 'id', 'ContentType', 'ContentTypeId', 'Created', 'Modified', 'Author', 'Editor', 'Attachments', 'Edit', 'LinkTitle', 'LinkTitleNoMenu',
    'DocIcon', 'ItemChildCount', 'FolderChildCount', 'AppAuthor', 'AppEditor', '_UIVersionString', '_ComplianceFlags', '_ComplianceTag', '_ComplianceTagWrittenTime',
    '_ComplianceTagUserId', '_IsRecord', 'ComplianceAssetId', 'FileLeafRef', 'FileRef', 'FileDirRef', 'FileSizeDisplay', 'LinkFilename', 'LinkFilenameNoMenu', 'CheckoutUser',
    'SharedWithUsers', 'SharedWithDetails', '_CommentCount', '_LikeCount', '_DisplayName', 'MediaServiceImageTags', 'MediaServiceOCR', 'MediaServiceMetadata', 'MediaServiceFastMetadata',
    '_ColorTag', '_ExtendedDescription', 'TaxCatchAll', 'TaxCatchAllLabel', 'lcf76f155ced4ddcb4097134ff3c332f', 'ParentVersionString', 'ParentLeafName', 'SelectTitle', 'Title.']);
  const FACETS = ['text', 'number', 'boolean', 'dateTime', 'choice', 'currency', 'calculated', 'hyperlinkOrPicture'];
  const PLACEHOLDER = '·orbit-restore-placeholder·';
  const MAX_GAP = 20000;           /* more empty IDs than this in one list → give up keeping IDs for it */
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  /* ---------- pure helpers ---------- */
  const pickLists = lists => (lists || []).filter(l => {
    const t = l.list && l.list.template, hidden = l.list && l.list.hidden;
    return !hidden && !l.system && (t === 'genericList' || t === 'documentLibrary') && !SKIP_LISTS.has(l.displayName) && !/^_/.test(l.name || '');
  });
  const keepCol = c => {
    if (!c || !c.name) return false; if (c.name === 'Title') return true;
    if (c.hidden || SYS_COLS.has(c.name) || /^_/.test(c.name) || c.columnGroup === '_Hidden') return false;
    if (c.readOnly && !c.calculated) return false; return true;
  };
  const clean = o => { const r = {}; Object.entries(o || {}).forEach(([k, v]) => { if (v == null || k.startsWith('@')) return; if (typeof v === 'number' && Math.abs(v) > 1e300) return; r[k] = v; }); return r; };
  /* a column as Graph returns it → the body that creates it again (people / lookups become plain text: their IDs mean nothing in another site) */
  function colDef(c) {
    const o = { name: c.name, displayName: c.displayName || c.name };
    if (c.description) o.description = c.description; if (c.indexed) o.indexed = true;
    const f = FACETS.find(k => c[k]);
    if (f) o[f] = clean(c[f]); else o.text = {};
    if (o.text && o.text.allowMultipleLines) { delete o.text.maxLength; }
    return o;
  }
  const colType = c => FACETS.find(k => c[k]) || (c.personOrGroup ? 'person' : c.lookup ? 'lookup' : 'text');
  /* the field values of one item that can be written back */
  function writable(fields, cols, siteMap) {
    const out = {};
    for (const c of cols) {
      if (c.calculated) continue; const t = c.type || colType(c), n = c.name;
      let v = fields[n]; if ((t === 'person' || t === 'lookup') && v == null) v = fields[n + 'LookupId'];
      if (v == null || v === '') continue;
      if (t === 'person' || t === 'lookup') v = Array.isArray(v) ? v.map(x => (x && (x.LookupValue || x.Email || x.LookupId)) || x).join('; ') : String(v);
      if (t === 'hyperlinkOrPicture' && typeof v === 'object') v = v.Url || v.url || ''; if (v === '') continue;
      if (typeof v === 'string' && siteMap) v = siteMap(v);
      if (Array.isArray(v)) { out[n + '@odata.type'] = 'Collection(Edm.String)'; out[n] = v.map(String); } else out[n] = v;
    }
    return out;
  }
  /* "https://old.sharepoint.com/sites/A" → "https://new.sharepoint.com/sites/B" inside text values */
  function siteMapper(from, to) {
    from = String(from || '').replace(/\/+$/, ''); to = String(to || '').replace(/\/+$/, '');
    if (!from || !to || from.toLowerCase() === to.toLowerCase()) return null;
    const re = new RegExp(from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'); let fp = '', tp = '';
    try { fp = new URL(from).pathname; tp = new URL(to).pathname; } catch (e) {}
    const re2 = fp && fp !== '/' && fp !== tp ? new RegExp('(^|["\'(=\\s])' + fp.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?=/)', 'g') : null;
    return s => { let r = s.replace(re, to); if (re2) r = r.replace(re2, '$1' + tp); return r; };
  }
  /* plan the creation order for a list whose next ID is `next`: real items keep their IDs, gaps get placeholders */
  function plan(items, next) {
    const ids = items.map(i => +i.id).sort((a, b) => a - b), steps = []; let n = next, gaps = 0, shifted = 0;
    const byId = new Map(items.map(i => [+i.id, i]));
    for (const id of ids) {
      if (id < n) { shifted++; steps.push({ item: byId.get(id) }); n++; continue; }
      gaps += id - n; for (; n < id; n++) steps.push({ ph: n }); steps.push({ item: byId.get(id), want: id }); n++;
    }
    return { steps, gaps, shifted };
  }
  /* ---------- base64 / packing ---------- */
  function b64(buf) { const u = new Uint8Array(buf); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); }
  function unb64(s) { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
  async function pack(obj) {
    const txt = JSON.stringify(obj), raw = new TextEncoder().encode(txt);
    if (typeof CompressionStream === 'undefined') return { bytes: raw, gz: false };
    const cs = new Blob([raw]).stream().pipeThrough(new CompressionStream('gzip'));
    return { bytes: new Uint8Array(await new Response(cs).arrayBuffer()), gz: true };
  }
  async function unpack(bytes) {
    let u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (u[0] === 0x1f && u[1] === 0x8b) { if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot open compressed backups — use Chrome, Edge or Safari 16.4+'); u = new Uint8Array(await new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()); }
    let o; try { o = JSON.parse(new TextDecoder().decode(u)); } catch (e) { throw new Error('This is not an ORBIT backup file'); }
    if (!o || o.format !== FORMAT || !Array.isArray(o.lists)) throw new Error('This is not an ORBIT backup file');
    if (o.version > VERSION) throw new Error('This backup was made by a newer ORBIT — update ORBIT first');
    return o;
  }
  const summary = bak => (bak.lists || []).map(l => ({ name: l.displayName, kind: l.template === 'documentLibrary' ? 'library' : 'list', items: (l.items || []).length, files: (l.files || []).length, att: (l.items || []).reduce((s, i) => s + (i.att || []).length, 0), bytes: l.bytes || 0 }));

  /* ---------- network ---------- */
  async function req(conn, kind, url, opt) {
    opt = opt || {}; let tries = 0;
    for (;;) {
      const tok = await conn[kind](); if (!tok) throw new Error(kind === 'sp' ? 'No SharePoint token' : 'Not signed in');
      const h = Object.assign({ Authorization: 'Bearer ' + tok }, opt.headers || {});
      if (opt.json !== undefined) h['Content-Type'] = 'application/json';
      const r = await fetch(url, { method: opt.method || 'GET', headers: h, body: opt.json !== undefined ? JSON.stringify(opt.json) : opt.body });
      if ((r.status === 429 || r.status === 503 || r.status === 504) && tries < 6) { tries++; await sleep(Math.min(30, +(r.headers.get('Retry-After') || 0) || 2 * tries) * 1000); continue; }
      if (!r.ok && !opt.soft) { let m = ''; try { const j = await r.json(); m = (j.error && (j.error.message || (j.error.message && j.error.message.value))) || j['odata.error'] && j['odata.error'].message.value || ''; } catch (e) {} const e = new Error((opt.what || 'SharePoint') + ' failed (' + r.status + ')' + (m ? ': ' + m : '')); e.status = r.status; throw e; }
      return r;
    }
  }
  const gj = async (conn, path, opt) => (await req(conn, 'graph', /^https:/.test(path) ? path : G + path, opt)).json();
  async function all(conn, path, what) { let url = G + path, out = []; while (url) { const j = await gj(conn, url, { what }); out = out.concat(j.value || []); url = j['@odata.nextLink'] || ''; } return out; }
  async function siteOf(conn) {
    if (conn._site) return conn._site; const u = new URL(conn.siteUrl), p = u.pathname.replace(/\/+$/, '');
    const s = await gj(conn, '/sites/' + u.hostname + (p ? ':' + p : ''), { what: 'Opening the site' }); conn._site = { id: s.id, url: (s.webUrl || conn.siteUrl).replace(/\/+$/, ''), name: s.displayName }; return conn._site;
  }
  async function listsOf(conn) { const s = await siteOf(conn); return pickLists(await all(conn, '/sites/' + s.id + '/lists?$select=id,name,displayName,list,webUrl&$top=999', 'Reading the lists')); }
  const spBase = conn => conn._site ? conn._site.url : conn.siteUrl.replace(/\/+$/, '');
  const q = s => encodeURIComponent(s).replace(/'/g, "''");

  /* ---------- BACKUP ---------- */
  async function backup(conn, o) {
    o = o || {}; const step = o.onStep || (() => {}), s = await siteOf(conn), avail = await listsOf(conn);
    const want = o.lists ? avail.filter(l => o.lists.includes(l.displayName)) : avail, out = { format: FORMAT, version: VERSION, app: 'ORBIT', at: new Date().toISOString(), by: o.by || '', site: { url: s.url, name: s.name }, lists: [], warnings: [] };
    let spOk = !!conn.sp;
    for (let li = 0; li < want.length; li++) {
      const l = want[li], lib = l.list.template === 'documentLibrary', tag = `(${li + 1}/${want.length}) ${l.displayName}`;
      step(tag + ' — columns');
      const cols = (await all(conn, `/sites/${s.id}/lists/${l.id}/columns?$top=999`, 'Reading the columns of ' + l.displayName)).filter(keepCol).filter(c => !lib || c.name !== 'Title');
      const L = { name: l.name, displayName: l.displayName, template: l.list.template, columns: cols.map(c => Object.assign(colDef(c), { type: colType(c) })), items: [], files: [], bytes: 0 };
      if (!lib) {
        step(tag + ' — items'); const raw = await all(conn, `/sites/${s.id}/lists/${l.id}/items?$expand=fields&$top=999`, 'Reading ' + l.displayName);
        const names = new Set(cols.map(c => c.name).concat(cols.filter(c => c.personOrGroup || c.lookup).map(c => c.name + 'LookupId')));
        let n = 0;
        for (const it of raw) {
          const f = {}, src = it.fields || {}; Object.keys(src).forEach(k => { if (names.has(k)) f[k] = src[k]; });
          const row = { id: +it.id, f };
          if (o.attachments !== false && src.Attachments && spOk) {
            try {
              const r = await req(conn, 'sp', `${spBase(conn)}/_api/web/lists(guid'${l.id}')/items(${+it.id})/AttachmentFiles`, { headers: { Accept: 'application/json;odata=nometadata' }, what: 'Reading attachments' });
              row.att = [];
              for (const a of ((await r.json()).value || [])) {
                const fr = await req(conn, 'sp', `${spBase(conn)}/_api/web/GetFileByServerRelativeUrl('${q(a.ServerRelativeUrl)}')/$value`, { what: 'Downloading ' + a.FileName });
                const buf = await fr.arrayBuffer(); L.bytes += buf.byteLength; row.att.push({ n: a.FileName, b: b64(buf) });
              }
            } catch (e) { if (e.status === 401 || e.status === 403 || /token/i.test(e.message)) { spOk = false; out.warnings.push('Attachments were not copied: no access to SharePoint\'s file service (' + e.message + ')'); } else out.warnings.push(l.displayName + ' #' + it.id + ': attachment skipped — ' + e.message); }
          }
          L.items.push(row); if (++n % 50 === 0) step(tag + ' — ' + n + ' / ' + raw.length + ' items');
        }
      } else if (o.files !== false) {
        step(tag + ' — files'); const d = await gj(conn, `/sites/${s.id}/lists/${l.id}/drive?$select=id`, { what: 'Opening ' + l.displayName });
        const walk = async (path, itemId) => {
          for (const x of await all(conn, `/drives/${d.id}/items/${itemId}/children?$select=id,name,size,folder,file&$top=999`, 'Reading ' + l.displayName)) {
            const p = path ? path + '/' + x.name : x.name;
            if (x.folder) { L.files.push({ path: p, folder: true }); await walk(p, x.id); continue; }
            if (o.maxFile && x.size > o.maxFile) { out.warnings.push(l.displayName + '/' + p + ' skipped (larger than ' + Math.round(o.maxFile / 1048576) + ' MB)'); continue; }
            const r = await req(conn, 'graph', `${G}/drives/${d.id}/items/${x.id}/content`, { what: 'Downloading ' + p }), buf = await r.arrayBuffer();
            L.bytes += buf.byteLength; L.files.push({ path: p, b: b64(buf) }); if (L.files.length % 20 === 0) step(tag + ' — ' + L.files.length + ' files');
          }
        };
        await walk('', 'root');
      }
      out.lists.push(L);
    }
    return out;
  }

  /* ---------- RESTORE ---------- */
  /* what is in the target site now, for each list of the backup: new / empty / has N items */
  async function inspect(conn, bak) {
    const s = await siteOf(conn), have = await listsOf(conn), out = [];
    for (const L of bak.lists) {
      const t = have.find(x => x.displayName === L.displayName) || have.find(x => x.name === L.name);
      if (!t) { out.push({ name: L.displayName, state: 'new' }); continue; }
      if (L.template === 'documentLibrary') { out.push({ name: L.displayName, state: 'exists', id: t.id }); continue; }
      const j = await gj(conn, `/sites/${s.id}/lists/${t.id}/items?$select=id&$top=1`, { what: 'Reading ' + L.displayName });
      out.push({ name: L.displayName, state: (j.value || []).length ? 'data' : 'empty', id: t.id });
    }
    return out;
  }
  async function ensureList(conn, L, step) {
    const s = await siteOf(conn), have = await listsOf(conn), warn = [];
    let t = have.find(x => x.displayName === L.displayName) || have.find(x => x.name === L.name);
    const cols = L.columns.filter(c => c.name !== 'Title'), body = c => { const b = Object.assign({}, c); delete b.type; return b; };
    if (!t) {
      step('creating ' + L.displayName);
      try { t = await gj(conn, `/sites/${s.id}/lists`, { method: 'POST', json: { displayName: L.displayName, columns: cols.filter(c => !c.calculated).map(body), list: { template: L.template } }, what: 'Creating ' + L.displayName }); }
      catch (e) { t = await gj(conn, `/sites/${s.id}/lists`, { method: 'POST', json: { displayName: L.displayName, list: { template: L.template } }, what: 'Creating ' + L.displayName }); }
    }
    const now = new Set((await all(conn, `/sites/${s.id}/lists/${t.id}/columns?$select=name&$top=999`, 'Reading columns')).map(c => c.name));
    for (const c of cols.filter(c => !c.calculated).concat(cols.filter(c => c.calculated))) {
      if (now.has(c.name)) continue;
      const r = await req(conn, 'graph', `${G}/sites/${s.id}/lists/${t.id}/columns`, { method: 'POST', json: body(c), soft: true });
      if (r.ok) { now.add(c.name); continue; }
      if (!c.calculated) { const r2 = await req(conn, 'graph', `${G}/sites/${s.id}/lists/${t.id}/columns`, { method: 'POST', json: { name: c.name, displayName: c.displayName, text: { allowMultipleLines: true } }, soft: true }); if (r2.ok) { now.add(c.name); warn.push(L.displayName + ': column ' + c.name + ' was created as text'); continue; } }
      warn.push(L.displayName + ': column ' + c.name + ' could not be created');
    }
    return { id: t.id, cols: now, warn };
  }
  async function batch(conn, reqs) {   /* up to 20 Graph requests, run one after another (dependsOn) */
    const body = { requests: reqs.map((r, i) => Object.assign({ id: String(i + 1) }, r, i ? { dependsOn: [String(i)] } : {}, r.body ? { headers: { 'Content-Type': 'application/json' } } : {})) };
    const j = await gj(conn, '/$batch', { method: 'POST', json: body, what: 'Saving' });
    return (j.responses || []).sort((a, b) => +a.id - +b.id);
  }
  async function restoreList(conn, L, o) {
    const s = await siteOf(conn), step = o.onStep || (() => {}), res = { name: L.displayName, items: 0, files: 0, att: 0, placeholders: 0, kept: true, warn: [], errors: [] };
    const t = await ensureList(conn, L, step); res.warn.push(...t.warn);
    const cols = L.columns.filter(c => t.cols.has(c.name)), map = o.siteMap;
    if (L.template === 'documentLibrary') {
      const d = await gj(conn, `/sites/${s.id}/lists/${t.id}/drive?$select=id`, { what: 'Opening ' + L.displayName });
      for (const f of L.files) {
        if (f.folder) continue; const p = f.path.split('/').map(encodeURIComponent).join('/'), bytes = unb64(f.b);
        step(L.displayName + ' — ' + f.path);
        try {
          if (bytes.length <= 4 * 1048576) await req(conn, 'graph', `${G}/drives/${d.id}/root:/${p}:/content?@microsoft.graph.conflictBehavior=replace`, { method: 'PUT', body: bytes, headers: { 'Content-Type': 'application/octet-stream' }, what: 'Uploading ' + f.path });
          else {
            const up = await gj(conn, `/drives/${d.id}/root:/${p}:/createUploadSession`, { method: 'POST', json: { item: { '@microsoft.graph.conflictBehavior': 'replace' } }, what: 'Uploading ' + f.path });
            for (let i = 0; i < bytes.length; i += 3276800) { const part = bytes.subarray(i, Math.min(bytes.length, i + 3276800)); const r = await fetch(up.uploadUrl, { method: 'PUT', headers: { 'Content-Range': `bytes ${i}-${i + part.length - 1}/${bytes.length}` }, body: part }); if (!r.ok && r.status !== 202) throw new Error('upload failed (' + r.status + ')'); }
          }
          res.files++;
        } catch (e) { res.errors.push(f.path + ': ' + e.message); }
      }
      return res;
    }
    /* list: find the next ID with a probe item, then keep the old IDs */
    const items = L.items.slice().sort((a, b) => a.id - b.id); if (!items.length) return res;
    const base = `/sites/${s.id}/lists/${t.id}/items`;
    if (o.append) {
      res.kept = false;
      for (const it of items) { try { await gj(conn, base, { method: 'POST', json: { fields: writable(it.f, cols, map) }, what: 'Saving' }); res.items++; } catch (e) { res.errors.push('#' + it.id + ': ' + e.message); } if (res.items % 25 === 0) step(L.displayName + ' — ' + res.items + ' / ' + items.length); }
      return res;
    }
    /* the first item tells which ID SharePoint gives next; if it landed below its old ID it becomes a placeholder and is saved again later */
    step(L.displayName + ' — checking the next ID');
    const newIds = {}, phIds = [], first = items[0], f0 = await gj(conn, base, { method: 'POST', json: { fields: writable(first.f, cols, map) }, what: 'Saving ' + L.displayName }), g = +f0.id;
    let rest = items.slice(1);
    if (g === first.id) { newIds[first.id] = g; res.items++; }
    else if (g < first.id) { phIds.push(g); rest = items; }
    else { newIds[first.id] = g; res.items++; res.kept = false; }
    const P = plan(rest, g + 1);
    if (P.gaps > MAX_GAP) { res.kept = false; res.warn.push(L.displayName + ': ' + P.gaps + ' unused IDs — items get new IDs'); }
    const steps = P.gaps > MAX_GAP ? rest.map(i => ({ item: i })) : P.steps;
    if (P.shifted || g > first.id) { res.kept = false; res.warn.push(L.displayName + ': this list was used before, ' + (P.shifted + (g > first.id ? 1 : 0)) + ' item(s) got new IDs — delete the list and restore again to keep them'); }
    let i = 0, done = 0;
    while (i < steps.length) {
      const chunk = steps.slice(i, i + 20);
      const rs = await batch(conn, chunk.map(x => ({ method: 'POST', url: base, body: { fields: x.ph ? { Title: PLACEHOLDER } : writable(x.item.f, cols, map) } })));
      let ok = 0;
      for (let k = 0; k < chunk.length; k++) {
        const x = chunk[k], r = rs[k] || {};
        if (r.status >= 200 && r.status < 300) {
          const id = +(r.body && r.body.id); ok++;
          if (x.ph) phIds.push(id); else { newIds[x.item.id] = id; res.items++; if (x.want && id !== x.want) res.kept = false; }
          continue;
        }
        if (r.status === 424) break;   /* the ones after a failed request did not run — they go in the next round */
        if (r.status === 429 || r.status === 503) { await sleep(5000); break; }
        /* this item could not be saved: keep its ID taken (placeholder) so the next items still get theirs */
        if (!x.ph) res.errors.push('#' + x.item.id + ': ' + ((r.body && r.body.error && r.body.error.message) || 'HTTP ' + r.status));
        const ph = await gj(conn, base, { method: 'POST', json: { fields: { Title: PLACEHOLDER } }, what: 'Saving' }); phIds.push(+ph.id); ok++; break;
      }
      i += ok; done += ok; step(L.displayName + ' — ' + res.items + ' / ' + items.length + (P.gaps ? ' (+ ' + P.gaps + ' empty IDs)' : ''));
    }
    /* remove the placeholders */
    res.placeholders = phIds.length;
    for (let k = 0; k < phIds.length; k += 20) {
      step(L.displayName + ' — tidying up ' + Math.min(k + 20, phIds.length) + ' / ' + phIds.length);
      const rs = await gj(conn, '/$batch', { method: 'POST', json: { requests: phIds.slice(k, k + 20).map((id, j) => ({ id: String(j + 1), method: 'DELETE', url: base + '/' + id })) }, what: 'Tidying up' });
      (rs.responses || []).filter(r => r.status >= 300 && r.status !== 404).forEach(r => res.warn.push(L.displayName + ': a placeholder could not be deleted (HTTP ' + r.status + ')'));
    }
    /* attachments (SharePoint's own file service) */
    const withAtt = items.filter(it => it.att && it.att.length && newIds[it.id]);
    if (withAtt.length) {
      if (!conn.sp) res.warn.push(L.displayName + ': attachments not restored (no SharePoint file access)');
      else for (const it of withAtt) for (const a of it.att) {
        step(L.displayName + ' — attachment ' + a.n);
        try { await req(conn, 'sp', `${spBase(conn)}/_api/web/lists(guid'${t.id}')/items(${newIds[it.id]})/AttachmentFiles/add(FileName='${q(a.n)}')`, { method: 'POST', body: unb64(a.b), headers: { Accept: 'application/json;odata=nometadata' }, what: 'Attachment ' + a.n }); res.att++; }
        catch (e) { res.errors.push('#' + it.id + ' ' + a.n + ': ' + e.message); }
      }
    }
    return res;
  }
  async function restore(conn, bak, o) {
    o = o || {}; const s = await siteOf(conn), step = o.onStep || (() => {}), pick = o.lists ? bak.lists.filter(l => o.lists.includes(l.displayName)) : bak.lists;
    const st = o.state || await inspect(conn, bak), out = [], siteMap = o.keepUrls ? null : siteMapper(bak.site && bak.site.url, s.url);
    for (let k = 0; k < pick.length; k++) {
      const L = pick[k], cur = st.find(x => x.name === L.displayName) || { state: 'new' };
      step(`(${k + 1}/${pick.length}) ${L.displayName}`);
      if (cur.state === 'data' && !o.append) { out.push({ name: L.displayName, skipped: 'already has items' }); continue; }
      try { out.push(await restoreList(conn, L, Object.assign({}, o, { siteMap, append: cur.state === 'data' && o.append, onStep: m => step(`(${k + 1}/${pick.length}) ${m}`) }))); }
      catch (e) { out.push({ name: L.displayName, failed: e.message }); }
    }
    return out;
  }

  const api = { FORMAT, VERSION, PLACEHOLDER, pickLists, keepCol, colDef, colType, writable, siteMapper, plan, b64, unb64, pack, unpack, summary, backup, inspect, restore, restoreList, siteOf, listsOf, version: '1' };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ORBIT_BAK = api;
})(typeof window !== 'undefined' ? window : globalThis);
