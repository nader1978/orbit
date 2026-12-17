# ORBIT Online Shop — set-up guide (SharePoint, no server of your own)

The shop website is a static site (any host: GitHub Pages, the Orbit site, Azure Static Web Apps).
It never talks to SharePoint directly. It sends everything to one **connection service** — the free **ORBIT shop gateway** (Cloudflare Worker, section 2A) or a **Power Automate flow** (Premium, section 2) — and ORBIT does the rest.

```
 customer ──► shop website ──► Power Automate flow ──► SharePoint
                 ▲                    │   (Shop_Inbox list, OrbitShop folder)
                 │                    ▼
                 └── catalogue, photos, tracking ◄── ORBIT (staff, signed in)
```

| Who | Does what |
|---|---|
| **ORBIT → Distributions → Online Shop** | products for the web, prices incl. VAT, photos, categories, coupons, settings; **publishes** `OrbitShop/catalog.json` and photos; takes new orders every minute (sales order, stock check, customer, payment), e-mails the customer |
| **ORBIT → Warehouse → Online orders** | pick list → picking (barcode check) → packed → **release to distribution** (delivery note; paid orders get their e-invoice draft) |
| **ORBIT → Distributions → Web deliveries** | assign driver, vehicle, day, time slot → route sheet → on the way → delivered (cash collected) / not delivered; drivers use **📱 My deliveries** on their phone and can share their location |
| **ORBIT → Finance → Web payments** | bank transfers (view the customer's proof, confirm → receipt), card payments, cash per driver, refunds |
| **The flow** | gives the website the catalogue, photos and tracking files; writes each order / proof / cancel request into the `Shop_Inbox` list; talks to the card company |

New orders are picked up while **any** ORBIT user has one of the four shop pages open (every minute). Keep ORBIT open on one PC in the shop or warehouse during working hours, or orders wait in `Shop_Inbox` until someone opens a shop page.

## 0 · Before you have the Premium licence (works today)

**Why a flow at all?** Your data lives in SharePoint, and SharePoint only answers people signed in with your company's Microsoft accounts. Website customers are anonymous. Something has to sit in between that is signed in to SharePoint *and* accepts requests from the public internet — that is the flow's **"When an HTTP request is received"** trigger, which is a Premium feature. It gives the website the products and photos, saves orders into `Shop_Inbox`, serves the tracking pages, receives transfer proofs, and holds the card company's secret keys.

Until then the shop runs **not connected** (ORBIT → Online Shop → 🔌 Website connection):

| Part | Without the flow |
|---|---|
| Products, prices, photos, stock, order tracking | **Automatic through GitHub**: the shop website is inside the ORBIT repository (`erp/shop/` → `https://orbit.alnajjar.net/erp/shop/`). In **Website connection → Website on GitHub** enter the owner, repository and a fine-grained token (this repository only, *Contents: Read and write*). ORBIT then commits `erp/shop/data/` itself — catalogue, photos and tracking files — after each publish, after orders change and every 5 minutes (one commit; GitHub Pages updates about a minute later). The token stays only in that browser. Without a token: **📦 Download website files** and upload the `data/` folder by hand. |
| Orders | Checkout ends with **"Send my order on WhatsApp"** (or e-mail). The message carries a code (`ORBIT1:…`). Staff paste it in **Online Shop → 📋 Order from WhatsApp / e-mail** — from there it is exactly the same: sales order, stock, warehouse, delivery, finance, e-invoice. |
| Payment | Cash on delivery and bank transfer (proof by WhatsApp; Finance confirms in Web payments). Card payment is hidden until connected. |
| Customer updates | The website's tracking page (order number + phone), fed through GitHub; the **💬 WhatsApp customer** button on each order; ORBIT's e-mails. |

The same tab holds the **set-up model for later**: a checklist (some steps tick themselves), the details to fill in (licence owner, environment, flow name, flow address, website host, card merchant ID — never the secret keys), **🔌 Test the connection**, **🖨 Print the set-up sheet**, and **Switch to "Connected"** (allowed only after the test passes).

**No-Premium alternative:** the ORBIT server (Node, in your package) can do the flow's job on a small hosting plan — ask when you want that route.

---

## 1 · ORBIT (10 minutes)

1. Inventory: the items exist, with stock in the warehouse you ship from.
2. Finance: the chart of accounts is set up (receipts are posted to it).
3. **Distributions → Online Shop → Settings → 🛠 Set up the shop lists.** This creates
   `Shop_Settings, Shop_Products, Shop_Categories, Shop_Coupons, Shop_Inbox, Shop_Orders`.
4. Fill in the settings (shop name EN/AR, order prefix, delivery fees, payment methods, bank details, the accounts for card / bank / cash) → **Save**.
5. **Categories** → add them → Save.
6. **Products → ＋ Add all items (hidden)**, then open each product: name EN/AR, category, price incl. VAT, photos, description (🤖 Write with AI), **Show on the website = Yes** → **Save & publish**.

ORBIT writes the public files into the site's **Documents** library, folder **OrbitShop**:

```
OrbitShop/catalog.json        products, prices, availability, delivery & payment options (no costs, no customers)
OrbitShop/img/…               product photos (1000 px) and t-… small versions (420 px)
OrbitShop/track/<id>.json     one per order: status and timeline only (no address); <id> = hash of order no. + phone
OrbitShop/proofs/…            bank-transfer proofs (never served to the website)
```

## 2A · The free connection: ORBIT shop gateway (recommended — no Premium licence)

`shop-gateway/orbit-shop-gateway.js` is a small **Cloudflare Worker** (free plan: 100,000 requests a day). It does exactly what the flow below does — orders, proofs and cancel requests go straight into `Shop_Inbox`, tracking pages and photos come from `OrbitShop`, card payments use keys stored only in the Worker.

**A · Azure app (Microsoft 365 admin, 5 minutes)** — portal.azure.com → *Microsoft Entra ID* → *App registrations* → **New registration** (name: *ORBIT shop gateway*, single tenant).
1. Copy the **Application (client) ID** and **Directory (tenant) ID**.
2. *Certificates & secrets* → **New client secret** (24 months) → copy the **Value** now.
3. *API permissions* → Add → Microsoft Graph → **Application permissions** → `Sites.ReadWrite.All` → **Grant admin consent**.
   (Stricter option: `Sites.Selected` and grant the app write access to the ORBIT site only — ask your IT admin.)

**B · Cloudflare (5 minutes)** — dash.cloudflare.com (free account) → *Workers & Pages* → **Create** → *Hello World* worker → name it `orbit-shop-gateway` → **Deploy** → **Edit code** → replace everything with `orbit-shop-gateway.js` → **Deploy**.
Then *Settings → Variables and Secrets* → add:

| Name | Value |
|---|---|
| `TENANT_ID` | Directory (tenant) ID |
| `CLIENT_ID` | Application (client) ID |
| `CLIENT_SECRET` | the secret value — type **Secret** |
| `SITE_URL` | your SharePoint site, e.g. `https://company.sharepoint.com/sites/ERP` |
| `ALLOWED_ORIGIN` | **required for safety** — your own site addresses, comma-separated, e.g. `https://orbit.alnajjar.net` (card payments may only return to these; other websites cannot call the gateway). See SECURITY.md |
| card (optional) | `CARD_PROVIDER` = `stripe` / `ngenius` / `telr` and its keys: `STRIPE_SECRET` · `NGENIUS_API_KEY`, `NGENIUS_OUTLET`, `NGENIUS_HOST` · `TELR_STORE`, `TELR_KEY`, `TELR_TEST` (keys as **Secret**) |

Open `https://orbit-shop-gateway.<your-name>.workers.dev/` — it must show `"ok": true`.

**C · ORBIT** — Online Shop → 🔌 Website connection → Service = *ORBIT shop gateway*, paste the Worker address → **Test the connection** → **Switch to "Connected"**.
With the GitHub link on, the next publish tells the website the address and it starts sending orders straight in — nothing to change in the website files. (Without GitHub: put the address in `shop/config.js` → `api`.)

ORBIT itself still takes the orders from `Shop_Inbox`: keep ORBIT open with a shop page on one PC during working hours (orders are taken every minute; none are lost while it is closed — they wait in the list).


## 2B · Customer accounts — sign-up with an e-mail code (gateway only)

Customers can create an account on the shop. Settings → **Customer accounts**: *Optional* (guests can still order), *Required* (sign in to order) or *Off*; and new accounts *Active when verified* or *Approved in ORBIT*.

**How sign-up is protected**
1. The customer enters name, mobile (UAE 05x), e-mail, emirate, area, address and accepts the terms.
2. The gateway checks the details, that the e-mail has no account yet and that the mobile number is not used by another account, then e-mails a **6-digit code** (valid 10 minutes; one new code per minute, 8 a day).
3. The code is never stored — only a keyed hash, tied to the e-mail, its expiry time and a hash of the exact details it was sent for.
4. The account is created only when the code is right (5 tries) **and** the details are the same as when the code was sent. Changing anything means a new code.
5. With *Approved in ORBIT* the verified account waits in **Online Shop → 👥 Customers**. ORBIT has already compared it with the existing customers (same mobile / same e-mail / different name) — check, then **✓ Approve** (the customer gets an e-mail) or **⛔ Block**.
6. Sign-in is also by a code to the registered e-mail — no passwords to forget or leak. The sign-in key lasts 30 days; blocking the account or "Sign out on all devices" ends it at once.
7. Orders from a signed-in customer carry the verified e-mail and mobile; ORBIT links them to the same customer every time. The customer sees all their orders under **My account**.

**Set-up (once, about 10 minutes)**
1. Azure → App registrations → **ORBIT shop gateway** → API permissions → Add → Microsoft Graph → **Application permissions** → **Mail.Send** → Add → **Grant admin consent**.
   *Tip for IT:* Mail.Send lets the app send as any mailbox. Limit it to the shop mailbox with an Exchange *application access policy* (`New-ApplicationAccessPolicy -AppId <client id> -PolicyScopeGroupId shop@… -AccessRight RestrictAccess`).
2. Create (or choose) the mailbox that sends the codes, e.g. `shop@yourcompany.com` (a shared mailbox is fine, no licence needed).
3. Cloudflare → Worker → Settings → Variables and Secrets:
   * `SHOP_MAILBOX` = that address (Text)
   * `SESSION_SECRET` = 32+ random characters (**Secret**). Make one with a password generator; never reuse the Azure secret. Changing it signs everybody out.
4. Paste the new gateway code (`shop-gateway/orbit-shop-gateway.js`, version 1.1.0) → Deploy. Opening the Worker address now shows `"accounts": true`.
5. ORBIT → Online Shop → 👥 Customers → **Create the missing shop lists** (adds `Shop_Accounts`, once). Then ⚙️ Settings → Customer accounts → choose the options → Save (publishes).

## 2C · Online-only business — buy to order (no stock)

For a shop that keeps **no stock** and buys each order from a supplier (including drop-ship, where the supplier delivers straight to the customer).

**Set-up (once)**
1. Side panel → business type **🛍 Online shop — buy to order (no stock)**. Inventory and warehouse pages disappear; Online Shop → **Order sourcing** appears. (Any other business type can also use buy to order — step 3.)
2. **Procurement** (RM & PM → Procurement → Settings → Set up) and your **suppliers** (Finance → Suppliers, with their e-mail).
3. Online Shop → ⚙️ Settings → **Fulfilment = Buy to order**: purchase orders *approved at once* (fast) or *drafts for approval*; the **cost of web sales** account (e.g. 5100 Cost of goods sold); e-mail each PO to the supplier (yes / no) → Save.
4. Products → **＋ New product** (code, name, unit, VAT — no inventory page needed), then on each product: **supplier, supplier's code, buy price excl. VAT, days to deliver, who delivers (we / the supplier = drop-ship), can be ordered now**. ORBIT shows the margin as you type. Save & publish.

**What the customer sees:** "Ships in N day(s)" instead of stock; products switched off show "Not available now". No stock check at checkout.

**Daily work — Online Shop → 🧾 Order sourcing**
| Tab | What you do |
|---|---|
| 🛒 To buy | Confirmed web orders, and the purchase orders they will make (one per supplier, cost / sale / margin). Tick orders (or all) → **Create purchase orders**. Each PO line names its web order; drop-ship POs carry the customer's delivery address (and "COLLECT … AED" for cash on delivery). The supplier gets the PO by e-mail. Orders move to **Ordered from supplier**. |
| ⏳ With suppliers | Open an order when the supplier delivers: **📦 Received from the supplier** (goods came to you → "Ready for delivery" → Web Deliveries as usual) or, for drop-ship, **🚚 Supplier shipped to the customer** with the courier / tracking number. A goods receipt is made on the PO (no stock), so the supplier's bill matches in Procurement. Late POs are flagged. |
| 🚚 Drop-ship on the way | **✓ Delivered** when the customer has it. |
| 💹 Margin | Per order: sale excl. VAT − buy price = margin and %, with totals. |

**Accounting:** the PO lines go to the cost-of-web-sales account (no inventory), the supplier's bill is entered against the PO in Procurement (3-way match), the sale goes through the sales order and e-invoice as before. Cash on delivery collected by the supplier's courier is recorded in Finance → Web payments.

## 2D · Marketplace — other sellers on your shop (gateway 2.2.0)

Other businesses sell their products through your shop. **You collect the customer's money, keep your fees and pay the seller the rest.**

**Set up (once)**
1. Gateway: paste the new `orbit-shop-gateway.js` (version 2.2.0) → Deploy. Sellers use the same `SESSION_SECRET` and `SHOP_MAILBOX` as customer accounts.
2. Website: upload `shop/seller.html` next to the shop's `index.html`. The seller page address is *your shop address* + `seller.html`; the shop footer shows a "Sell with us" link once the marketplace is open.
3. ORBIT → Distributions → Online Shop → **Marketplace** → Set up: create the lists and add the fee account (4150 Marketplace fees & commission).
4. Marketplace → Settings: choose the default fee plan, the delivery mode, the payout methods you offer, the return window, the statement cycle and VAT on fees. Write your seller terms. Then choose **Open** and Save. Saving publishes the settings to the website.

**Fee plans** (each seller can have its own):
| Plan | What the seller pays |
|---|---|
| Commission % | a % of each sale (excl. VAT); you can give some categories another % (`electronics: 8, fashion: 15`) |
| Monthly fee + commission | a fixed amount for every calendar month, plus a % (can be 0) |
| Fixed fee per order | a set amount for each seller order |
VAT (5% by default) is added on the fees. Sellers with a TRN also get the VAT on their goods; you reclaim it as input VAT.

**Daily work**
- *Sellers*: approve a new registration. ORBIT gives the seller a code (SLR-001…) and a supplier account, and e-mails the seller. Here you also set the fee plan and delivery mode, approve the requested payout method (IBAN check-digits are verified), and suspend, re-activate or reject a seller.
- *Products*: approve a submitted product. It becomes an inventory item (`SLR-001-SKU`) and a published shop product shown as "Sold by …". You can also ask the seller for changes or reject the product. When a seller changes the price, text or photos, the product needs a new review. Switching it to "not available now" does not.
- *Orders*: a confirmed web order with seller items creates one seller order per seller and waits in "Ordered from supplier".
  - **Seller ships direct:** when the seller marks it shipped, the customer's order goes "out for delivery". It becomes delivered when the seller marks it delivered.
  - **Seller ships via your warehouse:** when you mark the goods received (or when an order also has your own items), the order goes to picking and your drivers deliver it as usual.
  - A seller cancelling sends the customer's order back to review.
- *Statements*: **Make statements** collects, for each seller, the delivered orders that are past the return window, returns of orders already settled, and monthly fees. The fees are worked out automatically.
  - **Approve & post** books: cost of sales (and input VAT) / seller payable / fee income / VAT on fees.
  - **Record the payment** books the payout (seller payable / bank) using the seller's approved method.

**Security**: a seller signs in with an e-mail code; a seller key is signed separately from customer keys. A seller only reaches its own products, orders and statements. Customer contact details are shown only for orders the seller ships directly, and only until they are delivered. Photos: JPG / PNG / WebP up to 2 MB, at most 6 per product. Bank details reach the browser masked (AE07 •••• 3456).

### Layouts (build 545, gateway 2.2.4)
- **Whole shop**: ORBIT → Online shop → Settings → *Website layout*: Classic, Modern (big pictures, split hero), Boutique (serif, cream, airy), Market (dense, brand-coloured header, deals first), Dark (night mode). Preview any of them before choosing: add `?layout=modern` (or classic, boutique, market, dark) to the shop address.
- **Each seller's page**: on seller.html → *My store page* the seller picks Showcase, Boutique, Market or Spotlight, a colour, a one-line tagline and a cover picture (about 1600 × 500). The page also has the seller's own category chips, a search box and sorting. "Preview this look" opens `#/store/<address>?y=<layout>&col=<colour>` before saving.
- Marketplace → **Set up** once adds the two new seller columns (StoreCover, StoreTheme).

### Seller store pages (gateway 2.2.2, build 543)
- Every approved seller has its own page on the shop: `https://<your shop>/#/store/<address>`. The directory of all sellers is `#/sellers` (linked in the footer as **Our sellers**).
- The seller sets the address, a short introduction and a logo on **seller.html → My store page**. Addresses are 3–40 letters, numbers or dashes, unique, and a few words (admin, api, shop …) are reserved.
- A product's **Sold by** line links to its seller's page. A pending or suspended seller has no page.
- ORBIT republishes the catalogue by itself when a seller changes its page (the next time the shop inbox is processed). Staff can see the address on the seller's card in **Marketplace → Sellers**.
- The shop website now prefers the gateway's live catalogue whenever it is newer than the copy on GitHub, so new products appear even if the GitHub push failed.

## 2 · Or: the Power Automate flow (Premium licence for the HTTP trigger)

Create an **Instant cloud flow → "When an HTTP request is received"**.
* *Who can trigger the flow*: **Anyone**. Method: leave empty (GET for pictures, POST for the rest).
* Save once to get the **HTTP URL**. Put it in **ORBIT → Online Shop → Settings → Flow address** and in the website's **config.js** (`api: '…'`).

Every **Response** action below has these headers:
`Access-Control-Allow-Origin: *` and `Content-Type: application/json` (pictures: `image/webp`).

### 2.1 Read the request

1. **Compose `Q`** = `coalesce(triggerOutputs()?['queries']?['a'], '')` (pictures are asked with `?a=img&f=name`).
2. **Condition** `outputs('Q')` is equal to `img` →
   * **Yes**: Condition `f` must be safe: `and(not(contains(triggerOutputs()?['queries']?['f'], '/')), not(contains(triggerOutputs()?['queries']?['f'], '..')))`
     → SharePoint **Get file content using path**: `/Shared Documents/OrbitShop/img/@{triggerOutputs()?['queries']?['f']}`
     → **Response** 200, headers `Content-Type: image/webp`, `Cache-Control: public, max-age=604800`, body = file content. (Run-after *failed* → Response 404.)
   * **No**: continue with 2.2.

### 2.2 Messages (POST, the body is JSON sent as text)

3. **Compose `B`** =
   `if(startsWith(string(triggerBody()), '{"$content'), json(base64ToString(json(string(triggerBody()))?['$content'])), json(string(triggerBody())))`
4. **Switch** on `outputs('B')?['a']`:

| Case | Actions |
|---|---|
| `catalog` | Get file content using path `/Shared Documents/OrbitShop/catalog.json` → Response 200, header `Cache-Control: public, max-age=120`, body = file content |
| `track` | Condition: `length(outputs('B')?['id'])` = 32 → Get file content using path `/Shared Documents/OrbitShop/track/@{outputs('B')?['id']}.json` → Response 200. Run-after *failed* / condition false → Response **404** |
| `order`, `cancel`, `paid` | SharePoint **Create item** in `Shop_Inbox`: Title = `outputs('B')?['no']`, Kind = `outputs('B')?['a']`, Ref = `outputs('B')?['no']`, Payload = `string(outputs('B'))` → Response 200 `{"ok":true}` |
| `proof` | SharePoint **Create file** in `/Shared Documents/OrbitShop/proofs`, name `@{outputs('B')?['no']}-@{utcNow('yyyyMMddHHmmss')}.@{if(contains(outputs('B')?['type'],'pdf'),'pdf','jpg')}`, content `base64ToBinary(outputs('B')?['data'])` → Create item in `Shop_Inbox`: Kind = `proof`, Ref = no, Payload = `{"a":"proof","no":"…","phone":"…","file":"<file name above>","type":"…"}` (no picture data in the list) → Response 200 |
| `pay` | see 2.3 — returns `{"url": "<payment page>", "ref": "<payment id>"}` |
| `paycheck` | see 2.3 — returns `{"paid": true/false, "amount": 123.45, "state": "…"}` |
| Default | Response 400 |

Tip: keep **Settings → Run only users / concurrency** default, and turn on **Settings → Secure inputs/outputs** for the `pay` and `paycheck` actions so card keys never show in the run history.

### 2.3 Card payments (keys stay in the flow, never in the website)

The website sends `pay` with `no, amount, currency, email, name, ok, cancel` (return addresses).
ORBIT checks the amount again with `paycheck` before anything is prepared — a wrong amount is flagged "Paid amount differs".

**Stripe** (Checkout Sessions)
* `pay`: HTTP POST `https://api.stripe.com/v1/checkout/sessions`, header `Authorization: Bearer sk_live_…`, `Content-Type: application/x-www-form-urlencoded`, body:
  `mode=payment&success_url=@{encodeUriComponent(outputs('B')?['ok'])}&cancel_url=@{encodeUriComponent(outputs('B')?['cancel'])}&client_reference_id=@{outputs('B')?['no']}&customer_email=@{encodeUriComponent(outputs('B')?['email'])}&line_items[0][quantity]=1&line_items[0][price_data][currency]=aed&line_items[0][price_data][unit_amount]=@{int(mul(float(outputs('B')?['amount']),100))}&line_items[0][price_data][product_data][name]=Order @{outputs('B')?['no']}`
  → Response `{"url": "@{body('HTTP')?['url']}", "ref": "@{body('HTTP')?['id']}"}`
* `paycheck`: HTTP GET `https://api.stripe.com/v1/checkout/sessions/@{outputs('B')?['ref']}` (same key) → Response
  `{"paid": @{equals(body('HTTP')?['payment_status'],'paid')}, "amount": @{div(float(body('HTTP')?['amount_total']),100)}, "state": "@{body('HTTP')?['payment_status']}"}`

**Network International (N-Genius)** — sandbox host `api-gateway.sandbox.ngenius-payments.com`, live `api-gateway.ngenius-payments.com` (confirm with your account manager)
* token: HTTP POST `https://<host>/identity/auth/access-token`, headers `Authorization: Basic <your API key>`, `Content-Type: application/vnd.ni-identity.v1+json` → `access_token`
* `pay`: HTTP POST `https://<host>/transactions/outlets/<outlet ref>/orders`, headers `Authorization: Bearer <token>`, `Content-Type` and `Accept`: `application/vnd.ni-payment.v2+json`, body
  `{"action":"PURCHASE","amount":{"currencyCode":"AED","value":@{int(mul(float(outputs('B')?['amount']),100))}},"merchantOrderReference":"@{outputs('B')?['no']}","emailAddress":"@{outputs('B')?['email']}","merchantAttributes":{"redirectUrl":"@{outputs('B')?['ok']}","cancelUrl":"@{outputs('B')?['cancel']}"}}`
  → Response `{"url": "@{body('HTTP')?['_links']?['payment']?['href']}", "ref": "@{body('HTTP')?['reference']}"}`
* `paycheck`: (token) HTTP GET `https://<host>/transactions/outlets/<outlet ref>/orders/@{outputs('B')?['ref']}` → paid when `_embedded.payment[0].state` is `PURCHASED` or `CAPTURED`; amount = `amount.value / 100`.

**Telr** (Hosted Payment Page)
* `pay`: HTTP POST `https://secure.telr.com/gateway/order.json`, JSON body
  `{"method":"create","store":<store id>,"authkey":"<auth key>","framed":0,"order":{"cartid":"@{outputs('B')?['no']}","test":"0","amount":"@{outputs('B')?['amount']}","currency":"AED","description":"Order @{outputs('B')?['no']}"},"return":{"authorised":"@{outputs('B')?['ok']}","declined":"@{outputs('B')?['cancel']}","cancelled":"@{outputs('B')?['cancel']}"},"customer":{"email":"@{outputs('B')?['email']}"}}`
  → Response `{"url": "@{body('HTTP')?['order']?['url']}", "ref": "@{body('HTTP')?['order']?['ref']}"}`
* `paycheck`: same address, body `{"method":"check","store":<store id>,"authkey":"<auth key>","order":{"ref":"@{outputs('B')?['ref']}"}}` → paid when `order.status.code` is `3`; amount = `order.amount`.
  Telr also offers a newer REST API — use whichever your Telr account is enabled for; only the two flow cases change.

Test with the card company's **test mode** first (test keys / `"test":"1"`), then switch to live keys.

## 3 · The website

The shop is the `shop/` folder of ORBIT (`erp/shop/` in the repository — nothing extra to upload). For another client, copy that folder to their host. Set `api` in **config.js** to the flow URL.
With `api` empty the shop runs not connected (section 0) from the `data/` folder; with no `data/` folder it shows the **demo/** products and keeps orders in the browser.

Check: **ORBIT → Online Shop → Settings → 🔌 Test the connection** should say *Connected … N products*.

## 4 · Offers and visitor statistics

* **Online Shop → 📣 Offers & ads**: advertising bar messages, offer banners (coupon code, countdown, button), Deals section. Saved and published in one click.
* **Visitor statistics**: when connected through the ORBIT shop gateway, the shop sends anonymous visits (no cookies, no IP address) to the `Web_Visits` list; the Orbit website does the same automatically. See **Sales & Marketing → Website traffic → 🛍 Online shop**: visit → product → cart → checkout → order, most viewed / added products, sources, devices, countries. Create the Web_Visits list once from that page.

## 5 · Good to know

* **Prices** on the website include VAT. ORBIT re-prices every order with the prices the customer saw (the last 8 catalogues are kept), so later price changes do not affect placed orders; totals match the e-invoice to the fils.
* **Stock**: the website shows *in stock / only N left / out of stock*, refreshed at every publish (after each order batch and every 15 minutes while Online Shop is open). Orders are checked again against real stock; short ones wait in *To review*.
* **Unpaid** bank / card orders are cancelled after the days set in Settings (their stock is released).
* **Customers** become E-Invoicing customers (found again by phone or e-mail) with a sales account tagged *web*.
* **E-invoice drafts**: prepaid orders at release, cash-on-delivery orders when delivered. Send them in E-Invoicing as usual.
* **Accounts**: customers can save their details and see their orders on their device; on another device they track an order with its number + phone number.
* **Spam**: anyone can post to the flow; ORBIT rejects invalid orders (they show under *Messages that could not be read*). Use the flow's trigger conditions or a short concurrency limit if needed.
