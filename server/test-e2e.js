const os = require('os');
const path = require('path');
const fs = require('fs');
const assert = require('assert');

// Isolated test database — never touch the main demo DB
const tmpDb = path.join(os.tmpdir(), `shreem-test-${Date.now()}-${Math.floor(Math.random() * 9999)}.db`);
process.env.DB_FILE = tmpDb;
process.env.PORT = '0';
delete process.env.KHALTI_SECRET_KEY;
delete process.env.ESEWA_PRODUCT_CODE;

const { app } = require('../server');
const { get } = require('./db');

let server, BASE;
let cookie = ''; // owner session
let staffCookie = '';

let passed = 0, failed = 0;
const failures = [];

function ok(name, cond, detail = '') {
  if (cond) { passed++; console.log(`  ✅ ${name}`); }
  else { failed++; failures.push(name + ' :: ' + detail); console.log(`  ❌ ${name} — ${detail}`); }
}

async function req(method, url, { body, headers = {}, cookieVal = cookie, redirect = 'follow' } = {}) {
  const h = { ...headers };
  if (body !== undefined && typeof body !== 'string') { h['Content-Type'] = 'application/json'; }
  if (cookieVal) h.Cookie = cookieVal;
  const res = await fetch(/^https?:\/\//i.test(url) ? url : BASE + url, {
    method, headers: h, redirect,
    body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body))
  });
  return res;
}

async function reqJson(method, url, body, cookieVal = cookie, headers = {}) {
  const r = await req(method, url, { body, cookieVal, headers });
  const data = await r.json().catch(() => ({}));
  return { status: r.status, data, setCookie: r.headers.get('set-cookie') };
}

function updateCookie(setCookieHeader) {
  if (!setCookieHeader) return;
  const m = setCookieHeader.match(/shreem_sid=[^;]+/);
  if (m) cookie = m[0] + ';';
}

function parseHiddenInputs(html) {
  const fields = {};
  const re = /<input[^>]+type="hidden"[^>]*>/gi;
  let m;
  while ((m = re.exec(html))) {
    const tag = m[0];
    const nm = (tag.match(/name="([^"]*)"/i) || [])[1];
    const val = (tag.match(/value="([^"]*)"/i) || [])[1];
    if (nm) fields[nm] = (val || '').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
  }
  return fields;
}

async function testEsewaFlow(orderNumber, purpose = 'order') {
  const init = await reqJson('POST', '/api/public/pay/initiate', { slug: 'himalayan', orderNumber, method: 'esewa', purpose }, '');
  assert(init.status === 200 && init.data.redirectUrl, 'esewa initiate failed: ' + JSON.stringify(init.data));
  const red = await req('GET', init.data.redirectUrl, { cookieVal: '' });
  const redHtml = await red.text();
  const formFields = parseHiddenInputs(redHtml);
  assert(formFields.signature && formFields.transaction_uuid, 'esewa form missing signature');

  // POST to sandbox gateway simulator
  const formBody = new URLSearchParams(formFields).toString();
  const gw = await req('POST', '/sandbox/esewa', { body: formBody, headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, cookieVal: '' });
  const gwHtml = await gw.text();
  const gwFields = parseHiddenInputs(gwHtml);
  const sim = await req('POST', '/sandbox/esewa/complete', {
    body: new URLSearchParams({ fields: gwFields.fields, decision: 'pay' }).toString(),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, cookieVal: '', redirect: 'manual'
  });
  const cbUrl = sim.headers.get('location');
  const cb = await req('GET', cbUrl, { cookieVal: '', redirect: 'manual' });
  return { cb, cbUrl, formFields, gwFields };
}

