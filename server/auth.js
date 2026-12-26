const crypto = require('crypto');
const { get, all, insert, run, hashPassword, verifyPassword, now, slugify } = require('./db');
const { token, notify } = require('./util');

const COOKIE = 'shreem_sid';
const SESSION_DAYS = 30;

function parseCookies(header = '') {
  const out = {};
  String(header || '').split(';').forEach(part => {
    const i = part.indexOf('=');
    if (i > -1) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  });
  return out;
}

function setSessionCookie(res, tokenVal, maxAgeSec = SESSION_DAYS * 86400) {
  const req = res.req || {};
  const proto = req.headers && req.headers['x-forwarded-proto'];
  const secure = process.env.COOKIE_SECURE === 'true' || req.secure || proto === 'https';
  const parts = [`${COOKIE}=${tokenVal}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAgeSec}`];
  if (secure) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function createSession(userId, res) {
  const t = token(32);
  const exp = new Date(Date.now() + SESSION_DAYS * 86400 * 1000).toISOString();
  insert('sessions', { token: t, user_id: userId, expires_at: exp, created_at: now() });
  setSessionCookie(res, t);
  return t;
}

function ensureDefaultShop(user, shopName) {
  const owned = all('SELECT s.* FROM shops s JOIN shop_members m ON m.shop_id = s.id WHERE m.user_id = ? ORDER BY s.id ASC', user.id);
  if (owned.length && !shopName) return owned[0];
  if (owned.length && shopName && owned.some(s => s.name.toLowerCase() === shopName.toLowerCase())) return owned[0];

  const baseName = (shopName || `${user.name || user.email.split('@')[0]}'s Store`).trim();
  let slug = slugify(baseName).slice(0, 40) || 'shop';
  let n = 1, base = slug;
  while (get('SELECT id FROM shops WHERE slug = ?', slug)) slug = `${base}-${++n}`;

  let trialDays = 14, defaultPlan = 'growth';
  try {
    const { getSetting } = require('./saas-config');
    trialDays = Number(getSetting('default_trial_days', 14));
    defaultPlan = getSetting('default_plan', 'growth') || 'growth';
  } catch (_) {}
  const trialEnd = trialDays > 0 ? new Date(Date.now() + trialDays * 86400000).toISOString() : null;
  const sid = insert('shops', {
    owner_id: user.id, name: baseName, slug, contact_email: user.email, phone: user.phone || '',
    tagline: 'Made with love in Nepal', plan: defaultPlan,
    subscription_status: trialDays > 0 ? 'trial' : 'active', trial_ends_at: trialEnd, plan_expires_at: trialEnd,
    created_at: now()
  });
  insert('shop_members', { shop_id: sid, user_id: user.id, role: 'owner', permissions_json: '{}' });
  insert('products', {
    shop_id: sid, title: 'Sample Handmade Product', slug: 'sample-handmade-product',
    description: 'Replace this sample product with your own items from Dashboard → Products.',
    price: 999, compare_price: 1299, wholesale_price: 800, wholesale_min_qty: 10, stock: 50,
    sku: 'SAMPLE-1', images_json: JSON.stringify(['/product-art/sample-handmade-product.svg']), variants_json: '[]', status: 'active', featured: 1, created_at: now()
  });
  return get('SELECT * FROM shops WHERE id = ?', sid);
}

function userShops(userId) {
  return all(`SELECT s.*, m.role AS my_role FROM shops s
    JOIN shop_members m ON m.shop_id = s.id WHERE m.user_id = ? ORDER BY s.id ASC`, userId);
}

function attachUser(req, res, next) {
  const cookies = parseCookies(req.headers.cookie || '');
  req.cookies = cookies;
  req.user = null;
  req.shop = null;
  const sid = cookies[COOKIE];
  if (sid) {
    const sess = get('SELECT * FROM sessions WHERE token = ?', sid);
    if (sess && sess.expires_at > now()) {
      const u = get('SELECT id, email, name, phone, is_superadmin, status, created_at FROM users WHERE id = ?', sess.user_id);
      if (u && (u.status || 'active') === 'active') req.user = u;
    } else if (sess) {
      run('DELETE FROM sessions WHERE token = ?', sid);
    }
  }
  next();
}

function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Authentication required. Please log in.', code: 'AUTH_REQUIRED' });
  next();
}

