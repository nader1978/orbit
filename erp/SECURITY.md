# ORBIT security — test results and hardening (build 536 · gateway 2.1.0)

Tested on 1 December 2026: the Orbit website, the online shop, the Cloudflare gateway (shop messages, customer accounts, card payments, ORBIT API v1) and the ORBIT ERP pages. The method was a code review of every file, automated scans for unsafe code, and attack tests (`tests/security_gw.test.mjs`, 9 attacks), plus the existing end-to-end tests. The live sites could not be scanned from the test machine, so the checks in section 4 are for you to run.

## 1. What was already strong
- No passwords, keys or tokens in any published file (checked automatically).
- Customer sign-up: 6-digit code by e-mail. The code is stored only as a keyed hash, bound to the e-mail address, its expiry and the exact details. Limits: 5 tries, 1 code a minute, 8 codes a day. Sign-in keys are signed and can be revoked.
- API keys: only a SHA-256 hash is stored, keys are compared in constant time, and each key has scopes, an IP allow-list, an expiry and a rate limit. Every call is logged.
- Webhooks are signed (HMAC). CSV exports are protected against formula injection. File names and order numbers are strictly checked.
- Customer text is escaped before it is shown in the shop, ORBIT and e-mails. The website shows only fixed text.

## 2. Risks found and fixed

| # | Risk | Level | Fix |
|---|------|-------|-----|
| 1 | **Payment reuse**: a customer could pay one order, then send that payment reference for a second order with the same total, and ORBIT marked it paid | High | The gateway now confirms that the payment belongs to *that* order number (Stripe `client_reference_id`, N-Genius `merchantOrderReference`, Telr cart id). ORBIT refuses a reference already used by another order. A fake reference can no longer overwrite the real one. |
| 2 | **Code in a setting**: the Excel-upload "Row filter" ran as JavaScript, so anyone able to edit that setting could run code in every user's browser | High | Replaced with a safe filter language (`row.Status === "Active" && row.Qty > 0`, `.includes()`, etc.). No code is run. |
| 3 | Outside scripts (Excel library, EmailJS) loaded from a public CDN with a floating version, so a CDN compromise would run inside ORBIT | Medium | Both are now served from ORBIT itself (`js/vendor/`) at fixed versions. |
| 4 | No Content Security Policy on the pages | Medium | Added to ORBIT, the shop and the website: scripts only from our own site, no plugins, no `<base>` tricks, forms only to our own site. The website may only talk to the gateway. |
| 5 | Card payment could return the customer to any website (open redirect) | Medium | Return addresses must be on our own sites (`ALLOWED_ORIGIN`). |
| 6 | CORS allowed any website when `ALLOWED_ORIGIN` was empty, and only one address could be set | Medium | `ALLOWED_ORIGIN` takes a list. Only listed sites get answers they can read in a browser. |
| 7 | Server errors could show internal details (provider messages that may include key fragments) | Medium | The public sees "Something went wrong (ref xxx)". Details go to the Cloudflare log only. Admin API keys still see the details. |
| 8 | Connector / webhook addresses could point at private or internal networks (SSRF), which matters on the Node server | Medium | Private, loopback, link-local and metadata addresses and `user:pw@` addresses are blocked. Redirects are not followed. `ALLOW_PRIVATE_URLS=1` allows them on purpose. |
| 9 | Parallel wrong codes could slip past the 5-try limit | Low | Each try is counted *before* the code is checked. |
| 10 | SVG product photos could carry script | Low | Served with a sandbox policy and `nosniff`. |
| 11 | Missing security headers | Low | Gateway sends `nosniff`, `X-Frame-Options DENY`, `Referrer-Policy no-referrer` and HSTS. |
| 12 | Rate limits were per Worker copy only. Proof uploads and card-session creation had no limit of their own | Low | Separate limits for uploads (6/min) and payments (10/min), plus an optional Cloudflare Rate Limiting binding `RATE_LIMITER` that works across all copies. |
| 13 | API filters could probe hidden columns. Disabled keys kept working for up to 60 s | Low | Hidden and system columns can't be filtered, cursors are checked, and the key cache is 30 s. |

## 3. Deploy the fixes
1. **ORBIT, shop and website**: upload `update_536` (all files keep their paths). The website's `index.html` goes to the site root.
2. **Gateway**: paste `erp/shop-gateway/orbit-shop-gateway.js` into the Worker, then **Deploy**. Check that `?` shows `"version":"2.1.0"`.
3. **Gateway variable** `ALLOWED_ORIGIN` = `https://orbit.alnajjar.net` (add other addresses, separated by commas, if the shop or ORBIT run elsewhere). **Required**: without it, card payments may return anywhere and any website can call the gateway.

## 4. Settings only you can change (strongly recommended)
1. **Microsoft 365 / Azure app** (the gateway's app registration):
   - Replace `Sites.ReadWrite.All` with **`Sites.Selected`** and give the app write access to the ORBIT site only. Then a leaked secret cannot touch other SharePoint sites.
   - Limit **Mail.Send** to the shop mailbox with an Exchange application access policy: `New-ApplicationAccessPolicy -AppId <client id> -PolicyScopeGroupId shop@yourdomain -AccessRight RestrictAccess`. Without it, the app can send e-mail as *anyone* in the company.
   - Give the client secret an expiry of 6–12 months and put a reminder in the calendar to renew it.
2. **SharePoint site permissions**: everyone who is a member of the ORBIT site can read and change every list, including `Api_Clients` (who can use the API) and `Shop_Accounts`. Keep membership to staff who need ORBIT. For `Api_*` lists, break permission inheritance and allow only admins.
3. **MFA** (two-step sign-in) on Microsoft 365, GitHub and Cloudflare for every admin account.
4. **GitHub token** (used to publish the shop): a *fine-grained* token for the one repository, **Contents: Read and write** only, with an expiry. Never a classic token with all repos.
5. **Cloudflare**: SSL/TLS "Full (strict)", "Always Use HTTPS", HSTS on. Optionally, add a WAF rate-limiting rule (e.g. 60 POST/min per IP on the gateway) or a `RATE_LIMITER` binding.
6. **Card provider**: use a *restricted* Stripe key (Checkout Sessions: write only) instead of the full secret key.
7. **Excel imports**: the Excel library (SheetJS 0.18.5, the last npm release) has known flaws when opening *crafted* files. Only import files from people you trust. Upgrading to SheetJS 0.20.x (from cdn.sheetjs.com) removes this.

## 5. Remaining accepted risks
- Pages still allow inline scripts (`'unsafe-inline'`), because ORBIT's print windows and the single-file shop use them. The protection against injected script is the escaping of all data, which the review confirmed.
- E-mail sign-in codes are as safe as the customer's mailbox.
- Order tracking and cancelling use order number + mobile number. The order number is random (about 41 bits), so guessing is not practical.
- Anyone who is an ORBIT user is trusted by design (ORBIT runs in their browser with their SharePoint access). Protect it with the site permissions in 4.2.

## 6. Re-test
`node tests/security_gw.test.mjs` → `SECURITY OK · 9 checks`. Run it after every gateway change.
