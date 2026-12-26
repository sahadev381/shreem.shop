const crypto = require('crypto');
const { get, all, run, insert, update, tx, now, slugify } = require('./db');
const { toBS, normalizePhone, phoneHash, DISTRICTS } = require('./lib/nepali');
const { round2, token, notify, dispatchWebhook, serializeOrder } = require('./util');
const { computeCodRisk } = require('./risk');

const ORDER_STATUSES = ['awaiting_verification', 'pending', 'confirmed', 'packed', 'shipped', 'delivered', 'cancelled', 'returned'];
const PAYMENT_METHODS = ['cod', 'esewa', 'khalti', 'fonepay', 'qr', 'udharo', 'cash'];

function nextOrderNumber(shop) {
  const last = get('SELECT order_number FROM orders WHERE shop_id = ? ORDER BY id DESC LIMIT 1', shop.id);
  const m = last && String(last.order_number).match(/(\d+)\s*$/);
  const nextSeq = m ? Number(m[1]) + 1 : 1041;
  const prefix = (shop.name || 'SHOP').replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase().padEnd(3, 'X');
  return { orderNumber: `${prefix}-${nextSeq}`, seq: nextSeq };
}

function khataBalance(customerId) {
  return round2(get("SELECT COALESCE(SUM(CASE WHEN type='credit' THEN amount ELSE -amount END),0) AS bal FROM khata_entries WHERE customer_id = ?", customerId).bal);
}

function quoteTotals(shop, items, { couponCode = '', district = 'Kathmandu', channel = 'online', wholesale = false, flatDiscount = 0 } = {}) {
  let subtotal = 0;
  const resolved = [];
  for (const raw of items || []) {
    const pid = Number(raw.productId || raw.product_id || raw.id);
    const qty = Math.max(1, Math.min(10000, parseInt(raw.qty || 1, 10)));
    const product = get('SELECT * FROM products WHERE id = ? AND shop_id = ?', pid, shop.id);
    if (!product) throw Object.assign(new Error(`Product #${pid} not found in this store`), { status: 400 });
    if (product.status !== 'active') throw Object.assign(new Error(`Product "${product.title}" is not currently on sale`), { status: 400 });
    if (product.track_stock && product.stock < qty && !raw._offlineSync) {
      throw Object.assign(new Error(`Insufficient stock for "${product.title}" (available: ${product.stock}, requested: ${qty})`), { status: 409, code: 'OUT_OF_STOCK', product: { id: product.id, stock: product.stock } });
    }
    let price = product.price;
    let isWholesale = false;
    if ((wholesale || qty >= (product.wholesale_min_qty || 10)) && product.wholesale_price > 0 && qty >= (product.wholesale_min_qty || 10)) {
      price = product.wholesale_price;
      isWholesale = true;
    }
    const lineTotal = round2(price * qty);
    subtotal = round2(subtotal + lineTotal);
    resolved.push({
      product_id: product.id, title: product.title, variant: raw.variant || '',
      price, qty, total: lineTotal, image: (JSON.parse(product.images_json || '[]')[0]) || '',
      isWholesale, track_stock: product.track_stock, stock: product.stock
    });
  }
  if (!resolved.length) throw Object.assign(new Error('Order must contain at least one item'), { status: 400 });

  let discount = 0, couponRow = null;
  if (couponCode) {
    const code = String(couponCode).trim().toUpperCase();
    couponRow = get('SELECT * FROM coupons WHERE shop_id = ? AND code = ? AND active = 1', shop.id, code);
    if (!couponRow) throw Object.assign(new Error('Invalid coupon code'), { status: 400 });
    if (couponRow.expires_at && couponRow.expires_at < now().slice(0, 10)) throw Object.assign(new Error('Coupon code has expired'), { status: 400 });
    if (couponRow.max_uses > 0 && couponRow.used_count >= couponRow.max_uses) throw Object.assign(new Error('Coupon usage limit reached'), { status: 400 });
    if (subtotal < couponRow.min_order) throw Object.assign(new Error(`Minimum order Rs ${couponRow.min_order} required for coupon ${code}`), { status: 400 });
    discount = couponRow.type === 'percent' ? round2(subtotal * couponRow.value / 100) : Math.min(subtotal, round2(couponRow.value));
  }

  let shipping = 0;
  if (channel !== 'pos') {
    const d = DISTRICTS.find(x => x.name.toLowerCase() === String(district || '').toLowerCase());
    shipping = d ? d.baseRate : 160;
    if (shop.free_shipping_threshold > 0 && (subtotal - discount) >= shop.free_shipping_threshold) shipping = 0;
  }
  if (!couponRow && Number(flatDiscount) > 0) discount = Math.min(subtotal, round2(Number(flatDiscount)));
  const taxable = Math.max(0, subtotal - discount);
  const tax = shop.vat_enabled ? Math.round(taxable * Number(shop.vat_rate || 13) / 100) : 0;
  const total = round2(taxable + shipping + tax);

  return { resolved, subtotal, discount, couponRow, shipping, tax, total };
}