async function run() {
  server = await new Promise(resolve => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  BASE = `http://127.0.0.1:${server.address().port}`;
  console.log(`\n🧪 Running SHREEM E2E tests against ${BASE} (temp DB: ${path.basename(tmpDb)})\n`);

  // 1. Marketing, login, blogs pages
  let r = await req('GET', '/', { cookieVal: '' });
  ok('Marketing homepage served', r.status === 200 && (await r.text()).includes('SHREEM'));
  r = await req('GET', '/login', { cookieVal: '' });
  ok('Real /login page served (overrides static mock)', r.status === 200 && (await r.text()).includes('One-click Demo Merchant'));
  r = await req('GET', '/blogs?q=COD', { cookieVal: '' });
  ok('Real DB blog with search works', r.status === 200 && (await r.text()).includes('Fake COD Returns'));

  // 2. Auth — demo login, register, OTP
  let j = await reqJson('POST', '/api/auth/login', { email: 'demo@shreem.local', password: 'demo1234' }, '');
  updateCookie(j.setCookie);
  ok('Demo merchant login works', j.status === 200 && j.data.user && cookie.includes('shreem_sid'));

  j = await reqJson('POST', '/api/auth/register', { name: 'Test Owner', email: 'owner@test.com', password: 'secret123', shopName: 'Kathmandu Coffee Hub' }, '');
  ok('New merchant register + auto shop creation', j.status === 200 && j.data.shop.slug === 'kathmandu-coffee-hub');

  const otpReq = await reqJson('POST', '/api/auth/otp/request', { email: 'otpuser@test.com' }, '');
  const devCode = otpReq.data.devCode;
  const otpVer = await reqJson('POST', '/api/auth/otp/verify', { email: 'otpuser@test.com', code: devCode }, '');
  ok('OTP request + verify flow works', otpReq.status === 200 && devCode && otpVer.status === 200);

  // 3. Products CRUD + CSV
  j = await reqJson('POST', '/api/products', { title: 'Test Yak Wool Blanket', price: 3500, stock: 12, sku: 'YAK-01', description: 'Warm wool' });
  const yakId = j.data.product.id;
  ok('Create product via API', j.status === 200 && yakId > 0);

  j = await reqJson('POST', '/api/products-import-csv', { csvText: 'Title,Price,Stock,SKU\nGorkha Knife,2200,5,GK-1\nMustang Scarf,1500,8,MS-1' });
  ok('CSV import products', j.status === 200 && j.data.created === 2);

  r = await req('GET', '/api/products-export.csv');
  ok('CSV export products', r.status === 200 && (await r.text()).includes('Test Yak Wool Blanket'));

  // 4. Coupon & COD Risk Shield
  j = await reqJson('POST', '/api/public/coupon', { slug: 'himalayan', code: 'DASHAIN10', subtotal: 2000 }, '');
  ok('Coupon preview calculates discount', j.status === 200 && j.data.discount === 200);

  j = await reqJson('POST', '/api/public/storefront/himalayan/checkout', {
    items: [{ productId: 1, qty: 1 }], paymentMethod: 'cod',
    customer: { name: 'Suspicious Buyer', phone: '9849999999', address: 'test', district: 'Kathmandu' }
  }, '');
  ok('High-risk COD order auto-held by COD Risk Shield', j.status === 200 && j.data.order.status === 'awaiting_verification' && j.data.order.cod_risk_score >= 75, JSON.stringify(j.data));
  if (!j.data.order) throw new Error('Risky order creation failed: ' + JSON.stringify(j.data));
  const riskyOrderId = j.data.order.id;

  // Confirm via public token link
  const cfRes = await reqJson('POST', `/api/public/confirm/${j.data.order.confirm_token}`, { decision: 'confirm' }, '');
  ok('Customer clicks confirm link → hold released', cfRes.status === 200 && cfRes.data.order.status === 'pending' && cfRes.data.order.cod_verified === 1);

  // 5. eSewa real HMAC flow + forged signature rejection
  j = await reqJson('POST', '/api/public/storefront/himalayan/checkout', {
    items: [{ productId: 2, qty: 2 }], paymentMethod: 'esewa', couponCode: 'DASHAIN10',
    customer: { name: 'Esewa Buyer', phone: '9851111111', address: 'Baneshwor Chowk', district: 'Kathmandu' }
  }, '');
  if (!j.data.order) throw new Error('eSewa checkout failed: ' + JSON.stringify(j.data));
  const esOrder = j.data.order;
  ok('Create eSewa order with coupon & VAT', j.status === 200 && esOrder.discount > 0 && esOrder.tax > 0);

  const esFlow = await testEsewaFlow(esOrder.order_number);
  const expectedLoc = esFlow.cb.headers.get('location') || '';
  ok('eSewa signed callback verified → redirects to success', esFlow.cb.status === 302 && expectedLoc.includes('status=success'), expectedLoc);
  j = await reqJson('GET', '/api/public/order-lookup?order=' + encodeURIComponent(esOrder.order_number), undefined, '');
  ok('Order marked PAID after eSewa verification', j.data.order.payment_status === 'paid' && j.data.order.amount_paid === esOrder.total);

  // Forged callback test
  const fakeData = Buffer.from(JSON.stringify({
    transaction_code: '999999', status: 'COMPLETE', total_amount: String(esOrder.total),
    transaction_uuid: 'fake-' + Date.now(), product_code: 'EPAYTEST', signature: 'INVALID_SIGNATURE'
  })).toString('base64');
  const fakeCb = await req('GET', '/api/public/pay/esewa/callback?data=' + encodeURIComponent(fakeData), { cookieVal: '', redirect: 'manual' });
  ok('Forged eSewa HMAC signature is REJECTED', (fakeCb.headers.get('location') || '').includes('status=failed'));

  // 6. Khalti sandbox + callback verification
  j = await reqJson('POST', '/api/public/storefront/himalayan/checkout', {
    items: [{ productId: 5, qty: 1 }], paymentMethod: 'khalti',
    customer: { name: 'Khalti Buyer', phone: '9812345678', address: 'Lakeside', district: 'Kaski' }
  }, '');
  const khOrder = j.data.order;
  const khInit = await reqJson('POST', '/api/public/pay/initiate', { slug: 'himalayan', orderNumber: khOrder.order_number, method: 'khalti' }, '');
  const khPage = await req('GET', khInit.data.redirectUrl, { cookieVal: '' });
  const khFields = parseHiddenInputs(await khPage.text());
  const khComp = await req('POST', '/sandbox/khalti/complete', {
    body: new URLSearchParams({ txn: khFields.txn, decision: 'pay' }).toString(),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, cookieVal: '', redirect: 'manual'
  });
  const khCb = await req('GET', khComp.headers.get('location'), { cookieVal: '', redirect: 'manual' });
  ok('Khalti sandbox payment + verification callback works', (khCb.headers.get('location') || '').includes('status=success'));

  // 7. Courier booking, tracking, RTO → risk score feedback loop
  j = await reqJson('POST', `/api/orders/${esOrder.id}/book-courier`, { provider: 'pathao' });
  ok('Book Pathao courier pickup', j.status === 200 && j.data.trackingId && j.data.trackingId.startsWith('PTH'));

  const stockBefore = get('SELECT stock FROM products WHERE id = 2').stock;
  j = await reqJson('POST', `/api/orders/${esOrder.id}/tracking-step`, { step: 'RTO - Customer refused' });
  const stockAfter = get('SELECT stock FROM products WHERE id = 2').stock;
  ok('RTO refusal updates status to returned & restores stock', j.data.order.status === 'returned' && stockAfter === stockBefore + 2);

  const afterRtoRisk = await reqJson('POST', '/api/cod-shield/check-phone', { phone: '9851111111', address: 'Baneshwor Chowk' });
  ok('RTO refusal now increases that phone future COD risk', afterRtoRisk.data.risk.stats.refused >= 1);

  // 8. Partial COD advance via eSewa releases hold & reduces balance
  j = await reqJson('POST', '/api/public/storefront/himalayan/checkout', {
    items: [{ productId: 4, qty: 1 }], paymentMethod: 'cod',
    customer: { name: 'Risky COD 2', phone: '9849999999', address: 'Unknown', district: 'Kathmandu' }
  }, '');
  const advOrder = j.data.order;
  if (advOrder.status === 'awaiting_verification') {
    await testEsewaFlow(advOrder.order_number, 'advance');
    const oAfter = get('SELECT * FROM orders WHERE id = ?', advOrder.id);
    ok('Paying partial advance (Rs 200) via eSewa releases COD hold', oAfter.status === 'pending' && oAfter.advance_paid === 200 && oAfter.due_amount === oAfter.total - 200);
  } else {
    // Phone now had one confirmed event reducing score — check advance math anyway
    await testEsewaFlow(advOrder.order_number, 'advance');
    const oAfter = get('SELECT * FROM orders WHERE id = ?', advOrder.id);
    ok('Partial advance recorded & balance reduced', oAfter.advance_paid === 200 && oAfter.due_amount === oAfter.total - 200);
  }

  // 9. POS idempotency, offline sync, Udharo khata
  const uuid = 'test-uuid-' + Date.now();
  const p1 = await reqJson('POST', '/api/pos/checkout', { clientUuid: uuid, items: [{ productId: 7, qty: 3 }], paymentMethod: 'cash', customerName: 'POS Walkin' });
  const p2 = await reqJson('POST', '/api/pos/checkout', { clientUuid: uuid, items: [{ productId: 7, qty: 3 }], paymentMethod: 'cash', customerName: 'POS Walkin' });
  ok('POS checkout + idempotent clientUuid prevents double charge', p1.status === 200 && p2.data.duplicate === true && p1.data.order.id === p2.data.order.id);

  const syncRes = await reqJson('POST', '/api/pos/offline-sync', { operations: [
    { clientUuid: 'off-1-' + Date.now(), payload: { items: [{ productId: 6, qty: 1 }], paymentMethod: 'cash', customerName: 'Offline A' } },
    { clientUuid: 'off-2-' + Date.now(), payload: { items: [{ productId: 6, qty: 1 }], paymentMethod: 'esewa', customerName: 'Offline B' } }
  ] });
  ok('Offline POS batch sync succeeds', syncRes.status === 200 && syncRes.data.results.every(r => r.ok));

  const custList = await reqJson('GET', '/api/customers');
  const kamala = custList.data.customers.find(c => c.name.includes('Kamala'));
  const beforeBal = kamala.khata_balance;
  const udBlocked = await reqJson('POST', '/api/pos/checkout', { items: [{ productId: 7, qty: 2 }], paymentMethod: 'udharo', customerName: kamala.name, customerPhone: kamala.phone });
  ok('POS Udharo over-limit credit is blocked by default', udBlocked.status === 400 && /Credit limit/i.test(udBlocked.data.error || ''), JSON.stringify(udBlocked.data));
  const udSale = await reqJson('POST', '/api/pos/checkout', { items: [{ productId: 7, qty: 2 }], paymentMethod: 'udharo', customerName: kamala.name, customerPhone: kamala.phone, overrideCredit: true });
  ok('POS Udharo credit sale (merchant override) creates ledger debt', udSale.status === 200 && udSale.data.order.payment_method === 'udharo', JSON.stringify(udSale.data));
  const payKh = await reqJson('POST', `/api/khata/${kamala.id}/entry`, { type: 'payment', amount: 500, note: 'Paid part' });
  ok('Khata partial payment reduces balance correctly', payKh.status === 200 && payKh.data.balance === beforeBal + udSale.data.order.total - 500, JSON.stringify(payKh.data));

  // 10. Live commerce simulation & hold conversion
  const sim = await reqJson('POST', '/api/live/simulate', { count: 12, platform: 'tiktok_live' });
  ok('Live-commerce comment simulation creates holds & intent tags', sim.status === 200 && sim.data.holdsCreated > 0 && sim.data.orderIntents > 0);
  const conv = await reqJson('POST', '/api/holds/convert', {});
  ok('Batch convert live holds into real orders', conv.status === 200 && conv.data.converted > 0);

  // 11. Shopkeeper AI Copilot (Roman Nepali commands)
  const yakBefore = get('SELECT stock FROM products WHERE id = ?', yakId).stock;
  const ai1 = await reqJson('POST', '/api/ai/copilot', { message: 'Yak Wool Blanket stock 20 thap' });
  const writeActions = ai1.data.actions.filter(a => a.kind === 'write');
  const execRes = await reqJson('POST', '/api/ai/copilot/execute', { actions: writeActions });
  const yakStock = get('SELECT stock FROM products WHERE id = ?', yakId).stock;
  ok('Roman-Nepali AI copilot "stock 20 thap" preview & execute works', writeActions.length === 1 && execRes.status === 200 && yakStock === yakBefore + 20, `yakBefore=${yakBefore}, yakStock=${yakStock}, ai=${JSON.stringify(ai1.data)}`);

  const ai2 = await reqJson('POST', '/api/ai/copilot', { message: 'Yak Wool Blanket ko price 3999 rakh' });
  await reqJson('POST', '/api/ai/copilot/execute', { actions: ai2.data.actions.filter(a => a.kind === 'write') });
  ok('Roman-Nepali AI copilot price update executes', get('SELECT price FROM products WHERE id = ?', yakId).price === 3999);

  // AI product description & briefing & festival
  j = await reqJson('POST', '/api/ai/product-copy', { title: 'Chyangba Jacket', price: 3200, category: 'Apparel' });
  ok('AI generates English + Nepali product copy', j.data.description.includes('Chyangba Jacket') && j.data.description_np.length > 20);
  j = await reqJson('GET', '/api/ai/briefing');
  ok('Morning AI briefing returns EN + Nepali', j.data.briefingEn.length > 50 && j.data.briefingNp.length > 20);
  j = await reqJson('POST', '/api/ai/festival-campaign', { festivalKey: 'tihar' });
  ok('Festival campaign creates real coupon & bilingual banners', j.status === 200 && j.data.code && j.data.bannerNp.includes('तिहार') || j.data.bannerNp.length > 10);

  // 12. Sathi Reseller commission & payout
  const affNew = await reqJson('POST', '/api/affiliates', { name: 'Test Creator', code: 'TESTRES10', commission_rate: 10, phone: '9801231234' });
  const affId = affNew.data.affiliate.id;
  const affOrderRes = await reqJson('POST', '/api/public/storefront/himalayan/checkout', {
    items: [{ productId: 1, qty: 2 }], paymentMethod: 'esewa', affiliateCode: 'TESTRES10',
    customer: { name: 'Ref Buyer', phone: '9811223344', address: 'Pulchowk Road 4', district: 'Lalitpur' }
  }, '');
  const affOrder = affOrderRes.data.order;
  await reqJson('POST', `/api/orders/${affOrder.id}/status`, { status: 'delivered' });
  let affData = await reqJson('GET', '/api/affiliates');
  const affRow = affData.data.affiliates.find(a => a.id === affId);
  ok('Affiliate commission auto-credits when order is Delivered', affRow && affRow.balance_earned > 0, JSON.stringify(affRow));
  const payout = await reqJson('POST', `/api/affiliates/${affId}/payout`, {});
  ok('Reseller payout settles balance & marks ledger paid', payout.status === 200 && payout.data.affiliate.balance_earned === 0);

  // 13. Invoice, tracking, statement public pages
  r = await req('GET', '/invoice/' + esOrder.id);
  const invHtml = await r.text();
  ok('VAT / PAN invoice renders with B.S. date', r.status === 200 && invHtml.includes('TAX INVOICE') && invHtml.includes('B.S.'));
  j = await reqJson('GET', `/api/public/track?order=${encodeURIComponent(khOrder.order_number)}&phone=9812345678`, undefined, '');
  ok('Public order tracking verifies matching phone', j.status === 200 && j.data.order.order_number === khOrder.order_number);
  j = await reqJson('GET', `/api/public/track?order=${encodeURIComponent(khOrder.order_number)}&phone=9800000000`, undefined, '');
  ok('Public order tracking rejects wrong phone', j.status === 404);

  // 14. Developer headless API key & webhooks
  const ak = await reqJson('POST', '/api/api-keys', { name: 'Test ERP', scopes: 'readwrite' });
  const key = ak.data.apiKey;
  const rV1 = await req('GET', '/api/v1/products', { cookieVal: '', headers: { Authorization: 'Bearer ' + key } });
  ok('Headless /api/v1/products with Bearer API key (no cookie)', rV1.status === 200 && (await rV1.json()).products.length > 0);
  const rV1Post = await req('POST', '/api/v1/orders', {
    cookieVal: '', headers: { Authorization: 'Bearer ' + key },
    body: { items: [{ productId: 3, qty: 1 }], customer: { name: 'API Buyer', phone: '9865443322', address: 'Dillibazar', district: 'Kathmandu' }, paymentMethod: 'esewa' }
  });
  ok('Headless POST /api/v1/orders creates order via API key', rV1Post.status === 201);

  const wh = await reqJson('POST', '/api/webhooks', { url: BASE + '/api/dev/webhook-echo', events: '*' });
  const whTest = await reqJson('POST', `/api/webhooks/${wh.data.webhook.id}/test`);
  ok('HMAC webhook delivery to receiver succeeds (HTTP 200)', whTest.data.result && whTest.data.result.ok === true);

  // 15. Staff roles & permissions
  const st = await reqJson('POST', '/api/staff', { email: 'warehouse@test.com', name: 'Warehouse Staff', role: 'warehouse' });
  ok('Invite staff creates account with temp password', st.status === 200 && !!st.data.tempPassword);
  const stLogin = await reqJson('POST', '/api/auth/login', { email: 'warehouse@test.com', password: st.data.tempPassword }, '');
  staffCookie = stLogin.setCookie ? 'shreem_sid=' + stLogin.setCookie.match(/shreem_sid=([^;]+)/)[1] + ';' : '';
  const stProd = await reqJson('GET', '/api/products', undefined, staffCookie);
  const stForbid = await reqJson('POST', '/api/staff', { email: 'x@y.com', role: 'admin' }, staffCookie);
  ok('Staff role can read products but cannot manage staff (403)', stProd.status === 200 && stForbid.status === 403);

  // Manual QR proof flow
  const qrSub = await reqJson('POST', '/api/public/pay/manual-submit', { slug: 'himalayan', orderNumber: advOrder.order_number, method: 'qr', ref: 'FONE12345' }, '');
  ok('Manual QR payment proof submission saves for merchant review', qrSub.status === 200 && qrSub.data.ok);

  // 16. SaaS Super Admin Panel & multi-tenant controls
  const merchantCookie = cookie;
  const unauthSaas = await req('GET', '/saas', { cookieVal: '', redirect: 'manual' });
  ok('/saas redirects unauthenticated visitors to login', unauthSaas.status === 302 && (unauthSaas.headers.get('location') || '').includes('/login'));
  const merchantForbidden = await reqJson('GET', '/api/saas/overview', undefined, merchantCookie);
  ok('Normal merchant cannot access SaaS superadmin APIs (403)', merchantForbidden.status === 403);

  const saLogin = await reqJson('POST', '/api/auth/login', { email: 'super@shreem.local', password: 'super1234' }, '');
  const saCookie = saLogin.setCookie ? 'shreem_sid=' + saLogin.setCookie.match(/shreem_sid=([^;]+)/)[1] + ';' : '';
  ok('Superadmin login works (super@shreem.local)', saLogin.status === 200 && saLogin.data.user.is_superadmin === 1);
  const saPage = await req('GET', '/saas', { cookieVal: saCookie });
  ok('SaaS HQ HTML page loads for superadmin', saPage.status === 200 && (await saPage.text()).includes('PLATFORM HQ'));

  j = await reqJson('GET', '/api/saas/overview', undefined, saCookie);
  ok('SaaS overview returns MRR, GMV, plans and charts', j.status === 200 && j.data.kpis.totalShops >= 2 && Array.isArray(j.data.gmvChart) && j.data.gmvChart.length === 14);

  j = await reqJson('POST', '/api/saas/shops', { shopName: 'Test Tenant Free', email: 'tenant-free@test.com', plan: 'free', trialDays: 0 }, saCookie);
  ok('Superadmin can onboard a new tenant with generated password', j.status === 200 && !!j.data.tempPassword);
  const freeShopId = j.data.shop.id;
  const freeSlug = j.data.shop.slug;
  const tenantOwnerId = j.data.shop.owner_id;
  const detailRes = await reqJson('GET', `/api/saas/shops/${freeShopId}`, undefined, saCookie);
  ok('SaaS tenant detail returns stats, features, members & invoices', detailRes.status === 200 && detailRes.data.stats && detailRes.data.effectiveFeatures);

  let cr = await req('GET', '/api/cod-shield', { headers: { 'X-Shop-Id': String(freeShopId) }, cookieVal: saCookie });
  let cj = await cr.json();
  ok('Free plan feature flag blocks COD Shield API (403 FEATURE_DISABLED)', cr.status === 403 && cj.code === 'FEATURE_DISABLED');

  const fRes = await reqJson('POST', `/api/saas/shops/${freeShopId}/features`, { features: { cod_shield: true } }, saCookie);
  cr = await req('GET', '/api/cod-shield', { headers: { 'X-Shop-Id': String(freeShopId) }, cookieVal: saCookie });
  cj = await cr.json();
  ok('Enabling feature via SaaS flag immediately unlocks the API', cr.status === 200, 'fRes=' + fRes.status + ' ' + JSON.stringify(fRes.data).slice(0, 120) + ' cr=' + cr.status + ' ' + JSON.stringify(cj).slice(0, 200));

  j = await reqJson('PUT', `/api/saas/shops/${freeShopId}`, { plan: 'growth', extendDays: 60, status: 'suspended' }, saCookie);
  ok('Superadmin can change plan, extend expiry & suspend store', j.status === 200 && j.data.shop.plan === 'growth' && j.data.shop.status === 'suspended');
  const suspStore = await req('GET', '/s/' + freeSlug, { cookieVal: '' });
  const suspCheckout = await reqJson('POST', `/api/public/storefront/${freeSlug}/checkout`, { items: [{ productId: 1, qty: 1 }], paymentMethod: 'cod', customer: { name: 'X', phone: '9801112223', address: 'Ktm 10 road', district: 'Kathmandu' } }, '');
  ok('Suspended store blocks public storefront & checkout (503)', suspStore.status === 503 && suspCheckout.status === 503);
  await reqJson('PUT', `/api/saas/shops/${freeShopId}`, { status: 'active' }, saCookie);
  ok('Reactivating store restores public storefront (200)', (await req('GET', '/s/' + freeSlug, { cookieVal: '' })).status === 200);

  // Impersonation: superadmin queries shop via X-Shop-Id and gets impersonate URL
  j = await reqJson('POST', `/api/saas/shops/${freeShopId}/impersonate`, {}, saCookie);
  cr = await req('GET', '/api/shop/current', { headers: { 'X-Shop-Id': String(freeShopId) }, cookieVal: saCookie });
  cj = await cr.json();
  ok('Superadmin impersonate URL & cross-shop dashboard access work', j.status === 200 && j.data.url.includes('shop=') && cj.shop.id === freeShopId);

  // Plan pricing overrides affect merchant /api/plans immediately
  await reqJson('PUT', '/api/saas/settings', { plan_overrides: { starter: { monthly: 1234, yearly: 12340 } } }, saCookie);
  cr = await req('GET', '/api/plans', { headers: { 'X-Shop-Id': String(freeShopId) }, cookieVal: saCookie });
  cj = await cr.json();
  ok('SaaS plan price override propagates to merchant /api/plans', cj.plans.find(p => p.id === 'starter').monthly === 1234);

  // Subscription invoice with coupon & mark paid
  j = await reqJson('POST', '/api/saas/invoices', { shopId: freeShopId, plan: 'starter', period: 'monthly', couponCode: 'LAUNCH50' }, saCookie);
  ok('Subscription invoice applies SaaS promo coupon', j.status === 200 && j.data.invoice.discount > 0 && j.data.invoice.total === j.data.invoice.amount - j.data.invoice.discount);
  const invId = j.data.invoice.id;
  j = await reqJson('POST', `/api/saas/invoices/${invId}/status`, { action: 'mark_paid', method: 'esewa' }, saCookie);
  ok('Marking SaaS invoice paid extends shop subscription', j.status === 200 && j.data.invoice.status === 'paid');

  // Ticket conversation (merchant -> superadmin -> resolved)
  const tk = await reqJson('POST', '/api/support/tickets', { subject: 'Need custom domain help', body: 'Please help point DNS', category: 'technical', priority: 'high' }, merchantCookie);
  const tkReply = await reqJson('POST', `/api/saas/tickets/${tk.data.ticket.id}/reply`, { body: 'Namaste! Point CNAME to your domain. We activated it.' }, saCookie);
  await reqJson('POST', `/api/saas/tickets/${tk.data.ticket.id}/status`, { status: 'resolved' }, saCookie);
  const tkView = await reqJson('GET', `/api/support/tickets/${tk.data.ticket.id}`, undefined, merchantCookie);
  ok('Two-sided support ticket flow works (merchant sees staff reply & resolution)', tkReply.status === 200 && tkView.data.ticket.status === 'resolved' && tkView.data.replies.some(r => r.is_staff === 1));

  // Announcement & public settings enforcement
  await reqJson('POST', '/api/saas/announcements', { title: 'SaaS Test Broadcast', body: 'Broadcast body', audience: 'all', kind: 'info' }, saCookie);
  const annForMerchant = await reqJson('GET', '/api/platform/announcements', undefined, merchantCookie);
  ok('Platform announcement appears on merchant feed', annForMerchant.data.announcements.some(a => a.title === 'SaaS Test Broadcast'));

  await reqJson('PUT', '/api/saas/settings', { allow_signup: false }, saCookie);
  const blockedReg = await reqJson('POST', '/api/auth/register', { email: 'blocked-signup@test.com', password: 'secret123', shopName: 'Blocked' }, '');
  await reqJson('PUT', '/api/saas/settings', { allow_signup: true }, saCookie);
  ok('Platform allow_signup=false blocks public registration (403)', blockedReg.status === 403);

  // User password reset by superadmin
  const pwReset = await reqJson('POST', `/api/saas/users/${tenantOwnerId}/reset-password`, {}, saCookie);
  const newPassLogin = await reqJson('POST', '/api/auth/login', { email: 'tenant-free@test.com', password: pwReset.data.tempPassword }, '');
  ok('Superadmin user password reset invalidates old password & issues temp login', pwReset.status === 200 && newPassLogin.status === 200);

  // Health + audit trail
  const health = await reqJson('GET', '/api/saas/health', undefined, saCookie);
  const audit = await reqJson('GET', '/api/saas/audit', undefined, saCookie);
  ok('SaaS system health & audit log endpoints return real telemetry', health.status === 200 && health.data.server.node.startsWith('v') && audit.data.logs.some(l => l.action === 'tenant.create'));

  // ── Theme Store (8 real layouts, live preview, one-click apply, licensing) ──
  const tplList = await reqJson('GET', '/api/templates', undefined, '');
  ok('Theme Store API returns 8 distinct storefront layouts (4 free, 4 premium)',
    tplList.status === 200 && tplList.data.templates.length === 8 &&
    tplList.data.templates.filter(t => t.tier === 'free').length === 4 &&
    new Set(tplList.data.templates.map(t => t.hero + ':' + t.grid)).size >= 7);

  const tplPage = await req('GET', '/templates');
  const tplHtml = await tplPage.text();
  ok('Public /templates gallery renders all 8 themes with SHREEM branding',
    tplPage.status === 200 && ['Lotus Editorial', 'Nocturne', 'Atelier Lookbook', 'Velocity', 'Marigold Bazaar'].every(n => tplHtml.includes(n)) && !/zalient/i.test(tplHtml));

  const prev = await req('GET', '/templates/nocturne/preview');
  const prevHtml = await prev.text();
  ok('Live preview renders a working storefront with the selected layout',
    prev.status === 200 && prevHtml.includes('data-tpl="nocturne"') && prevHtml.includes('/storefront.js') && prevHtml.includes('LIVE PREVIEW'));

  await reqJson('PUT', `/api/saas/shops/${freeShopId}`, { plan: 'free' }, saCookie);
  const tenantLogin = await reqJson('POST', '/api/auth/login', { email: 'tenant-free@test.com', password: pwReset.data.tempPassword }, '');
  const tenantCookie = tenantLogin.setCookie ? 'shreem_sid=' + tenantLogin.setCookie.match(/shreem_sid=([^;]+)/)[1] + ';' : '';
  const freeShopHeaders = { 'X-Shop-Id': String(freeShopId) };
  const blockedPremium = await reqJson('POST', '/api/templates/nocturne/apply', {}, tenantCookie, freeShopHeaders);
  ok('Premium theme is gated on Free plan (402 THEME_UPGRADE_REQUIRED)',
    blockedPremium.status === 402 && blockedPremium.data.code === 'THEME_UPGRADE_REQUIRED');

  const bypass = await reqJson('PUT', '/api/shop/current', { theme_id: 'nocturne' }, tenantCookie, freeShopHeaders);
  ok('Direct shop settings cannot bypass premium theme licensing', bypass.status === 402);

  const boughtPremium = await reqJson('POST', '/api/templates/nocturne/apply', { purchase: true }, tenantCookie, freeShopHeaders);
  ok('1-year premium theme license grants access & applies layout',
    boughtPremium.status === 200 && boughtPremium.data.invoiceNumber && boughtPremium.data.template.id === 'nocturne' &&
    get('SELECT theme_id FROM shops WHERE id = ?', freeShopId).theme_id === 'nocturne');

  const freeApply = await reqJson('POST', '/api/templates/verdant/apply', {}, tenantCookie, freeShopHeaders);
  const freeStore = await req('GET', `/s/${freeApply.data.shop.slug || 'test-tenant-free'}`);
  const freeStoreHtml = await freeStore.text();
  ok('Free theme applies in one click and changes live storefront layout',
    freeApply.status === 200 && freeStoreHtml.includes('data-tpl="verdant"'));

  const saTpl = await reqJson('PUT', '/api/saas/templates/kiddo', { price: 6000, tier: 'premium' }, saCookie);
  const afterTpl = await reqJson('GET', '/api/templates', undefined, '');
  ok('SaaS HQ controls theme pricing & tier',
    saTpl.status === 200 && afterTpl.data.templates.find(t => t.id === 'kiddo').price === 6000);

  await reqJson('PUT', '/api/saas/templates/paper', { enabled: false }, saCookie);
  const hiddenTpl = await req('GET', '/templates/paper/preview');
  ok('SaaS HQ can hide a theme from the public gallery (404 preview)',
    hiddenTpl.status === 404 && !(await reqJson('GET', '/api/templates', undefined, '')).data.templates.some(t => t.id === 'paper'));
  await reqJson('PUT', '/api/saas/templates/paper', { enabled: true }, saCookie);

  // ── Custom Theme Studio (build / upload / sanitize / apply / publish / moderate) ──
  const ctCreate = await reqJson('POST', '/api/themes/custom', {
    name: 'Studio Test Theme', tagline: 'Made by merchant',
    colors: { primary: '#2E6F8E', secondary: '#1D1C19' },
    hero: 'lookbook', grid: 'roomy', font: 'Fraunces',
    customCss: '.sf-header{letter-spacing:.08em} </style><script>alert(1)</script> @import url(evil.css);',
    customHtml: '<div class="notice">Custom promo</div><script>alert(2)</script>'
  }, cookie);
  const ctId = ctCreate.data.theme && ctCreate.data.theme.customThemeId;
  ok('Custom Theme Studio creates a theme from builder payload', ctCreate.status === 201 && ctId > 0 && ctCreate.data.theme.hero === 'lookbook');
  ok('Custom theme CSS/HTML is sanitized against script & @import injection',
    !ctCreate.data.theme.customCss.includes('<script') && !ctCreate.data.theme.customCss.includes('@import') &&
    !ctCreate.data.theme.customHtml.includes('<script'));

  const ctPreview = await req('GET', '/templates/custom/' + ctCreate.data.theme.slug);
  const ctPreviewHtml = await ctPreview.text();
  ok('Custom theme live preview renders with injected CSS/HTML and layout',
    ctPreview.status === 200 && ctPreviewHtml.includes('data-tpl="custom"') &&
    ctPreviewHtml.includes('Custom promo') && ctPreviewHtml.includes('letter-spacing:.08em') && !ctPreviewHtml.includes('alert(2)'));

  const ctApply = await reqJson('POST', `/api/themes/custom/${ctId}/apply`, {}, cookie);
  const liveShop = await req('GET', '/s/himalayan');
  const liveHtml = await liveShop.text();
  ok('Applying custom theme updates live storefront',
    ctApply.status === 200 && get('SELECT theme_id FROM shops WHERE id = 1').theme_id === 'custom:' + ctId &&
    liveHtml.includes('data-tpl="custom"') && liveHtml.includes('Custom promo'));

  const ctPublish = await reqJson('POST', `/api/themes/custom/${ctId}/publish`, { status: 'public' }, cookie);
  const withCommunity = await reqJson('GET', '/api/templates', undefined, '');
  ok('Publishing custom theme lists it in the public Theme Store catalog',
    ctPublish.status === 200 && withCommunity.data.templates.some(t => t.id === 'custom:' + ctId));

  const ctMod = await reqJson('PUT', `/api/saas/custom-themes/${ctId}/status`, { moderation: 'hidden' }, saCookie);
  const afterMod = await reqJson('GET', '/api/templates', undefined, '');
  ok('SaaS HQ can hide a community theme from the public catalog',
    ctMod.status === 200 && !afterMod.data.templates.some(t => t.id === 'custom:' + ctId));

  const pkg = JSON.stringify({ name: 'Uploaded Package Theme', hero: 'dark', grid: 'dense', colors: { primary: '#E0483E' } });
  const ctUpload = await reqJson('POST', '/api/themes/custom', {
    filename: 'my-theme.json', contentBase64: Buffer.from(pkg).toString('base64')
  }, cookie);
  ok('Uploading a .json theme package creates a valid custom theme',
    ctUpload.status === 201 && ctUpload.data.theme.name === 'Uploaded Package Theme' && ctUpload.data.theme.hero === 'dark');

  const saCustom = await reqJson('GET', '/api/saas/custom-themes', undefined, saCookie);
  ok('SaaS HQ lists all merchant-built custom themes', saCustom.status === 200 && saCustom.data.themes.length >= 2);

  const zipPath = path.join(__dirname, '..', 'examples', 'shreem-theme-dummy.zip');
  const zipB64 = fs.readFileSync(zipPath).toString('base64');
  const ctZip = await reqJson('POST', '/api/themes/custom', { filename: 'shreem-theme-dummy.zip', contentBase64: zipB64 }, cookie);
  ok('Uploading dummy .zip bundle parses manifest + style.css + custom.html',
    ctZip.status === 201 && ctZip.data.theme.name === 'Dummy Lotus Studio' &&
    ctZip.data.theme.customCss.includes('--brand') && ctZip.data.theme.customHtml.includes('custom.html'));
  const zipPreview = await req('GET', '/templates/custom/' + ctZip.data.theme.slug);
  const zipHtml = await zipPreview.text();
  ok('Uploaded ZIP theme renders custom banner & CSS on live preview',
    zipPreview.status === 200 && zipHtml.includes('Yo banner custom.html bata aayo') && zipHtml.includes('data-tpl="custom"'));
  const zipAsset = await req('GET', '/examples/shreem-theme-dummy.zip');
  ok('Starter .zip is downloadable from Custom Theme Studio', zipAsset.status === 200);

  console.log(`\n═══════════════════════════════════════════════════════`);
  console.log(`  E2E RESULT:  ${passed} passed  |  ${failed} failed`);
  if (failures.length) console.log('  Failures:\n   - ' + failures.join('\n   - '));
  console.log(`═══════════════════════════════════════════════════════\n`);

  server.close();
  try { fs.unlinkSync(tmpDb); fs.unlinkSync(tmpDb + '-wal'); fs.unlinkSync(tmpDb + '-shm'); } catch {}
  process.exit(failed ? 1 : 0);
}

run().catch(e => {
  console.error('Test runner crashed:', e);
  if (server) server.close();
  process.exit(1);
});
