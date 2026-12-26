(function () {
  const state = {
    shop: null, products: [], categories: [], catId: 0, q: '',
    cart: [], pm: 'cash', voice: localStorage.getItem('pos_voice') !== 'off',
    syncing: false, stream: null, scanTimer: null
  };
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = n => 'Rs ' + Math.round(Number(n || 0)).toLocaleString();

  function shopId() { return state.shop ? state.shop.id : Number(localStorage.getItem('zal_shop_id') || 1); }
  function outboxKey() { return 'pos_outbox_' + shopId(); }
  function getOutbox() { try { return JSON.parse(localStorage.getItem(outboxKey()) || '[]'); } catch { return []; } }
  function setOutbox(list) { localStorage.setItem(outboxKey(), JSON.stringify(list)); updateNetBadge(); }

  function toast(msg) {
    const el = $('#toast'); el.textContent = msg; el.classList.add('show');
    setTimeout(() => el.classList.remove('show'), 2600);
  }

  function uuid() {
    return crypto.randomUUID ? crypto.randomUUID() : 'op-' + Date.now() + '-' + Math.random().toString(36).slice(2, 9);
  }

  async function api(url, opts = {}) {
    const res = await fetch(url, { ...opts, headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) } });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Request failed');
    return data;
  }

  function updateNetBadge() {
    const ob = getOutbox().length;
    const b = $('#net-badge');
    if (navigator.onLine) {
      b.style.background = ob ? 'var(--accent)' : 'var(--sage)';
      b.style.color = ob ? '#F1C9DA' : '#6ee7b7';
      b.textContent = ob ? `↻ Online • ${ob} pending (Sync Now)` : '● Online • All Synced';
    } else {
      b.style.background = '#78350f'; b.style.color = 'var(--ochre-soft)';
      b.textContent = `↗ OFFLINE • ${ob} queued locally`;
    }
  }

  function beep(freq = 880, dur = 0.09) {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const o = ctx.createOscillator(); const g = ctx.createGain();
      o.frequency.value = freq; o.type = 'sine'; g.gain.value = 0.12;
      o.connect(g); g.connect(ctx.destination); o.start();
      setTimeout(() => { o.stop(); ctx.close(); }, dur * 1000);
    } catch {}
  }

  function speak(text) {
    if (!state.voice || !window.speechSynthesis) return;
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'en-IN'; u.rate = 1.0; u.volume = 1;
      window.speechSynthesis.speak(u);
    } catch {}
  }

  function renderProducts() {
    const list = state.products.filter(p =>
      (!state.catId || p.category_id === state.catId) &&
      (!state.q || p.title.toLowerCase().includes(state.q.toLowerCase()) || (p.barcode || '').includes(state.q) || (p.sku || '').toLowerCase().includes(state.q.toLowerCase()))
    );
    $('#pos-products').innerHTML = list.map(p => `
      <button class="pos-product" onclick="Pos.addToCart(${p.id})">
        <img src="${esc((p.images && p.images[0]) || '/product-art/p.svg')}" alt="">
        <div style="padding:9px 10px">
          <div style="font-size:12.5px;font-weight:700;height:34px;overflow:hidden;line-height:1.3">${esc(p.title)}</div>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-top:6px"><b style="color:var(--brass);font-size:14px">${money(p.price)}</b><span class="small" style="color:${p.stock <= 5 ? 'var(--oxblood)' : '#9E978A'}">stk ${p.stock}</span></div>
        </div>
      </button>`).join('') || '<p style="color:#9E978A;padding:12px">No products matched.</p>';

    const cats = [{ id: 0, name: 'All' }, ...state.categories];
    $('#pos-cats').innerHTML = cats.map(c => `<button class="btn btn-sm ${state.catId === c.id ? 'btn-primary' : 'btn-outline'}" style="white-space:nowrap;${state.catId !== c.id ? 'background:var(--ink);color:var(--rule-strong);border-color:var(--ink-2)' : ''}" onclick="Pos.setCat(${c.id})">${esc(c.name)}</button>`).join('');
  }

  function cartCalc() {
    const sub = state.cart.reduce((s, i) => s + i.price * i.qty, 0);
    const disc = Math.min(sub, Math.max(0, Number($('#pos-discount').value || 0)));
    const vat = state.shop && state.shop.vat_enabled ? Math.round((sub - disc) * Number(state.shop.vat_rate || 13) / 100) : 0;
    const total = sub - disc + vat;
    const received = Number($('#pos-tender').value || 0);
    const change = state.pm === 'cash' && received >= total ? received - total : 0;
    return { sub, disc, vat, total, received, change };
  }

  window.Pos = {
    async init() {
      try {
        const me = await api('/api/auth/me');
        if (!me.user) { location.href = '/login?next=/pos'; return; }
        const shops = me.shops || [];
        const wantId = Number(localStorage.getItem('zal_shop_id'));
        const shop = shops.find(s => s.id === wantId) || shops[0];
        if (!shop) { location.href = '/dashboard'; return; }
        state.shop = shop;
        $('#pos-shop-name').textContent = shop.name + ' — Counter';
        localStorage.setItem('zal_shop_id', String(shop.id));
      } catch (e) {
        // Offline fallback using last cached shop
        const cached = localStorage.getItem('pos_cached_shop');
        if (cached) state.shop = JSON.parse(cached);
        else { toast('Login required for first POS load'); setTimeout(() => location.href = '/login?next=/pos', 1200); return; }
      }
      if (state.shop) localStorage.setItem('pos_cached_shop', JSON.stringify(state.shop));
      await this.loadProducts(true);
      try { state.categories = (await api('/api/categories')).categories; } catch {}
      renderProducts();
      this.renderCart();
      updateNetBadge();
      setTimeout(() => $('#pos-search').focus(), 200);
      setInterval(() => { if (navigator.onLine && getOutbox().length) this.syncOutbox(); }, 15000);
      window.addEventListener('online', () => { updateNetBadge(); this.syncOutbox(); });
      window.addEventListener('offline', updateNetBadge);

      $('#pos-search').addEventListener('keydown', e => {
        if (e.key === 'Enter') {
          e.preventDefault();
          const exact = state.products.find(p => p.barcode === $('#pos-search').value.trim() || p.sku.toLowerCase() === $('#pos-search').value.trim().toLowerCase());
          if (exact) { this.addToCart(exact.id); $('#pos-search').value = ''; state.q = ''; renderProducts(); }
          else { state.q = $('#pos-search').value.trim(); this.search(); const first = state.products.find(p => p.title.toLowerCase().includes(state.q.toLowerCase())); if (first) { this.addToCart(first.id); $('#pos-search').value = ''; state.q = ''; renderProducts(); } }
        }
      });
      document.addEventListener('keydown', e => {
        if (e.key === 'F2') { e.preventDefault(); this.checkout(); }
        if (e.key === 'F3') { e.preventDefault(); $('#pos-search').focus(); }
        if (e.key === 'F4') { e.preventDefault(); this.clearCart(); }
      });
    },

    async loadProducts(silent = false) {
      try {
        const d = await api('/api/products');
        state.products = d.products.filter(p => p.status === 'active');
        try { localStorage.setItem('pos_products_' + shopId(), JSON.stringify(state.products)); } catch {}
      } catch (e) {
        try { state.products = JSON.parse(localStorage.getItem('pos_products_' + shopId()) || '[]'); } catch { state.products = []; }
        if (!silent) toast('Using cached offline product list');
      }
    },
    search() { state.q = $('#pos-search').value.trim(); this.loadProducts().then(() => { renderProducts(); $('#pos-search').focus(); }); },
    setCat(id) { state.catId = id; renderProducts(); },

    addToCart(id) {
      const p = state.products.find(x => x.id === id);
      if (!p) return;
      const line = state.cart.find(i => i.id === id);
      if (line) line.qty += 1;
      else state.cart.push({ id: p.id, title: p.title, price: p.price, qty: 1, variant: '' });
      beep(990, 0.05);
      this.renderCart();
    },
    changeQty(id, delta) {
      const l = state.cart.find(i => i.id === id);
      if (!l) return;
      l.qty += delta;
      if (l.qty <= 0) state.cart = state.cart.filter(i => i.id !== id);
      this.renderCart();
    },
    clearCart() { state.cart = []; $('#pos-discount').value = 0; $('#pos-tender').value = ''; $('#pos-cust-info').textContent = ''; this.renderCart(); },
    setPm(pm) {
      state.pm = pm;
      document.querySelectorAll('.pos-pay-method').forEach(b => b.classList.toggle('active', b.dataset.pm === pm));
      $('#pos-tender-wrap').style.display = pm === 'cash' ? 'block' : 'none';
      this.renderCart();
    },
    renderCart() {
      $('#pos-cart-lines').innerHTML = state.cart.length ? state.cart.map(i => `
        <div class="pos-cart-line">
          <div style="flex:1;min-width:0"><b style="display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(i.title)}</b><small style="color:#9E978A">${money(i.price)} × ${i.qty}</small></div>
          <div style="display:flex;align-items:center;gap:4px">
            <button class="btn btn-sm btn-outline" style="padding:2px 8px;background:var(--ink);color:#fff" onclick="Pos.changeQty(${i.id},-1)">−</button>
            <b style="width:22px;text-align:center">${i.qty}</b>
            <button class="btn btn-sm btn-outline" style="padding:2px 8px;background:var(--ink);color:#fff" onclick="Pos.changeQty(${i.id},1)">+</button>
          </div>
        </div>`).join('') : '<div style="text-align:center;color:var(--ink-3);padding:30px 10px">Tap products on left or scan barcode to start a sale</div>';

      const c = cartCalc();
      $('#pos-sub').textContent = money(c.sub);
      $('#pos-disc').textContent = money(c.disc);
      $('#pos-total').textContent = money(Math.round(c.total));
      const cl = $('#pos-change-line');
      if (state.pm === 'cash' && $('#pos-tender').value !== '' && c.change > 0) { cl.style.display = 'flex'; $('#pos-change').textContent = money(Math.round(c.change)); }
      else cl.style.display = 'none';
    },

    async lookupCustomer() {
      const phone = $('#pos-cust-phone').value.trim();
      if (phone.length < 10) return;
      try {
        const d = await api('/api/customers');
        const c = d.customers.find(x => x.phone === phone || x.phone.endsWith(phone.slice(-9)));
        if (c) {
          $('#pos-cust-name').value = c.name;
          $('#pos-cust-info').innerHTML = `Customer found: <b>${esc(c.name)}</b> • Khata balance Rs ${c.khata_balance.toLocaleString()} • Credit limit Rs ${c.credit_limit.toLocaleString()}`;
        } else {
          $('#pos-cust-info').textContent = 'New phone number — new customer profile will be created automatically.';
        }
      } catch {}
    },

    async checkout() {
      if (!state.cart.length) return toast('Cart is empty');
      if (!navigator.onLine) return this.checkoutOffline();
      const c = cartCalc();
      const clientUuid = uuid();
      const payload = {
        clientUuid, items: state.cart.map(i => ({ productId: i.id, qty: i.qty })),
        customerName: $('#pos-cust-name').value.trim() || 'Walk-in Customer', customerPhone: $('#pos-cust-phone').value.trim(),
        paymentMethod: state.pm, flatDiscount: c.disc, amountReceived: c.received || c.total,
        payLater: false, payNow: state.pm !== 'udharo'
      };
      const btn = $('#pos-pay-btn'); btn.disabled = true; btn.textContent = 'Processing…';
      try {
        const d = await api('/api/pos/checkout', { method: 'POST', body: JSON.stringify(payload) });
        this.onSaleComplete(d.order, d.change || c.change, false);
      } catch (e) {
        if (e.message === 'Failed to fetch') this.checkoutOffline();
        else toast('Error: ' + e.message);
      } finally {
        btn.disabled = false; btn.textContent = 'Charge Now (F2) →';
      }
    },

    checkoutOffline() {
      const c = cartCalc();
      const clientUuid = uuid();
      const itemsSnapshot = state.cart.map(i => {
        const p = state.products.find(x => x.id === i.id);
        if (p && p.track_stock) p.stock -= i.qty;
        return { productId: i.id, title: i.title, qty: i.qty, price: i.price, total: i.price * i.qty };
      });
      const payload = {
        clientUuid, items: state.cart.map(i => ({ productId: i.id, qty: i.qty })),
        customerName: $('#pos-cust-name').value.trim() || 'Walk-in Customer', customerPhone: $('#pos-cust-phone').value.trim(),
        paymentMethod: state.pm, flatDiscount: c.disc, amountReceived: c.received || c.total
      };
      const ob = getOutbox();
      ob.push({ clientUuid, payload, queuedAt: new Date().toISOString() });
      setOutbox(ob);
      const fakeOrder = {
        order_number: 'OFF-' + clientUuid.slice(0, 6).toUpperCase(), bs_label: new Date().toLocaleDateString(),
        items: itemsSnapshot, subtotal: c.sub, discount: c.disc, tax: c.vat, total: c.total,
        amount_paid: state.pm === 'udharo' ? 0 : c.total, payment_method: state.pm, offline: true
      };
      this.onSaleComplete(fakeOrder, state.pm === 'cash' ? c.change : 0, true);
    },

    onSaleComplete(order, change, offline) {
      beep(1320, 0.12); setTimeout(() => beep(1760, 0.14), 130);
      speak(state.pm === 'udharo' ? 'Udharo recorded for ' + (order.shipping_name || 'customer') : (state.pm === 'cash' ? 'Cash received. ' + money(order.total) : 'Payment received ' + money(order.total) + ' rupees'));

      // Reduce local stock immediately for snappy UI
      if (!offline) {
        for (const it of order.items) {
          const p = state.products.find(x => x.id === it.product_id);
          if (p) p.stock = Math.max(0, p.stock - it.qty);
        }
      }
      renderProducts();

      const payLabel = { cash: 'Cash', esewa: 'eSewa', khalti: 'Khalti', qr: 'FonePay QR', udharo: 'Udharo (Credit)', cod: 'COD' }[order.payment_method] || order.payment_method;
      $('#pos-modal').innerHTML = `<div class="receipt-paper" id="receipt-print-area">
        <div style="text-align:center;border-bottom:1px dashed #000;padding-bottom:8px;margin-bottom:8px">
          <b style="font-size:16px">${esc(state.shop ? state.shop.name : 'Store')}</b><br>
          ${esc((state.shop && state.shop.address) || '')} • ${esc((state.shop && state.shop.phone) || '')}<br>
          ${state.shop && state.shop.pan_number ? `PAN: ${esc(state.shop.pan_number)}` : ''}
        </div>
        <div><b>Bill No:</b> ${esc(order.order_number)} ${order.offline ? '<b style="color:var(--ochre)">[OFFLINE]</b>' : ''}</div>
        <div><b>Date:</b> ${new Date().toLocaleString()}</div>
        <div><b>Cashier:</b> Counter POS • <b>Pay:</b> ${esc(payLabel)}</div>
        <table style="width:100%;border-collapse:collapse;margin:10px 0;border-top:1px solid #000">
          ${order.items.map(i => `<tr><td style="padding:4px 0">${esc(i.title)}<br><small>${i.qty} × ${money(i.price)}</small></td><td style="text-align:right;vertical-align:top;padding-top:4px">${money(i.total)}</td></tr>`).join('')}
        </table>
        <div style="border-top:1px dashed #000;padding-top:6px">
          <div style="display:flex;justify-content:space-between"><span>Subtotal</span><span>${money(order.subtotal)}</span></div>
          ${order.discount ? `<div style="display:flex;justify-content:space-between"><span>Discount</span><span>-${money(order.discount)}</span></div>` : ''}
          ${order.tax ? `<div style="display:flex;justify-content:space-between"><span>VAT</span><span>${money(order.tax)}</span></div>` : ''}
          <div style="display:flex;justify-content:space-between;font-size:16px;font-weight:800;border-top:1px solid #000;margin-top:4px;padding-top:4px"><span>TOTAL</span><span>${money(order.total)}</span></div>
          ${payLabel !== 'Udharo (Credit)' ? `<div style="display:flex;justify-content:space-between"><span>Paid</span><span>${money(order.amount_paid || order.total)}</span></div>` : '<div style="display:flex;justify-content:space-between"><span>Added to Udharo Khata</span><b>' + money(order.total) + '</b></div>'}
          ${change > 0 ? `<div style="display:flex;justify-content:space-between;font-size:15px;font-weight:800"><span>CHANGE</span><span>${money(change)}</span></div>` : ''}
        </div>
        <div style="text-align:center;margin-top:12px;border-top:1px dashed #000;padding-top:8px">Thank you for shopping!<br>Powered by SHREEM POS</div>
      </div>
      <div style="display:flex;gap:10px;justify-content:center;margin-top:16px">
        <button class="btn btn-outline" onclick="window.print()">PRINT Print 80mm Receipt</button>
        <a class="btn btn-outline" href="/invoice/${order.id || 0}" ${order.offline ? 'onclick="alert(\'Online invoice will be available after sync.\');return false"' : 'target="_blank"'}>Full Tax Invoice</a>
        <button class="btn btn-success" onclick="Pos.closeModal()">New Sale (Enter)</button>
      </div>`;
      $('#pos-modal-backdrop').classList.add('open');
      $('#pos-modal').classList.add('open');
      this.clearCart();
      renderProducts();
    },

    async syncOutbox() {
      if (state.syncing) return;
      const ob = getOutbox();
      if (!ob.length || !navigator.onLine) { updateNetBadge(); return; }
      state.syncing = true;
      try {
        const d = await api('/api/pos/offline-sync', { method: 'POST', body: JSON.stringify({ operations: ob }) });
        const okIds = new Set(d.results.filter(r => r.ok).map(r => r.clientUuid));
        const errs = d.results.filter(r => !r.ok);
        const remaining = getOutbox().filter(o => !okIds.has(o.clientUuid));
        setOutbox(remaining);
        if (okIds.size) { toast(`Synced ${okIds.size} offline sale(s) to cloud/database!`); await this.loadProducts(true); renderProducts(); }
        if (errs.length) toast(`${errs.length} offline sale(s) need review: ${errs[0].error}`);
      } catch (e) { updateNetBadge(); }
      state.syncing = false;
    },

    toggleVoice() {
      state.voice = !state.voice;
      localStorage.setItem('pos_voice', state.voice ? 'on' : 'off');
      $('#voice-btn').textContent = state.voice ? 'SOUND Voice On' : 'MUTE Voice Off';
      if (state.voice) speak('Voice alerts enabled');
    },

    async shiftsModal() {
      try {
        const d = await api('/api/pos/shifts');
        const cur = d.current;
        $('#pos-modal').innerHTML = `<h3 style="margin:0 0 10px;color:#fff">CASH Cash Drawer Shift</h3>
          ${cur ? `<div class="notice notice-ok">Shift open since ${new Date(cur.opened_at).toLocaleTimeString()} • Opening float Rs ${cur.opening_cash.toLocaleString()}</div>
            <label class="label" style="color:var(--rule-strong)">Counted cash in drawer now (Rs)</label>
            <input id="close-cash" type="number" class="input" placeholder="Count physical notes">
            <button class="btn btn-danger" style="margin-top:14px" onclick="Pos.closeShift()">Close Shift & Reconcile</button>`
          : `<label class="label" style="color:var(--rule-strong)">Opening Cash Float in Drawer (Rs)</label>
            <input id="open-cash" type="number" value="2000" class="input">
            <button class="btn btn-success" style="margin-top:14px" onclick="Pos.openShift()">Open Shift</button>`}
          <h4 style="color:var(--rule-strong);margin:20px 0 8px">Recent Shifts</h4>
          ${(d.history || []).map(h => `<div style="color:var(--rule-strong);font-size:12.5px;padding:6px 0;border-bottom:1px solid var(--ink-2)">#${h.id} • ${h.status} • Sales ${money(h.sales_total)} (${h.order_count}) • Expected cash Rs ${h.expected_cash} • Counted Rs ${h.counted_cash}</div>`).join('') || '<p class="muted small">No shifts recorded yet.</p>'}
          <button class="btn btn-outline" style="margin-top:14px" onclick="Pos.closeModal()">Close</button>`;
        $('#pos-modal-backdrop').classList.add('open');
        $('#pos-modal').classList.add('open');
      } catch (e) { toast(e.message); }
    },
    async openShift() {
      try {
        await api('/api/pos/shifts/open', { method: 'POST', body: JSON.stringify({ openingCash: Number($('#open-cash').value || 0) }) });
        this.closeModal(); toast('Shift opened!');
      } catch (e) { toast(e.message); }
    },
    async closeShift() {
      try {
        const d = await api('/api/pos/shifts/close', { method: 'POST', body: JSON.stringify({ countedCash: Number($('#close-cash').value || 0) }) });
        alert(`Shift closed!\nExpected cash: Rs ${d.shift.expected_cash}\nCounted cash: Rs ${d.shift.counted_cash}\nDifference: Rs ${d.difference}`);
        this.closeModal();
      } catch (e) { toast(e.message); }
    },

    async cameraModal() {
      $('#pos-modal').innerHTML = `<h3 style="margin:0 0 10px;color:#fff">SCAN Camera Barcode Scanner</h3>
        <video id="cam-view" autoplay playsinline style="width:100%;border-radius:4px;background:#000;max-height:260px"></video>
        <p class="small" style="color:#9E978A;margin-top:8px">Point camera at a product barcode. Barcode scanning works natively on Chrome/Edge with BarcodeDetector API.</p>
        <label class="label" style="color:var(--rule-strong)">Or type barcode manually:</label>
        <div style="display:flex;gap:8px"><input id="manual-bc" class="input" placeholder="Barcode / SKU" onkeydown="if(event.key==='Enter')Pos.addBarcode(document.getElementById('manual-bc').value)"><button class="btn btn-primary" onclick="Pos.addBarcode(document.getElementById('manual-bc').value)">Add</button></div>
        <div id="scan-msg" class="small" style="color:var(--sage);margin-top:8px"></div>
        <button class="btn btn-outline" style="margin-top:10px" onclick="Pos.closeModal()">Close Scanner</button>`;
      $('#pos-modal-backdrop').classList.add('open');
      $('#pos-modal').classList.add('open');
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        state.stream = stream;
        const vid = document.getElementById('cam-view');
        vid.srcObject = stream;
        if ('BarcodeDetector' in window) {
          const det = new BarcodeDetector({ formats: ['ean_13', 'ean_8', 'code_128', 'qr_code', 'upc_a'] });
          state.scanTimer = setInterval(async () => {
            if (!vid.videoWidth) return;
            try {
              const codes = await det.detect(vid);
              if (codes.length) {
                const val = codes[0].rawValue;
                $('#scan-msg').textContent = 'Scanned: ' + val;
                this.addBarcode(val);
                beep(1200, 0.08);
              }
            } catch {}
          }, 700);
        }
      } catch (e) {
        document.getElementById('scan-msg').innerHTML = '<span style="color:var(--ochre)">Camera unavailable or permission denied — type barcode above.</span>';
      }
    },
    addBarcode(code) {
      code = String(code || '').trim();
      if (!code) return;
      const p = state.products.find(x => x.barcode === code || x.sku.toLowerCase() === code.toLowerCase());
      if (p) { this.addToCart(p.id); $('#scan-msg').innerHTML = `<span style="color:var(--sage)">Added: ${esc(p.title)} (${money(p.price)})</span>`; }
      else { $('#scan-msg').innerHTML = `<span style="color:var(--oxblood)">No product found for "${esc(code)}"</span>`; }
    },
    closeModal() {
      if (state.stream) { state.stream.getTracks().forEach(t => t.stop()); state.stream = null; }
      if (state.scanTimer) { clearInterval(state.scanTimer); state.scanTimer = null; }
      $('#pos-modal-backdrop').classList.remove('open');
      $('#pos-modal').classList.remove('open');
    }
  };

  document.addEventListener('keydown', e => {
    if (e.key === 'Enter' && document.getElementById('pos-modal').classList.contains('open') && document.getElementById('receipt-print-area')) Pos.closeModal();
  });

  Pos.init();
})();
