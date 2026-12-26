// Shared SaaS platform configuration, plan overrides, feature flags, and audit logging
const { get, all, insert, update, run, now } = require('./db');
const { toBS } = require('./lib/nepali');
const { parseJson, round2 } = require('./util');

const PLANS = [
  { id: 'free', name: 'Free', monthly: 0, yearly: 0, productLimit: 50, staffLimit: 0, customDomain: false, businessEmail: false, commission: 0, perks: ['Free yourshop subdomain', 'FonePay / eSewa / Khalti / COD', 'Unlimited orders', '0% commission forever'] },
  { id: 'starter', name: 'Starter', monthly: 999, yearly: 9990, productLimit: 500, staffLimit: 2, customDomain: true, businessEmail: false, commission: 0, perks: ['Everything in Free', 'Custom domain connect', '2 staff accounts', 'Coupon & bundle builder'] },
  { id: 'growth', name: 'Growth', monthly: 2499, yearly: 24990, productLimit: 10000, staffLimit: 10, customDomain: true, businessEmail: true, commission: 0, perks: ['All 8 SHREEM signature toolkits', 'COD Risk Shield + Advance COD', 'Udharo Khata & Sathi Reseller', '10 staff accounts + Business Email'] },
  { id: 'enterprise', name: 'Enterprise', monthly: 7999, yearly: 79990, productLimit: 999999, staffLimit: 100, customDomain: true, businessEmail: true, commission: 0, perks: ['Unlimited everything', 'Multi-warehouse & ERP API', 'Dedicated Nepali WhatsApp manager', 'Custom SLA & onboarding'] }
];

const FEATURE_CATALOG = [
  { key: 'cod_shield', label: 'COD Risk Shield', group: 'SHREEM Extras' },
  { key: 'khata', label: 'Digital Udharo Khata', group: 'SHREEM Extras' },
  { key: 'inbox_ai', label: 'Social Inbox AI', group: 'SHREEM Extras' },
  { key: 'live_studio', label: 'TikTok / FB Live Order Studio', group: 'SHREEM Extras' },
  { key: 'copilot', label: 'Pasal AI Copilot & AI Copy', group: 'SHREEM Extras' },
  { key: 'affiliates', label: 'Sathi Reseller Network', group: 'SHREEM Extras' },
  { key: 'pos_offline', label: 'Counter POS (Offline Ready)', group: 'Core Tools' },
  { key: 'headless_api', label: 'Headless API & Webhooks', group: 'Developer' },
  { key: 'custom_domain', label: 'Custom Domain Connect', group: 'Developer' }
];

const PLAN_FEATURES = {
  free: { cod_shield: false, khata: false, inbox_ai: false, live_studio: false, copilot: false, affiliates: false, pos_offline: true, headless_api: false, custom_domain: false },
  starter: { cod_shield: false, khata: true, inbox_ai: false, live_studio: false, copilot: false, affiliates: true, pos_offline: true, headless_api: false, custom_domain: true },
  growth: { cod_shield: true, khata: true, inbox_ai: true, live_studio: true, copilot: true, affiliates: true, pos_offline: true, headless_api: true, custom_domain: true },
  enterprise: { cod_shield: true, khata: true, inbox_ai: true, live_studio: true, copilot: true, affiliates: true, pos_offline: true, headless_api: true, custom_domain: true }
};

function getSetting(key, fallback = null) {
  const row = get('SELECT value_json FROM platform_settings WHERE key = ?', key);
  if (!row) return fallback;
  return parseJson(row.value_json, fallback);
}

function setSetting(key, value) {
  const existing = get('SELECT key FROM platform_settings WHERE key = ?', key);
  const json = JSON.stringify(value === undefined ? null : value);
  if (existing) run('UPDATE platform_settings SET value_json = ?, updated_at = ? WHERE key = ?', json, now(), key);
  else insert('platform_settings', { key, value_json: json, updated_at: now() });
  return value;
}

function getPlans() {
  const overrides = getSetting('plan_overrides', {}) || {};
  return PLANS.map(p => ({ ...p, ...(overrides[p.id] || {}), id: p.id, name: p.name }));
}

function getPlan(planId) {
  return getPlans().find(p => p.id === planId) || getPlans()[0];
}

function planFeatures(planId) {
  return { ...(PLAN_FEATURES[planId] || PLAN_FEATURES.free) };
}

function shopFeatures(shopOrId) {
  const shop = typeof shopOrId === 'object' && shopOrId ? shopOrId : get('SELECT * FROM shops WHERE id = ?', Number(shopOrId));
  if (!shop) return { ...PLAN_FEATURES.free };
  const base = planFeatures(shop.plan);
  const plan = getPlan(shop.plan);
  if (plan && plan.customDomain === false) base.custom_domain = false;
  const overrides = parseJson(shop.features_json, {}) || {};
  for (const f of FEATURE_CATALOG) {
    const k = f.key;
    if (overrides[k] !== undefined) base[k] = !!overrides[k];
  }
  return base;
}

function hasFeature(shopId, featureKey) {
  const f = shopFeatures(shopId);
  return f[featureKey] !== false;
}

function shopMrr(shop, plans = getPlans()) {
  if (shop.status !== 'active' || ['cancelled', 'trial'].includes(shop.subscription_status || 'active')) return 0;
  const plan = plans.find(p => p.id === shop.plan) || plans[0];
  const base = (shop.billing_period === 'yearly') ? Number(plan.yearly || 0) / 12 : Number(plan.monthly || 0);
  const disc = Math.min(100, Math.max(0, Number(shop.subscription_discount_pct || 0)));
  return round2(base * (1 - disc / 100));
}

function nextSubscriptionInvoiceNumber() {
  const last = get('SELECT invoice_number FROM subscription_invoices ORDER BY id DESC LIMIT 1');
  const m = last && last.invoice_number.match(/(\d+)$/);
  const seq = m ? Number(m[1]) + 1 : 5001;
  const bs = toBS(now());
  return `SUB-${bs.year}-${seq}`;
}

function auditLog(req, action, { targetType = '', targetId = null, shopId = null, details = {} } = {}) {
  try {
    insert('audit_logs', {
      actor_user_id: req.user ? req.user.id : null,
      actor_email: req.user ? req.user.email : (details.actor || 'system'),
      action, target_type: targetType, target_id: targetId === null || targetId === undefined ? '' : String(targetId),
      shop_id: shopId || null, details_json: JSON.stringify(details),
      ip: (req.headers && (req.headers['x-forwarded-for'] || req.socket?.remoteAddress)) || '',
      bs_label: toBS(now()).label, created_at: now()
    });
  } catch (e) {
    console.error('[audit log error]', e.message);
  }
}

module.exports = {
  PLANS, FEATURE_CATALOG, PLAN_FEATURES, getSetting, setSetting, getPlans, getPlan,
  planFeatures, shopFeatures, hasFeature, shopMrr, nextSubscriptionInvoiceNumber, auditLog
};
