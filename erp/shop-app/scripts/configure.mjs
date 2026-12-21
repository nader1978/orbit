/* ORBIT shop app — turns app.json (written by ORBIT → Online Shop → Settings → 📱 Mobile app) into the
   Capacitor settings, the offline page and the icon / splash pictures. Run before `npx cap add` / `npx cap sync`. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const P = f => path.join(ROOT, f);
const app = JSON.parse(fs.readFileSync(P('app.json'), 'utf8'));
const fail = m => { console.error('app.json: ' + m); process.exit(1); };

/* ---------- checks: the stores refuse these later, so stop here with a clear message ---------- */
if (!/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2,}$/.test(app.id || '')) fail('"id" must look like net.yourcompany.shop (lower-case, at least 3 parts) — it can never change after the first store upload');
let url; try { url = new URL(app.url); } catch (e) { fail('"url" must be the shop address, e.g. https://shop.example.com/'); }
if (url.protocol !== 'https:') fail('"url" must start with https://');
const name = String(app.name || '').trim(); if (!name || name.length > 30) fail('"name" is needed (at most 30 letters — the App Store limit)');
const color = /^#[0-9a-f]{6}$/i.test(app.color || '') ? app.color : '#0f766e', bg = /^#[0-9a-f]{6}$/i.test(app.background || '') ? app.background : '#ffffff';
if (!/^\d+\.\d+\.\d+$/.test(app.version || '')) fail('"version" must look like 1.0.0');
if (!(Number.isInteger(app.build) && app.build > 0)) fail('"build" must be a whole number above 0 (raise it for every store upload)');
const host = url.host, allow = [host].concat((app.allow || []).filter(h => /^[a-z0-9*.-]+$/i.test(h)));

/* ---------- Capacitor settings: the app shows the live shop website, so every change published
   from ORBIT is in the app at once (no store update needed). The offline page shows when there is no internet. ---------- */
const cfg = {
  appId: app.id, appName: name, webDir: 'www',
  server: { url: url.href, cleartext: false, androidScheme: 'https', errorPath: 'offline.html', allowNavigation: allow },
  loggingBehavior: 'none',
  appendUserAgent: 'OrbitShopApp/' + app.version,
  backgroundColor: bg,
  android: { allowMixedContent: false, captureInput: true, webContentsDebuggingEnabled: false },
  ios: { contentInset: 'never', scrollEnabled: true, allowsLinkPreview: false, preferredContentMode: 'mobile' },
  plugins: {
    SplashScreen: { launchShowDuration: 1500, launchAutoHide: true, backgroundColor: color, showSpinner: false, androidScaleType: 'CENTER_CROP', splashFullScreen: false, splashImmersive: false },
    StatusBar: { backgroundColor: color, style: 'DARK', overlaysWebView: false }
  }
};
fs.writeFileSync(P('capacitor.config.json'), JSON.stringify(cfg, null, 2) + '\n');

/* ---------- local pages (only seen when the shop cannot be reached) ---------- */
fs.mkdirSync(P('www'), { recursive: true });
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const page = (title, body) => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>${esc(title)}</title>
<style>html,body{margin:0;height:100%;font:16px -apple-system,system-ui,Segoe UI,Roboto,sans-serif;background:${bg};color:#1f2937}main{min-height:100%;display:grid;place-items:center;text-align:center;padding:24px;box-sizing:border-box}
.ic{width:84px;height:84px;border-radius:22px;background:${color};color:#fff;display:grid;place-items:center;font-size:40px;margin:0 auto 18px}h1{font-size:21px;margin:0 0 8px}p{margin:0 0 6px;color:#6b7280}
button{margin-top:18px;border:0;border-radius:14px;padding:14px 26px;background:${color};color:#fff;font:600 16px inherit}</style></head><body><main><div>${body}</div></main></body></html>`;
fs.writeFileSync(P('www/offline.html'), page(name, `<div class="ic">📡</div><h1>No internet connection</h1><p>Check your connection and try again.</p><p dir="rtl">لا يوجد اتصال بالإنترنت — حاول مرة أخرى.</p>
<button onclick="location.href=${esc(JSON.stringify(url.href))}">Try again · إعادة المحاولة</button><script>addEventListener('online',()=>location.href=${JSON.stringify(url.href)})</script>`));
fs.writeFileSync(P('www/index.html'), page(name, `<div class="ic">🛍</div><h1>${esc(name)}</h1><p>Loading…</p><script>location.replace(${JSON.stringify(url.href)})</script>`));

/* ---------- pictures for @capacitor/assets: from assets/icon.png (1024×1024, made by ORBIT from the shop logo) ---------- */
const sharp = (await import('sharp')).default;
const A = f => P('assets/' + f);
fs.mkdirSync(P('assets'), { recursive: true });
if (!fs.existsSync(A('icon.png'))) {   /* no icon yet: the initials on the shop colour */
  const ini = name.split(/\s+/).slice(0, 2).map(w => Array.from(w)[0] || '').join('').toUpperCase() || 'S';
  await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024"><rect width="1024" height="1024" fill="${color}"/><text x="512" y="560" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="${ini.length > 1 ? 420 : 520}" fill="#fff" text-anchor="middle" dominant-baseline="middle">${esc(ini)}</text></svg>`)).png().toFile(A('icon.png'));
  console.log('assets/icon.png made from the initials ' + ini);
}
const icon = sharp(A('icon.png')).resize(1024, 1024, { fit: 'contain', background: color }).flatten({ background: color });
await icon.clone().png().toFile(A('icon-only.png'));                                         /* iPhone + old Android */
await sharp({ create: { width: 1024, height: 1024, channels: 4, background: color } }).png().toFile(A('icon-background.png'));
const fg = await sharp(A('icon.png')).resize(660, 660, { fit: 'contain', background: color }).flatten({ background: color }).png().toBuffer();   /* Android cuts the corners of adaptive icons: keep the logo in the safe middle */
await sharp({ create: { width: 1024, height: 1024, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite([{ input: fg, gravity: 'center' }]).png().toFile(A('icon-foreground.png'));
const mid = await sharp(A('icon.png')).resize(560, 560, { fit: 'contain', background: color }).flatten({ background: color }).png().toBuffer();
for (const f of ['splash.png', 'splash-dark.png']) await sharp({ create: { width: 2732, height: 2732, channels: 4, background: color } }).composite([{ input: mid, gravity: 'center' }]).png().toFile(A(f));
console.log(`configured ${name} · ${app.id} · ${app.version} (${app.build}) · ${url.href}`);