function createOrder(shopId, payload, opts = {}) {
  const shop = get('SELECT * FROM shops WHERE id = ?', shopId);
  if (!shop) throw Object.assign(new Error('Shop not found'), { status: 404 });
  if (shop.status !== 'active') throw Object.assign(new Error('This store is currently suspended or paused by platform. Orders are disabled.'), { status: 403 });

  const customer = payload.customer || {};
  const channel = payload.channel || opts.channel || 'online';
  const walkIn = channel === 'pos' && !customer.phone;
  const phone = walkIn ? '9800000000' : normalizePhone(customer.phone);
  if (!phone || phone.length < 10) throw Object.assign(new Error('A valid 10-digit customer phone number is required'), { status: 400 });
  const name = String(customer.name || (walkIn ? 'Walk-in Customer' : '')).trim() || 'Customer';
  const district = customer.district || 'Kathmandu';
  const address = String(customer.address || '').trim();

  const method = String(payload.paymentMethod || 'cod').toLowerCase();
  if (!PAYMENT_METHODS.includes(method)) throw Object.assign(new Error('Unsupported payment method: ' + method), { status: 400 });

  const q = quoteTotals(shop, payload.items, { couponCode: payload.couponCode || '', district, channel, wholesale: !!payload.wholesale, flatDiscount: Number(payload.flatDiscount || 0) });
  const total = q.total;

  // Customer upsert (outside tx is fine in single-process sync sqlite, keep inside for consistency)
  const created = now();
  const bs = toBS(created);
  const { orderNumber, seq } = nextOrderNumber(shop);

  // COD risk & fraud protection
  let risk = { score: 0, level: 'low', signals: [] };
  let status = payload.status || 'pending';
  let advanceRequired = 0;
  if (method === 'cod') {
    risk = computeCodRisk(shopId, phone, address, total);
    advanceRequired = shop.cod_advance > 0 ? Math.min(shop.cod_advance, total) : 0;
    if (shop.cod_verify_required && (risk.level === 'critical' || risk.score >= Number(shop.cod_risk_block || 75)) && !opts.forceConfirm) {
      status = 'awaiting_verification';
    } else if (status === 'pending' && shop.cod_verify_required && risk.level === 'high' && opts.holdHighRisk) {
      status = 'awaiting_verification';
    }
  }
  if (channel === 'pos') {
    status = method === 'udharo' ? 'confirmed' : (payload.payLater ? 'confirmed' : 'delivered');
  }

  let affiliate = null;
  if (payload.affiliateCode) {
    affiliate = get('SELECT * FROM affiliates WHERE shop_id = ? AND UPPER(code) = UPPER(?) AND status = ?', shopId, String(payload.affiliateCode).trim(), 'active');
  } else if (payload.affiliateId) {
    affiliate = get('SELECT * FROM affiliates WHERE id = ? AND shop_id = ?', payload.affiliateId, shopId);
  }

  let amountPaid = round2(Number(payload.amountPaid || 0));
  let paymentStatus = amountPaid >= total ? 'paid' : (amountPaid > 0 ? 'partial_advance' : 'unpaid');
  if (method === 'cash' || (channel === 'pos' && payload.payNow !== false && method !== 'udharo' && method !== 'cod')) {
    amountPaid = total;
    paymentStatus = 'paid';
  }

  const orderId = tx(() => {
    let cust = get('SELECT * FROM customers WHERE shop_id = ? AND phone = ?', shopId, phone);
    if (!cust) {
      const cid = insert('customers', {
        shop_id: shopId, name, phone, email: customer.email || '', address, district,
        city: customer.city || '', notes: customer.notes || '', credit_limit: payload.creditLimit || 10000,
        order_count: 0, total_spent: 0, created_at: created
      });
      cust = get('SELECT * FROM customers WHERE id = ?', cid);
    } else {
      update('customers', 'id = ?', [cust.id], {
        name: name || cust.name, address: address || cust.address, district: district || cust.district,
        email: customer.email || cust.email
      });
    }

    const isUdharo = method === 'udharo';
    const dueAmount = isUdharo ? round2(total - amountPaid) : round2(Math.max(0, total - amountPaid));
    if (isUdharo && cust) {
      const bal = khataBalance(cust.id);
      if (bal + dueAmount > (cust.credit_limit || 0) && !opts.overrideCredit) {
        throw Object.assign(new Error(`Credit limit exceeded for ${cust.name}: current udharo Rs ${bal}, limit Rs ${cust.credit_limit}`), { status: 400 });
      }
    }

    const oid = insert('orders', {
      shop_id: shopId, order_number: orderNumber, customer_id: cust.id, channel, status,
      payment_method: method, payment_status: paymentStatus,
      subtotal: q.subtotal, discount: q.discount, coupon_code: q.couponRow ? q.couponRow.code : '',
      shipping_charge: q.shipping, tax: q.tax, total,
      advance_required: method === 'cod' ? advanceRequired : 0,
      advance_paid: 0, amount_paid: amountPaid, due_amount: dueAmount,
      currency: shop.currency, lang: payload.lang || shop.default_lang || 'en',
      cod_risk_score: risk.score, cod_risk_level: risk.level,
      cod_verified: (method !== 'cod' || risk.level === 'low' || status !== 'awaiting_verification') ? 1 : 0,
      confirm_token: token(12),
      shipping_name: name, shipping_phone: phone, shipping_address: address, shipping_district: district,
      tracking_status: status === 'delivered' ? 'Delivered' : '',
      affiliate_id: affiliate ? affiliate.id : null,
      notes: payload.notes || '', source_ref: payload.sourceRef || '',
      bs_iso: bs.iso, bs_label: bs.label,
      invoice_number: `INV-${bs.year}-${seq}`, created_at: created, updated_at: created
    });

    for (const it of q.resolved) {
      insert('order_items', { order_id: oid, product_id: it.product_id, title: it.title, variant: it.variant || '', price: it.price, qty: it.qty, total: it.total, image: it.image || '' });
      run('UPDATE products SET stock = stock - ?, sold_count = sold_count + ? WHERE id = ?', it.qty, it.qty, it.product_id);
    }

    if (q.couponRow) {
      run('UPDATE coupons SET used_count = used_count + 1 WHERE id = ?', q.couponRow.id);
    }

    if (isUdharo && dueAmount > 0) {
      const prevBal = khataBalance(cust.id);
      insert('khata_entries', {
        shop_id: shopId, customer_id: cust.id, order_id: oid, type: 'credit', amount: dueAmount,
        balance_after: round2(prevBal + dueAmount), note: `Udharo on order ${orderNumber}`,
        due_date: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10), created_at: created
      });
    }

    const addTotalSpent = (paymentStatus === 'paid' || status === 'delivered') ? total : 0;
    run('UPDATE customers SET order_count = order_count + 1, total_spent = total_spent + ? WHERE id = ?', addTotalSpent, cust.id);

    if (amountPaid > 0) {
      insert('payments', {
        shop_id: shopId, order_id: oid, method, txn_uuid: 'TXN-' + token(8), amount: amountPaid,
        purpose: amountPaid < total ? 'advance' : 'order', status: 'success', mode: payload.mode || 'sandbox',
        gateway_ref: payload.gatewayRef || '', verified_at: created, created_at: created
      });
    }

    return oid;
  });

  const order = get('SELECT * FROM orders WHERE id = ?', orderId);
  if (method !== 'cod') {
    notify(shopId, 'order', `New order ${orderNumber} (Rs ${total})`, `${name} ordered via ${channel} • ${method.toUpperCase()}`, '#orders');
  } else {
    notify(shopId, 'order', `New COD order ${orderNumber} • risk ${risk.score}`, `${name} (${risk.level}) — advance required Rs ${advanceRequired}`, '#cod-shield');
  }
  dispatchWebhook(shopId, 'order.created', serializeOrder(order));
  return serializeOrder(get('SELECT * FROM orders WHERE id = ?', orderId));
}

