const { get, all, update, insert, now, slugify } = require('./db');
const { matchScore, normalizePhone, DISTRICTS, FESTIVALS } = require('./lib/nepali');
const { round2, token, notify } = require('./util');
const { khataBalance } = require('./order-engine');

function findBestProduct(shopId, queryText, includeInactive = true) {
  const q = String(queryText || '').trim();
  if (!q) return null;
  const products = all('SELECT * FROM products WHERE shop_id = ?' + (includeInactive ? '' : " AND status = 'active'"), shopId);
  const exactSku = products.find((p) => (p.sku && p.sku.toLowerCase() === q.toLowerCase()) || (p.barcode && p.barcode === q));
  if (exactSku) return { product: exactSku, score: 1, candidates: [exactSku] };
  const scored = products.map((p) => ({ p, s: matchScore(q, p.title + ' ' + (p.tags || '')) })).sort((a, b) => b.s - a.s);
  const top = scored[0];
  const candidates = scored
    .filter((x) => x.s >= 0.35)
    .slice(0, 4)
    .map((x) => x.p);
  return top && top.s >= 0.32 ? { product: top.p, score: top.s, candidates } : { product: null, score: top ? top.s : 0, candidates };
}

async function callExternalLlm(systemPrompt, userPrompt) {
  const key = process.env.AI_API_KEY || process.env.OPENAI_API_KEY;
  if (!key) return null;
  const baseUrl = process.env.AI_BASE_URL || 'https://api.openai.com/v1/chat/completions';
  const model = process.env.AI_MODEL || 'gpt-4o-mini';
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 20000);
    const res = await fetch(baseUrl, {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model,
        temperature: 0.7,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = await res.json();
    return (data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || null;
  } catch {
    return null;
  }
}

function reportSales(shopId, scope = 'today') {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  const start = scope === 'yesterday' ? new Date(d.getTime() - 86400000) : scope === 'week' ? new Date(d.getTime() - 6 * 86400000) : d;
  const end = scope === 'yesterday' ? d : new Date(d.getTime() + 86400000);
  const rows = all(
    "SELECT * FROM orders WHERE shop_id = ? AND created_at >= ? AND created_at < ? AND status != 'cancelled'",
    shopId,
    start.toISOString(),
    end.toISOString(),
  );
  const revenue = round2(rows.reduce((s, o) => s + Number(o.total || 0), 0));
  return { count: rows.length, revenue, orders: rows.slice(0, 10) };
}

function reportLowStock(shopId) {
  return all('SELECT * FROM products WHERE shop_id = ? AND track_stock = 1 AND stock <= low_stock_threshold ORDER BY stock ASC', shopId);
}

function parseCopilot(shopId, rawText) {
  const text = String(rawText || '').trim();
  if (!text)
    return {
      reply: 'Ke bhanu bhayo? Jastai: "pashmina ko price 4500 rakh" ya "dhaka topi stock 20 thap".',
      actions: [],
      requiresConfirmation: false,
    };

  const segments = text
    .split(/\s*(?:,|;|\n|\bani\b|\band\b)\s*/i)
    .map((s) => s.trim())
    .filter(Boolean);
  const actions = [];
  let unmatched = [];

  const patterns = [
    // Price set — Roman Nepali & English
    {
      type: 'set_price',
      re: /^(.+?)\s+(?:ko\s+)?price\s*(?:=|:)?\s*(?:rs\.?\s*)?(\d+(?:\.\d+)?)\s*(?:gara|rakh|hal|set|update|change)?$/i,
      extract: (m) => ({ target: m[1], value: Number(m[2]) }),
    },
    {
      type: 'set_price',
      re: /^(?:change|set|update)\s+(.+?)\s+price\s+(?:to\s+)?(?:rs\.?\s*)?(\d+(?:\.\d+)?)$/i,
      extract: (m) => ({ target: m[1], value: Number(m[2]) }),
    },
    { type: 'set_price', re: /^(.+?)\s+ko\s+price\s+(?:to\s+)?(\d+)$/i, extract: (m) => ({ target: m[1], value: Number(m[2]) }) },
    // Stock add (thap / badha / add)
    {
      type: 'add_stock',
      re: /^(.+?)\s+(?:ko\s+)?stock\s+(\d+)\s*(?:thap|badha|add|wada)/i,
      extract: (m) => ({ target: m[1], delta: Number(m[2]) }),
    },
    {
      type: 'add_stock',
      re: /^add\s+(\d+)\s+(?:units?\s+)?(?:of\s+)?(.+?)\s+(?:to\s+)?stock$/i,
      extract: (m) => ({ target: m[2], delta: Number(m[1]) }),
    },
    { type: 'add_stock', re: /^restock\s+(.+?)\s+(\d+)$/i, extract: (m) => ({ target: m[1], delta: Number(m[2]) }) },
    // Stock set
    {
      type: 'set_stock',
      re: /^(.+?)\s+(?:ko\s+)?stock\s+(?:to\s+|set\s+)?(\d+)\s*(?:gara|rakh|set|hal)?$/i,
      extract: (m) => ({ target: m[1], value: Number(m[2]) }),
    },
    // Product discount
    {
      type: 'discount_product',
      re: /^(.+?)\s+(?:ma|ko\s+)?(\d+)%\s*(?:off|discount|chut)/i,
      extract: (m) => ({ target: m[1], percent: Number(m[2]) }),
    },
    // Product activation / pause
    {
      type: 'set_status',
      re: /^(.+?)\s+(?:product\s+)?(?:pause|hide|off|band|draft)\s*(?:gara|rakh)?$/i,
      extract: (m) => ({ target: m[1], status: 'paused' }),
    },
    {
      type: 'set_status',
      re: /^(.+?)\s+(?:product\s+)?(?:activate|publish|on|chala|chalu)\s*(?:gara|rakh)?$/i,
      extract: (m) => ({ target: m[1], status: 'active' }),
    },
  ];

  for (const seg of segments) {
    // Coupon command
    const cm =
      seg.match(/(?:create\s+)?coupon\s+([a-zA-Z0-9_-]+)\s+(\d+)%?/i) || seg.match(/(\d+)%\s+(?:off\s+)?(?:coupon|discount\s+code)/i);
    if (cm && !seg.match(/^(.+?)\s+(?:ma|ko)\s+\d+%/i)) {
      const code = (cm[1].match(/\d+%?/) ? 'SAVE' + cm[1].replace('%', '') : cm[1]).toUpperCase();
      const val = cm[1].match(/^\d+/) ? Number(cm[1]) : Number(cm[2]);
      const minOrder = (seg.match(/min(?:imum)?\s*(?:order)?\s*(?:rs\.?)?\s*(\d+)/i) || [])[1];
      actions.push({
        id: token(4),
        kind: 'write',
        type: 'create_coupon',
        params: { code, value: val, min_order: Number(minOrder || 0) },
        preview: `Create coupon ${code} — ${val}% OFF (min order Rs ${minOrder || 0})`,
      });
      continue;
    }

    let matched = false;
    for (const p of patterns) {
      const m = seg.match(p.re);
      if (m) {
        const ex = p.extract(m);
        const found = findBestProduct(shopId, ex.target);
        if (!found || !found.product) {
          unmatched.push(`${seg} — "${ex.target}" naam ko product bhetena`);
          actions.push({
            id: token(4),
            kind: 'invalid',
            type: 'not_found',
            targetText: ex.target,
            preview: ` "${ex.target}" product found not found`,
            candidates: found.candidates.map((c) => ({ id: c.id, title: c.title, price: c.price, stock: c.stock })),
          });
        } else {
          const pr = found.product;
          let preview = '';
          if (p.type === 'set_price') preview = `Set price of "${pr.title}" from Rs ${pr.price} → Rs ${ex.value}`;
          if (p.type === 'add_stock') preview = `Add +${ex.delta} stock to "${pr.title}" (now ${pr.stock} → ${pr.stock + ex.delta})`;
          if (p.type === 'set_stock') preview = `Set stock of "${pr.title}" from ${pr.stock} → ${ex.value}`;
          if (p.type === 'discount_product') {
            const np = round2(pr.price * (1 - ex.percent / 100));
            ex.newPrice = np;
            preview = `Apply ${ex.percent}% discount on "${pr.title}" (Rs ${pr.price} → Rs ${np})`;
          }
          if (p.type === 'set_status') preview = `Change status of "${pr.title}" from ${pr.status} → ${ex.status}`;
          actions.push({ id: token(4), kind: 'write', type: p.type, productId: pr.id, productTitle: pr.title, params: ex, preview });
        }
        matched = true;
        break;
      }
    }
    if (matched) continue;

    if (/low stock|stock kam|stock sakin|sakyo|out of stock/i.test(seg)) {
      const low = reportLowStock(shopId);
      actions.push({
        id: token(4),
        kind: 'read',
        type: 'report_low_stock',
        preview: low.length
          ? `${low.length} low-stock item(s): ` + low.map((p) => `${p.title} (${p.stock} left)`).join('; ')
          : 'All products have healthy stock levels!',
      });
    } else if (/hijo\s+(?:ko\s+)?(?:sales|bikri|bikriyo)|yesterday/i.test(seg)) {
      const r = reportSales(shopId, 'yesterday');
      actions.push({
        id: token(4),
        kind: 'read',
        type: 'report_sales',
        preview: `Yesterday's summary: ${r.count} orders, total sales Rs ${r.revenue.toLocaleString()}`,
      });
    } else if (/aaja|today|sales|bikri|bikriyo|revenue|summary|report|bikri/i.test(seg) && !/\d+\s*(?:thap|rakh|gara)/i.test(seg)) {
      const r = reportSales(shopId, /week|hafta|hapta/i.test(seg) ? 'week' : 'today');
      const scope = /week|hafta|hapta/i.test(seg) ? 'Last 7 days' : 'Today';
      actions.push({
        id: token(4),
        kind: 'read',
        type: 'report_sales',
        preview: `${scope}: ${r.count} non-cancelled orders, total sales Rs ${r.revenue.toLocaleString()}`,
      });
    } else {
      unmatched.push(seg);
    }
  }

  const writes = actions.filter((a) => a.kind === 'write');
  const reads = actions.filter((a) => a.kind === 'read');
  const invalids = actions.filter((a) => a.kind === 'invalid');

  let reply = '';
  if (writes.length)
    reply = `${writes.length} wota change ready chha — please **Confirm & Apply** thichera execute garnuhos (confirm bhanda agadi database change hudaina):`;
  if (reads.length) reply += (reply ? ' ' : '') + reads.map((r) => r.preview).join(' • ');
  if (invalids.length) reply += ' (Kehi command bujhna sakina — thik product naam use garnus.)';
  if (!actions.length)
    reply =
      'Command bujna sakina. Examples: `"pashmina ko price 4500 rakh"`, `"honey stock 20 thap"`, `"himalayan honey ma 10% off"`, `"aaja ko sales"`, `"coupon TEEJ15 15%"`.';

  return { reply, actions, requiresConfirmation: writes.length > 0, unmatched };
}

function executeCopilotActions(shopId, actions) {
  const results = [];
  for (const a of actions || []) {
    try {
      if (a.kind !== 'write' && a.type) continue;
      if (a.type === 'set_price') {
        const val = round2(a.params.value);
        if (val <= 0) throw new Error('Price must be > 0');
        update('products', 'id = ? AND shop_id = ?', [a.productId, shopId], { price: val });
        results.push({ ok: true, type: a.type, message: `Updated "${a.productTitle}" price to Rs ${val}` });
      } else if (a.type === 'add_stock') {
        const p = get('SELECT * FROM products WHERE id = ? AND shop_id = ?', a.productId, shopId);
        const ns = p.stock + Number(a.params.delta);
        update('products', 'id = ? AND shop_id = ?', [p.id, shopId], { stock: ns });
        results.push({ ok: true, type: a.type, message: `Updated stock of "${p.title}" to ${ns}` });
      } else if (a.type === 'set_stock') {
        const val = Math.max(0, parseInt(a.params.value, 10));
        update('products', 'id = ? AND shop_id = ?', [a.productId, shopId], { stock: val });
        results.push({ ok: true, type: a.type, message: `Set "${a.productTitle}" stock to ${val}` });
      } else if (a.type === 'discount_product') {
        const p = get('SELECT * FROM products WHERE id = ? AND shop_id = ?', a.productId, shopId);
        const np = round2(a.params.newPrice || p.price * (1 - a.params.percent / 100));
        update('products', 'id = ? AND shop_id = ?', [p.id, shopId], { compare_price: p.compare_price || p.price, price: np });
        results.push({ ok: true, type: a.type, message: `Applied ${a.params.percent}% discount on "${p.title}" (now Rs ${np})` });
      } else if (a.type === 'set_status') {
        update('products', 'id = ? AND shop_id = ?', [a.productId, shopId], { status: a.params.status });
        results.push({ ok: true, type: a.type, message: `"${a.productTitle}" is now ${a.params.status}` });
      } else if (a.type === 'create_coupon') {
        const code = String(a.params.code || '')
          .toUpperCase()
          .replace(/[^A-Z0-9_-]/g, '');
        const existing = get('SELECT id FROM coupons WHERE shop_id = ? AND code = ?', shopId, code);
        if (existing) update('coupons', 'id = ?', [existing.id], { value: a.params.value, min_order: a.params.min_order || 0, active: 1 });
        else
          insert('coupons', {
            shop_id: shopId,
            code,
            type: 'percent',
            value: a.params.value,
            min_order: a.params.min_order || 0,
            active: 1,
            expires_at: '',
            max_uses: 0,
            used_count: 0,
          });
        results.push({ ok: true, type: a.type, message: `Coupon ${code} (${a.params.value}% OFF) is active` });
      }
    } catch (e) {
      results.push({ ok: false, type: a.type, message: e.message });
    }
  }
  return results;
}

async function generateProductCopy(shop, input) {
  const title = String(input.title || 'Handmade Nepali Product').trim();
  const features = String(input.features || input.notes || '').trim();
  const price = Number(input.price || 0);
  const cat = String(input.category || 'handcrafted Nepali goods');

  const llmText = await callExternalLlm(
    'You are an expert Nepali ecommerce copywriter. Write in clean JSON with keys description (English), description_np (Nepali Devanagari), tags (array). Keep persuasive, authentic, and concise.',
    `Product: ${title}. Price: Rs ${price}. Category: ${cat}. Key details: ${features}. Store: ${shop.name}.`,
  );
  if (llmText) {
    try {
      const clean = llmText.replace(/```json|```/g, '').trim();
      const parsed = JSON.parse(clean);
      if (parsed.description) return { ...parsed, engine: 'llm' };
    } catch (_) {}
  }

  const desc =
    `${title} is a thoughtfully crafted piece of authentic Nepal — made for customers who value genuine quality, local craftsmanship and everyday durability.\n\n` +
    `Why you'll love it:\n` +
    (features
      ? `• ${features
          .split(/[,;\n]/)
          .map((s) => s.trim())
          .filter(Boolean)
          .join('\n• ')}\n`
      : `• Carefully made by skilled Nepali artisans and makers\n• Quality-checked before dispatch from ${shop.address || shop.district}\n• Great for personal use or gifting on Dashain, Tihar, Teej and special occasions\n`) +
    `\nPayments & delivery: Pay safely with FonePay, eSewa, Khalti or Cash on Delivery. Fast courier dispatch to Kathmandu Valley and all districts across Nepal.\n\n100% authentic local product — brought to you by ${shop.name}.`;

  const descNp =
    `${title} — नेपालमा नै सुरक्षित तरिकाले तयार गरिएको उच्च गुणस्तरको सामान। स्वदेशी शिल्पकारहरूको सीप र प्रामाणिक गुणस्तरले भरिएको यो सामान दैनिक प्रयोग तथा दशैं, तिहार, तीजलगायत विशेष अवसरमा उपहारका लागि पनि उपयुक्त छ।\n\n` +
    `• गुणस्तर जाँचेर मात्र पठाइने छ\n• इ-सेवा, खल्ती, फोनपे वा क्यास अन डेलिभरी (COD) बाट भुक्तानी गर्न सक्नुहुन्छ\n• काठमाडौं उपत्यका तथा देशभरका जिल्लाहरूमा छिटो डेलिभरी\n\nसम्पर्क: ${shop.name}`;

  const words = title
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, '')
    .split(/\s+/)
    .filter((w) => w.length > 2);
  const tags = [...new Set([...words.slice(0, 4), 'made in nepal', 'nepali handmade', cat.toLowerCase()])].slice(0, 7);
  return {
    description: desc,
    description_np: descNp,
    tags,
    seo_title: `${title} | Buy Online in Nepal — ${shop.name}`,
    engine: 'local-ai',
  };
}

