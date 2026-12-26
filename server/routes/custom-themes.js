// SHREEM Custom Theme Studio — create/upload, preview, apply, publish & SaaS moderation
const { get, all, run, now } = require('../db');
const { requireShop, requireSuperadmin } = require('../auth');
const { auditLog } = require('../saas-config');
const { applyTemplateToShop, grantLicense } = require('../templates');
const {
  HERO_OPTIONS, GRID_OPTIONS, FONT_OPTIONS, sanitizeCss, sanitizeHtml,
  normalizeTheme, createCustomTheme, updateCustomTheme, catalogShape,
  getCustomById, shopCustomCatalog
} = require('../custom-themes');
const { esc, storefrontHtml, templatePreviewBarHtml } = require('../views');
const { readZip } = require('../lib/zip-read');

function parseUploadedTheme(filename, decoded) {
  const text = decoded.toString('utf8');
  const ext = String(filename || '').toLowerCase().split('.').pop();
  if (ext === 'zip') {
    const files = readZip(decoded);
    const manifest = Object.keys(files).find(n => /^(shreem-theme|theme|manifest)\.json$/i.test(n));
    const meta = manifest ? JSON.parse(files[manifest]) : {};
    const payload = meta.theme || meta;
    const cssFiles = Object.keys(files).filter(n => n.toLowerCase().endsWith('.css')).sort();
    const htmlFiles = Object.keys(files).filter(n => /(^|\/)(custom|banner|header)\.html$/i.test(n)).sort();
    return normalizeTheme({
      ...payload,
      name: payload.name || String(filename || 'custom-theme').replace(/\.zip$/i, '').replace(/[-_]+/g, ' '),
      customCss: [payload.customCss, ...cssFiles.map(n => files[n])].filter(Boolean).join('\n'),
      customHtml: [payload.customHtml, ...htmlFiles.map(n => files[n])].filter(Boolean).join('\n')
    });
  }
  if (ext === 'html' || ext === 'htm' || text.trim().startsWith('<!doctype html') || text.trim().startsWith('<html')) {
    let meta = {};
    const m = text.match(/<!--\s*SHREEM-THEME\s*:\s*([\s\S]*?)\s*-->/i);
    if (m) { try { meta = JSON.parse(m[1]); } catch (_) {} }
    const baseName = String(filename || 'custom-theme').replace(/\.(html?|json)$/i, '').replace(/[-_]+/g, ' ');
    const styleMatch = text.match(/<style[^>]*>([\s\S]*?)<\/style>/i);
    return normalizeTheme({
      ...meta,
      name: meta.name || baseName,
      customHtml: sanitizeHtml(text.replace(/<!--\s*SHREEM-THEME\s*:[\s\S]*?-->/i, '')),
      customCss: sanitizeCss([meta.customCss, styleMatch ? styleMatch[1] : ''].filter(Boolean).join('\n'))
    });
  }
  const parsed = JSON.parse(text);
  const payload = parsed && parsed.theme ? parsed.theme : parsed;
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('Theme JSON must be an object');
  return normalizeTheme(payload);
}

function resolveOwner(req, res) {
  const id = Number(req.params.id);
  const row = getCustomById(id);
  if (!row) { res.status(404).json({ error: 'Custom theme not found' }); return null; }
  if (!req.user.is_superadmin && row.owner_shop_id !== req.shop.id) {
    res.status(403).json({ error: 'You can only edit your own custom themes' });
    return null;
  }
  return row;
}

function previewCustomHtml(row, barHtml) {
  const shop = get('SELECT * FROM shops ORDER BY id ASC LIMIT 1');
  if (!shop) return '<h1>No demo store</h1>';
  const tpl = catalogShape(row);
  const cats = all('SELECT * FROM categories WHERE shop_id = ? ORDER BY name', shop.id);
  const products = all("SELECT p.*, c.name AS category_name FROM products p LEFT JOIN categories c ON c.id = p.category_id WHERE p.shop_id = ? AND p.status = 'active' ORDER BY p.featured DESC, p.id DESC", shop.id)
    .map(p => ({
      id: p.id, title: p.title, slug: p.slug, description: p.description, description_np: p.description_np,
      price: p.price, compare_price: p.compare_price, wholesale_price: p.wholesale_price, wholesale_min_qty: p.wholesale_min_qty,
      stock: p.stock, track_stock: p.track_stock, images: JSON.parse(p.images_json || '[]'), variants: JSON.parse(p.variants_json || '[]'),
      category_id: p.category_id, category_name: p.category_name || '', tags: p.tags
    }));
  return storefrontHtml({
    ...shop,
    sections: JSON.parse(shop.sections_json || '{}'),
    theme_id: tpl.id, template_id: tpl.id,
    primary_color: tpl.colors.primary, secondary_color: tpl.colors.secondary, font_family: tpl.font
  }, products, cats, { template: tpl, previewBar: barHtml });
}