function requireAuthPage(req, res, next) {
  if (!req.user) {
    const nextUrl = encodeURIComponent(req.originalUrl || '/dashboard');
    return res.redirect(`/login?next=${nextUrl}`);
  }
  next();
}

function requireSuperadmin(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Platform superadmin login required.' });
  if (!req.user.is_superadmin) return res.status(403).json({ error: 'Platform superadmin access required.', code: 'SUPERADMIN_ONLY' });
  next();
}

function requireSuperadminPage(req, res, next) {
  if (!req.user) {
    const nextUrl = encodeURIComponent(req.originalUrl || '/saas');
    return res.redirect(`/login?next=${nextUrl}`);
  }
  if (!req.user.is_superadmin) {
    return res.status(403).send('<!doctype html><meta charset="utf-8"><link rel="icon" href="/shreem-mark.svg"><body style="font-family:Georgia,serif;background:#F6F3EC;color:#1C1B18;padding:60px;text-align:center"><div style="max-width:440px;margin:auto;background:#FFFDF8;padding:36px;border:1px solid #DFD9CC;border-top:2px solid #C94F7C"><img src="/shreem-mark.svg" alt="SHREEM" style="width:44px;height:44px;margin:0 auto 16px"><h2 style="margin:0 0 10px;font-weight:600">Superadmin access only</h2><p style="color:#838075;font-family:system-ui,sans-serif;font-size:14px;line-height:1.6">Yo panel SHREEM platform owner ko lagi ho. Tapaaiko merchant account le access garna sakdaina.</p><a href="/dashboard" style="display:inline-block;margin-top:14px;background:#C94F7C;color:#FFFDF8;font-family:system-ui,sans-serif;font-size:13px;font-weight:600;padding:10px 18px;border-radius:4px;text-decoration:none">Back to My Dashboard</a></div></body>');
  }
  next();
}

function requireShop(roles = null) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Please log in first.' });
    const shops = userShops(req.user.id);
    let shop = null;
    const wantId = Number(req.headers['x-shop-id'] || req.query.shopId || (req.body && req.body.shopId));
    if (req.user.is_superadmin) {
      if (wantId) {
        shop = shops.find(s => s.id === wantId) || get('SELECT *, \'owner\' AS my_role FROM shops WHERE id = ?', wantId);
        if (shop && !shop.my_role) shop.my_role = 'owner';
      } else if (!shop && shops.length) {
        shop = shops[0];
      } else if (!shop) {
        shop = get("SELECT *, 'owner' AS my_role FROM shops ORDER BY id ASC LIMIT 1");
      }
      if (!shop) return res.status(400).json({ error: 'No shop exists on platform yet.' });
      if (roles && shop.my_role !== 'owner' && !roles.includes(shop.my_role)) shop.my_role = 'owner';
      req.shop = shop;
      req.shops = shops;
      return next();
    }
    if (!shops.length) return res.status(400).json({ error: 'No shop found for this account.' });
    if (wantId) shop = shops.find(s => s.id === wantId);
    if (!shop) shop = shops[0];
    if (roles && !roles.includes(shop.my_role)) {
      return res.status(403).json({ error: `Your role (${shop.my_role}) does not allow this action.` });
    }
    req.shop = shop;
    req.shops = shops;
    next();
  };
}

