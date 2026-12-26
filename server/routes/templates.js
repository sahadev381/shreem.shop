// SHREEM Theme Store — public gallery, live previews, one-click apply, licensing & SaaS management
const { get, all, insert, run, now } = require('../db');
const { requireShop, requireSuperadmin, userShops } = require('../auth');
const { parseJson } = require('../util');
const { auditLog, getSetting, setSetting } = require('../saas-config');
const {
  getTemplates, getTemplate, isEntitled, licenseFor, grantLicense, applyTemplateToShop
} = require('../templates');
const {
  esc, storefrontHtml, templatesGalleryHtml, templateDetailHtml, templatePreviewBarHtml
} = require('../views');

function demoCatalog() {
  const shop = get('SELECT * FROM shops ORDER BY id ASC LIMIT 1');
  if (!shop) return null;
  const cats = all('SELECT * FROM categories WHERE shop_id = ? ORDER BY name', shop.id);
  const products = all("SELECT p.*, c.name AS category_name FROM products p LEFT JOIN categories c ON c.id = p.category_id WHERE p.shop_id = ? AND p.status = 'active' ORDER BY p.featured DESC, p.id DESC", shop.id)
    .map(p => ({
      id: p.id, title: p.title, slug: p.slug, description: p.description, description_np: p.description_np,
      price: p.price, compare_price: p.compare_price, wholesale_price: p.wholesale_price, wholesale_min_qty: p.wholesale_min_qty,
      stock: p.stock, track_stock: p.track_stock, images: parseJson(p.images_json, []), variants: parseJson(p.variants_json, []),
      category_id: p.category_id, category_name: p.category_name || '', tags: p.tags
    }));
  return { shop, cats, products };
}

function previewStorefront(tpl, barHtml) {
  const demo = demoCatalog();
  if (!demo) return '<!doctype html><meta charset="utf-8"><body style="font-family:system-ui;padding:60px"><h1>No demo store yet</h1></body>';
  const shop = {
    ...demo.shop,
    sections: parseJson(demo.shop.sections_json, {}),
    theme_id: tpl.id,
    template_id: tpl.id,
    primary_color: tpl.colors.primary,
    secondary_color: tpl.colors.secondary,
    font_family: tpl.font
  };
  return storefrontHtml(shop, demo.products, demo.cats, { template: tpl, previewBar: barHtml });
}

