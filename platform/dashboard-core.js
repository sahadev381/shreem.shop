const TABS = {};
const App = {
  user: null, shops: [], shop: null, shopId: Number(localStorage.getItem('zal_shop_id') || 0),
  districts: [], categories: [], ordersCache: [], productsCache: [], customersCache: [], inboxCache: [], selectedInboxId: null,

  async init() {
    try {
      const r = await fetch('/api/auth/me');
      const me = await r.json();
      if (!me.user) { location.href = '/login?next=' + encodeURIComponent('/dashboard' + location.hash); return; }
      this.user = me.user;
      this.shops = me.shops || [];
      const qs = new URLSearchParams(location.search);
      const qShop = Number(qs.get('shop') || 0);
      if (qShop) this.shopId = qShop;
      if (!this.shops.length && !this.user.is_superadmin) { location.href = '/login'; return; }
      if (!this.shops.some(s => s.id === this.shopId) && !this.user.is_superadmin) this.shopId = this.shops[0].id;
      if (!this.shopId) this.shopId = this.shops[0] ? this.shops[0].id : 0;
      localStorage.setItem('zal_shop_id', String(this.shopId));
      if (this.user.is_superadmin) {
        const nav = document.getElementById('dash-nav');
        if (nav && !document.getElementById('nav-saas-hq')) {
          const a = document.createElement('a');
          a.id = 'nav-saas-hq'; a.href = '/saas';
          a.style.cssText = 'background:var(--night-2);color:var(--brass);border:1px solid rgba(185,153,98,.45);margin-top:8px;font-weight:600';
          a.innerHTML = '<svg class="ico"><use href="/icons.svg#i-building"/></svg><span style="flex:1">SaaS Super Admin HQ</span>↗';
          nav.appendChild(a);
        }
      }
      if (!document.getElementById('nav-support-link')) {
        const nav = document.getElementById('dash-nav');
        const a = document.createElement('a');
        a.href = 'javascript:void(0)'; a.id = 'nav-support-link';
        a.innerHTML = '<svg class="ico"><use href="/icons.svg#i-support"/></svg>Support & Helpdesk';
        a.onclick = () => App.openSupportModal();
        nav.appendChild(a);
      }
      this.populateShopSwitcher();
      try {
        const meta = await this.api('/api/meta/districts');
        this.districts = meta.districts;
        if (meta.bsToday) document.getElementById('bs-today-badge').textContent = 'B.S. ' + meta.bsToday;
      } catch {}
      await this.loadShopHeader();
      window.addEventListener('hashchange', () => this.route());
      await this.route();
    } catch (e) {
      document.getElementById('view').innerHTML = `<div class="card"><h3>Failed to load dashboard</h3><p>${esc(e.message)}</p><a class="btn btn-primary" href="/login">Sign in</a></div>`;
    }
  },

  populateShopSwitcher() {
    const sel = document.getElementById('shop-switcher');
    sel.innerHTML = this.shops.map(s => `<option value="${s.id}" ${s.id === this.shopId ? 'selected' : ''}>${esc(s.name)}</option>`).join('');
    const link = document.getElementById('nav-store-link');
    const cur = this.shops.find(s => s.id === this.shopId) || this.shops[0];
    if (cur) link.href = '/s/' + cur.slug;
  },

  switchShop(id) {
    this.shopId = id; localStorage.setItem('zal_shop_id', String(id));
    this.populateShopSwitcher();
    this.loadShopHeader().then(() => this.route());
  },

  async loadShopHeader() {
    const d = await this.api('/api/shop/current');
    this.shop = d.shop;
    this.features = d.features || {};
    if (!this.shops.some(s => s.id === this.shop.id)) {
      this.shops.push({ ...this.shop, my_role: 'owner' });
      this.populateShopSwitcher();
    }
    try {
      const sum = await this.api('/api/dashboard/summary');
      const pend = (sum.byStatus || []).filter(x => ['pending', 'awaiting_verification', 'confirmed'].includes(x.status)).reduce((s, x) => s + Number(x.count), 0);
      const el = document.getElementById('nav-orders-count');
      if (pend) { el.textContent = pend; el.style.display = ''; } else el.style.display = 'none';
      if (sum.codHolds) document.getElementById('notif-dot').style.display = '';
    } catch {}
    this.renderPlatformBanner();
  },

  async renderPlatformBanner() {
    const topbar = document.querySelector('.dash-topbar');
    if (!topbar) return;
    let wrap = document.getElementById('platform-banner-wrap');
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.id = 'platform-banner-wrap';
      wrap.style.cssText = 'padding:0 26px;margin-top:14px;max-width:1400px';
      topbar.parentNode.insertBefore(wrap, topbar.nextSibling);
    }
    const parts = [];
    if (this.user && this.user.is_superadmin) {
      parts.push(`<div class="card" style="padding:10px 14px;margin-bottom:10px;background:var(--surface-2);border-left:3px solid var(--brass);display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;font-size:13px">
        <span class="mono" style="font-size:11px;letter-spacing:.06em"><b>PLATFORM VIEW</b> — managing <b>${esc(this.shop ? this.shop.name : '')}</b></span>
        <a href="/saas" class="btn btn-sm btn-outline">Return to SaaS HQ</a></div>`);
    }
    try {
      const r = await fetch('/api/platform/announcements', { headers: { 'X-Shop-Id': String(this.shopId) } });
      if (r.ok) {
        const p = await r.json();
        if (p.maintenanceMode) parts.push(`<div class="card notice notice-warn" style="padding:10px 14px;margin-bottom:10px"><b>MAINTENANCE</b> — ${esc(p.maintenanceMessage)}</div>`);
        for (const a of (p.announcements || [])) {
          const cls = a.kind === 'warning' ? 'notice-warn' : a.kind === 'promo' ? 'notice-ok' : a.kind === 'maintenance' ? 'notice-err' : 'notice-info';
          parts.push(`<div class="card notice ${cls}" style="padding:10px 14px;margin-bottom:10px"><b>${esc(a.title)}</b> — ${esc(a.body)}</div>`);
        }
        if (this.shop && (this.shop.status !== 'active' || this.shop.subscription_status === 'past_due')) {
          parts.push(`<div class="card notice notice-err" style="padding:10px 14px;margin-bottom:10px"><b>ACCOUNT RESTRICTED</b> — Store status is <b>${esc(this.shop.status)}</b> / subscription <b>${esc(this.shop.subscription_status)}</b>. Contact support to restore storefront orders.</div>`);
        }
      }
    } catch {}
    wrap.innerHTML = parts.join('');
  },

  renderLockedFeature(view, featureKey, message) {
    const labels = { cod_shield: 'COD Risk Shield', khata: 'Digital Udharo Khata', inbox_ai: 'Social Inbox AI', live_studio: 'Live Order Studio', copilot: 'Pasal AI Copilot', affiliates: 'Sathi Reseller Network', headless_api: 'Headless API & Webhooks', custom_domain: 'Custom Domain Connect' };
    view.innerHTML = `<div class="card card-ruled" style="max-width:560px;margin:30px auto;text-align:center;padding:36px">
      <svg class="ico" style="width:30px;height:30px;color:var(--accent);margin-bottom:12px"><use href="/icons.svg#i-lock"/></svg>
      <div class="eyebrow">Feature Locked</div>
      <h3 style="margin:6px 0 8px;font-family:var(--font-display);font-size:24px">${esc(labels[featureKey] || featureKey)}</h3>
      <p class="muted" style="margin:0">${esc(message || 'This feature is not enabled on your current plan. Upgrade your subscription or contact platform support to enable it.')}</p>
      <div style="display:flex;gap:10px;justify-content:center;margin-top:20px;flex-wrap:wrap">
        <a class="btn btn-primary" href="#billing">View Plans & Upgrade</a>
        <button class="btn btn-outline" onclick="App.openSupportModal('Plan upgrade / feature request')">Contact Support</button>
        ${this.user && this.user.is_superadmin ? `<button class="btn btn-success" onclick="App.superadminEnableFeature('${featureKey}')">Enable for this shop</button>` : ''}
      </div></div>`;
  },

  async superadminEnableFeature(key) {
    try {
      await this.api('/api/saas/shops/' + this.shopId + '/features', { method: 'POST', body: { features: { [key]: true } } });
      this.toast('Feature enabled for this shop');
      await this.loadShopHeader();
      this.route();
    } catch (e) { this.toast(e.message); }
  },

  async openSupportModal(prefill = '') {
    try {
      const d = await this.api('/api/support/tickets');
      const rows = d.tickets || [];
      this.openModal(`<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px"><h3 style="margin:0;font-family:var(--font-display);font-size:21px">Platform Support Helpdesk</h3><button class="btn btn-sm btn-outline" onclick="App.closeModal()">Close</button></div>
        <div class="card" style="background:var(--surface-2);margin-bottom:14px;padding:14px">
          <b class="small">Create New Support Ticket</b>
          <input id="tk-subject" class="input" placeholder="Subject (e.g., Payment gateway setup help)" style="margin:8px 0" value="${esc(prefill)}">
          <div style="display:flex;gap:8px;margin-bottom:8px">
            <select id="tk-category" class="select"><option value="general">General</option><option value="payments">Payments</option><option value="technical">Technical</option><option value="billing">Billing</option><option value="feature_request">Feature Request</option></select>
            <select id="tk-priority" class="select"><option value="normal">Normal</option><option value="high">High</option><option value="low">Low</option><option value="urgent">Urgent</option></select>
          </div>
          <textarea id="tk-body" class="input" rows="2" placeholder="Describe your issue in detail…"></textarea>
          <button class="btn btn-primary btn-sm" style="margin-top:8px" onclick="App.submitTicket()">Submit Ticket</button>
        </div>
        <b class="small">My Tickets (${rows.length})</b>
        <div style="margin-top:8px;display:flex;flex-direction:column;gap:8px;max-height:260px;overflow-y:auto">
          ${rows.length ? rows.map(t => `<div class="card" style="padding:10px 12px;cursor:pointer" onclick="App.viewTicket(${t.id})">
            <div style="display:flex;justify-content:space-between;gap:8px"><b style="font-size:13px">#${t.id} ${esc(t.subject)}</b><span class="badge ${t.status === 'resolved' ? 'badge-green' : t.status === 'in_progress' ? 'badge-blue' : 'badge-amber'}">${esc(t.status)}</span></div>
            <div class="small muted" style="margin-top:4px">${esc(t.category)} • ${t.replyCount} messages</div>
          </div>`).join('') : '<div class="small muted" style="padding:12px;text-align:center">No tickets yet.</div>'}
        </div>`, true);
    } catch (e) { this.toast(e.message); }
  },

  async submitTicket() {
    try {
      await this.api('/api/support/tickets', { method: 'POST', body: { subject: document.getElementById('tk-subject').value, body: document.getElementById('tk-body').value, category: document.getElementById('tk-category').value, priority: document.getElementById('tk-priority').value } });
      this.toast('Support ticket submitted — SHREEM team will reply shortly');
      this.openSupportModal();
    } catch (e) { this.toast(e.message); }
  },

  async viewTicket(id) {
    try {
      const d = await this.api('/api/support/tickets/' + id);
      this.openModal(`<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px"><h3 style="margin:0;font-size:16px">Ticket #${d.ticket.id}: ${esc(d.ticket.subject)}</h3><button class="btn btn-sm btn-outline" onclick="App.openSupportModal()">← Back</button></div>
        <div style="max-height:320px;overflow-y:auto;display:flex;flex-direction:column;gap:8px;margin:12px 0">
          ${d.replies.map(r => `<div class="card" style="padding:10px 12px;background:${r.is_staff ? 'var(--accent-soft)' : 'var(--surface-2)'}"><div class="small"><b>${esc(r.author_name)}</b> ${r.is_staff ? '<span class="badge badge-blue">SaaS Team</span>' : ''} <span class="muted" style="margin-left:6px">${new Date(r.created_at).toLocaleString()}</span></div><div style="margin-top:4px;font-size:13.5px;white-space:pre-wrap">${esc(r.body)}</div></div>`).join('')}
        </div>
        <div style="display:flex;gap:8px"><input id="tk-reply" class="input" placeholder="Write a reply…"><button class="btn btn-primary" onclick="App.replyTicket(${d.ticket.id})">Send</button></div>`);
    } catch (e) { this.toast(e.message); }
  },

  async replyTicket(id) {
    const body = document.getElementById('tk-reply').value.trim();
    if (!body) return;
    try { await this.api('/api/support/tickets/' + id + '/reply', { method: 'POST', body: { body } }); this.viewTicket(id); } catch (e) { this.toast(e.message); }
  },

  currentTab() {
    const h = (location.hash || '#overview').replace('#', '').split('?')[0];
    return TABS[h] ? h : 'overview';
  },

  async route() {
    const key = this.currentTab();
    document.querySelectorAll('.dash-nav a[data-tab]').forEach(a => a.classList.toggle('active', a.dataset.tab === key));
    document.getElementById('topbar-title').textContent = TABS[key].title;
    const view = document.getElementById('view');
    view.innerHTML = '<div class="card muted">Loading…</div>';
    const tabFeatureMap = { 'cod-shield': 'cod_shield', khata: 'khata', inbox: 'inbox_ai', live: 'live_studio', ai: 'copilot', affiliates: 'affiliates' };
    if (this.features && tabFeatureMap[key] && this.features[tabFeatureMap[key]] === false) {
      return this.renderLockedFeature(view, tabFeatureMap[key]);
    }
    try {
      await TABS[key].render(view);
    } catch (e) {
      if (e.data && e.data.code === 'FEATURE_DISABLED') return this.renderLockedFeature(view, e.data.feature, e.message);
      view.innerHTML = `<div class="card"><h3>Could not load view</h3><p class="muted">${esc(e.message)}</p></div>`;
    }
  },

  async api(path, opts = {}) {
    const headers = { 'X-Shop-Id': String(this.shopId) };
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(path, { ...opts, headers: { ...headers, ...(opts.headers || {}) }, body: opts.body !== undefined && typeof opts.body !== 'string' ? JSON.stringify(opts.body) : opts.body });
    let data = {};
    try { data = await res.json(); } catch { data = {}; }
    if (res.status === 401 && !path.includes('/api/public/')) {
      location.href = '/login?next=/dashboard';
      throw new Error('Session expired');
    }
    if (!res.ok) { const err = new Error(data.error || `HTTP ${res.status}`); err.data = data; err.status = res.status; throw err; }
    return data;
  },

  toast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg; el.classList.add('show');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => el.classList.remove('show'), 3200);
  },

  copy(txt) {
    if (navigator.clipboard) navigator.clipboard.writeText(txt).then(() => this.toast('Copied to clipboard!')).catch(() => this.toast(txt));
    else this.toast(txt);
  },

  openModal(html, wide = false) {
    const m = document.getElementById('modal');
    m.className = 'modal open' + (wide ? ' modal-lg' : '');
    m.innerHTML = html;
    document.getElementById('modal-backdrop').classList.add('open');
  },
  closeModal() {
    document.getElementById('modal').classList.remove('open');
    document.getElementById('modal-backdrop').classList.remove('open');
  },

  async logout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    location.href = '/login';
  },

  async newShopModal() {
    const name = prompt('New store name:');
    if (!name || !name.trim()) return;
    const d = await this.api('/api/shops', { method: 'POST', body: { name: name.trim() } });
    const me = await (await fetch('/api/auth/me')).json();
    this.shops = me.shops || [];
    this.switchShop(d.shop.id);
    this.toast('Store created: ' + name);
  },

  async notificationsModal() {
    const d = await this.api('/api/notifications');
    openModalNotif(d.notifications);
  }
};

