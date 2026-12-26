const crypto = require('crypto');
const { get, all, run, insert, now } = require('./db');

function token(bytes = 24) {
  return crypto.randomBytes(bytes).toString('hex');
}
function shortId(len = 8) {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  let s = '';
  for (let i = 0; i < len; i++) s += chars[crypto.randomInt(chars.length)];
  return s;
}
function parseJson(str, fallback) {
  if (str === null || str === undefined || str === '') return fallback;
  if (typeof str === 'object') return str;
  try { return JSON.parse(str); } catch { return fallback; }
}
function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}
function hmacSha256(secret, text) {
  return crypto.createHmac('sha256', String(secret)).update(String(text)).digest('hex');
}
function hmacSha256Base64(secret, text) {
  return crypto.createHmac('sha256', String(secret)).update(String(text)).digest('base64');
}

function notify(shopId, type, title, body = '', link = '') {
  insert('notifications', { shop_id: shopId, type, title, body, link, read: 0, created_at: now() });
}

async function deliverOneWebhook(wh, event, payload) {
  const started = Date.now();
  let statusCode = 0, ok = 0, error = '';
  const body = JSON.stringify(payload);
  const sig = hmacSha256(wh.secret, body);
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const res = await fetch(wh.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Shop-Signature': 'sha256=' + sig,
        'X-Shop-Event': event
      },
      body,
      signal: controller.signal
    });
    clearTimeout(timer);
    statusCode = res.status;
    ok = res.ok ? 1 : 0;
    if (!res.ok) error = `HTTP ${res.status}`;
  } catch (e) {
    error = e.name === 'AbortError' ? 'Timeout after 6s' : (e.message || 'Network error');
  }
  insert('webhook_logs', {
    webhook_id: wh.id, event, payload_json: body,
    status_code: statusCode, ok, error, duration_ms: Date.now() - started, created_at: now()
  });
  return { ok: !!ok, status_code: statusCode, error };
}

function dispatchWebhook(shopId, event, data) {
  const hooks = all('SELECT * FROM webhooks WHERE shop_id = ? AND active = 1', shopId);
  const payload = { event, shop_id: shopId, created_at: now(), data };
  for (const wh of hooks) {
    const events = String(wh.events || '').split(',').map(s => s.trim());
    if (events.includes(event) || events.includes('*')) {
      deliverOneWebhook(wh, event, payload).catch(() => {});
    }
  }
}

function serializeOrder(o, includeItems = true) {
  if (!o) return null;
  const out = { ...o, bs: o.created_at ? (require('./lib/nepali').toBS(o.created_at)) : null };
  if (includeItems) out.items = all('SELECT * FROM order_items WHERE order_id = ?', o.id);
  return out;
}

module.exports = {
  token, shortId, parseJson, round2, hmacSha256, hmacSha256Base64,
  notify, dispatchWebhook, deliverOneWebhook, serializeOrder
};
