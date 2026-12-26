const crypto = require('crypto');
const { get, all, run, insert, update, now } = require('../db');
const { requireShop } = require('../auth');
const { token, parseJson, deliverOneWebhook, serializeOrder } = require('../util');
const { createOrder, changeOrderStatus } = require('../order-engine');
const { serializeProduct } = require('./core');

function hashApiKey(key) {
  return crypto.createHash('sha256').update(key).digest('hex');
}

function apiKeyAuth(scope) {
  return (req, res, next) => {
    const auth = req.headers.authorization || '';
    const key = auth.startsWith('Bearer ') ? auth.slice(7).trim() : (req.headers['x-api-key'] || '');
    if (!key) return res.status(401).json({ error: 'Missing API key. Pass Authorization: Bearer zal_live_...' });
    const row = get('SELECT * FROM api_keys WHERE key_hash = ?', hashApiKey(String(key)));
    if (!row || row.revoked) return res.status(401).json({ error: 'Invalid or revoked API key' });
    if (row.expires_at && row.expires_at < now()) return res.status(401).json({ error: 'API key has expired' });
    if (scope === 'write' && row.scopes === 'read') return res.status(403).json({ error: 'This API key only has read scope' });
    update('api_keys', 'id = ?', [row.id], { last_used_at: now() });
    req.shop = get('SELECT * FROM shops WHERE id = ?', row.shop_id);
    req.apiKey = row;
    next();
  };
}

function registerDeveloperRoutes(app) {
  // Dashboard management endpoints
  app.get('/api/api-keys', requireShop(), (req, res) => {
    const keys = all('SELECT id, name, prefix, scopes, expires_at, revoked, last_used_at, created_at FROM api_keys WHERE shop_id = ? ORDER BY id DESC', req.shop.id);
    res.json({ keys });
  });
  app.post('/api/api-keys', requireShop(['owner', 'admin']), (req, res) => {
    const name = String((req.body && req.body.name) || 'Integration key').trim();
    const scopes = (req.body && req.body.scopes) === 'read' ? 'read' : 'readwrite';
    const days = Number((req.body && req.body.expiresInDays) || 365);
    const rawKey = (req.shop.payment_mode === 'live' ? 'zal_live_' : 'shreem_test_') + crypto.randomBytes(20).toString('hex');
    insert('api_keys', {
      shop_id: req.shop.id, name, prefix: rawKey.slice(0, 14) + '…', key_hash: hashApiKey(rawKey),
      scopes, expires_at: days > 0 ? new Date(Date.now() + days * 86400000).toISOString() : '',
      revoked: 0, created_at: now()
    });
    res.json({ ok: true, apiKey: rawKey, warning: 'Copy this secret key now — it will never be shown again.' });
  });
  app.delete('/api/api-keys/:id', requireShop(['owner', 'admin']), (req, res) => {
    update('api_keys', 'id = ? AND shop_id = ?', [req.params.id, req.shop.id], { revoked: 1 });
    res.json({ ok: true });
  });

  app.get('/api/webhooks', requireShop(), (req, res) => {
    const hooks = all('SELECT id, url, events, active, created_at FROM webhooks WHERE shop_id = ? ORDER BY id DESC', req.shop.id);
    res.json({ webhooks: hooks, logs: all(`SELECT l.* FROM webhook_logs l JOIN webhooks w ON w.id = l.webhook_id WHERE w.shop_id = ? ORDER BY l.id DESC LIMIT 30`, req.shop.id) });
  });
  app.post('/api/webhooks', requireShop(['owner', 'admin']), (req, res) => {
    const url = String((req.body && req.body.url) || '').trim();
    if (!/^https?:\/\/.+/i.test(url)) return res.status(400).json({ error: 'Webhook URL must start with http:// or https://' });
    const events = String((req.body && req.body.events) || 'order.created,order.updated');
    const secret = (req.body && req.body.secret) || 'whsec_' + token(16);
    const id = insert('webhooks', { shop_id: req.shop.id, url, events, secret, active: 1, created_at: now() });
    const wh = get('SELECT * FROM webhooks WHERE id = ?', id);
    res.json({ webhook: { ...wh } });
  });
  app.delete('/api/webhooks/:id', requireShop(['owner', 'admin']), (req, res) => {
    run('DELETE FROM webhooks WHERE id = ? AND shop_id = ?', req.params.id, req.shop.id);
    run('DELETE FROM webhook_logs WHERE webhook_id = ?', req.params.id);
    res.json({ ok: true });
  });
  app.post('/api/webhooks/:id/test', requireShop(), async (req, res) => {
    const wh = get('SELECT * FROM webhooks WHERE id = ? AND shop_id = ?', req.params.id, req.shop.id);
    if (!wh) return res.status(404).json({ error: 'Webhook not found' });
    const result = await deliverOneWebhook(wh, 'ping', { event: 'ping', shop: req.shop.name, message: 'Test webhook delivery from SHREEM', ts: now() });
    res.json({ result });
  });

  // Open headless REST API (Bearer API key auth, same style as api.shreem.shop/api/v1)
  app.get('/api/v1/products', apiKeyAuth('read'), (req, res) => {
    const rows = all('SELECT * FROM products WHERE shop_id = ? ORDER BY id DESC LIMIT 200', req.shop.id).map(serializeProduct);
    res.json({ shop: req.shop.slug, count: rows.length, products: rows });
  });
  app.post('/api/v1/products', apiKeyAuth('write'), (req, res) => {
    const b = req.body || {};
    if (!b.title || b.price === undefined) return res.status(400).json({ error: 'title and price are required' });
    const slug = b.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '-' + Math.floor(Math.random() * 9999);
    const id = insert('products', {
      shop_id: req.shop.id, title: b.title, slug, description: b.description || '', price: Number(b.price), stock: Number(b.stock || 0),
      sku: b.sku || '', compare_price: Number(b.compare_price || 0), images_json: JSON.stringify([`/product-art/${slug}.svg`]), variants_json: '[]', status: 'active', created_at: now()
    });
    res.status(201).json({ product: serializeProduct(get('SELECT * FROM products WHERE id = ?', id)) });
  });
  app.get('/api/v1/orders', apiKeyAuth('read'), (req, res) => {
    const rows = all('SELECT * FROM orders WHERE shop_id = ? ORDER BY id DESC LIMIT 100', req.shop.id).map(o => serializeOrder(o));
    res.json({ shop: req.shop.slug, count: rows.length, orders: rows });
  });
  app.get('/api/v1/orders/:id', apiKeyAuth('read'), (req, res) => {
    const o = get('SELECT * FROM orders WHERE id = ? AND shop_id = ?', req.params.id, req.shop.id);
    if (!o) return res.status(404).json({ error: 'Order not found' });
    res.json({ order: serializeOrder(o) });
  });
  app.post('/api/v1/orders', apiKeyAuth('write'), (req, res) => {
    try {
      const order = createOrder(req.shop.id, { ...req.body, channel: req.body.channel || 'api' }, { internal: true });
      res.status(201).json({ order });
    } catch (e) {
      res.status(e.status || 400).json({ error: e.message });
    }
  });
  app.post('/api/v1/orders/:id/status', apiKeyAuth('write'), (req, res) => {
    try {
      const order = changeOrderStatus(req.shop.id, Number(req.params.id), req.body.status || 'confirmed');
      res.json({ order });
    } catch (e) {
      res.status(e.status || 400).json({ error: e.message });
    }
  });
}

module.exports = { registerDeveloperRoutes, apiKeyAuth };
