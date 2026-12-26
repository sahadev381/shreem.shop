module.exports = ({ asset, esc }) => {
  const { icon, arrow, chevron } = require('./chrome.js')({ asset, esc });
  const data = require('./data-home.json');
  const A = (u) => asset(u);
  const E = esc;

  const promptForm = (extraClass = '') => `<form class="prompt-row ${extraClass}">
  <label class="prompt">
    ${icon('M7 2.5h10a2.5 2.5 0 0 1 2.5 2.5v14a2.5 2.5 0 0 1-2.5 2.5H7A2.5 2.5 0 0 1 4.5 19V5A2.5 2.5 0 0 1 7 2.5zM11 18.5h2')}
    <span class="sr-only">Choose your shop name</span>
    <input type="text" placeholder="yourshop" autocomplete="off" autocapitalize="none" spellcheck="false" name="shop">
    <span class="prompt-suffix" aria-hidden="true">.shreem.shop</span>
    <button class="btn btn-primary" type="submit">Claim free store</button>
  </label>
  <button class="btn btn-primary btn-lg prompt-mobile-go" type="submit">Claim free store</button>
</form>`;

  const whoCard = (m) => `<a class="who" href="${E(m.href)}" target="_blank" rel="noopener noreferrer">
  <span class="who-logo"><img src="${A(m.img)}" alt="" loading="eager" decoding="async"></span>
  <b class="m-ellipsis">${E(m.name)}</b><span class="m-ellipsis">${E(m.domain)}</span>
</a>`;

  const shotCard = (s, dup = false) => `<a class="shot" href="${E(s.href)}" target="_blank" rel="noopener noreferrer"${dup ? ' tabindex="-1"' : ''}>
  <img src="${A(s.img)}" alt="${E(s.name)} storefront" loading="eager" decoding="async">
  <div class="shot-meta"><div><b>${E(s.name)}</b><span>${E(s.domain)}</span></div>${icon('M7 17 17 7M8 7h9v9')}</div>
</a>`;

  const merchantTrack = data.merchants.concat(data.merchants).map(whoCard).join('');
  const shotTrack = data.shots.concat(data.shots).map(s => shotCard(s, false)).join('');

  const hero = `<section class="hero" id="top">
<div class="container hero-copy">
  <p class="eyebrow">Ecommerce platform built for Nepal</p>
  <h1 class="h1 hero-title">
    <span>Build your free online store with</span>
    <span class="hero-row">
      <span class="pill"><span class="pill-glow" aria-hidden="true"></span><span class="pill-stage" id="pill-stage">
        <span class="pill-line" aria-hidden="true">Nepali payments</span>
        <span class="pill-line is-out" aria-hidden="true">courier booking</span>
        <span class="pill-line is-active">one stock count</span>
        <span class="pill-line" aria-hidden="true">a counter POS</span>
        <span class="pill-line" aria-hidden="true">an AI assistant</span>
      </span></span>
      <span>built in</span>
    </span>
  </h1>
  <p class="lead">Pick a shop name and share one link. SHREEM takes FonePay, eSewa and Khalti, keeps stock in sync and books the courier, at 0% platform commission.</p>
  <form class="prompt-row" id="hero-prompt">
    <label class="prompt">
      ${icon('M7 2.5h10a2.5 2.5 0 0 1 2.5 2.5v14a2.5 2.5 0 0 1-2.5 2.5H7A2.5 2.5 0 0 1 4.5 19V5A2.5 2.5 0 0 1 7 2.5zM11 18.5h2')}
      <span class="sr-only">Choose your shop name</span>
      <input type="text" placeholder="yourshop" autocomplete="off" autocapitalize="none" spellcheck="false" name="shop">
      <span class="prompt-suffix" aria-hidden="true">.shreem.shop</span>
      <button class="btn btn-primary" type="submit">Claim free store</button>
    </label>
    <button class="btn btn-primary btn-lg prompt-mobile-go" type="submit">Claim free store</button>
    <span class="prompt-or">or</span>
    <a class="btn btn-outline btn-lg" href="https://www.youtube.com/watch?v=xoJeqwzptso" target="_blank" rel="noopener noreferrer">${icon('M8 5.5v13l11-6.5z')} Watch demo</a>
  </form>
</div>
<div class="dm-player">
  <div class="dm-frame"><div class="dm-fit" style="aspect-ratio:960/560">
    <div class="dm-demo-surface" id="dm-surface">
      <div class="dm-ad-bars" aria-hidden="true"><i><b></b></i><i><b></b></i><i><b></b></i><i><b></b></i></div>
      <div class="dm-ad-cap"><p class="dm-ad-head">Go online in under a minute.</p><p class="dm-ad-sub">Name your shop, pick a logo, and your store is live.</p></div>
      <div class="dm-float-card">
        <div class="dm-float-title">You're all set!</div>
        <div class="dm-float-sub">Your store is ready for business</div>
        <div class="dm-float-site"><b>Himal Tea House</b> is ready to go<br><span>himalteahouse.shreem.shop</span></div>
        <div class="dm-float-live"><i class="dm-live"></i> Live · Took 38 seconds</div>
        <div class="dm-float-cities">Pokhara Biratnagar Dhangadhi Jumla Doti Kathmandu</div>
        <div class="dm-float-orders">Orders sent · 0 of 3 picked up</div>
        <div class="dm-float-ai">Choose your shop name · AI assistant · account</div>
      </div>
    </div>
  </div></div>
  <div class="dm-steps">
    <button class="dm-pause" type="button" aria-label="Pause the demo">${icon('M9 5v14M15 5v14', 'icon')}Pause</button>
    <button type="button" class="dm-step is-on" aria-pressed="true"><span>Go online in under a minute</span><i class="dm-step-bar"><b></b></i></button>
    <button type="button" class="dm-step" aria-pressed="false"><span>Visual editor</span><i class="dm-step-bar"><b></b></i></button>
    <button type="button" class="dm-step" aria-pressed="false"><span>One-click delivery</span><i class="dm-step-bar"><b></b></i></button>
    <button type="button" class="dm-step" aria-pressed="false"><span>Orders from DMs<em class="dm-soon">Soon</em></span><i class="dm-step-bar"><b></b></i></button>
  </div>
</div>
<ul class="container trust" aria-label="What you get with SHREEM">
  <li>${icon('M12 3a4 4 0 0 1 4 4v2a4 4 0 0 1-8 0V7a4 4 0 0 1 4-4zM5 11a7 7 0 0 0 14 0')}<b>AI automation</b></li>
  <li>${icon('m20 6-11 11-5-5')}<b>Free to start</b></li>
  <li>${icon('m20 6-11 11-5-5')}<b>No commissions</b></li>
  <li>${icon('m20 6-11 11-5-5')}<b>Themes and apps</b></li>
</ul>
</section>`;

  const proof = `<section class="proof section" id="stores">
<h2 class="proof-title">5,000+ merchants onboarded. Every store below is live on SHREEM.</h2>
<div class="marquee" style="--dur:60s"><div class="marquee-track">${merchantTrack}</div></div>
</section>`;

  const features = `<section class="section" id="features">
<div class="container stack">
  <header class="section-head">
    <p class="eyebrow">${icon('M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4', 'icon')}Built for Nepal</p>
    <h2 class="h2">Local payments and couriers, wired into every order</h2>
    <p class="lead">The gateways and delivery partners your customers already use, working from the same order instead of five separate tabs.</p>
  </header>
  <div class="grid-2">
    <article class="feature">
      <div class="media media-3x2"><div class="backdrop bd-slate"></div><div class="mock">
        <div class="m-row" style="width:100%;justify-content:center">
          <div class="m-glass hide-sm" style="padding:12px;display:flex;flex-direction:column;align-items:center;gap:6px"><span class="lm-scan">${icon('M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3z')}</span><span class="m-label">Scan to pay</span></div>
          <div class="m-grow lm-pay-wrap"><div class="lm-pay-card">
            <div class="lm-pay-head"><b>Checkout</b><span>Rs 3,100</span></div>
            <span class="lm-pay-label">Pay with</span>
            <div class="lm-pay-opt is-on"><img src="${A('https://shreem.shop/images/payment-methods/esewa.png')}" alt="" class="lm-pay-logo"><span class="lm-pay-name"><b>eSewa</b><em>Wallet</em></span><i class="lm-pay-radio"></i></div>
            <div class="lm-pay-opt"><img src="${A('https://shreem.shop/images/payment-methods/khalti.png')}" alt="" class="lm-pay-logo"><span class="lm-pay-name"><b>Khalti</b><em>Wallet</em></span><i class="lm-pay-radio"></i></div>
            <div class="lm-pay-opt"><span class="lm-pay-logo is-qr">${icon('M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3z')}</span><span class="lm-pay-name"><b>QR payment</b><em>Any bank app</em></span><i class="lm-pay-radio"></i></div>
            <span class="lm-pay-btn">Pay Rs 3,100 with eSewa</span>
          </div></div>
        </div>
      </div></div>
      <div class="feature-text"><h3 class="h3">Direct payments</h3><p class="body">Connect FonePay, eSewa, Khalti, Stripe, a personal QR or cash on delivery. Money goes through the payment method you control, and SHREEM takes 0% platform commission on every order.</p></div>
    </article>
    <article class="feature">
      <div class="media media-3x2"><div class="backdrop bd-teal"></div><div class="mock">
        <div class="lm-map-wrap">
          <svg class="lm-map" viewBox="0 0 480 220" aria-hidden="true"><rect width="480" height="220" fill="#eef4ff"/><path d="M0 60 Q120 20 240 80 T480 60 M0 150 Q150 120 280 160 T480 140 M80 0 Q110 110 60 220 M230 0 Q270 110 220 220 M380 0 Q350 120 410 220" fill="none" stroke="#dbeafe" stroke-width="2"/></svg>
          <div class="lm-map-legend"><div class="lm-map-track">
            ${[0,1].map(pass => ['pathao.png|Pathao','ncm.png|Nepal Can Move','upaya.png|Upaya','danfe.png|Danfe Express','daraz.svg|Daraz Dex','pickanddrop.png|Pick & Drop','hello-service-nepal.jpeg|Hello Service','google-express.jpeg|Google Express'].map(pair => {
              const [f, label] = pair.split('|');
              return `<span class="lm-map-chip"${pass ? ' aria-hidden="true"' : ''}><img src="${A('https://shreem.shop/images/delivery-partners/' + f)}" alt="">${E(label)}</span>`;
            }).join('')).join('')}
          </div></div>
          <span class="lm-map-count"><i class="dm-live"></i>5 orders out from Kathmandu</span>
        </div>
      </div></div>
      <div class="feature-text"><h3 class="h3">Multiple courier options</h3><p class="body">Choose Pathao, Nepal Can Move, Upaya, Danfe Express, Daraz Dex, Pick &amp; Drop, Hello Service or Google Express from inside the order. Customer and parcel details travel with it, so nobody retypes an address.</p></div>
    </article>
  </div>
</div>
</section>`;

  const workflow = `<section class="section" id="workflow">
<div class="container stack">
  <header class="section-head">
    <p class="eyebrow">${icon('M3 12a9 9 0 0 1 15-6.7L21 8M21 3v5h-5M21 12a9 9 0 0 1-15 6.7L3 16M3 21v-5h5', 'icon')}From post to delivered order</p>
    <h2 class="h2">Stop taking orders in DMs, let one link do it</h2>
    <p class="lead">Share one link. Customers order themselves, and payment, stock and courier details stay together.</p>
  </header>
  <div class="media media-wide"><div class="backdrop bd-warm"></div><div class="flow">
    <div class="flow-step">
      <div class="m-panel" style="display:flex;align-items:center;justify-content:center;gap:10px">
        <div style="display:flex;flex-direction:column;gap:6px;align-items:center">${['is-IG','is-FB','is-TT','is-WA'].map(c=>`<span class="dm-ch ${c}">${c==='is-IG'?'IG':c==='is-FB'?'FB':c==='is-TT'?'TT':'WA'}</span>`).join('')}</div>
        <div style="background:#fff;border-radius:14px;box-shadow:0 0 0 1px #0f172a0f,0 12px 30px -12px #0f172a26;padding:18px;width:170px;text-align:left"><b style="font-size:12px">Himal Tea House</b><p style="font-size:10px;color:#0f172a94;margin:4px 0 12px">Fresh tea from Ilam 🍃</p><div style="font-size:10px;border-top:1px solid #0f172a12;padding-top:8px">Ilam Green Tea × 2 <b>Rs 1,200</b></div><div style="background:#2563eb;color:#fff;font-size:10px;font-weight:600;text-align:center;border-radius:99px;padding:7px;margin-top:10px">Pay by QR</div></div>
      </div>
      <h3>${icon('M7 17 17 7M8 7h9v9', 'icon')}Share one link</h3>
      <p>Put your store link in your Instagram or TikTok bio. Products and prices stay current.</p>
    </div>
    <div class="flow-step">
      <div class="m-panel" style="display:flex;align-items:center;justify-content:center">
        <div style="background:#fff;border-radius:14px;box-shadow:0 0 0 1px #0f172a0f,0 12px 30px -12px #0f172a26;padding:16px;width:165px;text-align:left;font-size:10px">
          <div style="display:flex;justify-content:space-between;font-weight:600;margin-bottom:8px"><span>Order</span><span>Rs 3,100</span></div>
          <div style="display:flex;justify-content:space-between;color:#0f172a94;margin-bottom:6px"><span>Ilam Green Tea × 2</span><span>Rs 1,200</span></div>
          <div style="display:flex;justify-content:space-between;color:#0f172a94;margin-bottom:10px"><span>Gift box · delivery</span><span>Rs 1,900</span></div>
          <div style="background:#2563eb;color:#fff;font-weight:600;text-align:center;border-radius:99px;padding:7px">Pay &amp; confirm order</div>
        </div>
      </div>
      <h3>${icon('M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3z', 'icon')}Customer checks out</h3>
      <p>They pay with FonePay, eSewa, Khalti or cash on delivery, so no order details get lost in DMs.</p>
    </div>
    <div class="flow-step">
      <div class="m-panel" style="display:flex;align-items:center;justify-content:center;gap:10px">
        <div style="background:#fff;border-radius:10px;padding:10px 12px;text-align:center;box-shadow:0 0 0 1px #0f172a0f"><b style="font-size:18px;display:block">18</b><span style="font-size:8px;color:#0f172a94">in stock</span></div>
        <div style="background:#fff;border-radius:10px;padding:8px 10px;display:flex;align-items:center;gap:6px;box-shadow:0 0 0 1px #0f172a0f"><span style="font-size:10px;font-weight:600">PICKUP</span>${icon('M2 6h11v10H2zM13 9h4.5L21 12.5V16h-8z', 'icon')}</div>
      </div>
      <h3>${icon('M4 7h16v13H4zM8 7V5a4 4 0 0 1 8 0v2', 'icon')}Stock and courier update</h3>
      <p>SHREEM reserves the stock, creates the order and prepares the courier pickup. Your team handles it once.</p>
    </div>
  </div>
</div>
</section>`;

  const dashboard = `<section class="section" id="dashboard">
<div class="container stack">
  <header class="section-head">
    <p class="eyebrow">${icon('M4 20V10M10 20V4M16 20v-7M21 20H3', 'icon')}SHREEM dashboard</p>
    <h2 class="h2">See what happened, then act on it</h2>
    <p class="lead">Revenue, orders, customers, inventory, delivery and POS live in one dashboard you can arrange around how you work.</p>
  </header>
  <div class="media"><div class="backdrop bd-ember"></div><div class="dm-dash is-started"><div class="dm-fit" style="aspect-ratio:1120/600"><div class="dm-dash-in">
    <div class="dm-dash-top"><b>Good afternoon, Himal Tea House</b><span class="dm-live-pill"><i class="dm-live"></i> Store is live</span></div>
    <div class="dm-kpis">
      <div class="dm-kpi"><span>Revenue · this month</span><b>Rs 2,10,001</b><em>+18% vs last month</em></div>
      <div class="dm-kpi"><span>Orders</span><b>191</b><em>+12% vs last month</em></div>
      <div class="dm-kpi"><span>Visitors</span><b>3,893</b><em>+9% vs last month</em></div>
      <div class="dm-kpi"><span>Conversion</span><b>3.5%</b><em>+0.4% vs last month</em></div>
    </div>
    <div class="dm-dash-row">
      <div class="dm-panel dm-chart"><div class="dm-panel-h"><b>Revenue</b><span>Last 14 days</span></div><svg viewBox="0 0 600 150" aria-hidden="true"><path d="M0 130 L60 112 L120 120 L180 88 L240 96 L300 70 L360 78 L420 50 L480 58 L540 30 L600 20" fill="none" stroke="#2563eb" stroke-width="2.5"/></svg></div>
      <div class="dm-panel dm-feed"><div class="dm-panel-h"><b>Live orders now</b><span><i class="dm-live"></i> now</span></div>
        <div class="dm-feed-row"><span class="dm-avatar">A</span><span class="dm-feed-text"><b>Aarati S.</b><span>Website</span></span><b>Rs 2,450</b></div>
        <div class="dm-feed-row"><span class="dm-avatar">P</span><span class="dm-feed-text"><b>Prabin L.</b><span>TikTok</span></span><b>Rs 2,210</b></div>
        <div class="dm-feed-row"><span class="dm-avatar">N</span><span class="dm-feed-text"><b>Nisha K.</b><span>WhatsApp</span></span><b>Rs 1,520</b></div>
        <div class="dm-feed-row"><span class="dm-avatar">R</span><span class="dm-feed-text"><b>Rohan KC</b><span>Website</span></span><b>Rs 760</b></div>
      </div>
    </div>
    <div class="dm-dash-row is-bottom">
      <div class="dm-panel dm-bars"><div class="dm-panel-h"><b>Delivery</b><span>This week</span></div>
        <div class="dm-bar-row"><span>Delivered</span><i><b style="width:68%"></b></i><em>68%</em></div>
        <div class="dm-bar-row"><span>In transit</span><i><b style="width:22%"></b></i><em>22%</em></div>
        <div class="dm-bar-row"><span>Waiting to send</span><i><b style="width:10%"></b></i><em>10%</em></div>
      </div>
      <div class="dm-panel dm-channels"><div class="dm-panel-h"><b>Sales by channel</b><span>This month</span></div>
        <div class="dm-chips"><span class="dm-chan"><b>Website</b><em>46%</em></span><span class="dm-chan"><b>Instagram</b><em>21%</em></span><span class="dm-chan"><b>POS</b><em>17%</em></span><span class="dm-chan"><b>Messenger</b><em>10%</em></span><span class="dm-chan"><b>TikTok</b><em>6%</em></span></div>
      </div>
    </div>
  </div></div></div></div>
</div>
</section>`;

  const channels = `<section class="section" id="channels">
<div class="container stack">
  <header class="section-head">
    <p class="eyebrow">${icon('M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18', 'icon')}SHREEM where you sell</p>
    <h2 class="h2">One catalog for every place you sell</h2>
    <p class="lead">Publish once, receive every order in one queue and protect one stock count across web, social and the counter.</p>
  </header>
  <div class="grid-3">
    <article class="card"><div class="media"><div class="mock"><div class="m-chan-grid">
      <span class="m-panel m-chan">${icon('M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18', 'icon')}Website</span>
      <span class="m-panel m-chan"><span class="dm-ch is-IG" title="Instagram">IG</span>Instagram</span>
      <span class="m-panel m-chan"><span class="dm-ch is-MS" title="Messenger">MS</span>Messenger</span>
      <span class="m-panel m-chan"><span class="dm-ch is-WA" title="WhatsApp">WA</span>WhatsApp</span>
      <span class="m-panel m-chan"><span class="dm-ch is-TT" title="TikTok">TT</span>TikTok</span>
      <span class="m-panel m-chan">${icon('M4 7h16v13H4zM8 7V5a4 4 0 0 1 8 0v2', 'icon')}POS</span>
    </div></div></div>
    <div class="card-text"><h3 class="h4">Every channel, one queue</h3><p>Website, Instagram, Messenger, WhatsApp, TikTok and counter sales all land in the same order queue.</p></div></article>
    <article class="card"><div class="media"><div class="mock"><div style="width:100%;display:flex;align-items:center;justify-content:center;gap:14px">
      <div class="m-panel" style="padding:12px;width:130px;text-align:left;font-size:9px"><b style="font-size:10px">himalteahouse.com</b><div style="margin-top:8px;color:#0f172a94">Golden Tips <b>Rs 950</b></div><div style="background:#0f172a;color:#fff;border-radius:99px;padding:5px;text-align:center;margin-top:8px">Place order</div></div>
      <div class="m-panel" style="padding:12px;width:110px;text-align:left;font-size:9px">TODAY <b style="display:block;font-size:17px;color:#0b1220">Rs 12,450</b><span style="color:#16a34a">11 orders ▲</span></div>
    </div></div></div>
    <div class="card-text"><h3 class="h4">Your store in your pocket</h3><p>Manage orders, track inventory and watch live sales from the Android app, even when you leave the desk.</p>
    <a class="text-link" href="https://play.google.com/store/apps/details?id=com.shreemnepal.shreemshop" target="_blank" rel="noopener noreferrer">Get it on Google Play ${arrow}</a></div></article>
    <article class="card"><div class="media"><div class="mock"><div style="display:flex;align-items:flex-end;gap:8px">
      <figure class="th-wrap"><div class="m-theme"><i class="th-nav"><i class="th-logo"></i><i class="th-link"></i><i class="th-link"></i><i class="th-cart"></i></i><i class="th-hero"><i class="th-h1"></i><i class="th-h2"></i><i class="th-btn"></i></i><i class="th-grid"><i class="th-card"><i class="th-img"></i><i class="th-price"></i></i><i class="th-card"><i class="th-img"></i><i class="th-price"></i></i><i class="th-card"><i class="th-img"></i><i class="th-price"></i></i><i class="th-card"><i class="th-img"></i><i class="th-price"></i></i></i></div><figcaption class="th-name">Clean</figcaption></figure>
      <figure class="th-wrap"><div class="m-theme th-bold"><i class="th-nav"><i class="th-logo"></i><i class="th-link"></i><i class="th-link"></i><i class="th-cart"></i></i><i class="th-hero"><i class="th-h1"></i><i class="th-h2"></i><i class="th-btn"></i></i><i class="th-grid"><i class="th-card"><i class="th-img"></i><i class="th-price"></i></i><i class="th-card"><i class="th-img"></i><i class="th-price"></i></i><i class="th-card"><i class="th-img"></i><i class="th-price"></i></i><i class="th-card"><i class="th-img"></i><i class="th-price"></i></i></i></div><figcaption class="th-name">Bold</figcaption></figure>
      <figure class="th-wrap"><div class="m-theme th-boutique"><i class="th-nav"><i class="th-logo"></i><i class="th-link"></i><i class="th-link"></i><i class="th-cart"></i></i><i class="th-hero"><i class="th-h1"></i><i class="th-h2"></i><i class="th-btn"></i></i><i class="th-grid"><i class="th-card"><i class="th-img"></i><i class="th-price"></i></i><i class="th-card"><i class="th-img"></i><i class="th-price"></i></i><i class="th-card"><i class="th-img"></i><i class="th-price"></i></i><i class="th-card"><i class="th-img"></i><i class="th-price"></i></i></i></div><figcaption class="th-name">Boutique</figcaption></figure>
    </div><div class="m-panel" style="display:flex;justify-content:space-between;align-items:center;padding:8px 12px;margin-top:10px;width:100%;font-size:10px"><span>yo|</span><span style="background:#dbeafe;color:#1d4ed8;border-radius:99px;padding:3px 8px;font-weight:600">Connected</span></div></div></div>
    <div class="card-text"><h3 class="h4">Themes and your own domain</h3><p>Choose a theme, add products and publish a mobile-ready store on the domain customers already know.</p>
    <a class="text-link" href="/templates">Browse templates ${arrow}</a></div></article>
  </div>
</div>
</section>`;

  const pricingHome = `<section class="section" id="pricing">
<div class="container stack">
  <header class="section-head">
    <p class="eyebrow">Pricing</p>
    <h2 class="h2">Free to start, and SHREEM takes 0% of your sales</h2>
    <p class="lead">The core platform has no trial clock and no platform commission. You pay only for the extras you choose.</p>
  </header>
  <div class="price"><div class="price-copy">
    <h3 class="h3">Paid only when you want more</h3>
    <ul class="price-list">
      <li><span class="m-ico">${icon('M4 7h16v13H4z')}</span>Premium themes</li>
      <li><span class="m-ico">${icon('M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6')}</span>SHREEM Balance</li>
      <li><span class="m-ico">${icon('M3 21h18M5 21V7l7-4 7 4v14')}</span>Enterprise services</li>
    </ul>
    <a class="btn btn-primary" href="/pricing">Compare plans ${arrow}</a>
  </div><div>
    <div class="m-panel m-pad">
      <div class="m-kv"><span>Order total</span><span>Rs. 3,100</span></div>
      <div class="m-kv"><span>SHREEM commission</span><span class="m-badge">0%</span></div>
      <div class="m-divider"></div>
      <div class="m-kv"><span>SHREEM takes</span><span class="m-total">Rs. 0</span></div>
    </div>
    <p class="price-note">Your payment provider's own charges may still apply.</p>
  </div></div>
</div>
</section>`;

  const faqItems = [
    ['Is SHREEM Shop free to use?', 'Yes. SHREEM Shop has a free core platform with no trial clock and no platform commission. Optional themes, SHREEM Balance, domains and upgrades are paid separately.'],
    ['Which payment gateways work with SHREEM Shop?', 'SHREEM Shop supports FonePay, eSewa, Khalti, Stripe, personal QR and cash on delivery. Payments go through the payment method connected by the merchant.'],
    ['Does SHREEM synchronize online and POS inventory?', 'Yes. Online orders and counter sales update the same inventory, including stock held across supported locations and warehouses.'],
    ['Which courier services integrate with SHREEM Shop?', 'SHREEM Shop supports Pathao, Nepal Can Move, Upaya, Danfe Express, Daraz Dex Logistics, Pick &amp; Drop, Hello Service Nepal and Google Express Courier.'],
    ['Can I use my existing domain?', 'Yes. Connect the domain customers already know or register a new one.'],
    ['Can my staff have limited access?', 'Yes. Assign granular permissions so each person sees only what their work requires.'],
    ['I have more questions!', 'Message the team on <a href="https://wa.me/9779761158811" target="_blank" rel="noopener noreferrer">WhatsApp</a> or email <a href="mailto:info@shreem.shop">info@shreem.shop</a>.']
  ];

  const storesSection = `<section class="section" id="proof">
<div class="stack">
  <div class="container"><header class="section-head">
    <h2 class="h2">Real stores, open for business</h2>
    <p class="lead">Every name, domain and screenshot here comes from a live storefront running on SHREEM. Open any of them to check.</p>
  </header></div>
  <div class="tabs" role="tablist">
    <button class="tab" role="tab" id="tab-stores" aria-selected="true" aria-controls="panel-stores">Live stores</button>
    <button class="tab" role="tab" id="tab-numbers" aria-selected="false" aria-controls="panel-numbers">By the numbers</button>
  </div>
  <div class="tabpanel" id="panel-stores" role="tabpanel" aria-labelledby="tab-stores">
    <div class="marquee" style="--dur:40s"><div class="marquee-track">${shotTrack}</div></div>
  </div>
  <div class="tabpanel" id="panel-numbers" role="tabpanel" aria-labelledby="tab-numbers" hidden>
    <div class="container"><div class="stats">
      <div class="stat"><b>0%</b><span>platform commission on every order</span></div>
      <div class="stat"><b>5,000+</b><span>merchants onboarded</span></div>
      <div class="stat"><b>5</b><span>courier integrations built in</span></div>
    </div></div>
  </div>
</div>
</section>`;

  const faqSection = `<section class="section" id="faq">
<div class="container stack">
  <header class="section-head"><h2 class="h2">Got questions?</h2></header>
  <div class="faq">${faqItems.map(([q, a], i) => `<div class="faq-item"><h3><button class="faq-q" type="button" id="faq-q-${i}" aria-expanded="false" aria-controls="faq-a-${i}">${q} ${chevron}</button></h3><div class="faq-a" id="faq-a-${i}" role="region" aria-labelledby="faq-q-${i}"><div><p>${a}</p></div></div></div>`).join('')}</div>
</div>
</section>`;

  const cta = `<section class="section cta" id="final-cta">
<div class="container"><div class="cta-offer">
  <span class="cta-pill"><span class="m-dot is-live"></span> Open to every new store</span>
  <h2 class="cta-title">Get started with SHREEM Shop</h2>
  <p class="cta-sub">Claim your shop name today. Start free, try any paid plan free for a month, and keep every rupee you sell.</p>
  <div class="cta-perks">
    <div class="cta-perk is-main"><span class="m-ico">${icon('M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6')}</span><b>1 month of any paid plan, free</b><span>Everything in the plan you pick, for your first month. No card needed, and it does not renew on its own.</span><span class="cta-was"><s>Premium is Rs. 2,500 a month</s> · Rs. 0 for the first month</span></div>
    <div class="cta-perk"><span class="m-ico">${icon('m20 6-11 11-5-5')}</span><b>0% commission, always</b><span>SHREEM never takes a cut of your sales, on any plan.</span></div>
    <div class="cta-perk"><span class="m-ico">${icon('M12 3a4 4 0 0 1 4 4v2a4 4 0 0 1-8 0V7a4 4 0 0 1 4-4zM5 11a7 7 0 0 0 14 0')}</span><b>500 free AI credits a month</b><span>Write products, design pages and answer chats with AI on the free plan.</span></div>
  </div>
  ${promptForm()}
  <p class="cta-fine">One free month per shop. After it, your store stays on the free plan unless you choose to pay.</p>
</div></div>
</section>`;

  const home = {
    title: 'Ecommerce Platform Nepal | SHREEM 0% Commission',
    description: 'Build with FonePay, eSewa, Pathao, POS and 0% platform commission. Start selling with Nepal\'s commerce platform today.',
    home: true,
    content: `<div class="lt"><main>${hero}${proof}${features}${workflow}${dashboard}${channels}${pricingHome}${storesSection}${faqSection}${cta}</main></div>`
  };

  const extra = require('./extra-pages.js')({ asset, esc });
  return Object.assign({ index: home }, extra);
};
