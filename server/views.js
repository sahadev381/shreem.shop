const crypto = require('crypto');
const { toBS, toDevanagari, DISTRICTS } = require('./lib/nepali');
const { getTemplate } = require('./templates');
const { getCustomById, catalogShape } = require('./custom-themes');

function resolveStorefrontTemplate(shop, opts = {}) {
  if (opts.template) return opts.template;
  const tid = shop.theme_id || shop.template_id;
  if (tid && String(tid).startsWith('custom:')) {
    const row = getCustomById(tid);
    if (row) return catalogShape(row);
  }
  return getTemplate(tid) || getTemplate('lotus');
}

function themePreviewHref(t) {
  return t.custom ? '/templates/custom/' + encodeURIComponent(t.slug) : '/templates/' + encodeURIComponent(t.id) + '/preview';
}

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function jsonForScript(obj) {
  return JSON.stringify(obj).replace(/</g, '\\u003c').replace(/>/g, '\\u003e');
}

const FONT_LINKS = '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Fraunces:opsz,wght@9..144,400;9..144,600;9..144,700&family=IBM+Plex+Mono:wght@400;500;600&family=Noto+Sans+Devanagari:wght@400;600&display=swap" rel="stylesheet">';

function baseHead(title, extraCss = '') {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title><script async src="https://cdn.jsdelivr.net/npm/@tencent-ai/workbuddy-analytics@latest/lib/analytics.global.js"></script>${FONT_LINKS}<link rel="stylesheet" href="/platform.css">${extraCss}</head>`;
}

function brandArtSvg(slugRaw) {
  const slug = String(slugRaw || 'product').replace('.svg', '');
  const words = slug.split('-').filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join(' ').slice(0, 34) || 'Nepal Craft';
  const palettes = [
    ['#F6F3EC', '#C94F7C', '#F1C9DA'], ['#F3EDE2', '#9A7228', '#E8D9B5'], ['#E9EFE9', '#3B6B52', '#C6DCCE'],
    ['#F2ECE6', '#8E2E2E', '#E7C6C6'], ['#EFEAE0', '#1D1C19', '#CFC9BC'], ['#FBE8F0', '#C94F7C', '#F1D3C7'],
    ['#ECEAE3', '#5A5E4E', '#D5D2C5']
  ];
  let h = 0; for (const ch of slug) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const [bg, accent, soft] = palettes[h % palettes.length];
  const kind = h % 4;
  let art = '';
  if (kind === 0) art = `<path d="M170 150h60l-12 130h-96l-12-130h70z" fill="${accent}" opacity=".92"/><path d="M145 155v-25a15 15 0 0 1 30 0v25M165 155v-25a15 15 0 0 1 30 0v25" fill="none" stroke="${accent}" stroke-width="6" stroke-linecap="round"/><circle cx="155" cy="210" r="8" fill="#fff" opacity=".8"/>`;
  else if (kind === 1) art = `<path d="M100 255l45-85 35 52 25-35 45 68z" fill="${accent}" opacity=".9"/><circle cx="215" cy="135" r="20" fill="${soft}"/>`;
  else if (kind === 2) art = `<rect x="110" y="145" width="80" height="115" rx="22" fill="${accent}" opacity=".92"/><rect x="128" y="120" width="44" height="30" rx="6" fill="${accent}"/><path d="M125 190h50" stroke="#fff" stroke-width="8" stroke-linecap="round" opacity=".7"/>`;
  else art = `<circle cx="150" cy="200" r="62" fill="${soft}"/><path d="M115 200c20-45 50-45 70 0-20 45-50 45-70 0z" fill="${accent}"/><circle cx="150" cy="200" r="14" fill="#fff"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="460" viewBox="0 0 300 230"><rect width="300" height="230" fill="${bg}"/><rect x="12" y="12" width="276" height="206" fill="none" stroke="#C6BEAD" stroke-width="1"/><circle cx="150" cy="200" r="85" fill="#FFFDF8" opacity=".55"/>${art}<text x="150" y="213" text-anchor="middle" font-family="Georgia,serif" font-size="13" font-weight="700" fill="#1C1B18">${esc(words.slice(0, 24))}</text><text x="150" y="224" text-anchor="middle" font-family="ui-monospace,monospace" font-size="7.5" letter-spacing="2" fill="#838075">MADE IN NEPAL</text></svg>`;
}

function storefrontHtml(shop, products, categories, opts = {}) {
  const cfg = {
    shop: {
      id: shop.id, name: shop.name, slug: shop.slug, tagline: shop.tagline, description: shop.description,
      logo_url: shop.logo_url, primary_color: shop.primary_color, secondary_color: shop.secondary_color,
      font_family: shop.font_family, announcement: shop.announcement, currency: shop.currency || 'NPR',
      vat_enabled: shop.vat_enabled, vat_rate: shop.vat_rate, cod_advance: shop.cod_advance,
      free_shipping_threshold: shop.free_shipping_threshold, phone: shop.phone, address: shop.address,
      manual_qr_url: shop.manual_qr_url, manual_qr_name: shop.manual_qr_name, pan_number: shop.pan_number
    },
    products, categories, defaultLang: shop.default_lang || 'en'
  };
  const tpl = resolveStorefrontTemplate(shop, opts);
  const heroVariant = tpl.hero || 'editorial';
  const gridVariant = tpl.grid || 'standard';
  const heroOn = shop.sections.hero !== false;
  const trustOn = shop.sections.trustBadges !== false;
  const aboutOn = shop.sections.about !== false;
  const testOn = shop.sections.testimonials !== false;
  const injectedCss = (tpl.customCss || shop.theme_css || '');
  const injectedHtml = (tpl.customHtml || '');

  const customFont = shop.font_family && shop.font_family !== 'Geist' ? `'${esc(shop.font_family)}',` : '';
  const showHeroArt = ['editorial', 'split', 'playful', 'dark', 'lookbook'].includes(heroVariant);
  return `${baseHead(shop.name + ' — Online Store', `<style>
    :root{--brand:${esc(shop.primary_color || tpl.colors.primary)};--brand2:${esc(shop.secondary_color || tpl.colors.secondary)}}
    body{font-family:${customFont}var(--font-body)}
    ${injectedCss}
  </style>`)}
<body class="sf-body" data-tpl="${esc(tpl.custom ? 'custom' : tpl.id)}" data-hero="${esc(heroVariant)}" data-grid="${esc(gridVariant)}">
${opts.previewBar || ''}
<div id="sf-announce" class="sf-announce">${esc(shop.announcement || '')}</div>
<header class="sf-header">
  <a class="sf-logo" href="/s/${esc(shop.slug)}">
    ${shop.logo_url ? `<img src="${esc(shop.logo_url)}" alt="">` : `<span class="sf-logo-mark" style="background:var(--brand)">${esc(shop.name[0] || 'S')}</span>`}
    <span><b>${esc(shop.name)}</b><small data-i18n="verifiedStore">Verified Nepal Store</small></span>
  </a>
  <div class="sf-search-wrap"><input id="sf-search" class="input" data-i18n-ph="searchPh" placeholder="Search products…" oninput="SfApp.filter()"></div>
  <div class="sf-header-actions">
    <button class="btn btn-outline btn-sm" id="sf-lang-btn" onclick="SfApp.toggleLang()">नेपाली</button>
    <a class="btn btn-ghost btn-sm" href="/track" target="_blank" data-i18n="track">Track Order</a>
    <button class="btn btn-primary btn-sm sf-cart-btn" onclick="SfApp.openCart()"><span data-i18n="cart">Cart</span> <span id="sf-cart-count" class="sf-count">0</span></button>
  </div>
</header>

<main id="sf-main">
  ${heroOn ? `<section class="sf-hero">
    <div class="sf-hero-inner">
      <div>
        <span class="stamp">MADE IN NEPAL · ${esc((shop.district || 'NEPAL').toUpperCase())}</span>
        <h1 data-i18n-hero="title">${esc(shop.tagline || shop.name)}</h1>
        <p data-i18n-hero="desc">${esc(shop.description || '')}</p>
        <div class="sf-hero-actions" style="display:flex;gap:10px;flex-wrap:wrap;margin-top:26px">
          <button class="btn btn-primary btn-lg" style="background:var(--brand);border-color:var(--brand)" onclick="document.getElementById('catalog').scrollIntoView({behavior:'smooth'})" data-i18n="shopNow">Shop the Collection →</button>
          <button class="btn btn-outline btn-lg" onclick="SfApp.shareStore()" data-i18n="shareStore">Share Store</button>
        </div>
      </div>
      ${showHeroArt ? (shop.banner_url ? `<img class="sf-hero-img" src="${esc(shop.banner_url)}" alt="Banner">` : `<div class="sf-hero-art" style="background:var(--surface-2);border:1px solid var(--rule)">
        <div class="sf-hero-card" style="background:var(--surface)"><div class="eyebrow">NATIONWIDE DISPATCH</div><div style="font-family:var(--font-display);font-size:36px;font-weight:600;margin-top:8px;line-height:1.1">77 Districts</div><div class="mono" style="font-size:11px;color:var(--ink-3);letter-spacing:.06em;margin-top:12px;padding-top:10px;border-top:1px solid var(--rule)">eSEWA · KHALTI · FONEPAY · COD</div></div>
      </div>`) : ''}
    </div>
  </section>` : ''}

  ${trustOn ? `<div class="sf-trust container">
    <div><svg class="ico" style="margin:0 auto 7px;display:block;color:var(--brand)"><use href="/icons.svg#i-shield"/></svg><span data-i18n="trust1">COD Fraud Protected</span></div>
    <div><svg class="ico" style="margin:0 auto 7px;display:block;color:var(--brand)"><use href="/icons.svg#i-card"/></svg><span data-i18n="trust2">eSewa, Khalti & FonePay</span></div>
    <div><svg class="ico" style="margin:0 auto 7px;display:block;color:var(--brand)"><use href="/icons.svg#i-box"/></svg><span data-i18n="trust3">Nationwide Courier Delivery</span></div>
    <div><svg class="ico" style="margin:0 auto 7px;display:block;color:var(--brand)"><use href="/icons.svg#i-receipt"/></svg><span data-i18n="trust4">VAT Bill with B.S. Date</span></div>
  </div>` : ''}

  ${injectedHtml ? `<div class="sf-custom-block container">${injectedHtml}</div>` : ''}

  <section id="catalog" class="container" style="padding-top:36px;padding-bottom:44px">
    <div style="display:flex;justify-content:space-between;align-items:flex-end;flex-wrap:wrap;gap:12px;margin-bottom:16px;padding-bottom:12px;border-bottom:1px solid var(--rule)">
      <div><div class="eyebrow">01 / CATALOGUE</div><h2 style="margin:4px 0 0;font-size:26px" data-i18n="catalogTitle">Explore Products</h2></div>
      <label style="display:inline-flex;align-items:center;gap:8px;font-family:var(--font-mono);font-size:10.5px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;cursor:pointer;background:var(--surface);border:1px solid var(--rule-strong);border-radius:4px;padding:8px 12px;color:var(--ink-2)">
        <input type="checkbox" id="sf-wholesale" onchange="SfApp.setWholesale(this.checked)"> <span data-i18n="wholesaleMode">Wholesale / B2B Mode</span>
      </label>
    </div>
    <div class="sf-cats" id="sf-cats"></div>
    <div id="sf-grid" class="sf-grid"></div>
    <p id="sf-empty" style="display:none;color:var(--ink-3);padding:40px 0;text-align:center">No matching products found.</p>
  </section>

  ${aboutOn ? `<section class="sf-band"><div class="container" style="max-width:800px;text-align:center">
    <h3 style="margin-top:0">About ${esc(shop.name)}</h3>
    <p class="muted">${esc(shop.description || 'Proudly serving customers across Nepal with authentic local products and fast doorstep delivery.')}</p>
    ${shop.pan_number ? `<p class="small muted">PAN: ${esc(shop.pan_number)} ${shop.vat_enabled ? '• VAT Registered' : ''}</p>` : ''}
  </div></section>` : ''}

  ${testOn ? `<section class="container" style="padding:32px 16px 56px">
    <h3 style="text-align:center;margin-bottom:20px" data-i18n="happyCustomers">What customers say</h3>
    <div class="grid-3">
      <div class="card card-ruled"><div style="color:var(--brass);letter-spacing:.18em">★★★★★</div><p>"Fast delivery to my district and original quality. Paid via eSewa — super smooth!"</p><small class="muted mono">— Prerana, Kathmandu</small></div>
      <div class="card card-ruled"><div style="color:var(--brass);letter-spacing:.18em">★★★★★</div><p>"Gift packaging was clean and arrived before Teej. Recommended!"</p><small class="muted mono">— Bibek, Pokhara</small></div>
      <div class="card card-ruled"><div style="color:var(--brass);letter-spacing:.18em">★★★★★</div><p>"Invoice came with PAN and Nepali date — very professional for office billing."</p><small class="muted mono">— Sunita, Biratnagar</small></div>
    </div>
  </section>` : ''}
</main>

<footer class="sf-footer">
  <div class="container" style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:16px;align-items:center">
    <div><b>${esc(shop.name)}</b><div class="small muted">${esc(shop.address || '')} ${shop.phone ? '• ' + esc(shop.phone) : ''}</div></div>
    <div class="small muted">Powered by <a href="/" target="_blank"><b>SHREEM</b></a> • <a href="/track">Track your order</a></div>
  </div>
</footer>

<div id="sf-drawer-backdrop" class="drawer-backdrop" onclick="SfApp.closeCart()"></div>
<aside id="sf-drawer" class="drawer"></aside>
<div id="sf-modal-backdrop" class="modal-backdrop" onclick="SfApp.closeModal(event)"></div>
<div id="sf-modal" class="modal"></div>
<div id="toast" class="toast"></div>

<script id="sf-data" type="application/json">${jsonForScript(cfg)}</script>
<script src="/storefront.js"></script>
</body></html>`;
}

function invoicePageHtml(shop, order, items) {
  const bs = toBS(order.created_at || new Date());
  const isPaid = order.payment_status === 'paid';
  const subtotal = Number(order.subtotal || 0);
  const discount = Number(order.discount || 0);
  const shipping = Number(order.shipping_charge || 0);
  const tax = Number(order.tax || 0);
  const total = Number(order.total || 0);
  const rows = items.map((it, i) => `<tr><td>${i + 1}</td><td><b>${esc(it.title)}</b>${it.variant ? '<br><small>' + esc(it.variant) + '</small>' : ''}</td><td style="text-align:right">${it.qty}</td><td style="text-align:right">Rs ${Number(it.price).toLocaleString()}</td><td style="text-align:right">Rs ${Number(it.total).toLocaleString()}</td></tr>`).join('');
  const npAmount = (function toWordsNepali(n) {
    const words = ['Zero','One','Two','Three','Four','Five','Six','Seven','Eight','Nine','Ten','Eleven','Twelve','Thirteen','Fourteen','Fifteen','Sixteen','Seventeen','Eighteen','Nineteen'];
    const tens = ['','','Twenty','Thirty','Forty','Fifty','Sixty','Seventy','Eighty','Ninety'];
    const two = x => x < 20 ? words[x] : tens[Math.floor(x / 10)] + (x % 10 ? ' ' + words[x % 10] : '');
    const under1000 = x => (x >= 100 ? words[Math.floor(x / 100)] + ' Hundred ' : '') + (x % 100 ? two(x % 100) : '');
    let r = Math.round(n);
    if (!r) return 'Zero Rupees Only';
    let parts = [];
    const crore = Math.floor(r / 10000000); r %= 10000000;
    const lakh = Math.floor(r / 100000); r %= 100000;
    const thousand = Math.floor(r / 1000); r %= 1000;
    if (crore) parts.push(under1000(crore) + ' Crore');
    if (lakh) parts.push(two(lakh) + ' Lakh');
    if (thousand) parts.push(two(thousand) + ' Thousand');
    if (r) parts.push(under1000(r));
    return parts.join(' ') + ' Rupees Only';
  })(total);

  return `${baseHead('Invoice ' + order.invoice_number, `<style>
    body{background:var(--canvas);color:var(--ink)}
    .sheet{background:var(--surface);max-width:820px;margin:28px auto;padding:44px;border:1px solid var(--rule);border-radius:4px}
    .inv-table{width:100%;border-collapse:collapse;margin-top:22px;font-size:13px}
    .inv-table th{background:var(--surface-2);text-align:left;padding:10px;border-bottom:2px solid var(--ink);font-family:var(--font-mono);font-size:10px;letter-spacing:.1em;text-transform:uppercase;color:var(--ink-2)}
    .inv-table td{padding:11px 10px;border-bottom:1px solid var(--rule-soft)}
    @media print{body{background:#fff}.no-print{display:none!important}.sheet{border:0;margin:0;padding:10px}}
  </style>`)}
<body>
<div class="no-print" style="max-width:820px;margin:18px auto 0;display:flex;justify-content:space-between;padding:0 12px">
  <button class="btn btn-outline" onclick="history.back()">← Back</button>
  <div style="display:flex;gap:8px">
    <button class="btn btn-outline" onclick="window.print()">Print / Save as PDF</button>
    <button class="btn btn-primary" onclick="window.print()">Download Invoice</button>
  </div>
</div>
<div class="sheet">
  <div style="display:flex;justify-content:space-between;gap:20px;border-bottom:2px solid var(--ink);padding-bottom:20px">
    <div>
      <div class="eyebrow">TAX INVOICE · NEPAL</div>
      <h1 style="margin:8px 0 0;font-size:28px;color:${esc(shop.primary_color || '#C94F7C')}">${esc(shop.name)}</h1>
      <div style="font-size:12px;color:var(--ink-2);margin-top:6px">${esc(shop.address || '')}, ${esc(shop.district || '')}, Nepal</div>
      <div style="font-size:12px;color:var(--ink-2)">Phone: ${esc(shop.phone || '-')} • Email: ${esc(shop.contact_email || '-')}</div>
      ${shop.pan_number ? `<div class="mono" style="font-size:11.5px;font-weight:600;margin-top:4px">PAN: ${esc(shop.pan_number)}</div>` : ''}
    </div>
    <div style="text-align:right">
      <div style="font-family:var(--font-mono);font-size:10px;letter-spacing:.14em;color:var(--ink-3)">INVOICE NO.</div>
      <div class="mono" style="font-size:16px;margin-top:4px"><b>${esc(order.invoice_number)}</b></div>
      <div style="font-size:12px;margin-top:10px"><b>Date (B.S.):</b> ${esc(bs.label)} (${esc(bs.labelNp)})</div>
      <div style="font-size:12px"><b>Date (A.D.):</b> ${esc(new Date(order.created_at).toISOString().slice(0, 10))}</div>
    </div>
  </div>

  <div style="display:flex;justify-content:space-between;margin-top:20px;gap:20px;font-size:13px">
    <div>
      <div class="muted" style="font-size:11px;text-transform:uppercase;letter-spacing:.05em">Bill To / Delivery</div>
      <div style="font-size:15px;font-weight:700;margin-top:4px">${esc(order.shipping_name)}</div>
      <div>Phone: ${esc(order.shipping_phone)}</div>
      <div>${esc(order.shipping_address || '')}, ${esc(order.shipping_district)}</div>
      ${order.customer_pan ? `<div>PAN: ${esc(order.customer_pan)}</div>` : ''}
    </div>
    <div style="text-align:right">
      <div><b>Order:</b> ${esc(order.order_number)}</div>
      <div><b>Payment Method:</b> ${esc(String(order.payment_method).toUpperCase())}</div>
      <div><b>Channel:</b> ${esc(order.channel)}</div>
      <div style="margin-top:6px"><span class="badge ${isPaid ? 'badge-green' : 'badge-amber'}">${isPaid ? 'PAID' : esc(String(order.payment_status).toUpperCase())}</span></div>
    </div>
  </div>

  <table class="inv-table">
    <thead><tr><th>#</th><th>Item Description</th><th style="text-align:right">Qty</th><th style="text-align:right">Rate</th><th style="text-align:right">Amount</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>

  <div style="display:flex;justify-content:flex-end;margin-top:16px">
    <div style="width:280px;font-size:13px">
      <div style="display:flex;justify-content:space-between;padding:4px 0"><span>Subtotal</span><b>Rs ${subtotal.toLocaleString()}</b></div>
      ${discount ? `<div style="display:flex;justify-content:space-between;padding:4px 0;color:var(--sage)"><span>Discount ${order.coupon_code ? '(' + esc(order.coupon_code) + ')' : ''}</span><b>- Rs ${discount.toLocaleString()}</b></div>` : ''}
      <div style="display:flex;justify-content:space-between;padding:4px 0"><span>Delivery Charge</span><b>Rs ${shipping.toLocaleString()}</b></div>
      <div style="display:flex;justify-content:space-between;padding:4px 0"><span>VAT (${shop.vat_rate || 13}%) ${tax === 0 ? '<small>(inclusive)</small>' : ''}</span><b>Rs ${tax.toLocaleString()}</b></div>
      <div style="display:flex;justify-content:space-between;padding:10px 0;border-top:2px solid var(--ink);font-size:16px;margin-top:6px"><span>Grand Total</span><b>Rs ${total.toLocaleString()}</b></div>
      <div style="display:flex;justify-content:space-between;padding:4px 0"><span>Amount Paid</span><b style="color:var(--sage)">Rs ${Number(order.amount_paid).toLocaleString()}</b></div>
      ${Number(order.due_amount) > 0 ? `<div style="display:flex;justify-content:space-between;padding:4px 0;color:var(--oxblood)"><span>Balance Due ${order.payment_method === 'cod' ? '(Pay on Delivery)' : ''}</span><b>Rs ${Number(order.due_amount).toLocaleString()}</b></div>` : ''}
    </div>
  </div>

  <div class="small" style="margin-top:14px;color:var(--ink-2)"><i>In words: ${esc(npAmount)}</i></div>
  <div style="display:flex;justify-content:space-between;margin-top:56px;font-size:12px;color:var(--ink-2)">
    <div>${order.notes ? 'Remarks: ' + esc(order.notes) : 'Thank you for shopping local in Nepal!'}</div>
    <div style="text-align:center">For ${esc(shop.name)}<br><br><br><span style="border-top:1px solid var(--rule-strong);padding-top:4px;font-family:var(--font-mono);font-size:10px;letter-spacing:.08em;text-transform:uppercase">Authorized Signature</span></div>
  </div>
</div>
</body></html>`;
}

function shippingLabelHtml(shop, order) {
  return `${baseHead('Shipping Label ' + order.order_number, `<style>
    body{background:var(--canvas);font-family:var(--font-mono),monospace}
    .label{width:380px;background:var(--surface);margin:24px auto;padding:20px;border:1.5px solid var(--ink)}
    @media print{body{background:#fff}.no-print{display:none}.label{margin:0;border:1px solid #000}}
  </style>`)}
<body>
<div class="no-print" style="text-align:center;margin-top:12px"><button class="btn btn-outline" onclick="window.print()">Print 4×6 Shipping Label</button></div>
<div class="label">
  <div style="display:flex;justify-content:space-between;border-bottom:2px solid #000;padding-bottom:8px">
    <b style="font-size:20px">${esc(String(order.courier || 'PATHAO').toUpperCase())}</b>
    <span style="font-weight:700">${order.payment_method === 'cod' ? 'COD' : 'PREPAID'}</span>
  </div>
  <div style="font-size:18px;font-weight:800;padding:10px 0;border-bottom:1px dashed #000">${esc(order.tracking_id || order.order_number)}</div>
  <div style="padding:12px 0;border-bottom:1px dashed #000;font-size:13px;line-height:1.5">
    <small>SHIP TO:</small><br>
    <b style="font-size:17px">${esc(order.shipping_name)}</b><br>
    <b>Tel: ${esc(order.shipping_phone)}</b><br>
    ${esc(order.shipping_address)}, <b>${esc(order.shipping_district)}</b>
  </div>
  <div style="padding:10px 0;font-size:12px;border-bottom:1px dashed #000">
    <small>FROM (SENDER):</small><br>
    ${esc(shop.name)} • ${esc(shop.phone || '')}<br>${esc(shop.address || '')}, ${esc(shop.district || '')}
  </div>
  <div style="display:flex;justify-content:space-between;padding-top:10px;align-items:center">
    <div><small>COD COLLECT AMOUNT</small><br><b style="font-size:24px">Rs ${order.payment_method === 'cod' ? Number(order.due_amount || (order.total - order.amount_paid)).toLocaleString() : '0'}</b></div>
    <div style="text-align:right;font-size:11px"><b>${esc(order.order_number)}</b><br>B.S. ${esc(order.bs_iso)}</div>
  </div>
  <svg width="100%" height="44" style="margin-top:12px">${Array.from({ length: 54 }, (_, i) => `<rect x="${i * 7}" y="0" width="${(i * 7) % 3 === 0 ? 4 : 2}" height="44" fill="#000"/>`).join('')}</svg>
</div>
</body></html>`;
}

function miniPreview(t) {
  const s = t.swatch;
  const dark = ['nocturne', 'velocity'].includes(t.id);
  const display = t.font === 'Fraunces' || t.font === 'Georgia' ? 'var(--font-display)' : 'var(--font-body)';
  const btnColor = dark ? '#141413' : '#FFFDF8';
  return `<div class="ts-mini" data-hero="${esc(t.hero)}" data-grid="${esc(t.grid)}" style="background:${s.canvas};color:${s.ink}">
    <div class="ts-mini-top" style="border-color:${s.rule};color:${s.ink}">
      <b style="letter-spacing:.14em">${esc(t.name.split(' ')[0].toUpperCase())}</b><span style="margin-left:auto">SEARCH · CART</span>
    </div>
    <div class="ts-mini-body">
      <div>
        <div style="font-family:var(--font-mono);font-size:7px;letter-spacing:.14em;color:${s.accent}">MADE IN NEPAL</div>
        <h3 style="font-family:${display};font-weight:${t.hero === 'dark' ? 700 : 500}">${esc(t.tagline.split(',')[0])}</h3>
        <div style="display:inline-block;margin-top:8px;padding:5px 9px;background:${s.accent};color:${btnColor};font-family:var(--font-mono);font-size:7px;letter-spacing:.06em">SHOP NOW →</div>
      </div>
      <div class="ts-mini-tiles">${[1, 2, 3, 4].map(i => `<div class="ts-mini-tile" style="border-color:${s.rule};color:${s.ink};background:${s.surface};flex-direction:column;align-items:stretch;justify-content:flex-end;gap:3px"><svg width="100%" height="28" viewBox="0 0 40 28" style="opacity:.55"><rect x="11" y="5" width="18" height="20" fill="${s.accent}" opacity="${i % 2 ? '.85' : '.35'}"/><circle cx="20" cy="10" r="4" fill="${s.accent}"/></svg><span style="opacity:.65">Rs ${(i * 1250).toLocaleString()}</span></div>`).join('')}</div>
    </div>
  </div>`;
}

function templatesGalleryHtml(templates, activeTemplateId = '') {
  const cats = [...new Set(templates.map(t => t.category))];
  return `${baseHead('Theme Store — SHREEM', `<style>body{margin:0}</style>`)}
<body class="ts-page">
<div class="ts-nav">
  <a class="brand" href="/" style="display:flex;align-items:center;gap:9px;font-family:var(--font-display);font-size:17px;font-weight:600;color:var(--canvas)"><img src="/shreem-mark.svg" alt="" style="width:26px;height:26px"> SHREEM <span style="font-family:var(--font-mono);font-size:9px;letter-spacing:.12em;color:var(--brass);border:1px solid var(--brass);padding:2px 6px;border-radius:3px">THEME STORE</span></a>
  <div style="display:flex;gap:14px;align-items:center;font-family:var(--font-mono);font-size:10.5px;letter-spacing:.08em;text-transform:uppercase">
    <a href="/">Marketing ↗</a><a href="/dashboard">My Dashboard ↗</a><a href="/s/himalayan">Demo Store ↗</a>
  </div>
</div>

<section class="ts-hero">
  <span class="stamp">SHREEM.SHOP · STOREFRONT THEMES</span>
  <h1>A storefront that looks like your shop,<br>not a template.</h1>
  <p>Every theme is a complete, working storefront — not a design file. Preview any layout live with real products, then launch it in one click. Change colours, sections and copy any time without touching code.</p>
</section>

<div class="ts-includes">
  <div><b>00 / Commission</b>Keep every rupee of every sale, forever.</div>
  <div><b>01 / Nepal Stack</b>eSewa, Khalti, FonePay, COD + Pathao, NCM, Upaya.</div>
  <div><b>02 / Built In</b>B.S. VAT invoices, wholesale mode, 77-district delivery &amp; offline POS.</div>
</div>

<div class="ts-filters">
  <div class="ts-filter-group" id="ts-tier-filters">
    <button class="ts-filter active" data-tier="all">All themes</button>
    <button class="ts-filter" data-tier="free">Free</button>
    <button class="ts-filter" data-tier="premium">Premium</button>
  </div>
  <div class="ts-filter-group" id="ts-cat-filters">
    <button class="ts-filter active" data-cat="all">All styles</button>
    ${cats.map(c => `<button class="ts-filter" data-cat="${esc(c)}">${esc(c)}</button>`).join('')}
  </div>
</div>

<div class="ts-grid" id="ts-grid">
  ${templates.map(t => `<article class="ts-card" data-tier="${esc(t.tier)}" data-cat="${esc(t.category)}">
    ${miniPreview(t)}
    <div class="ts-card-body">
      <div class="ts-card-head">
        <div>
          <span class="stamp" style="border-color:${t.tier === 'premium' ? 'var(--brass)' : 'var(--rule-strong)'};color:${t.tier === 'premium' ? 'var(--brass)' : 'var(--ink-3)'}">${esc(t.badge || (t.tier === 'free' ? 'FREE FOREVER' : 'PREMIUM'))}</span>
          <h2>${esc(t.name)} ${activeTemplateId === t.id ? '<span class="stamp" style="border-color:var(--sage);color:var(--sage);vertical-align:middle">ACTIVE</span>' : ''}</h2>
          <div class="mono" style="font-size:10px;color:var(--ink-3);letter-spacing:.08em;text-transform:uppercase">${esc(t.category)} · Best for ${esc(t.bestFor)}</div>
        </div>
        <div class="ts-price">${t.tier === 'premium' ? `Rs ${Number(t.price).toLocaleString()}/yr` : 'Free'}${t.compareAt ? `<s>Rs ${Number(t.compareAt).toLocaleString()}</s>` : ''}</div>
      </div>
      <p class="ts-card-desc">${esc(t.tagline)} ${esc(t.description)}</p>
      <div class="ts-features">${t.features.map(f => `<span>${esc(f)}</span>`).join('')}</div>
      <div class="ts-actions">
        <a class="btn btn-primary btn-sm" href="${themePreviewHref(t)}" ${t.custom ? 'target="_blank"' : ''}>Start with this design →</a>
        <a class="btn btn-outline btn-sm" href="${themePreviewHref(t)}" target="_blank">Live Preview ↗</a>
      </div>
    </div>
  </article>`).join('')}
</div>

<footer class="sf-footer" style="padding:26px 0;text-align:center;font-family:var(--font-mono);font-size:10.5px;letter-spacing:.1em">
  <a href="/" style="color:var(--brass);text-decoration:none">SHREEM.SHOP</a> · Storefront Theme Store · Made in Nepal
</footer>
<script>
(function(){
  let tier='all', cat='all';
  function apply(){
    document.querySelectorAll('#ts-grid .ts-card').forEach(c=>{
      c.style.display=(tier==='all'||c.dataset.tier===tier)&&(cat==='all'||c.dataset.cat===cat)?'':'none';
    });
  }
  document.querySelectorAll('#ts-tier-filters .ts-filter').forEach(b=>b.onclick=()=>{
    tier=b.dataset.tier; document.querySelectorAll('#ts-tier-filters .ts-filter').forEach(x=>x.classList.toggle('active',x===b)); apply();
  });
  document.querySelectorAll('#ts-cat-filters .ts-filter').forEach(b=>b.onclick=()=>{
    cat=b.dataset.cat; document.querySelectorAll('#ts-cat-filters .ts-filter').forEach(x=>x.classList.toggle('active',x===b)); apply();
  });
})();
</script>
</body></html>`;
}

function templateDetailHtml(t, { entitled, active, user, shop, license }) {
  return `${baseHead(t.name + ' — SHREEM Theme', `<style>body{margin:0}</style>`)}
<body class="ts-page">
${templatePreviewBarHtml(t)}
<div style="max-width:1240px;margin:0 auto;padding:34px 24px 70px">
  <a href="/templates" class="mono small muted" style="text-decoration:none">← ALL THEMES</a>
  <div style="display:grid;grid-template-columns:1.25fr .75fr;gap:32px;margin-top:18px;align-items:start">
    <div>
      <span class="stamp">${esc(t.badge || (t.tier === 'free' ? 'FREE FOREVER' : 'PREMIUM'))}</span>
      <h1 style="font-family:var(--font-display);font-size:clamp(32px,4vw,50px);letter-spacing:-.03em;margin:12px 0 8px">${esc(t.name)}</h1>
      <p style="color:var(--ink-2);font-size:15px;line-height:1.7;max-width:660px">${esc(t.description)}</p>
      <div class="ts-card" style="margin-top:24px">${miniPreview(t)}</div>
    </div>
    <div class="card form-stack">
      <div><div class="eyebrow">THEME LICENSE</div><div style="font-family:var(--font-display);font-size:28px;margin-top:6px">${t.tier === 'premium' ? `Rs ${Number(t.price).toLocaleString()}<span style="font-size:13px;font-family:var(--font-mono);color:var(--ink-3)"> / year</span>` : 'Free forever'}</div>${t.compareAt ? `<div class="small muted">Regular Rs ${Number(t.compareAt).toLocaleString()} · Launch offer applied</div>` : ''}</div>
      <div class="ts-features">${t.features.map(f => `<span>${esc(f)}</span>`).join('')}</div>
      <div class="kv-row"><span>Layout</span><b>${esc(t.hero)} / ${esc(t.grid)}</b></div>
      <div class="kv-row"><span>Type</span><b>${esc(t.font)}</b></div>
      <div class="kv-row"><span>Best for</span><b>${esc(t.bestFor)}</b></div>
      ${active ? `<div class="notice notice-ok small">This theme is currently live on your store.</div>` : ''}
      ${!user ? `<a class="btn btn-primary btn-lg" href="/login?next=${encodeURIComponent('/templates/' + t.id + '?intent=start')}">Log in to use this theme →</a>` :
        entitled ? `<button class="btn btn-primary btn-lg" onclick="TplDetail.apply()">${active ? 'Re-apply Theme' : 'Apply to My Store →'}</button>` :
        `<div class="notice small">Premium themes are included in Growth &amp; Enterprise plans, or buy a 1-year license for this theme.</div>
         <button class="btn btn-primary" onclick="TplDetail.buy()">Buy 1-Year License · Rs ${Number(t.price).toLocaleString()}</button>
         <a class="btn btn-outline" href="/dashboard#billing">View Plans ↗</a>`}
      <a class="btn btn-outline" href="${themePreviewHref(t)}" target="_blank">Open Full Live Preview ↗</a>
      <div id="tpl-msg" class="small"></div>
    </div>
  </div>
</div>
<script id="tpl-data" type="application/json">${jsonForScript({ id: t.id, price: t.price, entitled, active })}</script>
<script>
const TplDetail = {
  data: JSON.parse(document.getElementById('tpl-data').textContent),
  async call(url, body){
    const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body||{})});
    const d=await r.json().catch(()=>({}));
    if(!r.ok) throw new Error(d.error||'Request failed');
    return d;
  },
  async apply(){ try{ await this.call('/api/templates/'+this.data.id+'/apply'); location.href='/dashboard#storefront'; }catch(e){ document.getElementById('tpl-msg').textContent=e.message; } },
  async buy(){ try{ await this.call('/api/templates/'+this.data.id+'/apply',{purchase:true}); location.href='/dashboard#storefront'; }catch(e){ document.getElementById('tpl-msg').textContent=e.message; } }
};
</script>
</body></html>`;
}

function templatePreviewBarHtml(t) {
  const apply = t.custom
    ? `<button class="brace" onclick="fetch('/api/themes/custom/${t.customThemeId}/apply',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'}).then(r=>r.json()).then(d=>{if(d.ok)location.href='/dashboard#storefront';else alert(d.error||'Please log in first')})">Use This Theme →</button>`
    : `<a href="/templates/${esc(t.id)}?intent=start" class="brace">Use This Theme →</a>`;
  return `<div class="ts-preview-bar">
    <div><span>LIVE PREVIEW</span> · ${esc(t.name.toUpperCase())} · Real demo products, cart &amp; checkout work</div>
    <div style="display:flex;gap:8px;align-items:center">
      ${apply}
      <a href="/templates" style="color:var(--canvas);text-decoration:none">← Theme Store</a>
    </div>
  </div>`;
}

module.exports = { esc, jsonForScript, baseHead, brandArtSvg, storefrontHtml, invoicePageHtml, shippingLabelHtml, miniPreview, templatesGalleryHtml, templateDetailHtml, templatePreviewBarHtml };