function openModalNotif(list) {
  App.openModal(`<div style="display:flex;justify-content:space-between;align-items:center"><h3 style="margin:0">Recent Notifications</h3><button class="btn btn-sm btn-outline" onclick="App.closeModal()">Close</button></div>
    <div style="margin-top:14px;max-height:420px;overflow-y:auto">${list.length ? list.map(n => `<div style="padding:10px 0;border-bottom:1px solid var(--surface-2);opacity:${n.read ? .65 : 1}"><div style="font-weight:700;font-size:13px">${esc(n.title)}</div><div class="small muted">${esc(n.body)}</div><div class="small muted" style="font-size:11px">${new Date(n.created_at).toLocaleString()}</div></div>`).join('') : '<p class="muted">No notifications yet.</p>'}</div>
    <button class="btn btn-outline btn-sm" style="margin-top:12px" onclick="App.api('/api/notifications/read-all',{method:'POST'}).then(()=>{document.getElementById('notif-dot').style.display='none';App.toast('All marked read')})">Mark all read</button>`);
}

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function money(n) { return 'Rs ' + Math.round(Number(n || 0)).toLocaleString(); }
function fmtDT(s) { return s ? new Date(s).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '-'; }

function statusBadge(s) {
  const map = {
    pending: 'badge-amber', awaiting_verification: 'badge-red', confirmed: 'badge-blue', packed: 'badge-blue',
    shipped: 'badge-blue', delivered: 'badge-green', cancelled: 'badge-gray', returned: 'badge-red'
  };
  const label = { awaiting_verification: '◇ Verify COD' }[s] || s;
  return `<span class="badge ${map[s] || 'badge-gray'}">${esc(String(label).toUpperCase())}</span>`;
}
function payBadge(p) {
  const m = { paid: 'badge-green', unpaid: 'badge-amber', partial_advance: 'badge-blue', refund_due: 'badge-red' };
  return `<span class="badge ${m[p] || 'badge-gray'}">${esc(p)}</span>`;
}
function riskBadge(score, level) {
  const cls = score >= 70 ? 'badge-red' : score >= 45 ? 'badge-amber' : score >= 25 ? 'badge-amber' : 'badge-green';
  return `<span class="badge ${cls}">Risk ${score}${level ? ' • ' + esc(level) : ''}</span>`;
}
function statusSelectHtml(o) {
  const opts = ['awaiting_verification', 'pending', 'confirmed', 'packed', 'shipped', 'delivered', 'cancelled', 'returned'];
  return `<select class="select" style="padding:5px 8px;font-size:12px;width:auto" onchange="App.changeOrderStatus(${o.id}, this.value)">${opts.map(s => `<option value="${s}" ${o.status === s ? 'selected' : ''}>${s.replace(/_/g, ' ')}</option>`).join('')}</select>`;
}

