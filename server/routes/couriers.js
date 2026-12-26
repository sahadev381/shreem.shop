const crypto = require('crypto');
const { get, all, run, insert, update, now } = require('../db');
const { requireShop } = require('../auth');
const { parseJson, round2, notify } = require('../util');
const { changeOrderStatus } = require('../order-engine');
const { DISTRICTS, ZONE_META, normalizePhone } = require('../lib/nepali');

const PROVIDERS = {
  pathao: { name: 'Pathao Courier', prefix: 'PTH', brandColor: '#dc2626', envKey: 'PATHAO_TOKEN', apiUrl: 'https://api-hermes.pathao.com/api/v1/orders' },
  ncm: { name: 'Nepal Can Move (NCM)', prefix: 'NCM', brandColor: '#ea580c', envKey: 'NCM_TOKEN', apiUrl: 'https://api.nepalcanmove.com/api/v2/order' },
  upaya: { name: 'Upaya Express', prefix: 'UPA', brandColor: '#2563eb', envKey: 'UPAYA_TOKEN', apiUrl: 'https://api.upaya.com.np/api/order' },
  pickanddrop: { name: 'Pick and Drop', prefix: 'PKD', brandColor: '#0f766e', envKey: 'PICKANDDROP_TOKEN', apiUrl: 'https://api.pickanddrop.com.np/order' }
};

const SIM_STEPS = [
  'Booked', 'Picked up by rider', 'Arrived at hub', 'Departed sorting facility',
  'Arrived at destination branch', 'Out for delivery', 'Delivered'
];

function pushTrack(order, status, location = '', note = '') {
  const arr = parseJson(order.tracking_json, []);
  arr.push({ time: now(), status, location: location || order.shipping_district, note });
  return arr;
}