function markOrderPaid(shopId, orderId, method, gatewayRef, amount, purpose = 'order', raw = {}, mode = 'sandbox') {
  return tx(() => {
    const order = get('SELECT * FROM orders WHERE id = ? AND shop_id = ?', orderId, shopId);
    if (!order) throw Object.assign(new Error('Order not found'), { status: 404 });
    const paidAmt = round2(Number(amount));
    insert('payments', {
      shop_id: shopId, order_id: orderId, method, txn_uuid: token(12), gateway_ref: String(gatewayRef || ''),
      amount: paidAmt, purpose, status: 'success', mode, raw_json: JSON.stringify(raw || {}),
      verified_at: now(), created_at: now()
    });

    const newPaid = round2(Math.min(order.total, order.amount_paid + paidAmt));
    let paymentStatus = order.payment_status;
    if (newPaid >= order.total || purpose === 'order') {
      paymentStatus = 'paid';
      const settled = order.total;
      paymentStatus = 'paid';
      update('orders', 'id = ?', [orderId], {
        payment_status: 'paid', amount_paid: settled, due_amount: 0,
        advance_paid: method === 'cod' ? Math.max(order.advance_paid, order.advance_paid) : order.advance_paid,
        updated_at: now()
      });
    } else {
      update('orders', 'id = ?', [orderId], {
        payment_status: 'partial_advance', amount_paid: newPaid, advance_paid: round2(order.advance_paid + paidAmt),
        due_amount: round2(order.total - newPaid), updated_at: now()
      });
      // Partial advance paid => trust signal, release COD verification hold
      if (order.status === 'awaiting_verification') {
        update('orders', 'id = ?', [orderId], { status: 'pending', cod_verified: 1, updated_at: now() });
      }
    }

    // If customer pays off udharo khata online, record khata payment too
    if (order.payment_method === 'udharo' && order.customer_id) {
      const bal = khataBalance(order.customer_id);
      const reduce = Math.min(bal, paidAmt);
      if (reduce > 0) {
        insert('khata_entries', { shop_id: shopId, customer_id: order.customer_id, order_id: orderId, type: 'payment', amount: reduce, balance_after: round2(bal - reduce), note: `Online payment (${method}) for ${order.order_number}`, created_at: now() });
      }
    }

    if (method === 'cod' || purpose === 'advance') {
      run("INSERT INTO risk_events (phone_hash, shop_id, order_id, kind, created_at) VALUES (?,?,?,?,?)",
        phoneHash(order.shipping_phone), shopId, orderId, 'advanced_paid', now());
    }

    notify(shopId, 'payment', `Payment received on ${order.order_number}`, `Rs ${paidAmt} via ${method.toUpperCase()} (${purpose})`, '#orders');
    const updated = get('SELECT * FROM orders WHERE id = ?', orderId);
    dispatchWebhook(shopId, 'payment.succeeded', { order: serializeOrder(updated), amount: paidAmt, method, purpose });
    return updated;
  });
}

