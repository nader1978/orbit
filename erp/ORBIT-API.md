# ORBIT API — set-up and reference (build 534)

ORBIT gets a public API so other systems can **read** its data, **send data in**, **be told when things change**, and so ORBIT can **call their APIs** and **send scheduled files**. It runs in the same gateway as the online shop:

* **Cloudflare Worker** `orbit-shop-gateway` (free plan is enough): `https://orbit-shop-gateway.<you>.workers.dev/api/v1`
* **or your own server**: `shop-gateway/node/orbit-gateway-node.mjs` (Node.js 18+, same code). Use it for clients who want everything on-premise.

```
 other systems ──HTTPS + API key──► gateway /api/v1 ──Microsoft Graph (app sign-in)──► SharePoint lists (ORBIT data)
                                        │ writes are queued in Api_Inbox ──► ORBIT (API PC) applies them with ORBIT's rules
 ORBIT changes ─► Api_Events ─► gateway (every minute, Cron) ─► webhooks (signed) / connectors (their API, mapped fields)
 Api_Exports ─► gateway (every minute checks what is due) ─► CSV / JSON to SharePoint folder, e-mail or a URL
```

## 1 · Set-up (about 20 minutes)

1. **Upload build 534** to GitHub (`erp/` folder), open ORBIT, press Ctrl + F5. Version: **02.78.26.62**.
2. **Gateway code** — Cloudflare → Worker `orbit-shop-gateway` → Edit code → paste `erp/shop-gateway/orbit-shop-gateway.js` (version **2.0.0**) → **Deploy**. Make sure the new version is **Active** (Deployments).
3. **Cron Trigger** — Worker → Settings → **Triggers** → Cron Triggers → **Add** → `* * * * *` (every minute) → Add. Webhooks, connector flows and exports run from it.
4. **Optional variables** (Worker → Settings → Variables and Secrets):
   * `API_MAILBOX` (Text) — the mailbox that sends export e-mails (default: `SHOP_MAILBOX`). The Azure app already has Mail.Send.
   * `CONN_<NAME>` (**Secret**) — one per connector that needs a key / password / client secret, e.g. `CONN_PARTNER`. ORBIT only stores the *name*.
5. **ORBIT → Integration → API Portal → ⚙️ Set-up**
   * **Create the API lists** (Api_Settings, Api_Clients, Api_Inbox, Api_Log, Api_Events, Api_Subscriptions, Api_Connectors, Api_Exports).
   * **Gateway address** = the Worker address (e.g. `https://orbit-shop-gateway.nader-alnajjar.workers.dev`) → Save.
   * **Create the portal key for this browser** — makes this browser the **API PC** (keep ORBIT open on it, like the shop PC). It applies queued requests every minute, raises events when ORBIT records change, and publishes the stock every 10 minutes.
   * **Check the gateway** → all ticks green ("last scheduled run" appears a minute after the Cron Trigger is added).
6. **🔑 Keys** → **New API key** for each other system: name, owner, access per area (Sales & customers · Items & stock · Purchasing & suppliers · Finance & e-invoices: none / read / read + send), optional IP allow-list, expiry, calls per minute. **The key is shown once** — give it to the other system's team. Rotate or switch off any time.

## 2 · Reading data

`GET /api/v1/{resource}` and `GET /api/v1/{resource}/{key or id}` — header `Authorization: Bearer orbit_…`

| Area | Resources (`/{key}`) |
|---|---|
| Sales & customers | `customers` (id), `customer_accounts` (customerId), `leads` (leadNo), `quotations` (qtNo), `sales_orders` (soNo), `deliveries` (dnNo), `shop_orders` (orderNo), `price_lists` |
| Items & stock | `items` (code), `warehouses` (code), `stock` (`?item=&warehouse=`), `stock_documents` (docNo), `stock_moves` |
| Purchasing & suppliers | `suppliers` (id), `purchase_requests` (reqNo), `purchase_orders` (poNo), `goods_receipts` (grnNo) |
| Finance & e-invoices | `accounts` (code), `journals` (entryNo), `journal_lines`, `supplier_bills` (billNo), `payments` (payNo), `einvoices` (docNumber), `einvoice_products` |

Options: `?limit=` (1–500, default 100) · `?cursor=` (the `next` value of the previous page) · `?updated_since=2026-12-01T00:00:00Z` · `?fields=soNo,total,status` · up to 3 equality filters, e.g. `?status=approved&customerId=12`. Newest first. Answer: `{ "data": [...], "count": n, "next": "…" | null }`.

Field names are ORBIT's column names in camelCase (`soNo`, `customerName`, `deliveryDate`, `total`); JSON columns arrive as objects (`lines`, `history`, `checks`). `createdAt` / `updatedAt` are added.

## 3 · Sending data in

`POST /api/v1/{resource}` (create) · `PATCH /api/v1/{resource}/{key}` (change). The gateway checks the data at once (422 with `details` when something is wrong) and **queues** it; ORBIT applies it with its own rules (numbering, VAT, credit / stock checks, approvals). Documents arrive as **drafts** that staff approve or post.