function registerTemplateRoutes(app) {
  // Public Theme Store HTML (overrides the static mock in dist/)
  app.get('/templates', (req, res) => {
    let own = req.user ? (userShops(req.user.id)[0] || null) : get('SELECT theme_id, template_id FROM shops ORDER BY id ASC LIMIT 1');
    if (own) own = get('SELECT theme_id, template_id FROM shops WHERE id = ?', own.id);
    res.send(templatesGalleryHtml(getTemplates().filter(t => t.enabled !== false), (own && (own.theme_id || own.template_id)) || ''));
  });

  app.get('/templates/:id/preview', (req, res) => {
    const tpl = getTemplate(req.params.id);
    if (!tpl || tpl.enabled === false) return res.status(404).send('<h1>Theme not found</h1><a href="/templates">← Theme Store</a>');
    res.send(previewStorefront(tpl, templatePreviewBarHtml(tpl)));
  });

  app.get('/templates/:id', (req, res) => {
    const tpl = getTemplate(req.params.id);
    if (!tpl || tpl.enabled === false) return res.status(404).send('<h1>Theme not found</h1><a href="/templates">← Theme Store</a>');
    if (req.query.intent === 'preview') return res.redirect(`/templates/${encodeURIComponent(tpl.id)}/preview`);
    if ((req.query.intent === 'start' || req.query.purchase === '1') && !req.user) {
      return res.redirect('/login?next=' + encodeURIComponent(`/templates/${tpl.id}?intent=start`));
    }
    let shop = req.shop || null;
    if (req.user) {
      const shops = userShops(req.user.id);
      const picked = shop || shops[0];
      shop = picked ? get('SELECT * FROM shops WHERE id = ?', picked.id) : null;
    }
    const entitled = req.user.is_superadmin || (shop ? isEntitled(shop, tpl) : tpl.tier !== 'premium');
    const active = shop ? (shop.theme_id === tpl.id || shop.template_id === tpl.id) : false;
    const license = shop ? licenseFor(shop.id, tpl.id) : null;
    res.send(templateDetailHtml(tpl, { entitled, active, user: !!req.user, shop, license }));
  });

  // Public catalog API
  app.get('/api/templates', (req, res) => {
    const templates = getTemplates().filter(t => t.enabled !== false);
    let shop = req.shop || null;
    if (req.user) {
      const wantId = Number(req.headers['x-shop-id'] || req.query.shopId);
      const shops = userShops(req.user.id);
      const picked = (wantId ? shops.find(s => s.id === wantId) : null) || shop || shops[0];
      shop = picked ? get('SELECT * FROM shops WHERE id = ?', picked.id) : null;
    }
    const licenses = shop ? all('SELECT * FROM shop_templates WHERE shop_id = ?', shop.id) : [];
    res.json({
      templates,
      activeTemplateId: shop ? (shop.theme_id || shop.template_id) : null,
      licenses,
      isSuperadmin: !!(req.user && req.user.is_superadmin)
    });
  });

  // One-click apply (with premium entitlement / instant license purchase)
  app.post('/api/templates/:id/apply', requireShop(['owner', 'admin']), (req, res) => {
    const tpl = getTemplate(req.params.id);
    if (!tpl || tpl.enabled === false) return res.status(404).json({ error: 'Theme not found' });
    const shop = get('SELECT * FROM shops WHERE id = ?', req.shop.id);
    if (shop.status !== 'active') return res.status(403).json({ error: 'This store is suspended. Contact platform support.' });

    let invoiceNumber = '';
    const entitled = req.user.is_superadmin || isEntitled(shop, tpl);
    if (!entitled) {
      if (!req.body || !req.body.purchase) {
        return res.status(402).json({
          error: 'Premium theme requires a Growth/Enterprise plan or a 1-year theme license.',
          code: 'THEME_UPGRADE_REQUIRED', price: tpl.price, templateId: tpl.id
        });
      }
      const amount = Number(tpl.price || 0);
      const seq = String(Date.now()).slice(-8);
      invoiceNumber = `THM-${seq}`;
      insert('subscription_invoices', {
        invoice_number: invoiceNumber,
        shop_id: shop.id,
        plan: 'template:' + tpl.id,
        period: 'yearly',
        amount,
        discount: 0,
        total: amount,
        status: 'paid',
        method: 'sandbox',
        coupon_code: '',
        due_at: now(),
        paid_at: now(),
        bs_label: '',
        created_at: now()
      });
      grantLicense(shop.id, tpl.id, { source: 'purchase', amount, invoiceNumber });
      auditLog(req, 'template.license_purchased', { targetType: 'template', targetId: tpl.id, shopId: shop.id, details: { amount, invoiceNumber } });
    } else if (!licenseFor(shop.id, tpl.id)) {
      grantLicense(shop.id, tpl.id, { source: ['growth', 'enterprise'].includes(shop.plan) ? 'plan' : 'free' });
    }

    applyTemplateToShop(shop.id, tpl);
    auditLog(req, 'template.applied', { targetType: 'template', targetId: tpl.id, shopId: shop.id, details: { name: tpl.name, invoiceNumber } });
    const updated = get('SELECT * FROM shops WHERE id = ?', shop.id);
    res.json({
      ok: true,
      template: tpl,
      shop: { ...updated, sections: parseJson(updated.sections_json, {}) },
      storefrontUrl: '/s/' + updated.slug,
      invoiceNumber
    });
  });

  // SaaS HQ: platform owner controls theme pricing & availability
  app.get('/api/saas/templates', requireSuperadmin, (req, res) => {
    res.json({ templates: getTemplates(), overrides: getSetting('template_overrides', {}) || {} });
  });

  app.put('/api/saas/templates/:id', requireSuperadmin, (req, res) => {
    const tpl = getTemplate(req.params.id);
    if (!tpl) return res.status(404).json({ error: 'Theme not found' });
    const b = req.body || {};
    const overrides = { ...(getSetting('template_overrides', {}) || {}) };
    const next = { ...(overrides[tpl.id] || {}) };
    if (b.price !== undefined) next.price = Math.max(0, Number(b.price || 0));
    if (b.compareAt !== undefined) next.compareAt = Math.max(0, Number(b.compareAt || 0));
    if (b.tier !== undefined) next.tier = b.tier === 'premium' ? 'premium' : 'free';
    if (b.enabled !== undefined) next.enabled = !!b.enabled;
    if (b.badge !== undefined) next.badge = String(b.badge || '').slice(0, 60);
    overrides[tpl.id] = next;
    setSetting('template_overrides', overrides);
    auditLog(req, 'saas.template_updated', { targetType: 'template', targetId: tpl.id, details: next });
    res.json({ ok: true, template: getTemplate(tpl.id), overrides });
  });
}

module.exports = { registerTemplateRoutes };
