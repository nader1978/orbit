/* ============================================================
   ORBIT ONLINE SHOP CORE — rules only (no screens, no storage)
   The same file runs in ORBIT (window.SHOP), in the shop website (window.SHOP) and in Node (require),
   so the shop and ORBIT always work out prices, VAT, delivery and totals the same way.
   • Catalogue: what ORBIT publishes for the website (products, categories, prices incl. VAT, availability,
     delivery & payment options, hashed coupon codes) — no costs, no stock values, no customer data.
   • Quote: cart → order lines (prices excl. VAT for the books) + delivery / COD charges → net, VAT, total.
   • Order check: what a customer sent is checked again against the prices they were shown (catalogue version)
     and today's stock; the customer's own totals are never trusted.
   • Order life: awaiting payment / review → confirmed → picking → packed → released to distribution
     → out for delivery → delivered (or failed → released again, returned, cancelled).
   ============================================================ */
(function (root, factory) { const api = factory(); if (typeof module === 'object' && module.exports) module.exports = api; else root.SHOP = api; })(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const r2 = n => { const v = Math.round((Math.abs(n) + Number.EPSILON) * 100) / 100; return n < 0 ? -v : v; };
  const r3 = n => Math.round(n * 1000) / 1000, r4 = n => Math.round(n * 10000) / 10000;
  const num = v => { const n = Number(String(v == null ? '' : v).replace(/[,\s]/g, '')); return isFinite(n) ? n : 0; };
  const J = (s, d) => { try { return s ? (typeof s === 'string' ? JSON.parse(s) : s) : d; } catch (e) { return d; } };
  const lc = v => String(v || '').trim().toLowerCase();
  const VAT = { S: 5, Z: 0, E: 0, O: 0 };
  const T = n => ({ name: n, text: {} }), M = n => ({ name: n, text: { allowMultipleLines: true, textType: 'plain' } }), N = n => ({ name: n, number: {} });

  /* ---------- SharePoint lists ---------- */
  const LISTS = {
    Shop_Settings: ['ShopName', 'ShopNameAr', 'ShopKey', 'ApiUrl', 'SiteUrl', 'Currency', 'OrderPrefix', 'Wh', 'Salesperson', 'PayMethods', 'CardProvider', 'AccCard', 'AccBank', 'AccCash', 'Phone', 'Whatsapp', 'Email', 'Color', 'Logo', 'AutoConfirm', 'HoldUnpaid', 'StockShow', 'EmailCustomer', 'LiveLocation', 'LastPublish', 'Slots', 'Connection', 'Accounts', 'AccApprove', 'Fulfil', 'CostAccount', 'PoMode', 'MailPo'].map(T)
      .concat(['DeliveryFee', 'FreeOver', 'MinOrder', 'CodFee', 'CodMax', 'LowStock', 'UnpaidDays', 'LeadDays'].map(N)).concat(['BankDetails', 'EmirateFees', 'Policies', 'PriceHistory', 'Hero', 'Setup', 'Market', 'Countries', 'MobileApp'].map(M)),
    Shop_Categories: ['Code', 'NameAr', 'Parent', 'Icon', 'Active'].map(T).concat([N('Sort')]),
    Shop_Products: ['ItemCode', 'Published', 'Slug', 'NameAr', 'Category', 'Brand', 'Tags', 'Badge', 'Featured', 'Backorder', 'SupplierId', 'SupplierName', 'SupplierSku', 'DropShip', 'Available', 'SellerCode'].map(T).concat(['Price', 'WasPrice', 'MinQty', 'MaxQty', 'Sort', 'Weight', 'Cost', 'LeadDays'].map(N)).concat(['DescEn', 'DescAr', 'Images', 'Specs', 'CountryPrices'].map(M)),
    /* web customer accounts (written by the gateway: sign-up with an e-mail code, sign-in with an e-mail code; ORBIT approves, blocks and links them) */
    Shop_Accounts: ['Email', 'Phone', 'Status', 'Emirate', 'Area', 'Lang', 'OtpPurpose', 'OtpExp', 'OtpHash', 'OtpSentAt', 'DataHash', 'CreatedAt', 'VerifiedAt', 'LastLogin', 'CustomerId', 'ApprovedBy', 'BlockedWhy'].map(T).concat(['OtpTries', 'OtpSends', 'SessVer'].map(N)).concat(['Address', 'Notes'].map(M)),
    Shop_Coupons: ['Code', 'Kind', 'ValidFrom', 'ValidTo', 'Active'].map(T).concat(['Value', 'MinOrder', 'MaxUses', 'Used'].map(N)),
    /* filled by the Power Automate flow: one row per message from the website (order, transfer proof, cancel request, card payment done) */
    Shop_Inbox: ['Kind', 'Ref', 'Processed', 'Error', 'ProcessedAt'].map(T).concat([M('Payload')]),
    Shop_Orders: ['OrderNo', 'TrackId', 'Status', 'PlacedAt', 'Lang', 'CustomerId', 'CustomerName', 'Phone', 'Email', 'Emirate', 'Area', 'PayMethod', 'PayStatus', 'PayRef', 'Coupon', 'SoId', 'SoNo', 'DnNo', 'InvId', 'RcpNo', 'Driver', 'Vehicle', 'DeliveryDate', 'Slot', 'CatVer', 'Proof', 'Refund'].map(T)
      .concat(['Net', 'Vat', 'Total', 'Paid', 'CodCollected', 'Parcels', 'Attempts'].map(N)).concat(['Address', 'LinesJson', 'Timeline', 'Notes', 'Checks', 'LastLoc'].map(M)),
  };

  /* ---------- order life ---------- */
  const STATUS = {
    awaiting_payment: { en: 'Awaiting payment', ar: 'بانتظار الدفع', c: '#b45309', step: 0 },
    review: { en: 'Being reviewed', ar: 'قيد المراجعة', c: '#c2410c', step: 0 },
    confirmed: { en: 'Confirmed', ar: 'تم التأكيد', c: '#1d4ed8', step: 1 },
    sourcing: { en: 'Ordered from supplier', ar: 'تم الطلب من المورد', c: '#9333ea', step: 2 },
    picking: { en: 'Being prepared', ar: 'قيد التجهيز', c: '#7c3aed', step: 2 },
    packed: { en: 'Packed', ar: 'تم التغليف', c: '#7c3aed', step: 2 },
    released: { en: 'Ready for delivery', ar: 'جاهز للتوصيل', c: '#0891b2', step: 3 },
    out_for_delivery: { en: 'Out for delivery', ar: 'في الطريق إليك', c: '#0f766e', step: 4 },
    delivered: { en: 'Delivered', ar: 'تم التسليم', c: '#15803d', step: 5 },
    failed: { en: 'Delivery attempt failed', ar: 'تعذّر التسليم', c: '#dc2626', step: 3 },
    returned: { en: 'Returned', ar: 'مُرتجع', c: '#475569', step: 5 },
    cancelled: { en: 'Cancelled', ar: 'ملغى', c: '#64748b', step: 5 },
  };
  const STEPS = [{ en: 'Order placed', ar: 'تم الطلب' }, { en: 'Confirmed', ar: 'تم التأكيد' }, { en: 'Prepared', ar: 'تم التجهيز' }, { en: 'Ready', ar: 'جاهز' }, { en: 'On the way', ar: 'في الطريق' }, { en: 'Delivered', ar: 'تم التسليم' }];
  const NEXT = {
    awaiting_payment: ['confirmed', 'cancelled'], review: ['confirmed', 'cancelled'], confirmed: ['picking', 'sourcing', 'cancelled'], sourcing: ['released', 'out_for_delivery', 'picking', 'review', 'confirmed', 'cancelled'], picking: ['packed', 'confirmed', 'cancelled'],
    packed: ['released', 'picking', 'cancelled'], released: ['out_for_delivery', 'cancelled'], out_for_delivery: ['delivered', 'failed'], failed: ['released', 'out_for_delivery', 'returned', 'cancelled'],
    delivered: ['returned'], returned: [], cancelled: [] };
  const canGo = (from, to) => (NEXT[from] || []).includes(to);
  const CANCELLABLE_BY_CUSTOMER = ['awaiting_payment', 'review', 'confirmed'];
  const PAY = { cod: { en: 'Cash on delivery', ar: 'الدفع عند الاستلام' }, bank: { en: 'Bank transfer', ar: 'تحويل بنكي' }, card: { en: 'Card (online)', ar: 'بطاقة (أونلاين)' } };
  const PAY_STATUS = { due: 'To collect on delivery', awaiting: 'Waiting for the transfer', proof: 'Proof received — to check', pending: 'Card payment not finished', paid: 'Paid', mismatch: 'Paid amount differs', refund: 'Refund due', refunded: 'Refunded', collected: 'Collected by driver' };
  const EMIRATES = { AUH: ['Abu Dhabi', 'أبوظبي'], DXB: ['Dubai', 'دبي'], SHJ: ['Sharjah', 'الشارقة'], AJM: ['Ajman', 'عجمان'], UAQ: ['Umm Al Quwain', 'أم القيوين'], RAK: ['Ras Al Khaimah', 'رأس الخيمة'], FUJ: ['Fujairah', 'الفجيرة'] };

  /* ---------- countries: the shop can serve several (ORBIT → Online Shop → Settings → 🌍 Countries) ----------
     code: [English name, Arabic name, currency, currency sign (ar), dial code, mobile rule (national digits, no 0), example, VAT %, region word [en, ar], regions [[code, en, ar?]]] */
  const RG = s => s.split('|').map(x => { const [c, en, ar] = x.split(':'); return [c, en, ar || en]; });
  const COUNTRIES = {
    AE: ['United Arab Emirates', 'الإمارات العربية المتحدة', 'AED', 'د.إ', '971', /^5\d{8}$/, '050 123 4567', 5, ['Emirate', 'الإمارة'], RG('AUH:Abu Dhabi:أبوظبي|DXB:Dubai:دبي|SHJ:Sharjah:الشارقة|AJM:Ajman:عجمان|UAQ:Umm Al Quwain:أم القيوين|RAK:Ras Al Khaimah:رأس الخيمة|FUJ:Fujairah:الفجيرة')],
    SA: ['Saudi Arabia', 'السعودية', 'SAR', 'ر.س', '966', /^5\d{8}$/, '050 123 4567', 15, ['Region', 'المنطقة'], RG('RIY:Riyadh:الرياض|MAK:Makkah:مكة المكرمة|MED:Madinah:المدينة المنورة|EP:Eastern Province:المنطقة الشرقية|QAS:Al-Qassim:القصيم|ASR:Asir:عسير|TAB:Tabuk:تبوك|HAI:Hail:حائل|NB:Northern Borders:الحدود الشمالية|JAZ:Jazan:جازان|NAJ:Najran:نجران|BAH:Al-Bahah:الباحة|JOF:Al-Jouf:الجوف')],
    KW: ['Kuwait', 'الكويت', 'KWD', 'د.ك', '965', /^[569]\d{7}$/, '5012 3456', 0, ['Governorate', 'المحافظة'], RG('CAP:Capital:العاصمة|HAW:Hawalli:حولي|FAR:Farwaniya:الفروانية|MUB:Mubarak Al-Kabeer:مبارك الكبير|AHM:Ahmadi:الأحمدي|JAH:Jahra:الجهراء')],
    QA: ['Qatar', 'قطر', 'QAR', 'ر.ق', '974', /^[3567]\d{7}$/, '3312 3456', 0, ['Municipality', 'البلدية'], RG('DOH:Doha:الدوحة|RAY:Al Rayyan:الريان|WAK:Al Wakrah:الوكرة|KHO:Al Khor:الخور|SHA:Al Shamal:الشمال|DAA:Al Daayen:الضعاين|UMS:Umm Salal:أم صلال|SHE:Al Shahaniya:الشحانية')],
    BH: ['Bahrain', 'البحرين', 'BHD', 'د.ب', '973', /^3\d{7}$/, '3612 3456', 10, ['Governorate', 'المحافظة'], RG('CAP:Capital:العاصمة|MUH:Muharraq:المحرق|NOR:Northern:الشمالية|SOU:Southern:الجنوبية')],
    OM: ['Oman', 'عُمان', 'OMR', 'ر.ع', '968', /^[79]\d{7}$/, '9212 3456', 5, ['Governorate', 'المحافظة'], RG('MUS:Muscat:مسقط|DHO:Dhofar:ظفار|MSN:Musandam:مسندم|BUR:Al Buraimi:البريمي|DAK:Ad Dakhiliyah:الداخلية|BAN:North Al Batinah:شمال الباطنة|BAS:South Al Batinah:جنوب الباطنة|SHN:North Ash Sharqiyah:شمال الشرقية|SHS:South Ash Sharqiyah:جنوب الشرقية|DHA:Ad Dhahirah:الظاهرة|WUS:Al Wusta:الوسطى')],
    EG: ['Egypt', 'مصر', 'EGP', 'ج.م', '20', /^1[0125]\d{8}$/, '010 1234 5678', 14, ['Governorate', 'المحافظة'], RG('CAI:Cairo:القاهرة|GIZ:Giza:الجيزة|ALX:Alexandria:الإسكندرية|QAL:Qalyubia:القليوبية|SHR:Sharqia:الشرقية|DAK:Dakahlia:الدقهلية|GHR:Gharbia:الغربية|MNF:Monufia:المنوفية|BEH:Beheira:البحيرة|KFS:Kafr El Sheikh:كفر الشيخ|DAM:Damietta:دمياط|PTS:Port Said:بورسعيد|ISM:Ismailia:الإسماعيلية|SUZ:Suez:السويس|FYM:Faiyum:الفيوم|BNS:Beni Suef:بني سويف|MNY:Minya:المنيا|AST:Asyut:أسيوط|SHG:Sohag:سوهاج|QNA:Qena:قنا|LXR:Luxor:الأقصر|ASN:Aswan:أسوان|RSE:Red Sea:البحر الأحمر|WAD:New Valley:الوادي الجديد|MAT:Matrouh:مطروح|SIN:North Sinai:شمال سيناء|JS:South Sinai:جنوب سيناء')],
    JO: ['Jordan', 'الأردن', 'JOD', 'د.أ', '962', /^7[789]\d{7}$/, '079 123 4567', 16, ['Governorate', 'المحافظة'], RG('AM:Amman:عمّان|IR:Irbid:إربد|AZ:Zarqa:الزرقاء|BA:Balqa:البلقاء|MA:Mafraq:المفرق|KA:Karak:الكرك|JA:Jerash:جرش|AJ:Ajloun:عجلون|MD:Madaba:مادبا|AT:Tafilah:الطفيلة|MN:Maan:معان|AQ:Aqaba:العقبة')],
    IN: ['India', 'الهند', 'INR', '₹', '91', /^[6-9]\d{9}$/, '98765 43210', 18, ['State', 'الولاية'], RG('AP:Andhra Pradesh|AR:Arunachal Pradesh|AS:Assam|BR:Bihar|CT:Chhattisgarh|GA:Goa|GJ:Gujarat|HR:Haryana|HP:Himachal Pradesh|JH:Jharkhand|KA:Karnataka|KL:Kerala|MP:Madhya Pradesh|MH:Maharashtra|MN:Manipur|ML:Meghalaya|MZ:Mizoram|NL:Nagaland|OR:Odisha|PB:Punjab|RJ:Rajasthan|SK:Sikkim|TN:Tamil Nadu|TG:Telangana|TR:Tripura|UP:Uttar Pradesh|UT:Uttarakhand|WB:West Bengal|AN:Andaman and Nicobar Islands|CH:Chandigarh|DH:Dadra and Nagar Haveli and Daman and Diu|DL:Delhi|JK:Jammu and Kashmir|LA:Ladakh|LD:Lakshadweep|PY:Puducherry')],
    PK: ['Pakistan', 'باكستان', 'PKR', 'Rs', '92', /^3\d{9}$/, '0300 1234567', 18, ['Province', 'الإقليم'], RG('PB:Punjab|SD:Sindh|KP:Khyber Pakhtunkhwa|BA:Balochistan|IS:Islamabad Capital Territory|GB:Gilgit-Baltistan|JK:Azad Kashmir')],
    BD: ['Bangladesh', 'بنغلاديش', 'BDT', '৳', '880', /^1[3-9]\d{8}$/, '01712 345678', 15, ['Division', 'القسم'], RG('BAR:Barishal|CTG:Chattogram|DHK:Dhaka|KHU:Khulna|MYM:Mymensingh|RAJ:Rajshahi|RAN:Rangpur|SYL:Sylhet')],
    LK: ['Sri Lanka', 'سريلانكا', 'LKR', 'Rs', '94', /^7\d{8}$/, '071 234 5678', 18, ['Province', 'المقاطعة'], RG('WP:Western|CP:Central|SP:Southern|NP:Northern|EP:Eastern|NW:North Western|NC:North Central|UV:Uva|SG:Sabaragamuwa')],
    NP: ['Nepal', 'نيبال', 'NPR', 'Rs', '977', /^9[78]\d{8}$/, '984 1234567', 13, ['Province', 'المقاطعة'], RG('KO:Koshi|MA:Madhesh|BA:Bagmati|GA:Gandaki|LU:Lumbini|KA:Karnali|SU:Sudurpashchim')],
    PH: ['Philippines', 'الفلبين', 'PHP', '₱', '63', /^9\d{9}$/, '0917 123 4567', 12, ['Region', 'المنطقة'], RG('NCR:Metro Manila|CAR:Cordillera|R1:Ilocos|R2:Cagayan Valley|R3:Central Luzon|R4A:Calabarzon|R4B:Mimaropa|R5:Bicol|R6:Western Visayas|R7:Central Visayas|R8:Eastern Visayas|R9:Zamboanga Peninsula|R10:Northern Mindanao|R11:Davao|R12:Soccsksargen|R13:Caraga|BAR:Bangsamoro')],
    GB: ['United Kingdom', 'المملكة المتحدة', 'GBP', '£', '44', /^7\d{9}$/, '07400 123456', 20, ['Nation', 'البلد'], RG('ENG:England|SCT:Scotland|WLS:Wales|NIR:Northern Ireland')],
    US: ['United States', 'الولايات المتحدة', 'USD', '$', '1', /^[2-9]\d{9}$/, '(201) 555-0123', 0, ['State', 'الولاية'], RG('AL:Alabama|AK:Alaska|AZ:Arizona|AR:Arkansas|CA:California|CO:Colorado|CT:Connecticut|DE:Delaware|DC:District of Columbia|FL:Florida|GA:Georgia|HI:Hawaii|ID:Idaho|IL:Illinois|IN:Indiana|IA:Iowa|KS:Kansas|KY:Kentucky|LA:Louisiana|ME:Maine|MD:Maryland|MA:Massachusetts|MI:Michigan|MN:Minnesota|MS:Mississippi|MO:Missouri|MT:Montana|NE:Nebraska|NV:Nevada|NH:New Hampshire|NJ:New Jersey|NM:New Mexico|NY:New York|NC:North Carolina|ND:North Dakota|OH:Ohio|OK:Oklahoma|OR:Oregon|PA:Pennsylvania|RI:Rhode Island|SC:South Carolina|SD:South Dakota|TN:Tennessee|TX:Texas|UT:Utah|VT:Vermont|VA:Virginia|WA:Washington|WV:West Virginia|WI:Wisconsin|WY:Wyoming')]
  };
  const ctry = cc => COUNTRIES[String(cc || '').toUpperCase()] || null;
  const countryInfo = cc => { const c = ctry(cc); return c ? { code: String(cc).toUpperCase(), en: c[0], ar: c[1], cur: c[2], sym: c[3], dial: c[4], ex: c[6], vat: c[7], rw: c[8], regions: c[9] } : null; };
  const regionsOf = cc => { const c = ctry(cc); return c ? c[9] : []; };
  /* the visitor's country from the device (no network): time zone first, then the browser language — the website may also ask the gateway */
  const TZ = { 'Asia/Dubai': 'AE', 'Asia/Riyadh': 'SA', 'Asia/Kuwait': 'KW', 'Asia/Qatar': 'QA', 'Asia/Bahrain': 'BH', 'Asia/Muscat': 'OM', 'Africa/Cairo': 'EG', 'Asia/Amman': 'JO', 'Asia/Kolkata': 'IN', 'Asia/Calcutta': 'IN', 'Asia/Karachi': 'PK', 'Asia/Dhaka': 'BD', 'Asia/Colombo': 'LK', 'Asia/Kathmandu': 'NP', 'Asia/Katmandu': 'NP', 'Asia/Manila': 'PH', 'Europe/London': 'GB' };
  function guessCountry() {
    try { const z = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; if (TZ[z]) return TZ[z]; if (/^America\/(New_York|Chicago|Denver|Los_Angeles|Phoenix|Anchorage|Detroit|Boise|Indiana|Kentucky|North_Dakota)/.test(z) || z === 'Pacific/Honolulu') return 'US'; } catch (e) {}
    try { const ls = (typeof navigator !== 'undefined' && (navigator.languages || [navigator.language])) || []; for (const l of ls) { const m = /[-_]([A-Za-z]{2})$/.exec(String(l || '')); if (m && ctry(m[1])) return m[1].toUpperCase(); } } catch (e) {}
    return '';
  }
  /* the countries a catalogue serves: [{c, cur, vat, fx, del, codFee, codMax}] — an old catalogue = its own country only */
  const served = cat => { const t = cat && cat.shop && cat.shop.cty; return t && Array.isArray(t.list) && t.list.length ? t.list : [{ c: (t && t.base) || 'AE' }]; };
  const baseOf = cat => { const t = cat && cat.shop && cat.shop.cty; return (t && t.base) || 'AE'; };
  /* the catalogue as a customer in country cc sees it: that country's prices, currency, VAT, delivery and COD rules;
     products without a price for that country are left out. The base country keeps the catalogue as it is. */
  function localize(cat, cc) {
    if (!cat || !cat.shop) return cat; const base = baseOf(cat); cc = String(cc || base).toUpperCase();
    const e = served(cat).find(x => x.c === cc); if (!e) return null;
    const sh = Object.assign({}, cat.shop, { cc, base }); const ci = countryInfo(cc);
    if (e.cur) sh.cur = e.cur; if (e.vat != null && e.vat !== '') sh.vatS = num(e.vat); else if (ci && cc !== base) sh.vatS = ci.vat;
    if (cc !== base) { sh.fx = num(e.fx); if (e.del) sh.del = Object.assign({}, cat.shop.del || {}, e.del); sh.codFee = num(e.codFee); sh.codMax = num(e.codMax); }
    const inC = i => !(Array.isArray(i.oc) && i.oc.length) || i.oc.includes(cc);
    const items = cc === base ? (cat.items || []).filter(inC) : (cat.items || []).filter(inC).map(i => { const p = num(i.pc && i.pc[cc]); if (!(p > 0)) return null; const x = Object.assign({}, i, { p }); const w = num(i.pw && i.pw[cc]); if (w > p) x.w = w; else delete x.w; return x; }).filter(Boolean);
    return Object.assign({}, cat, { shop: sh, items });
  }

  /* ---------- helpers ---------- */
  const slug = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9؀-ۿ]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  /* UAE numbers: 05x / 5x / 9715x / +9715x → 9715xxxxxxxx; other countries keep their digits */
  /* with a country (cc): national numbers get that country's code (0 10 1234 5678 in Egypt → 201012345678) */
  function phone(p, cc) {
    const raw = String(p || '').trim(); let d = raw.replace(/[^\d+]/g, ''); const intl = d.startsWith('+') || d.startsWith('00'); if (d.startsWith('+')) d = d.slice(1); if (d.startsWith('00')) d = d.slice(2);
    const c = cc && String(cc).toUpperCase() !== 'AE' ? ctry(cc) : null;
    if (c) { if (intl) return d; const dial = c[4], mob = c[5]; if (d.startsWith(dial) && mob.test(d.slice(dial.length))) return d; const n = dial === '1' ? d.replace(/^1(?=\d{10}$)/, '') : d.replace(/^0+/, ''); return dial + n; }
    if (/^0?5\d{8}$/.test(d)) d = '971' + d.replace(/^0/, ''); else if (/^0\d{8}$/.test(d)) d = '971' + d.slice(1);
    return d;
  }
  const phoneOk = (p, cc) => { const d = phone(p, cc), c = cc ? ctry(cc) : null;
    if (c && String(cc).toUpperCase() !== 'AE') return d.startsWith(c[4]) && c[5].test(d.slice(c[4].length));
    return /^\d{8,15}$/.test(d) && (!d.startsWith('971') || /^971(5\d{8}|[2-9]\d{7})$/.test(d)); };
  const emailOk = e => !e || /^[^\s@,;<>"']+@[^\s@,;<>"']+\.[^\s@,;<>"']{2,}$/.test(String(e).trim());
  /* SHA-256 → hex (browser: crypto.subtle · Node: crypto) */
  async function sha256(s) {
    const g = typeof globalThis !== 'undefined' ? globalThis : {};
    if (g.crypto && g.crypto.subtle && typeof TextEncoder !== 'undefined') { const b = await g.crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''); }
    if (typeof require === 'function') { try { return require('crypto').createHash('sha256').update(s, 'utf8').digest('hex'); } catch (e) {} }
    return sha256js(s);
  }
  /* plain JavaScript SHA-256 for pages opened without https (crypto.subtle is missing there) */
  function sha256js(s) {
    const K = [], H = [], fr = x => ((x - Math.floor(x)) * 2 ** 32) | 0, isP = n => { for (let f = 2; f * f <= n; f++) if (n % f === 0) return false; return true; }; let n = 2, k = 0;
    while (k < 64) { if (isP(n)) { if (k < 8) H[k] = fr(Math.pow(n, 1 / 2)); K[k++] = fr(Math.pow(n, 1 / 3)); } n++; }
    const b = unescape(encodeURIComponent(s)), w = [], l = b.length * 8; for (let i = 0; i < b.length; i++) w[i >> 2] |= b.charCodeAt(i) << ((3 - i % 4) * 8);
    w[l >> 5] |= 0x80 << (24 - l % 32); w[((l + 64 >> 9) << 4) + 15] = l; const ro = (x, y) => (x >>> y) | (x << (32 - y));
    for (let j = 0; j < w.length; j += 16) { const W = []; for (let t = 0; t < 16; t++) W[t] = w[j + t] | 0; let [a, bb, c, d, e, f, g, h] = H;
      for (let i = 0; i < 64; i++) { if (i >= 16) { const x = W[i - 15], y = W[i - 2]; W[i] = (W[i - 16] + (ro(x, 7) ^ ro(x, 18) ^ (x >>> 3)) + W[i - 7] + (ro(y, 17) ^ ro(y, 19) ^ (y >>> 10))) | 0; }
        const t1 = (h + (ro(e, 6) ^ ro(e, 11) ^ ro(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + (W[i] | 0)) | 0, t2 = ((ro(a, 2) ^ ro(a, 13) ^ ro(a, 22)) + ((a & bb) ^ (a & c) ^ (bb & c))) | 0;
        h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = bb; bb = a; a = (t1 + t2) | 0; }
      H[0] = (H[0] + a) | 0; H[1] = (H[1] + bb) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0; H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0; }
    return H.map(x => (x >>> 0).toString(16).padStart(8, '0')).join('');
  }
  /* the tracking file name: only someone with the order number AND the phone number can open it */
  const trackId = (orderNo, ph) => sha256(String(orderNo).trim().toUpperCase() + '|' + phone(ph).slice(-9)).then(h => h.slice(0, 32));
  const couponHash = (code, salt) => sha256(String(salt || '') + '|' + String(code || '').trim().toUpperCase()).then(h => h.slice(0, 24));
  /* order number made by the website: PREFIX-XXXX-XXXX (no 0/O/1/I) */
  function newOrderNo(prefix, rnd) {
    const A = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ', R = rnd || (n => { const a = new Uint8Array(n); (globalThis.crypto || require('crypto').webcrypto).getRandomValues(a); return a; });
    const b = R(8), s = [...b].map(x => A[x % A.length]).join(''); return (prefix || 'W') + '-' + s.slice(0, 4) + '-' + s.slice(4);
  }
  const exVat = (incl, cat) => r4(num(incl) / (1 + (VAT[cat || 'S'] || 0) / 100));

  /* ---------- availability (the website never sees exact stock unless the shop says so) ---------- */
  function availability(p, free, set) {
    if (!p.stock) return { st: 'in' };
    const low = num(set.lowStock) || 5, q = Math.max(0, Math.floor(num(free)));
    if (q <= 0) return p.backorder ? { st: 'pre' } : { st: 'out', q: 0 };
    const o = { st: q <= low ? 'low' : 'in' }; if (set.stockShow === 'qty' || (set.stockShow !== 'never' && o.st === 'low')) o.q = q; return o;
  }

  /* ---------- catalogue for the website ----------
     products: Shop_Products rows mapped (prodFromRow) · items: inventory items (code → {name, vat, kind, uom, active})
     free: Map code → quantity free to sell (on hand − held by open orders) · coupons: hashed with the shop key */

  /* ---------- sample products: Shop settings → "Sample products" adds these to the published catalogue, to see the website layouts
     before the real products are ready. They are marked dm:1 — the website shows a "Sample" badge and does not sell them. ---------- */
  function sampleCatalog() {
    const enc = x => 'data:image/svg+xml,' + encodeURIComponent(x);
    const pic = (c1, c2, e) => enc(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 400 500'><defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='${c1}'/><stop offset='1' stop-color='${c2}'/></linearGradient></defs><rect width='400' height='500' fill='url(#g)'/><text x='200' y='300' font-size='170' text-anchor='middle'>${e}</text></svg>`);
    const cover = (a, b) => enc(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1600 500'><defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='0'><stop offset='0' stop-color='${a}'/><stop offset='1' stop-color='${b}'/></linearGradient></defs><rect width='1600' height='500' fill='url(#g)'/><circle cx='1350' cy='120' r='220' fill='#fff' opacity='.08'/><circle cx='1180' cy='470' r='160' fill='#fff' opacity='.06'/></svg>`);
    const logo = (bg, t) => enc(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><rect width='100' height='100' rx='22' fill='${bg}'/><text x='50' y='66' font-size='44' text-anchor='middle' fill='#fff' font-family='Arial' font-weight='bold'>${t}</text></svg>`);
    const cats = [{ c: 'SMP-PH', en: 'Phones', ar: 'هواتف', p: '', i: '📱' }, { c: 'SMP-AU', en: 'Audio', ar: 'صوتيات', p: '', i: '🎧' }, { c: 'SMP-HM', en: 'Home', ar: 'المنزل', p: '', i: '🏠' }];
    const L = [['Galaxy S26 Ultra', 'جالكسي S26 ألترا', 'PH', 4299, 4799, '📱', '#dbeafe', '#93c5fd', 1], ['Pixel 11 Pro', 'بكسل 11 برو', 'PH', 3599, 0, '📱', '#e0e7ff', '#a5b4fc', 1], ['Studio Headphones', 'سماعات استوديو', 'AU', 899, 1199, '🎧', '#fce7f3', '#f9a8d4', 1],
      ['Wireless Earbuds', 'سماعات لاسلكية', 'AU', 349, 0, '🎶', '#fef3c7', '#fcd34d', 1], ['Smart Speaker', 'مكبر صوت ذكي', 'AU', 499, 599, '🔊', '#dcfce7', '#86efac', 1], ['Leather Phone Case', 'غطاء هاتف جلد', 'PH', 129, 0, '👜', '#ffedd5', '#fdba74', 1],
      ['Fast Charger 65W', 'شاحن سريع 65 واط', 'PH', 149, 199, '🔌', '#f1f5f9', '#cbd5e1', 1], ['Smart Watch 5', 'ساعة ذكية 5', 'PH', 1299, 0, '⌚', '#ede9fe', '#c4b5fd', 1], ['Aroma Diffuser', 'موزع عطور', 'HM', 189, 249, '🕯', '#fae8ff', '#f0abfc', 2],
      ['Coffee Grinder', 'مطحنة قهوة', 'HM', 329, 0, '☕', '#fef9c3', '#fde047', 0], ['Desk Lamp', 'مصباح مكتب', 'HM', 219, 0, '💡', '#ecfccb', '#bef264', 0], ['Bluetooth Tracker', 'متتبع بلوتوث', 'PH', 99, 129, '📍', '#cffafe', '#67e8f9', 0]];
    const SL = { 1: ['SMP-S1', 'Gulf Gadgets'], 2: ['SMP-S2', 'Oud House'] };
    const items = L.map(([en, ar, c, p, w, e, c1, c2, sel], k) => { const x = { c: 'SMP-' + String(k + 1).padStart(3, '0'), s: 'sample-' + slug(en), en, ar, cat: 'SMP-' + c, b: '', p, u: 'PCS', v: 'S', st: 'in', img: [pic(c1, c2, e)], dm: 1, bd: 'Sample',
        de: 'A sample product to show how the shop looks. It is not for sale.', da: 'منتج تجريبي لعرض شكل المتجر، وليس للبيع.' };
      if (w) x.w = w; if ([0, 2, 8, 9].includes(k)) x.f = 1; if (SL[sel]) { x.sc = SL[sel][0]; x.sl = SL[sel][1]; x.ld = 2; } return x; });
    const sellers = [{ c: 'SMP-S1', n: 'Gulf Gadgets', s: 'sample-gulf-gadgets', a: 'Original phones, audio and accessories since 2010.\nOfficial warranty on every product, delivered from our Dubai warehouse. (Sample store)', l: logo('#0f172a', 'GG'), cv: cover('#1e3a8a', '#7c3aed'), y: 'showcase', col: '#2563eb', g: 'Original phones & accessories since 2010', e: 'Dubai', dm: 1 },
      { c: 'SMP-S2', n: 'Oud House', s: 'sample-oud-house', a: 'Perfumes and home scents, made in Sharjah. (Sample store)', l: logo('#7c2d12', 'OH'), cv: cover('#7c2d12', '#d97706'), y: 'boutique', col: '#7c2d12', g: 'Perfumes & home scents', e: 'Sharjah', dm: 1 }];
    sellers.forEach(x => { x.k = items.filter(i => i.sc === x.c).length; });
    return { cats, items, sellers };
  }
  /* the countries the shop serves, for the catalogue: base first (its rules are the main settings), then the others with their own */
  function ctyList(set) {
    const CS = (set && set.countries) || {}, base = String(CS.base || 'AE').toUpperCase(), on = [base].concat((CS.on || []).map(x => String(x).toUpperCase()).filter(x => x !== base && ctry(x)));
    return on.map(c => { const ci = countryInfo(c) || {}, k = (CS.c || {})[c] || {};
      if (c === base) return { c, cur: (set && set.currency) || ci.cur || 'AED', vat: k.vat != null && k.vat !== '' ? num(k.vat) : (ci.vat != null ? ci.vat : 5) };
      return { c, cur: k.cur || ci.cur, vat: k.vat != null && k.vat !== '' ? num(k.vat) : ci.vat, fx: num(k.rate), codFee: num(k.codFee), codMax: num(k.codMax), del: { fee: num(k.fee), free: num(k.free), min: num(k.min), em: k.rf || {} } }; });
  }
  async function buildCatalog(o) {
    const set = o.set, I = new Map((o.items || []).map(i => [i.code, i])), ver = o.ver || new Date().toISOString(), SL = new Map((o.sellers || []).filter(x => x.status === 'approved').map(x => [x.code, x]));
    const cats = (o.cats || []).filter(c => c.active).sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name)).map(c => ({ c: c.code, en: c.name, ar: c.nameAr || '', p: c.parent || '', i: c.icon || '' }));
    const items = [], CS = set.countries || {}, CTB = String(CS.base || 'AE').toUpperCase(), CTY = ctyList(set);
    (o.products || []).filter(p => p.published).forEach(p => { const it = I.get(p.code); if (!it || it.active === false) return;
      if (p.sellerCode && o.sellers && !SL.has(p.sellerCode)) return;   /* a suspended seller's products leave the website */
      const stock = it.kind !== 'service', bto = set.fulfil === 'order' || !!p.sellerCode, av = bto ? (p.available ? { st: 'in' } : { st: 'out', q: 0 }) : availability({ stock, backorder: p.backorder }, o.free ? o.free.get(p.code) : 0, set);
      const x = { c: p.code, s: p.slug || slug(p.name || it.name) || p.code, en: p.name || it.name, ar: p.nameAr || it.name_ar || '', cat: p.category, b: p.brand || '', p: r2(p.price), u: it.uom || '', v: it.vat || 'S', st: av.st, img: p.images.map(m => m.f || m.url).filter(Boolean) };
      if (av.q != null) x.q = av.q; if (num(p.wasPrice) > num(p.price)) x.w = r2(p.wasPrice);
      if (CTY.length > 1) { const pc = {}, pw = {}; CTY.forEach(c => { if (c.c === CTB) return; const v = num((p.prices || {})[c.c]); if (v > 0) { pc[c.c] = r2(v); const w = num((p.was || {})[c.c]); if (w > v) pw[c.c] = r2(w); } }); if (Object.keys(pc).length) x.pc = pc; if (Object.keys(pw).length) x.pw = pw;
        /* sold only in some countries (a seller who chose where to sell) */ const oc = (p.only || []).filter(c => CTY.some(k => k.c === c)); if (oc.length && oc.length < CTY.length) x.oc = oc; } if (p.minQty > 1) x.min = p.minQty; if (p.maxQty > 0) x.max = p.maxQty;
      if (bto && num(p.leadDays) > 0) x.ld = num(p.leadDays);
      if (p.sellerCode) { x.sc = p.sellerCode; x.sl = (SL.get(p.sellerCode) || {}).name || ''; }
      if (p.featured) x.f = 1; if (p.badge) x.bd = p.badge; if (p.tags.length) x.t = p.tags; if (p.descEn) x.de = p.descEn; if (p.descAr) x.da = p.descAr; if (p.specs.length) x.sp = p.specs; x.o = p.sort || 0;
      items.push(x); });
    items.sort((a, b) => (b.f || 0) - (a.f || 0) || a.o - b.o || a.en.localeCompare(b.en)); items.forEach(x => { delete x.o; });
    const live = set.connection === 'flow' && !!set.apiUrl, pays = (set.payMethods || []).filter(k => PAY[k] && (live || k !== 'card'));
    const coupons = []; for (const c of (o.coupons || []).filter(c => c.active)) coupons.push({ h: await couponHash(c.code, set.shopKey), k: c.kind, v: c.value, m: c.minOrder || 0, f: c.from || '', t: c.to || '' });
    const AP = set.app || {}, appLinks = { play: /^https:\/\/play\.google\.com\//.test(AP.play || '') ? AP.play : '', ios: /^https:\/\/(apps|itunes)\.apple\.com\//.test(AP.ios || '') ? AP.ios : '', apk: AP.apk === false ? false : true };
    const res = { v: 1, ver, at: ver, shop: { apps: appLinks, mode: live ? 'live' : 'whatsapp', api: live ? set.apiUrl : '', name: set.shopName, ar: set.shopNameAr, key: set.shopKey, cur: set.currency || 'AED', vatIncl: true, prefix: set.orderPrefix || 'W', phone: set.phone, wa: set.whatsapp, email: set.email, color: set.color, logo: set.logo, hero: set.hero || {}, policies: set.policies || {},
        ful: set.fulfil === 'order' ? 'order' : 'stock', pay: pays, card: set.cardProvider || '', acc: live ? (set.accounts || 'optional') : 'off', accAppr: set.accApprove === 'manual' ? 'manual' : 'auto', bank: pays.includes('bank') ? set.bankDetails : '', codFee: num(set.codFee), codMax: num(set.codMax),
        del: { fee: num(set.deliveryFee), free: num(set.freeOver), min: num(set.minOrder), em: set.emirateFees || {}, slots: set.slots || [], lead: num(set.leadDays) || 1 }, cty: { base: CTB, list: CTY } },
      cats, items, coupons };
    if (set.hero && set.hero.sample) { const smp = sampleCatalog(); res.cats = res.cats.concat(smp.cats.filter(c => !res.cats.some(x => x.c === c.c))); res.items = res.items.concat(smp.items); res.sample = 1; res._smpSellers = smp.sellers; }
    if (o.mkt) res.shop.mkt = o.mkt;   /* marketplace: open for sellers, terms version, payout methods, categories */
    /* marketplace: one store page per approved seller (#/store/<slug>) */
    if (o.sellers) res.sellers = o.sellers.filter(x => x.status === 'approved' && x.code).map(x => { const st = x.store || {}; const th = st.theme || {}; return { c: x.code, n: x.name, s: st.slug || x.code.toLowerCase(), a: String(st.about || '').slice(0, 1500), l: st.logo || '', cv: st.cover || '', y: ['showcase', 'boutique', 'market', 'spotlight'].includes(th.lay) ? th.lay : 'showcase', col: /^#[0-9a-f]{6}$/i.test(th.color || '') ? th.color : '', g: String(th.tag || '').slice(0, 90), e: x.emirate || '', k: items.filter(i => i.sc === x.code).length }; });
    if (res._smpSellers) { res.sellers = (res.sellers || []).concat(res._smpSellers); delete res._smpSellers; }
    return res;
  }

  /* ---------- the money: cart → lines (excl. VAT for the books) + charges ----------
     cart: [{ c: code, q: qty }] · cat: the catalogue the customer saw · opt: { emirate, pay, coupon: {k, v, m} | null } */
  function quote(cart, cat, opt) {
    const I = new Map((cat.items || []).map(i => [i.c, i])), E = [], o = opt || {}, sh = cat.shop || {}, d = sh.del || {}, lines = [];
    (cart || []).forEach(x => { const it = I.get(x.c), q = r3(num(x.q)); if (!it || it.dm) { E.push({ code: x.c, e: 'gone' }); return; } if (!(q > 0)) return;
      if (it.min && q < it.min) E.push({ code: x.c, e: 'min', n: it.min }); if (it.max && q > it.max) E.push({ code: x.c, e: 'max', n: it.max });
      if (it.st === 'out') E.push({ code: x.c, e: 'out' }); else if (it.q != null && it.st !== 'pre' && q > it.q) E.push({ code: x.c, e: 'qty', n: it.q });
      lines.push({ code: it.c, description: it.en, descAr: it.ar, qty: q, uom: it.u, incl: it.p, disc: 0, vat: it.v || 'S', stock: true, seller: it.sc || '' }); });
    const goods = r2(lines.reduce((s, l) => s + r2(l.qty * l.incl), 0));
    /* coupon: percent / amount off the goods, or free delivery */
    let off = 0, freeShip = false, cErr = '';
    const fx = sh.cc && sh.base && sh.cc !== sh.base ? num(sh.fx) : 1, inCur = v => fx > 0 ? r2(num(v) / fx) : 0;   /* coupon amounts are in the base currency */
    if (o.coupon && fx <= 0 && (o.coupon.k === 'amt' || o.coupon.m)) cErr = 'country';
    else if (o.coupon) { const c = Object.assign({}, o.coupon, { v: o.coupon.k === 'amt' ? inCur(o.coupon.v) : o.coupon.v, m: o.coupon.m ? inCur(o.coupon.m) : 0 }); if (c.m && goods < c.m) cErr = 'min'; else if (c.k === 'pct') off = r2(goods * Math.min(100, num(c.v)) / 100); else if (c.k === 'amt') off = Math.min(goods, r2(num(c.v))); else if (c.k === 'ship') freeShip = true; }
    /* coupon money is spread over the item lines (the last line takes the rounding) */
    if (off > 0 && goods > 0) { let left = off; lines.forEach((l, i) => { const g = r2(l.qty * l.incl), x = i === lines.length - 1 ? left : r2(off * g / goods); l.off = x; left = r2(left - x); }); }
    const em = o.emirate && d.em && d.em[o.emirate] != null && d.em[o.emirate] !== '' ? num(d.em[o.emirate]) : num(d.fee);
    const afterOff = r2(goods - off), ship = freeShip || (d.free && afterOff >= d.free) || !lines.length ? 0 : r2(em), cod = o.pay === 'cod' && lines.length ? r2(sh.codFee || 0) : 0;
    const charges = []; if (ship) charges.push({ code: '', description: 'Delivery charge', descAr: 'رسوم التوصيل', qty: 1, uom: '', incl: ship, disc: 0, vat: 'S', stock: false, charge: 'delivery' });
    if (cod) charges.push({ code: '', description: 'Cash on delivery fee', descAr: 'رسوم الدفع عند الاستلام', qty: 1, uom: '', incl: cod, disc: 0, vat: 'S', stock: false, charge: 'cod' });
    /* VAT is worked out on the total of each VAT rate (as on the UAE e-invoice: taxable amount × rate), so the
       e-invoice made later gives exactly this total. Each line's net is its share; the unit price (excl. VAT)
       is kept precise enough that qty × price gives that net again. */
    const all = lines.concat(charges); let net = 0, vat = 0; const G = new Map();
    all.forEach(l => { l.amount = r2(r2(l.qty * l.incl) - num(l.off)); const g = G.get(l.vat) || []; g.push(l); G.set(l.vat, g); });
    G.forEach((g, cat) => { const pct = cat === 'S' && sh.vatS != null ? num(sh.vatS) : (VAT[cat] || 0), tax = x => r2(x * pct / 100), pay = r2(g.reduce((x, l) => x + l.amount, 0)); let n = r2(pay * 100 / (100 + pct));
      for (const t of [n, r2(n - 0.01), r2(n + 0.01)]) if (r2(t + tax(t)) === pay) { n = t; break; }
      let left = n; g.forEach((l, i) => { const x = i === g.length - 1 ? left : r2(pay ? n * l.amount / pay : 0); left = r2(left - x); l.net = x; l.vatAmt = tax(x); l.price = Math.round(x / l.qty * 1e6) / 1e6; l.disc = 0; });
      net += n; vat += tax(n); });
    net = r2(net); vat = r2(vat); const total = r2(net + vat);
    if (d.min && lines.length && goods < d.min) E.push({ e: 'minOrder', n: d.min });
    if (o.pay === 'cod' && sh.codMax && total > sh.codMax) E.push({ e: 'codMax', n: sh.codMax });
    if (o.pay && (sh.pay || []).length && !(sh.pay || []).includes(o.pay)) E.push({ e: 'pay' });
    return { lines: all, goods, off, freeShip, ship, cod, net, vat, total, errors: E, couponError: cErr };
  }

  /* ---------- an order from the website, checked again in ORBIT ----------
     msg: what the website sent · cat: the catalogue (as published, version msg.ver if still kept, else today's)
     free: Map code → free stock now · coupons: Shop_Coupons rows (to find the code and count uses) */
  async function checkOrder(msg, cat, free, coupons, set) {
    const E = [], W = [], m = msg || {}, c = m.customer || {}, a = m.address || {}, cc = String(a.country || baseOf(cat)).toUpperCase();
    const lcat = localize(cat, cc); if (!lcat) { E.push('The shop does not deliver to ' + ((countryInfo(cc) || {}).en || cc)); cat = localize(cat, baseOf(cat)) || cat; } else cat = lcat;
    const RGN = regionsOf(cc);
    if (!/^[A-Z0-9]{1,6}-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(String(m.no || ''))) E.push('Order number is not valid');
    if (!String(c.name || '').trim()) E.push('Customer name is missing'); if (!phoneOk(c.phone, cc)) E.push('Phone number is not valid'); if (!emailOk(c.email)) E.push('E-mail is not valid');
    if (RGN.length ? !RGN.some(r => r[0] === a.emirate) : !String(a.emirate || '').trim()) E.push(((countryInfo(cc) || {}).rw || ['Emirate'])[0] + ' is missing'); if (!String(a.area || '').trim() || !String(a.line || '').trim()) E.push('Address is missing');
    if (!PAY[m.pay]) E.push('Payment method is missing');
    let cp = null, cRow = null;
    if (m.coupon) { const h = await couponHash(m.coupon, set.shopKey), today = String(m.at || new Date().toISOString()).slice(0, 10);
      cRow = (coupons || []).find(x => x.active && lc(x.code) === lc(m.coupon)) || null;
      if (!cRow) W.push('Coupon ' + m.coupon + ' is not valid — not applied'); else if ((cRow.from && today < cRow.from) || (cRow.to && today > cRow.to)) { W.push('Coupon ' + m.coupon + ' is out of date — not applied'); cRow = null; }
      else if (cRow.maxUses && cRow.used >= cRow.maxUses) { W.push('Coupon ' + m.coupon + ' is used up — not applied'); cRow = null; }
      if (cRow) cp = { k: cRow.kind, v: cRow.value, m: cRow.minOrder, h }; }
    const q = quote(m.cart, cat, { emirate: a.emirate, pay: m.pay, coupon: cp });
    q.errors.forEach(x => { if (x.e === 'gone') E.push('Item ' + x.code + ' is no longer sold'); else if (x.e === 'min') E.push(x.code + ': at least ' + x.n); else if (x.e === 'max') E.push(x.code + ': at most ' + x.n); else if (x.e === 'minOrder') E.push('Below the minimum order of ' + x.n); else if (x.e === 'codMax') E.push('Cash on delivery is allowed up to ' + x.n); else if (x.e === 'pay') E.push('This payment method is not offered'); });
    if (q.couponError) W.push(q.couponError === 'country' ? 'Coupon works in the base country only — not applied' : 'Coupon minimum order not reached — not applied');
    if (!q.lines.some(l => l.stock)) E.push('The order has no items');
    /* stock now (not as the website showed it) */
    const short = []; const need = new Map(); q.lines.filter(l => l.code).forEach(l => need.set(l.code, r3((need.get(l.code) || 0) + l.qty)));
    const I = new Map((cat.items || []).map(i => [i.c, i]));
    need.forEach((n, code) => { const it = I.get(code) || {}; if (it.sc) { if (it.st === 'out') E.push((it.en || code) + ' is not available at the moment'); return; }   /* seller items: the seller holds the stock */
      if (!free && it.st === 'out') E.push((it.en || code) + ' is not available at the moment'); if (it.st === 'pre') return; const f = num(free && free.get ? free.get(code) : 0); if (free && f < n - 0.0005) short.push({ code, need: n, free: Math.max(0, f) }); });
    if (Math.abs(num(m.total) - q.total) > 0.009) W.push('The website showed ' + r2(num(m.total)).toFixed(2) + ', ORBIT works out ' + q.total.toFixed(2) + ' — ORBIT\'s total is used');
    return { ok: !E.length, errors: E, warnings: W, quote: q, short, coupon: cRow, country: cc, cur: cat.shop.cur, fx: cc !== baseOf(cat) ? num(cat.shop.fx) : 1, base: baseOf(cat) };
  }

  /* ---------- buy to order (no stock): web orders → purchase orders to each product's supplier ----------
     orders: confirmed web orders · products: Shop_Products mapped. One group per supplier; an order whose items
     come from several suppliers gets one PO line set per supplier. Drop-ship: the supplier delivers to the customer. */
  function sourcingGroups(orders, products) {
    const PR = new Map((products || []).map(p => [p.code, p])), G = new Map(), missing = [];
    (orders || []).forEach(o => (o.lines || []).filter(l => l.code).forEach(l => { const p = PR.get(l.code) || {};
      if (!p.supplierId) { missing.push({ order: o.no, code: l.code, name: l.description }); return; }
      let g = G.get(p.supplierId); if (!g) G.set(p.supplierId, g = { supplierId: p.supplierId, supplier: p.supplierName || p.supplierId, lines: [], orders: [], cost: 0, sale: 0, lead: 0 });
      const cost = r2(num(p.cost) * num(l.qty)), sale = num(l.net) || r2(num(l.price) * num(l.qty));
      g.lines.push({ order: o.no, orderId: o.id, code: l.code, sku: p.supplierSku || '', description: l.description, qty: num(l.qty), uom: l.uom || '', unitCost: num(p.cost), cost, sale, drop: !!p.dropShip, noCost: !(num(p.cost) > 0) });
      if (!g.orders.includes(o.no)) g.orders.push(o.no); g.cost = r2(g.cost + cost); g.sale = r2(g.sale + sale); g.lead = Math.max(g.lead, num(p.leadDays)); }));
    const groups = [...G.values()].map(g => Object.assign(g, { margin: r2(g.sale - g.cost), pct: g.sale ? r2((g.sale - g.cost) * 100 / g.sale) : 0, drop: g.lines.every(l => l.drop) }));
    return { groups, missing };
  }
  /* the purchase-order lines for one supplier group (non-stock lines on the cost-of-sales account; each line names its web order) */
  const poLinesFor = (g, account) => g.lines.map(l => ({ code: l.code, description: l.description + (l.sku ? ' · ' + l.sku : '') + ' · web ' + l.order, qty: l.qty, uom: l.uom, price: l.unitCost, vat: 'S', account: account || '', stock: false, received: 0, billed: 0, ref: l.order, drop: l.drop }));
  /* an order is drop-shipped only when every item line goes from one supplier straight to the customer */
  const orderDrop = (o, products) => { const PR = new Map((products || []).map(p => [p.code, p])), ls = (o.lines || []).filter(l => l.code), sup = new Set(ls.map(l => (PR.get(l.code) || {}).supplierId));
    return ls.length > 0 && sup.size === 1 && ls.every(l => (PR.get(l.code) || {}).dropShip); };
  const marginOf = o => { const c = num(((o.checks || {}).src || {}).cost), n = num(o.net); return { sale: n, cost: c, margin: r2(n - c), pct: n ? r2((n - c) * 100 / n) : 0 }; };

  /* ---------- what the customer sees on the tracking page (no address, no costs) ---------- */
  function trackDoc(o, set) {
    const S2 = STATUS[o.status] || STATUS.confirmed;
    const d = { no: o.no, status: o.status, en: S2.en, ar: S2.ar, step: S2.step, placed: o.placedAt, total: o.total, cur: (set && set.currency) || 'AED', pay: o.payMethod, payStatus: o.payStatus,
      items: (o.lines || []).filter(l => l.code).map(l => ({ c: l.code, en: l.description, ar: l.descAr || '', q: l.qty })), area: o.area, emirate: o.emirate,
      date: o.deliveryDate || '', slot: o.slot || '', timeline: (o.timeline || []).filter(t => !t.internal).map(t => ({ at: t.at, s: t.s, en: t.en, ar: t.ar || '' })), at: new Date().toISOString() };
    if (o.status === 'out_for_delivery') { d.driver = String(o.driver || '').split(/[\s@.]/)[0]; if (o.lastLoc && o.lastLoc.lat) d.loc = o.lastLoc; }
    if (o.payMethod === 'bank' && ['awaiting', 'proof'].includes(o.payStatus)) d.bank = (set && set.bankDetails) || '';
    if (o.payMethod === 'card' && o.payStatus === 'pending') d.payAgain = 1;
    d.canCancel = CANCELLABLE_BY_CUSTOMER.includes(o.status) ? 1 : 0;
    return d;
  }
  /* timeline entry */
  const tl = (status, en, ar, extra) => Object.assign({ at: new Date().toISOString(), s: status, en, ar: ar || '' }, extra || {});
  const TL = {
    placed: ['Order received', 'تم استلام الطلب'], confirmed: ['Order confirmed', 'تم تأكيد الطلب'], awaiting_payment: ['Waiting for your payment', 'بانتظار الدفع'], review: ['We are checking your order', 'نراجع طلبك'],
    paid: ['Payment received', 'تم استلام الدفعة'], sourcing: ['Ordered from our supplier', 'تم طلب المنتجات من المورد'], picking: ['Your order is being prepared', 'يتم تجهيز طلبك'], packed: ['Packed', 'تم تغليف الطلب'], released: ['Handed to our delivery team', 'تم تسليم الطلب لفريق التوصيل'],
    out_for_delivery: ['Out for delivery', 'الطلب في الطريق إليك'], delivered: ['Delivered — thank you!', 'تم التسليم — شكراً لك!'], failed: ['We could not deliver today', 'تعذّر التوصيل اليوم'],
    returned: ['Returned', 'تم إرجاع الطلب'], cancelled: ['Order cancelled', 'تم إلغاء الطلب'], proof: ['Transfer proof received', 'تم استلام إثبات التحويل'] };
  const tlOf = (k, extra) => tl(k, TL[k][0], TL[k][1], extra);

  /* ---------- rows ↔ objects ---------- */
  const yes = v => v === true || v === '1' || v === 'yes' || v === 'true';
  /* ---------- web customer accounts ---------- */
  const ACC_STATUS = { otp: { en: 'Code sent — not verified yet', c: '#b45309' }, pending: { en: 'Verified — waiting for approval', c: '#7c3aed' }, active: { en: 'Active', c: '#15803d' }, blocked: { en: 'Blocked', c: '#dc2626' } };
  const accFromRow = r => ({ id: Number(r.id), name: r.title || '', email: lc(r.email), phone: r.phone || '', status: ACC_STATUS[r.status] ? r.status : 'otp', emirate: r.emirate || '', area: r.area || '', address: J(r.address, {}), lang: r.lang || 'en',
    createdAt: r.createdat || '', verifiedAt: r.verifiedat || '', lastLogin: r.lastlogin || '', customerId: String(r.customerid || ''), approvedBy: r.approvedby || '', blockedWhy: r.blockedwhy || '', sessVer: num(r.sessver), tries: num(r.otptries), notes: r.notes || '' });
  const csv = v => String(v || '').split(',').map(s => s.trim()).filter(Boolean);
  const setFromRow = r => { r = r || {}; return { id: r.id ? Number(r.id) : null, shopName: r.shopname || r.title || '', shopNameAr: r.shopnamear || '', shopKey: r.shopkey || '', apiUrl: r.apiurl || '', siteUrl: r.siteurl || '', currency: r.currency || 'AED', orderPrefix: r.orderprefix || 'W', wh: r.wh || '', salesperson: lc(r.salesperson),
    payMethods: r.paymethods == null || r.paymethods === '' ? ['cod'] : csv(r.paymethods), cardProvider: r.cardprovider || '', accCard: String(r.acccard || ''), accBank: String(r.accbank || ''), accCash: String(r.acccash || ''), phone: r.phone || '', whatsapp: r.whatsapp || '', email: r.email || '', color: r.color || '#6d3fd9', logo: r.logo || '',
    autoConfirm: r.autoconfirm == null || r.autoconfirm === '' ? true : yes(r.autoconfirm), holdUnpaid: r.holdunpaid == null || r.holdunpaid === '' ? true : yes(r.holdunpaid), stockShow: r.stockshow || 'low', emailCustomer: r.emailcustomer == null || r.emailcustomer === '' ? true : yes(r.emailcustomer), liveLocation: yes(r.livelocation), lastPublish: r.lastpublish || '', slots: csv(r.slots),
    deliveryFee: num(r.deliveryfee), freeOver: num(r.freeover), minOrder: num(r.minorder), codFee: num(r.codfee), codMax: num(r.codmax), lowStock: r.lowstock === '' || r.lowstock == null ? 5 : num(r.lowstock), unpaidDays: r.unpaiddays === '' || r.unpaiddays == null ? 3 : num(r.unpaiddays), leadDays: r.leaddays === '' || r.leaddays == null ? 1 : num(r.leaddays),
    bankDetails: r.bankdetails || '', emirateFees: J(r.emiratefees, {}), policies: J(r.policies, {}), priceHistory: J(r.pricehistory, []), hero: J(r.hero, {}), connection: r.connection === 'flow' ? 'flow' : 'none', setup: J(r.setup, {}),
    accounts: ['off', 'optional', 'required'].includes(r.accounts) ? r.accounts : 'optional', accApprove: r.accapprove === 'manual' ? 'manual' : 'auto',
    fulfil: r.fulfil === 'order' ? 'order' : r.fulfil === 'stock' ? 'stock' : '', market: r.market || '', costAccount: r.costaccount || '', poMode: r.pomode === 'draft' ? 'draft' : 'approved', mailPo: r.mailpo !== '0', countries: J(r.countries, {}), app: J(r.mobileapp, {}) }; };
  const setToFields = s => ({ Title: s.shopName, ShopName: s.shopName, ShopNameAr: s.shopNameAr || '', ShopKey: s.shopKey, ApiUrl: s.apiUrl || '', SiteUrl: s.siteUrl || '', Currency: s.currency || 'AED', OrderPrefix: s.orderPrefix || 'W', Wh: s.wh || '', Salesperson: s.salesperson || '', PayMethods: (s.payMethods || []).join(','), CardProvider: s.cardProvider || '',
    AccCard: s.accCard || '', AccBank: s.accBank || '', AccCash: s.accCash || '', Phone: s.phone || '', Whatsapp: s.whatsapp || '', Email: s.email || '', Color: s.color || '', Logo: s.logo || '', AutoConfirm: s.autoConfirm ? '1' : '0', HoldUnpaid: s.holdUnpaid ? '1' : '0', StockShow: s.stockShow || 'low', EmailCustomer: s.emailCustomer ? '1' : '0', LiveLocation: s.liveLocation ? '1' : '0', Slots: (s.slots || []).join(','),
    DeliveryFee: num(s.deliveryFee), FreeOver: num(s.freeOver), MinOrder: num(s.minOrder), CodFee: num(s.codFee), CodMax: num(s.codMax), LowStock: num(s.lowStock), UnpaidDays: num(s.unpaidDays), LeadDays: num(s.leadDays), BankDetails: s.bankDetails || '', EmirateFees: JSON.stringify(s.emirateFees || {}), Policies: JSON.stringify(s.policies || {}), Hero: JSON.stringify(s.hero || {}), Connection: s.connection === 'flow' ? 'flow' : 'none', Setup: JSON.stringify(s.setup || {}), Accounts: s.accounts || 'optional', AccApprove: s.accApprove === 'manual' ? 'manual' : 'auto', Fulfil: s.fulfil === 'order' ? 'order' : 'stock', CostAccount: s.costAccount || '', PoMode: s.poMode === 'draft' ? 'draft' : 'approved', MailPo: s.mailPo === false ? '0' : '1', Countries: JSON.stringify(s.countries || {}), MobileApp: JSON.stringify(s.app || {}) });
  const catFromRow = r => ({ id: Number(r.id), code: String(r.code || slug(r.title)), name: r.title || '', nameAr: r.namear || '', parent: r.parent || '', icon: r.icon || '', active: r.active !== '0', sort: num(r.sort) });
  const prodFromRow = r => ({ id: Number(r.id), code: String(r.itemcode || ''), name: r.title || '', published: yes(r.published), slug: r.slug || '', nameAr: r.namear || '', category: r.category || '', brand: r.brand || '', tags: csv(r.tags), badge: r.badge || '', featured: yes(r.featured), backorder: yes(r.backorder),
    price: num(r.price), wasPrice: num(r.wasprice), minQty: num(r.minqty), maxQty: num(r.maxqty), sort: num(r.sort), weight: num(r.weight), descEn: r.descen || '', descAr: r.descar || '', images: J(r.images, []), specs: J(r.specs, []),
    supplierId: String(r.supplierid || ''), supplierName: r.suppliername || '', supplierSku: r.suppliersku || '', dropShip: yes(r.dropship), available: r.available !== '0', cost: num(r.cost), leadDays: num(r.leaddays), sellerCode: String(r.sellercode || ''), only: ((J(r.countryprices, {}) || {}).o || []).map(x => String(x).toUpperCase()), prices: (J(r.countryprices, {}) || {}).p || {}, was: (J(r.countryprices, {}) || {}).w || {} });
  const prodToFields = p => ({ Title: p.name, ItemCode: p.code, Published: p.published ? '1' : '0', Slug: p.slug || slug(p.name) || p.code, NameAr: p.nameAr || '', Category: p.category || '', Brand: p.brand || '', Tags: (p.tags || []).join(', '), Badge: p.badge || '', Featured: p.featured ? '1' : '0', Backorder: p.backorder ? '1' : '0',
    Price: r2(num(p.price)), WasPrice: r2(num(p.wasPrice)), MinQty: num(p.minQty), MaxQty: num(p.maxQty), Sort: num(p.sort), Weight: num(p.weight), DescEn: p.descEn || '', DescAr: p.descAr || '', Images: JSON.stringify(p.images || []), Specs: JSON.stringify(p.specs || []),
    SupplierId: String(p.supplierId || ''), SupplierName: p.supplierName || '', SupplierSku: p.supplierSku || '', DropShip: p.dropShip ? '1' : '0', Available: p.available === false ? '0' : '1', Cost: r2(num(p.cost)), LeadDays: num(p.leadDays), SellerCode: p.sellerCode || '', CountryPrices: JSON.stringify(Object.assign({ p: p.prices || {}, w: p.was || {} }, (p.only || []).length ? { o: p.only } : {})) });
  const cpnFromRow = r => ({ id: Number(r.id), code: String(r.code || r.title || '').toUpperCase(), kind: r.kind || 'pct', from: String(r.validfrom || '').slice(0, 10), to: String(r.validto || '').slice(0, 10), active: r.active !== '0', value: num(r.value), minOrder: num(r.minorder), maxUses: num(r.maxuses), used: num(r.used) });
  const ordFromRow = r => ({ id: Number(r.id), no: r.orderno || r.title || '', trackId: r.trackid || '', status: r.status || 'review', placedAt: r.placedat || '', lang: r.lang || 'en', customerId: String(r.customerid || ''), customer: r.customername || '', phone: r.phone || '', email: r.email || '', emirate: r.emirate || '', area: r.area || '',
    payMethod: r.paymethod || 'cod', payStatus: r.paystatus || '', payRef: r.payref || '', coupon: r.coupon || '', soId: String(r.soid || ''), soNo: r.sono || '', dnNo: r.dnno || '', invId: String(r.invid || ''), rcpNo: r.rcpno || '', driver: r.driver || '', vehicle: r.vehicle || '', deliveryDate: String(r.deliverydate || '').slice(0, 10), slot: r.slot || '', catVer: r.catver || '', proof: r.proof || '', refund: r.refund || '',
    net: num(r.net), vat: num(r.vat), total: num(r.total), paid: num(r.paid), codCollected: num(r.codcollected), parcels: num(r.parcels), attempts: num(r.attempts), address: J(r.address, {}), lines: J(r.linesjson, []), timeline: J(r.timeline, []), notes: r.notes || '', checks: J(r.checks, {}), lastLoc: J(r.lastloc, null) });
  const inboxFromRow = r => ({ id: Number(r.id), kind: r.kind || '', ref: r.ref || r.title || '', processed: yes(r.processed), error: r.error || '', at: r.created || '', payload: J(r.payload, null) });

  /* keep the prices of the last few catalogues, so an order is priced as the customer saw it */
  function keepPrices(history, ver, items, keep) {
    const h = (history || []).filter(x => x.ver !== ver).slice(-(keep || 6) + 1); h.push({ ver, p: Object.fromEntries((items || []).map(i => [i.c, i.p])) }); return h;
  }
  /* the catalogue as the customer saw it: today's, with the prices of version ver (if kept) */
  function catalogAt(cat, history, ver) {
    const h = (history || []).find(x => x.ver === ver); if (!h || !ver || ver === cat.ver) return cat;
    return Object.assign({}, cat, { items: cat.items.map(i => h.p[i.c] != null ? Object.assign({}, i, { p: h.p[i.c] }) : i) });
  }

  /* ---------- orders without the flow: the website turns the order into a code the customer sends
     by WhatsApp or e-mail; staff paste the message into ORBIT and it is taken like any website order ---------- */
  const b64u = s => (typeof btoa === 'function' ? btoa(unescape(encodeURIComponent(s))) : Buffer.from(s, 'utf8').toString('base64')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const unb64u = s => { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return typeof atob === 'function' ? decodeURIComponent(escape(atob(s))) : Buffer.from(s, 'base64').toString('utf8'); };
  const SHORT = [['a', 'a'], ['no', 'n'], ['ver', 'v'], ['at', 't'], ['lang', 'l'], ['pay', 'p'], ['coupon', 'k'], ['date', 'd'], ['slot', 's'], ['notes', 'o'], ['total', 'x']];
  function orderCode(m) {
    const o = {}; SHORT.forEach(([k, s2]) => { if (m[k] != null && m[k] !== '') o[s2] = m[k]; });
    o.c = [m.customer.name, m.customer.phone, m.customer.email || '']; const ad = m.address || {}; o.w = [ad.emirate, ad.area, ad.line, ad.landmark || '', ad.lat || '', ad.lng || ''];
    o.i = (m.cart || []).map(x => [x.c, x.q]); return 'ORBIT1:' + b64u(JSON.stringify(o));
  }
  function parseOrderCode(text) {
    const mm = /ORBIT1:([A-Za-z0-9_-]{20,})/.exec(String(text || '')); if (!mm) return null; let o; try { o = JSON.parse(unb64u(mm[1])); } catch (e) { return null; }
    const m = { a: 'order' }; SHORT.forEach(([k, s2]) => { if (o[s2] != null) m[k] = o[s2]; }); m.a = 'order';
    const c = o.c || [], w = o.w || []; m.customer = { name: c[0] || '', phone: c[1] || '', email: c[2] || '' }; m.address = { emirate: w[0] || '', area: w[1] || '', line: w[2] || '', landmark: w[3] || '', lat: w[4] || '', lng: w[5] || '' };
    m.cart = (o.i || []).map(x => ({ c: String(x[0]), q: num(x[1]) })); m.via = 'paste'; return m;
  }

  /* ---------- reports ---------- */
  function summary(orders, from, to) {
    const live = (orders || []).filter(o => o.status !== 'cancelled' && (!from || String(o.placedAt).slice(0, 10) >= from) && (!to || String(o.placedAt).slice(0, 10) <= to));
    const by = k => { const m = {}; live.forEach(o => { const x = o[k] || '—'; m[x] = m[x] || { n: 0, v: 0 }; m[x].n++; m[x].v = r2(m[x].v + o.total); }); return m; };
    const prods = {}; live.forEach(o => (o.lines || []).filter(l => l.code).forEach(l => { const p = prods[l.code] = prods[l.code] || { name: l.description, q: 0, v: 0 }; p.q = r3(p.q + l.qty); p.v = r2(p.v + (num(l.net) + num(l.vatAmt)) * (num((o.checks || {}).fx) || 1)); }));
    const sales = r2(live.reduce((s, o) => s + num(o.total) * (num((o.checks || {}).fx) || 1), 0));   /* orders from other countries count at their booking rate */
    return { orders: live.length, sales, aov: live.length ? r2(sales / live.length) : 0, byPay: by('payMethod'), byEmirate: by('emirate'), byStatus: by('status'), products: Object.entries(prods).map(([code, p]) => Object.assign({ code }, p)).sort((a, b) => b.v - a.v) };
  }

  return { r2, r3, r4, num, J, lc, VAT, LISTS, LIST_NAMES: Object.keys(LISTS), STATUS, STEPS, NEXT, canGo, sourcingGroups, poLinesFor, orderDrop, marginOf, ACC_STATUS, accFromRow, CANCELLABLE_BY_CUSTOMER, PAY, PAY_STATUS, EMIRATES, TL, COUNTRIES, countryInfo, regionsOf, guessCountry, localize, served, baseOf, ctyList,
    slug, phone, phoneOk, emailOk, sha256, sha256js, trackId, couponHash, newOrderNo, exVat, availability, buildCatalog, quote, checkOrder, trackDoc, tl, tlOf, keepPrices, catalogAt, summary, orderCode, parseOrderCode,
    setFromRow, setToFields, catFromRow, prodFromRow, prodToFields, cpnFromRow, ordFromRow, inboxFromRow, version: '1.0.0' };
});
