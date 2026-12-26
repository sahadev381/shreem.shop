// SHREEM production hardening: security headers, auth rate limiting, health checks.
const { get } = require('./db');

const HITS = new Map(); // key -> { count, resetAt }

function rateLimit({ windowMs = 10 * 60 * 1000, max = 60, key = 'global', message = 'Too many attempts. Please try again shortly.' } = {}) {
  return (req, res, next) => {
    const now = Date.now();
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const id = `${key}:${ip}`;
    let e = HITS.get(id);
    if (!e || e.resetAt <= now) e = { count: 0, resetAt: now + windowMs };
    e.count++;
    HITS.set(id, e);
    if (HITS.size > 2000) for (const [k, v] of HITS) if (v.resetAt <= now) HITS.delete(k);
    if (e.count > max) {
      res.setHeader('Retry-After', String(Math.ceil((e.resetAt - now) / 1000)));
      return res.status(429).json({ error: message, code: 'RATE_LIMITED' });
    }
    next();
  };
}

function securityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
  res.setHeader('Content-Security-Policy', "frame-ancestors 'self'");
  const proto = req.headers['x-forwarded-proto'];
  if (req.secure || proto === 'https' || process.env.FORCE_HTTPS === 'true') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
}

function registerHealthRoute(app) {
  app.get('/api/health', (req, res) => {
    try {
      const shops = get('SELECT COUNT(*) AS n FROM shops');
      const products = get('SELECT COUNT(*) AS n FROM products');
      res.json({
        ok: true,
        service: 'SHREEM Commerce OS',
        version: '1.0.0',
        environment: process.env.NODE_ENV || 'development',
        uptimeSec: Math.round(process.uptime()),
        db: 'ok',
        shops: shops.n,
        products: products.n,
        timestamp: new Date().toISOString()
      });
    } catch (e) {
      res.status(503).json({ ok: false, db: 'error', error: e.message });
    }
  });
}

function productionWarning() {
  if ((process.env.NODE_ENV || '').toLowerCase() !== 'production') return;
  const warnings = [];
  if (!process.env.DEMO_PASSWORD) warnings.push('DEMO_PASSWORD is not set (demo@shreem.local still uses demo1234)');
  if (!process.env.SUPERADMIN_PASSWORD) warnings.push('SUPERADMIN_PASSWORD is not set (super@shreem.local still uses super1234)');
  if (!process.env.ESEWA_SECRET || process.env.ESEWA_SECRET === '8gBm/:&EnhH.1/q') warnings.push('eSewa is in sandbox mode');
  if (!process.env.KHALTI_SECRET_KEY) warnings.push('Khalti secret key is not configured');
  if (warnings.length) console.warn('  [production] ' + warnings.join('\n  [production] '));
}

module.exports = { rateLimit, securityHeaders, registerHealthRoute, productionWarning };