function findDistrictInText(text) {
  const low = String(text || '').toLowerCase();
  return (
    DISTRICTS.find((d) => low.includes(d.name.toLowerCase())) ||
    ({
      pokhara: 'Kaski',
      biratnagar: 'Morang',
      dharan: 'Sunsari',
      butwal: 'Rupandehi',
      bharatpur: 'Chitwan',
      janakpur: 'Dhanusha',
      birgunj: 'Parsa',
      nepalgunj: 'Banke',
      dhangadhi: 'Kailali',
    }[low.match(/\b(pokhara|biratnagar|dharan|butwal|bharatpur|janakpur|birgunj|nepalgunj|dhangadhi)\b/i)?.[1]]
      ? {
          name: {
            pokhara: 'Kaski',
            biratnagar: 'Morang',
            dharan: 'Sunsari',
            butwal: 'Rupandehi',
            bharatpur: 'Chitwan',
            janakpur: 'Dhanusha',
            birgunj: 'Parsa',
            nepalgunj: 'Banke',
            dhangadhi: 'Kailali',
          }[low.match(/\b(pokhara|biratnagar|dharan|butwal|bharatpur|janakpur|birgunj|nepalgunj|dhangadhi)\b/i)?.[1]],
        }
      : null)
  );
}

function analyzeSocialMessage(shopId, message, platform = 'messenger') {
  const shop = get('SELECT * FROM shops WHERE id = ?', shopId);
  const text = String(message || '');

  let intent = 'general_question';
  if (
    /\b(book|order|buy|take|reserve|magnu|mangau|kinna|pathau|pathaid|lagyo|khau|khauchu)\b/i.test(text) ||
    /\b\d+\s*(?:pcs?|pieces?|ota|piece|pcs\.)\b/i.test(text)
  )
    intent = 'order_intent';
  else if (/wholesale|bulk|thok|resell|retailer|dokan|20 pcs|20 pieces|50 pcs|price for \d+/i.test(text)) intent = 'wholesale';
  else if (/price|rate|kati|koto|cost|dam|parcha|parchha|kg? ko/i.test(text)) intent = 'price_query';
  else if (/stock|available|chha|cha\s*\?|paau|sakin/i.test(text)) intent = 'stock_query';
  else if (/delivery|courier|pathao|ncm|kati din|time lag|pokhara|butwal|biratnagar/i.test(text)) intent = 'delivery_query';

  let qty = 1;
  const qtyPatterns = [/book\s+(\d+)/i, /order\s+(\d+)/i, /(\d+)\s*(?:pcs?|pieces?|ota)\b/i, /qty\s*[:=]?\s*(\d+)/i, /(\d+)\s*(?:kg|ko)/i];
  for (const r of qtyPatterns) {
    const m = text.match(r);
    if (m) {
      qty = Math.max(1, Math.min(500, Number(m[1])));
      break;
    }
  }

  const found = findBestProduct(shopId, text, false);
  const product = found ? found.product : null;
  const district = findDistrictInText(text);

  // Create cart hold if we have a matched product
  let hold = null;
  if (product) {
    const linePrice = intent === 'wholesale' && product.wholesale_price > 0 ? product.wholesale_price : product.price;
    const baseUrl = process.env.PUBLIC_BASE_URL || `http://localhost:${process.env.PORT || 3000}`;
    hold = createHold(shopId, [{ productId: product.id, qty, variant: '' }], {
      customerName: '',
      customerPhone: '',
      note: `${platform} inquiry: ${text.slice(0, 120)}`,
      source: platform,
      unitPriceOverride: intent === 'wholesale' && product.wholesale_price > 0 ? null : undefined,
    });
    hold.url = `${baseUrl}/cart/hold/${hold.token}`;
  }

  const baseUrl = process.env.PUBLIC_BASE_URL || `http://localhost:${process.env.PORT || 3000}`;
  let reply = `Namaste! ${shop.name} ma swagat chha.`;
  if (product) {
    const effectivePrice = intent === 'wholesale' && product.wholesale_price > 0 ? product.wholesale_price : product.price;
    const stockText = product.stock > 0 ? `Stock available chha (${product.stock} pcs)` : 'Aja stock sakinu bhayeko chha (restock soon)';
    reply += `\n\n*${product.title}*\nPrice: Rs ${effectivePrice}${intent === 'wholesale' ? ` (wholesale rate, min ${product.wholesale_min_qty} pcs)` : ''} — ${stockText}.`;
    if (qty > 1) reply += `\n${qty} pcs ko total: Rs ${round2(effectivePrice * qty)}.`;
    if (district) {
      const dInfo = DISTRICTS.find((d) => d.name === district.name);
      reply += `\nDelivery to ${district.name}: Rs ${dInfo.baseRate} (${dInfo.etaDays}) via Pathao/NCM courier.`;
    }
    reply += `\n\n Instant order confirm & eSewa / Khalti / COD payment garna yo link click garnu:\n${hold.url}`;
    if (intent === 'wholesale')
      reply += `\n\nBulk order ko lagi extra discount chahiyé bhane hamro wholesale team le contact garnecha: ${shop.phone || ''}`;
  } else {
    const top = all("SELECT title, price, id FROM products WHERE shop_id = ? AND status = 'active' ORDER BY featured DESC LIMIT 4", shopId);
    reply +=
      `\nYo products available chhan:\n` +
      top.map((p) => `• ${p.title} — Rs ${p.price}`).join('\n') +
      `\n\nWebsite link: ${baseUrl}/s/${shop.slug}`;
  }
  if (platform === 'tiktok_live') reply = reply.replace(/\n+/g, ' • ').slice(0, 230); // TikTok comment length-friendly short version

  return { intent, product, qty, district: district ? district.name : null, reply, hold };
}

