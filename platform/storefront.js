(function () {
  const cfg = JSON.parse(document.getElementById('sf-data').textContent);
  const shop = cfg.shop;
  const storageKey = 'sf_cart_' + shop.slug;

  const I18N = {
    en: {
      verifiedStore: 'Verified Nepal Store', searchPh: 'Search products…', track: 'Track Order', cart: 'Cart',
      shopNow: 'Shop Now →', shareStore: 'Share Store', trust1: 'COD Fraud Protected', trust2: 'eSewa, Khalti & FonePay',
      trust3: 'Nationwide Courier Delivery', trust4: 'VAT Bill with B.S. Date', catalogTitle: 'Explore Products',
      wholesaleMode: 'Wholesale / B2B Mode', happyCustomers: 'What customers say', addCart: 'Add to Cart', outStock: 'Out of stock',
      inStock: 'In stock', allCats: 'All Products', yourCart: 'Your Shopping Cart', emptyCart: 'Your cart is empty.',
      subtotal: 'Subtotal', couponPh: 'Coupon code (try DASHAIN10)', apply: 'Apply', proceed: 'Proceed to Checkout →',
      checkoutTitle: 'Checkout', fullName: 'Full Name *', phone: '10-digit Mobile Number *', address: 'Delivery Address (Tole, Landmark) *',
      district: 'Delivery District', placeOrder: 'Place Order →', codInfo: 'Cash on Delivery — pay when package arrives.',
      advanceTip: 'Recommended by COD Risk Shield: pay small advance online, rest on delivery.'
    },
    np: {
      verifiedStore: 'प्रमाणित नेपाली पसल', searchPh: 'सामान खोज्नुहोस्…', track: 'अर्डर ट्रयाक', cart: 'कार्ट',
      shopNow: 'किनमेल सुरु गर्नुहोस् →', shareStore: 'लिंक सेयर गर्नुहोस्', trust1: 'सुरक्षित COD सुरक्षा', trust2: 'eSewa, Khalti र FonePay',
      trust3: 'देशभर डेलिभरी', trust4: 'VAT बिल (नेपाली मिति सहित)', catalogTitle: 'हाम्रा सामानहरू',
      wholesaleMode: 'थोक / होलसेल मोड', happyCustomers: 'ग्राहकहरूको प्रतिक्रिया', addCart: 'कार्टमा राख्नुहोस्', outStock: 'स्टक छैन',
      inStock: 'स्टक छ', allCats: 'सबै सामान', yourCart: 'तपाईंको कार्ट', emptyCart: 'कार्ट खाली छ।',
      subtotal: 'जम्मा रकम', couponPh: 'कुपन कोड', apply: 'लागू गर्नुहोस्', proceed: 'अर्डर गर्न अगाडि बढ्नुहोस् →',
      checkoutTitle: 'अर्डर विवरण', fullName: 'पूरा नाम *', phone: 'मोबाइल नम्बर *', address: 'ठेगाना (टोल, ल्यान्डमार्क) *',
      district: 'जिल्ला', placeOrder: 'अर्डर पक्का गर्नुहोस् →', codInfo: 'सामान पुगेपछि पैसा बुझाउने (COD)।',
      advanceTip: 'अग्रिम रुपमा अलिकति रकम अनलाइन पठाए तुरुन्त डिस्प्याच हुन्छ।'
    }
  };

  const state = {
    lang: localStorage.getItem('sf_lang_' + shop.slug) || cfg.defaultLang || 'en',
    cat: '', q: '', wholesale: false, cart: [], coupon: null, districts: []
  };
  try { state.cart = JSON.parse(localStorage.getItem(storageKey) || '[]'); } catch {}

  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = n => 'Rs ' + Math.round(Number(n || 0)).toLocaleString();
  function t(k) { return (I18N[state.lang] && I18N[state.lang][k]) || I18N.en[k] || k; }

  function saveCart() {
    localStorage.setItem(storageKey, JSON.stringify(state.cart));
    $('#sf-cart-count').textContent = state.cart.reduce((s, i) => s + i.qty, 0);
  }

  function toast(msg) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.add('show');
    setTimeout(() => el.classList.remove('show'), 3000);
  }

  function applyI18n() {
    document.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = t(el.getAttribute('data-i18n')); });
    document.querySelectorAll('[data-i18n-ph]').forEach(el => { el.placeholder = t(el.getAttribute('data-i18n-ph')); });
    $('#sf-lang-btn').textContent = state.lang === 'en' ? 'NEPAL नेपाली' : '🇬🇧 English';
    renderCats();
    renderGrid();
  }

  function renderCats() {
    const cats = [{ name: t('allCats'), slug: '' }, ...cfg.categories];
    $('#sf-cats').innerHTML = cats.map(c => `<button class="sf-cat-pill ${state.cat === (c.id ? c.id : '') ? 'active' : ''}" data-cat="${c.id || ''}" onclick="SfApp.pickCat('${c.id || ''}')">${esc(c.name)}</button>`).join('');
  }

  function filteredProducts() {
    return cfg.products.filter(p => {
      if (state.cat && String(p.category_id) !== String(state.cat)) return false;
      if (state.q && !(p.title.toLowerCase().includes(state.q.toLowerCase()) || (p.description || '').toLowerCase().includes(state.q.toLowerCase()))) return false;
      return true;
    });
  }

  function renderGrid() {
    const list = filteredProducts();
    $('#sf-empty').style.display = list.length ? 'none' : 'block';
    $('#sf-grid').innerHTML = list.map(p => {
      const price = state.wholesale && p.wholesale_price > 0 ? p.wholesale_price : p.price;
      const stockOk = !p.track_stock || p.stock > 0;
      const img = (p.images && p.images[0]) || ('/product-art/' + p.slug + '.svg');
      const desc = state.lang === 'np' && p.description_np ? p.description_np : p.description;
      return `<div class="sf-card">
        <div class="sf-card-img" onclick="SfApp.openProduct(${p.id})">
          ${p.compare_price > p.price || state.wholesale ? `<span class="sf-badge-top">${state.wholesale ? 'WHOLESALE' : 'SALE'}</span>` : ''}
          <img src="${esc(img)}" alt="${esc(p.title)}" loading="lazy">
        </div>
        <div class="sf-card-body">
          <div class="small muted">${esc(p.category_name || '')}</div>
          <div class="sf-card-title" onclick="SfApp.openProduct(${p.id})">${esc(p.title)}</div>
          <div class="sf-price">${money(price)}${p.compare_price > price && !state.wholesale ? `<s>${money(p.compare_price)}</s>` : ''}${state.wholesale && p.wholesale_price ? `<div class="small muted" style="font-weight:400">Min ${p.wholesale_min_qty} pcs</div>` : ''}</div>
          <div class="small ${stockOk ? 'muted' : ''}" style="margin-bottom:10px;color:${stockOk ? 'var(--sage)' : 'var(--oxblood)'}">${stockOk ? '✓ ' + t('inStock') : t('outStock')}</div>
          <div style="margin-top:auto"><button class="btn btn-primary btn-sm" style="width:100%;background:${shop.primary_color}" ${stockOk ? '' : 'disabled'} onclick="SfApp.quickAdd(${p.id})">${t('addCart')}</button></div>
        </div>
      </div>`;
    }).join('');
  }

  window.SfApp = {
    filter() { state.q = $('#sf-search').value; renderGrid(); },
    pickCat(id) { state.cat = id; renderCats(); renderGrid(); },
    setWholesale(v) { state.wholesale = v; renderGrid(); },
    toggleLang() {
      state.lang = state.lang === 'en' ? 'np' : 'en';
      localStorage.setItem('sf_lang_' + shop.slug, state.lang);
      applyI18n();
    },
    shareStore() {
      const url = location.origin + '/s/' + shop.slug;
      if (navigator.clipboard) navigator.clipboard.writeText(url);
      toast('Store link copied: ' + url);
    },
    closeModal(e) { if (!e || e.target === $('#sf-modal-backdrop') || e.target.classList.contains('close-modal-btn')) this.closeAllModals(); },
    closeAllModals() {
      $('#sf-modal').classList.remove('open'); $('#sf-modal-backdrop').classList.remove('open');
    },
    openModal(html, wide) {
      $('#sf-modal').innerHTML = html;
      $('#sf-modal').style.width = wide ? 'min(860px,95vw)' : 'min(600px,94vw)';
      $('#sf-modal').classList.add('open');
      $('#sf-modal-backdrop').classList.add('open');
    },

    openProduct(id) {
      const p = cfg.products.find(x => x.id === id);
      if (!p) return;
      const isW = state.wholesale && p.wholesale_price > 0;
      const price = isW ? p.wholesale_price : p.price;
      const desc = state.lang === 'np' && p.description_np ? p.description_np : p.description;
      const variantHtml = (p.variants || []).map((v, vi) => `<div style="margin-top:10px"><label class="label">${esc(v.name)}</label><select class="select p-var" data-vn="${esc(v.name)}">${(v.options || []).map(o => `<option value="${esc(o)}">${esc(o)}</option>`).join('')}</select></div>`).join('');
      const img = (p.images && p.images[0]) || ('/product-art/' + p.slug + '.svg');
      this.openModal(`<div class="grid-2" style="align-items:start">
        <img src="${esc(img)}" style="border-radius:5px;background:var(--surface-2)" alt="">
        <div>
          <button class="close-modal-btn" style="float:right;border:0;background:var(--surface-2);border-radius:20px;padding:4px 11px;cursor:pointer" onclick="SfApp.closeAllModals()">✕</button>
          <div class="small" style="color:${shop.primary_color};font-weight:700">${esc(p.category_name || '')}</div>
          <h2 style="margin:6px 0 10px;font-size:21px">${esc(p.title)}</h2>
          <div class="sf-price" style="font-size:26px">${money(price)} ${p.compare_price > price ? `<s>${money(p.compare_price)}</s>` : ''}</div>
          <div class="small" style="color:var(--sage);margin-bottom:8px">${p.track_stock ? (p.stock > 0 ? `✓ ${p.stock} ${t('inStock')}` : 'Out of stock') : 'Available'}</div>
          ${isW ? `<div class="notice notice-info small">Wholesale rate for minimum ${p.wholesale_min_qty} pcs. Current cart quantity below — choose at least ${p.wholesale_min_qty} for wholesale price.</div>` : ''}
          <div class="form-row-2" style="margin-top:8px"><div><label class="label">Quantity</label><input type="number" id="pm-qty" class="input" value="${isW ? p.wholesale_min_qty : 1}" min="1"></div></div>
          ${variantHtml}
          <button class="btn btn-primary btn-lg" style="width:100%;margin-top:16px;background:${shop.primary_color}" onclick="SfApp.addFromModal(${p.id})">${t('addCart')}</button>
          <div style="white-space:pre-line;font-size:13.5px;color:var(--ink-2);line-height:1.65;margin-top:18px">${esc(desc || 'No description provided.')}</div>
        </div></div>`, true);
    },

    addFromModal(id) {
      const p = cfg.products.find(x => x.id === id);
      const qty = Math.max(1, parseInt($('#pm-qty').value || '1', 10));
      const variants = Array.from(document.querySelectorAll('.p-var')).map(s => `${s.dataset.vn}: ${s.value}`).join(', ');
      this._add(p, qty, variants);
      this.closeAllModals();
      this.openCart();
    },
    quickAdd(id) {
      const p = cfg.products.find(x => x.id === id);
      if (!p) return;
      this._add(p, state.wholesale && p.wholesale_price ? p.wholesale_min_qty : 1, '');
      toast('Added to cart: ' + p.title);
    },
    _add(p, qty, variant) {
      const price = state.wholesale && p.wholesale_price > 0 && qty >= p.wholesale_min_qty ? p.wholesale_price : p.price;
      const key = p.id + '|' + variant;
      const found = state.cart.find(i => i.key === key);
      if (found) found.qty += qty;
      else state.cart.push({ key, id: p.id, title: p.title, price, qty, image: p.images[0] || '' });
      saveCart();
      renderGrid();
    },
    changeQty(key, delta) {
      const item = state.cart.find(i => i.key === key);
      if (!item) return;
      item.qty += delta;
      if (item.qty <= 0) state.cart = state.cart.filter(i => i.key !== key);
      saveCart();
      this.openCart();
    },
    cartSubtotal() { return state.cart.reduce((s, i) => s + i.price * i.qty, 0); },

    openCart() {
      $('#sf-drawer').classList.add('open');
      $('#sf-drawer-backdrop').classList.add('open');
      const sub = this.cartSubtotal();
      const shipEst = sub >= (shop.free_shipping_threshold || 5000) ? 0 : 140;
      const tax = shop.vat_enabled ? (sub * (shop.vat_rate || 13) / 100) : 0;
      const discount = state.coupon ? state.coupon.discount : 0;
      $('#sf-drawer').innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px">
          <h3 style="margin:0">${t('yourCart')} (${state.cart.reduce((s, i) => s + i.qty, 0)})</h3>
          <button class="btn btn-ghost btn-sm" onclick="SfApp.closeCart()">✕</button>
        </div>
        ${!state.cart.length ? `<p class="muted">${t('emptyCart')}</p>` : state.cart.map(i => `
          <div style="display:flex;gap:10px;padding:10px 0;border-bottom:1px solid var(--surface-2);align-items:center">
            <img src="${esc(i.image || '/product-art/p.svg')}" style="width:54px;height:48px;border-radius:8px;object-fit:cover">
            <div style="flex:1"><b class="small">${esc(i.title)}</b><div class="small muted">${money(i.price)} each</div></div>
            <div style="display:flex;align-items:center;gap:5px"><button class="btn btn-outline btn-sm" onclick="SfApp.changeQty('${esc(i.key)}',-1)">−</button><b class="small">${i.qty}</b><button class="btn btn-outline btn-sm" onclick="SfApp.changeQty('${esc(i.key)}',1)">+</button></div>
          </div>`).join('')}
        ${state.cart.length ? `
          <div style="margin-top:16px;display:flex;gap:8px"><input class="input" id="sf-coupon" placeholder="${t('couponPh')}" value="${state.coupon ? esc(state.coupon.code) : ''}"><button class="btn btn-outline" onclick="SfApp.applyCoupon()">${t('apply')}</button></div>
          <div id="sf-coupon-msg" class="small" style="margin-top:6px;color:var(--sage)">${state.coupon ? esc(state.coupon.message) : ''}</div>
          <div style="margin-top:16px;font-size:13.5px;background:var(--surface-2);border-radius:5px;padding:14px">
            <div style="display:flex;justify-content:space-between"><span>${t('subtotal')}</span><b>${money(sub)}</b></div>
            <div style="display:flex;justify-content:space-between;margin-top:5px;color:var(--sage)">${discount ? `<span>Coupon (${esc(state.coupon.code)})</span><b>− ${money(discount)}</b>` : ''}</div>
            <div style="display:flex;justify-content:space-between;margin-top:5px"><span>Est. Delivery</span><b>${shipEst ? money(shipEst) : 'FREE'}</b></div>
            ${tax ? `<div style="display:flex;justify-content:space-between;margin-top:5px"><span>VAT (${shop.vat_rate}%)</span><b>${money(Math.max(0, sub - discount) * shop.vat_rate / 100)}</b></div>` : ''}
            <div style="display:flex;justify-content:space-between;margin-top:10px;padding-top:10px;border-top:1px solid var(--rule);font-size:17px"><span>Total</span><b>${money(Math.max(0, sub - discount) + shipEst + (tax ? Math.max(0, sub - discount) * shop.vat_rate / 100 : 0))}</b></div>
          </div>
          <button class="btn btn-primary btn-lg" style="width:100%;margin-top:16px;background:${shop.primary_color}" onclick="SfApp.openCheckout()">${t('proceed')}</button>
        ` : ''}`;
    },
    closeCart() {
      $('#sf-drawer').classList.remove('open');
      $('#sf-drawer-backdrop').classList.remove('open');
    },
    async applyCoupon() {
      const code = $('#sf-coupon').value.trim();
      if (!code) { state.coupon = null; this.openCart(); return; }
      const r = await fetch('/api/public/coupon', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ slug: shop.slug, code, subtotal: this.cartSubtotal() }) });
      const d = await r.json();
      if (!r.ok) { toast(d.error); $('#sf-coupon-msg').style.color = 'var(--oxblood)'; $('#sf-coupon-msg').textContent = d.error; return; }
      state.coupon = { code: d.code, discount: d.discount, message: d.message };
      this.openCart();
    },

    openCheckout() {
      this.closeCart();
      const opts = state.districts.map(d => `<option value="${esc(d.name)}">${esc(d.name)}</option>`).join('');
      const sub = this.cartSubtotal();
      const discount = state.coupon ? state.coupon.discount : 0;
      const adv = shop.cod_advance || 0;
      const pmCard = (val, logo, title, sub2, borderCol) => `<label style="display:flex;align-items:center;gap:12px;padding:12px;border:1.5px solid var(--rule);border-radius:5px;cursor:pointer;flex:1;min-width:150px">
        <input type="radio" name="sf-pm" value="${val}" ${val === 'esewa' ? 'checked' : ''}>
        <img src="${logo}" style="height:28px;width:auto" alt="">
        <span><b class="small">${title}</b><small style="display:block;color:var(--ink-3)">${sub2}</small></span>
      </label>`;
      this.openModal(`<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px"><h3 style="margin:0">${t('checkoutTitle')}</h3><button class="btn btn-ghost btn-sm" onclick="SfApp.closeAllModals()">✕</button></div>
        <div class="form-stack">
          <div class="form-row-2"><div><label class="label">${t('fullName')}</label><input class="input" id="co-name" required></div><div><label class="label">${t('phone')}</label><input class="input" id="co-phone" placeholder="98XXXXXXXX" required></div></div>
          <div class="form-row-2"><div><label class="label">${t('district')}</label><select class="select" id="co-district">${opts || '<option value="Kathmandu">Kathmandu</option>'}</select></div><div><label class="label">Coupon</label><input class="input" value="${state.coupon ? esc(state.coupon.code) : ''}" disabled></div></div>
          <div><label class="label">${t('address')}</label><input class="input" id="co-addr" required placeholder="e.g. Baneshwor Chowk, House 12"></div>
          <label class="label" style="margin-top:4px">Payment Method</label>
          <div style="display:flex;gap:10px;flex-wrap:wrap">
            ${pmCard('esewa', '/assets/9d09af0cc7-esewa.png', 'eSewa', 'Instant wallet pay', '#60bb46')}
            ${pmCard('khalti', '/assets/6d8f723f25-khalti.png', 'Khalti', 'Khalti ePayment', '#5c2d91')}
          </div>
          <div style="display:flex;gap:10px;flex-wrap:wrap">
            ${pmCard('qr', '/assets/df89339709-fonepay.png', 'FonePay / QR', 'Scan & pay, upload proof', '#d32f2f')}
            ${pmCard('cod', '/assets/ca4dbc8489-cod.png', 'Cash on Delivery', adv ? `Rs ${adv} advance optional` : 'Pay on delivery', 'var(--ink-3)')}
          </div>
          <div id="co-cod-box" class="notice notice-info small" style="display:none;margin:0">
            CASH COD order pachi confirm garnu parcha. ${adv ? `Optional: order pachi Rs ${adv} advance eSewa/Khalti bata pay garda instant priority dispatch hunchha!` : ''}
          </div>
          <div style="background:var(--surface-2);padding:12px 14px;border-radius:4px;font-size:13.5px">
            <div style="display:flex;justify-content:space-between"><span>Items (${state.cart.reduce((s, i) => s + i.qty, 0)})</span><b>${money(sub)}</b></div>
            ${discount ? `<div style="display:flex;justify-content:space-between;color:var(--sage);margin-top:3px"><span>Discount</span><b>− ${money(discount)}</b></div>` : ''}
            <div class="small muted" style="margin-top:5px">Delivery & VAT calculated precisely at order confirmation (free delivery above ${money(shop.free_shipping_threshold)}).</div>
          </div>
          <div id="co-err"></div>
          <button class="btn btn-primary btn-lg" id="co-submit" style="width:100%;background:${shop.primary_color}" onclick="SfApp.placeOrder()">${t('placeOrder')}</button>
        </div>`);
      document.querySelectorAll('input[name="sf-pm"]').forEach(r => r.addEventListener('change', () => {
        $('#co-cod-box').style.display = document.querySelector('input[name="sf-pm"]:checked').value === 'cod' ? 'block' : 'none';
      }));
    },

    async placeOrder() {
      const btn = $('#co-submit');
      const pm = document.querySelector('input[name="sf-pm"]:checked').value;
      const payload = {
        items: state.cart.map(i => ({ productId: i.id, qty: i.qty })),
        customer: { name: $('#co-name').value.trim(), phone: $('#co-phone').value.trim(), address: $('#co-addr').value.trim(), district: $('#co-district').value },
        paymentMethod: pm, couponCode: state.coupon ? state.coupon.code : '', lang: state.lang,
        affiliateCode: cfg.affiliateCode || null, wholesale: state.wholesale
      };
      if (!payload.customer.name || !payload.customer.phone || !payload.customer.address) {
        $('#co-err').innerHTML = '<div class="notice notice-err">Please fill your name, phone and delivery address.</div>';
        return;
      }
      btn.disabled = true; btn.textContent = 'Placing your order…';
      try {
        const r = await fetch('/api/public/storefront/' + shop.slug + '/checkout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
        const d = await r.json();
        if (!r.ok) { $('#co-err').innerHTML = `<div class="notice notice-err">${esc(d.error)}</div>`; btn.disabled = false; btn.textContent = t('placeOrder'); return; }

        // Clear cart now that order is placed
        state.cart = []; state.coupon = null; saveCart(); renderGrid();
        const order = d.order;

        if (pm === 'esewa' || pm === 'khalti') {
          btn.textContent = 'Redirecting to ' + pm.toUpperCase() + '…';
          const pr = await fetch('/api/public/pay/initiate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ slug: shop.slug, orderNumber: order.order_number, method: pm }) });
          const pd = await pr.json();
          if (!pr.ok || !pd.redirectUrl) throw new Error(pd.error || 'Payment gateway initiation failed. Your order ' + order.order_number + ' is saved — please contact store.');
          location.href = pd.redirectUrl;
          return;
        }

        if (pm === 'qr') {
          await this.showQrPayment(order);
          return;
        }

        // COD — show confirmation & COD Risk Shield status
        const held = order.status === 'awaiting_verification';
        const bsLabel = order.bs ? order.bs.label : '';
        this.openModal(`<div style="text-align:center">
          <div style="font-size:52px">${held ? '◇' : '✦'}</div>
          <h2 style="margin:10px 0 6px">${held ? 'One Quick Verification Needed' : 'Order Confirmed!'}</h2>
          <p class="muted small">Order Number: <b>${esc(order.order_number)}</b> • B.S. ${esc(bsLabel)}<br>Grand Total: <b>${money(order.total)}</b> (${money(order.due_amount)} due on delivery)</p>
          ${held ? `<div class="notice notice-warn" style="text-align:left"><b>COD Risk Shield active:</b> For security, please confirm this order is genuine so we can ship right away.</div>` : `<div class="notice notice-ok">Your order is queued for dispatch! Our team will call/dispatch shortly.</div>`}
          <div id="sf-confirm-feedback"></div>
          <div style="display:grid;gap:9px;margin-top:14px">
            ${held ? `<button class="btn btn-success btn-lg" onclick="SfApp.confirmCod('${order.confirm_token}')">✓ Confirm My Order Now</button>` : ''}
            ${order.advance_required > 0 ? `<div class="small muted" style="margin-top:4px">Optional: pay Rs ${order.advance_required} small advance now (faster dispatch, balance on delivery):</div>
              <div style="display:flex;gap:10px"><button class="btn btn-outline" style="flex:1;color:var(--sage);border-color:#C6DCCE" onclick="SfApp.payAdvance('${order.order_number}','esewa')">eSewa Advance</button><button class="btn btn-outline" style="flex:1;color:#5c2d91;border-color:var(--rule-strong)" onclick="SfApp.payAdvance('${order.order_number}','khalti')">Khalti Advance</button></div>` : ''}
            <a class="btn btn-outline" href="${esc(d.trackUrl)}" target="_blank">DELIVERY Track Order</a>
            <a class="btn btn-outline" href="${esc(d.invoiceUrl)}" target="_blank">▤ View VAT Invoice (B.S.)</a>
            <button class="btn btn-ghost" onclick="SfApp.closeAllModals()">Continue Shopping</button>
          </div>
        </div>`);
      } catch (e) {
        $('#co-err').innerHTML = `<div class="notice notice-err">${esc(e.message)}</div>`;
        btn.disabled = false; btn.textContent = t('placeOrder');
      }
    },

    async payAdvance(orderNumber, method) {
      const r = await fetch('/api/public/pay/initiate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ slug: shop.slug, orderNumber, method, purpose: 'advance' }) });
      const d = await r.json();
      if (d.redirectUrl) location.href = d.redirectUrl;
      else toast(d.error || 'Could not start advance payment');
    },

    async confirmCod(token) {
      const r = await fetch('/api/public/confirm/' + token, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ decision: 'confirm' }) });
      const d = await r.json();
      $('#sf-confirm-feedback').innerHTML = `<div class="notice ${d.ok ? 'notice-ok' : 'notice-err'}">${esc(d.message || d.error)}</div>`;
    },

    async showQrPayment(order) {
      const merchantName = shop.manual_qr_name || shop.name;
      const qrPayload = `FONEPAY://PAY?merchant=${encodeURIComponent(merchantName)}&phone=${encodeURIComponent(shop.phone || '')}&order=${encodeURIComponent(order.order_number)}&amount=${order.due_amount}`;
      let qrUrl = shop.manual_qr_url;
      if (!qrUrl) {
        const r = await fetch('/api/public/qr-code?text=' + encodeURIComponent(qrPayload));
        qrUrl = (await r.json()).dataUrl;
      }
      this.openModal(`<h3 style="margin:0 0 6px">Pay with FonePay / Bank QR</h3>
        <p class="small muted">Order <b>${esc(order.order_number)}</b> • Scan to pay <b style="color:${shop.primary_color};font-size:18px">${money(order.due_amount)}</b></p>
        <div style="text-align:center;background:var(--surface-2);padding:16px;border-radius:14px;margin:14px 0">
          <img src="${esc(qrUrl)}" style="width:230px;height:230px;object-fit:contain;background:#fff;padding:8px;border-radius:4px" alt="QR">
          <div class="small" style="margin-top:8px"><b>${esc(merchantName)}</b> ${shop.phone ? '• ' + esc(shop.phone) : ''}</div>
        </div>
        <div class="form-stack">
          <div><label class="label">Transaction Ref / ID (from your wallet app)</label><input class="input" id="qr-ref" placeholder="e.g. TXN93847721"></div>
          <div><label class="label">Upload Payment Screenshot (optional)</label><input type="file" id="qr-file" class="input" accept="image/*"></div>
          <div id="qr-msg"></div>
          <button class="btn btn-primary btn-lg" onclick="SfApp.submitQrProof('${order.order_number}', this)">Submit Payment Proof</button>
          <a class="btn btn-ghost" href="${esc(location.origin + '/track?order=' + encodeURIComponent(order.order_number))}" target="_blank">Track Order Later</a>
        </div>`);
    },

    async submitQrProof(orderNumber, btn) {
      const ref = $('#qr-ref').value.trim();
      const fileEl = $('#qr-file');
      let proofBase64 = '';
      if (fileEl.files && fileEl.files[0]) {
        proofBase64 = await new Promise(res => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(fileEl.files[0]); });
      }
      btn.disabled = true; btn.textContent = 'Submitting…';
      const r = await fetch('/api/public/pay/manual-submit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ slug: shop.slug, orderNumber, method: 'qr', ref, proofBase64 }) });
      const d = await r.json();
      $('#qr-msg').innerHTML = `<div class="notice ${d.ok ? 'notice-ok' : 'notice-err'}">${esc(d.message || d.error)}</div>`;
      btn.textContent = d.ok ? '✓ Submitted for Verification' : 'Try Again';
    }
  };

  async function init() {
    try {
      const r = await fetch('/api/meta/districts');
      const d = await r.json();
      state.districts = d.districts || [];
    } catch {}
    applyI18n();
    saveCart();
    const qs = new URLSearchParams(location.search);
    const autoCoupon = qs.get('coupon');
    if (autoCoupon) {
      state.coupon = { code: autoCoupon.toUpperCase(), discount: 0, message: 'Coupon ' + autoCoupon.toUpperCase() + ' will be applied at checkout' };
      toast('Promo code ' + autoCoupon.toUpperCase() + ' ready — add items & apply at checkout!');
    }
  }
  init();
})();