function registerAuthRoutes(router) {
  router.post('/api/auth/register', (req, res) => {
    try {
      const { name, email, password, phone, shopName } = req.body || {};
      try {
        const { getSetting } = require('./saas-config');
        if (!getSetting('allow_signup', true)) return res.status(403).json({ error: 'Public signup is temporarily closed by platform admin. Contact support.' });
      } catch (_) {}
      const cleanEmail = String(email || '').trim().toLowerCase();
      if (!cleanEmail || !cleanEmail.includes('@')) return res.status(400).json({ error: 'Enter a valid email address.' });
      if (!password || String(password).length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters.' });
      if (get('SELECT id FROM users WHERE email = ?', cleanEmail)) return res.status(409).json({ error: 'An account with this email already exists. Please log in.' });

      const uid = insert('users', { email: cleanEmail, password_hash: hashPassword(password), name: name || cleanEmail.split('@')[0], phone: phone || '', created_at: now() });
      const user = get('SELECT id, email, name, phone FROM users WHERE id = ?', uid);
      const shop = ensureDefaultShop(user, shopName);
      createSession(user.id, res);
      res.json({ ok: true, user, shop, shops: userShops(user.id) });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  router.post('/api/auth/login', (req, res) => {
    try {
      const { email, password } = req.body || {};
      const cleanEmail = String(email || '').trim().toLowerCase();
      const u = get('SELECT * FROM users WHERE email = ?', cleanEmail);
      if (!u || !verifyPassword(password, u.password_hash)) {
        const hint = process.env.NODE_ENV === 'production' ? '' : ' Try demo@shreem.local / demo1234 or OTP login.';
        return res.status(401).json({ error: 'Invalid email or password.' + hint });
      }
      if ((u.status || 'active') !== 'active') return res.status(403).json({ error: 'Your account has been suspended by platform admin. Contact support.' });
      run('UPDATE users SET last_login_at = ? WHERE id = ?', now(), u.id);
      createSession(u.id, res);
      const user = get('SELECT id, email, name, phone, is_superadmin FROM users WHERE id = ?', u.id);
      let shop = userShops(u.id)[0] || null;
      if (!shop && !u.is_superadmin) shop = ensureDefaultShop(user);
      res.json({ ok: true, user, shop, shops: userShops(u.id) });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  router.post('/api/auth/otp/request', (req, res) => {
    const email = String((req.body && req.body.email) || '').trim().toLowerCase();
    if (!email || !email.includes('@')) return res.status(400).json({ error: 'Enter a valid email address.' });
    const code = String(crypto.randomInt(100000, 999999));
    insert('otp_codes', { email, code, purpose: 'login', expires_at: new Date(Date.now() + 10 * 60000).toISOString(), used: 0, created_at: now() });
    insert('outbox_emails', { to_email: email, subject: `${code} is your SHREEM verification code`, body: `Your login OTP is ${code}. Valid for 10 minutes.`, kind: 'otp', created_at: now() });
    // Sandbox/dev mode: email is delivered to local Outbox and surfaced so testing works without SMTP credentials.
    const smtpConfigured = !!process.env.SMTP_HOST;
    res.json({
      ok: true, delivery: smtpConfigured ? 'email' : 'sandbox-outbox',
      message: smtpConfigured ? 'Verification code sent to your email.' : 'Sandbox mode: code generated below (also saved in Email Outbox in Settings).',
      ...(smtpConfigured ? {} : { devCode: code })
    });
  });

  router.post('/api/auth/otp/verify', (req, res) => {
    const { email, code, shopName } = req.body || {};
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanCode = String(code || '').trim();
    const row = get('SELECT * FROM otp_codes WHERE email = ? AND code = ? AND used = 0 ORDER BY id DESC LIMIT 1', cleanEmail, cleanCode);
    if (!row || row.expires_at < now()) return res.status(401).json({ error: 'Invalid or expired verification code.' });
    run('UPDATE otp_codes SET used = 1 WHERE id = ?', row.id);

    let u = get('SELECT * FROM users WHERE email = ?', cleanEmail);
    if (u && (u.status || 'active') !== 'active') return res.status(403).json({ error: 'Your account has been suspended by platform admin.' });
    if (!u) {
      try {
        const { getSetting } = require('./saas-config');
        if (!getSetting('allow_signup', true)) return res.status(403).json({ error: 'Public signup is temporarily closed by platform admin.' });
      } catch (_) {}
      const uid = insert('users', { email: cleanEmail, password_hash: hashPassword(token(12)), name: cleanEmail.split('@')[0], created_at: now() });
      u = get('SELECT * FROM users WHERE id = ?', uid);
    }
    createSession(u.id, res);
    const user = get('SELECT id, email, name, phone FROM users WHERE id = ?', u.id);
    const shop = ensureDefaultShop(user, shopName);
    res.json({ ok: true, user, shop, shops: userShops(u.id) });
  });

  // Google OAuth2 — real flow when env keys exist
  router.get('/api/auth/google', (req, res) => {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    const redirectUri = process.env.GOOGLE_REDIRECT_URI || `${req.protocol}://${req.get('host')}/api/auth/google/callback`;
    if (!clientId) {
      return res.redirect('/login?oauth=google_unconfigured');
    }
    const state = token(16);
    const url = `https://accounts.google.com/o/oauth2/v2/auth?client_id=${encodeURIComponent(clientId)}&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=code&scope=openid%20email%20profile&state=${state}&prompt=select_account`;
    res.redirect(url);
  });

  router.get('/api/auth/google/callback', async (req, res) => {
    try {
      const clientId = process.env.GOOGLE_CLIENT_ID;
      const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
      if (!clientId || !clientSecret) return res.redirect('/login?oauth=google_unconfigured');
      const code = String(req.query.code || '');
      const redirectUri = process.env.GOOGLE_REDIRECT_URI || `${req.protocol}://${req.get('host')}/api/auth/google/callback`;
      const r = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: 'authorization_code' })
      });
      const data = await r.json();
      if (!data.access_token) return res.redirect('/login?oauth=google_failed');
      const ur = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', { headers: { Authorization: `Bearer ${data.access_token}` } });
      const profile = await ur.json();
      const email = String(profile.email || '').toLowerCase();
      if (!email) return res.redirect('/login?oauth=google_failed');
      let u = get('SELECT * FROM users WHERE email = ?', email);
      if (!u) {
        const uid = insert('users', { email, password_hash: hashPassword(token(16)), name: profile.name || email.split('@')[0], created_at: now() });
        u = get('SELECT * FROM users WHERE id = ?', uid);
      }
      createSession(u.id, res);
      const user = get('SELECT id, email, name, phone FROM users WHERE id = ?', u.id);
      ensureDefaultShop(user);
      res.redirect('/dashboard');
    } catch (e) {
      res.redirect('/login?oauth=google_failed');
    }
  });

  router.post('/api/auth/logout', (req, res) => {
    const sid = req.cookies && req.cookies[COOKIE];
    if (sid) run('DELETE FROM sessions WHERE token = ?', sid);
    setSessionCookie(res, '', 0);
    res.json({ ok: true });
  });

  router.get('/api/auth/me', (req, res) => {
    if (!req.user) return res.json({ user: null });
    const shops = userShops(req.user.id);
    res.json({ user: req.user, shops, defaultShopId: shops[0] ? shops[0].id : null });
  });

  router.get('/api/auth/outbox', requireAuth, (req, res) => {
    const rows = all('SELECT * FROM outbox_emails ORDER BY id DESC LIMIT 30');
    res.json({ emails: rows });
  });
}

module.exports = {
  COOKIE, parseCookies, setSessionCookie, createSession, ensureDefaultShop,
  userShops, attachUser, requireAuth, requireAuthPage, requireSuperadmin, requireSuperadminPage, requireShop, registerAuthRoutes
};