function createHold(shopId, items, opts = {}) {
  const t = token(10);
  const exp = new Date(Date.now() + (opts.ttlHours || 24) * 3600 * 1000).toISOString();
  insert('carts_holds', {
    shop_id: shopId,
    token: t,
    items_json: JSON.stringify(items || []),
    customer_name: opts.customerName || '',
    customer_phone: opts.customerPhone || '',
    note: opts.note || '',
    source: opts.source || 'link',
    expires_at: exp,
    used: 0,
    created_at: now(),
  });
  return get('SELECT * FROM carts_holds WHERE token = ?', t);
}

function generateMorningBriefing(shopId) {
  const shop = get('SELECT * FROM shops WHERE id = ?', shopId);
  const today = reportSales(shopId, 'today');
  const yest = reportSales(shopId, 'yesterday');
  const week = reportSales(shopId, 'week');
  const low = reportLowStock(shopId);
  const pending = get("SELECT COUNT(*) AS c FROM orders WHERE shop_id = ? AND status IN ('pending','confirmed','packed')", shopId).c;
  const holdCod = get("SELECT COUNT(*) AS c FROM orders WHERE shop_id = ? AND status = 'awaiting_verification'", shopId).c;
  const unpaidCod = get(
    "SELECT COUNT(*) AS c FROM orders WHERE shop_id = ? AND payment_method = 'cod' AND status IN ('pending','confirmed') AND cod_verified = 0",
    shopId,
  ).c;

  const khataRows = all('SELECT id FROM customers WHERE shop_id = ?', shopId);
  let totalUdharo = 0;
  for (const r of khataRows) totalUdharo = round2(totalUdharo + khataBalance(r.id));

  const topWeek = get(
    `SELECT oi.title, SUM(oi.qty) AS qty, SUM(oi.total) AS revenue FROM order_items oi
 JOIN orders o ON o.id = oi.order_id WHERE o.shop_id = ? AND o.status != 'cancelled' AND o.created_at > ?
 GROUP BY oi.product_id ORDER BY revenue DESC LIMIT 1`,
    shopId,
    new Date(Date.now() - 7 * 86400000).toISOString(),
  );

  // Next upcoming festival by approximate month/day in current year
  const nowD = new Date();
  let nextFest = null;
  for (const f of FESTIVALS) {
    let fd = new Date(nowD.getFullYear(), f.month - 1, f.day);
    if (fd < new Date(nowD.getFullYear(), nowD.getMonth(), nowD.getDate())) fd = new Date(nowD.getFullYear() + 1, f.month - 1, f.day);
    const diffDays = Math.round((fd - nowD) / 86400000);
    if (!nextFest || diffDays < nextFest.days) nextFest = { ...f, date: fd.toISOString().slice(0, 10), days: diffDays };
  }

  const changes = today.revenue - yest.revenue;
  const trendTxt =
    changes >= 0 ? `भोलि/हिजो भन्दा Rs ${changes.toLocaleString()} बढी` : `हिजो भन्दा Rs ${Math.abs(changes).toLocaleString()} कम`;

  return {
    summary: {
      todayOrders: today.count,
      todayRevenue: today.revenue,
      yesterdayRevenue: yest.revenue,
      weekOrders: week.count,
      weekRevenue: week.revenue,
      pendingOrders: pending,
      codHolds: holdCod,
      lowStockCount: low.length,
      udharoOutstanding: totalUdharo,
      nextFestival: nextFest,
    },
    briefingEn: [
      `Good morning, ${shop.name}! Today so far: ${today.count} orders worth Rs ${today.revenue.toLocaleString()} (${yest.revenue > 0 ? Math.round((changes / yest.revenue) * 100) : today.revenue ? 100 : 0}% vs yesterday). Last 7 days revenue: Rs ${week.revenue.toLocaleString()} across ${week.count} orders.`,
      topWeek
        ? `Top seller this week: "${topWeek.title}" (${topWeek.qty} units, Rs ${Math.round(topWeek.revenue).toLocaleString()}).`
        : 'No paid orders in the last 7 days yet — share your store link or start a live comment campaign.',
      pending > 0 ? `${pending} order(s) are waiting for packing/confirmation.` : 'No orders stuck in the packing queue — great job!',
      holdCod > 0
        ? `${holdCod} COD order(s) are on COD Risk Shield hold — send their confirmation link or collect partial advance before dispatch.`
        : null,
      low.length
        ? `Restock soon: ${low
            .slice(0, 4)
            .map((p) => `${p.title} (${p.stock} left)`)
            .join(', ')}.`
        : null,
      totalUdharo > 0
        ? `Total Udharo outstanding from customers: Rs ${totalUdharo.toLocaleString()} — send polite Khata reminders today.`
        : null,
      nextFest ? `${nextFest.name} is in ~${nextFest.days} days (${nextFest.date}) — launch a festival bundle and coupon now!` : null,
    ]
      .filter(Boolean)
      .join('\n\n'),
    briefingNp:
      `नमस्ते ${shop.name} टोली! आज अहिलेसम्म ${today.count} वटा अर्डर (रु ${today.revenue.toLocaleString()}) — हिजोको तुलनामा ${Math.abs(Math.round(changes))} रु ${changes >= 0 ? 'बढी' : 'कम'}। पछिल्ला ७ दिनमा जम्मा रु ${week.revenue.toLocaleString()} बिक्री भयो।` +
      (low.length ? `\n• स्टक कम भएका सामान: ${low.map((p) => `${p.title} (${p.stock})`).join(', ')}` : '') +
      (totalUdharo > 0 ? `\n• ग्राहकको उधारो बाँकी जम्मा: रु ${totalUdharo.toLocaleString()}` : '') +
      (holdCod > 0 ? `\n• COD जोखिम जाँच बाँकी अर्डर: ${holdCod} वटा — डेलिभरी अघि advance लिनुहोस्` : '') +
      (nextFest ? `\n• अर्को चाड: ${nextFest.nameNp} (~${nextFest.days} दिन बाँकी) — तयारी शुरू गर्नुहोस्!` : ''),
  };
}

