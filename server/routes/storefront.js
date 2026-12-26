const crypto = require('crypto');
const QRCode = require('qrcode');
const { get, all, run, insert, update, now } = require('../db');
const { storefrontHtml, invoicePageHtml, shippingLabelHtml, esc, jsonForScript, baseHead, brandArtSvg } = require('../views');
const { createOrder, quoteTotals } = require('../order-engine');
const { round2, parseJson, notify, serializeOrder } = require('../util');
const { requireShop, userShops } = require('../auth');
const { toBS, toDevanagari, normalizePhone } = require('../lib/nepali');

function shopForHost(hostname) {
  const host = String(hostname || '').toLowerCase().split(':')[0];
  if (!host || host === 'localhost' || host === '127.0.0.1') return null;
  const d = get('SELECT * FROM domains WHERE domain = ? AND status = ?', host, 'active');
  if (!d) return null;
  return get('SELECT * FROM shops WHERE id = ? AND status = ?', d.shop_id, 'active');
}

function publicShopFields(s) {
  return {
    id: s.id, name: s.name, slug: s.slug, tagline: s.tagline, description: s.description,
    logo_url: s.logo_url, banner_url: s.banner_url, primary_color: s.primary_color, secondary_color: s.secondary_color,
    font_family: s.font_family, theme_id: s.theme_id, announcement: s.announcement, currency: s.currency,
    vat_enabled: s.vat_enabled, vat_rate: s.vat_rate, cod_advance: s.cod_advance, pan_number: s.pan_number,
    free_shipping_threshold: s.free_shipping_threshold, phone: s.phone, address: s.address, district: s.district,
    manual_qr_url: s.manual_qr_url, manual_qr_name: s.manual_qr_name, default_lang: s.default_lang, sections: parseJson(s.sections_json, {})
  };
}

function storeProducts(shopId) {
  return all("SELECT p.*, c.name AS category_name FROM products p LEFT JOIN categories c ON c.id = p.category_id WHERE p.shop_id = ? AND p.status = 'active' ORDER BY p.featured DESC, p.id DESC", shopId)
    .map(p => ({
      id: p.id, title: p.title, slug: p.slug, description: p.description, description_np: p.description_np,
      price: p.price, compare_price: p.compare_price, wholesale_price: p.wholesale_price, wholesale_min_qty: p.wholesale_min_qty,
      stock: p.stock, track_stock: p.track_stock, images: parseJson(p.images_json, []), variants: parseJson(p.variants_json, []),
      category_id: p.category_id, category_name: p.category_name || '', tags: p.tags
    }));
}

function computeInvoiceKey(id) {
  return crypto.createHmac('sha256', process.env.INVOICE_SECRET || 'inv-secret-v1').update('invoice:' + id).digest('hex').slice(0, 16);
}

