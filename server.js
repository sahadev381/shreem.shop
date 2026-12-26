const fs = require('fs');
const path = require('path');

// Load .env (zero-dependency parser)
const envPath = path.join(__dirname, '.env');
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const idx = t.indexOf('=');
    if (idx === -1) continue;
    const key = t.slice(0, idx).trim();
    let val = t.slice(idx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) val = val.slice(1, -1);
    if (process.env[key] === undefined) process.env[key] = val;
  }
}

const express = require('express');
const { DATA_DIR } = require('./server/db');
const { attachUser, requireAuthPage, requireSuperadminPage, registerAuthRoutes } = require('./server/auth');
const { registerCoreRoutes } = require('./server/routes/core');
const { registerDeveloperRoutes } = require('./server/routes/developer');
const { registerPaymentRoutes } = require('./server/routes/payments');
const { registerCourierRoutes } = require('./server/routes/couriers');
const { registerPosRoutes } = require('./server/routes/pos');
const { registerKhataRoutes } = require('./server/routes/khata');
const { registerInnovationRoutes } = require('./server/routes/innovations');
const { registerStorefrontRoutes, shopForHost } = require('./server/routes/storefront');
const { registerSaasRoutes } = require('./server/routes/saas');
const { registerTemplateRoutes } = require('./server/routes/templates');
const { registerCustomThemeRoutes } = require('./server/routes/custom-themes');
const { hasFeature } = require('./server/saas-config');
const { storefrontHtml } = require('./server/views');
const { get, all } = require('./server/db');
const { securityHeaders, rateLimit, registerHealthRoute, productionWarning } = require('./server/production');

const app = express();
app.set('trust proxy', true);
app.disable('x-powered-by');
app.use(securityHeaders);
registerHealthRoute(app);

const authLimiter = rateLimit({ windowMs: 10 * 60 * 1000, max: 120, key: 'auth' });
const otpLimiter = rateLimit({ windowMs: 10 * 60 * 1000, max: 60, key: 'otp' });
app.use(['/api/auth/login', '/api/auth/register', '/api/auth/google'], authLimiter);
app.use(['/api/auth/otp/request', '/api/auth/otp/verify'], otpLimiter);

app.use(express.json({ limit: '12mb' }));
app.use(express.urlencoded({ extended: true, limit: '8mb' }));
app.use(attachUser);

// Custom-domain storefront resolution (point domain A/CNAME to this server)
app.use((req, res, next) => {
  if (req.path !== '/' && req.path !== '/index.html') return next();
  const shop = shopForHost(req.hostname);
  if (!shop) return next();
  const cats = all('SELECT * FROM categories WHERE shop_id = ? ORDER BY name', shop.id);
  const products = all("SELECT p.*, c.name AS category_name FROM products p LEFT JOIN categories c ON c.id = p.category_id WHERE p.shop_id = ? AND p.status = 'active' ORDER BY p.featured DESC, p.id DESC", shop.id)
    .map(p => ({
      id: p.id, title: p.title, slug: p.slug, description: p.description, description_np: p.description_np,
      price: p.price, compare_price: p.compare_price, wholesale_price: p.wholesale_price, wholesale_min_qty: p.wholesale_min_qty,
      stock: p.stock, track_stock: p.track_stock, images: JSON.parse(p.images_json || '[]'), variants: JSON.parse(p.variants_json || '[]'),
      category_id: p.category_id, category_name: p.category_name || '', tags: p.tags
    }));
  res.send(storefrontHtml({ ...shop, sections: JSON.parse(shop.sections_json || '{}') }, products, cats));
});

// Platform HTML page routes — override static mock pages from dist/
app.get(['/login', '/register'], (req, res) => res.sendFile(path.join(__dirname, 'platform', 'auth.html')));
app.get('/dashboard', requireAuthPage, (req, res) => res.sendFile(path.join(__dirname, 'platform', 'dashboard.html')));
app.get('/pos', requireAuthPage, (req, res) => res.sendFile(path.join(__dirname, 'platform', 'pos.html')));
app.get('/app', (req, res) => res.redirect(req.user ? '/dashboard' : '/login'));
app.get('/apps', (req, res) => res.redirect(req.user ? '/dashboard#developer' : '/login'));
app.get('/settings/domains', (req, res) => res.redirect(req.user ? '/dashboard#developer' : '/login'));
app.get(['/saas', '/saas-admin', '/admin'], requireSuperadminPage, (req, res) => res.sendFile(path.join(__dirname, 'platform', 'saas.html')));

