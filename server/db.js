const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');
const { toBS, phoneHash } = require('./lib/nepali');

const DATA_DIR = path.join(__dirname, '..', 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(path.join(DATA_DIR, 'uploads'), { recursive: true });

const DB_FILE = process.env.DB_FILE || path.join(DATA_DIR, 'shreem.db');
const sqlite = new DatabaseSync(DB_FILE);
sqlite.exec('PRAGMA journal_mode = WAL;');
sqlite.exec('PRAGMA foreign_keys = ON;');

function clean(v) {
  if (v === undefined) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  return v;
}
const now = () => new Date().toISOString();

const rawRun = (sql, ...params) => sqlite.prepare(sql).run(...params.map(clean));
const run = (sql, ...params) => rawRun(sql, ...params);
const get = (sql, ...params) => sqlite.prepare(sql).get(...params.map(clean));
const all = (sql, ...params) => sqlite.prepare(sql).all(...params.map(clean));
const exec = (sql) => sqlite.exec(sql);

function insert(table, obj) {
  const keys = Object.keys(obj);
  const sql = `INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`;
  const info = run(sql, ...keys.map((k) => obj[k]));
  return Number(info.lastInsertRowid);
}

function update(table, whereSql, whereParams, obj) {
  const keys = Object.keys(obj);
  if (!keys.length) return;
  const sql = `UPDATE ${table} SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE ${whereSql}`;
  return run(sql, ...keys.map((k) => obj[k]), ...whereParams);
}

function tx(fn) {
  exec('BEGIN');
  try {
    const out = fn();
    exec('COMMIT');
    return out;
  } catch (e) {
    try {
      exec('ROLLBACK');
    } catch (_) {}
    throw e;
  }
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, key] = stored.split(':');
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(key, 'hex'));
}