function registerCustomThemeRoutes(app) {
  app.get('/api/themes/custom', requireShop(), (req, res) => {
    const shop = get('SELECT * FROM shops WHERE id = ?', req.shop.id);
    res.json({
      mine: shopCustomCatalog(shop.id),
      activeTemplateId: shop.theme_id,
      options: { heroes: HERO_OPTIONS, grids: GRID_OPTIONS, fonts: FONT_OPTIONS }
    });
  });

  // Create from JSON payload or uploaded .json / .html file (base64)
  app.post('/api/themes/custom', requireShop(['owner', 'admin']), (req, res) => {
    try {
      const b = req.body || {};
      let meta = b;
      if (b.contentBase64 || b.fileBase64) {
        const raw = String(b.contentBase64 || b.fileBase64).replace(/^data:[^;]+;base64,/, '');
        const buf = Buffer.from(raw, 'base64');
        if (buf.length > 300 * 1024) return res.status(413).json({ error: 'Theme file must be smaller than 300 KB' });
        meta = parseUploadedTheme(b.filename || 'custom-theme.json', buf);
      } else if (typeof b.fileContent === 'string') {
        if (b.fileContent.length > 300 * 1024) return res.status(413).json({ error: 'Theme file must be smaller than 300 KB' });
        meta = parseUploadedTheme(b.filename || 'custom-theme.json', Buffer.from(b.fileContent, 'utf8'));
      }
      const row = createCustomTheme(req.shop.id, req.user.id, meta);
      auditLog(req, 'theme.custom_created', { targetType: 'custom_theme', targetId: row.id, shopId: req.shop.id, details: { name: row.name } });
      res.status(201).json({ ok: true, theme: catalogShape(row) });
    } catch (e) {
      res.status(400).json({ error: 'Invalid theme package: ' + e.message });
    }
  });

  app.put('/api/themes/custom/:id', requireShop(['owner', 'admin']), (req, res) => {
    const row = resolveOwner(req, res);
    if (!row) return;
    const updated = updateCustomTheme(row.id, req.body || {});
    auditLog(req, 'theme.custom_updated', { targetType: 'custom_theme', targetId: row.id, shopId: req.shop.id, details: { name: updated.name } });
    res.json({ ok: true, theme: catalogShape(updated) });
  });

  app.delete('/api/themes/custom/:id', requireShop(['owner', 'admin']), (req, res) => {
    const row = resolveOwner(req, res);
    if (!row) return;
    run('DELETE FROM custom_themes WHERE id = ?', row.id);
    const shop = get('SELECT theme_id, custom_theme_id FROM shops WHERE id = ?', req.shop.id);
    if (Number(shop.custom_theme_id) === row.id) {
      run("UPDATE shops SET theme_id='lotus', custom_theme_id=NULL, theme_css='' WHERE id = ?", req.shop.id);
    }
    auditLog(req, 'theme.custom_deleted', { targetType: 'custom_theme', targetId: row.id, shopId: req.shop.id });
    res.json({ ok: true });
  });

  app.post('/api/themes/custom/:id/apply', requireShop(['owner', 'admin']), (req, res) => {
    const row = resolveOwner(req, res);
    if (!row) return;
    const tpl = catalogShape(row);
    if (tpl.tier === 'premium' && row.owner_shop_id !== req.shop.id && !req.user.is_superadmin) {
      return res.status(402).json({ error: 'Premium community theme requires purchase', code: 'THEME_UPGRADE_REQUIRED' });
    }
    if (tpl.tier === 'premium' && !get('SELECT id FROM shop_templates WHERE shop_id = ? AND template_id = ?', req.shop.id, tpl.id)) {
      grantLicense(req.shop.id, tpl.id, { source: 'purchase', amount: tpl.price, invoiceNumber: 'CUSTOM-' + Date.now() });
    }
    applyTemplateToShop(req.shop.id, tpl);
    auditLog(req, 'theme.custom_applied', { targetType: 'custom_theme', targetId: row.id, shopId: req.shop.id, details: { name: row.name } });
    const shop = get('SELECT * FROM shops WHERE id = ?', req.shop.id);
    res.json({ ok: true, template: tpl, themeId: tpl.id, storefrontUrl: '/s/' + shop.slug });
  });

  app.post('/api/themes/custom/:id/publish', requireShop(['owner', 'admin']), (req, res) => {
    const row = resolveOwner(req, res);
    if (!row) return;
    const status = req.body && req.body.status === 'private' ? 'private' : 'public';
    run("UPDATE custom_themes SET status = ?, moderation = 'approved', updated_at = ? WHERE id = ?", status, now(), row.id);
    auditLog(req, 'theme.custom_publish', { targetType: 'custom_theme', targetId: row.id, shopId: req.shop.id, details: { status } });
    res.json({ ok: true, theme: catalogShape(getCustomById(row.id)) });
  });

  app.get('/templates/custom/:slug', (req, res) => {
    const row = get('SELECT * FROM custom_themes WHERE slug = ?', req.params.slug);
    if (!row) return res.status(404).send('<h1>Custom theme not found</h1><a href="/templates">← Theme Store</a>');
    const tpl = catalogShape(row);
    res.send(previewCustomHtml(row, templatePreviewBarHtml(tpl)));
  });

  // SaaS HQ moderation of community themes
  app.get('/api/saas/custom-themes', requireSuperadmin, (req, res) => {
    res.json({ themes: all('SELECT * FROM custom_themes ORDER BY id DESC').map(catalogShape) });
  });

  app.put('/api/saas/custom-themes/:id/status', requireSuperadmin, (req, res) => {
    const row = getCustomById(req.params.id);
    if (!row) return res.status(404).json({ error: 'Custom theme not found' });
    const moderation = (req.body && req.body.moderation) === 'hidden' ? 'hidden' : 'approved';
    run('UPDATE custom_themes SET moderation = ?, updated_at = ? WHERE id = ?', moderation, now(), row.id);
    auditLog(req, 'saas.custom_theme_moderation', { targetType: 'custom_theme', targetId: row.id, details: { moderation } });
    res.json({ ok: true, theme: catalogShape(getCustomById(row.id)) });
  });
}

module.exports = { registerCustomThemeRoutes, parseUploadedTheme };