// Plan / feature-flag enforcement for merchant dashboard endpoints (uses X-Shop-Id header)
const FEATURE_ROUTE_MAP = [
  ['/api/cod-shield', 'cod_shield'],
  ['/api/khata', 'khata'],
  ['/api/inbox', 'inbox_ai'],
  ['/api/live', 'live_studio'],
  ['/api/holds', 'live_studio'],
  ['/api/carts', 'live_studio'],
  ['/api/ai/copilot', 'copilot'],
  ['/api/ai/briefing', 'copilot'],
  ['/api/ai/product-copy', 'copilot'],
  ['/api/ai/theme-palette', 'copilot'],
  ['/api/ai/festival-campaign', 'copilot'],
  ['/api/affiliates', 'affiliates'],
  ['/api/api-keys', 'headless_api'],
  ['/api/webhooks', 'headless_api']
];
app.use((req, res, next) => {
  if (!req.path.startsWith('/api/')) return next();
  const hit = FEATURE_ROUTE_MAP.find(([prefix]) => req.path.startsWith(prefix));
  if (!hit) return next();
  const shopId = Number(req.headers['x-shop-id'] || req.query.shopId || (req.body && req.body.shopId));
  if (!shopId) return next();
  const shop = get('SELECT id, plan, features_json, status FROM shops WHERE id = ?', shopId);
  if (!shop) return next();
  if (!hasFeature(shop, hit[1])) {
    return res.status(403).json({ error: `Feature "${hit[1]}" is disabled on your current plan or by platform admin. Upgrade your plan or contact support.`, code: 'FEATURE_DISABLED', feature: hit[1] });
  }
  next();
});

// Register all API routes
registerAuthRoutes(app);
registerCoreRoutes(app);
registerDeveloperRoutes(app);
registerPaymentRoutes(app);
registerCourierRoutes(app);
registerPosRoutes(app);
registerKhataRoutes(app);
registerInnovationRoutes(app);
registerStorefrontRoutes(app);
registerTemplateRoutes(app);
registerCustomThemeRoutes(app);
registerSaasRoutes(app);

// Static files
app.use('/uploads', express.static(path.join(DATA_DIR, 'uploads'), { maxAge: '1h' }));
app.use('/examples', express.static(path.join(__dirname, 'examples')));
app.use(express.static(path.join(__dirname, 'platform')));
app.use(express.static(path.join(__dirname, 'dist'), { index: 'index.html', extensions: ['html'] }));

// JSON error handler for API routes (never crash server)
app.use((err, req, res, next) => {
  console.error('[server error]', req.method, req.path, err.message);
  if (res.headersSent) return next(err);
  res.status(err.status || 500).json({ error: err.message || 'Internal server error' });
});

const PORT = Number(process.env.PORT || 3000);
if (require.main === module) {
  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log('');
    console.log('  ╔══════════════════════════════════════════════════════╗');
    console.log('  ║        SHREEM — Full-Stack Commerce OS          ║');
    console.log('  ╚══════════════════════════════════════════════════════╝');
    console.log(`  Server running at:   http://localhost:${PORT}`);
    console.log(`  Environment:         ${process.env.NODE_ENV || 'development'}`);
    console.log(`  Health check:        http://localhost:${PORT}/api/health`);
    console.log(`  Merchant dashboard:  http://localhost:${PORT}/dashboard`);
    console.log(`  Demo shop login:     demo@shreem.local  /  ${process.env.DEMO_PASSWORD ? '***' : 'demo1234'}`);
    console.log(`  SaaS Super Admin:    http://localhost:${PORT}/saas  (super@shreem.local / ${process.env.SUPERADMIN_PASSWORD ? '***' : 'super1234'})`);
    console.log(`  Live demo store:     http://localhost:${PORT}/s/himalayan`);
    console.log(`  Counter POS:         http://localhost:${PORT}/pos`);
    console.log(`  Payment mode:        Sandbox + Live-ready adapters`);
    console.log('');
    productionWarning();
  });
  const shutdown = () => {
    console.log('[SHREEM] Shutting down gracefully…');
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

module.exports = { app, PORT };
