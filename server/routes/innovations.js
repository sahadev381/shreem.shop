const crypto = require('crypto');
const { get, all, run, insert, update, now } = require('../db');
const { requireShop } = require('../auth');
const { computeCodRisk } = require('../risk');
const { phoneHash, normalizePhone, FESTIVALS, toBS } = require('../lib/nepali');
const {
  parseCopilot,
  executeCopilotActions,
  generateProductCopy,
  analyzeSocialMessage,
  createHold,
  generateMorningBriefing,
  suggestFestivalCampaign,
  callExternalLlm,
} = require('../ai');
const { createOrder } = require('../order-engine');
const { round2, token, parseJson, notify, serializeOrder } = require('../util');

function ingestSocialMessage(shopId, { platform = 'messenger', senderName = 'Guest User', senderHandle = '', message = '' }) {
  const result = analyzeSocialMessage(shopId, message, platform);
  const id = insert('inbox_messages', {
    shop_id: shopId,
    platform,
    external_id: token(6),
    sender_name: senderName || 'Customer',
    sender_handle: senderHandle || senderName || '',
    message,
    intent: result.intent,
    matched_product_id: result.product ? result.product.id : null,
    ai_reply: result.reply,
    status: 'new',
    hold_token: result.hold ? result.hold.token : '',
    created_at: now(),
  });
  if (result.intent === 'order_intent') {
    notify(shopId, 'inbox', `New ${platform} order intent`, `${senderName}: "${String(message).slice(0, 70)}"`, '#inbox');
  }
  return get('SELECT * FROM inbox_messages WHERE id = ?', id);
}