function registerStorefrontRoutes(app) {
  app.get('/product-art/:file', (req, res) => {
    res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(brandArtSvg(String(req.params.file || 'product').slice(0, 80)));
  });

  // Storefront HTML
  app.get('/s/:slug', (req, res) => {
    const shop = get('SELECT * FROM shops WHERE slug = ?', String(req.params.slug).toLowerCase());
    if (!shop) return res.status(404).send(baseHead('Store not found') + `<body class="center-page"><div class="card" style="max-width:460px;text-align:center"><h2>Store not found</h2><p class="muted">No store exists at this address.</p><a class="btn btn-primary" href="/">Go Home</a></div></body>`);
    if (shop.status !== 'active') return res.status(503).send(baseHead(shop.name + ' — Paused') + `<body class="center-page"><div class="card" style="max-width:480px;text-align:center"><div style="font-size:40px;margin-bottom:10px">⏸️</div><h2>${esc(shop.name)} is temporarily unavailable</h2><p class="muted">This store has been paused or suspended. New orders are disabled right now. Please check back later.</p></div></body>`);
    const cats = all('SELECT * FROM categories WHERE shop_id = ? ORDER BY name', shop.id);
    res.send(storefrontHtml({ ...shop, sections: parseJson(shop.sections_json, {}) }, storeProducts(shop.id), cats));
  });

  app.get('/api/public/storefront/:slug', (req, res) => {
    const shop = get('SELECT * FROM shops WHERE slug = ?', String(req.params.slug).toLowerCase());
    if (!shop) return res.status(404).json({ error: 'Store not found' });
    res.json({
      shop: publicShopFields(shop), products: storeProducts(shop.id),
      categories: all('SELECT * FROM categories WHERE shop_id = ? ORDER BY name', shop.id)
    });
  });

  // QR generation for manual payment
  app.get('/api/public/qr-code', async (req, res) => {
    const text = String(req.query.text || 'FONEPAY-TEST-PAYMENT').slice(0, 300);
    const dataUrl = await QRCode.toDataURL(text, { margin: 1, width: 280, color: { dark: 'var(--ink)', light: '#ffffff' } });
    res.json({ dataUrl });
  });

  // Coupon preview
  app.post('/api/public/coupon', (req, res) => {
    const { slug, code, subtotal } = req.body || {};
    const shop = get('SELECT * FROM shops WHERE slug = ?', String(slug || '').toLowerCase());
    if (!shop) return res.status(404).json({ error: 'Store not found' });
    const c = get('SELECT * FROM coupons WHERE shop_id = ? AND code = ? AND active = 1', shop.id, String(code || '').trim().toUpperCase());
    if (!c) return res.status(400).json({ error: 'Invalid or inactive coupon code' });
    const sub = Number(subtotal || 0);
    if (c.expires_at && c.expires_at < now().slice(0, 10)) return res.status(400).json({ error: 'Coupon expired' });
    if (c.max_uses > 0 && c.used_count >= c.max_uses) return res.status(400).json({ error: 'Coupon fully used' });
    if (sub < c.min_order) return res.status(400).json({ error: `Minimum order Rs ${c.min_order} needed for this coupon` });
    const discount = c.type === 'percent' ? round2(sub * c.value / 100) : Math.min(sub, c.value);
    res.json({ valid: true, code: c.code, discount, message: `Coupon ${c.code} applied: - Rs ${discount.toLocaleString()}` });
  });

  // Main public checkout
  app.post('/api/public/storefront/:slug/checkout', (req, res) => {
    try {
      const shop = get('SELECT * FROM shops WHERE slug = ?', String(req.params.slug).toLowerCase());
      if (!shop) return res.status(404).json({ error: 'Store not found' });
      if (shop.status !== 'active') return res.status(503).json({ error: 'This store is temporarily paused and not accepting orders right now.' });
      try {
        const { getSetting } = require('../saas-config');
        if (!getSetting('public_checkout_enabled', true)) return res.status(503).json({ error: 'Platform checkout is temporarily disabled by the site administrator.' });
        if (getSetting('maintenance_mode', false)) return res.status(503).json({ error: getSetting('maintenance_message', 'Scheduled maintenance in progress. Please try again shortly.') });
      } catch (_) {}
      const b = req.body || {};
      let items = b.items;
      if (b.holdToken) {
        const hold = get('SELECT * FROM carts_holds WHERE token = ? AND shop_id = ?', b.holdToken, shop.id);
        if (hold) {
          if (hold.used) return res.status(409).json({ error: 'This cart link was already used. Please create a fresh order.' });
          if (!Array.isArray(items) || !items.length) items = parseJson(hold.items_json, []);
        }
      }
      const affiliateCode = b.affiliateCode || null;
      const channel = b.holdToken ? 'live_comment' : (affiliateCode ? 'affiliate' : (b.wholesale ? 'online' : (b.channel || 'online')));
      const order = createOrder(shop.id, {
        items, customer: b.customer || {}, paymentMethod: b.paymentMethod || 'cod',
        couponCode: b.couponCode || '', notes: b.notes || '', channel,
        affiliateCode, lang: b.lang || 'en', wholesale: !!b.wholesale
      }, { internal: true });
      if (b.holdToken) run('UPDATE carts_holds SET used = 1 WHERE token = ? AND shop_id = ?', b.holdToken, shop.id);
      res.json({
        ok: true, order,
        confirmUrl: `/confirm/${order.confirm_token}`,
        invoiceUrl: `/invoice/${order.id}?key=${computeInvoiceKey(order.id)}`,
        trackUrl: `/track?order=${encodeURIComponent(order.order_number)}&phone=${encodeURIComponent(order.shipping_phone)}`
      });
    } catch (e) {
      res.status(e.status || 500).json({ error: e.message, code: e.code, product: e.product });
    }
  });

  // Public order lookup for payment result page
  app.get('/api/public/order-lookup', (req, res) => {
    const o = get('SELECT * FROM orders WHERE order_number = ?', String(req.query.order || ''));
    if (!o) return res.status(404).json({ error: 'Order not found' });
    const sh = get('SELECT name, slug FROM shops WHERE id = ?', o.shop_id);
    res.json({
      order: {
        order_number: o.order_number, status: o.status, payment_status: o.payment_status, total: o.total,
        amount_paid: o.amount_paid, due_amount: o.due_amount, advance_required: o.advance_required,
        payment_method: o.payment_method, confirm_token: o.confirm_token, invoice_number: o.invoice_number
      },
      shop: { name: sh.name, slug: sh.slug },
      invoiceUrl: `/invoice/${o.id}?key=${computeInvoiceKey(o.id)}`
    });
  });

  // Hold checkout landing (from live comments / DM links)
  app.get('/api/public/hold/:token', (req, res) => {
    const h = get('SELECT * FROM carts_holds WHERE token = ?', req.params.token);
    if (!h) return res.status(404).json({ error: 'Cart hold link not found' });
    const shop = get('SELECT * FROM shops WHERE id = ?', h.shop_id);
    const items = parseJson(h.items_json, []).map(i => {
      const p = get('SELECT id, title, price, images_json, stock FROM products WHERE id = ?', i.productId);
      return p ? { productId: p.id, title: p.title, qty: i.qty, price: p.price, total: round2(p.price * i.qty), image: (parseJson(p.images_json, [])[0] || '') } : null;
    }).filter(Boolean);
    const expired = h.expires_at < now();
    res.json({
      hold: { token: h.token, customer_name: h.customer_name, customer_phone: h.customer_phone, note: h.note, used: !!h.used, expired, expires_at: h.expires_at, source: h.source },
      shop: { name: shop.name, slug: shop.slug, primary_color: shop.primary_color, logo_url: shop.logo_url }, items
    });
  });

  app.get('/cart/hold/:token', (req, res) => {
    res.send(`${baseHead('Reserved Cart Checkout')}
<body class="bg-soft">
<div class="container" style="max-width:620px;padding:32px 16px">
  <div id="hold-root" class="card"><p class="muted">Loading your reserved cart…</p></div>
</div>
<script>
(async function(){
  const token = ${JSON.stringify(req.params.token)};
  const root = document.getElementById('hold-root');
  try {
    const r = await fetch('/api/public/hold/' + token);
    const d = await r.json();
    if (!r.ok) { root.innerHTML = '<h3>Link not found</h3>'; return; }
    if (d.hold.used || d.hold.expired) {
      root.innerHTML = '<h3>This reserved cart has ' + (d.hold.used ? 'already been ordered' : 'expired') + '.</h3><a class="btn btn-primary" href="/s/' + d.shop.slug + '">Shop Fresh from ' + d.shop.name + ' →</a>';
      return;
    }
    const rows = d.items.map(i => '<div class="cart-line" style="display:flex;align-items:center;gap:12px;padding:10px 0;border-bottom:1px solid var(--surface-2)"><img src="'+i.image+'" style="width:56px;height:48px;border-radius:8px;object-fit:cover"><div style="flex:1"><b>'+i.title+'</b><div class="small muted">Qty: '+i.qty+'</div></div><b>Rs '+i.total.toLocaleString()+'</b></div>').join('');
    const sum = d.items.reduce((s,i)=>s+i.total,0);
    root.innerHTML = '<div class="badge badge-blue">RESERVED FOR YOU</div><h2 style="margin:10px 0">Your Cart from ' + d.shop.name + '</h2>' +
      (d.hold.note ? '<p class="small muted">'+d.hold.note+'</p>' : '') + rows +
      '<div style="display:flex;justify-content:space-between;padding:14px 0;font-size:18px"><b>Subtotal</b><b>Rs '+sum.toLocaleString()+'</b></div>' +
      '<div class="form-stack">' +
      '<input class="input" id="h-name" placeholder="Full Name" value="'+d.hold.customer_name+'" required>' +
      '<input class="input" id="h-phone" placeholder="10-digit Mobile Number (98...)" value="'+d.hold.customer_phone+'" required>' +
      '<input class="input" id="h-addr" placeholder="Delivery Address (Tole / Landmark)">' +
      '<input class="input" id="h-dist" placeholder="District" value="Kathmandu">' +
      '<label class="label">Payment Method</label><select id="h-pay" class="select"><option value="esewa">eSewa</option><option value="khalti">Khalti</option><option value="cod">Cash on Delivery (COD)</option></select>' +
      '<button class="btn btn-primary btn-lg" id="h-submit" style="width:100%">Place Order & Checkout →</button><div id="h-msg" class="small" style="margin-top:8px"></div></div>';
    document.getElementById('h-submit').onclick = async function(){
      this.disabled = true; this.textContent = 'Placing order…';
      const payload = { items: d.items.map(i=>({productId:i.productId,qty:i.qty})), holdToken: token,
        customer: { name: document.getElementById('h-name').value, phone: document.getElementById('h-phone').value, address: document.getElementById('h-addr').value, district: document.getElementById('h-dist').value },
        paymentMethod: document.getElementById('h-pay').value };
      const res = await fetch('/api/public/storefront/' + d.shop.slug + '/checkout', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
      const out = await res.json();
      if (!res.ok) { document.getElementById('h-msg').innerHTML = '<span style="color:var(--oxblood)">'+out.error+'</span>'; this.disabled=false; this.textContent='Place Order & Checkout →'; return; }
      const pm = payload.paymentMethod;
      if (pm === 'esewa' || pm === 'khalti') {
        const pr = await fetch('/api/public/pay/initiate', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({slug:d.shop.slug,orderNumber:out.order.order_number,method:pm})});
        const pd = await pr.json();
        if (pd.redirectUrl) { location.href = pd.redirectUrl; return; }
      }
      location.href = out.confirmUrl + '?justCreated=1';
    };
  } catch(e){ root.innerHTML = '<p>Error loading cart: '+e.message+'</p>'; }
})();
</script></body></html>`);
  });

  // Affiliate storefront
  app.get('/api/public/reseller/:code', (req, res) => {
    const aff = get("SELECT * FROM affiliates WHERE UPPER(code) = UPPER(?) AND status = 'active'", req.params.code);
    if (!aff) return res.status(404).json({ error: 'Reseller code not found' });
    const shop = get('SELECT * FROM shops WHERE id = ?', aff.shop_id);
    res.json({ affiliate: { name: aff.name, code: aff.code }, shop: publicShopFields(shop), products: storeProducts(shop.id) });
  });

  app.get('/r/:code', (req, res) => {
    const aff = get("SELECT * FROM affiliates WHERE UPPER(code) = UPPER(?) AND status = 'active'", req.params.code);
    if (!aff) return res.status(404).send(baseHead('Not found') + '<body class="center-page"><div class="card"><h2>Reseller page not found</h2></div></body>');
    run('UPDATE affiliates SET clicks = clicks + 1 WHERE id = ?', aff.id);
    const shop = get('SELECT * FROM shops WHERE id = ?', aff.shop_id);
    const cats = all('SELECT * FROM categories WHERE shop_id = ? ORDER BY name', shop.id);
    const html = storefrontHtml({ ...shop, sections: parseJson(shop.sections_json, {}), announcement: `CURATED BY ${aff.name.toUpperCase()} • HANDPICKED FROM ${shop.name.toUpperCase()} • FAST NATIONAL DELIVERY` }, storeProducts(shop.id), cats);
    // Inject affiliate code into storefront config & reseller banner
    const updated = html.replace('"defaultLang"', '"affiliateCode":' + JSON.stringify(aff.code) + ',"defaultLang"')
      .replace('<div id="sf-announce"', `<div style="background:var(--ochre-soft);color:var(--ochre);text-align:center;padding:8px 12px;font-family:var(--font-mono);font-size:11px;letter-spacing:.04em">SATHI RESELLER CATALOG BY <b>${esc(aff.name)}</b> — <a href="${esc(req.originalUrl)}">Copy Link</a></div><div id="sf-announce"`);
    res.send(updated);
  });

  // COD confirmation page
  app.get('/confirm/:token', (req, res) => {
    const o = get('SELECT * FROM orders WHERE confirm_token = ?', req.params.token);
    if (!o) return res.status(404).send(baseHead('Invalid Link') + '<body class="center-page"><div class="card"><h2>Invalid confirmation link</h2></div></body>');
    const shop = get('SELECT * FROM shops WHERE id = ?', o.shop_id);
    const items = all('SELECT * FROM order_items WHERE order_id = ?', o.id);
    res.send(`${baseHead('Confirm Your Order — ' + shop.name)}
<body class="bg-soft">
<div class="container" style="max-width:560px;padding:36px 16px">
  <div class="card">
    <div class="badge badge-blue">Order Verification</div>
    <h2 style="margin:12px 0 4px">${esc(shop.name)}</h2>
    <p class="muted small" style="margin-top:0">Namaste ${esc(o.shipping_name)} — please confirm your delivery details below so we can dispatch your package quickly.</p>
    <div style="background:var(--surface-2);border:1px solid var(--rule);border-radius:4px;padding:14px;margin:16px 0">
      <div style="display:flex;justify-content:space-between"><span>Order Number</span><b>${esc(o.order_number)}</b></div>
      <div style="display:flex;justify-content:space-between;margin-top:6px"><span>Delivery To</span><b>${esc(o.shipping_address)}, ${esc(o.shipping_district)}</b></div>
      <div style="display:flex;justify-content:space-between;margin-top:6px"><span>Phone</span><b>${esc(o.shipping_phone)}</b></div>
      <div style="display:flex;justify-content:space-between;margin-top:6px"><span>Items</span><span>${esc(items.map(i => i.qty + '× ' + i.title).join(', '))}</span></div>
      <div style="display:flex;justify-content:space-between;margin-top:10px;border-top:1px solid var(--rule);padding-top:10px;font-size:18px"><b>Order Total</b><b>Rs ${Number(o.total).toLocaleString()}</b></div>
      ${o.advance_required > 0 ? `<div class="small muted" style="margin-top:4px">Pay Rs ${o.advance_required} small advance online (optional) to skip queue & verify instantly, or pay full Rs ${Number(o.due_amount || o.total).toLocaleString()} on delivery.</div>` : ''}
    </div>
    <div id="cf-msg"></div>
    <div id="cf-actions" style="display:grid;gap:10px">
      <button id="cf-yes" class="btn btn-primary btn-lg" style="width:100%">Confirm My Order</button>
      ${o.advance_required > 0 ? `<button id="cf-adv-esewa" class="btn btn-outline" style="border-color:#60bb46;color:var(--sage)">Pay Rs ${o.advance_required} Advance via eSewa (Instant Verify)</button><button id="cf-adv-khalti" class="btn btn-outline" style="border-color:#5c2d91;color:#5c2d91">Pay Rs ${o.advance_required} Advance via Khalti</button>` : ''}
      <button id="cf-no" class="btn btn-ghost small">Cancel this order (I didn't place it)</button>
    </div>
  </div>
</div>
<script>
const token = ${JSON.stringify(o.confirm_token)};
async function act(decision){
  const r = await fetch('/api/public/confirm/' + token, {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({decision})});
  const d = await r.json();
  document.getElementById('cf-msg').innerHTML = '<div class="notice ' + (d.ok ? 'notice-ok' : 'notice-err') + '">' + (d.message || d.error) + '</div>';
  if (d.ok) document.getElementById('cf-actions').style.display = 'none';
}
document.getElementById('cf-yes').onclick = () => act('confirm');
document.getElementById('cf-no').onclick = () => act('cancel');
async function adv(method){
  const r = await fetch('/api/public/pay/initiate', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({slug:${JSON.stringify(shop.slug)},orderNumber:${JSON.stringify(o.order_number)},method,purpose:'advance'})});
  const d = await r.json();
  if (d.redirectUrl) location.href = d.redirectUrl; else alert(d.error || 'Payment start failed');
}
if(document.getElementById('cf-adv-esewa')) document.getElementById('cf-adv-esewa').onclick = () => adv('esewa');
if(document.getElementById('cf-adv-khalti')) document.getElementById('cf-adv-khalti').onclick = () => adv('khalti');
</script></body></html>`);
  });

  // Payment result page
  app.get('/payment/result', (req, res) => {
    res.send(`${baseHead('Payment Status')}
<body class="bg-soft">
<div class="container" style="max-width:540px;padding:44px 16px"><div id="pr-root" class="card" style="text-align:center;padding:32px">Checking payment status…</div></div>
<script>
(async function(){
  const q = new URLSearchParams(location.search);
  const status = q.get('status') || 'unknown';
  const reason = q.get('reason') || '';
  const orderNum = q.get('order') || '';
  let html = '';
  if (status === 'success') {
    html = '<div class="stamp" style="color:var(--sage);border-color:var(--sage)">CONFIRMED</div><h2 style="color:var(--sage);margin:14px 0 6px">Payment Successful</h2><p class="muted">Amount paid via ' + (q.get('method')||'') + ': <b>Rs ' + (q.get('amount')||'') + '</b></p>';
  } else {
    html = '<div class="stamp" style="color:var(--oxblood);border-color:var(--oxblood)">INCOMPLETE</div><h2 style="color:var(--oxblood);margin:14px 0 6px">Payment Not Completed</h2><p class="muted">' + (reason || 'Payment was cancelled or failed.') + '</p>';
  }
  document.getElementById('pr-root').innerHTML = html + '<div id="pr-details" class="small muted" style="margin-top:16px"></div><div id="pr-btns" style="margin-top:22px;display:flex;flex-direction:column;gap:10px"></div>';
  const det = document.getElementById('pr-details'), btns = document.getElementById('pr-btns');
  if (orderNum) {
    const r = await fetch('/api/public/order-lookup?order=' + encodeURIComponent(orderNum));
    const d = await r.json();
    if (r.ok) {
      det.innerHTML = '<b>Order ' + d.order.order_number + '</b><br>Status: ' + d.order.status + ' • Payment: ' + d.order.payment_status + '<br>Paid Rs ' + d.order.amount_paid.toLocaleString() + ' / Total Rs ' + d.order.total.toLocaleString() + (d.order.due_amount > 0 ? '<br><span style="color:var(--ochre)">Remaining balance (payable on delivery): Rs ' + d.order.due_amount.toLocaleString() + '</span>' : '');
      if (status !== 'success' && d.shop) {
        const retry = document.createElement('button');
        retry.className = 'btn btn-primary'; retry.textContent = 'Retry Payment';
        retry.onclick = async () => {
          const method = d.order.payment_method === 'khalti' ? 'khalti' : 'esewa';
          const pr = await fetch('/api/public/pay/initiate', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({slug:d.shop.slug,orderNumber:d.order.order_number,method})});
          const pd = await pr.json(); if (pd.redirectUrl) location.href = pd.redirectUrl; else alert(pd.error);
        };
        btns.appendChild(retry);
      }
      btns.insertAdjacentHTML('beforeend', '<a class="btn btn-outline" href="' + d.invoiceUrl + '" target="_blank">View Tax Invoice (B.S.)</a><a class="btn btn-ghost" href="/s/' + d.shop.slug + '">Continue Shopping at ' + d.shop.name + '</a>');
    }
  }
})();
</script></body></html>`);
  });

  // Tracking page (public)
  app.get('/track', (req, res) => {
    const preOrder = String(req.query.order || '');
    const prePhone = String(req.query.phone || '');
    res.send(`${baseHead('Track Your Order — Nepal Courier Tracking')}
<body class="bg-soft">
<div class="container" style="max-width:680px;padding:32px 16px">
  <a href="/" class="small muted">← Home</a>
  <h1 style="margin:10px 0 4px">Track Your Order</h1>
  <p class="muted small" style="margin-top:0">Enter your order number and the phone number you ordered with.</p>
  <div class="card" style="margin-top:16px">
    <div class="grid-2">
      <div><label class="label">Order Number</label><input id="t-order" class="input" placeholder="e.g. HIM-1045" value="${esc(preOrder)}"></div>
      <div><label class="label">Mobile Number</label><input id="t-phone" class="input" placeholder="98XXXXXXXX" value="${esc(prePhone)}"></div>
    </div>
    <button class="btn btn-primary" id="t-btn" style="margin-top:14px">Track Package →</button>
  </div>
  <div id="t-out" style="margin-top:18px"></div>
</div>
<script>
async function doTrack(){
  const order = document.getElementById('t-order').value, phone = document.getElementById('t-phone').value;
  const r = await fetch('/api/public/track?order='+encodeURIComponent(order)+'&phone='+encodeURIComponent(phone));
  const d = await r.json();
  const out = document.getElementById('t-out');
  if (!r.ok) { out.innerHTML = '<div class="card notice-err">'+d.error+'</div>'; return; }
  const o = d.order;
  const steps = o.timeline.length ? o.timeline.map(t => '<div class="tl-item"><div class="tl-dot"></div><div><b>'+t.status+'</b> <span class="small muted">• '+(t.location||'')+'</span><div class="small muted">'+new Date(t.time).toLocaleString()+'</div></div></div>').join('') : '<p class="muted small">Shipment tracking will appear once courier pickup is booked. Current status: <b>'+o.status+'</b></p>';
  out.innerHTML = '<div class="card"><div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px"><div><span class="badge badge-blue">'+o.status+'</span> <b style="margin-left:8px">'+o.order_number+'</b></div><div class="small muted">B.S. '+o.bs_label+'</div></div>' +
    '<hr style="border:0;border-top:1px solid var(--surface-2);margin:14px 0"><div class="grid-2 small"><div><b>Ship To:</b> '+o.shipping_name+'<br>'+o.shipping_address+', '+o.shipping_district+'<br><b>Phone:</b> '+o.shipping_phone.slice(0,4)+'****'+o.shipping_phone.slice(-3)+'</div><div><b>Courier:</b> '+o.courier+'<br><b>Tracking ID:</b> '+(o.tracking_id||'-')+'<br><b>ETA:</b> '+o.etaDays+'</div></div>' +
    '<hr style="border:0;border-top:1px solid var(--surface-2);margin:14px 0"><h4 style="margin:0 0 8px">Items</h4>' + o.items.map(i=>'<div style="display:flex;justify-content:space-between;font-size:13px;padding:3px 0"><span>'+i.qty+' × '+i.title+'</span><span>Rs '+(i.qty*i.price).toLocaleString()+'</span></div>').join('') +
    '<div style="display:flex;justify-content:space-between;border-top:1px solid var(--rule);margin-top:8px;padding-top:10px"><b>Total (Rs)</b><b>Rs '+o.total.toLocaleString()+'</b></div>' +
    (o.payment_method === 'cod' ? '<p class="small muted" style="margin-top:8px">Cash on Delivery: Please keep <b>Rs ' + Number(o.due_amount || o.total).toLocaleString() + '</b> ready for the rider.</p>' : '<p class="small muted">Payment status: '+o.payment_status+'</p>') +
    '<h4 style="margin:18px 0 12px">Tracking Timeline</h4><div class="timeline">'+steps+'</div></div>';
}
document.getElementById('t-btn').onclick = doTrack;
if (${preOrder ? 'true' : 'false'} && ${prePhone ? 'true' : 'false'}) doTrack();
</script></body></html>`);
  });

  // Invoice page (auth merchant session OR signed key OR matching phone)
  app.get('/invoice/:id', (req, res) => {
    const o = get('SELECT * FROM orders WHERE id = ?', req.params.id);
    if (!o) return res.status(404).send('Invoice not found');
    const allowedBySession = req.user && userShops(req.user.id).some(s => s.id === o.shop_id);
    const allowedByKey = req.query.key && req.query.key === computeInvoiceKey(o.id);
    const allowedByPhone = req.query.phone && normalizePhone(req.query.phone) === normalizePhone(o.shipping_phone);
    if (!allowedBySession && !allowedByKey && !allowedByPhone) {
      return res.status(401).send(baseHead('Protected Invoice') + `<body class="center-page"><div class="card" style="max-width:440px;text-align:center"><h3>Verify phone to view invoice</h3><form method="GET"><input type="hidden" name="key" value=""><input class="input" name="phone" placeholder="Order phone number"><br><button class="btn btn-primary" style="margin-top:12px">View Invoice</button></form></div></body>`);
    }
    const shop = get('SELECT * FROM shops WHERE id = ?', o.shop_id);
    const items = all('SELECT * FROM order_items WHERE order_id = ?', o.id);
    res.send(invoicePageHtml(shop, o, items));
  });

  // Shipping label (logged in staff)
  app.get('/label/:id', (req, res) => {
    const o = get('SELECT * FROM orders WHERE id = ?', req.params.id);
    if (!o) return res.status(404).send('Order not found');
    if (!req.user || !userShops(req.user.id).some(s => s.id === o.shop_id)) return res.redirect('/login');
    const shop = get('SELECT * FROM shops WHERE id = ?', o.shop_id);
    res.send(shippingLabelHtml(shop, o));
  });

  // Public Udharo statement page
  app.get('/khata-statement/:customerId', (req, res) => {
    const cryptoMod = crypto;
    const expected = cryptoMod.createHmac('sha256', process.env.STATEMENT_SECRET || 'shreem-khata-statement-secret-v1').update('khata:' + Number(req.params.customerId)).digest('hex').slice(0, 24);
    if (String(req.query.sig || '') !== expected) return res.status(403).send('Invalid statement link');
    const c = get('SELECT * FROM customers WHERE id = ?', req.params.customerId);
    if (!c) return res.status(404).send('Not found');
    const shop = get('SELECT * FROM shops WHERE id = ?', c.shop_id);
    const ledger = all('SELECT * FROM khata_entries WHERE customer_id = ? ORDER BY id DESC LIMIT 60', c.id);
    const { khataBalance } = require('../order-engine');
    const bal = khataBalance(c.id);
    res.send(`${baseHead('Khata Statement — ' + c.name)}
<body class="bg-soft"><div class="container" style="max-width:720px;padding:30px 16px"><div class="card">
  <h2 style="margin:0">${esc(shop.name)}</h2><p class="small muted" style="margin:4px 0 16px">Customer Account Statement (Udharo Khata) • Generated ${esc(toBS(new Date()).label)}</p>
  <div style="display:flex;justify-content:space-between;background:var(--surface-2);padding:14px;border-radius:10px"><div><b>${esc(c.name)}</b><div class="small muted">${esc(c.phone)}</div></div><div style="text-align:right"><small>Current Balance Due</small><div style="font-size:24px;font-weight:800;color:${bal > 0 ? 'var(--oxblood)' : 'var(--sage)'}">Rs ${bal.toLocaleString()}</div></div></div>
  <table class="table" style="margin-top:16px"><thead><tr><th>Date (B.S.)</th><th>Particulars</th><th style="text-align:right">Udharo (+)</th><th style="text-align:right">Paid (-)</th></tr></thead><tbody>
  ${ledger.map(e => `<tr><td class="small">${esc(toBS(e.created_at).label)}</td><td class="small">${esc(e.note)}</td><td style="text-align:right">${e.type === 'credit' ? 'Rs ' + e.amount.toLocaleString() : ''}</td><td style="text-align:right;color:var(--sage)">${e.type === 'payment' ? 'Rs ' + e.amount.toLocaleString() : ''}</td></tr>`).join('')}
  </tbody></table>
  <button class="btn btn-primary no-print" onclick="window.print()" style="margin-top:16px">Print Statement</button>
</div></div></body>`);
  });

  // Real database-driven Blogs on /blogs and /blogs/:slug
  app.get('/blogs', (req, res) => {
    const q = String(req.query.q || '').trim();
    const posts = q
      ? all('SELECT * FROM blog_posts WHERE title LIKE ? OR excerpt LIKE ? OR tag LIKE ? ORDER BY id DESC', `%${q}%`, `%${q}%`, `%${q}%`)
      : all('SELECT * FROM blog_posts ORDER BY id DESC');
    const cards = posts.map(p => `<article class="card" style="overflow:hidden;padding:0;display:flex;flex-direction:column">
      <img src="/product-art/blog-${p.id}-${encodeURIComponent(p.tag.toLowerCase().replace(/\s+/g, '-'))}.svg" style="height:170px;width:100%;object-fit:cover" alt="">
      <div style="padding:20px;flex:1;display:flex;flex-direction:column">
        <div class="small" style="color:var(--accent);font-weight:700">${esc(p.tag)} • ${p.read_minutes} min read</div>
        <h3 style="margin:8px 0;font-size:18px;line-height:1.35"><a href="/blogs/${esc(p.slug)}" style="color:inherit;text-decoration:none">${esc(p.title)}</a></h3>
        <p class="small muted" style="flex:1">${esc(p.excerpt)}</p>
        <a href="/blogs/${esc(p.slug)}" style="color:var(--accent);font-weight:600;font-size:14px;text-decoration:none">Read article →</a>
      </div></article>`).join('');
    res.send(`${baseHead('SHREEM Blog — Ideas to grow your store')}
<body>
<header class="sf-header"><a class="sf-logo" href="/"><img src="/shreem-logo.svg" alt="SHREEM" style="height:34px;width:auto"><b>SHREEM Blog</b></a><nav style="display:flex;gap:14px;align-items:center"><a href="/pricing" class="small">Pricing</a><a href="/develop" class="small">Developers</a><a href="/login" class="btn btn-primary btn-sm">Sign in</a></nav></header>
<section style="background:var(--surface);padding:64px 16px;text-align:center;border-bottom:1px solid var(--rule)">
  <div class="eyebrow">SHREEM EDITORIAL · NEPAL COMMERCE</div>
  <h1 style="font-size:clamp(34px,4.4vw,52px);margin:14px 0 10px;letter-spacing:-.03em">Ideas to grow <em style="color:var(--accent);font-style:italic">your store.</em></h1>
  <p class="muted">Practical guides on selling online in Nepal: COD, payments, delivery, live commerce and growth.</p>
  <form method="GET" action="/blogs" style="max-width:480px;margin:24px auto 0;display:flex;gap:8px"><input class="input" name="q" value="${esc(q)}" placeholder="Search articles (e.g. COD, TikTok, Udharo)…"><button class="btn btn-primary" type="submit">Search</button></form>
  ${q ? `<p class="small muted" style="margin-top:10px">Showing results for "<b>${esc(q)}</b>" — <a href="/blogs">Clear</a></p>` : ''}
</section>
<main class="container" style="padding-top:30px;padding-bottom:60px">
  <div class="grid-3">${cards || '<div class="card" style="grid-column:1/-1;text-align:center"><h3>No articles matched your search.</h3><p class="muted">Try "COD", "payments", "Udharo" or clear your search.</p><a class="btn btn-outline" href="/blogs">Show all articles</a></div>'}</div>
</main></body>`);
  });

  app.get('/blogs/:slug', (req, res) => {
    const slug = req.params.slug;
    const post = get('SELECT * FROM blog_posts WHERE slug = ?', slug) || get('SELECT * FROM blog_posts WHERE slug LIKE ? OR ? LIKE "%" || slug || "%" LIMIT 1', slug + '%', slug);
    if (!post) return res.redirect('/blogs');
    res.send(`${baseHead(post.title)}
<body style="background:#fff">
<header class="sf-header"><a class="sf-logo" href="/blogs"><b>← SHREEM Blog</b></a><a href="/login" class="btn btn-primary btn-sm">Start free store</a></header>
<article style="max-width:760px;margin:0 auto;padding:40px 20px 70px">
  <span class="badge badge-blue">${esc(post.tag)} • ${post.read_minutes} min read</span>
  <h1 style="font-size:36px;line-height:1.2;margin:16px 0 10px">${esc(post.title)}</h1>
  <p class="muted">Published ${new Date(post.published_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })} • SHREEM Editorial</p>
  <img src="/product-art/blog-${post.id}-${encodeURIComponent(post.tag.toLowerCase().replace(/\s+/g, '-'))}.svg" style="width:100%;border:1px solid var(--rule);border-radius:4px;margin:20px 0" alt="">
  <div style="font-size:17px;line-height:1.75;color:var(--ink)">${post.body}</div>
  <div class="card card-ruled" style="margin-top:36px;background:var(--surface-2);text-align:center;padding:28px">
    <h3 style="margin:0 0 8px">Ready to put this into practice?</h3>
    <p class="muted small">Launch your store with eSewa, Khalti, COD Risk Shield and AI tools in minutes.</p>
    <a href="/login?register=1" class="btn btn-primary">Create your free store →</a>
  </div>
</article></body>`);
  });
}

module.exports = { registerStorefrontRoutes, shopForHost, computeInvoiceKey };