function suggestFestivalCampaign(shopId, festivalKey) {
  const shop = get('SELECT * FROM shops WHERE id = ?', shopId);
  const fest = FESTIVALS.find((f) => f.key === festivalKey) || FESTIVALS[0];
  const prods = all("SELECT * FROM products WHERE shop_id = ? AND status = 'active' ORDER BY stock DESC LIMIT 4", shopId);
  const code = fest.key.toUpperCase().slice(0, 6) + Math.floor(5 + Math.random() * 15);
  const value = 10;
  insert('coupons', {
    shop_id: shopId,
    code,
    type: 'percent',
    value,
    min_order: 1000,
    active: 1,
    used_count: 0,
    max_uses: 300,
    expires_at: '',
  });
  const top = prods[0];
  const bundlePrice = top ? round2(top.price * 0.9) : 0;
  const bannerEn = ` ${fest.name} Special — Flat ${value}% OFF + Curated Gift Combos! Use code ${code}`;
  const bannerNp = ` ${fest.nameNp} विशेष अफर — ${value}% छुट! कुपन कोड: ${code}`;
  const whatsapp =
    `Namaste ${shop.name} ko taraf bata ${fest.nameNp} ko subhakamana!\n\nChad ko upahar ko lagi hamro special collection hernuhos — coupon *${code}* use garda ${value}% OFF!` +
    (top ? `\n Featured: ${top.title} (Offer Rs ${bundlePrice})` : '') +
    `\n\nOrder link: ${(process.env.PUBLIC_BASE_URL || 'http://localhost:3000') + '/s/' + shop.slug}?coupon=${code}`;
  return {
    festival: fest,
    code,
    value,
    bannerEn,
    bannerNp,
    whatsapp,
    bundleProduct: top ? { id: top.id, title: top.title, oldPrice: top.price, bundlePrice } : null,
  };
}

module.exports = {
  findBestProduct,
  parseCopilot,
  executeCopilotActions,
  generateProductCopy,
  analyzeSocialMessage,
  createHold,
  generateMorningBriefing,
  suggestFestivalCampaign,
  reportSales,
  reportLowStock,
  callExternalLlm,
};