// ==================== OVERVIEW ====================
TABS.overview = {
  title: 'Overview',
  async render(view) {
    const s = await App.api('/api/dashboard/summary');
    const maxRev = Math.max(1, ...s.chart.map(c => c.revenue));
    const bars = s.chart.map(c => `<div style="flex:1;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;height:130px;gap:4px" title="${esc(c.label)}: ${money(c.revenue)} (${c.orders} orders)">
      <div style="width:100%;max-width:34px;background:linear-gradient(180deg,var(--accent),var(--accent-hover));border-radius:6px 6px 2px 2px;height:${Math.max(4, (c.revenue / maxRev) * 105)}px"></div>
      <small style="font-size:10px;color:var(--ink-3)">${esc(c.date)}</small></div>`).join('');
    const statusRow = s.byStatus.map(x => `<div class="card" style="padding:12px 14px"><div class="small muted">${esc(x.status.replace(/_/g, ' '))}</div><b style="font-size:20px">${x.count}</b></div>`).join('');

    view.innerHTML = `
      <div class="dash-head">
        <div><h1>${esc(s.shop.name)}</h1><p class="small muted" style="margin:4px 0 0">slug: <a href="/s/${esc(s.shop.slug)}" target="_blank">/s/${esc(s.shop.slug)}</a> • Plan: <b>${esc(String(s.shop.plan).toUpperCase())}</b> • 0% commission</p></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn btn-outline" onclick="location.hash='ai'">◈ Morning AI Briefing</button>
          <button class="btn btn-primary" onclick="App.productModal(null)">+ Add Product</button>
        </div>
      </div>
      <div class="grid-4" style="margin-bottom:18px">
        <div class="card"><div class="kpi-label">Today's Sales</div><div class="kpi-value">${money(s.today.revenue)}</div><div class="small muted">${s.today.orders} orders today</div></div>
        <div class="card"><div class="kpi-label">Last 7 Days Revenue</div><div class="kpi-value">${money(s.last7.revenue)}</div><div class="small muted">${s.last7.orders} orders (30d: ${money(s.last30.revenue)})</div></div>
        <div class="card"><div class="kpi-label">Udharo Khata Outstanding</div><div class="kpi-value" style="color:var(--ochre)">${money(s.totalKhata)}</div><div class="small muted">Click Udharo Khata to collect</div></div>
        <div class="card"><div class="kpi-label">COD Shield Holds</div><div class="kpi-value" style="color:var(--oxblood)">${s.codHolds}</div><div class="small muted">Orders held for COD verification</div></div>
      </div>

      <div class="grid-2" style="grid-template-columns: 1.5fr 1fr; margin-bottom:18px">
        <div class="card">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px"><h3 style="margin:0;font-size:15px">Revenue — Last 14 Days</h3><span class="small muted">Unified online + POS + live + reseller</span></div>
          <div style="display:flex;gap:6px;align-items:flex-end">${bars}</div>
        </div>
        <div class="card">
          <h3 style="margin:0 0 10px;font-size:15px">Quick Launchpad</h3>
          <div style="display:grid;gap:8px">
            <button class="btn btn-outline" onclick="location.hash='live'">● Simulate TikTok Live Orders</button>
            <button class="btn btn-outline" onclick="location.hash='cod-shield'">◇ Test COD Risk Phone Checker</button>
            <button class="btn btn-outline" onclick="location.hash='khata'">▤ Send Udharo Reminders</button>
            <a class="btn btn-outline" href="/pos" target="_blank">▦ Open Counter POS (Offline Ready)</a>
            <a class="btn btn-outline" href="/s/${esc(s.shop.slug)}" target="_blank">STORE Open Public Storefront</a>
          </div>
        </div>
      </div>

      <div style="display:grid;grid-template-columns:repeat(${Math.min(6, Math.max(3, s.byStatus.length))},1fr);gap:10px;margin-bottom:18px">${statusRow}</div>

      <div class="grid-2" style="align-items:start">
        <div class="card">
          <div style="display:flex;justify-content:space-between;margin-bottom:10px"><h3 style="margin:0;font-size:15px">Recent Orders</h3><a href="#orders" class="small">View all →</a></div>
          <div class="table-wrap"><table class="table"><thead><tr><th>Order</th><th>Customer</th><th>Total</th><th>Status</th></tr></thead><tbody>
          ${s.recentOrders.map(o => `<tr style="cursor:pointer" onclick="App.openOrderModal(${o.id})"><td class="mono small">${esc(o.order_number)}</td><td>${esc(o.shipping_name)}<br><small class="muted">${esc(o.channel)}</small></td><td><b>${money(o.total)}</b></td><td>${statusBadge(o.status)}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">No orders yet</td></tr>'}
          </tbody></table></div>
        </div>
        <div class="card">
          <div style="display:flex;justify-content:space-between;margin-bottom:10px"><h3 style="margin:0;font-size:15px">NOTE: Low Stock Alerts</h3><a href="#products" class="small">Manage stock</a></div>
          ${s.lowStock.length ? s.lowStock.map(p => `<div style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-bottom:1px solid var(--surface-2);font-size:13px"><span>${esc(p.title)}</span><span class="badge badge-red">${p.stock} left</span></div>`).join('') : '<p class="small muted">Stock levels are healthy ✦</p>'}
        </div>
      </div>`;
  }
};

// ==================== ORDERS ====================
TABS.orders = {
  title: 'Orders',
  async render(view, filters = {}) {
    const params = new URLSearchParams();
    if (filters.status) params.set('status', filters.status);
    if (filters.channel) params.set('channel', filters.channel);
    if (filters.q) params.set('q', filters.q);
    const d = await App.api('/api/orders?' + params.toString());
    App.ordersCache = d.orders;

    view.innerHTML = `
      <div class="dash-head">
        <div><h1>Orders</h1><p class="small muted" style="margin:4px 0 0">Online, POS, live comments, API and reseller orders in one queue</p></div>
        <button class="btn btn-primary" onclick="App.manualOrderModal()">+ Manual Order</button>
      </div>
      <div class="card" style="padding:14px;margin-bottom:16px;display:flex;gap:10px;flex-wrap:wrap;align-items:center">
        <input class="input" style="max-width:250px" placeholder="Search order #, name or phone…" id="ord-q" value="${esc(filters.q || '')}" onkeydown="if(event.key==='Enter')TABS.orders.render(document.getElementById('view'), readOrdFilters())">
        <select class="select" style="width:auto" id="ord-status"><option value="">All statuses</option>${['awaiting_verification', 'pending', 'confirmed', 'packed', 'shipped', 'delivered', 'cancelled', 'returned'].map(s => `<option value="${s}" ${filters.status === s ? 'selected' : ''}>${s.replace(/_/g, ' ')}</option>`).join('')}</select>
        <select class="select" style="width:auto" id="ord-channel"><option value="">All channels</option>${['online', 'pos', 'live_comment', 'dm', 'affiliate', 'api', 'manual'].map(s => `<option value="${s}" ${filters.channel === s ? 'selected' : ''}>${s}</option>`).join('')}</select>
        <button class="btn btn-outline btn-sm" onclick="TABS.orders.render(document.getElementById('view'), readOrdFilters())">Filter</button>
        <span class="small muted" style="margin-left:auto">${d.orders.length} orders shown</span>
      </div>
      <div class="table-wrap"><table class="table">
        <thead><tr><th>Order</th><th>Customer</th><th>Items</th><th>Channel</th><th>Payment</th><th>Total</th><th>Status</th></tr></thead>
        <tbody>${d.orders.map(o => `<tr>
          <td><a href="#" onclick="App.openOrderModal(${o.id});return false" class="mono" style="font-weight:700">${esc(o.order_number)}</a><div class="small muted">${esc(o.bs_label || '')}</div></td>
          <td><b>${esc(o.shipping_name)}</b><div class="small muted">${esc(o.shipping_phone)} • ${esc(o.shipping_district)}</div></td>
          <td class="small">${esc((o.items || []).slice(0, 2).map(i => `${i.qty}× ${i.title}`).join(', '))}${o.items && o.items.length > 2 ? ' +' + (o.items.length - 2) : ''}</td>
          <td><span class="badge badge-gray">${esc(o.channel)}</span></td>
          <td><div class="small" style="text-transform:uppercase;font-weight:700">${esc(o.payment_method)}</div>${payBadge(o.payment_status)}</td>
          <td><b>${money(o.total)}</b>${o.due_amount > 0 && o.payment_status !== 'unpaid' ? `<div class="small muted">due ${money(o.due_amount)}</div>` : ''}</td>
          <td onclick="event.stopPropagation()">${statusSelectHtml(o)}${o.payment_method === 'cod' ? `<div style="margin-top:4px">${riskBadge(o.cod_risk_score)}</div>` : ''}</td>
        </tr>`).join('') || '<tr><td colspan="7" class="muted" style="text-align:center;padding:30px">No orders match these filters.</td></tr>'}</tbody>
      </table></div>`;
  }
};

function readOrdFilters() {
  return { q: document.getElementById('ord-q').value, status: document.getElementById('ord-status').value, channel: document.getElementById('ord-channel').value };
}

App.changeOrderStatus = async function (id, status) {
  try {
    await App.api(`/api/orders/${id}/status`, { method: 'POST', body: { status } });
    App.toast('Order updated to ' + status);
    await App.loadShopHeader();
    App.route();
  } catch (e) { App.toast(e.message); App.route(); }
};

App.openOrderModal = async function (id) {
  try {
    const d = await App.api('/api/orders/' + id);
    const o = d.order;
    const prov = App.cache.providers || (App.cache.providers = (await App.api('/api/couriers/providers')).providers);
    const itemsRows = o.items.map(i => `<div style="display:flex;justify-content:space-between;padding:5px 0;font-size:13px;border-bottom:1px solid var(--surface-2)"><span>${i.qty} × ${esc(i.title)} ${i.variant ? '(' + esc(i.variant) + ')' : ''}</span><b>${money(i.total)}</b></div>`).join('');
    const trackRows = (JSON.parse(o.tracking_json || '[]') || []).slice().reverse().map(t => `<div class="tl-item"><div class="tl-dot"></div><div><b class="small">${esc(t.status)}</b><div class="small muted">${esc(t.location || '')} • ${fmtDT(t.time)}</div></div></div>`).join('');

    App.openModal(`<div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:14px">
      <div><h3 style="margin:0;font-size:20px">${esc(o.order_number)} ${statusBadge(o.status)}</h3><div class="small muted">Placed ${fmtDT(o.created_at)} • B.S. ${esc(o.bs_label)} • Channel: ${esc(o.channel)}</div></div>
      <button class="btn btn-sm btn-outline" onclick="App.closeModal()">✕</button>
    </div>
    <div class="grid-2" style="align-items:start;gap:14px">
      <div>
        <div class="card" style="padding:14px;margin-bottom:12px">
          <b class="small">Items & Payment</b>${itemsRows}
          <div class="small" style="margin-top:8px;border-top:1px solid var(--surface-2);padding-top:8px">
            <div style="display:flex;justify-content:space-between"><span>Subtotal</span><span>${money(o.subtotal)}</span></div>
            ${o.discount ? `<div style="display:flex;justify-content:space-between;color:var(--sage)"><span>Discount</span><span>−${money(o.discount)}</span></div>` : ''}
            <div style="display:flex;justify-content:space-between"><span>Shipping</span><span>${money(o.shipping_charge)}</span></div>
            ${o.tax ? `<div style="display:flex;justify-content:space-between"><span>VAT</span><span>${money(o.tax)}</span></div>` : ''}
            <div style="display:flex;justify-content:space-between;font-size:15px;font-weight:800;margin-top:4px"><span>Total</span><span>${money(o.total)}</span></div>
            <div style="display:flex;justify-content:space-between;color:var(--sage)"><span>Paid (${esc(o.payment_method.toUpperCase())})</span><span>${money(o.amount_paid)}</span></div>
            ${o.due_amount > 0 ? `<div style="display:flex;justify-content:space-between;color:var(--oxblood);font-weight:700"><span>Balance Due</span><span>${money(o.due_amount)}</span></div>` : ''}
          </div>
        </div>
        <div class="card" style="padding:14px;margin-bottom:12px">
          <b class="small">Customer & Delivery</b>
          <div class="small" style="margin-top:6px"><b>${esc(o.shipping_name)}</b> • ${esc(o.shipping_phone)}<br>${esc(o.shipping_address)}, ${esc(o.shipping_district)}</div>
          <div class="small muted" style="margin-top:6px">Status & Payment:</div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px">${statusSelectHtml(o)} <button class="btn btn-sm btn-outline" onclick="App.orderMarkPaid(${o.id})">Rs Record Payment</button></div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">
            <a class="btn btn-sm btn-outline" href="/invoice/${o.id}" target="_blank">▤ Tax Invoice</a>
            <a class="btn btn-sm btn-outline" href="/label/${o.id}" target="_blank">▤️ Shipping Label</a>
            <a class="btn btn-sm btn-outline" href="https://wa.me/977${esc(o.shipping_phone.replace(/^0/, ''))}?text=${encodeURIComponent('Namaste ' + o.shipping_name + '! Order ' + o.order_number + ' update: status ' + o.status)}" target="_blank">WhatsApp Customer</a>
          </div>
        </div>
        ${o.payment_method === 'cod' ? `<div class="card" style="padding:14px;border-color:${o.cod_risk_score >= 45 ? 'var(--oxblood)' : '#F1C9DA'}">
          <b class="small">◇ COD Risk Shield</b> <span style="margin-left:6px">${riskBadge(o.cod_risk_score, o.cod_risk_level)}</span>
          <div class="small muted" style="margin-top:6px">Advance required: Rs ${o.advance_required || 0} • Verified: ${o.cod_verified ? 'Yes' : 'No'}</div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">
            <button class="btn btn-sm btn-primary" onclick="App.copy(location.origin + '/confirm/${o.confirm_token}')">Copy Confirm Link</button>
            ${o.status === 'awaiting_verification' ? `<button class="btn btn-sm btn-outline" onclick="App.orderStatusDirect(${o.id},'pending')">Release Hold</button>` : ''}
          </div>
        </div>` : ''}
      </div>

      <div>
        <div class="card" style="padding:14px;margin-bottom:12px">
          <b class="small">DELIVERY Courier & Tracking (${esc(o.courier || 'not booked')})</b>
          <div class="small mono" style="margin-top:4px">${esc(o.tracking_id || 'No tracking ID yet')}</div>
          <div style="display:flex;gap:6px;margin-top:10px">
            <select class="select" id="order-prov" style="font-size:12px;padding:7px">${prov.map(p => `<option value="${p.key}" ${o.courier === p.key ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>
            <button class="btn btn-sm btn-primary" onclick="App.bookCourier(${o.id})">Book Pickup</button>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">
            <button class="btn btn-sm btn-outline" onclick="App.trackStep(${o.id},'')">⏭ Next Step</button>
            <button class="btn btn-sm btn-success" onclick="App.trackStep(${o.id},'Delivered')">Delivered</button>
            <button class="btn btn-sm btn-danger" onclick="App.trackStep(${o.id},'RTO - Customer refused')">RTO / Refused</button>
          </div>
          <p class="small muted" style="margin:8px 0 0;font-size:11.5px">Tip: "RTO / Refused" feeds this phone's reputation score in COD Risk Shield (return orders restore stock automatically).</p>
        </div>
        <div class="card" style="padding:14px">
          <b class="small">Tracking Timeline (${esc(o.tracking_status || '')})</b>
          <div class="timeline" style="margin-top:12px;max-height:230px;overflow-y:auto">${trackRows || '<p class="small muted">No tracking events yet — click Book Pickup.</p>'}</div>
        </div>
        ${d.payments.length ? `<div class="card" style="padding:12px;margin-top:12px"><b class="small">Payment Transactions</b>${d.payments.map(p => `<div class="small" style="padding:4px 0;border-bottom:1px solid var(--surface-2)">${esc(p.method)} • Rs ${p.amount} • <span class="badge ${p.status === 'success' ? 'badge-green' : 'badge-amber'}">${esc(p.status)}</span> <span class="muted">${esc(p.purpose)}</span></div>`).join('')}</div>` : ''}
      </div>
    </div>`, true);
  } catch (e) { App.toast(e.message); }
};

App.orderStatusDirect = async function (id, status) {
  try { await App.api(`/api/orders/${id}/status`, { method: 'POST', body: { status } }); App.toast('Updated'); App.openOrderModal(id); App.route(); } catch (e) { App.toast(e.message); }
};
App.orderMarkPaid = async function (id) {
  try { await App.api(`/api/orders/${id}/mark-paid`, { method: 'POST', body: {} }); App.toast('Payment recorded!'); App.openOrderModal(id); App.route(); } catch (e) { App.toast(e.message); }
};
App.bookCourier = async function (id) {
  try {
    const provider = document.getElementById('order-prov').value;
    const d = await App.api(`/api/orders/${id}/book-courier`, { method: 'POST', body: { provider } });
    App.toast('Booked! Tracking: ' + d.trackingId);
    App.openOrderModal(id); App.route();
  } catch (e) {
    if (e.data && e.data.code === 'COD_HOLD') {
      if (confirm(e.message + '\n\nOverride and book anyway?')) {
        const provider = document.getElementById('order-prov').value;
        await App.api(`/api/orders/${id}/book-courier`, { method: 'POST', body: { provider, force: true } });
        App.openOrderModal(id);
      }
    } else App.toast(e.message);
  }
};
App.trackStep = async function (id, step) {
  try {
    await App.api(`/api/orders/${id}/tracking-step`, { method: 'POST', body: step ? { step } : {} });
    App.toast('Tracking updated');
    App.openOrderModal(id); App.route();
  } catch (e) { App.toast(e.message); }
};

App.manualOrderModal = async function () {
  if (!App.productsCache.length) App.productsCache = (await App.api('/api/products')).products;
  const pOpts = App.productsCache.filter(p => p.status === 'active').map(p => `<option value="${p.id}">${esc(p.title)} (${money(p.price)})</option>`).join('');
  App.openModal(`<h3 style="margin:0 0 14px">Create Manual Order</h3>
    <div class="form-stack">
      <div class="form-row-2"><div><label class="label">Customer Name *</label><input id="mo-name" class="input"></div><div><label class="label">Phone *</label><input id="mo-phone" class="input" placeholder="98XXXXXXXX"></div></div>
      <div class="form-row-2"><div><label class="label">Address</label><input id="mo-addr" class="input"></div><div><label class="label">District</label><select id="mo-dist" class="select">${App.districts.map(d => `<option>${d.name}</option>`).join('')}</select></div></div>
      <div><label class="label">Product</label><select id="mo-prod" class="select">${pOpts}</select></div>
      <div class="form-row-2"><div><label class="label">Quantity</label><input id="mo-qty" type="number" value="1" class="input"></div><div><label class="label">Payment Method</label><select id="mo-pay" class="select"><option value="cod">COD</option><option value="esewa">eSewa</option><option value="khalti">Khalti</option><option value="udharo">Udharo Credit</option></select></div></div>
      <button class="btn btn-primary btn-lg" onclick="App.createManualOrder()">Create Order</button>
    </div>`);
};
App.createManualOrder = async function () {
  try {
    const d = await App.api('/api/orders', {
      method: 'POST',
      body: { customer: { name: document.getElementById('mo-name').value, phone: document.getElementById('mo-phone').value, address: document.getElementById('mo-addr').value, district: document.getElementById('mo-dist').value }, items: [{ productId: Number(document.getElementById('mo-prod').value), qty: Number(document.getElementById('mo-qty').value || 1) }], paymentMethod: document.getElementById('mo-pay').value }
    });
    App.closeModal(); App.toast('Order created: ' + d.order.order_number); App.route();
  } catch (e) { App.toast(e.message); }
};

// ==================== PRODUCTS ====================
TABS.products = {
  title: 'Products',
  async render(view) {
    App.categories = (await App.api('/api/categories')).categories;
    const d = await App.api('/api/products');
    App.productsCache = d.products;
    const rows = d.products.map(p => `<tr>
      <td><input type="checkbox" class="prod-chk" value="${p.id}"></td>
      <td><div style="display:flex;gap:10px;align-items:center"><img src="${esc(p.images[0] || '/product-art/p.svg')}" style="width:44px;height:38px;border-radius:8px;object-fit:cover"><div><b>${esc(p.title)}</b><div class="small muted">SKU: ${esc(p.sku || '-')} • ${esc(p.category_name || 'Uncategorized')}</div></div></div></td>
      <td><b>${money(p.price)}</b>${p.compare_price > p.price ? `<div class="small muted"><s>${money(p.compare_price)}</s></div>` : ''}<div class="small muted">Wholesale Rs ${p.wholesale_price} (min ${p.wholesale_min_qty})</div></td>
      <td><div style="display:flex;align-items:center;gap:5px"><button class="btn btn-sm btn-outline" style="padding:2px 7px" onclick="App.quickStock(${p.id},-1)">−</button><b class="${p.stock <= p.low_stock_threshold ? '' : ''}" style="min-width:28px;text-align:center;color:${p.stock <= p.low_stock_threshold ? 'var(--oxblood)' : 'var(--ink)'}">${p.stock}</b><button class="btn btn-sm btn-outline" style="padding:2px 7px" onclick="App.quickStock(${p.id},1)">+</button></div><small class="muted">alert ≤ ${p.low_stock_threshold}</small></td>
      <td>${p.status === 'active' ? '<span class="badge badge-green">Active</span>' : p.status === 'archived' ? '<span class="badge badge-gray">Archived</span>' : '<span class="badge badge-amber">' + esc(p.status) + '</span>'}</td>
      <td><div style="display:flex;gap:5px"><button class="btn btn-sm btn-outline" onclick="App.productModal(${p.id})">Edit</button><button class="btn btn-sm btn-ghost" onclick="App.archiveProduct(${p.id})">Archive</button></div></td>
    </tr>`).join('');

    view.innerHTML = `
      <div class="dash-head">
        <div><h1>Products</h1><p class="small muted" style="margin:4px 0 0">${d.products.length} products • Stock shared with POS, online store & live comments</p></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn btn-outline" onclick="App.exportCsv()">⬇ Export CSV</button>
          <button class="btn btn-outline" onclick="App.importCsvModal()">⬆ Import CSV</button>
          <button class="btn btn-primary" onclick="App.productModal(null)">+ Add Product</button>
        </div>
      </div>
      <div class="card" style="padding:10px 14px;margin-bottom:12px;display:flex;gap:10px;align-items:center;flex-wrap:wrap">
        <span class="small muted">Bulk actions:</span>
        <select class="select" id="bulk-action" style="width:auto;padding:5px 10px"><option value="price_percent">Adjust price %</option><option value="stock_add">Add stock</option><option value="status">Set status</option><option value="archive">Archive</option></select>
        <input class="input" id="bulk-value" style="width:110px;padding:5px 10px" placeholder="value e.g. 10">
        <button class="btn btn-sm btn-outline" onclick="App.bulkAction()">Apply to Selected</button>
      </div>
      <div class="table-wrap"><table class="table"><thead><tr><th><input type="checkbox" onclick="document.querySelectorAll('.prod-chk').forEach(c=>c.checked=this.checked)"></th><th>Product</th><th>Pricing</th><th>Stock</th><th>Status</th><th>Actions</th></tr></thead><tbody>
      ${rows || '<tr><td colspan="6" class="muted" style="padding:24px;text-align:center">No products yet. Add your first product!</td></tr>'}
      </tbody></table></div>`;
  }
};

App.quickStock = async function (id, delta) {
  const p = App.productsCache.find(x => x.id === id);
  if (!p) return;
  await App.api('/api/products/' + id, { method: 'PUT', body: { stock: Math.max(0, p.stock + delta) } });
  TABS.products.render(document.getElementById('view'));
};

App.archiveProduct = async function (id) {
  if (!confirm('Archive this product? Past orders keep their history.')) return;
  await App.api('/api/products/' + id, { method: 'DELETE' });
  TABS.products.render(document.getElementById('view'));
};

App.bulkAction = async function () {
  const ids = Array.from(document.querySelectorAll('.prod-chk:checked')).map(c => Number(c.value));
  if (!ids.length) return App.toast('Select products first');
  const action = document.getElementById('bulk-action').value;
  let value = document.getElementById('bulk-value').value;
  if (action === 'status') value = value || 'active';
  try { await App.api('/api/products-bulk', { method: 'POST', body: { ids, action, value } }); App.toast('Bulk update done'); TABS.products.render(document.getElementById('view')); } catch (e) { App.toast(e.message); }
};

App.exportCsv = () => { window.open('/api/products-export.csv?shopId=' + App.shopId, '_blank'); };
App.importCsvModal = () => {
  App.openModal(`<h3 style="margin:0 0 10px">Import Products from CSV (or Shopify export)</h3>
    <p class="small muted">Columns supported: Title, Price, Compare At Price, Stock (or Inventory Quantity), SKU, Category, Description / Body. Matching SKU or title gets updated.</p>
    <input type="file" id="csv-file" accept=".csv,text/csv" class="input" style="margin-bottom:12px">
    <textarea id="csv-paste" class="input" rows="5" placeholder='Title,Price,Stock,SKU&#10;Himalayan Scarf,1200,25,SKU-101'></textarea>
    <button class="btn btn-primary" style="margin-top:12px" onclick="App.runCsvImport()">Import Products</button><div id="csv-result" style="margin-top:12px"></div>`);
};
App.runCsvImport = async function () {
  const f = document.getElementById('csv-file').files[0];
  const txt = f ? await f.text() : document.getElementById('csv-paste').value;
  try {
    const d = await App.api('/api/products-import-csv', { method: 'POST', body: { csvText: txt } });
    document.getElementById('csv-result').innerHTML = `<div class="notice notice-ok">Imported: ${d.created} created, ${d.updated} updated.${d.errors.length ? '<br>' + d.errors.join('<br>') : ''}</div>`;
  } catch (e) { document.getElementById('csv-result').innerHTML = `<div class="notice notice-err">${esc(e.message)}</div>`; }
};

App.productModal = async function (id) {
  if (!App.categories.length) App.categories = (await App.api('/api/categories')).categories;
  const p = id ? App.productsCache.find(x => x.id === id) : null;
  const catOpts = App.categories.map(c => `<option value="${c.id}" ${p && p.category_id === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
  App.openModal(`<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px"><h3 style="margin:0">${p ? 'Edit Product' : 'Add New Product'}</h3><button class="btn btn-sm btn-outline" onclick="App.closeModal()">✕</button></div>
    <div class="form-stack">
      <div><label class="label">Product Title *</label><input id="p-title" class="input" value="${esc(p ? p.title : '')}" placeholder="e.g. Handmade Dhaka Bag"></div>
      <div class="form-row-2"><div><label class="label">Price (Rs) *</label><input id="p-price" type="number" class="input" value="${p ? p.price : ''}"></div><div><label class="label">Compare-at Price (Rs)</label><input id="p-compare" type="number" class="input" value="${p ? p.compare_price || '' : ''}"></div></div>
      <div class="form-row-2"><div><label class="label">Category</label><select id="p-cat" class="select"><option value="">Uncategorized</option>${catOpts}</select></div><div><label class="label">Stock Quantity</label><input id="p-stock" type="number" class="input" value="${p ? p.stock : 20}"></div></div>
      <div class="form-row-2"><div><label class="label">SKU</label><input id="p-sku" class="input" value="${esc(p ? p.sku : '')}"></div><div><label class="label">Barcode</label><input id="p-barcode" class="input" value="${esc(p ? p.barcode : '')}"></div></div>
      <div class="form-row-2"><div><label class="label">Wholesale Price (Rs)</label><input id="p-wprice" type="number" class="input" value="${p ? p.wholesale_price || '' : ''}"></div><div><label class="label">Min Wholesale Qty</label><input id="p-wmin" type="number" class="input" value="${p ? p.wholesale_min_qty || 10 : 10}"></div></div>
      <div class="form-row-2"><div><label class="label">Status</label><select id="p-status" class="select"><option value="active" ${!p || p.status === 'active' ? 'selected' : ''}>Active (Live)</option><option value="paused" ${p && p.status === 'paused' ? 'selected' : ''}>Paused</option></select></div><div><label class="label">Low Stock Alert Threshold</label><input id="p-low" type="number" class="input" value="${p ? p.low_stock_threshold : 5}"></div></div>
      <div>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:5px"><label class="label" style="margin:0">Description (English)</label><button type="button" class="btn btn-sm btn-primary" id="p-ai-btn" onclick="App.aiWriteDesc(${p ? p.id : 'null'})">✦ AI Write EN + नेपाली</button></div>
        <textarea id="p-desc" class="input" rows="4">${esc(p ? p.description : '')}</textarea>
      </div>
      <div><label class="label">Description (नेपाली)</label><textarea id="p-desc-np" class="input" rows="2">${esc(p ? p.description_np : '')}</textarea></div>
      <div><label class="label">Product Image</label><div style="display:flex;gap:8px;align-items:center"><input id="p-image" class="input" value="${esc(p && p.images[0] || '')}" placeholder="Image URL or upload →"><input type="file" accept="image/*" onchange="App.uploadProductImage(this)" style="width:170px"></div><div id="p-img-prev" class="small muted" style="margin-top:4px">${p && p.images[0] ? '<img src="' + esc(p.images[0]) + '" style="height:60px;border-radius:6px;margin-top:4px">' : 'Leave empty for automatic product art'}</div></div>
      <div><label class="label">Variants (optional, JSON e.g. [{"name":"Size","options":["S","M","L"]}])</label><input id="p-variants" class="input" value='${esc(p ? JSON.stringify(p.variants || []) : "[]")}'></div>
      <button class="btn btn-primary btn-lg" onclick="App.saveProduct(${p ? p.id : 'null'})">${p ? 'Save Changes' : 'Create Product'}</button>
    </div>`, true);
};

App.uploadProductImage = async function (input) {
  const f = input.files[0];
  if (!f) return;
  const b64 = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(f); });
  try {
    const d = await App.api('/api/upload', { method: 'POST', body: { filename: f.name, dataBase64: b64 } });
    document.getElementById('p-image').value = d.url;
    document.getElementById('p-img-prev').innerHTML = `<img src="${d.url}" style="height:60px;border-radius:6px;margin-top:4px">`;
    App.toast('Image uploaded');
  } catch (e) { App.toast(e.message); }
};

App.aiWriteDesc = async function (id) {
  const btn = document.getElementById('p-ai-btn');
  const title = document.getElementById('p-title').value.trim();
  if (!title) return App.toast('Enter a product title first');
  btn.disabled = true; btn.textContent = 'Writing…';
  try {
    const d = await App.api('/api/ai/product-copy', { method: 'POST', body: { title, price: Number(document.getElementById('p-price').value || 0), category: document.getElementById('p-cat').selectedOptions[0]?.text || '' } });
    document.getElementById('p-desc').value = d.description;
    document.getElementById('p-desc-np').value = d.description_np;
    App.toast('AI product copy generated (' + d.engine + ')');
  } catch (e) { App.toast(e.message); }
  btn.disabled = false; btn.textContent = '✦ AI Write EN + नेपाली';
};

App.saveProduct = async function (id) {
  let variants = [];
  try { variants = JSON.parse(document.getElementById('p-variants').value || '[]'); } catch { return App.toast('Variants JSON invalid'); }
  const img = document.getElementById('p-image').value.trim();
  const body = {
    title: document.getElementById('p-title').value.trim(), price: Number(document.getElementById('p-price').value || 0),
    compare_price: Number(document.getElementById('p-compare').value || 0), category_id: document.getElementById('p-cat').value || null,
    stock: Number(document.getElementById('p-stock').value || 0), sku: document.getElementById('p-sku').value, barcode: document.getElementById('p-barcode').value,
    wholesale_price: Number(document.getElementById('p-wprice').value || 0), wholesale_min_qty: Number(document.getElementById('p-wmin').value || 10),
    status: document.getElementById('p-status').value, low_stock_threshold: Number(document.getElementById('p-low').value || 5),
    description: document.getElementById('p-desc').value, description_np: document.getElementById('p-desc-np').value,
    images: img ? [img] : [], variants
  };
  try {
    await App.api(id ? '/api/products/' + id : '/api/products', { method: id ? 'PUT' : 'POST', body });
    App.closeModal(); App.toast('Product saved!'); TABS.products.render(document.getElementById('view'));
  } catch (e) { App.toast(e.message); }
};

// ==================== CUSTOMERS ====================
TABS.customers = {
  title: 'Customers',
  async render(view) {
    const d = await App.api('/api/customers');
    App.customersCache = d.customers;
    view.innerHTML = `
      <div class="dash-head"><div><h1>Customers</h1><p class="small muted" style="margin:4px 0 0">${d.customers.length} customer profiles with credit limits, COD reputation & order history</p></div><button class="btn btn-primary" onclick="App.newCustomerModal()">+ Add Customer</button></div>
      <div class="table-wrap"><table class="table"><thead><tr><th>Name</th><th>Phone</th><th>District</th><th>Orders</th><th>Total Spent</th><th>Udharo Balance</th><th>COD Risk</th><th></th></tr></thead><tbody>
      ${d.customers.map(c => `<tr><td><b>${esc(c.name)}</b></td><td class="mono small">${esc(c.phone)}</td><td>${esc(c.district || '-')}</td><td>${c.order_count}</td><td>${money(c.total_spent)}</td><td style="color:${c.khata_balance > 0 ? 'var(--ochre)' : 'var(--sage)'};font-weight:700">${money(c.khata_balance)}</td><td>${riskBadge(c.cod_risk_score, '')}</td><td><button class="btn btn-sm btn-outline" onclick="App.customerModal(${c.id})">View</button></td></tr>`).join('')}
      </tbody></table></div>`;
  }
};

App.newCustomerModal = function () {
  App.openModal(`<h3 style="margin:0 0 12px">Add Customer</h3><div class="form-stack">
    <input id="nc-name" class="input" placeholder="Full Name *"><input id="nc-phone" class="input" placeholder="10-digit Phone *">
    <div class="form-row-2"><input id="nc-addr" class="input" placeholder="Address"><select id="nc-dist" class="select">${App.districts.map(d => `<option>${d.name}</option>`).join('')}</select></div>
    <input id="nc-limit" type="number" value="10000" class="input" placeholder="Udharo Credit Limit (Rs)">
    <button class="btn btn-primary" onclick="App.createCustomer()">Save Customer</button></div>`);
};
App.createCustomer = async function () {
  try {
    await App.api('/api/customers', { method: 'POST', body: { name: document.getElementById('nc-name').value, phone: document.getElementById('nc-phone').value, address: document.getElementById('nc-addr').value, district: document.getElementById('nc-dist').value, credit_limit: Number(document.getElementById('nc-limit').value) } });
    App.closeModal(); App.toast('Customer saved'); TABS.customers.render(document.getElementById('view'));
  } catch (e) { App.toast(e.message); }
};
App.customerModal = async function (id) {
  try {
    const d = await App.api('/api/customers/' + id);
    const c = d.customer;
    App.openModal(`<h3 style="margin:0 0 8px">${esc(c.name)}</h3><p class="small muted" style="margin-top:0">${esc(c.phone)} • ${esc(c.district)} • ${esc(c.address)}</p>
      <div class="grid-3" style="margin-bottom:14px">
        <div class="card" style="padding:12px"><small class="muted">Orders</small><div style="font-size:20px;font-weight:800">${c.order_count}</div></div>
        <div class="card" style="padding:12px"><small class="muted">Udharo Balance</small><div style="font-size:20px;font-weight:800;color:var(--ochre)">${money(d.customer.khata_balance)}</div></div>
        <div class="card" style="padding:12px"><label class="small label">Credit Limit</label><input class="input" type="number" value="${c.credit_limit}" onchange="App.updateCreditLimit(${c.id}, this.value)"></div>
      </div>
      <h4 style="margin:10px 0 6px">Order History</h4>
      <div class="table-wrap"><table class="table"><tbody>${d.orders.map(o => `<tr><td class="mono small">${esc(o.order_number)}</td><td>${money(o.total)}</td><td>${statusBadge(o.status)}</td></tr>`).join('') || '<tr><td>No orders</td></tr>'}</tbody></table></div>`, true);
  } catch (e) { App.toast(e.message); }
};
App.updateCreditLimit = async function (id, val) {
  try { await App.api('/api/customers/' + id, { method: 'PUT', body: { credit_limit: Number(val) } }); App.toast('Credit limit updated'); } catch (e) { App.toast(e.message); }
};

// ==================== MARKETING / COUPONS ====================
TABS.marketing = {
  title: 'Coupons & Promotions',
  async render(view) {
    const d = await App.api('/api/coupons');
    view.innerHTML = `
      <div class="dash-head"><div><h1>Coupons & Promotions</h1><p class="small muted" style="margin:4px 0 0">Discount codes work across Online Storefront, POS and Checkout Links</p></div></div>
      <div class="grid-2" style="align-items:start">
        <div class="card">
          <h3 style="margin:0 0 12px;font-size:15px">Create Coupon</h3>
          <div class="form-stack">
            <input id="cp-code" class="input" placeholder="Coupon Code e.g. TEEJ20" style="text-transform:uppercase">
            <div class="form-row-2"><select id="cp-type" class="select"><option value="percent">Percent (%)</option><option value="fixed">Fixed Rs Off</option></select><input id="cp-val" type="number" class="input" placeholder="Value e.g. 10"></div>
            <div class="form-row-2"><input id="cp-min" type="number" class="input" placeholder="Min order Rs (0 = any)"><input id="cp-max" type="number" class="input" placeholder="Max uses (0 = unlimited)"></div>
            <input id="cp-exp" type="date" class="input">
            <button class="btn btn-primary" onclick="App.createCoupon()">Create Coupon</button>
          </div>
        </div>
        <div class="table-wrap"><table class="table"><thead><tr><th>Code</th><th>Discount</th><th>Usage</th><th>Status</th><th></th></tr></thead><tbody>
          ${d.coupons.map(c => `<tr><td><b class="mono">${esc(c.code)}</b><div class="small muted">min Rs ${c.min_order}</div></td><td>${c.type === 'percent' ? c.value + '% OFF' : 'Rs ' + c.value + ' OFF'}</td><td>${c.used_count} / ${c.max_uses || '∞'}</td><td><span class="badge ${c.active ? 'badge-green' : 'badge-gray'}">${c.active ? 'Active' : 'Off'}</span></td><td><div style="display:flex;gap:4px"><button class="btn btn-sm btn-outline" onclick="App.copy(location.origin+'/s/${esc(App.shop.slug)}?coupon=${esc(c.code)}')">Share Link</button><button class="btn btn-sm btn-outline" onclick="App.toggleCoupon(${c.id},${c.active ? 0 : 1})">${c.active ? 'Disable' : 'Enable'}</button><button class="btn btn-sm btn-ghost" onclick="App.delCoupon(${c.id})">✕</button></div></td></tr>`).join('')}
        </tbody></table></div>
      </div>`;
  }
};

App.createCoupon = async function () {
  try {
    await App.api('/api/coupons', { method: 'POST', body: { code: document.getElementById('cp-code').value, type: document.getElementById('cp-type').value, value: Number(document.getElementById('cp-val').value || 0), min_order: Number(document.getElementById('cp-min').value || 0), max_uses: Number(document.getElementById('cp-max').value || 0), expires_at: document.getElementById('cp-exp').value } });
    App.toast('Coupon created'); TABS.marketing.render(document.getElementById('view'));
  } catch (e) { App.toast(e.message); }
};
App.toggleCoupon = async function (id, active) { await App.api('/api/coupons/' + id, { method: 'PUT', body: { active: !!active } }); TABS.marketing.render(document.getElementById('view')); };
App.delCoupon = async function (id) { if (!confirm('Delete this coupon?')) return; await App.api('/api/coupons/' + id, { method: 'DELETE' }); TABS.marketing.render(document.getElementById('view')); };
