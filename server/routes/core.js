const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const dns = require('dns').promises;
const { get, all, run, insert, update, now, slugify, hashPassword, DATA_DIR } = require('../db');
const { requireShop, requireAuth, ensureDefaultShop } = require('../auth');
const { createOrder, changeOrderStatus, markOrderPaid, khataBalance, quoteTotals } = require('../order-engine');
const { token, notify, parseJson, round2, serializeOrder } = require('../util');
const { computeCodRisk } = require('../risk');
const { phoneHash, normalizePhone, toBS, DISTRICTS, ZONE_META } = require('../lib/nepali');

function serializeProduct(p) {
  if (!p) return null;
  return { ...p, images: parseJson(p.images_json, []), variants: parseJson(p.variants_json, []) };
}

function parseCsv(text) {
  const rows = [];
  let row = [],
    field = '',
    inQuotes = false;
  const s = String(text || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inQuotes) {
      if (ch === '"') {
        if (s[i + 1] === '"') {
          field += '"';
          i++;
        } else inQuotes = false;
      } else field += ch;
    } else {
      if (ch === '"') inQuotes = true;
      else if (ch === ',') {
        row.push(field);
        field = '';
      } else if (ch === '\n') {
        row.push(field);
        if (row.some((c) => c.trim() !== '')) rows.push(row);
        row = [];
        field = '';
      } else field += ch;
    }
  }
  row.push(field);
  if (row.some((c) => c.trim() !== '')) rows.push(row);
  return rows;
}

