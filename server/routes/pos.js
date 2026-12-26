const { get, all, run, insert, update, now } = require('../db');
const { requireShop } = require('../auth');
const { createOrder } = require('../order-engine');
const { serializeOrder, round2, notify } = require('../util');
const { parseJson } = require('../util');
const { serializeProduct } = require('./core');

function posCheckoutInternal(shopId, body, opts = {}) {
  const clientUuid = String(body.clientUuid || '').trim();
  if (clientUuid) {
    const existing = get("SELECT * FROM orders WHERE shop_id = ? AND source_ref = ? AND channel = 'pos'", shopId, clientUuid);
    if (existing) return { order: serializeOrder(existing), duplicate: true, change: 0 };
  }
  const items = (body.items || []).map(i => ({
    productId: i.productId || i.product_id || i.id, qty: i.qty, variant: i.variant || '',
    ...(opts.isOfflineSync ? { _offlineSync: true } : {})
  }));

  const order = createOrder(shopId, {
    items, customer: { name: body.customerName || 'Walk-in Customer', phone: body.customerPhone || '' },
    paymentMethod: body.paymentMethod || 'cash', flatDiscount: Number(body.flatDiscount || 0),
    couponCode: body.couponCode || '', notes: body.notes || '', channel: 'pos', payLater: !!body.payLater,
    payNow: body.payNow !== false, sourceRef: clientUuid
  }, { internal: true, overrideCredit: !!body.overrideCredit, isOfflineSync: !!opts.isOfflineSync });

  // For offline sync items flagged _offlineSync, override stock guard via direct adjust if negative not needed (engine clamps logic by payload flag)
  const total = order.total;
  let change = 0;
  if (body.paymentMethod === 'cash' && body.amountReceived) change = Math.max(0, round2(Number(body.amountReceived) - total));
  return { order, duplicate: false, change, invoiceUrl: `/invoice/${order.id}` };
}

function registerPosRoutes(app) {
  app.get('/api/pos/search', requireShop(), (req, res) => {
    const q = String(req.query.q || '').trim();
    const cat = Number(req.query.categoryId || 0);
    let sql = "SELECT * FROM products WHERE shop_id = ? AND status = 'active'";
    const params = [req.shop.id];
    if (cat) { sql += ' AND category_id = ?'; params.push(cat); }
    if (q) { sql += ' AND (barcode = ? OR sku LIKE ? OR title LIKE ?)'; params.push(q, `%${q}%`, `%${q}%`); }
    sql += ' ORDER BY ' + (q ? '(barcode = ?) DESC,' : '') + ' id DESC LIMIT 24';
    if (q) params.push(q);
    res.json({ products: all(sql, ...params).map(serializeProduct) });
  });

  app.post('/api/pos/checkout', requireShop(), (req, res) => {
    try {
      const result = posCheckoutInternal(req.shop.id, req.body || {});
      res.json(result);
    } catch (e) {
      res.status(e.status || 500).json({ error: e.message, code: e.code, product: e.product });
    }
  });

  app.post('/api/pos/offline-sync', requireShop(), (req, res) => {
    const ops = Array.isArray(req.body && req.body.operations) ? req.body.operations : [];
    const results = [];
    for (const op of ops.slice(0, 100)) {
      try {
        // Temporarily allow oversell flag during offline sync via product._offlineSync (handled in order-engine)
        const r = posCheckoutInternal(req.shop.id, op.payload || {}, { isOfflineSync: true });
        results.push({ clientUuid: op.clientUuid, ok: true, duplicate: r.duplicate, orderNumber: r.order.order_number, orderId: r.order.id });
      } catch (e) {
        results.push({ clientUuid: op.clientUuid, ok: false, error: e.message });
      }
    }
    res.json({ ok: true, results });
  });

  // POS shifts (drawer cash reconciliation)
  app.get('/api/pos/shifts', requireShop(), (req, res) => {
    const current = get("SELECT * FROM pos_shifts WHERE shop_id = ? AND status = 'open' ORDER BY id DESC LIMIT 1", req.shop.id) || null;
    res.json({ current, history: all('SELECT * FROM pos_shifts WHERE shop_id = ? ORDER BY id DESC LIMIT 15', req.shop.id) });
  });
  app.post('/api/pos/shifts/open', requireShop(), (req, res) => {
    const open = get("SELECT * FROM pos_shifts WHERE shop_id = ? AND status = 'open'", req.shop.id);
    if (open) return res.status(409).json({ error: 'A shift is already open', shift: open });
    const openingCash = Number((req.body && req.body.openingCash) || 0);
    const id = insert('pos_shifts', { shop_id: req.shop.id, opened_by: req.user.id, opened_at: now(), opening_cash: openingCash, expected_cash: openingCash, status: 'open' });
    res.json({ shift: get('SELECT * FROM pos_shifts WHERE id = ?', id) });
  });
  app.post('/api/pos/shifts/close', requireShop(), (req, res) => {
    const shift = get("SELECT * FROM pos_shifts WHERE shop_id = ? AND status = 'open'", req.shop.id);
    if (!shift) return res.status(400).json({ error: 'No open shift to close' });
    const stats = get("SELECT COUNT(*) AS c, COALESCE(SUM(total),0) AS s FROM orders WHERE shop_id = ? AND channel = 'pos' AND created_at >= ? AND status != 'cancelled'", req.shop.id, shift.opened_at);
    const cashSales = get("SELECT COALESCE(SUM(amount_paid),0) AS s FROM orders WHERE shop_id = ? AND channel = 'pos' AND created_at >= ? AND payment_method = 'cash' AND status != 'cancelled'", req.shop.id, shift.opened_at).s;
    const expected = round2(shift.opening_cash + Number(cashSales));
    const counted = Number((req.body && req.body.countedCash !== undefined) ? req.body.countedCash : expected);
    update('pos_shifts', 'id = ?', [shift.id], {
      closed_at: now(), counted_cash: counted, expected_cash: expected, closing_cash: expected,
      sales_total: round2(stats.s), order_count: stats.c, status: 'closed'
    });
    res.json({ shift: get('SELECT * FROM pos_shifts WHERE id = ?', shift.id), difference: round2(counted - expected) });
  });
}

module.exports = { registerPosRoutes };