function initSchema() {
  exec(`
 CREATE TABLE IF NOT EXISTS users (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 email TEXT UNIQUE COLLATE NOCASE NOT NULL,
 password_hash TEXT NOT NULL DEFAULT '',
 name TEXT NOT NULL DEFAULT '',
 phone TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL
 );
 CREATE TABLE IF NOT EXISTS sessions (
 token TEXT PRIMARY KEY,
 user_id INTEGER NOT NULL,
 expires_at TEXT NOT NULL,
 created_at TEXT NOT NULL
 );
 CREATE TABLE IF NOT EXISTS otp_codes (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 email TEXT NOT NULL,
 code TEXT NOT NULL,
 purpose TEXT NOT NULL DEFAULT 'login',
 expires_at TEXT NOT NULL,
 used INTEGER NOT NULL DEFAULT 0,
 created_at TEXT NOT NULL
 );
 CREATE TABLE IF NOT EXISTS outbox_emails (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 to_email TEXT NOT NULL,
 subject TEXT NOT NULL,
 body TEXT NOT NULL,
 kind TEXT NOT NULL DEFAULT 'system',
 created_at TEXT NOT NULL
 );
 CREATE TABLE IF NOT EXISTS shops (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 owner_id INTEGER NOT NULL,
 name TEXT NOT NULL,
 slug TEXT UNIQUE NOT NULL,
 tagline TEXT NOT NULL DEFAULT '',
 description TEXT NOT NULL DEFAULT '',
 logo_url TEXT NOT NULL DEFAULT '',
 banner_url TEXT NOT NULL DEFAULT '',
  theme_id TEXT NOT NULL DEFAULT 'terra',
  primary_color TEXT NOT NULL DEFAULT '#C94F7C',
  secondary_color TEXT NOT NULL DEFAULT '#1D1C19',
 font_family TEXT NOT NULL DEFAULT 'Geist',
 layout_json TEXT NOT NULL DEFAULT '{}',
 status TEXT NOT NULL DEFAULT 'active',
 currency TEXT NOT NULL DEFAULT 'NPR',
 default_lang TEXT NOT NULL DEFAULT 'en',
 pan_number TEXT NOT NULL DEFAULT '',
 vat_enabled INTEGER NOT NULL DEFAULT 1,
 vat_rate REAL NOT NULL DEFAULT 13,
 cod_advance REAL NOT NULL DEFAULT 0,
 cod_verify_required INTEGER NOT NULL DEFAULT 1,
 cod_auto_hold INTEGER NOT NULL DEFAULT 1,
 cod_risk_block REAL NOT NULL DEFAULT 75,
 manual_qr_url TEXT NOT NULL DEFAULT '',
 manual_qr_name TEXT NOT NULL DEFAULT '',
 payment_mode TEXT NOT NULL DEFAULT 'sandbox',
 plan TEXT NOT NULL DEFAULT 'growth',
 plan_expires_at TEXT,
 address TEXT NOT NULL DEFAULT '',
 district TEXT NOT NULL DEFAULT 'Kathmandu',
 phone TEXT NOT NULL DEFAULT '',
 contact_email TEXT NOT NULL DEFAULT '',
 announcement TEXT NOT NULL DEFAULT 'Free delivery inside Kathmandu Valley on orders above Rs 5,000!',
 free_shipping_threshold REAL NOT NULL DEFAULT 5000,
 affiliate_enabled INTEGER NOT NULL DEFAULT 1,
 affiliate_rate REAL NOT NULL DEFAULT 8,
 sections_json TEXT NOT NULL DEFAULT '{}',
 created_at TEXT NOT NULL
 );
 CREATE TABLE IF NOT EXISTS shop_members (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 shop_id INTEGER NOT NULL,
 user_id INTEGER NOT NULL,
 role TEXT NOT NULL DEFAULT 'owner',
 permissions_json TEXT NOT NULL DEFAULT '{}',
 UNIQUE(shop_id, user_id)
 );
 CREATE TABLE IF NOT EXISTS categories (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 shop_id INTEGER NOT NULL,
 name TEXT NOT NULL,
 slug TEXT NOT NULL
 );
 CREATE TABLE IF NOT EXISTS products (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 shop_id INTEGER NOT NULL,
 category_id INTEGER,
 title TEXT NOT NULL,
 slug TEXT NOT NULL,
 description TEXT NOT NULL DEFAULT '',
 description_np TEXT NOT NULL DEFAULT '',
 price REAL NOT NULL DEFAULT 0,
 compare_price REAL NOT NULL DEFAULT 0,
 wholesale_price REAL NOT NULL DEFAULT 0,
 wholesale_min_qty INTEGER NOT NULL DEFAULT 10,
 cost_price REAL NOT NULL DEFAULT 0,
 sku TEXT NOT NULL DEFAULT '',
 barcode TEXT NOT NULL DEFAULT '',
 stock INTEGER NOT NULL DEFAULT 0,
 low_stock_threshold INTEGER NOT NULL DEFAULT 5,
 track_stock INTEGER NOT NULL DEFAULT 1,
 images_json TEXT NOT NULL DEFAULT '[]',
 variants_json TEXT NOT NULL DEFAULT '[]',
 tags TEXT NOT NULL DEFAULT '',
 status TEXT NOT NULL DEFAULT 'active',
 featured INTEGER NOT NULL DEFAULT 0,
 sold_count INTEGER NOT NULL DEFAULT 0,
 created_at TEXT NOT NULL
 );
 CREATE INDEX IF NOT EXISTS idx_products_shop ON products(shop_id);
 CREATE TABLE IF NOT EXISTS customers (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 shop_id INTEGER NOT NULL,
 name TEXT NOT NULL,
 phone TEXT NOT NULL,
 email TEXT NOT NULL DEFAULT '',
 address TEXT NOT NULL DEFAULT '',
 district TEXT NOT NULL DEFAULT '',
 city TEXT NOT NULL DEFAULT '',
 notes TEXT NOT NULL DEFAULT '',
 tags TEXT NOT NULL DEFAULT '',
 credit_limit REAL NOT NULL DEFAULT 10000,
 order_count INTEGER NOT NULL DEFAULT 0,
 total_spent REAL NOT NULL DEFAULT 0,
 created_at TEXT NOT NULL,
 UNIQUE(shop_id, phone)
 );
 CREATE TABLE IF NOT EXISTS orders (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 shop_id INTEGER NOT NULL,
 order_number TEXT UNIQUE NOT NULL,
 customer_id INTEGER,
 channel TEXT NOT NULL DEFAULT 'online',
 status TEXT NOT NULL DEFAULT 'pending',
 payment_method TEXT NOT NULL DEFAULT 'cod',
 payment_status TEXT NOT NULL DEFAULT 'unpaid',
 subtotal REAL NOT NULL DEFAULT 0,
 discount REAL NOT NULL DEFAULT 0,
 coupon_code TEXT NOT NULL DEFAULT '',
 shipping_charge REAL NOT NULL DEFAULT 0,
 tax REAL NOT NULL DEFAULT 0,
 total REAL NOT NULL DEFAULT 0,
 advance_required REAL NOT NULL DEFAULT 0,
 advance_paid REAL NOT NULL DEFAULT 0,
 amount_paid REAL NOT NULL DEFAULT 0,
 due_amount REAL NOT NULL DEFAULT 0,
 currency TEXT NOT NULL DEFAULT 'NPR',
 lang TEXT NOT NULL DEFAULT 'en',
 cod_risk_score REAL NOT NULL DEFAULT 0,
 cod_risk_level TEXT NOT NULL DEFAULT 'low',
 cod_verified INTEGER NOT NULL DEFAULT 0,
 confirm_token TEXT NOT NULL DEFAULT '',
 shipping_name TEXT NOT NULL DEFAULT '',
 shipping_phone TEXT NOT NULL DEFAULT '',
 shipping_address TEXT NOT NULL DEFAULT '',
 shipping_district TEXT NOT NULL DEFAULT 'Kathmandu',
 courier TEXT NOT NULL DEFAULT '',
 tracking_id TEXT NOT NULL DEFAULT '',
 tracking_status TEXT NOT NULL DEFAULT '',
 tracking_json TEXT NOT NULL DEFAULT '[]',
 affiliate_id INTEGER,
 notes TEXT NOT NULL DEFAULT '',
 source_ref TEXT NOT NULL DEFAULT '',
 bs_iso TEXT NOT NULL DEFAULT '',
 bs_label TEXT NOT NULL DEFAULT '',
 invoice_number TEXT NOT NULL DEFAULT '',
 stock_released INTEGER NOT NULL DEFAULT 0,
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL
 );
 CREATE INDEX IF NOT EXISTS idx_orders_shop ON orders(shop_id);
 CREATE TABLE IF NOT EXISTS order_items (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 order_id INTEGER NOT NULL,
 product_id INTEGER,
 title TEXT NOT NULL,
 variant TEXT NOT NULL DEFAULT '',
 price REAL NOT NULL,
 qty INTEGER NOT NULL,
 total REAL NOT NULL,
 image TEXT NOT NULL DEFAULT ''
 );
 CREATE TABLE IF NOT EXISTS payments (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 shop_id INTEGER NOT NULL,
 order_id INTEGER,
 method TEXT NOT NULL,
 txn_uuid TEXT NOT NULL DEFAULT '',
 pidx TEXT NOT NULL DEFAULT '',
 gateway_ref TEXT NOT NULL DEFAULT '',
 amount REAL NOT NULL DEFAULT 0,
 purpose TEXT NOT NULL DEFAULT 'order',
 status TEXT NOT NULL DEFAULT 'pending',
 mode TEXT NOT NULL DEFAULT 'sandbox',
 raw_json TEXT NOT NULL DEFAULT '{}',
 verified_at TEXT,
 created_at TEXT NOT NULL
 );
 CREATE TABLE IF NOT EXISTS khata_entries (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 shop_id INTEGER NOT NULL,
 customer_id INTEGER NOT NULL,
 order_id INTEGER,
 type TEXT NOT NULL,
 amount REAL NOT NULL,
 balance_after REAL NOT NULL,
 note TEXT NOT NULL DEFAULT '',
 due_date TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL
 );
 CREATE TABLE IF NOT EXISTS carts_holds (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 shop_id INTEGER NOT NULL,
 token TEXT UNIQUE NOT NULL,
 items_json TEXT NOT NULL DEFAULT '[]',
 customer_name TEXT NOT NULL DEFAULT '',
 customer_phone TEXT NOT NULL DEFAULT '',
 note TEXT NOT NULL DEFAULT '',
 source TEXT NOT NULL DEFAULT 'link',
 expires_at TEXT NOT NULL,
 used INTEGER NOT NULL DEFAULT 0,
 created_at TEXT NOT NULL
 );
 CREATE TABLE IF NOT EXISTS coupons (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 shop_id INTEGER NOT NULL,
 code TEXT NOT NULL,
 type TEXT NOT NULL DEFAULT 'percent',
 value REAL NOT NULL DEFAULT 0,
 min_order REAL NOT NULL DEFAULT 0,
 max_uses INTEGER NOT NULL DEFAULT 0,
 used_count INTEGER NOT NULL DEFAULT 0,
 expires_at TEXT NOT NULL DEFAULT '',
 active INTEGER NOT NULL DEFAULT 1
 );
 CREATE TABLE IF NOT EXISTS inbox_messages (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 shop_id INTEGER NOT NULL,
 platform TEXT NOT NULL DEFAULT 'messenger',
 external_id TEXT NOT NULL DEFAULT '',
 sender_name TEXT NOT NULL DEFAULT '',
 sender_handle TEXT NOT NULL DEFAULT '',
 message TEXT NOT NULL,
 intent TEXT NOT NULL DEFAULT 'general',
 matched_product_id INTEGER,
 ai_reply TEXT NOT NULL DEFAULT '',
 status TEXT NOT NULL DEFAULT 'new',
 hold_token TEXT NOT NULL DEFAULT '',
 order_id INTEGER,
 created_at TEXT NOT NULL
 );
 CREATE TABLE IF NOT EXISTS affiliates (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 shop_id INTEGER NOT NULL,
 code TEXT UNIQUE NOT NULL,
 name TEXT NOT NULL,
 phone TEXT NOT NULL DEFAULT '',
 commission_rate REAL NOT NULL DEFAULT 8,
 status TEXT NOT NULL DEFAULT 'active',
 balance_earned REAL NOT NULL DEFAULT 0,
 total_paid REAL NOT NULL DEFAULT 0,
 clicks INTEGER NOT NULL DEFAULT 0,
 created_at TEXT NOT NULL
 );
 CREATE TABLE IF NOT EXISTS affiliate_conversions (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 affiliate_id INTEGER NOT NULL,
 order_id INTEGER NOT NULL,
 commission REAL NOT NULL,
 status TEXT NOT NULL DEFAULT 'pending',
 created_at TEXT NOT NULL
 );
 CREATE TABLE IF NOT EXISTS domains (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 shop_id INTEGER NOT NULL,
 domain TEXT UNIQUE NOT NULL,
 verified INTEGER NOT NULL DEFAULT 0,
 status TEXT NOT NULL DEFAULT 'pending_dns',
 verification_token TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL
 );
 CREATE TABLE IF NOT EXISTS api_keys (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 shop_id INTEGER NOT NULL,
 name TEXT NOT NULL,
 prefix TEXT NOT NULL,
 key_hash TEXT NOT NULL,
 scopes TEXT NOT NULL DEFAULT 'read',
 expires_at TEXT NOT NULL DEFAULT '',
 revoked INTEGER NOT NULL DEFAULT 0,
 last_used_at TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL
 );
 CREATE TABLE IF NOT EXISTS webhooks (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 shop_id INTEGER NOT NULL,
 url TEXT NOT NULL,
 events TEXT NOT NULL DEFAULT 'order.created',
 secret TEXT NOT NULL,
 active INTEGER NOT NULL DEFAULT 1,
 created_at TEXT NOT NULL
 );
 CREATE TABLE IF NOT EXISTS webhook_logs (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 webhook_id INTEGER NOT NULL,
 event TEXT NOT NULL,
 payload_json TEXT NOT NULL,
 status_code INTEGER NOT NULL DEFAULT 0,
 ok INTEGER NOT NULL DEFAULT 0,
 error TEXT NOT NULL DEFAULT '',
 duration_ms INTEGER NOT NULL DEFAULT 0,
 created_at TEXT NOT NULL
 );
 CREATE TABLE IF NOT EXISTS risk_events (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 phone_hash TEXT NOT NULL,
 shop_id INTEGER,
 order_id INTEGER,
 kind TEXT NOT NULL,
 created_at TEXT NOT NULL
 );
 CREATE INDEX IF NOT EXISTS idx_risk_hash ON risk_events(phone_hash);
 CREATE TABLE IF NOT EXISTS pos_shifts (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 shop_id INTEGER NOT NULL,
 opened_by INTEGER,
 opened_at TEXT NOT NULL,
 closed_at TEXT,
 opening_cash REAL NOT NULL DEFAULT 0,
 closing_cash REAL NOT NULL DEFAULT 0,
 counted_cash REAL NOT NULL DEFAULT 0,
 expected_cash REAL NOT NULL DEFAULT 0,
 sales_total REAL NOT NULL DEFAULT 0,
 order_count INTEGER NOT NULL DEFAULT 0,
 status TEXT NOT NULL DEFAULT 'open'
 );
 CREATE TABLE IF NOT EXISTS notifications (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 shop_id INTEGER NOT NULL,
 type TEXT NOT NULL DEFAULT 'info',
 title TEXT NOT NULL,
 body TEXT NOT NULL DEFAULT '',
 link TEXT NOT NULL DEFAULT '',
 read INTEGER NOT NULL DEFAULT 0,
 created_at TEXT NOT NULL
 );
 CREATE TABLE IF NOT EXISTS blog_posts (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 slug TEXT UNIQUE NOT NULL,
 title TEXT NOT NULL,
 excerpt TEXT NOT NULL DEFAULT '',
 body TEXT NOT NULL DEFAULT '',
 tag TEXT NOT NULL DEFAULT 'Guides',
 read_minutes INTEGER NOT NULL DEFAULT 4,
 published_at TEXT NOT NULL
 );
 CREATE TABLE IF NOT EXISTS platform_settings (
 key TEXT PRIMARY KEY,
 value_json TEXT NOT NULL DEFAULT '{}',
 updated_at TEXT NOT NULL
 );
 CREATE TABLE IF NOT EXISTS subscription_invoices (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 invoice_number TEXT UNIQUE NOT NULL,
 shop_id INTEGER NOT NULL,
 plan TEXT NOT NULL,
 period TEXT NOT NULL DEFAULT 'monthly',
 amount REAL NOT NULL DEFAULT 0,
 discount REAL NOT NULL DEFAULT 0,
 total REAL NOT NULL DEFAULT 0,
 status TEXT NOT NULL DEFAULT 'pending',
 method TEXT NOT NULL DEFAULT '',
 coupon_code TEXT NOT NULL DEFAULT '',
 due_at TEXT NOT NULL DEFAULT '',
 paid_at TEXT NOT NULL DEFAULT '',
 bs_label TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL
 );
 CREATE TABLE IF NOT EXISTS saas_coupons (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 code TEXT UNIQUE NOT NULL,
 percent_off REAL NOT NULL DEFAULT 10,
 max_uses INTEGER NOT NULL DEFAULT 0,
 used_count INTEGER NOT NULL DEFAULT 0,
 active INTEGER NOT NULL DEFAULT 1,
 expires_at TEXT NOT NULL DEFAULT '',
 note TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL
 );
 CREATE TABLE IF NOT EXISTS announcements (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 title TEXT NOT NULL,
 body TEXT NOT NULL DEFAULT '',
 kind TEXT NOT NULL DEFAULT 'info',
 audience TEXT NOT NULL DEFAULT 'all',
 shop_id INTEGER,
 active INTEGER NOT NULL DEFAULT 1,
 created_by TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL
 );
 CREATE TABLE IF NOT EXISTS support_tickets (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 shop_id INTEGER NOT NULL,
 user_id INTEGER,
 subject TEXT NOT NULL,
 category TEXT NOT NULL DEFAULT 'general',
 priority TEXT NOT NULL DEFAULT 'normal',
 status TEXT NOT NULL DEFAULT 'open',
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 bs_label TEXT NOT NULL DEFAULT ''
 );
 CREATE TABLE IF NOT EXISTS ticket_replies (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 ticket_id INTEGER NOT NULL,
 author_user_id INTEGER,
 author_name TEXT NOT NULL DEFAULT '',
 is_staff INTEGER NOT NULL DEFAULT 0,
 body TEXT NOT NULL,
 created_at TEXT NOT NULL
 );
 CREATE TABLE IF NOT EXISTS audit_logs (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 actor_user_id INTEGER,
 actor_email TEXT NOT NULL DEFAULT '',
 action TEXT NOT NULL,
 target_type TEXT NOT NULL DEFAULT '',
 target_id TEXT NOT NULL DEFAULT '',
 shop_id INTEGER,
 details_json TEXT NOT NULL DEFAULT '{}',
 ip TEXT NOT NULL DEFAULT '',
 bs_label TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL
 );
 `);

  const ensureColumn = (table, col, defSql) => {
    const cols = all(`PRAGMA table_info(${table})`);
    if (!cols.some((c) => c.name === col)) exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${defSql}`);
  };
  ensureColumn('users', 'is_superadmin', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('users', 'status', "TEXT NOT NULL DEFAULT 'active'");
  ensureColumn('users', 'last_login_at', 'TEXT');
  ensureColumn('shops', 'features_json', "TEXT NOT NULL DEFAULT '{}'");
  ensureColumn('shops', 'subscription_status', "TEXT NOT NULL DEFAULT 'active'");
  ensureColumn('shops', 'billing_period', "TEXT NOT NULL DEFAULT 'monthly'");
  ensureColumn('shops', 'trial_ends_at', 'TEXT');
  ensureColumn('shops', 'subscription_discount_pct', 'REAL NOT NULL DEFAULT 0');
  ensureColumn('shops', 'internal_note', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('shops', 'template_id', "TEXT NOT NULL DEFAULT 'lotus'");
  ensureColumn('shops', 'custom_theme_id', 'INTEGER');
  ensureColumn('shops', 'theme_css', "TEXT NOT NULL DEFAULT ''");

  sqlite.exec(`
  CREATE TABLE IF NOT EXISTS shop_templates (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 shop_id INTEGER NOT NULL,
 template_id TEXT NOT NULL,
 source TEXT NOT NULL DEFAULT 'free',
 amount REAL NOT NULL DEFAULT 0,
 invoice_number TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL,
 UNIQUE(shop_id, template_id)
 );
 CREATE TABLE IF NOT EXISTS custom_themes (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 owner_shop_id INTEGER NOT NULL,
 created_by INTEGER NOT NULL,
 name TEXT NOT NULL,
 slug TEXT UNIQUE NOT NULL,
 category TEXT NOT NULL DEFAULT 'Custom',
 tier TEXT NOT NULL DEFAULT 'free',
 price REAL NOT NULL DEFAULT 0,
 tagline TEXT NOT NULL DEFAULT '',
 description TEXT NOT NULL DEFAULT '',
 best_for TEXT NOT NULL DEFAULT '',
 colors_json TEXT NOT NULL DEFAULT '{}',
 font TEXT NOT NULL DEFAULT 'DM Sans',
 hero TEXT NOT NULL DEFAULT 'editorial',
 grid TEXT NOT NULL DEFAULT 'standard',
 sections_json TEXT NOT NULL DEFAULT '{}',
 features_json TEXT NOT NULL DEFAULT '[]',
 custom_css TEXT NOT NULL DEFAULT '',
 custom_html TEXT NOT NULL DEFAULT '',
 status TEXT NOT NULL DEFAULT 'private',
 moderation TEXT NOT NULL DEFAULT 'pending',
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL
 );
 `);
}

function slugify(s) {
  return (
    String(s || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'item'
  );
}

function seedIfEmpty() {
  const count = get('SELECT COUNT(*) AS c FROM users').c;
  if (count > 0) return false;

  const ts = now();
  const uid = insert('users', {
    email: 'demo@shreem.local',
    password_hash: hashPassword(process.env.DEMO_PASSWORD || 'demo1234'),
    name: 'Aarav Shrestha',
    phone: '9851012345',
    created_at: ts,
  });

  const sid = insert('shops', {
    owner_id: uid,
    name: 'Himalayan Craft Nepal',
    slug: 'himalayan',
    tagline: 'Handcrafted in Nepal, delivered to your doorstep',
    description: 'Authentic Nepali lifestyle, handicraft and organic products — handmade by local artisans across Nepal.',
    theme_id: 'lotus',
    template_id: 'lotus',
    primary_color: '#C94F7C',
    secondary_color: '#1D1C19',
    pan_number: '609845231',
    vat_enabled: 1,
    vat_rate: 13,
    cod_advance: 200,
    cod_verify_required: 1,
    cod_auto_hold: 1,
    phone: '9851012345',
    contact_email: 'demo@shreem.local',
    address: 'Jhamsikhel, Lalitpur',
    district: 'Lalitpur',
    announcement: ' Dashain Offer: Use code DASHAIN10 for 10% OFF — Free valley delivery above Rs 5,000!',
    affiliate_enabled: 1,
    affiliate_rate: 10,
    created_at: ts,
    sections_json: JSON.stringify({
      hero: true,
      trustBadges: true,
      featured: true,
      categories: true,
      about: true,
      testimonials: true,
      newsletter: true,
    }),
  });
  insert('shop_members', { shop_id: sid, user_id: uid, role: 'owner', permissions_json: '{}' });
  insert('domains', {
    shop_id: sid,
    domain: 'himalayancraft.com.np',
    verified: 1,
    status: 'active',
    verification_token: 'shreem-verify-demo',
    created_at: ts,
  });

  const cats = {};
  for (const name of ['Handicrafts', 'Organic & Tea', 'Apparel', 'Home & Living']) {
    cats[name] = insert('categories', { shop_id: sid, name, slug: slugify(name) });
  }

  const seedProducts = [
    [
      'Pashmina Shawl — Himalayan Ivory',
      'Handicrafts',
      4800,
      5500,
      3800,
      8900,
      45,
      'Premium Grade A Nepali pashmina shawl hand-loomed in Pokhara. Soft, warm and naturally breathable — a timeless gift from the Himalayas.',
    ],
    [
      'Dhaka Topi Classic Bhadgau',
      'Apparel',
      950,
      1200,
      720,
      1200,
      130,
      'Authentic Palpali Dhaka Topi woven on traditional wooden looms. A symbol of Nepali pride for every festival and ceremony.',
    ],
    [
      'Ilám Orthodox Black Tea — 500g',
      'Organic & Tea',
      1450,
      1650,
      1050,
      1240,
      85,
      'Single-origin whole leaf black tea from high-elevation Ilam gardens. Smooth malty notes with a floral finish.',
    ],
    [
      'Thangka Mandala Wall Art 12x12',
      'Handicrafts',
      6200,
      7500,
      4900,
      5600,
      18,
      'Hand-painted Thangka-inspired mandala by Newar master artists of Patan. Natural mineral pigments on cotton canvas.',
    ],
    [
      'Handmade Nepali Paper Lamp',
      'Home & Living',
      1650,
      1950,
      1280,
      2220,
      40,
      'Warm ambient table lamp crafted from traditional lokta bark paper with intricate mountain cutwork.',
    ],
    [
      'Organic Himalayan Honey — 1kg',
      'Organic & Tea',
      1850,
      2100,
      1450,
      3180,
      60,
      'Raw, unfiltered wildflower honey harvested from far-western Nepal hills. Rich amber taste and natural enzymes.',
    ],
    [
      'Kutumbee Felt Coaster Set (6 pcs)',
      'Home & Living',
      650,
      850,
      480,
      7710,
      95,
      'Colorful hand-felted wool coasters by women artisans of Kathmandu valley. Water-repellent and durable.',
    ],
    [
      'Chyangba Pima Shirt — Charcoal',
      'Apparel',
      2350,
      2800,
      1750,
      4190,
      34,
      'Breathable handwoven cotton-blend pima shirt with Nepali traditional detailing. Casual yet smart.',
    ],
  ];
  const pids = [];
  seedProducts.forEach(([title, cat, price, compare, cost, barcode, stock, desc], i) => {
    const slug = slugify(title);
    const pid = insert('products', {
      shop_id: sid,
      category_id: cats[cat],
      title,
      slug,
      description: desc,
      description_np: `${title} — नेपालमा नै उत्पादित उच्च गुणस्तरको सामान। खरिदको लागि तुरुन्तै अर्डर गर्नुहोस्।`,
      price,
      compare_price: compare,
      wholesale_price: Math.round(price * 0.78),
      wholesale_min_qty: 10,
      cost_price: cost,
      sku: `HCN-${100 + i}`,
      barcode: `890${String(1234567890 + i)}`,
      stock,
      low_stock_threshold: 20,
      track_stock: 1,
      images_json: JSON.stringify([`/product-art/${slug}.svg`]),
      variants_json: cat === 'Apparel' ? JSON.stringify([{ name: 'Size', options: ['M', 'L', 'XL'] }]) : '[]',
      tags: 'nepal,handmade,' + slugify(cat),
      status: 'active',
      featured: i < 4 ? 1 : 0,
      sold_count: 12 + i * 3,
      created_at: ts,
    });
    pids.push(pid);
  });

  // Coupons
  insert('coupons', {
    shop_id: sid,
    code: 'DASHAIN10',
    type: 'percent',
    value: 10,
    min_order: 1000,
    max_uses: 500,
    used_count: 38,
    expires_at: '2027-12-31',
    active: 1,
  });
  insert('coupons', {
    shop_id: sid,
    code: 'NEW100',
    type: 'fixed',
    value: 100,
    min_order: 500,
    max_uses: 1000,
    used_count: 112,
    expires_at: '2027-12-31',
    active: 1,
  });

  // Affiliates
  const aff1 = insert('affiliates', {
    shop_id: sid,
    code: 'SITA10',
    name: 'Sita KC (Instagram Creator)',
    phone: '9841122233',
    commission_rate: 10,
    status: 'active',
    balance_earned: 740,
    total_paid: 2500,
    clicks: 412,
    created_at: ts,
  });
  const aff2 = insert('affiliates', {
    shop_id: sid,
    code: 'BIBEKR',
    name: 'Bibek Rimal (TikTok Live)',
    phone: '9803344556',
    commission_rate: 12,
    status: 'active',
    balance_earned: 0,
    total_paid: 1200,
    clicks: 628,
    created_at: ts,
  });

  // Historical COD reputation events (phone risk network)
  const goodPhones = ['9851111111', '9812345678', '9867554321', '9801122334', '9845566778'];
  for (const p of goodPhones) {
    const h = phoneHash(p);
    for (let i = 0; i < 4; i++) insert('risk_events', { phone_hash: h, shop_id: sid, order_id: null, kind: 'delivered', created_at: ts });
    insert('risk_events', { phone_hash: h, shop_id: sid, order_id: null, kind: 'confirmed', created_at: ts });
  }
  // Risky phone with multiple RTO refusals (test with phone 9849999999)
  const badHash = phoneHash('9849999999');
  for (let i = 0; i < 5; i++)
    insert('risk_events', { phone_hash: badHash, shop_id: i % 2, order_id: null, kind: 'rto_refused', created_at: ts });
  insert('risk_events', { phone_hash: badHash, shop_id: sid, order_id: null, kind: 'cancelled_fake', created_at: ts });

  // Customers
  const custData = [
    ['Prerana Magar', '9851111111', 'Baneshwor', 'Kathmandu', 15000],
    ['Nabin Tamang', '9812345678', 'Lakeside', 'Kaski', 8000],
    ['Sunita Rai', '9867554321', 'Biratnagar Chowk', 'Morang', 12000],
    ['Bikash Shrestha', '9801122334', 'Pulchowk', 'Lalitpur', 10000],
    ['Kamala Bhujel', '9845566778', 'New Road', 'Kathmandu', 6000],
    ['Ram Prasad Yadav', '9817088899', 'Janakpur Ram Mandir Marg', 'Dhanusha', 20000],
    ['Test Risky Buyer', '9849999999', 'Unknown', 'Kathmandu', 1000],
  ];
  const custIds = custData.map(([name, phone, addr, dist, limit]) =>
    insert('customers', {
      shop_id: sid,
      name,
      phone,
      address: addr,
      district: dist,
      credit_limit: limit,
      order_count: 0,
      total_spent: 0,
      created_at: ts,
    }),
  );

  // Helper to create orders for demo seed (without webhook calls)
  let seq = 1040;
  function seedOrder({
    ci,
    items,
    method,
    status,
    payStatus,
    channel = 'online',
    hoursAgo,
    district,
    address,
    advancePaid = 0,
    khata = false,
  }) {
    seq++;
    const cRow = get('SELECT * FROM customers WHERE id = ?', ci);
    const created = new Date(Date.now() - hoursAgo * 3600 * 1000).toISOString();
    let subtotal = 0;
    const itemRows = items.map(([idx, qty]) => {
      const p = get('SELECT * FROM products WHERE id = ?', pids[idx]);
      const t = p.price * qty;
      subtotal += t;
      return { product_id: p.id, title: p.title, variant: '', price: p.price, qty, total: t, image: JSON.parse(p.images_json)[0] || '' };
    });
    const shipping = district === 'Kathmandu' || district === 'Lalitpur' ? (subtotal >= 5000 ? 0 : 100) : 150;
    const afterDisc = subtotal;
    const tax = 0; // prices VAT-inclusive by default in seed
    const total = afterDisc + shipping + tax;
    const due = Math.max(0, total - advancePaid - (payStatus === 'paid' ? total - advancePaid : 0));
    const bs = toBS(created);
    const oid = insert('orders', {
      shop_id: sid,
      order_number: `HCN-${seq}`,
      customer_id: ci,
      channel,
      status,
      payment_method: method,
      payment_status: payStatus,
      subtotal,
      discount: 0,
      shipping_charge: shipping,
      tax,
      total,
      advance_required: method === 'cod' ? 200 : 0,
      advance_paid: advancePaid,
      amount_paid: payStatus === 'paid' ? total : advancePaid,
      due_amount: khata ? total - advancePaid : payStatus === 'unpaid' ? total - advancePaid : 0,
      lang: 'en',
      cod_risk_score: method === 'cod' ? (cRow.phone === '9849999999' ? 84 : 12) : 0,
      cod_risk_level: cRow.phone === '9849999999' ? 'high' : 'low',
      cod_verified: method === 'cod' ? 1 : 0,
      confirm_token: crypto.randomBytes(12).toString('hex'),
      shipping_name: cRow.name,
      shipping_phone: cRow.phone,
      shipping_address: address || cRow.address,
      shipping_district: district || cRow.district,
      tracking_id: status === 'shipped' || status === 'delivered' ? `PTH${910000 + seq}` : '',
      courier: status === 'shipped' || status === 'delivered' ? 'pathao' : '',
      tracking_status: status === 'delivered' ? 'Delivered' : status === 'shipped' ? 'In transit' : '',
      notes: khata ? 'Sold on Udharo credit' : '',
      bs_iso: bs.iso,
      bs_label: bs.label,
      invoice_number: `INV-${bs.year}-${seq}`,
      created_at: created,
      updated_at: created,
    });
    for (const it of itemRows) {
      insert('order_items', { order_id: oid, ...it });
      rawRun('UPDATE products SET sold_count = sold_count + ? WHERE id = ?', it.qty, it.product_id);
    }
    if (payStatus === 'paid' || advancePaid > 0) {
      insert('payments', {
        shop_id: sid,
        order_id: oid,
        method,
        txn_uuid: `TXN-${seq}-${crypto.randomBytes(3).toString('hex')}`,
        gateway_ref: `GW${seq}REF`,
        amount: payStatus === 'paid' ? total : advancePaid,
        purpose: advancePaid > 0 && payStatus !== 'paid' ? 'advance' : 'order',
        status: 'success',
        mode: 'sandbox',
        verified_at: created,
        created_at: created,
      });
    }
    if (khata) {
      const prevDue = get(
        "SELECT COALESCE(SUM(CASE WHEN type='credit' THEN amount ELSE -amount END),0) AS bal FROM khata_entries WHERE customer_id = ?",
        ci,
      ).bal;
      const bal = prevDue + (total - advancePaid);
      insert('khata_entries', {
        shop_id: sid,
        customer_id: ci,
        order_id: oid,
        type: 'credit',
        amount: total - advancePaid,
        balance_after: bal,
        note: `Order HCN-${seq} udharo`,
        due_date: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
        created_at: created,
      });
    }
    const totalSpent = payStatus === 'paid' || status === 'delivered' ? total : 0;
    rawRun('UPDATE customers SET order_count = order_count + 1, total_spent = total_spent + ? WHERE id = ?', totalSpent, ci);
    return oid;
  }

  seedOrder({
    ci: custIds[0],
    items: [
      [0, 1],
      [6, 2],
    ],
    method: 'esewa',
    status: 'delivered',
    payStatus: 'paid',
    channel: 'online',
    hoursAgo: 6,
  });
  seedOrder({ ci: custIds[1], items: [[2, 2]], method: 'khalti', status: 'delivered', payStatus: 'paid', channel: 'online', hoursAgo: 28 });
  seedOrder({
    ci: custIds[2],
    items: [[3, 1]],
    method: 'cod',
    status: 'shipped',
    payStatus: 'unpaid',
    advancePaid: 200,
    channel: 'online',
    hoursAgo: 16,
  });
  seedOrder({
    ci: custIds[3],
    items: [
      [1, 4],
      [5, 1],
    ],
    method: 'esewa',
    status: 'confirmed',
    payStatus: 'paid',
    channel: 'online',
    hoursAgo: 3,
  });
  seedOrder({
    ci: custIds[4],
    items: [[5, 2]],
    method: 'udharo',
    status: 'confirmed',
    payStatus: 'unpaid',
    channel: 'pos',
    hoursAgo: 30,
    khata: true,
  });
  seedOrder({
    ci: custIds[0],
    items: [[4, 2]],
    method: 'khalti',
    status: 'pending',
    payStatus: 'paid',
    channel: 'live_comment',
    hoursAgo: 1,
  });
  seedOrder({
    ci: custIds[5],
    items: [
      [2, 10],
      [5, 5],
    ],
    method: 'cod',
    status: 'pending',
    payStatus: 'unpaid',
    channel: 'affiliate',
    hoursAgo: 2,
    district: 'Dhanusha',
  });
  seedOrder({ ci: custIds[1], items: [[7, 2]], method: 'esewa', status: 'pending', payStatus: 'paid', channel: 'online', hoursAgo: 0.7 });
  seedOrder({
    ci: custIds[4],
    items: [[6, 3]],
    method: 'udharo',
    status: 'delivered',
    payStatus: 'unpaid',
    channel: 'pos',
    hoursAgo: 70,
    khata: true,
  });

  // Update affiliate balances from delivered conversions
  rawRun('UPDATE affiliates SET balance_earned = balance_earned + 880 WHERE id = ?', aff2);

  // Udharo partial payment received
  const c5bal = get(
    "SELECT COALESCE(SUM(CASE WHEN type='credit' THEN amount ELSE -amount END),0) AS bal FROM khata_entries WHERE customer_id = ?",
    custIds[4],
  ).bal;
  insert('khata_entries', {
    shop_id: sid,
    customer_id: custIds[4],
    order_id: null,
    type: 'payment',
    amount: 1000,
    balance_after: c5bal - 1000,
    note: 'Cash partial payment received at counter',
    due_date: '',
    created_at: ts,
  });

  // Inbox / Live-commerce seed
  insert('inbox_messages', {
    shop_id: sid,
    platform: 'tiktok_live',
    sender_name: 'Anjali Gurung',
    sender_handle: '@anjali_g',
    message: 'BOOK 1 Pashmina Shawl Ivory price kati ho?',
    intent: 'order_intent',
    matched_product_id: pids[0],
    ai_reply:
      'Namaste Anjali! Pashmina Shawl — Himalayan Ivory Rs 4,800 rahesa (stock available). Tap link to confirm your order & pay via eSewa/Khalti: ',
    status: 'new',
    hold_token: '',
    created_at: ts,
  });
  insert('inbox_messages', {
    shop_id: sid,
    platform: 'messenger',
    sender_name: 'Rojina KC',
    sender_handle: 'rojina.kc',
    message: 'Dai honey ko price kati? 2 kg pathauna milcha Pokhara?',
    intent: 'price_query',
    matched_product_id: pids[5],
    ai_reply:
      'Namaste Rojina! Organic Himalayan Honey 1kg Rs 1,850 parcha. 2 kg = Rs 3,700 (+ Rs 150 delivery Pokhara). Order confirm garna yo link click garnu: ',
    status: 'new',
    created_at: ts,
  });
  insert('inbox_messages', {
    shop_id: sid,
    platform: 'whatsapp',
    sender_name: 'Suresh Karki',
    sender_handle: '+977 9861234567',
    message: 'Does dhaka topi come in XL or only one size? COD available in Birgunj?',
    intent: 'general_question',
    matched_product_id: pids[1],
    ai_reply:
      'Namaste Suresh! Dhaka Topi free-size head circumference adjustable style ma aaucha. Birgunj ma COD ra Khalti/eSewa dubai available chha!',
    status: 'replied',
    created_at: ts,
  });
  insert('inbox_messages', {
    shop_id: sid,
    platform: 'instagram_dm',
    sender_name: 'Nisha Shop Nepal',
    sender_handle: '@nisha.shop.np',
    message: 'We run a gift shop in Chitwan, wholesale price of paper lamp for 20 pcs?',
    intent: 'wholesale',
    matched_product_id: pids[4],
    ai_reply: '',
    status: 'new',
    created_at: ts,
  });

  // Blog posts
  const posts = [
    [
      'how-ai-cuts-cod-returns-nepal',
      'How Nepali Online Sellers Cut Fake COD Returns by 40% With Advance Rs 200',
      'Fake and refused cash-on-delivery orders eat merchant margins. Here is a practical playbook: partial advance, phone reputation and smart confirmation.',
      'Growth',
    ],
    [
      '5-product-photo-mistakes-killing-your-online-sales',
      '5 Product Photo Mistakes Killing Your Online Sales (And Phone Fixes)',
      'Lighting by the window, clean backgrounds and consistent angles — simple phone photography upgrades that lift conversion.',
      'Photography',
    ],
    [
      'tiktok-live-selling-nepal-playbook',
      'TikTok Live Selling in Nepal: Turning "BOOK" Comments Into Paid Orders',
      'Live commerce moves fast. Automate comment-to-cart holds and send instant eSewa/Khalti links without missing a buyer.',
      'Social Commerce',
    ],
    [
      'udharo-ledger-digital-khata-guide',
      'From Paper Bahi to Digital Udharo: Managing Shop Credit Without Fights',
      'Track customer credit, partial payments and due dates cleanly — with polite reminder messages and zero confusion.',
      'Finance',
    ],
  ];
  posts.forEach(([slug, title, excerpt, tag], i) => {
    insert('blog_posts', {
      slug,
      title,
      excerpt,
      tag,
      read_minutes: 4 + i,
      published_at: new Date(Date.now() - i * 5 * 86400000).toISOString(),
      body: `<p>${excerpt}</p><h3>Why it matters for Nepali merchants</h3><p>Online selling in Nepal runs on trust — buyers want familiar payments (FonePay, eSewa, Khalti), reliable couriers to their district, and honest communication in Nepali or English. Small process upgrades compound into big monthly gains.</p><h3>Actionable steps</h3><ul><li>Keep stock counts unified across POS, website and live comments so you never oversell.</li><li>Use partial advance payment on high-value COD orders to filter non-serious buyers.</li><li>Reward repeat buyers with loyalty bundles and festival-timed offers.</li><li>Track Udharo digitally instead of scattered notebooks — clear statements build customer goodwill.</li></ul><p>Try all of these built right into the platform dashboard from day one.</p>`,
    });
  });

  return true;
}

initSchema();
seedIfEmpty();
seedSaas();

// Allow operators to rotate seeded demo/superadmin credentials via environment variables.
function applyEnvCredentials() {
  for (const [email, envKey] of [
    ['demo@shreem.local', 'DEMO_PASSWORD'],
    ['super@shreem.local', 'SUPERADMIN_PASSWORD']
  ]) {
    const pw = process.env[envKey];
    if (pw && String(pw).length >= 8) {
      run('UPDATE users SET password_hash = ? WHERE email = ?', hashPassword(pw), email);
    }
  }
}
applyEnvCredentials();

function seedSaas() {
  const ts = now();
  const bs = toBS(ts).label;

  let superUser = get('SELECT * FROM users WHERE email = ?', 'super@shreem.local');
  if (!superUser) {
    const id = insert('users', {
      email: 'super@shreem.local',
      password_hash: hashPassword(process.env.SUPERADMIN_PASSWORD || 'super1234'),
      name: 'SHREEM Platform Owner',
      phone: '9800000001',
      created_at: ts,
    });
    run('UPDATE users SET is_superadmin = 1 WHERE id = ?', id);
    superUser = get('SELECT * FROM users WHERE id = ?', id);
  } else {
    run('UPDATE users SET is_superadmin = 1 WHERE id = ?', superUser.id);
  }
  const demoShop = get("SELECT * FROM shops WHERE slug = 'himalayan'");
  if (demoShop && !get('SELECT id FROM shop_members WHERE shop_id = ? AND user_id = ?', demoShop.id, superUser.id)) {
    insert('shop_members', { shop_id: demoShop.id, user_id: superUser.id, role: 'owner', permissions_json: '{}' });
  }

  const defaultSettings = {
    platform_name: 'SHREEM',
    allow_signup: true,
    default_trial_days: 14,
    maintenance_mode: false,
    maintenance_message: 'Scheduled maintenance in progress. Checkout temporarily paused.',
    public_checkout_enabled: true,
    support_email: 'support@shreem.local',
    support_phone: '+977-9800000001',
    plan_overrides: {},
  };
  for (const [k, v] of Object.entries(defaultSettings)) {
    if (!get('SELECT key FROM platform_settings WHERE key = ?', k)) {
      insert('platform_settings', { key: k, value_json: JSON.stringify(v), updated_at: ts });
    }
  }

  if (demoShop) {
    run(
      "UPDATE shops SET plan_expires_at = COALESCE(plan_expires_at, ?), subscription_status = COALESCE(NULLIF(subscription_status, ''), 'active') WHERE id = ?",
      new Date(Date.now() + 22 * 86400000).toISOString(),
      demoShop.id,
    );
  }
  if (get('SELECT COUNT(*) AS c FROM subscription_invoices').c === 0 && demoShop) {
    const planPrices = { free: 0, starter: 999, growth: 2499, enterprise: 7999 };
    const price = planPrices[demoShop.plan] || 2499;
    for (let m = 4; m >= 1; m--) {
      const created = new Date(Date.now() - m * 30 * 86400000).toISOString();
      const seq = 5001 + (4 - m);
      insert('subscription_invoices', {
        invoice_number: `SUB-${toBS(created).year}-${seq}`,
        shop_id: demoShop.id,
        plan: demoShop.plan || 'growth',
        period: 'monthly',
        amount: price,
        discount: 0,
        total: price,
        status: 'paid',
        method: m % 2 === 0 ? 'esewa' : 'khalti',
        coupon_code: '',
        due_at: created.slice(0, 10),
        paid_at: created,
        bs_label: toBS(created).label,
        created_at: created,
      });
    }
    const pendingCreated = new Date(Date.now() - 2 * 86400000).toISOString();
    insert('subscription_invoices', {
      invoice_number: `SUB-${toBS(pendingCreated).year}-5005`,
      shop_id: demoShop.id,
      plan: demoShop.plan || 'growth',
      period: 'monthly',
      amount: price,
      discount: 0,
      total: price,
      status: 'pending',
      method: '',
      coupon_code: '',
      due_at: new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10),
      paid_at: '',
      bs_label: bs,
      created_at: pendingCreated,
    });
  }

  if (get('SELECT COUNT(*) AS c FROM saas_coupons').c === 0) {
    insert('saas_coupons', {
      code: 'LAUNCH50',
      percent_off: 50,
      max_uses: 100,
      used_count: 3,
      active: 1,
      expires_at: '2027-12-31',
      note: 'Launch promo — 50% off first month',
      created_at: ts,
    });
    insert('saas_coupons', {
      code: 'DASHAIN20',
      percent_off: 20,
      max_uses: 0,
      used_count: 12,
      active: 1,
      expires_at: '',
      note: '20% festival discount on yearly plans',
      created_at: ts,
    });
  }

  if (get('SELECT COUNT(*) AS c FROM announcements').c === 0) {
    insert('announcements', {
      title: 'Welcome to SHREEM',
      body: 'COD Risk Shield, Udharo Khata ra AI Copilot sabai live chha. Koi issue bhaye Support tab bata ticket pathaunu.',
      kind: 'info',
      audience: 'all',
      shop_id: null,
      active: 1,
      created_by: superUser.email,
      created_at: ts,
    });
  }

  if (get('SELECT COUNT(*) AS c FROM support_tickets').c === 0 && demoShop) {
    const tid = insert('support_tickets', {
      shop_id: demoShop.id,
      user_id: demoShop.owner_id,
      subject: 'Live eSewa merchant ID ko setup help chahiyo',
      category: 'payments',
      priority: 'normal',
      status: 'open',
      created_at: ts,
      updated_at: ts,
      bs_label: bs,
    });
    insert('ticket_replies', {
      ticket_id: tid,
      author_user_id: demoShop.owner_id,
      author_name: 'Aarav Shrestha',
      is_staff: 0,
      body: 'Hamro pasal ko sandbox eSewa ramro chalirako chha. Live merchant code ra secret key kaha halne ho? Dashboard settings mā aaudaina jasto lagyō.',
      created_at: ts,
    });
  }
}

module.exports = {
  sqlite,
  run,
  get,
  all,
  exec,
  insert,
  update,
  tx,
  hashPassword,
  verifyPassword,
  now,
  slugify,
  DATA_DIR,
};
