const path = require('path');
const fs = require('fs');
const { get, all, run, insert, update, tx, hashPassword, now, slugify, DATA_DIR } = require('../db');
const { requireAuth, requireShop, requireSuperadmin, userShops } = require('../auth');
const {
  FEATURE_CATALOG,
  PLAN_FEATURES,
  getSetting,
  setSetting,
  getPlans,
  getPlan,
  planFeatures,
  shopFeatures,
  shopMrr,
  nextSubscriptionInvoiceNumber,
  auditLog,
} = require('../saas-config');
const { notify, parseJson, round2 } = require('../util');
const { toBS } = require('../lib/nepali');

function safeParse(json, fb) {
  try {
    return JSON.parse(json);
  } catch (_) {
    return fb;
  }
}

function registerSaasRoutes(app) {
  // ─────────────────────────────────────────────────────────────
  // PUBLIC / MERCHANT PLATFORM ENDPOINTS (announcements, config, support tickets)
  // ─────────────────────────────────────────────────────────────
  app.get('/api/public/platform-config', (req, res) => {
    res.json({
      platformName: getSetting('platform_name', 'SHREEM'),
      maintenanceMode: !!getSetting('maintenance_mode', false),
      maintenanceMessage: getSetting('maintenance_message', 'Maintenance in progress.'),
      publicCheckoutEnabled: getSetting('public_checkout_enabled', true),
    });
  });

  app.get('/api/platform/announcements', requireShop(), (req, res) => {
    const s = req.shop;
    const rows = all('SELECT * FROM announcements WHERE active = 1 ORDER BY id DESC LIMIT 20');
    const visible = rows.filter((a) => {
      if (a.audience === 'all') return true;
      if (a.audience === 'shop') return Number(a.shop_id) === Number(s.id);
      if (a.audience === 'trial') return s.subscription_status === 'trial';
      if (a.audience === 'paid') return s.plan !== 'free' && s.subscription_status !== 'trial';
      return false;
    });
    res.json({
      announcements: visible.slice(0, 5),
      maintenanceMode: !!getSetting('maintenance_mode', false),
      maintenanceMessage: getSetting('maintenance_message', ''),
      allowSignup: !!getSetting('allow_signup', true),
    });
  });

  // Merchant support tickets
  app.get('/api/support/tickets', requireShop(), (req, res) => {
    const rows = all('SELECT * FROM support_tickets WHERE shop_id = ? ORDER BY id DESC LIMIT 50', req.shop.id).map((t) => ({
      ...t,
      replyCount: get('SELECT COUNT(*) AS c FROM ticket_replies WHERE ticket_id = ?', t.id).c,
    }));
    res.json({ tickets: rows });
  });

  app.post('/api/support/tickets', requireShop(), (req, res) => {
    const b = req.body || {};
    const subject = String(b.subject || '').trim();
    const body = String(b.body || '').trim();
    if (!subject || !body) return res.status(400).json({ error: 'Subject and message are required.' });
    const cat = ['general', 'payments', 'technical', 'billing', 'feature_request'].includes(b.category) ? b.category : 'general';
    const prio = ['low', 'normal', 'high', 'urgent'].includes(b.priority) ? b.priority : 'normal';
    const ts = now();
    const tid = insert('support_tickets', {
      shop_id: req.shop.id,
      user_id: req.user.id,
      subject,
      category: cat,
      priority: prio,
      status: 'open',
      created_at: ts,
      updated_at: ts,
      bs_label: toBS(ts).label,
    });
    insert('ticket_replies', {
      ticket_id: tid,
      author_user_id: req.user.id,
      author_name: req.user.name,
      is_staff: 0,
      body,
      created_at: ts,
    });
    res.json({ ok: true, ticket: get('SELECT * FROM support_tickets WHERE id = ?', tid) });
  });

  app.get('/api/support/tickets/:id', requireShop(), (req, res) => {
    const t = get('SELECT * FROM support_tickets WHERE id = ?', req.params.id);
    if (!t || (!req.user.is_superadmin && Number(t.shop_id) !== Number(req.shop.id)))
      return res.status(404).json({ error: 'Ticket not found' });
    const replies = all('SELECT * FROM ticket_replies WHERE ticket_id = ? ORDER BY id ASC', t.id);
    res.json({ ticket: t, replies });
  });

  app.post('/api/support/tickets/:id/reply', requireShop(), (req, res) => {
    const t = get('SELECT * FROM support_tickets WHERE id = ?', req.params.id);
    if (!t || (!req.user.is_superadmin && Number(t.shop_id) !== Number(req.shop.id)))
      return res.status(404).json({ error: 'Ticket not found' });
    const body = String((req.body && req.body.body) || '').trim();
    if (!body) return res.status(400).json({ error: 'Reply message required' });
    const ts = now();
    insert('ticket_replies', {
      ticket_id: t.id,
      author_user_id: req.user.id,
      author_name: req.user.name,
      is_staff: 0,
      body,
      created_at: ts,
    });
    update('support_tickets', 'id = ?', [t.id], {
      status: t.status === 'resolved' || t.status === 'closed' ? 'open' : t.status,
      updated_at: ts,
    });
    res.json({ ok: true, replies: all('SELECT * FROM ticket_replies WHERE ticket_id = ? ORDER BY id ASC', t.id) });
  });

  // ─────────────────────────────────────────────────────────────
  // SUPERADMIN OVERVIEW & ANALYTICS
  // ─────────────────────────────────────────────────────────────
  app.get('/api/saas/overview', requireSuperadmin, (req, res) => {
    const shops = all('SELECT * FROM shops');
    const plans = getPlans();
    const nonCancel = "status NOT IN ('cancelled','returned')";
    const totalOrders = get('SELECT COUNT(*) AS c FROM orders').c;
    const gmv = round2(get(`SELECT COALESCE(SUM(total),0) AS s FROM orders WHERE ${nonCancel}`).s);
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const todayOrders = get(`SELECT COUNT(*) AS c FROM orders WHERE ${nonCancel} AND created_at >= ?`, todayStart.toISOString()).c;
    const gmvToday = round2(
      get(`SELECT COALESCE(SUM(total),0) AS s FROM orders WHERE ${nonCancel} AND created_at >= ?`, todayStart.toISOString()).s,
    );

    const mrr = round2(shops.reduce((sum, s) => sum + shopMrr(s, plans), 0));
    const payingShops = shops.filter((s) => shopMrr(s, plans) > 0).length;
    const totalUsers = get('SELECT COUNT(*) AS c FROM users').c;

    const subRevTotal = round2(get("SELECT COALESCE(SUM(total),0) AS s FROM subscription_invoices WHERE status = 'paid'").s);
    const subRev30 = round2(
      get(
        "SELECT COALESCE(SUM(total),0) AS s FROM subscription_invoices WHERE status = 'paid' AND paid_at >= ?",
        new Date(Date.now() - 30 * 86400000).toISOString(),
      ).s,
    );

    const planDist = all('SELECT plan, COUNT(*) AS count FROM shops GROUP BY plan');
    const statusDist = all('SELECT status, COUNT(*) AS count FROM shops GROUP BY status');
    const paymentMix = all(
      `SELECT payment_method AS method, COUNT(*) AS orders, COALESCE(SUM(total),0) AS volume FROM orders WHERE ${nonCancel} GROUP BY payment_method ORDER BY volume DESC`,
    );

    const gmvChart = [],
      signupChart = [];
    for (let i = 13; i >= 0; i--) {
      const ds = new Date(todayStart.getTime() - i * 86400000);
      const de = new Date(ds.getTime() + 86400000);
      const g = get(
        `SELECT COALESCE(SUM(total),0) AS s, COUNT(*) AS c FROM orders WHERE ${nonCancel} AND created_at >= ? AND created_at < ?`,
        ds.toISOString(),
        de.toISOString(),
      );
      const su = get('SELECT COUNT(*) AS c FROM shops WHERE created_at >= ? AND created_at < ?', ds.toISOString(), de.toISOString()).c;
      gmvChart.push({ label: ds.toLocaleDateString('en', { month: 'short', day: 'numeric' }), gmv: round2(g.s), orders: g.c });
      signupChart.push({ label: ds.toLocaleDateString('en', { month: 'short', day: 'numeric' }), signups: su });
    }

    const topShops =
      all(`SELECT s.id, s.name, s.slug, s.plan, s.status, COUNT(o.id) AS orders, COALESCE(SUM(CASE WHEN o.status NOT IN ('cancelled','returned') THEN o.total ELSE 0 END),0) AS gmv
 FROM shops s LEFT JOIN orders o ON o.shop_id = s.id GROUP BY s.id ORDER BY gmv DESC LIMIT 8`);

    const riskEvents = get('SELECT COUNT(*) AS c FROM risk_events').c;
    const heldCount = get("SELECT COUNT(*) AS c FROM orders WHERE status = 'awaiting_verification' OR cod_risk_score >= 45").c;
    const advanceProtected = round2(
      get('SELECT COALESCE(SUM(amount_paid),0) AS s FROM orders WHERE payment_method = ? AND amount_paid > 0', 'cod').s,
    );

    res.json({
      kpis: {
        totalShops: shops.length,
        activeShops: shops.filter((s) => s.status === 'active').length,
        suspendedShops: shops.filter((s) => s.status !== 'active').length,
        trialShops: shops.filter((s) => s.subscription_status === 'trial').length,
        payingShops,
        totalUsers,
        totalOrders,
        gmv,
        todayOrders,
        gmvToday,
        mrr,
        arr: round2(mrr * 12),
        arpu: payingShops ? round2(mrr / payingShops) : 0,
        subRevTotal,
        subRev30,
      },
      planDist,
      statusDist,
      paymentMix,
      gmvChart,
      signupChart,
      topShops,
      risk: { riskEvents, heldCount, advanceProtected },
      openTickets: get("SELECT COUNT(*) AS c FROM support_tickets WHERE status IN ('open','in_progress')").c,
      pendingInvoices: get("SELECT COUNT(*) AS c FROM subscription_invoices WHERE status IN ('pending','overdue')").c,
      recentShops: shops
        .sort((a, b) => b.id - a.id)
        .slice(0, 5)
        .map((s) => ({ ...s, mrr: shopMrr(s, plans) })),
      recentAudit: all('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 6'),
    });
  });

  // ─────────────────────────────────────────────────────────────
  // TENANT / SHOP MANAGEMENT
  // ─────────────────────────────────────────────────────────────
  app.get('/api/saas/shops', requireSuperadmin, (req, res) => {
    const q = String(req.query.q || '')
      .trim()
      .toLowerCase();
    const planFilter = String(req.query.plan || '').trim();
    const statusFilter = String(req.query.status || '').trim();
    const subFilter = String(req.query.sub || '').trim();
    const plans = getPlans();
    let shops = all('SELECT * FROM shops ORDER BY id DESC');
    shops = shops.filter((s) => {
      if (planFilter && s.plan !== planFilter) return false;
      if (statusFilter && s.status !== statusFilter) return false;
      if (subFilter && (s.subscription_status || 'active') !== subFilter) return false;
      if (q) {
        const owner = get('SELECT name, email FROM users WHERE id = ?', s.owner_id) || {};
        const hay = `${s.name} ${s.slug} ${s.contact_email} ${owner.email || ''} ${owner.name || ''} ${s.phone}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    const out = shops.map((s) => {
      const owner = get('SELECT id, name, email, phone FROM users WHERE id = ?', s.owner_id) || {};
      const ordersAgg = get(
        "SELECT COUNT(*) AS c, COALESCE(SUM(CASE WHEN status NOT IN ('cancelled','returned') THEN total ELSE 0 END),0) AS gmv FROM orders WHERE shop_id = ?",
        s.id,
      );
      const prodCount = get('SELECT COUNT(*) AS c FROM products WHERE shop_id = ?', s.id).c;
      const domains = get('SELECT COUNT(*) AS c FROM domains WHERE shop_id = ?', s.id).c;
      return {
        id: s.id,
        name: s.name,
        slug: s.slug,
        plan: s.plan,
        status: s.status,
        subscription_status: s.subscription_status || 'active',
        billing_period: s.billing_period || 'monthly',
        plan_expires_at: s.plan_expires_at,
        trial_ends_at: s.trial_ends_at,
        subscription_discount_pct: s.subscription_discount_pct || 0,
        payment_mode: s.payment_mode,
        created_at: s.created_at,
        bs_created: toBS(s.created_at).label,
        owner_name: owner.name || '',
        owner_email: owner.email || '',
        owner_phone: owner.phone || '',
        orders_count: ordersAgg.c,
        gmv: round2(ordersAgg.gmv),
        product_count: prodCount,
        domain_count: domains,
        mrr: shopMrr(s, plans),
        enabledFeatures: Object.values(shopFeatures(s)).filter(Boolean).length,
        totalFeatures: FEATURE_CATALOG.length,
      };
    });
    res.json({ shops: out, plans });
  });

  app.get('/api/saas/shops-export.csv', requireSuperadmin, (req, res) => {
    const rows = all('SELECT * FROM shops ORDER BY id');
    const esc = (v) => (/[",\n]/.test(String(v == null ? '' : v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v == null ? '' : v));
    const lines = ['ID,Shop,Slug,Plan,Status,Subscription,Owner Email,MRR (NPR),Plan Expires,Created At'];
    for (const s of rows) {
      const owner = get('SELECT email FROM users WHERE id = ?', s.owner_id) || {};
      lines.push(
        [
          s.id,
          s.name,
          s.slug,
          s.plan,
          s.status,
          s.subscription_status || 'active',
          owner.email || '',
          shopMrr(s),
          s.plan_expires_at || '',
          s.created_at,
        ]
          .map(esc)
          .join(','),
      );
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="shreem-tenants.csv"');
    res.send(lines.join('\n'));
  });

  app.get('/api/saas/shops/:id', requireSuperadmin, (req, res) => {
    const s = get('SELECT * FROM shops WHERE id = ?', Number(req.params.id));
    if (!s) return res.status(404).json({ error: 'Shop not found' });
    const owner = get('SELECT id, name, email, phone, status, created_at FROM users WHERE id = ?', s.owner_id);
    const members = all(
      'SELECT m.id AS member_id, m.role, u.id AS user_id, u.name, u.email, u.status FROM shop_members m JOIN users u ON u.id = m.user_id WHERE m.shop_id = ?',
      s.id,
    );
    const domains = all('SELECT * FROM domains WHERE shop_id = ? ORDER BY id DESC', s.id);
    const recentOrders = all('SELECT * FROM orders WHERE shop_id = ? ORDER BY id DESC LIMIT 10', s.id);
    const invoices = all('SELECT * FROM subscription_invoices WHERE shop_id = ? ORDER BY id DESC LIMIT 20', s.id);
    const overrides = safeParse(s.features_json, {});
    const stats = {
      products: get('SELECT COUNT(*) AS c FROM products WHERE shop_id = ?', s.id).c,
      customers: get('SELECT COUNT(*) AS c FROM customers WHERE shop_id = ?', s.id).c,
      orders: get('SELECT COUNT(*) AS c FROM orders WHERE shop_id = ?', s.id).c,
      gmv: round2(
        get("SELECT COALESCE(SUM(total),0) AS s FROM orders WHERE shop_id = ? AND status NOT IN ('cancelled','returned')", s.id).s,
      ),
      payments30: round2(
        get(
          "SELECT COALESCE(SUM(amount),0) AS s FROM payments WHERE shop_id = ? AND status = 'success' AND created_at >= ?",
          s.id,
          new Date(Date.now() - 30 * 86400000).toISOString(),
        ).s,
      ),
    };
    res.json({
      shop: s,
      owner,
      members,
      domains,
      recentOrders,
      invoices,
      stats,
      overrides,
      effectiveFeatures: shopFeatures(s),
      planFeaturesDefaults: planFeatures(s.plan),
      mrr: shopMrr(s),
      plans: getPlans(),
      featureCatalog: FEATURE_CATALOG,
    });
  });

  app.post('/api/saas/shops', requireSuperadmin, (req, res) => {
    try {
      const b = req.body || {};
      const name = String(b.shopName || '').trim();
      const email = String(b.email || '')
        .trim()
        .toLowerCase();
      if (!name || !email.includes('@')) return res.status(400).json({ error: 'Shop name and valid owner email required.' });
      const plan = getPlan(b.plan || 'starter');
      const trialDays = b.trialDays !== undefined ? Number(b.trialDays) : Number(getSetting('default_trial_days', 14));

      const result = tx(() => {
        let u = get('SELECT * FROM users WHERE email = ?', email);
        let tempPassword = null;
        if (!u) {
          tempPassword = String(b.password || '') || 'Client@' + Math.floor(100000 + Math.random() * 899999);
          const uid = insert('users', {
            email,
            password_hash: hashPassword(tempPassword),
            name: b.ownerName || email.split('@')[0],
            phone: b.phone || '',
            created_at: now(),
          });
          u = get('SELECT * FROM users WHERE id = ?', uid);
        }
        let slug = slugify(b.slug || name).slice(0, 40) || 'shop';
        const base = slug;
        let n = 1;
        while (get('SELECT id FROM shops WHERE slug = ?', slug)) slug = `${base}-${++n}`;

        const trialEnd = trialDays > 0 ? new Date(Date.now() + trialDays * 86400000).toISOString() : null;
        const sid = insert('shops', {
          owner_id: u.id,
          name,
          slug,
          contact_email: email,
          phone: b.phone || '',
          tagline: 'Powered by SHREEM',
          plan: plan.id,
          billing_period: b.period === 'yearly' ? 'yearly' : 'monthly',
          subscription_status: trialDays > 0 ? 'trial' : 'active',
          trial_ends_at: trialEnd,
          plan_expires_at: trialEnd || new Date(Date.now() + 30 * 86400000).toISOString(),
          created_at: now(),
        });
        insert('shop_members', { shop_id: sid, user_id: u.id, role: 'owner', permissions_json: '{}' });
        if (!get('SELECT id FROM products WHERE shop_id = ? LIMIT 1', sid)) {
          insert('products', {
            shop_id: sid,
            title: 'Sample Product',
            slug: 'sample-product',
            description: 'Your first product — edit it from Dashboard.',
            price: 1200,
            compare_price: 1500,
            wholesale_price: 0,
            wholesale_min_qty: 10,
            stock: 25,
            sku: 'SAMPLE-1',
            images_json: '["/product-art/sample-product.svg"]',
            variants_json: '[]',
            status: 'active',
            featured: 1,
            created_at: now(),
          });
        }
        return { sid, tempPassword };
      });
      auditLog(req, 'tenant.create', {
        targetType: 'shop',
        targetId: result.sid,
        shopId: result.sid,
        details: { name, email, plan: plan.id, trialDays },
      });
      res.json({ ok: true, shop: get('SELECT * FROM shops WHERE id = ?', result.sid), tempPassword: result.tempPassword });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  app.put('/api/saas/shops/:id', requireSuperadmin, (req, res) => {
    const s = get('SELECT * FROM shops WHERE id = ?', Number(req.params.id));
    if (!s) return res.status(404).json({ error: 'Shop not found' });
    const b = req.body || {};
    const patch = {};
    const changes = {};
    const track = (key, val) => {
      if (s[key] !== val) changes[key] = { from: s[key], to: val };
      patch[key] = val;
    };

    if (b.plan !== undefined) {
      const plan = getPlan(b.plan);
      track('plan', plan.id);
    }
    if (b.period !== undefined || b.billing_period !== undefined) {
      track('billing_period', (b.period || b.billing_period) === 'yearly' ? 'yearly' : 'monthly');
    }
    if (b.subscription_status !== undefined) {
      const allowed = ['trial', 'active', 'past_due', 'cancelled'];
      if (!allowed.includes(b.subscription_status)) return res.status(400).json({ error: 'Invalid subscription status' });
      track('subscription_status', b.subscription_status);
    }
    if (b.status !== undefined) {
      if (!['active', 'suspended', 'paused'].includes(b.status)) return res.status(400).json({ error: 'Invalid shop status' });
      track('status', b.status);
    }
    if (b.subscription_discount_pct !== undefined)
      track('subscription_discount_pct', Math.max(0, Math.min(100, Number(b.subscription_discount_pct))));
    if (b.internal_note !== undefined) track('internal_note', String(b.internal_note).slice(0, 1000));
    if (b.name !== undefined && String(b.name).trim()) track('name', String(b.name).trim());
    if (b.contact_email !== undefined) track('contact_email', String(b.contact_email).trim());
    if (b.phone !== undefined) track('phone', String(b.phone).trim());
    if (b.resetFeatures) track('features_json', '{}');

    if (b.extendDays !== undefined && Number(b.extendDays) !== 0) {
      const days = Math.min(3650, Number(b.extendDays));
      const baseDate = s.plan_expires_at && s.plan_expires_at > now() ? new Date(s.plan_expires_at) : new Date();
      const newExp = new Date(baseDate.getTime() + days * 86400000).toISOString();
      track('plan_expires_at', newExp);
      if (s.subscription_status === 'trial' || b.subscription_status === 'trial') {
        const tb = s.trial_ends_at && s.trial_ends_at > now() ? new Date(s.trial_ends_at) : new Date();
        track('trial_ends_at', new Date(tb.getTime() + days * 86400000).toISOString());
      }
    }

    update('shops', 'id = ?', [s.id], patch);
    if (patch.status === 'suspended')
      notify(
        s.id,
        'system',
        'Store suspended by platform admin',
        'Your storefront checkout has been paused. Please open a support ticket from Dashboard.',
        '#settings',
      );
    if (patch.status === 'active' && s.status !== 'active')
      notify(s.id, 'system', 'Store reactivated', 'Your store is active again. Thank you for your patience.', '#overview');
    auditLog(req, 'tenant.update', { targetType: 'shop', targetId: s.id, shopId: s.id, details: changes });
    res.json({ ok: true, shop: get('SELECT * FROM shops WHERE id = ?', s.id), changes });
  });

  app.post('/api/saas/shops/:id/features', requireSuperadmin, (req, res) => {
    const s = get('SELECT * FROM shops WHERE id = ?', Number(req.params.id));
    if (!s) return res.status(404).json({ error: 'Shop not found' });
    const b = req.body || {};
    const clean = {};
    if (!b.reset) {
      for (const f of FEATURE_CATALOG) {
        if (b.features && b.features[f.key] !== undefined) clean[f.key] = !!b.features[f.key];
      }
    }
    update('shops', 'id = ?', [s.id], { features_json: JSON.stringify(clean) });
    auditLog(req, 'tenant.features', { targetType: 'shop', targetId: s.id, shopId: s.id, details: clean });
    res.json({ ok: true, effectiveFeatures: shopFeatures(get('SELECT * FROM shops WHERE id = ?', s.id)) });
  });

  app.post('/api/saas/shops/:id/impersonate', requireSuperadmin, (req, res) => {
    const s = get('SELECT * FROM shops WHERE id = ?', Number(req.params.id));
    if (!s) return res.status(404).json({ error: 'Shop not found' });
    auditLog(req, 'tenant.impersonate', {
      targetType: 'shop',
      targetId: s.id,
      shopId: s.id,
      details: { shopName: s.name, mode: 'open_merchant_dashboard_with_superadmin_privilege' },
    });
    res.json({ ok: true, url: `/dashboard?shop=${s.id}&impersonated=1`, shop: { id: s.id, name: s.name } });
  });

  // ─────────────────────────────────────────────────────────────
  // USERS MANAGEMENT
  // ─────────────────────────────────────────────────────────────
  app.get('/api/saas/users', requireSuperadmin, (req, res) => {
    const q = String(req.query.q || '')
      .trim()
      .toLowerCase();
    let users = all(
      'SELECT id, email, name, phone, is_superadmin, status, last_login_at, created_at FROM users ORDER BY id DESC LIMIT 500',
    );
    users = users.filter((u) => !q || `${u.name} ${u.email} ${u.phone}`.toLowerCase().includes(q));
    const list = users.map((u) => {
      const memberships = all(
        'SELECT m.shop_id, m.role, s.name AS shop_name FROM shop_members m JOIN shops s ON s.id = m.shop_id WHERE m.user_id = ?',
        u.id,
      );
      return { ...u, shops: memberships, ownedCount: memberships.filter((m) => m.role === 'owner').length };
    });
    res.json({ users: list });
  });

  app.post('/api/saas/users/:id/status', requireSuperadmin, (req, res) => {
    const target = get('SELECT * FROM users WHERE id = ?', Number(req.params.id));
    if (!target) return res.status(404).json({ error: 'User not found' });
    const status = req.body && req.body.status === 'suspended' ? 'suspended' : 'active';
    if (status === 'suspended' && target.id === req.user.id)
      return res.status(400).json({ error: 'You cannot suspend your own superadmin account.' });
    run('UPDATE users SET status = ? WHERE id = ?', status, target.id);
    if (status === 'suspended') run('DELETE FROM sessions WHERE user_id = ?', target.id);
    auditLog(req, 'user.status', { targetType: 'user', targetId: target.id, details: { email: target.email, status } });
    res.json({ ok: true, user: get('SELECT id, email, status FROM users WHERE id = ?', target.id) });
  });

  app.post('/api/saas/users/:id/reset-password', requireSuperadmin, (req, res) => {
    const target = get('SELECT * FROM users WHERE id = ?', Number(req.params.id));
    if (!target) return res.status(404).json({ error: 'User not found' });
    const tempPassword = 'SHREEM@' + Math.floor(100000 + Math.random() * 899999);
    run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(tempPassword), target.id);
    run('DELETE FROM sessions WHERE user_id = ?', target.id);
    auditLog(req, 'user.reset_password', { targetType: 'user', targetId: target.id, details: { email: target.email } });
    res.json({ ok: true, tempPassword });
  });

  app.post('/api/saas/users/:id/superadmin', requireSuperadmin, (req, res) => {
    const target = get('SELECT * FROM users WHERE id = ?', Number(req.params.id));
    if (!target) return res.status(404).json({ error: 'User not found' });
    const grant = !!(req.body && req.body.is_superadmin);
    if (!grant && target.id === req.user.id) return res.status(400).json({ error: 'You cannot remove your own superadmin privilege.' });
    run('UPDATE users SET is_superadmin = ? WHERE id = ?', grant ? 1 : 0, target.id);
    auditLog(req, grant ? 'user.grant_superadmin' : 'user.revoke_superadmin', {
      targetType: 'user',
      targetId: target.id,
      details: { email: target.email },
    });
    res.json({ ok: true });
  });

  // ─────────────────────────────────────────────────────────────
  // SUBSCRIPTION BILLING, INVOICES & SAAS COUPONS
  // ─────────────────────────────────────────────────────────────
  app.get('/api/saas/billing', requireSuperadmin, (req, res) => {
    const statusF = String(req.query.status || '');
    let invoices = all(
      'SELECT i.*, s.name AS shop_name, s.slug AS shop_slug FROM subscription_invoices i JOIN shops s ON s.id = i.shop_id ORDER BY i.id DESC LIMIT 300',
    );
    if (statusF) invoices = invoices.filter((i) => i.status === statusF);
    const overdue = get(
      "SELECT COUNT(*) AS c, COALESCE(SUM(total),0) AS s FROM subscription_invoices WHERE status IN ('pending','overdue') AND due_at < ?",
      now().slice(0, 10),
    );
    const pending = get(
      "SELECT COUNT(*) AS c, COALESCE(SUM(total),0) AS s FROM subscription_invoices WHERE status IN ('pending','overdue')",
    );
    const paid30 = get(
      "SELECT COALESCE(SUM(total),0) AS s FROM subscription_invoices WHERE status = 'paid' AND paid_at >= ?",
      new Date(Date.now() - 30 * 86400000).toISOString(),
    );
    const paidAll = get("SELECT COALESCE(SUM(total),0) AS s FROM subscription_invoices WHERE status = 'paid'");
    res.json({
      invoices,
      summary: {
        overdueCount: overdue.c,
        overdueAmount: round2(overdue.s),
        pendingCount: pending.c,
        pendingAmount: round2(pending.s),
        paid30: round2(paid30.s),
        paidAll: round2(paidAll.s),
      },
      coupons: all('SELECT * FROM saas_coupons ORDER BY id DESC'),
      plans: getPlans(),
    });
  });

  app.post('/api/saas/invoices', requireSuperadmin, (req, res) => {
    try {
      const b = req.body || {};
      const shop = get('SELECT * FROM shops WHERE id = ?', Number(b.shopId));
      if (!shop) return res.status(404).json({ error: 'Shop not found' });
      const planId = b.plan || shop.plan;
      const plan = getPlan(planId);
      const period = b.period === 'yearly' ? 'yearly' : 'monthly';
      const amount = Number(plan[period] || 0);
      let discountPct = Number(shop.subscription_discount_pct || 0);
      let couponCode = '';
      if (b.couponCode) {
        const c = get('SELECT * FROM saas_coupons WHERE UPPER(code) = UPPER(?) AND active = 1', String(b.couponCode).trim());
        if (!c) return res.status(400).json({ error: 'Invalid SaaS coupon code.' });
        if (c.max_uses > 0 && c.used_count >= c.max_uses) return res.status(400).json({ error: 'Coupon usage limit reached.' });
        if (c.expires_at && c.expires_at < now().slice(0, 10)) return res.status(400).json({ error: 'Coupon has expired.' });
        discountPct = Math.min(100, discountPct + Number(c.percent_off || 0));
        couponCode = c.code;
        run('UPDATE saas_coupons SET used_count = used_count + 1 WHERE id = ?', c.id);
      }
      const discount = round2((amount * discountPct) / 100);
      const total = round2(amount - discount);
      const created = now();
      const dueAt = new Date(Date.now() + Number(b.dueDays || 7) * 86400000).toISOString().slice(0, 10);
      const id = insert('subscription_invoices', {
        invoice_number: nextSubscriptionInvoiceNumber(),
        shop_id: shop.id,
        plan: plan.id,
        period,
        amount,
        discount,
        total,
        status: total === 0 ? 'paid' : 'pending',
        method: total === 0 ? 'free' : '',
        coupon_code: couponCode,
        due_at: dueAt,
        paid_at: total === 0 ? created : '',
        bs_label: toBS(created).label,
        created_at: created,
      });
      notify(
        shop.id,
        'billing',
        `Subscription invoice: Rs ${total}`,
        `Plan ${plan.name} (${period}) • Invoice #${get('SELECT invoice_number FROM subscription_invoices WHERE id = ?', id).invoice_number}`,
        '#billing',
      );
      auditLog(req, 'invoice.create', {
        targetType: 'shop',
        targetId: shop.id,
        shopId: shop.id,
        details: { invoiceId: id, total, plan: plan.id, couponCode },
      });
      res.json({ ok: true, invoice: get('SELECT * FROM subscription_invoices WHERE id = ?', id) });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  app.post('/api/saas/invoices/:id/status', requireSuperadmin, (req, res) => {
    const inv = get('SELECT * FROM subscription_invoices WHERE id = ?', Number(req.params.id));
    if (!inv) return res.status(404).json({ error: 'Invoice not found' });
    const b = req.body || {};
    const action = b.action || 'mark_paid';
    const ts = now();
    if (action === 'mark_paid') {
      const method = b.method || 'bank_transfer';
      update('subscription_invoices', 'id = ?', [inv.id], { status: 'paid', method, paid_at: ts });
      const shop = get('SELECT * FROM shops WHERE id = ?', inv.shop_id);
      if (shop) {
        const base = shop.plan_expires_at && shop.plan_expires_at > ts ? new Date(shop.plan_expires_at) : new Date();
        const days = inv.period === 'yearly' ? 365 : 30;
        const exp = new Date(base.getTime() + days * 86400000).toISOString();
        update('shops', 'id = ?', [shop.id], {
          plan: inv.plan,
          billing_period: inv.period,
          plan_expires_at: exp,
          subscription_status: 'active',
        });
        notify(
          shop.id,
          'billing',
          `Payment received for ${inv.invoice_number}`,
          `Rs ${inv.total} received via ${method}. Your plan is active until ${exp.slice(0, 10)}.`,
          '#billing',
        );
      }
      auditLog(req, 'invoice.mark_paid', {
        targetType: 'invoice',
        targetId: inv.id,
        shopId: inv.shop_id,
        details: { total: inv.total, method },
      });
    } else {
      const st = ['pending', 'overdue', 'cancelled'].includes(b.status) ? b.status : 'pending';
      update('subscription_invoices', 'id = ?', [inv.id], { status: st });
      auditLog(req, 'invoice.status', { targetType: 'invoice', targetId: inv.id, shopId: inv.shop_id, details: { status: st } });
    }
    res.json({ ok: true, invoice: get('SELECT * FROM subscription_invoices WHERE id = ?', inv.id) });
  });

  app.post('/api/saas/coupons', requireSuperadmin, (req, res) => {
    const b = req.body || {};
    const code = String(b.code || '')
      .trim()
      .toUpperCase()
      .replace(/\s+/g, '');
    const pct = Number(b.percent_off || 0);
    if (!code || pct <= 0 || pct > 100) return res.status(400).json({ error: 'Valid code and discount percent (1-100) required.' });
    if (get('SELECT id FROM saas_coupons WHERE code = ?', code)) return res.status(409).json({ error: 'Coupon code already exists.' });
    const id = insert('saas_coupons', {
      code,
      percent_off: pct,
      max_uses: Number(b.max_uses || 0),
      used_count: 0,
      active: 1,
      expires_at: b.expires_at || '',
      note: b.note || '',
      created_at: now(),
    });
    auditLog(req, 'coupon.create', { details: { code, pct } });
    res.json({ ok: true, coupon: get('SELECT * FROM saas_coupons WHERE id = ?', id) });
  });

  app.post('/api/saas/coupons/:id/toggle', requireSuperadmin, (req, res) => {
    const c = get('SELECT * FROM saas_coupons WHERE id = ?', Number(req.params.id));
    if (!c) return res.status(404).json({ error: 'Coupon not found' });
    run('UPDATE saas_coupons SET active = ? WHERE id = ?', c.active ? 0 : 1, c.id);
    auditLog(req, 'coupon.toggle', { details: { code: c.code, active: c.active ? 0 : 1 } });
    res.json({ ok: true });
  });

  // ─────────────────────────────────────────────────────────────
  // DOMAINS (all tenants)
  // ─────────────────────────────────────────────────────────────
  app.get('/api/saas/domains', requireSuperadmin, (req, res) => {
    const rows = all(
      'SELECT d.*, s.name AS shop_name, s.slug AS shop_slug FROM domains d JOIN shops s ON s.id = d.shop_id ORDER BY d.id DESC',
    );
    res.json({ domains: rows });
  });

  app.post('/api/saas/domains/:id/verify', requireSuperadmin, (req, res) => {
    const d = get('SELECT * FROM domains WHERE id = ?', Number(req.params.id));
    if (!d) return res.status(404).json({ error: 'Domain not found' });
    run('UPDATE domains SET verified = 1, status = ? WHERE id = ?', 'active', d.id);
    auditLog(req, 'domain.force_verify', { targetType: 'domain', targetId: d.id, shopId: d.shop_id, details: { domain: d.domain } });
    res.json({ ok: true });
  });

  app.delete('/api/saas/domains/:id', requireSuperadmin, (req, res) => {
    const d = get('SELECT * FROM domains WHERE id = ?', Number(req.params.id));
    if (!d) return res.status(404).json({ error: 'Domain not found' });
    run('DELETE FROM domains WHERE id = ?', d.id);
    auditLog(req, 'domain.delete', { targetType: 'domain', targetId: d.id, shopId: d.shop_id, details: { domain: d.domain } });
    res.json({ ok: true });
  });

  // ─────────────────────────────────────────────────────────────
  // PLATFORM SETTINGS & PLAN OVERRIDES
  // ─────────────────────────────────────────────────────────────
  app.get('/api/saas/settings', requireSuperadmin, (req, res) => {
    const rows = all('SELECT * FROM platform_settings');
    const settings = {};
    for (const r of rows) settings[r.key] = parseJson(r.value_json, null);
    res.json({
      settings,
      plans: getPlans(),
      defaultPlans: require('../saas-config').PLANS,
      featureCatalog: FEATURE_CATALOG,
      planFeaturesDefaults: PLAN_FEATURES,
    });
  });

  app.put('/api/saas/settings', requireSuperadmin, (req, res) => {
    const b = req.body || {};
    const allowed = [
      'platform_name',
      'allow_signup',
      'default_trial_days',
      'default_plan',
      'maintenance_mode',
      'maintenance_message',
      'public_checkout_enabled',
      'support_email',
      'support_phone',
    ];
    const changed = {};
    for (const k of allowed) {
      if (b[k] !== undefined) {
        let val = b[k];
        if (k === 'allow_signup' || k === 'maintenance_mode' || k === 'public_checkout_enabled') val = !!val;
        if (k === 'default_trial_days') val = Math.max(0, Math.min(365, Number(val)));
        setSetting(k, val);
        changed[k] = val;
      }
    }
    if (b.plan_overrides !== undefined && typeof b.plan_overrides === 'object') {
      // Sanitize plan override fields only
      const clean = {};
      for (const p of getPlans()) {
        const o = b.plan_overrides[p.id];
        if (!o) continue;
        clean[p.id] = {};
        if (o.monthly !== undefined) clean[p.id].monthly = Math.max(0, Number(o.monthly));
        if (o.yearly !== undefined) clean[p.id].yearly = Math.max(0, Number(o.yearly));
        if (o.productLimit !== undefined) clean[p.id].productLimit = Math.max(1, Number(o.productLimit));
        if (o.staffLimit !== undefined) clean[p.id].staffLimit = Math.max(0, Number(o.staffLimit));
        if (o.customDomain !== undefined) clean[p.id].customDomain = !!o.customDomain;
      }
      setSetting('plan_overrides', clean);
      changed.plan_overrides = clean;
    }
    auditLog(req, 'settings.update', { details: changed });
    res.json({ ok: true, plans: getPlans() });
  });

  // ─────────────────────────────────────────────────────────────
  // ANNOUNCEMENTS
  // ─────────────────────────────────────────────────────────────
  app.get('/api/saas/announcements', requireSuperadmin, (req, res) => {
    const rows = all('SELECT a.*, s.name AS shop_name FROM announcements a LEFT JOIN shops s ON s.id = a.shop_id ORDER BY a.id DESC');
    res.json({ announcements: rows });
  });

  app.post('/api/saas/announcements', requireSuperadmin, (req, res) => {
    const b = req.body || {};
    const title = String(b.title || '').trim();
    if (!title) return res.status(400).json({ error: 'Announcement title required' });
    const audience = ['all', 'paid', 'trial', 'shop'].includes(b.audience) ? b.audience : 'all';
    const id = insert('announcements', {
      title,
      body: String(b.body || '').trim(),
      kind: ['info', 'warning', 'promo', 'maintenance'].includes(b.kind) ? b.kind : 'info',
      audience,
      shop_id: audience === 'shop' ? Number(b.shop_id || 0) : null,
      active: 1,
      created_by: req.user.email,
      created_at: now(),
    });
    auditLog(req, 'announcement.create', { details: { title, audience } });
    res.json({ ok: true, announcement: get('SELECT * FROM announcements WHERE id = ?', id) });
  });

  app.post('/api/saas/announcements/:id/toggle', requireSuperadmin, (req, res) => {
    const a = get('SELECT * FROM announcements WHERE id = ?', Number(req.params.id));
    if (!a) return res.status(404).json({ error: 'Announcement not found' });
    run('UPDATE announcements SET active = ? WHERE id = ?', a.active ? 0 : 1, a.id);
    res.json({ ok: true });
  });

  app.delete('/api/saas/announcements/:id', requireSuperadmin, (req, res) => {
    run('DELETE FROM announcements WHERE id = ?', Number(req.params.id));
    auditLog(req, 'announcement.delete', { targetType: 'announcement', targetId: req.params.id });
    res.json({ ok: true });
  });

  // ─────────────────────────────────────────────────────────────
  // SUPPORT TICKETS (SUPERADMIN SIDE)
  // ─────────────────────────────────────────────────────────────
  app.get('/api/saas/tickets', requireSuperadmin, (req, res) => {
    const st = String(req.query.status || '');
    let rows = all(
      "SELECT t.*, s.name AS shop_name, s.slug AS shop_slug, u.email AS user_email FROM support_tickets t LEFT JOIN shops s ON s.id = t.shop_id LEFT JOIN users u ON u.id = t.user_id ORDER BY (t.status IN ('open','in_progress')) DESC, t.updated_at DESC",
    );
    if (st) rows = rows.filter((t) => t.status === st);
    res.json({
      tickets: rows.map((t) => ({ ...t, replyCount: get('SELECT COUNT(*) AS c FROM ticket_replies WHERE ticket_id = ?', t.id).c })),
    });
  });

  app.get('/api/saas/tickets/:id', requireSuperadmin, (req, res) => {
    const t = get(
      'SELECT t.*, s.name AS shop_name, s.slug AS shop_slug FROM support_tickets t LEFT JOIN shops s ON s.id = t.shop_id WHERE t.id = ?',
      Number(req.params.id),
    );
    if (!t) return res.status(404).json({ error: 'Ticket not found' });
    res.json({ ticket: t, replies: all('SELECT * FROM ticket_replies WHERE ticket_id = ? ORDER BY id ASC', t.id) });
  });

  app.post('/api/saas/tickets/:id/reply', requireSuperadmin, (req, res) => {
    const t = get('SELECT * FROM support_tickets WHERE id = ?', Number(req.params.id));
    if (!t) return res.status(404).json({ error: 'Ticket not found' });
    const body = String((req.body && req.body.body) || '').trim();
    if (!body) return res.status(400).json({ error: 'Reply body required' });
    const ts = now();
    insert('ticket_replies', {
      ticket_id: t.id,
      author_user_id: req.user.id,
      author_name: req.user.name + ' (Platform Support)',
      is_staff: 1,
      body,
      created_at: ts,
    });
    const nextStatus = ['open', 'in_progress'].includes(t.status) ? 'in_progress' : t.status;
    update('support_tickets', 'id = ?', [t.id], { status: nextStatus, updated_at: ts });
    notify(t.shop_id, 'support', `Support replied to #${t.id}`, body.slice(0, 140), '#overview');
    res.json({ ok: true, replies: all('SELECT * FROM ticket_replies WHERE ticket_id = ? ORDER BY id ASC', t.id) });
  });

  app.post('/api/saas/tickets/:id/status', requireSuperadmin, (req, res) => {
    const t = get('SELECT * FROM support_tickets WHERE id = ?', Number(req.params.id));
    if (!t) return res.status(404).json({ error: 'Ticket not found' });
    const st = String((req.body && req.body.status) || '');
    if (!['open', 'in_progress', 'resolved', 'closed'].includes(st)) return res.status(400).json({ error: 'Invalid status' });
    update('support_tickets', 'id = ?', [t.id], { status: st, updated_at: now() });
    auditLog(req, 'ticket.status', { targetType: 'ticket', targetId: t.id, shopId: t.shop_id, details: { status: st } });
    res.json({ ok: true });
  });

  // ─────────────────────────────────────────────────────────────
  // AUDIT LOGS & SYSTEM HEALTH
  // ─────────────────────────────────────────────────────────────
  app.get('/api/saas/audit', requireSuperadmin, (req, res) => {
    const q = String(req.query.q || '')
      .trim()
      .toLowerCase();
    const action = String(req.query.action || '').trim();
    let rows = all('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 300');
    rows = rows.filter(
      (r) =>
        (!action || r.action.startsWith(action)) &&
        (!q || `${r.actor_email} ${r.action} ${r.target_id} ${r.details_json}`.toLowerCase().includes(q)),
    );
    res.json({ logs: rows.map((r) => ({ ...r, details: safeParse(r.details_json, {}) })) });
  });

  app.get('/api/saas/health', requireSuperadmin, (req, res) => {
    const dbPath = process.env.DB_FILE || path.join(DATA_DIR, 'shreem.db');
    let dbSizeBytes = 0;
    try {
      if (fs.existsSync(dbPath)) dbSizeBytes = fs.statSync(dbPath).size;
    } catch (_) {}
    const tables = [
      'users',
      'shops',
      'products',
      'customers',
      'orders',
      'order_items',
      'payments',
      'khata_entries',
      'inbox_messages',
      'webhook_logs',
      'risk_events',
      'subscription_invoices',
      'audit_logs',
    ];
    const tableCounts = {};
    for (const t of tables) tableCounts[t] = get(`SELECT COUNT(*) AS c FROM ${t}`).c;

    const webhooks = {
      ok: get('SELECT COUNT(*) AS c FROM webhook_logs WHERE ok = 1').c,
      failed: get('SELECT COUNT(*) AS c FROM webhook_logs WHERE ok = 0').c,
      recent: all('SELECT id, webhook_id, event, status_code, ok, duration_ms, created_at FROM webhook_logs ORDER BY id DESC LIMIT 12'),
    };
    const mem = process.memoryUsage();
    res.json({
      dbFile: dbPath,
      dbSizeMb: round2(dbSizeBytes / (1024 * 1024)),
      tableCounts,
      webhookStats: {
        ok: webhooks.ok,
        failed: webhooks.failed,
        successRate: webhooks.ok + webhooks.failed ? round2((webhooks.ok * 100) / (webhooks.ok + webhooks.failed)) : 100,
      },
      recentWebhooks: webhooks.recent,
      server: {
        node: process.version,
        platform: process.platform,
        uptimeSec: Math.floor(process.uptime()),
        memoryMb: round2(mem.rss / (1024 * 1024)),
        heapUsedMb: round2(mem.heapUsed / (1024 * 1024)),
        activeSessions: get('SELECT COUNT(*) AS c FROM sessions WHERE expires_at > ?', now()).c,
        paymentsSandboxCount: get("SELECT COUNT(*) AS c FROM payments WHERE mode = 'sandbox'").c,
        paymentsLiveCount: get("SELECT COUNT(*) AS c FROM payments WHERE mode = 'live'").c,
      },
    });
  });
}

module.exports = { registerSaasRoutes };
