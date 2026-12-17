/* ORBIT gateway on your own server (Node.js 18+) — the SAME code as the Cloudflare Worker (../orbit-shop-gateway.js):
   online shop messages, customer accounts and the ORBIT API v1, plus the every-minute jobs (webhooks, flows, exports).
   Use it for clients who want everything on-premise or on their own cloud VM.

   1. Copy this folder and ../orbit-shop-gateway.js to the server (keep the same layout).
   2. Put the settings in a file named .env next to this file (never commit it), e.g.
        TENANT_ID=…  CLIENT_ID=…  CLIENT_SECRET=…  SITE_URL=https://contoso.sharepoint.com/sites/erp
        SHOP_MAILBOX=shop@contoso.com  SESSION_SECRET=…  API_MAILBOX=…  CONN_PARTNER=…  PORT=8788
   3. node orbit-gateway-node.mjs        (or as a service: pm2 start orbit-gateway-node.mjs --name orbit-gateway)
   4. Put it behind HTTPS (IIS / nginx / Caddy / Azure App Service) and use that address in ORBIT. */
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url'; import { webcrypto } from 'node:crypto';
if (!globalThis.crypto) globalThis.crypto = webcrypto;
const here = path.dirname(fileURLToPath(import.meta.url));
const env = {}; try { fs.readFileSync(path.join(here, '.env'), 'utf8').split(/\r?\n/).forEach(l => { const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(l); if (m && !l.trim().startsWith('#')) env[m[1]] = m[2].replace(/^["']|["']$/g, ''); }); } catch (e) {}
Object.keys(process.env).filter(k => /^(TENANT_ID|CLIENT_ID|CLIENT_SECRET|SITE_URL|LIBRARY_PATH|ALLOWED_ORIGIN|SHOP_MAILBOX|SESSION_SECRET|API_MAILBOX|CARD_PROVIDER|STRIPE_.*|NGENIUS_.*|TELR_.*|CONN_.*|PORT|TRUST_PROXY)$/.test(k)).forEach(k => { env[k] = process.env[k]; });
const gw = (await import(new URL('../orbit-shop-gateway.js', import.meta.url))).default;
const pending = new Set(), ctx = { waitUntil: p => { const q = Promise.resolve(p).catch(e => console.error('[bg]', e.message)); pending.add(q); q.finally(() => pending.delete(q)); } };
const server = http.createServer(async (req, res) => {
  try {
    const chunks = []; let size = 0; for await (const c of req) { size += c.length; if (size > 7e6) { res.writeHead(413); return res.end(); } chunks.push(c); }
    const h = new Headers(); for (const [k, v] of Object.entries(req.headers)) if (v != null) h.set(k, Array.isArray(v) ? v.join(', ') : v);
    const ip = env.TRUST_PROXY === '1' ? String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress : req.socket.remoteAddress; h.set('cf-connecting-ip', ip || 'x');
    const r = await gw.fetch(new Request('http://' + (req.headers.host || 'localhost') + req.url, { method: req.method, headers: h, body: ['GET', 'HEAD'].includes(req.method) || !chunks.length ? undefined : Buffer.concat(chunks) }), env, ctx);
    res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(Buffer.from(await r.arrayBuffer()));
  } catch (e) { res.writeHead(500, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: String(e.message || e) })); }
});
const port = Number(env.PORT) || 8788; server.listen(port, () => console.log(`ORBIT gateway (Node) on http://localhost:${port}  ·  API: http://localhost:${port}/api/v1`));
let running = false; const tick = async () => { if (running) return; running = true; try { await gw.scheduled({ cron: '* * * * *' }, env, ctx); } catch (e) { console.error('[jobs]', e.message); } finally { running = false; } };
setTimeout(tick, 5000); setInterval(tick, 60000);
process.on('SIGTERM', async () => { server.close(); await Promise.allSettled([...pending]); process.exit(0); });
