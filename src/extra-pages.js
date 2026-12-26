const fs = require('fs');
const path = require('path');

module.exports = ({ asset, esc }) => {
  const A = (u) => asset(u);
  const contentDir = path.join(__dirname, 'content');
  const read = (slug) => fs.readFileSync(path.join(contentDir, slug + '.html'), 'utf8');

  const logo = A('https://shreem.shop/images/logos/shreem-shop-black.png');
  const googleG = `<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M21.6 12.2c0-.7-.1-1.4-.2-2H12v3.8h5.4c-.2 1.2-.9 2.3-2 3v2.5h3.2c1.9-1.7 3-4.3 3-7.3z"/><path fill="#34A853" d="M12 22c2.7 0 5-.9 6.6-2.5l-3.2-2.5c-.9.6-2 1-3.4 1-2.6 0-4.8-1.8-5.6-4.2H3.1v2.6A10 10 0 0 0 12 22z"/><path fill="#FBBC05" d="M6.4 13.8a6 6 0 0 1 0-3.6V7.6H3.1a10 10 0 0 0 0 8.8l3.3-2.6z"/><path fill="#EA4335" d="M12 6.2c1.5 0 2.8.5 3.8 1.5l2.9-2.9A10 10 0 0 0 3.1 7.6l3.3 2.6c.8-2.4 3-4 5.6-4z"/></svg>`;

  const authPage = (title) => ({
    title,
    noChrome: true,
    bodyClass: 'auth-body',
    content: `<div class="auth-shell">
<section class="auth-showcase" aria-label="SHREEM Shop showcase">
  <span class="auth-badge"><i></i>Made in Nepal · for Nepali sellers</span>
  <h1>Your whole shop,<br><span>one calm dashboard.</span></h1>
  <p>Orders, payments, couriers and stock stay in step, and you keep every rupee with <b>0% commission.</b></p>
  <div class="auth-dash">
    <div class="auth-dash-top"><span>Today · example shop</span><span class="auth-dash-live"><i></i> Live</span></div>
    <h2>Live Sales</h2>
    <div class="auth-dash-amount"><b>Rs 53,850</b><svg class="auth-dash-chart" viewBox="0 0 110 42"><path d="M2 34 L22 30 L38 32 L55 22 L72 26 L88 14 L108 8" fill="none" stroke="#60a5fa" stroke-width="2"/></svg></div>
    <div style="color:#5ee9b5;font-size:11px;margin-top:4px">+18% on last week · 24 orders</div>
    <div class="auth-orders">
      <div class="auth-order"><span class="auth-order-icon"><img src="${A('https://shreem.shop/images/payment-methods/cod.png')}" alt=""></span><span class="auth-order-text"><b>New order #1044</b><small>1 item · Pokhara</small></span><b>Rs 5,600</b><span class="auth-order-tag is-order">Order</span></div>
      <div class="auth-order"><span class="auth-order-icon"><img src="${A('https://shreem.shop/images/payment-methods/fonepay.png')}" alt=""></span><span class="auth-order-text"><b>Paid with Fonepay</b><small>Order #1041</small></span><b>Rs 1,890</b><span class="auth-order-tag is-paid">Paid</span></div>
      <div class="auth-order"><span class="auth-order-icon"><img src="${A('https://shreem.shop/images/delivery-partners/pathao.png')}" alt=""></span><span class="auth-order-text"><b>Sent to Pathao</b><small>Order #1039 · tracking ready</small></span><span class="auth-order-tag is-shipped">Shipped</span></div>
      <div class="auth-order"><span class="auth-order-icon"><img src="${A('https://shreem.shop/images/payment-methods/esewa.png')}" alt=""></span><span class="auth-order-text"><b>New order #1043</b><small>2 items · Kathmandu</small></span><b>Rs 2,450</b><span class="auth-order-tag is-order">Order</span></div>
    </div>
    <p class="auth-dash-cap">An example of the dashboard. Your shop shows its own orders.</p>
  </div>
  <div class="auth-stats"><div><b>5,000+</b><span>merchants</span></div><div><b>0%</b><span>commission, ever</span></div><div><b>2 min</b><span>to your first product</span></div></div>
  <div class="auth-works">WORKS WITH</div>
  <div class="auth-icons">
    ${['fonepay.png','esewa.png','khalti.png','cod.png'].map(f=>`<span><img src="${A('https://shreem.shop/images/payment-methods/'+f)}" alt=""></span>`).join('')}
    ${['pathao.png','ncm.png','upaya.png'].map(f=>`<span><img src="${A('https://shreem.shop/images/delivery-partners/'+f)}" alt=""></span>`).join('')}
  </div>
</section>
<section class="auth-panel">
  <header class="auth-top"><a class="logo" href="/" aria-label="SHREEM Shop home"><img src="${logo}" alt="" width="368" height="176"></a><a class="auth-back" href="/">← Website</a></header>
  <main class="auth-center"><div class="auth-box">
    <h1 class="auth-title">Sign in to SHREEM</h1>
    <p class="auth-sub">Use Google, or get a 6-digit code by email. No password to remember.</p>
    <button type="button" class="auth-google">${googleG} Continue with Google</button>
    <div class="auth-divider">or use your email</div>
    <label class="auth-label" for="auth-email">Email</label>
    <form id="auth-form">
      <div class="auth-field"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"></rect><path d="m3 7 9 6 9-6"></path></svg><input id="auth-email" type="email" placeholder="you@yourshop.com" autocomplete="email"></div>
      <button type="submit" class="auth-submit">Email me a code <span aria-hidden="true">→</span></button>
    </form>
    <div class="auth-note"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><path d="M12 3a6 6 0 0 1 6 6v2a6 6 0 0 1-12 0V9a6 6 0 0 1 6-6zM5 11a7 7 0 0 0 14 0"></path></svg><span><b>New to SHREEM?</b> Sign in with any email. We create your free account after the code. No card needed.</span></div>
    <p class="auth-terms">By continuing, you agree to our <a href="/terms-of-service">Terms</a>, <a href="/privacy-policy">Privacy Policy</a> and <a href="/terms-of-service">Refund Policy</a>.</p>
  </div></main>
  <footer class="auth-bottom"><span>© 2026 SHREEM Shop · Made in Nepal</span><a href="https://play.google.com/store/apps/details?id=com.shreemnepal.shreemshop" target="_blank" rel="noopener noreferrer">Get the Android app</a></footer>
</section>
</div>`
  });

  const compareSection = `<section class="section pp-compare" aria-label="Every plan, side by side">
<div class="container">
  <div class="pp-section-head"><span class="tpath">shreem ~/compare --side-by-side</span><h2 class="h-big">Every plan, <span style="color:#2563eb">side by side.</span></h2><p class="pp-section-sub">Open a category to see exactly what changes when you upgrade.</p></div>
  <div class="pp-mob-tabs"><button type="button">Free Plan</button><button type="button">Startup Plan</button><button type="button" class="on">Premium Plan ★</button></div>
  <div class="pp-tbl-cat"><button type="button">Store limits <span>⌃</span></button></div>
  <div class="pp-tbl"><div class="pp-tbl-row"><span>Products</span><b>Unlimited</b></div><div class="pp-tbl-row"><span>Orders / month</span><b>Unlimited</b></div><div class="pp-tbl-row"><span>Staff accounts</span><b>Unlimited</b></div><div class="pp-tbl-row"><span>Storage</span><b>Unlimited</b></div><div class="pp-tbl-row"><span>Free AI credits / month</span><b>2,000</b></div></div>
  <div class="pp-tbl-cat"><button type="button">Design <span>⌃</span></button></div>
  <div class="pp-tbl"><div class="pp-tbl-row"><span>All free templates</span><b>✓</b></div><div class="pp-tbl-row"><span>Premium templates</span><b>–</b></div><div class="pp-tbl-row"><span>Visual website editor</span><b>✓</b></div><div class="pp-tbl-row"><span>Code (Liquid) editor</span><b>✓</b></div></div>
  <div class="pp-tbl-cat"><button type="button">Checkout &amp; selling <span>⌃</span></button></div>
  <div class="pp-tbl"><div class="pp-tbl-row"><span>Customer accounts &amp; login</span><b>✓</b></div><div class="pp-tbl-row"><span>Checkout map picker</span><b>✓</b></div><div class="pp-tbl-row"><span>Direct checkout links</span><b>✓</b></div><div class="pp-tbl-row"><span>Combo / bundle products</span><b>✓</b></div><div class="pp-tbl-row"><span>Product add-ons</span><b>✓</b></div><div class="pp-tbl-row"><span>Digital products</span><b>✓</b></div><div class="pp-tbl-row"><span>Product steps</span><b>✓</b></div><div class="pp-tbl-row"><span>Product video</span><b>✓</b></div></div>
  <div class="pp-tbl-cat"><button type="button">Payments &amp; delivery <span>⌃</span></button></div>
  <div class="pp-tbl"><div class="pp-tbl-row"><span>Payment methods</span><b>10 methods</b></div><div class="pp-tbl-row"><span>Delivery partners</span><b>8 couriers</b></div></div>
  <div class="pp-tbl-cat"><button type="button">Marketing &amp; AI <span>⌃</span></button></div>
  <div class="pp-tbl"><div class="pp-tbl-row"><span>Advanced analytics</span><b>✓</b></div><div class="pp-tbl-row"><span>All premium apps</span><b>–</b></div><div class="pp-tbl-row"><span>Email template editor</span><b>✓</b></div></div>
  <div class="pp-tbl-cat"><button type="button">Business Email <span>⌃</span></button></div>
  <div class="pp-tbl"><div class="pp-tbl-row"><span>Business Email (own domain)</span><b>✓</b></div><div class="pp-tbl-row"><span>Email aliases</span><b>20</b></div><div class="pp-tbl-row"><span>Manual emails / month</span><b>1,000</b></div><div class="pp-tbl-row"><span>Custom SMTP sender</span><b>✓</b></div></div>
  <div class="pp-tbl-cat"><button type="button">Automation &amp; growth <span>⌃</span></button></div>
  <div class="pp-tbl"><div class="pp-tbl-row"><span>Staff accounts &amp; permissions</span><b>✓</b></div><div class="pp-tbl-row"><span>Inventory management</span><b>✓</b></div></div>
</div>
</section>`;

  let pricingHtml = read('pricing');
  const whyIdx = pricingHtml.indexOf('class="section pp-why"');
  if (whyIdx > 0) {
    const insertAt = pricingHtml.lastIndexOf('<section', whyIdx);
    pricingHtml = pricingHtml.slice(0, insertAt) + compareSection + pricingHtml.slice(insertAt);
  }

  const routes = {
    pricing: { title: 'Pricing | SHREEM Shop | Launch free, scale when you\'re ready', bodyClass: 'shreem-body', content: `<div class="landing-scope lt-page">${pricingHtml}</div>` },
    templates: { title: 'Storefront Themes | SHREEM Shop Theme Store', bodyClass: 'shreem-body', content: `<div class="landing-scope lt-page"><main class="flex-1 @container py-2">${read('templates')}</main></div>` },
    blogs: { title: 'Blog - SHREEM Shop', bodyClass: 'shreem-body', content: `<div class="landing-scope lt-page"><main class="flex-1 @container py-2">${read('blogs')}</main></div>` },
    develop: { title: 'Developer guide | Build on SHREEM Shop', bodyClass: 'shreem-body', content: `<div class="landing-scope lt-page">${read('develop')}</div>` },
    'privacy-policy': { title: 'SHREEM Shop - Build Free Ecommerce Website in Nepal', bodyClass: 'shreem-body', content: `<div class="landing-scope lt-page">${read('privacy-policy')}</div>` },
    'terms-of-service': { title: 'SHREEM Shop - Build Free Ecommerce Website in Nepal', bodyClass: 'shreem-body', content: `<div class="landing-scope lt-page">${read('terms-of-service')}</div>` },
    'templates/6a9941cb0857dbc9aef447e4': { title: 'Vision | SHREEM Shop Theme Store', bodyClass: 'shreem-body', content: `<div class="landing-scope lt-page"><main class="flex-1 @container py-2">${read('templates-6a9941cb0857dbc9aef447e4')}</main></div>` },
    'templates/6a965e45ddef5227f6424588': { title: 'Stockist | SHREEM Shop Theme Store', bodyClass: 'shreem-body', content: `<div class="landing-scope lt-page"><main class="flex-1 @container py-2">${read('templates-6a965e45ddef5227f6424588')}</main></div>` },
    'templates/6a8c0b1a8ea3f1d62483f616': { title: 'Soft | SHREEM Shop Theme Store', bodyClass: 'shreem-body', content: `<div class="landing-scope lt-page"><main class="flex-1 @container py-2">${read('templates-6a8c0b1a8ea3f1d62483f616')}</main></div>` },
    login: authPage('SHREEM Ecommerce'),
    apps: authPage('SHREEM Ecommerce'),
    'settings/domains': {
      title: '404: This page could not be found.',
      noChrome: true,
      bodyClass: 'notfound-body',
      content: `<main class="notfound"><h1 class="next-error-h1">404</h1><div class="notfound-line"></div><h2>This page could not be found.</h2></main>`
    }
  };
  return routes;
};
