const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { get, all, run, insert, update, now, DATA_DIR } = require('../db');
const { requireShop } = require('../auth');
const { hmacSha256Base64, hmacSha256, parseJson, round2, notify, token, serializeOrder } = require('../util');
const { markOrderPaid } = require('../order-engine');

function gatewayConfig() {
  return {
    esewa: {
      productCode: process.env.ESEWA_PRODUCT_CODE || 'EPAYTEST',
      secret: process.env.ESEWA_SECRET || '8gBm/:&EnhH.1/q',
      testFormUrl: 'https://rc-epay.esewa.com.np/api/epay/main/v2/form',
      liveFormUrl: 'https://epay.esewa.com.np/api/epay/main/v2/form',
      hasLiveKeys: !!(process.env.ESEWA_PRODUCT_CODE && process.env.ESEWA_SECRET && process.env.ESEWA_PRODUCT_CODE !== 'EPAYTEST')
    },
    khalti: {
      secretKey: process.env.KHALTI_SECRET_KEY || '',
      liveUrl: process.env.KHALTI_ENV === 'live' ? 'https://web.khalti.com/api/v2/epayment/initiate/' : 'https://a.khalti.com/api/v2/epayment/initiate/',
      lookupLiveUrl: process.env.KHALTI_ENV === 'live' ? 'https://web.khalti.com/api/v2/epayment/lookup/' : 'https://a.khalti.com/api/v2/epayment/lookup/',
      hasLiveKeys: !!process.env.KHALTI_SECRET_KEY
    }
  };
}

function useLiveGateway(shop, gwName) {
  const cfg = gatewayConfig()[gwName];
  return shop.payment_mode === 'live' && cfg.hasLiveKeys;
}

