/* ORBIT online shop — offline support for the app.
   Pages, scripts and the catalogue: the newest from the internet first, the saved copy when offline.
   Product pictures: the saved copy first (they never change under the same name).
   Orders, sign-in and anything sent to the shop gateway (POST) are never saved or replayed. */
const V = 'orbit-shop-578', PICS = 'orbit-shop-pics', MAXPICS = 400;
const SHELL = ['./', 'index.html', 'seller.html', 'config.js', 'js/shop-core.js', 'js/shop-app.js', 'manifest.webmanifest', 'icons/app-192.png'];

self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => Promise.all(SHELL.map(u => c.add(new Request(u, { cache: 'reload' })).catch(() => {})))).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V && k !== PICS).map(k => caches.delete(k)))).then(() => self.clients.claim())); });

const isPic = u => /\/img\/[^/?#]+\.(webp|jpe?g|png|gif|avif)$/i.test(u.pathname) || (u.searchParams.get('a') === 'img' && u.searchParams.get('f'));
async function trim() { const c = await caches.open(PICS), ks = await c.keys(); for (let i = 0; i < ks.length - MAXPICS; i++) await c.delete(ks[i]); }

async function netFirst(req) {
  const c = await caches.open(V);
  try { const r = await fetch(req); if (r && r.ok && r.type !== 'opaque') c.put(req, r.clone()); return r; }
  catch (e) { const hit = await c.match(req, { ignoreSearch: req.mode === 'navigate' || /\.(js|css|json|webmanifest)$/.test(new URL(req.url).pathname) }); if (hit) return hit;
    if (req.mode === 'navigate') { const page = (await c.match(new URL(req.url).pathname.endsWith('seller.html') ? 'seller.html' : 'index.html', { ignoreSearch: true })) || (await c.match('./')); if (page) return page;
      return new Response('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline</title><body style="font:16px system-ui;display:grid;place-items:center;min-height:90vh;text-align:center;color:#334155"><div><div style="font-size:54px">📡</div><h2>You are offline</h2><p>Check your internet connection and try again.</p><p dir="rtl">لا يوجد اتصال بالإنترنت — حاول مرة أخرى.</p><button onclick="location.reload()" style="border:0;border-radius:12px;padding:12px 22px;background:#0f766e;color:#fff;font:600 15px system-ui">Try again</button></div>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } }); }
    throw e; }
}
async function picFirst(req) {
  const c = await caches.open(PICS), hit = await c.match(req); if (hit) return hit;
  const r = await fetch(req); if (r && (r.ok || r.type === 'opaque')) { c.put(req, r.clone()); trim(); } return r;
}
self.addEventListener('fetch', e => {
  const req = e.request; if (req.method !== 'GET') return;          /* orders, sign-in, payments: straight to the internet */
  const u = new URL(req.url); if (!/^https?:$/.test(u.protocol)) return;
  if (isPic(u)) return e.respondWith(picFirst(req).catch(() => caches.match(req)));
  if (u.origin !== self.location.origin) return;                     /* fonts, maps, payment pages: the browser handles them */
  if (u.pathname.includes('/track/')) return;
  if (/\/app\/[^/]+\.(apk|json)$/.test(u.pathname)) return;      /* the Android app download: always fresh, never kept on the phone twice */                        /* order tracking is always live */
  e.respondWith(netFirst(req));
});
/* the page can ask the new version to take over at once */
self.addEventListener('message', e => { if (e.data === 'skipWaiting') self.skipWaiting(); });