function changeOrderStatus(shopId, orderId, nextStatus, extra = {}) {
  if (!ORDER_STATUSES.includes(nextStatus)) throw Object.assign(new Error('Invalid order status'), { status: 400 });
  const order = get('SELECT * FROM orders WHERE id = ? AND shop_id = ?', orderId, shopId);
  if (!order) throw Object.assign(new Error('Order not found'), { status: 404 });
  const prev = order.status;
  if (prev === nextStatus && !extra.force) return serializeOrder(order);

  const patch = { status: nextStatus, updated_at: now() };

  if ((nextStatus === 'cancelled' || nextStatus === 'returned') && !order.stock_released && prev !== 'delivered') {
    for (const it of all('SELECT * FROM order_items WHERE order_id = ?', orderId)) {
      if (it.product_id) run('UPDATE products SET stock = stock + ?, sold_count = MAX(0, sold_count - ?) WHERE id = ?', it.qty, it.qty, it.product_id);
    }
    patch.stock_released = 1;
    if (order.payment_status === 'paid') patch.payment_status = 'refund_due';
    if (extra.rto) {
      run('INSERT INTO risk_events (phone_hash, shop_id, order_id, kind, created_at) VALUES (?,?,?,?,?)',
        phoneHash(order.shipping_phone), shopId, orderId, 'rto_refused', now());
    } else if (extra.fake) {
      run('INSERT INTO risk_events (phone_hash, shop_id, order_id, kind, created_at) VALUES (?,?,?,?,?)',
        phoneHash(order.shipping_phone), shopId, orderId, 'cancelled_fake', now());
    }
  }

  if (nextStatus === 'delivered') {
    patch.tracking_status = 'Delivered';
    if (order.payment_method === 'cod' || order.payment_method === 'cash') {
      patch.payment_status = 'paid';
      patch.amount_paid = order.total;
      patch.due_amount = 0;
    }
    run('INSERT INTO risk_events (phone_hash, shop_id, order_id, kind, created_at) VALUES (?,?,?,?,?)',
      phoneHash(order.shipping_phone), shopId, orderId, 'delivered', now());

    // Sathi Reseller commission credit on successful delivery
    if (order.affiliate_id) {
      const existing = get('SELECT * FROM affiliate_conversions WHERE order_id = ?', orderId);
      if (!existing) {
        const aff = get('SELECT * FROM affiliates WHERE id = ?', order.affiliate_id);
        if (aff) {
          const comm = round2(order.subtotal * aff.commission_rate / 100);
          insert('affiliate_conversions', { affiliate_id: aff.id, order_id: orderId, commission: comm, status: 'approved', created_at: now() });
          run('UPDATE affiliates SET balance_earned = balance_earned + ? WHERE id = ?', comm, aff.id);
          notify(shopId, 'affiliate', `Reseller commission Rs ${comm} earned`, `${aff.name} delivered order ${order.order_number}`, '#affiliates');
        }
      } else if (existing.status === 'pending') {
        update('affiliate_conversions', 'id = ?', [existing.id], { status: 'approved' });
      }
    }
  }

  update('orders', 'id = ?', [orderId], patch);
  const updated = get('SELECT * FROM orders WHERE id = ?', orderId);
  dispatchWebhook(shopId, 'order.updated', { previousStatus: prev, order: serializeOrder(updated) });
  return serializeOrder(updated);
}

module.exports = {
  ORDER_STATUSES, PAYMENT_METHODS, quoteTotals, createOrder, markOrderPaid, changeOrderStatus, khataBalance, nextOrderNumber
};