function baseUrlOf(req) {
  return process.env.PUBLIC_BASE_URL || `${req.protocol}://${req.get('host')}`;
}

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function pageShell(title, inner) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<link rel="stylesheet" href="/platform.css"><style>body{margin:0;background:#f6f8fb;font-family:Geist,system-ui,sans-serif}</style></head>
<body><div style="max-width:480px;margin:40px auto;padding:0 16px">${inner}</div></body></html>`;
}

function registerPaymentRoutes(app) {
  // ---------------- Public payment initiation ----------------
  app.post('/api/public/pay/initiate', async (req, res) => {
    try {
      const { slug, orderNumber, method, purpose = 'order' } = req.body || {};
      const shop = get('SELECT * FROM shops WHERE slug = ?', String(slug || '').toLowerCase());
      if (!shop) return res.status(404).json({ error: 'Store not found' });
      const order = get('SELECT * FROM orders WHERE shop_id = ? AND order_number = ?', shop.id, String(orderNumber || '').trim());
      if (!order) return res.status(404).json({ error: 'Order not found in this store' });
      if (order.payment_status === 'paid') return res.status(400).json({ error: 'This order is already fully paid.' });

      const baseUrl = baseUrlOf(req);
      let amount = purpose === 'advance' ? Math.min(order.advance_required || 200, order.total - order.amount_paid) : (order.due_amount || order.total - order.amount_paid);
      amount = round2(amount);
      if (amount <= 0) return res.status(400).json({ error: 'No payable balance remaining.' });

      const cfg = gatewayConfig();
      const m = String(method || '').toLowerCase();

      if (m === 'esewa') {
        const live = useLiveGateway(shop, 'esewa');
        const txnUuid = `${shop.slug}-${order.id}-${Date.now()}`;
        insert('payments', {
          shop_id: shop.id, order_id: order.id, method: 'esewa', txn_uuid: txnUuid, amount,
          purpose, status: 'pending', mode: live ? 'live' : 'sandbox', created_at: now()
        });
        return res.json({ ok: true, method: 'esewa', mode: live ? 'live' : 'sandbox', redirectUrl: `/pay/redirect/${txnUuid}` });
      }

      if (m === 'khalti') {
        const live = useLiveGateway(shop, 'khalti');
        const internalTxn = token(12);
        const pidx = live ? null : 'SBX' + token(10).toUpperCase();
        const payId = insert('payments', {
          shop_id: shop.id, order_id: order.id, method: 'khalti', txn_uuid: internalTxn, pidx, amount,
          purpose, status: 'pending', mode: live ? 'live' : 'sandbox', created_at: now()
        });
        if (live) {
          try {
            const r = await fetch(cfg.khalti.liveUrl, {
              method: 'POST',
              headers: { Authorization: `Key ${cfg.khalti.secretKey}`, 'Content-Type': 'application/json' },
              body: JSON.stringify({
                return_url: `${baseUrl}/api/public/pay/khalti/callback`,
                website_url: baseUrl,
                amount: Math.round(amount * 100),
                purchase_order_id: `${order.order_number}-${Date.now()}`,
                purchase_order_name: `Order ${order.order_number} (${shop.name})`,
                customer_info: { name: order.shipping_name, email: shop.contact_email || 'customer@shop.com', phone: order.shipping_phone }
              })
            });
            const data = await r.json();
            if (!r.ok || !data.payment_url || !data.pidx) {
              update('payments', 'id = ?', [payId], { status: 'failed', raw_json: JSON.stringify(data) });
              return res.status(502).json({ error: data.detail || data.message || 'Khalti initiation failed — check merchant keys.' });
            }
            update('payments', 'id = ?', [payId], { pidx: data.pidx, gateway_ref: String(data.pidx) });
            return res.json({ ok: true, method: 'khalti', mode: 'live', redirectUrl: data.payment_url });
          } catch (err) {
            return res.status(502).json({ error: 'Khalti network error: ' + err.message });
          }
        }
        return res.json({ ok: true, method: 'khalti', mode: 'sandbox', redirectUrl: `/sandbox/khalti?txn=${internalTxn}` });
      }

      res.status(400).json({ error: 'Use manual QR submit for COD / QR payments.' });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // Auto-submit eSewa v2 form page (works identically for sandbox simulator and live eSewa URL)
  app.get('/pay/redirect/:txnUuid', (req, res) => {
    const p = get('SELECT * FROM payments WHERE txn_uuid = ?', req.params.txnUuid);
    if (!p || p.method !== 'esewa') return res.status(404).send(pageShell('Payment not found', '<div class="card"><h2>Payment session not found</h2></div>'));
    const cfg = gatewayConfig();
    const shop = get('SELECT * FROM shops WHERE id = ?', p.shop_id);
    const baseUrl = baseUrlOf(req);
    const live = p.mode === 'live';
    const action = live ? (liveFormTarget(cfg)) : `${baseUrl}/sandbox/esewa`;
    const signMsg = `total_amount=${p.amount},transaction_uuid=${p.txn_uuid},product_code=${cfg.esewa.productCode}`;
    const signature = hmacSha256Base64(cfg.esewa.secret, signMsg);
    const fields = {
      amount: String(p.amount), tax_amount: '0', total_amount: String(p.amount),
      transaction_uuid: p.txn_uuid, product_code: cfg.esewa.productCode,
      product_service_charge: '0', product_delivery_charge: '0',
      success_url: `${baseUrl}/api/public/pay/esewa/callback`,
      failure_url: `${baseUrl}/api/public/pay/esewa/failure`,
      signed_field_names: 'total_amount,transaction_uuid,product_code',
      signature
    };
    const inputs = Object.entries(fields).map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`).join('');
    res.send(pageShell('Redirecting to eSewa…', `<div class="card" style="text-align:center;padding:36px">
      <div style="width:64px;height:64px;border-radius:16px;background:#60bb46;color:#fff;font-weight:800;font-size:24px;display:flex;align-items:center;justify-content:center;margin:0 auto 16px">e</div>
      <h2 style="margin:0 0 8px">Connecting to eSewa ${live ? '' : '(Sandbox Simulator)'}</h2>
      <p style="color:#64748b">Amount: <b>Rs ${p.amount}</b> — securely signing request with HMAC-SHA256…</p>
      <form id="esewaForm" method="POST" action="${esc(action)}" style="margin-top:20px">${inputs}
      <button type="submit" style="background:#60bb46;color:#fff;border:0;padding:12px 26px;border-radius:10px;font-weight:700;font-size:15px;cursor:pointer">Continue to eSewa →</button></form>
    </div><script>setTimeout(function(){document.getElementById('esewaForm').submit()},700)</script>`));
  });
  function liveFormTarget(cfg) { return cfg.esewa.liveFormUrl; }

  // ---------------- eSewa sandbox simulator + real verification callback ----------------
  app.post('/sandbox/esewa', (req, res) => {
    const f = req.body || {};
    if (!f.transaction_uuid || !f.signature) return res.status(400).send(pageShell('Invalid eSewa request', '<div class="card"><p>Missing transaction_uuid or signature.</p></div>'));
    const html = pageShell('eSewa Pay (Sandbox)', `<div class="card" style="overflow:hidden;padding:0">
      <div style="background:#60bb46;color:#fff;padding:20px 24px"><b style="font-size:20px">eSewa</b> <span style="float:right;background:rgba(0,0,0,.15);padding:3px 10px;border-radius:20px;font-size:12px">TEST MODE</span></div>
      <div style="padding:24px">
        <p style="margin:0;color:#64748b;font-size:13px">Payment request from store</p>
        <h2 style="margin:6px 0 20px;font-size:34px">Rs ${esc(f.total_amount)}</h2>
        <form method="POST" action="/sandbox/esewa/complete">
          <input type="hidden" name="fields" value="${esc(JSON.stringify(f))}">
          <label style="display:block;font-size:13px;font-weight:600;margin-bottom:6px">eSewa ID (mobile number)</label>
          <input name="mobile" value="9800000000" required style="width:100%;box-sizing:border-box;padding:12px;border:1px solid #cbd5e1;border-radius:8px;margin-bottom:14px">
          <label style="display:block;font-size:13px;font-weight:600;margin-bottom:6px">MPIN / Password <span style="color:#16a34a;font-weight:400">(sandbox hint: any input works)</span></label>
          <input type="password" name="mpin" value="123456" required style="width:100%;box-sizing:border-box;padding:12px;border:1px solid #cbd5e1;border-radius:8px;margin-bottom:20px">
          <div style="display:flex;gap:10px">
            <button name="decision" value="pay" style="flex:1;background:#60bb46;color:#fff;border:0;padding:13px;border-radius:8px;font-weight:700;cursor:pointer">Pay Rs ${esc(f.total_amount)}</button>
            <button name="decision" value="cancel" style="background:#f1f5f9;color:#475569;border:0;padding:13px 18px;border-radius:8px;font-weight:600;cursor:pointer">Cancel</button>
          </div>
        </form>
        <p style="font-size:12px;color:#64748b;margin:16px 0 0">Response will be cryptographically signed with the eSewa test secret and sent to our real callback verifier.</p>
      </div></div>`);
    res.send(html);
  });
  app.get('/sandbox/esewa', (req, res) => {
    // Support GET for convenience
    res.status(405).send('Use POST');
  });

  app.post('/sandbox/esewa/complete', (req, res) => {
    const cfg = gatewayConfig();
    let f = {};
    try { f = JSON.parse(String(req.body.fields || '{}')); } catch {}
    if (req.body.decision !== 'pay') {
      return res.redirect(`${f.failure_url || '/'}?data=${encodeURIComponent(Buffer.from(JSON.stringify({ transaction_uuid: f.transaction_uuid, status: 'CANCELED' })).toString('base64'))}`);
    }
    const txnCode = '0000' + String(Math.floor(Math.random() * 999999));
    const ta = String(f.total_amount || '0');
    const status = 'COMPLETE';
    const respMsg = `transaction_code=${txnCode},status=${status},total_amount=${ta},transaction_uuid=${f.transaction_uuid},product_code=${f.product_code}`;
    const resp = {
      transaction_code: txnCode, status, total_amount: ta,
      transaction_uuid: f.transaction_uuid, product_code: f.product_code,
      signature: hmacSha256Base64(cfg.esewa.secret, respMsg)
    };
    const b64 = Buffer.from(JSON.stringify(resp)).toString('base64');
    res.redirect(`${f.success_url || '/api/public/pay/esewa/callback'}?data=${encodeURIComponent(b64)}`);
  });

  app.get('/api/public/pay/esewa/callback', (req, res) => {
    try {
      const raw = Buffer.from(String(req.query.data || ''), 'base64').toString('utf8');
      const data = JSON.parse(raw);
      const cfg = gatewayConfig();
      const p = get('SELECT * FROM payments WHERE txn_uuid = ?', data.transaction_uuid);
      if (!p) return res.redirect('/payment/result?status=failed&reason=Transaction+not+found');

      const verifyMsg = `transaction_code=${data.transaction_code},status=${data.status},total_amount=${data.total_amount},transaction_uuid=${data.transaction_uuid},product_code=${data.product_code}`;
      const expectedSig = hmacSha256Base64(cfg.esewa.secret, verifyMsg);
      const sigOk = expectedSig === data.signature;
      const amtOk = Math.abs(Number(String(data.total_amount).replace(/,/g, '')) - Number(p.amount)) < 0.01;
      const statusOk = data.status === 'COMPLETE';

      if (!sigOk || !amtOk || !statusOk) {
        update('payments', 'id = ?', [p.id], { status: 'signature_failed', raw_json: JSON.stringify({ data, sigOk, amtOk, statusOk }) });
        return res.redirect(`/payment/result?status=failed&reason=${encodeURIComponent(!sigOk ? 'Invalid HMAC signature' : !amtOk ? 'Amount mismatch' : 'Payment status not COMPLETE')}`);
      }
      if (p.status === 'success') return res.redirect(`/payment/result?status=success&order=${encodeURIComponent(orderNoOf(p))}`);
      update('payments', 'id = ?', [p.id], { status: 'verified', gateway_ref: String(data.transaction_code) });
      markOrderPaid(p.shop_id, p.order_id, 'esewa', data.transaction_code, p.amount, p.purpose, data, p.mode);
      res.redirect(`/payment/result?status=success&order=${encodeURIComponent(orderNoOf(p))}&method=eSewa&amount=${p.amount}`);
    } catch (e) {
      res.redirect(`/payment/result?status=failed&reason=${encodeURIComponent('Callback error: ' + e.message)}`);
    }
  });
  app.get('/api/public/pay/esewa/failure', (req, res) => {
    res.redirect('/payment/result?status=failed&reason=Payment+was+cancelled+or+failed+at+eSewa');
  });

  // ---------------- Khalti sandbox + real lookup verification ----------------
  app.get('/sandbox/khalti', (req, res) => {
    const p = get("SELECT * FROM payments WHERE txn_uuid = ? AND method = 'khalti'", req.query.txn);
    if (!p) return res.status(404).send(pageShell('Session missing', '<div class="card">Khalti session not found.</div>'));
    res.send(pageShell('Khalti Payment (Sandbox)', `<div class="card" style="overflow:hidden;padding:0">
      <div style="background:#5c2d91;color:#fff;padding:20px 24px"><b style="font-size:20px">Khalti</b> <span style="float:right;background:rgba(255,255,255,.2);padding:3px 10px;border-radius:20px;font-size:12px">TEST</span></div>
      <div style="padding:24px">
        <p style="margin:0;color:#64748b;font-size:13px">Mobile Wallet Payment</p>
        <h2 style="margin:6px 0 20px;font-size:34px">Rs ${p.amount}</h2>
        <form method="POST" action="/sandbox/khalti/complete">
          <input type="hidden" name="txn" value="${esc(p.txn_uuid)}">
          <label style="display:block;font-size:13px;font-weight:600;margin-bottom:6px">Khalti Mobile Number</label>
          <input name="mobile" value="9800000000" required style="width:100%;box-sizing:border-box;padding:12px;border:1px solid #cbd5e1;border-radius:8px;margin-bottom:14px">
          <label style="display:block;font-size:13px;font-weight:600;margin-bottom:6px">Khalti PIN</label>
          <input type="password" name="pin" value="1111" required style="width:100%;box-sizing:border-box;padding:12px;border:1px solid #cbd5e1;border-radius:8px;margin-bottom:20px">
          <div style="display:flex;gap:10px">
            <button name="decision" value="pay" style="flex:1;background:#5c2d91;color:#fff;border:0;padding:13px;border-radius:8px;font-weight:700;cursor:pointer">Confirm & Pay</button>
            <button name="decision" value="cancel" style="background:#f1f5f9;color:#475569;border:0;padding:13px 18px;border-radius:8px;font-weight:600;cursor:pointer">Cancel</button>
          </div>
        </form>
      </div></div>`));
  });

  app.post('/sandbox/khalti/complete', (req, res) => {
    const p = get("SELECT * FROM payments WHERE txn_uuid = ? AND method = 'khalti'", req.body.txn);
    if (!p) return res.status(404).send('Payment session not found');
    if (req.body.decision !== 'pay') {
      return res.redirect(`/api/public/pay/khalti/callback?pidx=${encodeURIComponent(p.pidx)}&status=User%20cancelled&txn=${p.txn_uuid}`);
    }
    const transactionId = 'SBXTXN' + Date.now();
    const status = 'Completed';
    const totalPaisa = Math.round(p.amount * 100);
    const secret = gatewayConfig().khalti.secretKey || 'sandbox-khalti-secret';
    const sig = hmacSha256(secret, `${p.pidx}|${status}|${totalPaisa}|${transactionId}`);
    const qs = new URLSearchParams({ pidx: p.pidx, status, transaction_id: transactionId, total_amount: String(totalPaisa), purchase_order_id: `PO-${p.id}`, txn: p.txn_uuid, sig });
    res.redirect('/api/public/pay/khalti/callback?' + qs.toString());
  });

  app.get('/api/public/pay/khalti/callback', async (req, res) => {
    try {
      const p = get('SELECT * FROM payments WHERE txn_uuid = ? OR pidx = ?', String(req.query.txn || ''), String(req.query.pidx || ''));
      if (!p) return res.redirect('/payment/result?status=failed&reason=Khalti+payment+record+not+found');
      if (p.status === 'success') return res.redirect(`/payment/result?status=success&order=${encodeURIComponent(orderNoOf(p))}`);

      let verified = false, gatewayRef = String(req.query.transaction_id || '');
      if (p.mode === 'live') {
        const cfg = gatewayConfig();
        const lr = await fetch(cfg.khalti.lookupLiveUrl, {
          method: 'POST',
          headers: { Authorization: `Key ${cfg.khalti.secretKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ pidx: req.query.pidx || p.pidx })
        });
        const ld = await lr.json();
        verified = ld.status === 'Completed' && Number(ld.total_amount) === Math.round(p.amount * 100);
        gatewayRef = String(ld.transaction_id || gatewayRef || '');
      } else {
        const secret = gatewayConfig().khalti.secretKey || 'sandbox-khalti-secret';
        const totalPaisa = Math.round(p.amount * 100);
        const expectedSig = hmacSha256(secret, `${p.pidx}|${req.query.status}|${totalPaisa}|${req.query.transaction_id}`);
        verified = req.query.status === 'Completed' && req.query.sig === expectedSig && Number(req.query.total_amount) === totalPaisa;
      }

      if (!verified) {
        update('payments', 'id = ?', [p.id], { status: 'failed' });
        return res.redirect(`/payment/result?status=failed&reason=${encodeURIComponent('Khalti verification not completed (' + (req.query.status || 'failed') + ')')}`);
      }
      markOrderPaid(p.shop_id, p.order_id, 'khalti', gatewayRef, p.amount, p.purpose, { pidx: p.pidx, transaction_id: gatewayRef }, p.mode);
      res.redirect(`/payment/result?status=success&order=${encodeURIComponent(orderNoOf(p))}&method=Khalti&amount=${p.amount}`);
    } catch (e) {
      res.redirect(`/payment/result?status=failed&reason=${encodeURIComponent('Khalti callback error: ' + e.message)}`);
    }
  });

  // Manual QR / FonePay QR screenshot submission
  app.post('/api/public/pay/manual-submit', (req, res) => {
    try {
      const { slug, orderNumber, method = 'qr', ref = '', proofBase64 = '', purpose = 'order' } = req.body || {};
      const shop = get('SELECT * FROM shops WHERE slug = ?', String(slug || '').toLowerCase());
      if (!shop) return res.status(404).json({ error: 'Store not found' });
      const order = get('SELECT * FROM orders WHERE shop_id = ? AND order_number = ?', shop.id, orderNumber);
      if (!order) return res.status(404).json({ error: 'Order not found' });
      let proofUrl = '';
      if (proofBase64 && String(proofBase64).length < 9 * 1024 * 1024) {
        const b64 = String(proofBase64).replace(/^data:[^;]+;base64,/, '');
        const fname = `qr-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.jpg`;
        fs.writeFileSync(path.join(DATA_DIR, 'uploads', fname), Buffer.from(b64, 'base64'));
        proofUrl = `/uploads/${fname}`;
      }
      const amt = purpose === 'advance' ? Math.min(order.advance_required || 200, order.total - order.amount_paid) : (order.due_amount || order.total - order.amount_paid);
      insert('payments', {
        shop_id: shop.id, order_id: order.id, method, txn_uuid: token(10), gateway_ref: String(ref || '') + (proofUrl ? ' | proof: ' + proofUrl : ''),
        amount: amt, purpose, status: 'pending_verification', mode: 'manual', raw_json: JSON.stringify({ proofUrl, ref }), created_at: now()
      });
      notify(shop.id, 'payment', `Manual ${method.toUpperCase()} payment to verify (Rs ${amt})`, `Order ${order.order_number} • Ref: ${ref || '-'}`, '#payments');
      res.json({ ok: true, message: `Payment details submitted! ${shop.name} will verify and confirm your order shortly.` });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // Public order status (for polling / payment result lookup)
  app.get('/api/public/order-status', (req, res) => {
    const shop = get('SELECT id FROM shops WHERE slug = ?', String(req.query.slug || '').toLowerCase());
    if (!shop) return res.status(404).json({ error: 'Store not found' });
    const o = get('SELECT * FROM orders WHERE shop_id = ? AND order_number = ?', shop.id, String(req.query.order || ''));
    if (!o) return res.status(404).json({ error: 'Order not found' });
    res.json({
      order: {
        order_number: o.order_number, status: o.status, payment_status: o.payment_status, total: o.total,
        amount_paid: o.amount_paid, due_amount: o.due_amount, advance_required: o.advance_required,
        payment_method: o.payment_method, tracking_id: o.tracking_id, courier: o.courier
      }
    });
  });

  // Merchant manual payment review
  app.get('/api/payments', requireShop(), (req, res) => {
    const rows = all(`SELECT p.*, o.order_number, o.shipping_name FROM payments p LEFT JOIN orders o ON o.id = p.order_id WHERE p.shop_id = ? ORDER BY p.id DESC LIMIT 150`, req.shop.id);
    res.json({ payments: rows, gatewayConfig: gatewayConfig() });
  });
  app.post('/api/payments/:id/approve', requireShop(), (req, res) => {
    const p = get('SELECT * FROM payments WHERE id = ? AND shop_id = ?', req.params.id, req.shop.id);
    if (!p) return res.status(404).json({ error: 'Payment not found' });
    if (p.status === 'success') return res.json({ ok: true });
    update('payments', 'id = ?', [p.id], { status: 'success' });
    if (p.order_id) {
      const updated = markOrderPaid(p.shop_id, p.order_id, p.method, p.gateway_ref || 'Manual QR verified', p.amount, p.purpose, parseJson(p.raw_json, {}), 'manual');
      return res.json({ ok: true, order: serializeOrder(updated) });
    }
    res.json({ ok: true });
  });
  app.post('/api/payments/:id/reject', requireShop(), (req, res) => {
    update('payments', 'id = ? AND shop_id = ?', [req.params.id, req.shop.id], { status: 'rejected' });
    res.json({ ok: true });
  });

  function orderNoOf(p) {
    const o = get('SELECT order_number FROM orders WHERE id = ?', p.order_id);
    return o ? o.order_number : '';
  }
}

module.exports = { registerPaymentRoutes, gatewayConfig, useLiveGateway };
