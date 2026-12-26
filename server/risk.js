const { get } = require('./db');
const { phoneHash, normalizePhone } = require('./lib/nepali');

function computeCodRisk(shopId, phoneRaw, address = '', total = 0) {
  const phone = normalizePhone(phoneRaw);
  const ph = phoneHash(phone);
  const events = ph ? {
    delivered: get("SELECT COUNT(*) AS c FROM risk_events WHERE phone_hash = ? AND kind = 'delivered'", ph).c,
    refused: get("SELECT COUNT(*) AS c FROM risk_events WHERE phone_hash = ? AND kind = 'rto_refused'", ph).c,
    fakeCancel: get("SELECT COUNT(*) AS c FROM risk_events WHERE phone_hash = ? AND kind = 'cancelled_fake'", ph).c,
    confirmed: get("SELECT COUNT(*) AS c FROM risk_events WHERE phone_hash = ? AND kind = 'confirmed'", ph).c
  } : { delivered: 0, refused: 0, fakeCancel: 0, confirmed: 0 };

  const recentOrders = phone
    ? get("SELECT COUNT(*) AS c FROM orders WHERE shop_id = ? AND shipping_phone LIKE ? AND created_at > ?",
        shopId, '%' + phone.slice(-9) + '%', new Date(Date.now() - 48 * 3600 * 1000).toISOString()).c
    : 0;

  let score = 10;
  const signals = [];

  if (!ph || phone.length < 10) {
    score += 35;
    signals.push({ weight: 35, text: 'Missing or invalid Nepali phone number' });
  }
  if (events.refused > 0) {
    const w = Math.min(events.refused * 18, 60);
    score += w;
    signals.push({ weight: w, text: `${events.refused} previous refused / return-to-origin COD deliveries on this phone` });
  }
  if (events.fakeCancel > 0) {
    const w = Math.min(events.fakeCancel * 15, 30);
    score += w;
    signals.push({ weight: w, text: `${events.fakeCancel} fake/unconfirmed cancellations on record` });
  }
  if (events.delivered > 0) {
    const w = Math.min(events.delivered * 6, 30);
    score -= w;
    signals.push({ weight: -w, text: `${events.delivered} successfully delivered orders on this phone (trusted buyer)` });
  }
  if (events.confirmed > 0 && events.refused === 0) {
    score -= Math.min(events.confirmed * 3, 12);
    signals.push({ weight: -4, text: 'Buyer previously confirmed orders proactively' });
  }
  if (recentOrders >= 1) {
    const w = recentOrders >= 2 ? 35 : 20;
    score += w;
    signals.push({ weight: w, text: `${recentOrders} other order(s) placed with this phone in the last 48 hours (possible duplicate)` });
  }
  const addr = String(address || '').trim().toLowerCase();
  if (addr.length < 8) {
    score += 25;
    signals.push({ weight: 25, text: 'Delivery address is too short or vague (landmark missing)' });
  } else if (/^(test|unknown|asdf|xyz|123|n\/a)/i.test(addr)) {
    score += 30;
    signals.push({ weight: 30, text: 'Placeholder-like delivery address ("test"/"unknown")' });
  }
  if (total >= 25000) {
    score += 10;
    signals.push({ weight: 10, text: `High-value COD order (Rs ${total.toLocaleString()})` });
  }

  score = Math.max(0, Math.min(100, Math.round(score)));
  const level = score >= 70 ? 'critical' : score >= 45 ? 'high' : score >= 25 ? 'medium' : 'low';
  return {
    score, level, signals,
    stats: { ...events, recentOrders48h: recentOrders, phone },
    recommendation: level === 'critical' || level === 'high'
      ? 'Require partial advance (e.g. Rs 200 via eSewa/Khalti) and customer confirm-link click before courier booking.'
      : level === 'medium'
        ? 'Send automatic confirmation link before dispatch.'
        : 'Safe to process normally.'
  };
}

module.exports = { computeCodRisk };