function registerCourierRoutes(app) {
  app.get('/api/couriers/providers', requireShop(), (req, res) => {
    const list = Object.entries(PROVIDERS).map(([key, p]) => ({
      key, name: p.name, brandColor: p.brandColor, mode: process.env[p.envKey] ? 'live-ready' : 'sandbox'
    }));
    res.json({ providers: list });
  });

  app.get('/api/public/shipping-rate', (req, res) => {
    const district = String(req.query.district || 'Kathmandu');
    const weight = Math.max(1, Number(req.query.weight || 1));
    const d = DISTRICTS.find(x => x.name.toLowerCase() === district.toLowerCase());
    const meta = d ? ZONE_META[d.zone] : ZONE_META.terai;
    const extraKg = Math.max(0, Math.ceil(weight - 1));
    const charge = meta.baseRate + extraKg * 40;
    res.json({
      district: d ? d.name : district, zone: meta.name, charge, codCharge: meta.codCharge,
      etaDays: meta.etaDays, perExtraKg: 40, freeAbove: 5000
    });
  });

  // Book courier pickup for an order
  app.post('/api/orders/:id/book-courier', requireShop(), (req, res) => {
    const order = get('SELECT * FROM orders WHERE id = ? AND shop_id = ?', req.params.id, req.shop.id);
    if (!order) return res.status(404).json({ error: 'Order not found' });
    if (order.status === 'cancelled' || order.status === 'returned') return res.status(400).json({ error: 'Cannot book courier for cancelled/returned orders' });
    const force = !!(req.body && req.body.force);
    if (order.status === 'awaiting_verification' && !force) {
      return res.status(409).json({ error: 'COD Risk Shield hold: this order is not verified yet. Get customer link confirmation or partial advance payment first (or override).', code: 'COD_HOLD' });
    }
    const provKey = String((req.body && req.body.provider) || order.courier || 'pathao');
    const prov = PROVIDERS[provKey] || PROVIDERS.pathao;
    const trackingId = order.tracking_id && order.tracking_id.startsWith(prov.prefix)
      ? order.tracking_id
      : prov.prefix + String(Math.floor(10000000 + Math.random() * 89999999));
    const trackArr = order.tracking_id && order.tracking_id === trackingId
      ? parseJson(order.tracking_json, [])
      : pushTrack(order, 'Booked', req.shop.district, `Shipment booked with ${prov.name}`);
    const isNewBooking = !(order.tracking_id && order.tracking_json && parseJson(order.tracking_json, []).length);

    update('orders', 'id = ?', [order.id], {
      courier: provKey, tracking_id: trackingId, tracking_status: trackArr[trackArr.length - 1].status,
      tracking_json: JSON.stringify(trackArr), status: 'shipped', cod_verified: 1, updated_at: now()
    });
    if (isNewBooking) {
      notify(req.shop.id, 'courier', `Booked ${prov.name} for ${order.order_number}`, `Tracking: ${trackingId}`, '#orders');
    }
    res.json({
      ok: true, trackingId, courier: prov.name, mode: process.env[prov.envKey] ? 'live-adapter-configured' : 'sandbox',
      order: require('../util').serializeOrder(get('SELECT * FROM orders WHERE id = ?', order.id))
    });
  });

  // Advance simulated tracking step OR manually record delivery/RTO
  app.post('/api/orders/:id/tracking-step', requireShop(), (req, res) => {
    const order = get('SELECT * FROM orders WHERE id = ? AND shop_id = ?', req.params.id, req.shop.id);
    if (!order) return res.status(404).json({ error: 'Order not found' });
    let nextStep = (req.body && req.body.step) || '';
    const arr = parseJson(order.tracking_json, []);
    if (!nextStep) {
      const idx = arr.length ? SIM_STEPS.indexOf(arr[arr.length - 1].status) : -1;
      nextStep = SIM_STEPS[Math.min(SIM_STEPS.length - 1, idx + 1)] || SIM_STEPS[0];
    }

    let updatedOrder;
    if (nextStep === 'Delivered') {
      const trackArr = pushTrack(order, 'Delivered', order.shipping_district, 'Package delivered & COD collected');
      run("UPDATE orders SET tracking_json = ?, tracking_status = ?, courier = COALESCE(NULLIF(courier, ''), 'pathao'), updated_at = ? WHERE id = ?", JSON.stringify(trackArr), 'Delivered', now(), order.id);
      updatedOrder = changeOrderStatus(req.shop.id, order.id, 'delivered');
    } else if (/refus|RTO|return/i.test(nextStep)) {
      const trackArr = pushTrack(order, 'Returned to Origin (Customer Refused)', order.shipping_district, 'Buyer refused delivery — reported to COD Risk Shield network');
      run('UPDATE orders SET tracking_json = ?, tracking_status = ?, updated_at = ? WHERE id = ?', JSON.stringify(trackArr), 'Returned to Origin', now(), order.id);
      updatedOrder = changeOrderStatus(req.shop.id, order.id, 'returned', { rto: true });
    } else {
      const trackArr = pushTrack(order, nextStep, order.shipping_district, 'Tracking status synced');
      run('UPDATE orders SET tracking_json = ?, tracking_status = ?, updated_at = ? WHERE id = ?', JSON.stringify(trackArr), nextStep, now(), order.id);
      if (['Booked', 'Picked up by rider', 'Arrived at hub', 'Departed sorting facility', 'Arrived at destination branch', 'Out for delivery'].includes(nextStep)) {
        run("UPDATE orders SET status = CASE WHEN status IN ('pending','confirmed','packed') THEN 'shipped' ELSE status END WHERE id = ?", order.id);
      }
      updatedOrder = require('../util').serializeOrder(get('SELECT * FROM orders WHERE id = ?', order.id));
    }
    res.json({ ok: true, nextStep, order: updatedOrder });
  });

  // Public tracking lookup — requires matching order number AND phone
  app.get('/api/public/track', (req, res) => {
    const orderNum = String(req.query.order || '').trim();
    const phone = normalizePhone(req.query.phone || '');
    if (!orderNum || phone.length < 8) return res.status(400).json({ error: 'Enter order number and your 10-digit phone number.' });
    const o = get('SELECT * FROM orders WHERE order_number = ?', orderNum);
    if (!o || !normalizePhone(o.shipping_phone).endsWith(phone.slice(-8))) {
      return res.status(404).json({ error: 'No matching order found for that order number + phone combination.' });
    }
    const shop = get('SELECT name, phone, slug FROM shops WHERE id = ?', o.shop_id);
    const items = all('SELECT title, qty, price FROM order_items WHERE order_id = ?', o.id);
    const d = DISTRICTS.find(x => x.name.toLowerCase() === o.shipping_district.toLowerCase());
    res.json({
      order: {
        order_number: o.order_number, status: o.status, payment_status: o.payment_status, total: o.total,
        amount_paid: o.amount_paid, due_amount: o.due_amount, payment_method: o.payment_method,
        shipping_name: o.shipping_name, shipping_district: o.shipping_district, shipping_address: o.shipping_address,
        courier: o.courier ? (PROVIDERS[o.courier] ? PROVIDERS[o.courier].name : o.courier) : 'Not booked yet',
        tracking_id: o.tracking_id, tracking_status: o.tracking_status || o.status,
        timeline: parseJson(o.tracking_json, []), items, bs_label: o.bs_label, etaDays: d ? d.etaDays : '2–4 days', created_at: o.created_at
      },
      shop
    });
  });

  // Inbound courier webhook (real courier callbacks or sandbox pushes)
  app.post('/api/webhooks/courier/:provider', (req, res) => {
    const expectedToken = process.env.COURIER_WEBHOOK_TOKEN;
    if (expectedToken && req.headers['x-webhook-token'] !== expectedToken) return res.status(401).json({ error: 'Invalid webhook token' });
    const b = req.body || {};
    const trackingId = String(b.tracking_id || b.consignment_id || b.orderTrackingId || '');
    if (!trackingId) return res.status(400).json({ error: 'tracking_id required' });
    const order = get('SELECT * FROM orders WHERE tracking_id = ?', trackingId);
    if (!order) return res.status(404).json({ error: 'Order with this tracking_id not found' });
    const statusText = String(b.status || b.delivery_status || 'Updated');
    const trackArr = pushTrack(order, statusText, b.location || '', 'Via courier webhook');
    run('UPDATE orders SET tracking_json = ?, tracking_status = ?, updated_at = ? WHERE id = ?', JSON.stringify(trackArr), statusText, now(), order.id);
    const low = statusText.toLowerCase();
    if (low.includes('deliver') && !low.includes('out')) changeOrderStatus(order.shop_id, order.id, 'delivered');
    else if (low.includes('rto') || low.includes('refus') || low.includes('return')) changeOrderStatus(order.shop_id, order.id, 'returned', { rto: true });
    else if (order.status === 'pending' || order.status === 'confirmed') update('orders', 'id = ?', [order.id], { status: 'shipped' });
    res.json({ ok: true });
  });
}

module.exports = { registerCourierRoutes, PROVIDERS, SIM_STEPS };