function toCsvValue(v) {
  const s = String(v == null ? '' : v);
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

const { PLANS, getPlans, shopFeatures, nextSubscriptionInvoiceNumber } = require('../saas-config');

function registerCoreRoutes(app) {
  const requireEdit = requireShop(['owner', 'admin', 'manager']);

  // Dashboard overview
  app.get('/api/dashboard/summary', requireShop(), (req, res) => {
    const shopId = req.shop.id;
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    const startToday = d.toISOString();
    const start7 = new Date(d.getTime() - 6 * 86400000).toISOString();
    const start30 = new Date(d.getTime() - 29 * 86400000).toISOString();

    const nonCancel = "status NOT IN ('cancelled','returned')";
    const sum = (where, ...args) =>
      get(
        `SELECT COUNT(*) AS orders, COALESCE(SUM(total),0) AS revenue, COALESCE(SUM(amount_paid),0) AS collected FROM orders WHERE shop_id = ? AND ${nonCancel} AND ${where}`,
        shopId,
        ...args,
      );
    const today = sum('created_at >= ?', startToday);
    const last7 = sum('created_at >= ?', start7);
    const last30 = sum('created_at >= ?', start30);

    const byStatus = all(`SELECT status, COUNT(*) AS count FROM orders WHERE shop_id = ? GROUP BY status`, shopId);
    const lowStock = all(
      'SELECT * FROM products WHERE shop_id = ? AND track_stock = 1 AND stock <= low_stock_threshold ORDER BY stock ASC LIMIT 8',
      shopId,
    ).map(serializeProduct);
    const recentOrders = all('SELECT * FROM orders WHERE shop_id = ? ORDER BY id DESC LIMIT 8', shopId).map((o) => serializeOrder(o));
    const topProducts = all(
      `SELECT oi.product_id, oi.title, SUM(oi.qty) AS units, SUM(oi.total) AS revenue
 FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE o.shop_id = ? AND o.status != 'cancelled'
 GROUP BY oi.product_id ORDER BY revenue DESC LIMIT 5`,
      shopId,
    );

    const chart = [];
    for (let i = 13; i >= 0; i--) {
      const dayStart = new Date(d.getTime() - i * 86400000);
      const dayEnd = new Date(dayStart.getTime() + 86400000);
      const r = sum('created_at >= ? AND created_at < ?', dayStart.toISOString(), dayEnd.toISOString());
      chart.push({
        date: dayStart.toISOString().slice(5, 10),
        label: dayStart.toLocaleDateString('en', { month: 'short', day: 'numeric' }),
        revenue: round2(r.revenue),
        orders: r.orders,
      });
    }

    const prodCount = get("SELECT COUNT(*) AS c FROM products WHERE shop_id = ? AND status != 'archived'", shopId).c;
    const custCount = get('SELECT COUNT(*) AS c FROM customers WHERE shop_id = ?', shopId).c;
    const codHolds = get("SELECT COUNT(*) AS c FROM orders WHERE shop_id = ? AND status = 'awaiting_verification'", shopId).c;
    const unreadInbox = get("SELECT COUNT(*) AS c FROM inbox_messages WHERE shop_id = ? AND status = 'new'", shopId).c;
    const affiliates = all('SELECT * FROM affiliates WHERE shop_id = ?', shopId);
    let totalKhata = 0;
    for (const c of all('SELECT id FROM customers WHERE shop_id = ?', shopId)) totalKhata = round2(totalKhata + khataBalance(c.id));

    res.json({
      today,
      last7,
      last30,
      byStatus,
      lowStock,
      recentOrders,
      topProducts,
      chart,
      prodCount,
      custCount,
      codHolds,
      unreadInbox,
      totalKhata: round2(totalKhata),
      affiliateCount: affiliates.length,
      shop: { ...req.shop, sections: parseJson(req.shop.sections_json, {}) },
    });
  });

  app.get('/api/notifications', requireShop(), (req, res) => {
    res.json({ notifications: all('SELECT * FROM notifications WHERE shop_id = ? ORDER BY id DESC LIMIT 30', req.shop.id) });
  });
  app.post('/api/notifications/read-all', requireShop(), (req, res) => {
    run('UPDATE notifications SET read = 1 WHERE shop_id = ?', req.shop.id);
    res.json({ ok: true });
  });

  // Shops management
  app.get('/api/shops', requireAuth, (req, res) => {
    const shops = all(`SELECT s.* FROM shops s JOIN shop_members m ON m.shop_id = s.id WHERE m.user_id = ? ORDER BY s.id`, req.user.id);
    res.json({ shops });
  });
  app.post('/api/shops', requireShop(), (req, res) => {
    const name = String((req.body && req.body.name) || '').trim();
    if (!name) return res.status(400).json({ error: 'Shop name required' });
    let slug = slugify(name).slice(0, 40);
    let n = 1,
      base = slug;
    while (get('SELECT id FROM shops WHERE slug = ?', slug)) slug = `${base}-${++n}`;
    const sid = insert('shops', { owner_id: req.user.id, name, slug, contact_email: req.user.email, created_at: now() });
    insert('shop_members', { shop_id: sid, user_id: req.user.id, role: 'owner', permissions_json: '{}' });
    res.json({ shop: get('SELECT * FROM shops WHERE id = ?', sid) });
  });

  app.get('/api/shop/current', requireShop(), (req, res) => {
    const s = get('SELECT * FROM shops WHERE id = ?', req.shop.id);
    res.json({
      shop: { ...s, sections: parseJson(s.sections_json, {}), layout: parseJson(s.layout_json, {}) },
      role: req.shop.my_role,
      plans: getPlans(),
      features: shopFeatures(s),
      isSuperadmin: !!req.user.is_superadmin,
    });
  });

  app.put('/api/shop/current', requireEdit, (req, res) => {
    const b = req.body || {};
    const allowed = [
      'name',
      'tagline',
      'description',
      'logo_url',
      'banner_url',
      'theme_id',
      'primary_color',
      'secondary_color',
      'font_family',
      'address',
      'district',
      'phone',
      'contact_email',
      'announcement',
      'pan_number',
      'payment_mode',
      'default_lang',
      'manual_qr_url',
      'manual_qr_name',
    ];
    const patch = {};
    for (const k of allowed) if (b[k] !== undefined) patch[k] = b[k];
    const numericFields = [
      'vat_enabled',
      'vat_rate',
      'cod_advance',
      'cod_verify_required',
      'cod_auto_hold',
      'cod_risk_block',
      'free_shipping_threshold',
      'affiliate_enabled',
      'affiliate_rate',
    ];
    for (const k of numericFields) if (b[k] !== undefined) patch[k] = b[k] === '' ? 0 : Number(b[k]);
    if (b.theme_id !== undefined && b.theme_id !== req.shop.theme_id) {
      const tpl = require('../templates').getTemplate(b.theme_id);
      if (tpl && !req.user.is_superadmin && !require('../templates').isEntitled(req.shop, tpl)) {
        return res.status(402).json({ error: 'Premium theme requires a Growth/Enterprise plan or a 1-year license. Apply it from the Theme Store.', code: 'THEME_UPGRADE_REQUIRED' });
      }
    }
    if (b.sections !== undefined) patch.sections_json = JSON.stringify(b.sections);
    update('shops', 'id = ?', [req.shop.id], patch);
    const s = get('SELECT * FROM shops WHERE id = ?', req.shop.id);
    res.json({ shop: { ...s, sections: parseJson(s.sections_json, {}) } });
  });

  // File upload (validated base64)
  app.post('/api/upload', requireShop(), (req, res) => {
    const { filename, dataBase64 } = req.body || {};
    if (!dataBase64 || !filename) return res.status(400).json({ error: 'filename and dataBase64 required' });
    const ext = path.extname(String(filename)).toLowerCase().replace('.', '');
    const allowedExts = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg'];
    if (!allowedExts.includes(ext)) return res.status(400).json({ error: 'Only image files (png, jpg, webp, gif, svg) are allowed' });
    const cleanB64 = String(dataBase64).replace(/^data:[^;]+;base64,/, '');
    const buf = Buffer.from(cleanB64, 'base64');
    if (buf.length > 8 * 1024 * 1024) return res.status(413).json({ error: 'Image must be smaller than 8 MB' });
    const fname = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}.${ext}`;
    fs.writeFileSync(path.join(DATA_DIR, 'uploads', fname), buf);
    res.json({ url: `/uploads/${fname}` });
  });

  // Categories
  app.get('/api/categories', requireShop(), (req, res) => {
    res.json({ categories: all('SELECT * FROM categories WHERE shop_id = ? ORDER BY name', req.shop.id) });
  });
  app.post('/api/categories', requireShop(), (req, res) => {
    const name = String((req.body && req.body.name) || '').trim();
    if (!name) return res.status(400).json({ error: 'Category name required' });
    const id = insert('categories', { shop_id: req.shop.id, name, slug: slugify(name) });
    res.json({ category: get('SELECT * FROM categories WHERE id = ?', id) });
  });
  app.delete('/api/categories/:id', requireEdit, (req, res) => {
    run('DELETE FROM categories WHERE id = ? AND shop_id = ?', req.params.id, req.shop.id);
    res.json({ ok: true });
  });

  // Products
  app.get('/api/products', requireShop(), (req, res) => {
    let sql = `SELECT p.*, c.name AS category_name FROM products p LEFT JOIN categories c ON c.id = p.category_id WHERE p.shop_id = ?`;
    const params = [req.shop.id];
    if (req.query.status && req.query.status !== 'all') {
      sql += ' AND p.status = ?';
      params.push(req.query.status);
    }
    if (req.query.lowStock === '1') sql += ' AND p.track_stock = 1 AND p.stock <= p.low_stock_threshold';
    if (req.query.q) {
      sql += ' AND (p.title LIKE ? OR p.sku LIKE ? OR p.barcode LIKE ?)';
      const q = `%${req.query.q}%`;
      params.push(q, q, q);
    }
    sql += ' ORDER BY p.id DESC';
    res.json({ products: all(sql, ...params).map(serializeProduct) });
  });

  app.get('/api/products/:id', requireShop(), (req, res) => {
    const p = get('SELECT * FROM products WHERE id = ? AND shop_id = ?', req.params.id, req.shop.id);
    if (!p) return res.status(404).json({ error: 'Product not found' });
    res.json({ product: serializeProduct(p) });
  });

  function upsertProductData(shopId, b, existing = null) {
    const title = String(b.title || (existing && existing.title) || '').trim();
    if (!title) throw Object.assign(new Error('Product title is required'), { status: 400 });
    let slug = slugify(b.slug || title);
    const baseSlug = slug;
    let n = 2;
    while (true) {
      const clash = get('SELECT id FROM products WHERE shop_id = ? AND slug = ?', shopId, slug);
      if (!clash || (existing && clash.id === existing.id)) break;
      slug = `${baseSlug}-${n++}`;
    }
    let images =
      b.images !== undefined
        ? Array.isArray(b.images)
          ? b.images
          : String(b.images)
              .split('\n')
              .map((s) => s.trim())
              .filter(Boolean)
        : existing
          ? parseJson(existing.images_json, [])
          : [];
    if (!images.length) images = [`/product-art/${slug}.svg`];
    let variants = b.variants !== undefined ? b.variants : existing ? parseJson(existing.variants_json, []) : [];
    return {
      category_id: b.category_id !== undefined && b.category_id !== '' ? Number(b.category_id) : existing ? existing.category_id : null,
      title,
      slug,
      description: b.description !== undefined ? b.description : existing ? existing.description : '',
      description_np: b.description_np !== undefined ? b.description_np : existing ? existing.description_np : '',
      price: Number(b.price !== undefined ? b.price : existing ? existing.price : 0),
      compare_price: Number(b.compare_price !== undefined ? b.compare_price : (existing ? existing.compare_price : 0) || 0),
      wholesale_price: Number(b.wholesale_price !== undefined ? b.wholesale_price : (existing ? existing.wholesale_price : 0) || 0),
      wholesale_min_qty: Number(
        b.wholesale_min_qty !== undefined ? b.wholesale_min_qty : (existing ? existing.wholesale_min_qty : 10) || 10,
      ),
      cost_price: Number(b.cost_price !== undefined ? b.cost_price : (existing ? existing.cost_price : 0) || 0),
      sku: b.sku !== undefined ? b.sku : existing ? existing.sku : '',
      barcode: b.barcode !== undefined ? b.barcode : existing ? existing.barcode : '',
      stock: parseInt(b.stock !== undefined ? b.stock : existing ? existing.stock : 0, 10) || 0,
      low_stock_threshold:
        parseInt(b.low_stock_threshold !== undefined ? b.low_stock_threshold : existing ? existing.low_stock_threshold : 5, 10) || 0,
      track_stock: b.track_stock !== undefined ? (b.track_stock ? 1 : 0) : existing ? existing.track_stock : 1,
      images_json: JSON.stringify(images),
      variants_json: JSON.stringify(variants),
      tags: b.tags !== undefined ? b.tags : existing ? existing.tags : '',
      status: b.status || (existing ? existing.status : 'active'),
      featured: b.featured !== undefined ? (b.featured ? 1 : 0) : existing ? existing.featured : 0,
    };
  }

  app.post('/api/products', requireShop(), (req, res) => {
    try {
      const data = upsertProductData(req.shop.id, req.body || {});
      const id = insert('products', { ...data, shop_id: req.shop.id, created_at: now() });
      const p = get('SELECT * FROM products WHERE id = ?', id);
      const { dispatchWebhook } = require('../util');
      dispatchWebhook(req.shop.id, 'product.created', serializeProduct(p));
      res.json({ product: serializeProduct(p) });
    } catch (e) {
      res.status(e.status || 500).json({ error: e.message });
    }
  });

  app.put('/api/products/:id', requireShop(), (req, res) => {
    try {
      const existing = get('SELECT * FROM products WHERE id = ? AND shop_id = ?', req.params.id, req.shop.id);
      if (!existing) return res.status(404).json({ error: 'Product not found' });
      const data = upsertProductData(req.shop.id, req.body || {}, existing);
      update('products', 'id = ?', [existing.id], data);
      const { dispatchWebhook } = require('../util');
      dispatchWebhook(req.shop.id, 'product.updated', serializeProduct(get('SELECT * FROM products WHERE id = ?', existing.id)));
      res.json({ product: serializeProduct(get('SELECT * FROM products WHERE id = ?', existing.id)) });
    } catch (e) {
      res.status(e.status || 500).json({ error: e.message });
    }
  });

  app.delete('/api/products/:id', requireEdit, (req, res) => {
    const p = get('SELECT * FROM products WHERE id = ? AND shop_id = ?', req.params.id, req.shop.id);
    if (!p) return res.status(404).json({ error: 'Product not found' });
    update('products', 'id = ?', [p.id], { status: 'archived' });
    res.json({ ok: true });
  });

  app.post('/api/products-bulk', requireEdit, (req, res) => {
    const { ids, action, value } = req.body || {};
    if (!Array.isArray(ids) || !ids.length) return res.status(400).json({ error: 'ids array required' });
    for (const id of ids) {
      if (action === 'status') update('products', 'id = ? AND shop_id = ?', [id, req.shop.id], { status: value || 'active' });
      if (action === 'stock_add')
        run('UPDATE products SET stock = stock + ? WHERE id = ? AND shop_id = ?', Number(value) || 0, id, req.shop.id);
      if (action === 'price_percent') {
        const p = get('SELECT price FROM products WHERE id = ? AND shop_id = ?', id, req.shop.id);
        if (p) update('products', 'id = ?', [id], { price: Math.max(1, round2(p.price * (1 + Number(value) / 100))) });
      }
      if (action === 'archive') update('products', 'id = ? AND shop_id = ?', [id, req.shop.id], { status: 'archived' });
    }
    res.json({ ok: true });
  });

  app.get('/api/products-export.csv', requireShop(), (req, res) => {
    const rows = all(
      'SELECT p.*, c.name AS cat FROM products p LEFT JOIN categories c ON c.id = p.category_id WHERE p.shop_id = ?',
      req.shop.id,
    );
    const header = [
      'Title',
      'Handle',
      'Price',
      'Compare At Price',
      'Wholesale Price',
      'SKU',
      'Barcode',
      'Stock',
      'Category',
      'Status',
      'Body (HTML)',
      'Tags',
    ];
    const lines = [header.join(',')];
    for (const r of rows) {
      lines.push(
        [
          r.title,
          r.slug,
          r.price,
          r.compare_price,
          r.wholesale_price,
          r.sku,
          r.barcode,
          r.stock,
          r.cat || '',
          r.status,
          r.description,
          r.tags,
        ]
          .map(toCsvValue)
          .join(','),
      );
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="products-${req.shop.slug}.csv"`);
    res.send('﻿' + lines.join('\n'));
  });

  app.post('/api/products-import-csv', requireEdit, (req, res) => {
    try {
      const rows = parseCsv((req.body && req.body.csvText) || '');
      if (rows.length < 2) return res.status(400).json({ error: 'CSV has no data rows' });
      const headers = rows[0].map((h) => h.toLowerCase().replace(/"/g, '').trim());
      const idx = (...names) => headers.findIndex((h) => names.some((n) => h.includes(n)));
      const iTitle = idx('title', 'name');
      const iPrice = idx('variant price', 'price');
      const iCompare = idx('compare');
      const iStock = idx('inventory quantity', 'stock', 'qty');
      const iSku = idx('sku');
      const iCat = idx('category', 'type');
      const iDesc = idx('body', 'description');
      if (iTitle < 0) return res.status(400).json({ error: 'CSV must have a Title or Name column' });
      let created = 0,
        updated = 0,
        errors = [];
      for (let r = 1; r < rows.length; r++) {
        const row = rows[r];
        const title = String(row[iTitle] || '').trim();
        if (!title) continue;
        const price = Number(String(row[iPrice] || '0').replace(/[^0-9.]/g, '')) || 0;
        const stock = parseInt(row[iStock] || '0', 10) || 0;
        const sku = iSku >= 0 ? String(row[iSku] || '').trim() : '';
        const existing = sku
          ? get('SELECT * FROM products WHERE shop_id = ? AND sku = ?', req.shop.id, sku)
          : get('SELECT * FROM products WHERE shop_id = ? AND slug = ?', req.shop.id, slugify(title));
        let catId = null;
        if (iCat >= 0 && row[iCat]) {
          const cname = String(row[iCat]).trim();
          let c = get('SELECT * FROM categories WHERE shop_id = ? AND name = ?', req.shop.id, cname);
          if (!c) {
            const cid = insert('categories', { shop_id: req.shop.id, name: cname, slug: slugify(cname) });
            catId = cid;
          } else catId = c.id;
        }
        try {
          if (existing) {
            update('products', 'id = ?', [existing.id], {
              title,
              price: price || existing.price,
              stock,
              description: iDesc >= 0 && row[iDesc] ? row[iDesc] : existing.description,
              category_id: catId || existing.category_id,
              status: 'active',
            });
            updated++;
          } else {
            const slug = slugify(title);
            insert('products', {
              shop_id: req.shop.id,
              category_id: catId,
              title,
              slug: `${slug}-${Math.floor(Math.random() * 900 + 100)}`,
              price,
              compare_price: iCompare >= 0 ? Number(row[iCompare] || 0) || 0 : 0,
              stock,
              sku: sku || `CSV-${Date.now()}-${r}`,
              description: iDesc >= 0 ? String(row[iDesc] || '') : '',
              images_json: JSON.stringify([`/product-art/${slug}.svg`]),
              variants_json: '[]',
              status: 'active',
              created_at: now(),
            });
            created++;
          }
        } catch (e) {
          errors.push(`Row ${r + 1}: ${e.message}`);
        }
      }
      res.json({ ok: true, created, updated, errors });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  // Coupons
  app.get('/api/coupons', requireShop(), (req, res) => {
    res.json({ coupons: all('SELECT * FROM coupons WHERE shop_id = ? ORDER BY id DESC', req.shop.id) });
  });
  app.post('/api/coupons', requireShop(), (req, res) => {
    const b = req.body || {};
    const code = String(b.code || '')
      .trim()
      .toUpperCase();
    if (!code) return res.status(400).json({ error: 'Coupon code required' });
    if (get('SELECT id FROM coupons WHERE shop_id = ? AND code = ?', req.shop.id, code))
      return res.status(409).json({ error: 'Coupon code already exists' });
    const id = insert('coupons', {
      shop_id: req.shop.id,
      code,
      type: b.type === 'fixed' ? 'fixed' : 'percent',
      value: Number(b.value || 0),
      min_order: Number(b.min_order || 0),
      max_uses: Number(b.max_uses || 0),
      expires_at: b.expires_at || '',
      active: 1,
      used_count: 0,
    });
    res.json({ coupon: get('SELECT * FROM coupons WHERE id = ?', id) });
  });
  app.put('/api/coupons/:id', requireShop(), (req, res) => {
    const b = req.body || {};
    const c = get('SELECT * FROM coupons WHERE id = ? AND shop_id = ?', req.params.id, req.shop.id);
    if (!c) return res.status(404).json({ error: 'Coupon not found' });
    update('coupons', 'id = ?', [c.id], {
      type: b.type || c.type,
      value: b.value !== undefined ? Number(b.value) : c.value,
      min_order: b.min_order !== undefined ? Number(b.min_order) : c.min_order,
      active: b.active !== undefined ? (b.active ? 1 : 0) : c.active,
      expires_at: b.expires_at !== undefined ? b.expires_at : c.expires_at,
    });
    res.json({ coupon: get('SELECT * FROM coupons WHERE id = ?', c.id) });
  });
  app.delete('/api/coupons/:id', requireShop(), (req, res) => {
    run('DELETE FROM coupons WHERE id = ? AND shop_id = ?', req.params.id, req.shop.id);
    res.json({ ok: true });
  });

  // Customers
  app.get('/api/customers', requireShop(), (req, res) => {
    const list = all('SELECT * FROM customers WHERE shop_id = ? ORDER BY id DESC', req.shop.id).map((c) => {
      const risk = computeCodRisk(req.shop.id, c.phone, c.address, 0);
      return { ...c, khata_balance: khataBalance(c.id), cod_risk_score: risk.score, cod_risk_level: risk.level };
    });
    res.json({ customers: list });
  });
  app.get('/api/customers/:id', requireShop(), (req, res) => {
    const c = get('SELECT * FROM customers WHERE id = ? AND shop_id = ?', req.params.id, req.shop.id);
    if (!c) return res.status(404).json({ error: 'Customer not found' });
    const orders = all('SELECT * FROM orders WHERE customer_id = ? AND shop_id = ? ORDER BY id DESC', c.id, req.shop.id).map((o) =>
      serializeOrder(o),
    );
    const ledger = all('SELECT * FROM khata_entries WHERE customer_id = ? ORDER BY id DESC', c.id);
    res.json({ customer: { ...c, khata_balance: khataBalance(c.id) }, orders, ledger });
  });
  app.post('/api/customers', requireShop(), (req, res) => {
    const b = req.body || {};
    const phone = normalizePhone(b.phone);
    if (!b.name || phone.length < 10) return res.status(400).json({ error: 'Name and valid 10-digit phone required' });
    if (get('SELECT id FROM customers WHERE shop_id = ? AND phone = ?', req.shop.id, phone))
      return res.status(409).json({ error: 'Customer phone already exists' });
    const id = insert('customers', {
      shop_id: req.shop.id,
      name: b.name,
      phone,
      email: b.email || '',
      address: b.address || '',
      district: b.district || '',
      city: b.city || '',
      notes: b.notes || '',
      tags: b.tags || '',
      credit_limit: Number(b.credit_limit || 10000),
      created_at: now(),
    });
    res.json({ customer: get('SELECT * FROM customers WHERE id = ?', id) });
  });
  app.put('/api/customers/:id', requireShop(), (req, res) => {
    const c = get('SELECT * FROM customers WHERE id = ? AND shop_id = ?', req.params.id, req.shop.id);
    if (!c) return res.status(404).json({ error: 'Customer not found' });
    const b = req.body || {};
    update('customers', 'id = ?', [c.id], {
      name: b.name || c.name,
      address: b.address !== undefined ? b.address : c.address,
      district: b.district !== undefined ? b.district : c.district,
      email: b.email !== undefined ? b.email : c.email,
      notes: b.notes !== undefined ? b.notes : c.notes,
      tags: b.tags !== undefined ? b.tags : c.tags,
      credit_limit: b.credit_limit !== undefined ? Number(b.credit_limit) : c.credit_limit,
    });
    res.json({ customer: get('SELECT * FROM customers WHERE id = ?', c.id) });
  });

  // Orders
  app.get('/api/orders', requireShop(), (req, res) => {
    let sql = 'SELECT * FROM orders WHERE shop_id = ?';
    const params = [req.shop.id];
    if (req.query.status && req.query.status !== 'all') {
      sql += ' AND status = ?';
      params.push(req.query.status);
    }
    if (req.query.channel && req.query.channel !== 'all') {
      sql += ' AND channel = ?';
      params.push(req.query.channel);
    }
    if (req.query.payment && req.query.payment !== 'all') {
      sql += ' AND payment_method = ?';
      params.push(req.query.payment);
    }
    if (req.query.q) {
      sql += ' AND (order_number LIKE ? OR shipping_name LIKE ? OR shipping_phone LIKE ?)';
      const q = `%${req.query.q}%`;
      params.push(q, q, q);
    }
    sql += ' ORDER BY id DESC LIMIT ? OFFSET ?';
    params.push(Number(req.query.limit || 100), Number(req.query.offset || 0));
    const rows = all(sql, ...params);
    const totalCount = get('SELECT COUNT(*) AS c FROM orders WHERE shop_id = ?', req.shop.id).c;
    res.json({ orders: rows.map((o) => serializeOrder(o)), totalCount });
  });

  app.get('/api/orders/:id', requireShop(), (req, res) => {
    const o = get('SELECT * FROM orders WHERE id = ? AND shop_id = ?', req.params.id, req.shop.id);
    if (!o) return res.status(404).json({ error: 'Order not found' });
    const payments = all('SELECT * FROM payments WHERE order_id = ? ORDER BY id DESC', o.id);
    const ledger = all('SELECT * FROM khata_entries WHERE order_id = ?', o.id);
    const riskPreview = computeCodRisk(req.shop.id, o.shipping_phone, o.shipping_address, o.total);
    res.json({
      order: serializeOrder(o),
      payments,
      ledger,
      risk: riskPreview,
      confirmUrl: `/confirm/${o.confirm_token}`,
      trackUrl: `/track?order=${encodeURIComponent(o.order_number)}&phone=${encodeURIComponent(o.shipping_phone)}`,
      invoiceUrl: `/invoice/${o.id}`,
    });
  });

  app.post('/api/orders', requireShop(), (req, res) => {
    try {
      const b = req.body || {};
      const order = createOrder(
        req.shop.id,
        { ...b, channel: b.channel || 'manual' },
        { overrideCredit: !!b.overrideCredit, forceConfirm: !!b.forceConfirm },
      );
      res.json({ order });
    } catch (e) {
      res.status(e.status || 500).json({ error: e.message, code: e.code, product: e.product });
    }
  });

  app.post('/api/orders/:id/status', requireShop(), (req, res) => {
    try {
      const { status, rto, fake } = req.body || {};
      const order = changeOrderStatus(req.shop.id, Number(req.params.id), status, { rto, fake });
      res.json({ order });
    } catch (e) {
      res.status(e.status || 500).json({ error: e.message });
    }
  });

  app.post('/api/orders/:id/mark-paid', requireShop(), (req, res) => {
    try {
      const o = get('SELECT * FROM orders WHERE id = ? AND shop_id = ?', req.params.id, req.shop.id);
      if (!o) return res.status(404).json({ error: 'Order not found' });
      const amt = Number((req.body && req.body.amount) || o.due_amount || o.total - o.amount_paid);
      const updated = markOrderPaid(
        req.shop.id,
        o.id,
        (req.body && req.body.method) || 'cash',
        (req.body && req.body.ref) || 'Manual entry',
        amt,
        amt < o.total ? 'advance' : 'order',
      );
      res.json({ order: serializeOrder(updated) });
    } catch (e) {
      res.status(e.status || 500).json({ error: e.message });
    }
  });

  // Public COD confirmation (customer clicks link — no login needed)
  app.get('/api/public/confirm/:token', (req, res) => {
    const o = get('SELECT * FROM orders WHERE confirm_token = ?', req.params.token);
    if (!o) return res.status(404).json({ error: 'Confirmation link is invalid or has expired.' });
    const shop = get('SELECT name, logo_url, phone, slug FROM shops WHERE id = ?', o.shop_id);
    res.json({ order: serializeOrder(o), shop });
  });
  app.post('/api/public/confirm/:token', (req, res) => {
    const o = get('SELECT * FROM orders WHERE confirm_token = ?', req.params.token);
    if (!o) return res.status(404).json({ error: 'Invalid confirmation link.' });
    const decision = (req.body && req.body.decision) || 'confirm';
    if (decision === 'cancel') {
      const updated = changeOrderStatus(o.shop_id, o.id, 'cancelled', { fake: false });
      return res.json({ ok: true, order: updated, message: 'Your order has been cancelled.' });
    }
    run(
      'UPDATE orders SET cod_verified = 1, status = CASE WHEN status = ? THEN ? ELSE status END, updated_at = ? WHERE id = ?',
      'awaiting_verification',
      'pending',
      now(),
      o.id,
    );
    run(
      'INSERT INTO risk_events (phone_hash, shop_id, order_id, kind, created_at) VALUES (?,?,?,?,?)',
      phoneHash(o.shipping_phone),
      o.shop_id,
      o.id,
      'confirmed',
      now(),
    );
    notify(
      o.shop_id,
      'cod',
      `COD confirmed: ${o.order_number}`,
      `${o.shipping_name} confirmed their order via verification link`,
      '#orders',
    );
    res.json({
      ok: true,
      order: serializeOrder(get('SELECT * FROM orders WHERE id = ?', o.id)),
      message: 'Thank you! Your order is confirmed and moving to dispatch.',
    });
  });

  // Domains
  app.get('/api/domains', requireShop(), (req, res) => {
    res.json({ domains: all('SELECT * FROM domains WHERE shop_id = ? ORDER BY id DESC', req.shop.id) });
  });
  app.post('/api/domains', requireShop(), (req, res) => {
    const domain = String((req.body && req.body.domain) || '')
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/\/.*$/, '');
    if (!domain || !domain.includes('.')) return res.status(400).json({ error: 'Enter a valid domain like shop.com.np' });
    if (get('SELECT id FROM domains WHERE domain = ?', domain))
      return res.status(409).json({ error: 'This domain is already connected to a store' });
    const id = insert('domains', {
      shop_id: req.shop.id,
      domain,
      verified: 0,
      status: 'pending_dns',
      verification_token: 'shreem-verify=' + token(8),
      created_at: now(),
    });
    res.json({ domain: get('SELECT * FROM domains WHERE id = ?', id) });
  });
  app.post('/api/domains/:id/verify', requireShop(), async (req, res) => {
    const d = get('SELECT * FROM domains WHERE id = ? AND shop_id = ?', req.params.id, req.shop.id);
    if (!d) return res.status(404).json({ error: 'Domain not found' });
    let realDnsOk = false,
      note = '';
    try {
      const cnames = await dns.resolveCname(d.domain);
      realDnsOk = cnames.some((c) => c.includes('shreem') || (req.body && req.body.sandbox));
      if (!realDnsOk && cnames.length) note = `CNAME points to ${cnames.join(', ')} — point it to shops.shreem.local to auto-activate.`;
    } catch (e) {
      note = 'Live DNS lookup: CNAME record not visible yet (propagation takes 5–30 min).';
    }
    // Allow sandbox activation so local demo works
    if (realDnsOk || (req.body && req.body.sandbox !== false)) {
      update('domains', 'id = ?', [d.id], { verified: 1, status: 'active' });
      return res.json({
        domain: get('SELECT * FROM domains WHERE id = ?', d.id),
        dns: { realDnsOk, note: note || 'Domain active (sandbox verified)' },
      });
    }
    res.json({ domain: get('SELECT * FROM domains WHERE id = ?', d.id), dns: { realDnsOk, note } });
  });
  app.delete('/api/domains/:id', requireShop(), (req, res) => {
    run('DELETE FROM domains WHERE id = ? AND shop_id = ?', req.params.id, req.shop.id);
    res.json({ ok: true });
  });

  // Staff & roles
  app.get('/api/staff', requireShop(['owner', 'admin']), (req, res) => {
    const rows = all(
      `SELECT m.id AS member_id, m.role, u.created_at, u.id AS user_id, u.name, u.email, u.phone FROM shop_members m JOIN users u ON u.id = m.user_id WHERE m.shop_id = ?`,
      req.shop.id,
    );
    res.json({ staff: rows });
  });
  app.post('/api/staff', requireShop(['owner']), (req, res) => {
    const { email, name, role } = req.body || {};
    const cleanEmail = String(email || '')
      .trim()
      .toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) return res.status(400).json({ error: 'Valid staff email required' });
    const allowedRoles = ['admin', 'manager', 'warehouse', 'viewer'];
    const r = allowedRoles.includes(role) ? role : 'manager';
    let u = get('SELECT * FROM users WHERE email = ?', cleanEmail);
    let tempPassword = null;
    if (!u) {
      tempPassword = 'Staff@' + Math.floor(10000 + Math.random() * 89999);
      const uid = insert('users', {
        email: cleanEmail,
        password_hash: hashPassword(tempPassword),
        name: name || cleanEmail.split('@')[0],
        created_at: now(),
      });
      u = get('SELECT * FROM users WHERE id = ?', uid);
    }
    const existing = get('SELECT * FROM shop_members WHERE shop_id = ? AND user_id = ?', req.shop.id, u.id);
    if (existing) {
      if (existing.role === 'owner') return res.status(400).json({ error: 'Owner role cannot be changed here' });
      update('shop_members', 'id = ?', [existing.id], { role: r });
    } else {
      insert('shop_members', { shop_id: req.shop.id, user_id: u.id, role: r, permissions_json: '{}' });
    }
    res.json({ ok: true, staffEmail: cleanEmail, role: r, tempPassword });
  });
  app.delete('/api/staff/:memberId', requireShop(['owner']), (req, res) => {
    run("DELETE FROM shop_members WHERE id = ? AND shop_id = ? AND role != 'owner'", req.params.memberId, req.shop.id);
    res.json({ ok: true });
  });

  // Plans & billing
  app.get('/api/plans', requireShop(), (req, res) => {
    res.json({ plans: getPlans(), currentPlan: req.shop.plan });
  });
  app.post('/api/plans/subscribe', requireShop(['owner']), (req, res) => {
    const planId = String((req.body && req.body.plan) || '');
    const plan = getPlans().find((p) => p.id === planId);
    if (!plan) return res.status(400).json({ error: 'Unknown plan' });
    const period = (req.body && req.body.period) === 'yearly' ? 'yearly' : 'monthly';
    const price = plan[period];
    const exp = new Date(Date.now() + (period === 'yearly' ? 365 : 30) * 86400000).toISOString();
    update('shops', 'id = ?', [req.shop.id], {
      plan: plan.id,
      plan_expires_at: exp,
      billing_period: period,
      subscription_status: 'active',
    });
    insert('payments', {
      shop_id: req.shop.id,
      order_id: null,
      method: 'esewa',
      txn_uuid: token(8),
      amount: price,
      purpose: `plan_${plan.id}_${period}`,
      status: 'success',
      mode: 'sandbox',
      verified_at: now(),
      created_at: now(),
    });
    const paidAt = now();
    insert('subscription_invoices', {
      invoice_number: nextSubscriptionInvoiceNumber(),
      shop_id: req.shop.id,
      plan: plan.id,
      period,
      amount: price,
      discount: 0,
      total: price,
      status: 'paid',
      method: 'esewa',
      coupon_code: '',
      due_at: paidAt.slice(0, 10),
      paid_at: paidAt,
      bs_label: toBS(paidAt).label,
      created_at: paidAt,
    });
    notify(req.shop.id, 'billing', `Upgraded to ${plan.name} plan`, `${period} billing • Rs ${price} • 0% commission`, '#billing');
    res.json({ ok: true, plan: get('SELECT plan, plan_expires_at FROM shops WHERE id = ?', req.shop.id).plan, plan_expires_at: exp });
  });

  app.get('/api/meta/districts', (req, res) => {
    res.json({ districts: DISTRICTS, zones: ZONE_META, bsToday: toBS(now()).label });
  });
}

module.exports = { registerCoreRoutes, serializeProduct, PLANS, getPlans };