function registerInnovationRoutes(app) {
  // Built-in public webhook echo receiver so merchants can test HMAC webhooks locally
  app.post('/api/dev/webhook-echo', (req, res) => {
    res.json({
      ok: true,
      receivedEvent: req.headers['x-shop-event'] || 'unknown',
      signatureVerifiedHint: req.headers['x-shop-signature'] || null,
      receivedAt: now(),
    });
  });

  // Create one-tap checkout link / cart hold (merchant tool)
  app.post('/api/holds/create', requireShop(), (req, res) => {
    const b = req.body || {};
    const items = Array.isArray(b.items) && b.items.length ? b.items : [];
    if (!items.length) return res.status(400).json({ error: 'Select at least one product' });
    const hold = createHold(
      req.shop.id,
      items.map((i) => ({ productId: i.productId || i.id, qty: i.qty || 1, variant: i.variant || '' })),
      {
        customerName: b.customerName || '',
        customerPhone: b.customerPhone || '',
        note: b.note || 'One-tap checkout link',
        source: b.source || 'link',
        ttlHours: Number(b.ttlHours || 72),
      },
    );
    const baseUrl = process.env.PUBLIC_BASE_URL || `http://${req.get('host')}`;
    res.json({ ok: true, token: hold.token, url: `${baseUrl}/cart/hold/${hold.token}`, path: `/cart/hold/${hold.token}` });
  });

  // ================= 1. COD RISK SHIELD =================
  app.get('/api/cod-shield', requireShop(), (req, res) => {
    const shopId = req.shop.id;
    const held = all(
      "SELECT * FROM orders WHERE shop_id = ? AND (status = 'awaiting_verification' OR (payment_method = 'cod' AND cod_risk_score >= 40 AND status IN ('pending','confirmed'))) ORDER BY cod_risk_score DESC, id DESC",
      shopId,
    ).map((o) => {
      const so = serializeOrder(o);
      const baseUrl = `${process.env.PUBLIC_BASE_URL || 'http://localhost:' + (process.env.PORT || 3000)}`;
      const confirmUrl = `${baseUrl}/confirm/${o.confirm_token}`;
      const msg = `Namaste ${o.shipping_name}! ${req.shop.name} bata tapaiko order *${o.order_number}* (Rs ${o.total}) dispatch ko lagi confirm garnu paryo. Yo link ma Confirm thichnuhos: ${confirmUrl}`;
      return {
        ...so,
        confirmUrl,
        whatsappUrl: `https://wa.me/${normalizePhone(o.shipping_phone).replace(/^0/, '977')}?text=${encodeURIComponent(msg)}`,
      };
    });
    const allCod = get(
      "SELECT COUNT(*) AS c, COALESCE(AVG(cod_risk_score),0) AS avgRisk FROM orders WHERE shop_id = ? AND payment_method = 'cod'",
      shopId,
    );
    const advanceSum = get(
      "SELECT COALESCE(SUM(amount),0) AS s FROM payments WHERE shop_id = ? AND purpose = 'advance' AND status = 'success'",
      shopId,
    ).s;
    const rtoCount = all("SELECT DISTINCT order_id FROM risk_events WHERE shop_id = ? AND kind = 'rto_refused'", shopId).length;
    const deliveredCod = get(
      "SELECT COUNT(*) AS c FROM orders WHERE shop_id = ? AND payment_method = 'cod' AND status = 'delivered'",
      shopId,
    ).c;
    const riskyCustomers = all('SELECT * FROM customers WHERE shop_id = ?', shopId)
      .map((c) => ({ ...c, risk: computeCodRisk(shopId, c.phone, c.address, 0) }))
      .filter((c) => c.risk.score >= 25)
      .sort((a, b) => b.risk.score - a.risk.score)
      .slice(0, 10);

    res.json({
      held,
      riskyCustomers,
      stats: {
        totalCod: allCod.c,
        avgRisk: Math.round(allCod.avgRisk),
        heldCount: held.length,
        advanceCollected: advanceSum,
        rtoReports: rtoCount,
        deliveredCod,
        shieldSettings: {
          cod_advance: req.shop.cod_advance,
          cod_verify_required: req.shop.cod_verify_required,
          cod_auto_hold: req.shop.cod_auto_hold,
          cod_risk_block: req.shop.cod_risk_block,
        },
      },
    });
  });

  app.post('/api/cod-shield/check-phone', requireShop(), (req, res) => {
    const { phone, address, total } = req.body || {};
    res.json({ risk: computeCodRisk(req.shop.id, phone, address || '', Number(total || 0)) });
  });

  app.post('/api/cod-shield/bulk-release', requireShop(), (req, res) => {
    const ids =
      (req.body && req.body.orderIds) ||
      all("SELECT id FROM orders WHERE shop_id = ? AND status = 'awaiting_verification'", req.shop.id).map((r) => r.id);
    let released = 0;
    for (const id of ids) {
      const o = get('SELECT * FROM orders WHERE id = ? AND shop_id = ?', id, req.shop.id);
      if (o && o.status === 'awaiting_verification') {
        run("UPDATE orders SET status = 'pending', cod_verified = 1, updated_at = ? WHERE id = ?", now(), o.id);
        released++;
      }
    }
    res.json({ ok: true, released });
  });

  // ================= 3. UNIFIED DM INBOX + LIVE COMMERCE =================
  app.get('/api/inbox', requireShop(), (req, res) => {
    let sql = 'SELECT * FROM inbox_messages WHERE shop_id = ?';
    const params = [req.shop.id];
    if (req.query.platform && req.query.platform !== 'all') {
      sql += ' AND platform = ?';
      params.push(req.query.platform);
    }
    if (req.query.status && req.query.status !== 'all') {
      sql += ' AND status = ?';
      params.push(req.query.status);
    }
    sql += ' ORDER BY id DESC LIMIT 100';
    const messages = all(sql, ...params).map((m) => ({
      ...m,
      product: m.matched_product_id
        ? get('SELECT id, title, price, stock, wholesale_price FROM products WHERE id = ?', m.matched_product_id)
        : null,
    }));
    const counts = {};
    for (const row of all(
      "SELECT platform, SUM(CASE WHEN status = 'new' THEN 1 ELSE 0 END) AS unread, COUNT(*) AS total FROM inbox_messages WHERE shop_id = ? GROUP BY platform",
      req.shop.id,
    )) {
      counts[row.platform] = { unread: row.unread, total: row.total };
    }
    res.json({ messages, counts });
  });

  app.post('/api/inbox/ingest', requireShop(), (req, res) => {
    const b = req.body || {};
    const row = ingestSocialMessage(req.shop.id, {
      platform: b.platform || 'messenger',
      senderName: b.senderName || 'Test Customer',
      senderHandle: b.senderHandle || '',
      message: b.message || '',
    });
    res.json({ message: row });
  });

  app.post('/api/inbox/:id/reply', requireShop(), (req, res) => {
    const m = get('SELECT * FROM inbox_messages WHERE id = ? AND shop_id = ?', req.params.id, req.shop.id);
    if (!m) return res.status(404).json({ error: 'Message not found' });
    const reply = String((req.body && req.body.reply) || m.ai_reply || '').trim();
    if (!reply) return res.status(400).json({ error: 'Reply text cannot be empty' });
    update('inbox_messages', 'id = ?', [m.id], { ai_reply: reply, status: 'replied' });
    // Persist outgoing reply in outbox (and open WhatsApp deep link client-side for real delivery)
    insert('outbox_emails', {
      to_email: m.sender_handle || m.sender_name,
      subject: `[${m.platform}] Reply to ${m.sender_name}`,
      body: reply,
      kind: 'social_reply',
      created_at: now(),
    });
    res.json({ ok: true, message: get('SELECT * FROM inbox_messages WHERE id = ?', m.id) });
  });

  app.post('/api/inbox/:id/convert', requireShop(), (req, res) => {
    const m = get('SELECT * FROM inbox_messages WHERE id = ? AND shop_id = ?', req.params.id, req.shop.id);
    if (!m) return res.status(404).json({ error: 'Message not found' });
    const b = req.body || {};
    let items = [];
    if (m.hold_token) {
      const hold = get('SELECT * FROM carts_holds WHERE token = ?', m.hold_token);
      if (hold) items = parseJson(hold.items_json, []);
    }
    if (!items.length && m.matched_product_id) items = [{ productId: m.matched_product_id, qty: 1 }];
    if (!items.length)
      return res
        .status(400)
        .json({ error: 'No matched product in this conversation — pick a product on an order manually or re-send a product inquiry.' });
    try {
      const order = createOrder(req.shop.id, {
        items,
        customer: {
          name: b.customerName || m.sender_name,
          phone: b.customerPhone || '',
          address: b.address || '',
          district: b.district || 'Kathmandu',
        },
        paymentMethod: b.paymentMethod || 'cod',
        channel: 'dm',
        notes: `Converted from ${m.platform} message #${m.id}`,
      });
      if (m.hold_token) run('UPDATE carts_holds SET used = 1 WHERE token = ?', m.hold_token);
      update('inbox_messages', 'id = ?', [m.id], { order_id: order.id, status: 'converted' });
      res.json({ ok: true, order });
    } catch (e) {
      res.status(e.status || 500).json({ error: e.message });
    }
  });

  // External social webhook (connect Meta/WhatsApp/TikTok bridge)
  app.post('/api/webhooks/social/:shopSlug', (req, res) => {
    const shop = get('SELECT * FROM shops WHERE slug = ?', req.params.shopSlug.toLowerCase());
    if (!shop) return res.status(404).json({ error: 'Shop not found' });
    const secret = process.env.SOCIAL_WEBHOOK_SECRET;
    if (secret) {
      const sig = req.headers['x-shop-signature'] || '';
      const expected =
        'sha256=' +
        crypto
          .createHmac('sha256', secret)
          .update(JSON.stringify(req.body || {}))
          .digest('hex');
      if (sig !== expected) return res.status(401).json({ error: 'Invalid signature' });
    }
    const b = req.body || {};
    const row = ingestSocialMessage(shop.id, {
      platform: b.platform || 'whatsapp',
      senderName: b.senderName || 'Webhook Sender',
      senderHandle: b.senderHandle || '',
      message: b.message || '',
    });
    res.json({ ok: true, inboxId: row.id, aiReply: row.ai_reply });
  });

  // Live-commerce simulation — realistic TikTok / FB Live comment stream
  const NAMES = [
    'Bimala K.',
    'Roshan M.',
    'Sajina Thapa',
    'Kiran B.',
    'Mina Kumari',
    'Deepak R.',
    'Sarita S.',
    'Bibek N.',
    'Puja Lama',
    'Hari Pd.',
    'Sabina G.',
    'Ramesh T.',
  ];
  const TEMPLATES = [
    (p) => `BOOK 1 ${p.title.split('—')[0].trim()}`,
    (p) => `BOOK 2 ${p.title.split(' ').slice(0, 3).join(' ')}`,
    (p) => `${p.title.split(' ')[0]} price kati ho dai?`,
    (p) => `Order 2 pcs ${p.title.split(' ').slice(0, 2).join(' ')} Pokhara pathaidai`,
    (p) => `${p.title.split(' ').slice(0, 2).join(' ')} stock chha ki sako?`,
    (p) => `Wholesale rate kati for 30 pcs of ${p.title.split(' ').slice(0, 2).join(' ')}`,
    (p) => `Delivery hunchha Janakpur ki nai? ${p.title.split(' ').slice(0, 2).join(' ')}`,
    (p) => `COD available chha butwal ma?`,
  ];

  app.post('/api/live/simulate', requireShop(), (req, res) => {
    const count = Math.min(25, Math.max(1, Number((req.body && req.body.count) || 10)));
    const platform = (req.body && req.body.platform) === 'facebook_live' ? 'facebook_live' : 'tiktok_live';
    const prods = all("SELECT * FROM products WHERE shop_id = ? AND status = 'active'", req.shop.id);
    const created = [];
    if (!prods.length) return res.status(400).json({ error: 'Add some active products first to simulate live comments' });
    for (let i = 0; i < count; i++) {
      const p = prods[crypto.randomInt(0, prods.length)];
      const tpl = TEMPLATES[crypto.randomInt(0, TEMPLATES.length)];
      const msg = tpl(p);
      const name = NAMES[crypto.randomInt(0, NAMES.length)];
      created.push(
        ingestSocialMessage(req.shop.id, {
          platform,
          senderName: name,
          senderHandle: '@' + name.toLowerCase().replace(/[^a-z]/g, ''),
          message: msg,
        }),
      );
    }
    const intents = created.filter((c) => c.intent === 'order_intent').length;
    const holds = created.filter((c) => c.hold_token).length;
    res.json({ ok: true, platform, total: created.length, orderIntents: intents, holdsCreated: holds, messages: created });
  });

  // Convert held carts (from live comments / links) into orders — batch one-click checkout helper
  app.post('/api/holds/convert', requireShop(), (req, res) => {
    const tokenList =
      Array.isArray(req.body && req.body.tokens) && req.body.tokens.length
        ? req.body.tokens
        : all(
            "SELECT token FROM carts_holds WHERE shop_id = ? AND used = 0 AND source IN ('tiktok_live','facebook_live') ORDER BY id DESC LIMIT 5",
            req.shop.id,
          ).map((h) => h.token);
    const results = [];
    for (const t of tokenList.slice(0, 25)) {
      const hold = get('SELECT * FROM carts_holds WHERE token = ? AND shop_id = ? AND used = 0', t, req.shop.id);
      if (!hold) continue;
      // Use phone from inbox message matching hold if available — otherwise require phone in batch input
      const phone =
        (req.body && req.body.phoneMap && req.body.phoneMap[t]) ||
        hold.customer_phone ||
        '98' + String(Math.floor(10000000 + Math.random() * 89999999));
      try {
        const order = createOrder(
          req.shop.id,
          {
            items: parseJson(hold.items_json, []),
            customer: {
              name: hold.customer_name || 'Live Viewer ' + t.slice(0, 4),
              phone,
              address: 'Kathmandu (Live Hold — verify address before ship)',
              district: 'Kathmandu',
            },
            paymentMethod: (req.body && req.body.paymentMethod) || 'esewa',
            channel: 'live_comment',
            notes: hold.note,
          },
          { internal: true },
        );
        run('UPDATE carts_holds SET used = 1 WHERE token = ?', t);
        run("UPDATE inbox_messages SET status = 'converted', order_id = ? WHERE hold_token = ?", order.id, t);
        results.push({ token: t, ok: true, orderNumber: order.order_number, total: order.total });
      } catch (e) {
        results.push({ token: t, ok: false, error: e.message });
      }
    }
    res.json({ ok: true, converted: results.filter((r) => r.ok).length, results });
  });

  // ================= 4. AI SHOPKEEPER COPILOT / BRIEFING / THEME / FESTIVALS =================
  app.post('/api/ai/copilot', requireShop(), (req, res) => {
    const message = String((req.body && req.body.message) || '').trim();
    res.json(parseCopilot(req.shop.id, message));
  });

  app.post('/api/ai/copilot/execute', requireShop(), (req, res) => {
    const actions = Array.isArray(req.body && req.body.actions) ? req.body.actions : [];
    const results = executeCopilotActions(req.shop.id, actions);
    notify(req.shop.id, 'ai', `AI Copilot executed ${results.length} action(s)`, results.map((r) => r.message).join(' • '), '#ai');
    res.json({ ok: true, results });
  });

  app.get('/api/ai/briefing', requireShop(), (req, res) => {
    res.json(generateMorningBriefing(req.shop.id));
  });

  app.post('/api/ai/product-copy', requireShop(), async (req, res) => {
    try {
      const out = await generateProductCopy(req.shop, req.body || {});
      res.json(out);
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // Palette comes from browser canvas logo/banner color extraction
  app.post('/api/ai/theme-palette', requireShop(), (req, res) => {
    const colors = Array.isArray(req.body && req.body.colors) ? req.body.colors.filter((c) => /^#[0-9a-f]{6}$/i.test(c)) : [];
    const primary = colors[0] || req.shop.primary_color || '#1f5eff';
    function shade(hex, factor) {
      const n = parseInt(hex.slice(1), 16);
      const r = Math.max(0, Math.min(255, Math.round(((n >> 16) & 255) * factor)));
      const g = Math.max(0, Math.min(255, Math.round(((n >> 8) & 255) * factor)));
      const b = Math.max(0, Math.min(255, Math.round((n & 255) * factor)));
      return '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
    }
    const secondary = colors.find((c) => c !== primary) || shade(primary, 0.22);
    const accent = colors[2] || shade(primary, 1.2);
    res.json({
      palette: { primary, secondary, accent, surfaceTint: primary + '14', gradient: `linear-gradient(135deg, ${primary}, ${secondary})` },
      fonts: ['Geist', 'Poppins', 'Playfair Display'],
    });
  });

  app.get('/api/ai/festivals', (req, res) => {
    const today = new Date();
    const list = FESTIVALS.map((f) => {
      let fd = new Date(today.getFullYear(), f.month - 1, f.day);
      if (fd < new Date(today.getFullYear(), today.getMonth(), today.getDate())) fd = new Date(today.getFullYear() + 1, f.month - 1, f.day);
      return {
        ...f,
        date: fd.toISOString().slice(0, 10),
        daysLeft: Math.round((fd - new Date(today.getFullYear(), today.getMonth(), today.getDate())) / 86400000),
      };
    }).sort((a, b) => a.daysLeft - b.daysLeft);
    res.json({ festivals: list });
  });

  app.post('/api/ai/festival-campaign', requireShop(), (req, res) => {
    const out = suggestFestivalCampaign(req.shop.id, String((req.body && req.body.festivalKey) || 'tihar'));
    if (req.body && req.body.applyBanner) {
      update('shops', 'id = ?', [req.shop.id], { announcement: out.bannerEn });
    }
    res.json(out);
  });

  // ================= 8. SATHI RESELLER (AFFILIATE NETWORK) =================
  app.get('/api/affiliates', requireShop(), (req, res) => {
    const baseUrl = process.env.PUBLIC_BASE_URL || `http://${req.get('host')}`;
    const list = all('SELECT * FROM affiliates WHERE shop_id = ? ORDER BY id DESC', req.shop.id).map((a) => {
      const ordersAgg = get(
        `SELECT COUNT(DISTINCT o.id) AS orders, COALESCE(SUM(CASE WHEN o.status = 'delivered' THEN 1 ELSE 0 END), 0) AS delivered,
 COALESCE(SUM(o.total), 0) AS gross FROM orders o WHERE o.affiliate_id = ? AND o.status != 'cancelled'`,
        a.id,
      );
      return { ...a, link: `${baseUrl}/r/${a.code}`, stats: ordersAgg };
    });
    const conversions = all(
      `SELECT c.*, a.name AS affiliate_name, a.code AS affiliate_code, o.order_number, o.total AS order_total
 FROM affiliate_conversions c JOIN affiliates a ON a.id = c.affiliate_id JOIN orders o ON o.id = c.order_id
 WHERE a.shop_id = ? ORDER BY c.id DESC LIMIT 40`,
      req.shop.id,
    );
    const totalPendingPayout = round2(list.reduce((s, a) => s + Number(a.balance_earned || 0), 0));
    res.json({ affiliates: list, conversions, totalPendingPayout, defaultRate: req.shop.affiliate_rate });
  });

  app.post('/api/affiliates', requireShop(), (req, res) => {
    const b = req.body || {};
    const name = String(b.name || '').trim();
    let code = String(b.code || name.split(' ')[0] || 'SATHI')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 14);
    if (!code) code = 'SATHI';
    if (!name) return res.status(400).json({ error: 'Reseller name required' });
    let base = code,
      n = 1;
    while (get('SELECT id FROM affiliates WHERE code = ?', code)) code = `${base}${++n}`;
    const id = insert('affiliates', {
      shop_id: req.shop.id,
      code,
      name,
      phone: normalizePhone(b.phone || ''),
      commission_rate: Number(b.commission_rate || req.shop.affiliate_rate || 8),
      status: 'active',
      balance_earned: 0,
      total_paid: 0,
      clicks: 0,
      created_at: now(),
    });
    res.json({ affiliate: get('SELECT * FROM affiliates WHERE id = ?', id) });
  });

  app.post('/api/affiliates/:id/payout', requireShop(), (req, res) => {
    const a = get('SELECT * FROM affiliates WHERE id = ? AND shop_id = ?', req.params.id, req.shop.id);
    if (!a) return res.status(404).json({ error: 'Reseller not found' });
    const amount = round2(Number((req.body && req.body.amount) || a.balance_earned));
    if (amount <= 0 || amount > a.balance_earned + 0.01)
      return res.status(400).json({ error: `Payout amount must be between 1 and available balance (Rs ${a.balance_earned})` });
    update('affiliates', 'id = ?', [a.id], {
      balance_earned: round2(a.balance_earned - amount),
      total_paid: round2(a.total_paid + amount),
    });
    // Mark conversions paid FIFO
    let remaining = amount;
    const convs = all("SELECT * FROM affiliate_conversions WHERE affiliate_id = ? AND status = 'approved' ORDER BY id ASC", a.id);
    for (const c of convs) {
      if (remaining <= 0) break;
      update('affiliate_conversions', 'id = ?', [c.id], { status: 'paid' });
      remaining = round2(remaining - c.commission);
    }
    notify(req.shop.id, 'affiliate', `Payout of Rs ${amount} to ${a.name}`, `Sathi Reseller payout settled`, '#affiliates');
    res.json({ ok: true, affiliate: get('SELECT * FROM affiliates WHERE id = ?', a.id) });
  });

  app.post('/api/affiliates/:id/toggle', requireShop(), (req, res) => {
    const a = get('SELECT * FROM affiliates WHERE id = ? AND shop_id = ?', req.params.id, req.shop.id);
    if (!a) return res.status(404).json({ error: 'Not found' });
    const status = a.status === 'active' ? 'paused' : 'active';
    update('affiliates', 'id = ?', [a.id], { status });
    res.json({ ok: true, status });
  });
}

module.exports = { registerInnovationRoutes, ingestSocialMessage };