| Resource | Create | Change | Required |
|---|---|---|---|
| `customers` | ✓ | ✓ | name (trn 15 digits, email optional; phone / creditLimit / priceList / salesperson go to the sales account) |
| `suppliers` | ✓ | ✓ | name |
| `items` | ✓ | ✓ (by code) | code, name |
| `leads` | ✓ | ✓ | company or contact |
| `sales_orders` | ✓ (draft) | – | customerId **or** customer {name,…}; lines [{itemCode or description, qty, price?, disc?, vat?}] (price defaults to the item's sales price) |
| `purchase_orders` | ✓ (draft) | – | supplierId; lines [{itemCode, qty, price} or {description, qty, price, accountCode}] |
| `supplier_bills` | ✓ (draft) | – | supplierId, supplierInvNo, billDate, lines [{description, qty, price, vat, accountCode}] |
| `journals` | ✓ (draft) | – | date, lines [{accountCode, debit / credit}] — balanced |

Answer **202** `{ "request": { "id": "R…", "status": "queued", "statusUrl": "/api/v1/requests/R…" } }`. Follow `GET /api/v1/requests/{id}` → `done` with the new number (`soNo`, `poNo`, `code`, …) or `failed` with the reasons — or subscribe to `request.done` / `request.failed`. Send an **`Idempotency-Key`** header (their own unique id) so a retry never creates a second record. Requests are applied while the API PC is open (within about a minute).

## 4 · Webhooks & flows (ORBIT tells other systems)

**🔔 Webhooks & flows → New**: events (e.g. `sales_order.created`, `sales_order.status_changed`, `purchase_order.*`, `item.low_stock`, `request.done`, or `*`), and where to send:

* **A URL** (webhook) — ORBIT POSTs `{ id, event, resource, at, data }` with headers `X-Orbit-Event`, `X-Orbit-Delivery`, `X-Orbit-Signature: t=<unix time>,v1=<HMAC-SHA256(secret, "<t>.<body>")>`.
* **A connector** (their API) + path + method, optionally with a **field mapping** so the body matches their format:

```json
{ "externalRef": "$.data.soNo", "customer": "$.data.customerName|upper", "total": "$.data.total|number",
  "items": ["$.data.lines", { "sku": "$.code", "quantity": "$.qty", "line": "$.$index" }], "source": "ORBIT" }
```

`"$.path"` takes a value · `["$.data.lines", {…}]` maps each line · formats `|number |string |upper |lower |date |bool |json` · any other text is sent as it is. **Preview with a real record** shows the result before saving.

Delivery: every minute (Cron). 2xx = delivered; otherwise retried after 1, 5, 15, 60 minutes, 3 h and 12 h, then marked failed (Overview / Webhooks tab show it). Events are raised only for subscribed patterns, so nothing piles up.

## 5 · Connectors (ORBIT calls their API)

**🔌 Connectors → New**: base address, sign-in (none · API key in a header · bearer token · user + password · OAuth 2 client credentials with token address and scope), the **secret name** (`CONN_…`) whose value you put in the gateway as a Secret, and a test path. **Test the connection** calls it through the gateway. Used by flows (§4) and by exports (§6).

## 6 · Scheduled exports

**📁 Exports → New**: data (any resource or `stock`), format (CSV for Excel / JSON), all rows or only those changed since the last run, optional filter (`status=approved`), every hour / day / week at a Dubai time, and the destination:

* **SharePoint folder** — `Documents › OrbitApi › exports › <name>/<name>-YYYYMMDDHHMM.csv`
* **E-mail** (up to 3 MB) from `API_MAILBOX`
* **A URL or connector** (POST of the file)

**Run now** runs it at once. *SFTP is not available from Cloudflare; use the SharePoint folder (synced to a PC with OneDrive) or a URL.*

## 7 · Security

* Keys: `orbit_<id>_<40 characters>`; ORBIT keeps only the SHA-256 fingerprint. Per-key access areas, IP allow-list, expiry, rate limit; switch off / rotate in seconds. Every call is written to **Api_Log** (key, path, result, time, country — no bodies).
* The gateway signs in to SharePoint as the Azure app; other systems never get Microsoft credentials. Passwords of other systems live only in the gateway (`CONN_…`); a connector can use only `CONN_` names.
* Writes never touch posted figures directly: they are queued and applied by ORBIT's own code as drafts.
* `Sites.ReadWrite.All` and `Mail.Send` are tenant-wide; IT can narrow them (Sites.Selected, Exchange application access policy).

## 8 · Own server (Node.js)

```
copy erp/shop-gateway/orbit-shop-gateway.js and erp/shop-gateway/node/ to the server
cd node && cp .env.example .env   # fill in TENANT_ID, CLIENT_ID, CLIENT_SECRET, SITE_URL (+ optional settings)
node orbit-gateway-node.mjs        # or: pm2 start orbit-gateway-node.mjs --name orbit-gateway
```

Put HTTPS in front (IIS, nginx, Caddy or Azure App Service) and use that address in ORBIT. The jobs run every minute inside the process (no Cron needed). Set `TRUST_PROXY=1` behind a proxy.

## 9 · Troubleshooting

| Symptom | Fix |
|---|---|
| 401 `invalid_key` | Wrong / rotated key, or the key was created less than a minute ago on another gateway instance — wait a minute |
| 403 `scope` | Give the key access to that area (Keys tab) |
| 202 but nothing happens | The API PC is closed or has no portal key — Overview tab; Requests → Apply now |
| Request `failed` | Open it in Requests: the reasons are listed (unknown item, customer, account, unbalanced journal…) |
| Webhooks not sent / "no scheduled run" | Add the Cron Trigger `* * * * *` and deploy |
| Export e-mail fails | Set `API_MAILBOX` (or `SHOP_MAILBOX`) and keep Mail.Send granted |
| `bad_filter` | Filter fields are camelCase column names; large lists (> 5,000 rows) need the column indexed in SharePoint |
