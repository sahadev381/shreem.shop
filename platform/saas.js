const SAAS_TITLES = {
  overview: 'SaaS Platform Overview', tenants: 'Tenants / Shops Management', users: 'Platform Users & Superadmins',
  billing: 'Subscriptions, Invoices & Coupons', plans: 'Plans Pricing & Feature Matrix', themes: 'Theme Store & Pricing', domains: 'Custom Domains Across Platform',
  announcements: 'Platform Announcements & Broadcasts', support: 'Merchant Support Tickets', settings: 'Global Platform Settings',
  audit: 'Superadmin Audit Trail', health: 'System Health & Diagnostics'
};

const S = {
  tab: 'overview', user: null, tenantsCache: [], plans: [], tenantDetail: null, tenantTab: 'overview',

  esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); },
  money(n) { return 'Rs ' + Math.round(Number(n || 0)).toLocaleString(); },
  fmtDT(iso) { return iso ? new Date(iso).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—'; },

  badge(val) {
    const v = String(val || '');
    const map = {
      active: 'badge-green', paid: 'badge-green', resolved: 'badge-green', verified: 'badge-green', live: 'badge-green',
      pending: 'badge-amber', trial: 'badge-blue', in_progress: 'badge-blue', open: 'badge-amber', normal: 'badge-gray',
      suspended: 'badge-red', cancelled: 'badge-red', overdue: 'badge-red', past_due: 'badge-red', urgent: 'badge-red', high: 'badge-red',
      paused: 'badge-amber', closed: 'badge-gray', info: 'badge-blue', warning: 'badge-amber', promo: 'badge-green', maintenance: 'badge-red'
    };
    return `<span class="badge ${map[v] || 'badge-gray'}">${this.esc(v.replace(/_/g, ' '))}</span>`;
  },

  async api(path, opts = {}) {
    const headers = opts.body !== undefined ? { 'Content-Type': 'application/json' } : {};
    const res = await fetch(path, { ...opts, headers: { ...headers, ...(opts.headers || {}) }, body: opts.body !== undefined && typeof opts.body !== 'string' ? JSON.stringify(opts.body) : opts.body });
    let data = {};
    try { data = await res.json(); } catch (_) { data = {}; }
    if (res.status === 401) { location.href = '/login?next=/saas'; throw new Error('Session expired'); }
    if (res.status === 403) { S.toast(data.error || 'Superadmin access required'); throw new Error(data.error || 'Forbidden'); }
    if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
    return data;
  },

  toast(msg) {
    const t = document.getElementById('toast');
    t.textContent = msg; t.classList.add('show');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => t.classList.remove('show'), 3200);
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

  async init() {
    try {
      const r = await fetch('/api/auth/me');
      const me = await r.json();
      if (!me.user) { location.href = '/login?next=/saas'; return; }
      if (!me.user.is_superadmin) { location.href = '/dashboard'; return; }
      this.user = me.user;
      document.getElementById('saas-user-label').textContent = 'OWNER · ' + me.user.name + ' (' + me.user.email + ')';
      try {
        const meta = await (await fetch('/api/meta/districts')).json();
        if (meta.bsToday) document.getElementById('saas-bs-badge').textContent = 'B.S. ' + meta.bsToday;
      } catch (_) {}
      window.addEventListener('hashchange', () => this.route());
      await this.route();
    } catch (e) {
      document.getElementById('view').innerHTML = `<div class="card"><h3>Could not load SaaS HQ</h3><p>${this.esc(e.message)}</p></div>`;
    }
  },

  currentTab() {
    const h = (location.hash || '#overview').replace('#', '').split('?')[0];
    return SAAS_TITLES[h] ? h : 'overview';
  },

  async route() {
    this.tab = this.currentTab();
    document.querySelectorAll('#saas-nav a[data-tab]').forEach(a => a.classList.toggle('active', a.dataset.tab === this.tab));
    document.getElementById('topbar-title').textContent = SAAS_TITLES[this.tab];
    const view = document.getElementById('view');
    view.innerHTML = '<div class="card muted">Loading…</div>';
    try {
      await this['tab_' + this.tab](view);
    } catch (e) {
      view.innerHTML = `<div class="card"><h3>Error loading ${this.esc(this.tab)}</h3><p class="muted">${this.esc(e.message)}</p></div>`;
    }
  },

  refreshCurrent() { this.route(); },

  // ────────────────────────── 1. OVERVIEW ──────────────────────────
  async tab_overview(view) {
    const d = await this.api('/api/saas/overview');
    const k = d.kpis;
    document.getElementById('nav-tenants-count').textContent = k.totalShops;
    if (d.openTickets) { const el = document.getElementById('nav-tickets-count'); el.style.display = ''; el.textContent = d.openTickets; }

    const maxGmv = Math.max(1, ...d.gmvChart.map(x => x.gmv));
    const planTotal = Math.max(1, d.planDist.reduce((s, x) => s + x.count, 0));

    view.innerHTML = `
      <div class="dash-head"><div><h1>Platform Command Center</h1><div class="muted small">Real-time metrics across all merchant tenants • 0% order commission model (revenue from subscriptions)</div></div>
        <div style="display:flex;gap:8px"><a class="btn btn-outline btn-sm" href="/api/saas/shops-export.csv">⬇ Export Tenants CSV</a><button class="btn btn-sm btn-primary" style="background:var(--accent)" onclick="S.openCreateTenant()">+ Onboard Tenant</button></div></div>

      <div class="grid-4" style="margin-bottom:16px">
        <div class="card"><div class="kpi-label">Monthly Recurring Revenue (MRR)</div><div class="kpi-value" style="color:var(--accent)">${this.money(k.mrr)}</div><div class="small muted">ARR: ${this.money(k.arr)} • ARPU: ${this.money(k.arpu)}</div></div>
        <div class="card"><div class="kpi-label">Total Merchants (Shops)</div><div class="kpi-value">${k.totalShops}</div><div class="small muted">${k.activeShops} active • ${k.trialShops} trial • ${k.suspendedShops} suspended • ${k.payingShops} paying</div></div>
        <div class="card"><div class="kpi-label">Network GMV (all shops)</div><div class="kpi-value">${this.money(k.gmv)}</div><div class="small muted">Today: ${this.money(k.gmvToday)} (${k.todayOrders} orders) • Total ${k.totalOrders} orders</div></div>
        <div class="card"><div class="kpi-label">Subscription Revenue</div><div class="kpi-value" style="color:var(--sage)">${this.money(k.subRevTotal)}</div><div class="small muted">Last 30 days: ${this.money(k.subRev30)} • Users: ${k.totalUsers}</div></div>
      </div>

      <div class="grid-2" style="margin-bottom:16px;grid-template-columns:2fr 1fr">
        <div class="card">
          <div style="display:flex;justify-content:space-between;align-items:center"><h3 style="margin:0">Network GMV — Last 14 Days</h3><span class="small muted">Combined online + POS + live orders</span></div>
          <div class="chart-bars">${d.gmvChart.map(c => `<div class="bar-col" title="${this.esc(c.label)}: ${this.money(c.gmv)} (${c.orders} orders)"><div class="small muted" style="font-size:10px">${c.gmv ? (c.gmv / 1000).toFixed(0) + 'k' : ''}</div><div class="bar" style="height:${Math.max(4, c.gmv * 100 / maxGmv)}%"></div><div class="small muted" style="font-size:9.5px;margin-top:5px">${this.esc(c.label.split(' ')[1] || '')}</div></div>`).join('')}</div>
        </div>
        <div class="card">
          <h3 style="margin:0 0 12px">Plan Distribution</h3>
          ${d.planDist.map(p => `<div style="margin-bottom:10px"><div style="display:flex;justify-content:space-between;font-size:13px"><b style="text-transform:capitalize">${this.esc(p.plan)}</b><span>${p.count} (${Math.round(p.count * 100 / planTotal)}%)</span></div><div style="height:7px;background:var(--surface-2);border-radius:6px;margin-top:4px"><div style="height:100%;width:${p.count * 100 / planTotal}%;background:var(--accent);border-radius:6px"></div></div></div>`).join('')}
          <hr style="border:0;border-top:1px solid var(--surface-2);margin:14px 0">
          <div class="small"><div>◇ COD Shield events: <b>${d.risk.riskEvents}</b></div><div style="margin-top:4px">NOTE: High-risk orders caught: <b>${d.risk.heldCount}</b></div><div style="margin-top:4px">Rs COD advance protected: <b>${this.money(d.risk.advanceProtected)}</b></div></div>
        </div>
      </div>

      <div class="grid-2" style="margin-bottom:16px">
        <div class="card">
          <h3 style="margin:0 0 12px">Payment Method Mix (Platform)</h3>
          <div class="table-wrap"><table class="table"><thead><tr><th>Method</th><th>Orders</th><th>Volume</th></tr></thead><tbody>
            ${d.paymentMix.map(p => `<tr><td style="text-transform:uppercase;font-weight:600">${this.esc(p.method)}</td><td>${p.orders}</td><td>${this.money(p.volume)}</td></tr>`).join('')}
          </tbody></table></div>
          <div style="margin-top:14px;display:flex;gap:8px;flex-wrap:wrap">
            <a href="#billing" class="btn btn-sm btn-outline">▥ ${d.pendingInvoices} pending invoices</a>
            <a href="#support" class="btn btn-sm btn-outline">SUPPORT ${d.openTickets} open tickets</a>
          </div>
        </div>
        <div class="card">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px"><h3 style="margin:0">Top Shops by GMV</h3><a href="#tenants" class="small" style="color:var(--accent);font-weight:700">All tenants →</a></div>
          ${d.topShops.map((s, i) => `<div class="kv-row"><div><span class="muted" style="width:20px;display:inline-block">${i + 1}.</span> <a href="javascript:void(0)" onclick="S.openTenant(${s.id})" style="font-weight:700;color:var(--ink)">${this.esc(s.name)}</a> <span class="badge badge-gray">${this.esc(s.plan)}</span></div><div style="text-align:right"><b>${this.money(s.gmv)}</b><div class="small muted">${s.orders} orders</div></div></div>`).join('')}
        </div>
      </div>

      <div class="card">
        <h3 style="margin:0 0 12px">Recent Superadmin Activity</h3>
        ${d.recentAudit.length ? d.recentAudit.map(a => `<div class="kv-row"><span><span class="badge badge-blue">${this.esc(a.action)}</span> <b style="margin-left:6px">${this.esc(a.actor_email)}</b></span><span class="small muted">${this.fmtDT(a.created_at)}</span></div>`).join('') : '<p class="small muted" style="margin:0">No superadmin actions recorded yet. Every change you make in SaaS HQ will be audited here.</p>'}
      </div>`;
  },

  // ────────────────────────── 2. TENANTS ──────────────────────────
  async tab_tenants(view) {
    const qs = new URLSearchParams(location.hash.split('?')[1] || '');
    const filters = S._tenantFilters || { q: '', plan: '', status: '', sub: '' };
    const params = new URLSearchParams(filters);
    const d = await this.api('/api/saas/shops?' + params.toString());
    S.tenantsCache = d.shops;
    S.plans = d.plans;

    view.innerHTML = `
      <div class="dash-head"><div><h1>Tenants / Merchant Shops (${d.shops.length})</h1><div class="muted small">Manage shop plans, subscriptions, feature flags, suspensions and assisted onboarding</div></div>
        <div style="display:flex;gap:8px"><a class="btn btn-outline btn-sm" href="/api/saas/shops-export.csv">⬇ CSV Export</a><button class="btn btn-primary btn-sm" style="background:var(--accent)" onclick="S.openCreateTenant()">+ Create Tenant</button></div></div>
      <div class="card" style="margin-bottom:16px;padding:14px">
        <div class="grid-4" style="gap:10px">
          <input id="tf-q" class="input" placeholder="Search shop, slug, owner email…" value="${S.esc(filters.q)}" onkeydown="if(event.key==='Enter')S.applyTenantFilters()">
          <select id="tf-plan" class="select"><option value="">All Plans</option>${d.plans.map(p => `<option value="${p.id}" ${filters.plan === p.id ? 'selected' : ''}>${p.name}</option>`).join('')}</select>
          <select id="tf-status" class="select"><option value="">All Store Status</option><option value="active" ${filters.status === 'active' ? 'selected' : ''}>Active</option><option value="suspended" ${filters.status === 'suspended' ? 'selected' : ''}>Suspended</option><option value="paused" ${filters.status === 'paused' ? 'selected' : ''}>Paused</option></select>
          <div style="display:flex;gap:8px">
            <select id="tf-sub" class="select"><option value="">All Subscriptions</option><option value="trial" ${filters.sub === 'trial' ? 'selected' : ''}>Trial</option><option value="active" ${filters.sub === 'active' ? 'selected' : ''}>Active</option><option value="past_due" ${filters.sub === 'past_due' ? 'selected' : ''}>Past Due</option><option value="cancelled" ${filters.sub === 'cancelled' ? 'selected' : ''}>Cancelled</option></select>
            <button class="btn btn-outline" onclick="S.applyTenantFilters()">Filter</button>
          </div>
        </div>
      </div>
      <div class="table-wrap"><table class="table">
        <thead><tr><th>Shop</th><th>Owner</th><th>Plan / Sub</th><th>MRR</th><th>Orders / GMV</th><th>Features</th><th>Status</th><th>Actions</th></tr></thead>
        <tbody>
          ${d.shops.map(s => `<tr>
            <td><a href="javascript:void(0)" onclick="S.openTenant(${s.id})" style="font-weight:700;color:var(--ink)">${this.esc(s.name)}</a><div class="small muted">/s/${this.esc(s.slug)} • ${this.esc(s.product_count)} products</div></td>
            <td><div style="font-weight:600">${this.esc(s.owner_name)}</div><div class="small muted">${this.esc(s.owner_email)}</div></td>
            <td><div style="display:flex;gap:4px;align-items:center;flex-wrap:wrap"><span class="badge badge-blue">${this.esc(s.plan)}</span>${this.badge(s.subscription_status)}</div><div class="small muted" style="margin-top:3px">${s.billing_period || 'monthly'}${s.plan_expires_at ? ' • exp ' + s.plan_expires_at.slice(0, 10) : ''}</div></td>
            <td><b>${this.money(s.mrr)}</b></td>
            <td><b>${s.orders_count}</b> orders<div class="small muted">${this.money(s.gmv)}</div></td>
            <td><span class="small">${s.enabledFeatures}/${s.totalFeatures}</span></td>
            <td>${this.badge(s.status)}</td>
            <td><div style="display:flex;gap:5px;flex-wrap:wrap">
              <button class="btn btn-xs btn-outline btn-sm" onclick="S.openTenant(${s.id})">Manage</button>
              <button class="btn btn-sm btn-outline" title="Open merchant dashboard as this shop" onclick="S.openShopDashboard(${s.id})">Dashboard ↗</button>
              ${s.status === 'active' ? `<button class="btn btn-sm btn-danger" onclick="S.quickShopStatus(${s.id},'suspended')">Suspend</button>` : `<button class="btn btn-sm btn-success" onclick="S.quickShopStatus(${s.id},'active')">Activate</button>`}
            </div></td>
          </tr>`).join('') || '<tr><td colspan="8" class="muted" style="text-align:center;padding:30px">No tenants match these filters.</td></tr>'}
        </tbody>
      </table></div>`;
  },

  applyTenantFilters() {
    S._tenantFilters = {
      q: document.getElementById('tf-q').value, plan: document.getElementById('tf-plan').value,
      status: document.getElementById('tf-status').value, sub: document.getElementById('tf-sub').value
    };
    this.route();
  },

  async quickShopStatus(id, status) {
    if (status === 'suspended' && !confirm('Suspend this store? Its storefront checkout and new orders will immediately stop.')) return;
    try {
      await this.api('/api/saas/shops/' + id, { method: 'PUT', body: { status } });
      this.toast('Shop ' + status);
      this.closeModal();
      this.route();
    } catch (e) { this.toast(e.message); }
  },

  async openShopDashboard(id) {
    try {
      const d = await this.api('/api/saas/shops/' + id + '/impersonate', { method: 'POST' });
      localStorage.setItem('zal_shop_id', String(id));
      window.open(d.url, '_blank');
      this.toast('Opened merchant dashboard for ' + d.shop.name);
    } catch (e) { this.toast(e.message); }
  },

  openCreateTenant() {
    const plans = S.plans.length ? S.plans : [{ id: 'free', name: 'Free' }, { id: 'starter', name: 'Starter' }, { id: 'growth', name: 'Growth' }, { id: 'enterprise', name: 'Enterprise' }];
    S.openModal(`<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px"><h3 style="margin:0">SHOP Onboard New Merchant Tenant</h3><button class="btn btn-sm btn-outline" onclick="S.closeModal()">✕</button></div>
      <div class="form-stack">
        <div class="grid-2"><div><label class="label">Shop Name</label><input id="nt-name" class="input" placeholder="e.g. Pokhara Coffee House"></div><div><label class="label">Shop URL Slug (optional)</label><input id="nt-slug" class="input" placeholder="pokhara-coffee"></div></div>
        <div class="grid-2"><div><label class="label">Owner Full Name</label><input id="nt-owner" class="input" placeholder="Owner name"></div><div><label class="label">Owner Email (Login ID)</label><input id="nt-email" class="input" type="email" placeholder="owner@shop.com"></div></div>
        <div class="grid-2"><div><label class="label">Phone</label><input id="nt-phone" class="input" placeholder="98XXXXXXXX"></div><div><label class="label">Password (leave blank to auto-generate)</label><input id="nt-pass" class="input" placeholder="Auto-generate"></div></div>
        <div class="grid-3"><div><label class="label">Plan</label><select id="nt-plan" class="select">${plans.map(p => `<option value="${p.id}" ${p.id === 'starter' ? 'selected' : ''}>${p.name}</option>`).join('')}</select></div>
          <div><label class="label">Billing Period</label><select id="nt-period" class="select"><option value="monthly">Monthly</option><option value="yearly">Yearly</option></select></div>
          <div><label class="label">Trial Days (0 = paid active)</label><input id="nt-trial" type="number" class="input" value="14" min="0"></div></div>
      </div>
      <button class="btn btn-primary" style="margin-top:16px;background:var(--accent)" onclick="S.submitCreateTenant()">Create Tenant & Login</button>`);
  },

  async submitCreateTenant() {
    try {
      const d = await this.api('/api/saas/shops', {
        method: 'POST',
        body: {
          shopName: document.getElementById('nt-name').value, slug: document.getElementById('nt-slug').value,
          ownerName: document.getElementById('nt-owner').value, email: document.getElementById('nt-email').value,
          phone: document.getElementById('nt-phone').value, password: document.getElementById('nt-pass').value,
          plan: document.getElementById('nt-plan').value, period: document.getElementById('nt-period').value,
          trialDays: Number(document.getElementById('nt-trial').value || 0)
        }
      });
      S.openModal(`<div style="text-align:center;padding:12px"><div style="font-size:44px">✦</div><h3>Tenant Created: ${S.esc(d.shop.name)}</h3><p class="muted">Store URL: <a href="/s/${S.esc(d.shop.slug)}" target="_blank">/s/${S.esc(d.shop.slug)}</a></p>
        ${d.tempPassword ? `<div class="card" style="background:var(--sage-soft);border-color:#C6DCCE;margin:14px 0"><div class="small muted">Owner login password (share with client — shown once):</div><div style="font-size:20px;font-weight:800;letter-spacing:1px;margin-top:6px">${S.esc(d.tempPassword)}</div></div>` : '<p class="small muted">Owner account already existed — attached as shop owner.</p>'}
        <div style="display:flex;gap:8px;justify-content:center;margin-top:16px"><button class="btn btn-primary" style="background:var(--accent)" onclick="S.closeModal();S.route();S.openTenant(${d.shop.id})">Manage This Tenant</button><button class="btn btn-outline" onclick="S.closeModal();S.route()">Done</button></div></div>`);
    } catch (e) { this.toast(e.message); }
  },

  async openTenant(id) {
    try {
      S.tenantDetail = await this.api('/api/saas/shops/' + id);
      S.tenantTab = 'overview';
      S.renderTenantModal();
    } catch (e) { this.toast(e.message); }
  },

  renderTenantModal() {
    const d = S.tenantDetail;
    if (!d) return;
    const s = d.shop;
    let body = '';
    if (S.tenantTab === 'overview') {
      body = `
        <div class="grid-4" style="gap:10px;margin-bottom:14px">
          <div class="card" style="padding:12px"><div class="kpi-label">MRR</div><div style="font-size:20px;font-weight:800;color:var(--accent)">${S.money(d.mrr)}</div></div>
          <div class="card" style="padding:12px"><div class="kpi-label">Total GMV</div><div style="font-size:20px;font-weight:800">${S.money(d.stats.gmv)}</div></div>
          <div class="card" style="padding:12px"><div class="kpi-label">Orders</div><div style="font-size:20px;font-weight:800">${d.stats.orders}</div></div>
          <div class="card" style="padding:12px"><div class="kpi-label">Products / Customers</div><div style="font-size:20px;font-weight:800">${d.stats.products} / ${d.stats.customers}</div></div>
        </div>
        <div class="grid-2">
          <div>
            <b class="small">Subscription & Plan Controls</b>
            <div class="grid-2" style="gap:8px;margin-top:6px">
              <div><label class="label">Plan</label><select id="td-plan" class="select">${d.plans.map(p => `<option value="${p.id}" ${s.plan === p.id ? 'selected' : ''}>${p.name}</option>`).join('')}</select></div>
              <div><label class="label">Billing Period</label><select id="td-period" class="select"><option value="monthly" ${s.billing_period !== 'yearly' ? 'selected' : ''}>Monthly</option><option value="yearly" ${s.billing_period === 'yearly' ? 'selected' : ''}>Yearly</option></select></div>
            </div>
            <div class="grid-2" style="gap:8px;margin-top:8px">
              <div><label class="label">Subscription Status</label><select id="td-sub" class="select">${['trial', 'active', 'past_due', 'cancelled'].map(x => `<option value="${x}" ${s.subscription_status === x ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
              <div><label class="label">Store Status</label><select id="td-status" class="select">${['active', 'suspended', 'paused'].map(x => `<option value="${x}" ${s.status === x ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
            </div>
            <div class="grid-2" style="gap:8px;margin-top:8px">
              <div><label class="label">Permanent Discount %</label><input id="td-disc" type="number" class="input" min="0" max="100" value="${s.subscription_discount_pct || 0}"></div>
              <div><label class="label">Extend Expiry (+Days)</label><div style="display:flex;gap:6px"><input id="td-ext" type="number" class="input" value="30"><button class="btn btn-outline btn-sm" onclick="S.applyExtendOnly()">Extend</button></div></div>
            </div>
            <div class="small muted" style="margin-top:8px">Expires: ${s.plan_expires_at ? S.esc(s.plan_expires_at.slice(0, 10)) : '—'} ${s.trial_ends_at ? ' • Trial ends: ' + S.esc(s.trial_ends_at.slice(0, 10)) : ''}</div>
          </div>
          <div>
            <b class="small">Internal Admin Note (not visible to merchant)</b>
            <textarea id="td-note" class="input" rows="5" style="margin-top:6px" placeholder="Notes about client deal, payment promise, support context…">${S.esc(s.internal_note || '')}</textarea>
            <div class="small muted" style="margin-top:6px">Shop ID: ${s.id} • Owner: ${S.esc(d.owner ? d.owner.email : '')} (${S.esc(d.owner ? d.owner.phone : '')})</div>
          </div>
        </div>
        <div style="display:flex;gap:8px;margin-top:14px;flex-wrap:wrap">
          <button class="btn btn-primary" style="background:var(--accent)" onclick="S.saveTenantControls(${s.id})">Save Changes</button>
          <button class="btn btn-outline" onclick="S.openShopDashboard(${s.id})">Open Merchant Dashboard ↗</button>
          <button class="btn btn-outline" onclick="S.closeModal();S.openInvoiceFor(${s.id},'${s.plan}')">Generate Subscription Invoice</button>
          <a class="btn btn-outline" href="/s/${S.esc(s.slug)}" target="_blank">View Storefront ↗</a>
        </div>
        <hr style="border:0;border-top:1px solid var(--surface-2);margin:16px 0">
        <b class="small">Recent Orders (last ${d.recentOrders.length})</b>
        <div class="table-wrap" style="margin-top:6px"><table class="table"><thead><tr><th>Order</th><th>Customer</th><th>Total</th><th>Status</th><th>Date</th></tr></thead><tbody>
          ${d.recentOrders.map(o => `<tr><td><b>${S.esc(o.order_number)}</b></td><td>${S.esc(o.shipping_name)}</td><td>${S.money(o.total)}</td><td>${S.badge(o.status)}</td><td class="small muted">${S.fmtDT(o.created_at)}</td></tr>`).join('') || '<tr><td colspan="5" class="muted small">No orders yet.</td></tr>'}
        </tbody></table></div>`;
    } else if (S.tenantTab === 'features') {
      body = `<p class="small muted" style="margin-top:0">Overrides for this specific shop. Toggling overrides plan defaults (useful for enterprise custom deals or demos). Currently <b>${Object.values(d.effectiveFeatures).filter(Boolean).length}/${d.featureCatalog.length}</b> enabled.</p>
        ${d.featureCatalog.map(f => {
          const on = d.effectiveFeatures[f.key];
          const overridden = d.overrides && d.overrides[f.key] !== undefined;
          return `<div class="feature-toggle-row"><div><b>${S.esc(f.label)}</b> <span class="small muted">(${S.esc(f.group)})</span>${overridden ? ' <span class="badge badge-blue" style="font-size:10px">custom</span>' : ''}</div>
            <div style="display:flex;align-items:center;gap:10px"><span class="${on ? 'feat-on' : 'feat-off'}">${on ? 'ENABLED' : 'DISABLED'}</span>
            <button class="btn btn-sm ${on ? 'btn-outline' : 'btn-success'}" onclick="S.toggleShopFeature(${s.id},'${f.key}',${on ? 'false' : 'true'})">${on ? 'Disable' : 'Enable'}</button></div></div>`;
        }).join('')}
        <div style="display:flex;gap:8px;margin-top:12px"><button class="btn btn-outline btn-sm" onclick="S.resetShopFeatures(${s.id})">↺ Reset to Plan Defaults</button></div>`;
    } else if (S.tenantTab === 'billing') {
      body = `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px"><b class="small">Subscription Invoices (${d.invoices.length})</b><button class="btn btn-sm btn-primary" style="background:var(--accent)" onclick="S.closeModal();S.openInvoiceFor(${s.id},'${s.plan}')">+ Generate Invoice</button></div>
        <div class="table-wrap"><table class="table"><thead><tr><th>Invoice</th><th>Plan</th><th>Amount</th><th>Status</th><th>Action</th></tr></thead><tbody>
          ${d.invoices.map(i => `<tr><td><b>${S.esc(i.invoice_number)}</b><div class="small muted">${S.esc(i.coupon_code || '')} ${i.bs_label ? '• B.S. ' + S.esc(i.bs_label) : ''}</div></td><td>${S.esc(i.plan)} (${i.period})</td><td>${S.money(i.total)}${i.discount ? `<div class="small muted">disc ${S.money(i.discount)}</div>` : ''}</td><td>${S.badge(i.status)}</td>
            <td>${i.status !== 'paid' ? `<button class="btn btn-sm btn-success" onclick="S.markInvoicePaid(${i.id})">Mark Paid</button>` : '<span class="small muted">Paid</span>'}</td></tr>`).join('') || '<tr><td colspan="5" class="muted small">No subscription invoices.</td></tr>'}
        </tbody></table></div>`;
    } else if (S.tenantTab === 'members') {
      body = `<b class="small">Team Members (${d.members.length}) & Domains (${d.domains.length})</b>
        ${d.members.map(m => `<div class="kv-row"><span><b>${S.esc(m.name)}</b> <span class="muted small">${S.esc(m.email)}</span></span><span class="badge badge-blue">${S.esc(m.role)}</span></div>`).join('')}
        <h4 style="margin:16px 0 6px">Connected Domains</h4>
        ${d.domains.map(dm => `<div class="kv-row"><span>${S.esc(dm.domain)}</span>${S.badge(dm.status)}</div>`).join('') || '<p class="small muted">No custom domains connected.</p>'}`;
    }

    S.openModal(`
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px">
        <div><h2 style="margin:0;font-size:20px">${S.esc(s.name)}</h2><div class="small muted">/s/${S.esc(s.slug)} • Created ${S.esc(s.created_at.slice(0, 10))} • <span class="badge badge-blue">${S.esc(s.plan)}</span> ${S.badge(s.status)} ${S.badge(s.subscription_status)}</div></div>
        <button class="btn btn-sm btn-outline" onclick="S.closeModal()">✕ Close</button>
      </div>
      <div style="display:flex;border-bottom:1px solid var(--rule);margin-top:14px;gap:4px">
        ${[['overview', 'Overview & Controls'], ['features', 'Feature Flags'], ['billing', 'Invoices'], ['members', 'Team & Domains']].map(([k, label]) => `<button class="tab-pill ${S.tenantTab === k ? 'active' : ''}" onclick="S.switchTenantTab('${k}')">${label}</button>`).join('')}
      </div>
      <div style="padding-top:16px">${body}</div>`, true);
  },

  switchTenantTab(t) { S.tenantTab = t; S.renderTenantModal(); },

  async applyExtendOnly() {
    const d = S.tenantDetail; if (!d) return;
    try {
      await S.api('/api/saas/shops/' + d.shop.id, { method: 'PUT', body: { extendDays: Number(document.getElementById('td-ext').value || 30) } });
      S.toast('Subscription extended'); S.tenantDetail = await S.api('/api/saas/shops/' + d.shop.id); S.renderTenantModal(); S.route();
    } catch (e) { S.toast(e.message); }
  },

  async saveTenantControls(id) {
    try {
      const body = {
        plan: document.getElementById('td-plan').value, period: document.getElementById('td-period').value,
        subscription_status: document.getElementById('td-sub').value, status: document.getElementById('td-status').value,
        subscription_discount_pct: Number(document.getElementById('td-disc').value || 0), internal_note: document.getElementById('td-note').value
      };
      await S.api('/api/saas/shops/' + id, { method: 'PUT', body });
      S.toast('Tenant updated');
      S.tenantDetail = await S.api('/api/saas/shops/' + id);
      S.renderTenantModal(); S.route();
    } catch (e) { S.toast(e.message); }
  },

  async toggleShopFeature(id, key, val) {
    try {
      await S.api('/api/saas/shops/' + id + '/features', { method: 'POST', body: { features: { [key]: val } } });
      S.tenantDetail = await S.api('/api/saas/shops/' + id);
      S.renderTenantModal(); S.toast('Feature flag updated (takes effect immediately)');
    } catch (e) { S.toast(e.message); }
  },

  async resetShopFeatures(id) {
    try {
      await S.api('/api/saas/shops/' + id + '/features', { method: 'POST', body: { reset: true } });
      S.tenantDetail = await S.api('/api/saas/shops/' + id);
      S.renderTenantModal(); S.toast('Feature overrides reset to plan defaults');
    } catch (e) { S.toast(e.message); }
  },

  // ────────────────────────── 3. USERS ──────────────────────────
  async tab_users(view) {
    const q = S._userQ || '';
    const d = await this.api('/api/saas/users?q=' + encodeURIComponent(q));
    view.innerHTML = `
      <div class="dash-head"><div><h1>Platform Users (${d.users.length})</h1><div class="muted small">All merchant owners, staff accounts and platform superadmins</div></div>
        <div style="display:flex;gap:8px"><input id="uq" class="input" placeholder="Search name, email, phone…" value="${S.esc(q)}" style="width:260px" onkeydown="if(event.key==='Enter'){S._userQ=this.value;S.route()}"><button class="btn btn-outline btn-sm" onclick="S._userQ=document.getElementById('uq').value;S.route()">Search</button></div></div>
      <div class="table-wrap"><table class="table">
        <thead><tr><th>User</th><th>Shops / Memberships</th><th>Role</th><th>Last Login</th><th>Status</th><th>Actions</th></tr></thead>
        <tbody>${d.users.map(u => `<tr>
          <td><b>${S.esc(u.name)}</b><div class="small muted">${S.esc(u.email)} • ${S.esc(u.phone || '')}</div></td>
          <td>${u.shops.map(s => `<div class="small">${S.esc(s.shop_name)} <span class="muted">(${S.esc(s.role)})</span></div>`).join('') || '<span class="small muted">No shops (superadmin)</span>'}</td>
          <td>${u.is_superadmin ? '<span class="badge" style="background:var(--ochre-soft);color:var(--ochre)">SUPERADMIN</span>' : '<span class="badge badge-gray">Merchant</span>'}</td>
          <td class="small muted">${u.last_login_at ? S.fmtDT(u.last_login_at) : 'Never'}</td>
          <td>${S.badge(u.status || 'active')}</td>
          <td><div style="display:flex;gap:5px;flex-wrap:wrap">
            <button class="btn btn-sm btn-outline" onclick="S.resetUserPass(${u.id})">Reset PW</button>
            <button class="btn btn-sm btn-outline" onclick="S.toggleSuperadmin(${u.id},${u.is_superadmin ? 'false' : 'true'})">${u.is_superadmin ? 'Revoke SA' : 'Make SA'}</button>
            ${u.status !== 'suspended' ? `<button class="btn btn-sm btn-danger" onclick="S.userStatus(${u.id},'suspended')">Suspend</button>` : `<button class="btn btn-sm btn-success" onclick="S.userStatus(${u.id},'active')">Activate</button>`}
          </div></td>
        </tr>`).join('')}</tbody>
      </table></div>`;
  },

  async resetUserPass(id) {
    if (!confirm('Reset password for this user? All their active login sessions will be logged out.')) return;
    try {
      const d = await S.api('/api/saas/users/' + id + '/reset-password', { method: 'POST' });
      S.openModal(`<h3 style="margin-top:0">Password Reset Successful</h3><p class="muted">Share this temporary password securely with the user (shown only once):</p><div class="card" style="background:var(--sage-soft);text-align:center;font-size:22px;font-weight:800;padding:16px">${S.esc(d.tempPassword)}</div><button class="btn btn-primary" style="margin-top:14px" onclick="S.closeModal()">Done</button>`);
    } catch (e) { S.toast(e.message); }
  },

  async toggleSuperadmin(id, grant) {
    if (grant && !confirm('Grant platform SUPERADMIN access? They will be able to manage all shops, users, settings and billing.')) return;
    try { await S.api('/api/saas/users/' + id + '/superadmin', { method: 'POST', body: { is_superadmin: grant } }); S.toast('Superadmin privilege updated'); S.route(); } catch (e) { S.toast(e.message); }
  },

  async userStatus(id, status) {
    if (status === 'suspended' && !confirm('Suspend this user account and force logout all sessions?')) return;
    try { await S.api('/api/saas/users/' + id + '/status', { method: 'POST', body: { status } }); S.toast('User ' + status); S.route(); } catch (e) { S.toast(e.message); }
  },

  // ────────────────────────── 4. BILLING ──────────────────────────
  async tab_billing(view) {
    const st = S._invStatus || '';
    const d = await this.api('/api/saas/billing' + (st ? '?status=' + encodeURIComponent(st) : ''));
    S._billingData = d;
    const su = d.summary;
    view.innerHTML = `
      <div class="dash-head"><div><h1>SaaS Subscription Billing</h1><div class="muted small">Merchant subscription fees paid TO the platform (separate from customer order payments)</div></div>
        <button class="btn btn-primary btn-sm" style="background:var(--accent)" onclick="S.openInvoiceFor()">+ Generate Invoice</button></div>
      <div class="grid-4" style="margin-bottom:16px">
        <div class="card"><div class="kpi-label">Collected (Last 30 days)</div><div class="kpi-value" style="color:var(--sage)">${S.money(su.paid30)}</div></div>
        <div class="card"><div class="kpi-label">Collected (All time)</div><div class="kpi-value">${S.money(su.paidAll)}</div></div>
        <div class="card"><div class="kpi-label">Pending Invoices</div><div class="kpi-value">${S.money(su.pendingAmount)}</div><div class="small muted">${su.pendingCount} invoices awaiting payment</div></div>
        <div class="card"><div class="kpi-label">Overdue Invoices</div><div class="kpi-value" style="color:var(--oxblood)">${S.money(su.overdueAmount)}</div><div class="small muted">${su.overdueCount} overdue</div></div>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">
        <div style="display:flex;gap:6px;align-items:center"><span class="small muted">Filter:</span>${['', 'pending', 'paid', 'overdue', 'cancelled'].map(x => `<button class="btn btn-sm ${st === x ? 'btn-primary' : 'btn-outline'}" ${st === x ? 'style="background:var(--accent)"' : ''} onclick="S._invStatus='${x}';S.route()">${x || 'All'}</button>`).join('')}</div>
        <b class="small">COUPON SaaS Promo Coupons</b>
      </div>
      <div class="grid-2" style="grid-template-columns:2fr 1fr;align-items:start">
        <div class="table-wrap"><table class="table">
          <thead><tr><th>Invoice</th><th>Shop</th><th>Plan</th><th>Total</th><th>Status</th><th>Due / Paid</th><th>Actions</th></tr></thead>
          <tbody>${d.invoices.map(i => `<tr>
            <td><b>${S.esc(i.invoice_number)}</b><div class="small muted">B.S. ${S.esc(i.bs_label || '')}</div></td>
            <td><a href="javascript:void(0)" onclick="S.openTenant(${i.shop_id})" style="font-weight:600;color:var(--ink)">${S.esc(i.shop_name)}</a></td>
            <td>${S.esc(i.plan)} <span class="small muted">(${i.period})</span></td>
            <td><b>${S.money(i.total)}</b>${i.discount ? `<div class="small muted">save ${S.money(i.discount)}</div>` : ''}${i.coupon_code ? `<div class="small" style="color:var(--ochre)">${S.esc(i.coupon_code)}</div>` : ''}</td>
            <td>${S.badge(i.status)}</td>
            <td class="small muted">${i.status === 'paid' ? S.fmtDT(i.paid_at) : 'Due ' + S.esc(i.due_at)}</td>
            <td>${i.status !== 'paid' && i.status !== 'cancelled' ? `<div style="display:flex;gap:4px;flex-wrap:wrap"><button class="btn btn-sm btn-success" onclick="S.markInvoicePaid(${i.id})">Mark Paid</button><button class="btn btn-sm btn-outline" onclick="S.invoiceStatus(${i.id},'cancelled')">Cancel</button></div>` : '<span class="small muted">—</span>'}</td>
          </tr>`).join('') || '<tr><td colspan="7" class="muted small" style="text-align:center;padding:20px">No invoices in this filter.</td></tr>'}</tbody>
        </table></div>
        <div>
          <div class="card" style="margin-bottom:12px;background:var(--surface-2);border-color:var(--rule)">
            <b class="small">Create Platform Promo Code</b>
            <div class="grid-2" style="gap:8px;margin-top:8px"><input id="sc-code" class="input" placeholder="CODE e.g. NEW50"><input id="sc-pct" type="number" class="input" placeholder="% off" value="20"></div>
            <div class="grid-2" style="gap:8px;margin-top:8px"><input id="sc-max" type="number" class="input" placeholder="Max uses (0=∞)" value="0"><input id="sc-exp" type="date" class="input"></div>
            <button class="btn btn-sm btn-primary" style="margin-top:8px;background:var(--accent)" onclick="S.createSaasCoupon()">Create Coupon</button>
          </div>
          ${d.coupons.map(c => `<div class="card" style="padding:10px 12px;margin-bottom:8px;display:flex;justify-content:space-between;align-items:center">
            <div><b>${S.esc(c.code)}</b> <span class="badge badge-blue">${c.percent_off}% OFF</span><div class="small muted">Used ${c.used_count}/${c.max_uses || '∞'} ${c.expires_at ? '• exp ' + S.esc(c.expires_at) : ''}</div></div>
            <button class="btn btn-sm ${c.active ? 'btn-outline' : 'btn-success'}" onclick="S.toggleSaasCoupon(${c.id})">${c.active ? 'Disable' : 'Enable'}</button>
          </div>`).join('')}
        </div>
      </div>`;
  },

  async openInvoiceFor(shopId = null, planId = null) {
    const d = S._billingData || await S.api('/api/saas/billing');
    S._billingData = d;
    let shops = S.tenantsCache;
    if (!shops.length) shops = (await S.api('/api/saas/shops')).shops;
    const sid = shopId || (shops[0] && shops[0].id);
    S.openModal(`<h3 style="margin-top:0">Generate Subscription Invoice</h3>
      <div class="form-stack">
        <div><label class="label">Merchant Shop</label><select id="gi-shop" class="select">${shops.map(s => `<option value="${s.id}" ${Number(s.id) === Number(sid) ? 'selected' : ''}>${S.esc(s.name)} (${S.esc(s.plan)})</option>`).join('')}</select></div>
        <div class="grid-2"><div><label class="label">Plan</label><select id="gi-plan" class="select">${d.plans.map(p => `<option value="${p.id}" ${p.id === (planId || 'growth') ? 'selected' : ''}>${p.name} — Rs ${p.monthly}/mo</option>`).join('')}</select></div>
          <div><label class="label">Period</label><select id="gi-period" class="select"><option value="monthly">Monthly</option><option value="yearly">Yearly</option></select></div></div>
        <div class="grid-2"><div><label class="label">Promo Coupon (optional)</label><select id="gi-coupon" class="select"><option value="">None</option>${d.coupons.filter(c => c.active).map(c => `<option value="${S.esc(c.code)}">${S.esc(c.code)} (${c.percent_off}% off)</option>`).join('')}</select></div>
          <div><label class="label">Payment Due In (days)</label><input id="gi-due" type="number" class="input" value="7"></div></div>
      </div>
      <div class="small muted" style="margin-top:10px">Tip: Any permanent shop discount (%) from Tenant Controls is also applied automatically. On "Mark Paid", the shop's plan expiry extends automatically.</div>
      <button class="btn btn-primary" style="margin-top:14px;background:var(--accent)" onclick="S.submitInvoice()">Create Invoice</button>`);
  },

  async submitInvoice() {
    try {
      await S.api('/api/saas/invoices', { method: 'POST', body: { shopId: Number(document.getElementById('gi-shop').value), plan: document.getElementById('gi-plan').value, period: document.getElementById('gi-period').value, couponCode: document.getElementById('gi-coupon').value, dueDays: Number(document.getElementById('gi-due').value || 7) } });
      S.closeModal(); S.toast('Subscription invoice created'); S.route();
    } catch (e) { S.toast(e.message); }
  },

  async markInvoicePaid(id) {
    try {
      await S.api('/api/saas/invoices/' + id + '/status', { method: 'POST', body: { action: 'mark_paid', method: 'esewa/manual' } });
      S.toast('Invoice marked paid & plan extended');
      if (S.tenantDetail) { S.tenantDetail = await S.api('/api/saas/shops/' + S.tenantDetail.shop.id); S.renderTenantModal(); }
      S.route();
    } catch (e) { S.toast(e.message); }
  },

  async invoiceStatus(id, status) {
    try { await S.api('/api/saas/invoices/' + id + '/status', { method: 'POST', body: { action: 'set_status', status } }); S.toast('Invoice updated'); S.route(); } catch (e) { S.toast(e.message); }
  },

  async createSaasCoupon() {
    try {
      await S.api('/api/saas/coupons', { method: 'POST', body: { code: document.getElementById('sc-code').value, percent_off: Number(document.getElementById('sc-pct').value), max_uses: Number(document.getElementById('sc-max').value || 0), expires_at: document.getElementById('sc-exp').value } });
      S.toast('SaaS coupon created'); S.route();
    } catch (e) { S.toast(e.message); }
  },

  async toggleSaasCoupon(id) {
    try { await S.api('/api/saas/coupons/' + id + '/toggle', { method: 'POST' }); S.route(); } catch (e) { S.toast(e.message); }
  },

  // ────────────────────────── 5. PLANS & FEATURE MATRIX ──────────────────────────
  async tab_plans(view) {
    const d = await this.api('/api/saas/settings');
    const plans = d.plans;
    view.innerHTML = `
      <div class="dash-head"><div><h1>Plans Pricing & Feature Matrix</h1><div class="muted small">Editing prices here immediately updates merchant Billing tab, plan upgrades and subscription invoices</div></div>
        <button class="btn btn-primary btn-sm" style="background:var(--accent)" onclick="S.savePlanOverrides()">SAVE Save Plan Changes</button></div>
      <div class="grid-4" style="margin-bottom:18px">
        ${plans.map(p => `<div class="plan-card-edit">
          <div style="display:flex;justify-content:space-between;align-items:center"><b style="font-size:16px">${S.esc(p.name)}</b><span class="badge badge-blue">${p.id}</span></div>
          <label class="label" style="margin-top:10px">Monthly Price (NPR)</label><input type="number" class="input" id="po-m-${p.id}" value="${p.monthly}">
          <label class="label" style="margin-top:8px">Yearly Price (NPR)</label><input type="number" class="input" id="po-y-${p.id}" value="${p.yearly}">
          <label class="label" style="margin-top:8px">Product Limit</label><input type="number" class="input" id="po-pl-${p.id}" value="${p.productLimit}">
          <label class="label" style="margin-top:8px">Staff Limit</label><input type="number" class="input" id="po-sl-${p.id}" value="${p.staffLimit}">
          <label class="pill-switch" style="margin-top:10px"><input type="checkbox" id="po-cd-${p.id}" ${p.customDomain ? 'checked' : ''}> Custom Domain Allowed</label>
        </div>`).join('')}
      </div>
      <div class="card">
        <h3 style="margin-top:0">Default Plan Feature Matrix</h3>
        <p class="small muted">Default flags by plan tier. Individual shops can be overridden from Tenant → Feature Flags.</p>
        <div class="table-wrap"><table class="table"><thead><tr><th>Feature</th>${plans.map(p => `<th>${S.esc(p.name)}</th>`).join('')}</tr></thead><tbody>
          ${d.featureCatalog.map(f => `<tr><td><b>${S.esc(f.label)}</b><div class="small muted">${S.esc(f.group)}</div></td>${plans.map(p => {
            const v = d.planFeaturesDefaults[p.id] ? d.planFeaturesDefaults[p.id][f.key] : false;
            return `<td class="${v ? 'matrix-yes' : 'matrix-no'}" style="text-align:center;font-size:16px">${v ? '✓' : '—'}</td>`;
          }).join('')}</tr>`).join('')}
        </tbody></table></div>
      </div>`;
    S._planIds = plans.map(p => p.id);
  },

  async savePlanOverrides() {
    try {
      const plan_overrides = {};
      for (const id of S._planIds || ['free', 'starter', 'growth', 'enterprise']) {
        plan_overrides[id] = {
          monthly: Number(document.getElementById('po-m-' + id).value || 0),
          yearly: Number(document.getElementById('po-y-' + id).value || 0),
          productLimit: Number(document.getElementById('po-pl-' + id).value || 1),
          staffLimit: Number(document.getElementById('po-sl-' + id).value || 0),
          customDomain: !!document.getElementById('po-cd-' + id).checked
        };
      }
      await S.api('/api/saas/settings', { method: 'PUT', body: { plan_overrides } });
      S.toast('Plan pricing saved & live for all merchants');
    } catch (e) { S.toast(e.message); }
  },

  // ────────────────────────── 6. DOMAINS ──────────────────────────
  async tab_domains(view) {
    const d = await this.api('/api/saas/domains');
    view.innerHTML = `
      <div class="dash-head"><div><h1>Custom Domains (${d.domains.length})</h1><div class="muted small">All merchant custom domains pointing to this platform. Active domains serve their shop directly on host routing.</div></div></div>
      <div class="table-wrap"><table class="table"><thead><tr><th>Domain</th><th>Shop</th><th>Status</th><th>Verified</th><th>Added</th><th>Actions</th></tr></thead><tbody>
        ${d.domains.map(dm => `<tr><td><b>${S.esc(dm.domain)}</b><div class="small muted">Token: ${S.esc(dm.verification_token || '')}</div></td><td><a href="javascript:void(0)" onclick="S.openTenant(${dm.shop_id})">${S.esc(dm.shop_name)}</a></td><td>${S.badge(dm.status)}</td><td>${dm.verified ? '✓' : '✕'}</td><td class="small muted">${S.esc(dm.created_at.slice(0, 10))}</td>
          <td><div style="display:flex;gap:6px">${dm.status !== 'active' ? `<button class="btn btn-sm btn-success" onclick="S.verifyDomain(${dm.id})">Force Verify</button>` : ''}<button class="btn btn-sm btn-outline" onclick="S.deleteDomain(${dm.id})">Remove</button></div></td>
        </tr>`).join('') || '<tr><td colspan="6" class="muted small" style="text-align:center;padding:24px">No custom domains added by merchants yet. (Merchant Dashboard → Domains, API & Webhooks to add one)</td></tr>'}
      </tbody></table></div>`;
  },

  async verifyDomain(id) { try { await S.api('/api/saas/domains/' + id + '/verify', { method: 'POST' }); S.toast('Domain activated'); S.route(); } catch (e) { S.toast(e.message); } },
  async deleteDomain(id) { if (!confirm('Remove this domain mapping?')) return; try { await S.api('/api/saas/domains/' + id, { method: 'DELETE' }); S.toast('Domain removed'); S.route(); } catch (e) { S.toast(e.message); } },

  // ────────────────────────── 7. ANNOUNCEMENTS ──────────────────────────
  async tab_announcements(view) {
    const d = await this.api('/api/saas/announcements');
    view.innerHTML = `
      <div class="dash-head"><div><h1>Platform Announcements (${d.announcements.length})</h1><div class="muted small">Active broadcasts appear as banners inside targeted merchant dashboards</div></div><button class="btn btn-primary btn-sm" style="background:var(--accent)" onclick="S.openCreateAnnouncement()">+ New Broadcast</button></div>
      <div class="table-wrap"><table class="table"><thead><tr><th>Title & Message</th><th>Kind</th><th>Audience</th><th>Status</th><th>Actions</th></tr></thead><tbody>
        ${d.announcements.map(a => `<tr><td><b>${S.esc(a.title)}</b><div class="small muted" style="max-width:520px">${S.esc(a.body)}</div></td><td>${S.badge(a.kind)}</td><td><b>${S.esc(a.audience)}</b>${a.shop_name ? `<div class="small muted">${S.esc(a.shop_name)}</div>` : ''}</td><td>${a.active ? '<span class="badge badge-green">Live</span>' : '<span class="badge badge-gray">Hidden</span>'}</td>
          <td><div style="display:flex;gap:6px"><button class="btn btn-sm btn-outline" onclick="S.toggleAnnouncement(${a.id})">${a.active ? 'Hide' : 'Show'}</button><button class="btn btn-sm btn-danger" onclick="S.deleteAnnouncement(${a.id})">Delete</button></div></td></tr>`).join('')}
      </tbody></table></div>`;
  },

  async openCreateAnnouncement() {
    let shops = S.tenantsCache;
    if (!shops.length) { try { shops = (await S.api('/api/saas/shops')).shops; } catch (_) { shops = []; } }
    S.openModal(`<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px"><h3 style="margin:0">BROADCAST New Merchant Announcement</h3><button class="btn btn-sm btn-outline" onclick="S.closeModal()">✕</button></div>
      <div class="form-stack">
        <div><label class="label">Title</label><input id="an-title" class="input" placeholder="e.g., Dashain Support Hours Update"></div>
        <div><label class="label">Message</label><textarea id="an-body" class="input" rows="3" placeholder="Message shown to merchants…"></textarea></div>
        <div class="grid-3"><div><label class="label">Type</label><select id="an-kind" class="select"><option value="info">Info (Blue)</option><option value="warning">Warning (Amber)</option><option value="promo">Promo (Green)</option><option value="maintenance">Maintenance (Red)</option></select></div>
          <div><label class="label">Audience</label><select id="an-aud" class="select" onchange="document.getElementById('an-shop-wrap').style.display=this.value==='shop'?'block':'none'"><option value="all">All Merchants</option><option value="paid">Paid Plans Only</option><option value="trial">Trial Shops</option><option value="shop">Specific Shop…</option></select></div>
          <div id="an-shop-wrap" style="display:none"><label class="label">Shop</label><select id="an-shop" class="select">${shops.map(s => `<option value="${s.id}">${S.esc(s.name)}</option>`).join('')}</select></div></div>
      </div>
      <button class="btn btn-primary" style="margin-top:14px;background:var(--accent)" onclick="S.submitAnnouncement()">Publish Announcement</button>`);
  },

  async submitAnnouncement() {
    try {
      await S.api('/api/saas/announcements', { method: 'POST', body: { title: document.getElementById('an-title').value, body: document.getElementById('an-body').value, kind: document.getElementById('an-kind').value, audience: document.getElementById('an-aud').value, shop_id: Number(document.getElementById('an-shop').value || 0) } });
      S.closeModal(); S.toast('Announcement published'); if (S.tab === 'announcements') S.route();
    } catch (e) { S.toast(e.message); }
  },

  async toggleAnnouncement(id) { try { await S.api('/api/saas/announcements/' + id + '/toggle', { method: 'POST' }); S.route(); } catch (e) { S.toast(e.message); } },
  async deleteAnnouncement(id) { if (!confirm('Delete this announcement?')) return; try { await S.api('/api/saas/announcements/' + id, { method: 'DELETE' }); S.route(); } catch (e) { S.toast(e.message); } },

  // ────────────────────────── 8. SUPPORT TICKETS ──────────────────────────
  async tab_support(view) {
    const st = S._ticketStatus || '';
    const d = await this.api('/api/saas/tickets' + (st ? '?status=' + encodeURIComponent(st) : ''));
    view.innerHTML = `
      <div class="dash-head"><div><h1>Merchant Support Tickets</h1><div class="muted small">Merchants submit tickets from their dashboard (Support & Helpdesk link in sidebar)</div></div>
        <div style="display:flex;gap:6px">${['', 'open', 'in_progress', 'resolved', 'closed'].map(x => `<button class="btn btn-sm ${st === x ? 'btn-primary' : 'btn-outline'}" ${st === x ? 'style="background:var(--accent)"' : ''} onclick="S._ticketStatus='${x}';S.route()">${x || 'All'}</button>`).join('')}</div></div>
      <div class="table-wrap"><table class="table"><thead><tr><th>#</th><th>Subject</th><th>Shop</th><th>Priority</th><th>Status</th><th>Updated</th><th></th></tr></thead><tbody>
        ${d.tickets.map(t => `<tr><td><b>#${t.id}</b></td><td><b>${S.esc(t.subject)}</b><div class="small muted">${S.esc(t.category)} • ${t.replyCount} messages</div></td><td>${S.esc(t.shop_name || '')}</td><td>${S.badge(t.priority)}</td><td>${S.badge(t.status)}</td><td class="small muted">${S.fmtDT(t.updated_at)}</td><td><button class="btn btn-sm btn-outline" onclick="S.openTicket(${t.id})">Open</button></td></tr>`).join('') || '<tr><td colspan="7" class="muted small" style="text-align:center;padding:24px">No tickets in this filter.</td></tr>'}
      </tbody></table></div>`;
  },

  async openTicket(id) {
    try {
      const d = await S.api('/api/saas/tickets/' + id);
      S.openModal(`
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px"><div><h3 style="margin:0">#${d.ticket.id} ${S.esc(d.ticket.subject)}</h3><div class="small muted" style="margin-top:4px">${S.esc(d.ticket.shop_name || '')} • ${S.esc(d.ticket.category)}</div></div><button class="btn btn-sm btn-outline" onclick="S.closeModal()">✕</button></div>
        <div style="display:flex;gap:6px;margin-top:10px;align-items:center;flex-wrap:wrap"><span class="small muted">Status:</span>${['open', 'in_progress', 'resolved', 'closed'].map(st => `<button class="btn btn-sm ${d.ticket.status === st ? 'btn-primary' : 'btn-outline'}" style="${d.ticket.status === st ? 'background:var(--accent)' : ''}" onclick="S.setTicketStatus(${d.ticket.id},'${st}')">${st}</button>`).join('')}</div>
        <div style="max-height:320px;overflow-y:auto;display:flex;flex-direction:column;gap:8px;margin:14px 0">
          ${d.replies.map(r => `<div class="card" style="padding:10px 12px;background:${r.is_staff ? 'var(--accent-soft)' : 'var(--surface-2)'}"><div class="small"><b>${S.esc(r.author_name)}</b> ${r.is_staff ? '<span class="badge" style="background:var(--accent-soft);color:var(--accent)">Platform Staff</span>' : ''} <span class="muted" style="margin-left:6px">${S.fmtDT(r.created_at)}</span></div><div style="margin-top:5px;font-size:13.5px;white-space:pre-wrap">${S.esc(r.body)}</div></div>`).join('')}
        </div>
        <div style="display:flex;gap:8px"><textarea id="sa-tk-reply" class="input" rows="2" placeholder="Reply to merchant as Platform Support…"></textarea><button class="btn btn-primary" style="background:var(--accent)" onclick="S.replySaTicket(${d.ticket.id})">Reply</button></div>
      `);
    } catch (e) { S.toast(e.message); }
  },

  async replySaTicket(id) {
    const body = document.getElementById('sa-tk-reply').value.trim();
    if (!body) return;
    try { await S.api('/api/saas/tickets/' + id + '/reply', { method: 'POST', body: { body } }); S.openTicket(id); if (S.tab === 'support') S.route(); } catch (e) { S.toast(e.message); }
  },

  async setTicketStatus(id, status) {
    try { await S.api('/api/saas/tickets/' + id + '/status', { method: 'POST', body: { status } }); S.toast('Ticket status: ' + status); S.openTicket(id); if (S.tab === 'support') S.route(); } catch (e) { S.toast(e.message); }
  },

  // ────────────────────────── 9. PLATFORM SETTINGS ──────────────────────────
  async tab_settings(view) {
    const d = await this.api('/api/saas/settings');
    const s = d.settings;
    const plans = d.plans;
    view.innerHTML = `
      <div class="dash-head"><div><h1>Global Platform Settings</h1><div class="muted small">Controls applied across the entire multi-tenant SaaS platform immediately</div></div>
        <button class="btn btn-primary btn-sm" style="background:var(--accent)" onclick="S.savePlatformSettings()">SAVE Save Settings</button></div>
      <div class="grid-2" style="align-items:start">
        <div class="card">
          <h3 style="margin-top:0">Growth & Onboarding</h3>
          <label class="label">Platform Name</label><input id="ps-name" class="input" value="${S.esc(s.platform_name || 'SHREEM')}">
          <div style="margin:14px 0" class="feature-toggle-row"><span>Allow public merchant signup (/login → Register)</span><input type="checkbox" id="ps-signup" ${s.allow_signup ? 'checked' : ''} style="width:18px;height:18px"></div>
          <div class="grid-2">
            <div><label class="label">Default Trial Days (new signups)</label><input id="ps-trial" type="number" class="input" value="${s.default_trial_days != null ? s.default_trial_days : 14}"></div>
            <div><label class="label">Default Plan for New Signups</label><select id="ps-defplan" class="select">${plans.map(p => `<option value="${p.id}" ${(s.default_plan || 'growth') === p.id ? 'selected' : ''}>${p.name}</option>`).join('')}</select></div>
          </div>
          <h3 style="margin-top:20px">Support Contact (for merchants)</h3>
          <div class="grid-2"><div><label class="label">Support Email</label><input id="ps-supemail" class="input" value="${S.esc(s.support_email || '')}"></div><div><label class="label">Support Phone</label><input id="ps-supphone" class="input" value="${S.esc(s.support_phone || '')}"></div></div>
        </div>
        <div class="card">
          <h3 style="margin-top:0">Emergency & Availability Controls</h3>
          <div class="feature-toggle-row" style="background:var(--ochre-soft);border-color:#E8D9B5"><span>NOTICE: Maintenance Mode (pause public storefront checkouts)</span><input type="checkbox" id="ps-maint" ${s.maintenance_mode ? 'checked' : ''} style="width:18px;height:18px"></div>
          <label class="label">Maintenance Message shown to shoppers</label><textarea id="ps-maintmsg" class="input" rows="2">${S.esc(s.maintenance_message || '')}</textarea>
          <div class="feature-toggle-row" style="margin-top:14px"><span>CART Enable Public Storefront Checkout globally</span><input type="checkbox" id="ps-checkout" ${s.public_checkout_enabled !== false ? 'checked' : ''} style="width:18px;height:18px"></div>
          <p class="small muted" style="margin-top:10px">NOTE: Turning off Public Checkout or enabling Maintenance Mode pauses customer website orders immediately, while logged-in merchants can still access their dashboard and POS.</p>
          <hr style="border:0;border-top:1px solid var(--surface-2);margin:14px 0">
          <div class="small muted"><b>Active Environment Keys (.env):</b></div>
          <div class="kv-row"><span>Payment Mode (default)</span><b>Sandbox + Live adapters</b></div>
          <div class="kv-row"><span>Demo Merchant</span><code>demo@shreem.local</code></div>
          <div class="kv-row"><span>SaaS Owner Account</span><code>super@shreem.local</code></div>
        </div>
      </div>`;
  },

  async savePlatformSettings() {
    try {
      await S.api('/api/saas/settings', {
        method: 'PUT',
        body: {
          platform_name: document.getElementById('ps-name').value, allow_signup: document.getElementById('ps-signup').checked,
          default_trial_days: Number(document.getElementById('ps-trial').value || 0), default_plan: document.getElementById('ps-defplan').value,
          maintenance_mode: document.getElementById('ps-maint').checked, maintenance_message: document.getElementById('ps-maintmsg').value,
          public_checkout_enabled: document.getElementById('ps-checkout').checked, support_email: document.getElementById('ps-supemail').value,
          support_phone: document.getElementById('ps-supphone').value
        }
      });
      S.toast('Platform settings saved');
    } catch (e) { S.toast(e.message); }
  },

  // ────────────────────────── 10. AUDIT LOGS ──────────────────────────
  async tab_audit(view) {
    const q = S._auditQ || '';
    const act = S._auditAct || '';
    const d = await this.api('/api/saas/audit?q=' + encodeURIComponent(q) + '&action=' + encodeURIComponent(act));
    view.innerHTML = `
      <div class="dash-head"><div><h1>Audit Trail (${d.logs.length})</h1><div class="muted small">Immutable record of every superadmin action across the platform</div></div>
        <div style="display:flex;gap:8px"><input id="aq" class="input" placeholder="Search actor, ID, details…" value="${S.esc(q)}" style="width:220px">
          <select id="aact" class="select" style="width:170px"><option value="">All Actions</option>${['tenant.', 'user.', 'invoice.', 'coupon.', 'settings.', 'announcement.', 'domain.'].map(p => `<option value="${p}" ${act === p ? 'selected' : ''}>${p}*</option>`).join('')}</select>
          <button class="btn btn-outline btn-sm" onclick="S._auditQ=document.getElementById('aq').value;S._auditAct=document.getElementById('aact').value;S.route()">Filter</button></div></div>
      <div class="table-wrap"><table class="table"><thead><tr><th>Time / B.S.</th><th>Actor</th><th>Action</th><th>Target</th><th>Details</th></tr></thead><tbody>
        ${d.logs.map(l => `<tr><td class="small">${S.fmtDT(l.created_at)}<div class="muted">${S.esc(l.bs_label)}</div></td><td class="small">${S.esc(l.actor_email)}</td><td><span class="badge badge-blue">${S.esc(l.action)}</span></td><td class="small">${S.esc(l.target_type)} #${S.esc(l.target_id)}</td><td><code style="font-size:11.5px;color:var(--ink-2);word-break:break-all">${S.esc(JSON.stringify(l.details).slice(0, 160))}</code></td></tr>`).join('') || '<tr><td colspan="5" class="muted small" style="text-align:center;padding:24px">No audit logs match.</td></tr>'}
      </tbody></table></div>`;
  },

  // ────────────────────────── 10b. THEME STORE ──────────────────────────
  async tab_themes(view) {
    const d = await this.api('/api/saas/templates');
    const ct = await this.api('/api/saas/custom-themes').catch(() => ({ themes: [] }));
    view.innerHTML = `
      <div class="dash-head"><div><h1>Theme Store & Pricing</h1><div class="muted small">Control which storefront designs are live, free or premium, and set annual license prices</div></div>
        <a href="/templates" target="_blank" class="btn btn-sm btn-outline">Open Public Theme Store ↗</a></div>
      <div class="table-wrap"><table class="table"><thead><tr><th>Theme</th><th>Category</th><th>Tier / Badge</th><th>Price (Rs/yr)</th><th>Compare at</th><th>Enabled</th><th>Action</th></tr></thead><tbody>
        ${d.templates.map(t => `<tr>
          <td><div style="display:flex;align-items:center;gap:10px"><span style="width:18px;height:18px;background:${t.swatch.accent};border:1px solid var(--rule);display:inline-block"></span><div><b>${S.esc(t.name)}</b><div class="muted small">${S.esc(t.id)} · ${S.esc(t.hero)}</div></div></div></td>
          <td>${S.esc(t.category)}</td>
          <td><select id="tpl-tier-${S.esc(t.id)}" class="select" style="width:100px"><option value="free" ${t.tier === 'free' ? 'selected' : ''}>Free</option><option value="premium" ${t.tier === 'premium' ? 'selected' : ''}>Premium</option></select></td>
          <td><input id="tpl-price-${S.esc(t.id)}" type="number" min="0" class="input" style="width:100px" value="${Number(t.price || 0)}"></td>
          <td><input id="tpl-cmp-${S.esc(t.id)}" type="number" min="0" class="input" style="width:100px" value="${Number(t.compareAt || 0)}"></td>
          <td><label class="pill-switch"><input type="checkbox" id="tpl-en-${S.esc(t.id)}" ${t.enabled !== false ? 'checked' : ''}> ${t.enabled !== false ? 'Live' : 'Hidden'}</label></td>
          <td><button class="btn btn-sm btn-primary" onclick="S.saveTemplate('${S.esc(t.id)}')">Save</button> <a class="btn btn-sm btn-outline" href="/templates/${S.esc(t.id)}/preview" target="_blank">Preview ↗</a></td>
        </tr>`).join('')}
      </tbody></table></div>
      <div class="dash-head" style="margin-top:28px"><div><h1>Community / Custom Themes (${ct.themes.length})</h1><div class="muted small">Merchant-built themes uploaded through Custom Theme Studio · approve or hide from the public Theme Store</div></div></div>
      <div class="table-wrap"><table class="table"><thead><tr><th>Theme</th><th>Owner Shop</th><th>Status</th><th>Preset</th><th>Moderation</th><th>Action</th></tr></thead><tbody>
        ${ct.themes.map(t => `<tr>
          <td><div style="display:flex;align-items:center;gap:9px"><span style="width:16px;height:16px;background:${t.colors.primary};border:1px solid var(--rule)"></span><div><b>${S.esc(t.name)}</b><div class="small muted">${S.esc(t.slug)}</div></div></div></td>
          <td>Shop #${t.ownerShopId}</td>
          <td>${this.badge(t.status)}</td>
          <td class="small">${S.esc(t.hero)} / ${S.esc(t.grid)}</td>
          <td><span class="badge ${t.moderation === 'hidden' ? 'badge-red' : 'badge-green'}">${t.moderation === 'hidden' ? 'Hidden' : 'Approved'}</span></td>
          <td><button class="btn btn-sm btn-outline" onclick="S.moderateCustomTheme(${t.customThemeId},'${t.moderation === 'hidden' ? 'approved' : 'hidden'}')">${t.moderation === 'hidden' ? 'Approve' : 'Hide'}</button> <a class="btn btn-sm btn-outline" href="/templates/custom/${S.esc(t.slug)}" target="_blank">Preview ↗</a></td>
        </tr>`).join('') || '<tr><td colspan="6" class="muted small" style="text-align:center;padding:24px">No merchant-built themes uploaded yet.</td></tr>'}
      </tbody></table></div>`;
  },

  async moderateCustomTheme(id, moderation) {
    try {
      await this.api('/api/saas/custom-themes/' + id + '/status', { method: 'PUT', body: { moderation } });
      this.toast('Community theme ' + moderation);
      await this.refreshCurrent();
    } catch (e) { this.toast(e.message); }
  },

  async saveTemplate(id) {
    try {
      await this.api('/api/saas/templates/' + encodeURIComponent(id), {
        method: 'PUT',
        body: {
          tier: document.getElementById('tpl-tier-' + id).value,
          price: Number(document.getElementById('tpl-price-' + id).value || 0),
          compareAt: Number(document.getElementById('tpl-cmp-' + id).value || 0),
          enabled: document.getElementById('tpl-en-' + id).checked
        }
      });
      this.toast('Theme settings updated');
      await this.refreshCurrent();
    } catch (e) { this.toast(e.message); }
  },

  // ────────────────────────── 11. HEALTH ──────────────────────────
  async tab_health(view) {
    const d = await this.api('/api/saas/health');
    const sv = d.server;
    view.innerHTML = `
      <div class="dash-head"><div><h1>System Health & Diagnostics</h1><div class="muted small">Live runtime status of Node.js server, SQLite database and webhook delivery</div></div><span class="badge badge-green" style="font-size:12.5px">● ONLINE</span></div>
      <div class="grid-4" style="margin-bottom:16px">
        <div class="card"><div class="kpi-label">SQLite DB Size</div><div class="kpi-value">${d.dbSizeMb} MB</div><div class="small muted" style="word-break:break-all">${S.esc(d.dbFile.split(/[\\/]/).slice(-2).join('/'))}</div></div>
        <div class="card"><div class="kpi-label">Server Memory (RSS / Heap)</div><div class="kpi-value">${sv.memoryMb} MB</div><div class="small muted">Heap used: ${sv.heapUsedMb} MB • ${S.esc(sv.node)}</div></div>
        <div class="card"><div class="kpi-label">Uptime</div><div class="kpi-value">${Math.floor(sv.uptimeSec / 60)}m ${sv.uptimeSec % 60}s</div><div class="small muted">Active sessions: ${sv.activeSessions}</div></div>
        <div class="card"><div class="kpi-label">Webhook Success Rate</div><div class="kpi-value" style="color:${d.webhookStats.successRate > 90 ? 'var(--sage)' : 'var(--ochre)'}">${d.webhookStats.successRate}%</div><div class="small muted">${d.webhookStats.ok} ok • ${d.webhookStats.failed} failed</div></div>
      </div>
      <div class="grid-2">
        <div class="card"><h3 style="margin-top:0">Database Table Row Counts</h3><div class="grid-3" style="gap:10px">
          ${Object.entries(d.tableCounts).map(([t, c]) => `<div class="card" style="padding:10px;background:var(--surface-2)"><div class="small muted">${S.esc(t)}</div><div style="font-size:20px;font-weight:800">${c}</div></div>`).join('')}
        </div>
        <div style="margin-top:12px" class="small muted">Payment modes recorded: Sandbox <b>${sv.paymentsSandboxCount}</b> • Live <b>${sv.paymentsLiveCount}</b></div></div>
        <div class="card"><h3 style="margin-top:0">Recent Webhook Deliveries</h3><div class="table-wrap"><table class="table"><thead><tr><th>Event</th><th>HTTP</th><th>Status</th><th>Time</th></tr></thead><tbody>
          ${d.recentWebhooks.map(w => `<tr><td><b>${S.esc(w.event)}</b></td><td>${w.status_code}</td><td>${w.ok ? '<span class="badge badge-green">OK</span>' : '<span class="badge badge-red">FAIL</span>'}</td><td class="small muted">${w.duration_ms}ms</td></tr>`).join('') || '<tr><td colspan="4" class="muted small">No webhooks triggered yet.</td></tr>'}
        </tbody></table></div></div>
      </div>`;
  }
};

S.init();
