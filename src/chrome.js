module.exports = ({ asset, esc }) => {
  const icon = (d, cls = 'icon') => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"></path></svg>`;
  const arrow = icon('M5 12h14M13 6l6 6-6 6');
  const chevron = icon('m6 9 6 6 6-6');

  const megaItems = (base) => [
    ['Payments', 'FonePay, eSewa, Khalti, Stripe, QR and COD', base + '#features', 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h-3zM21 14v.01M21 21v-3.5M17.5 21H14'],
    ['Couriers', 'Book the pickup from inside the order', base + '#features', 'M2 6h11v10H2zM13 9h4.5L21 12.5V16h-8zM6.5 17.5a1.8 1.8 0 1 0 0-.01M17 17.5a1.8 1.8 0 1 0 0-.01'],
    ['Order flow', 'From a social post to a delivered order', base + '#workflow', 'M3 12a9 9 0 0 1 15-6.7L21 8M21 3v5h-5M21 12a9 9 0 0 1-15 6.7L3 16M3 21v-5h5'],
    ['Dashboard', 'Revenue, orders, stock and POS in one place', base + '#dashboard', 'M4 20V10M10 20V4M16 20v-7M21 20H3'],
    ['Sales channels', 'Website, social and counter, one catalog', base + '#channels', 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c2.8 3 2.8 15 0 18M12 3c-2.8 3-2.8 15 0 18'],
    ['Android app', 'Run the store from your phone', 'https://play.google.com/store/apps/details?id=com.shreemnepal.shreemshop', 'M7 2.5h10a2.5 2.5 0 0 1 2.5 2.5v14a2.5 2.5 0 0 1-2.5 2.5H7A2.5 2.5 0 0 1 4.5 19V5A2.5 2.5 0 0 1 7 2.5zM11 18.5h2']
  ];

  function header(page) {
    const base = page.home ? '' : '/';
    const logo = asset('https://shreem.shop/images/logos/shreem-shop-black.png');
    const megaHtml = megaItems(base).map(([name, desc, href, d], i) =>
      `<a class="mega-link" href="${href}"${href.startsWith('http') ? ' target="_blank" rel="noopener noreferrer"' : ''}><span class="mega-ico">${icon(d)}</span><span><strong>${name}${i === 5 ? '<span class="tag">Free</span>' : ''}</strong><small>${desc}</small></span></a>`
    ).join('');
    const links = [
      ['Features', base + '#features', true],
      ['How it works', base + '#workflow', false],
      ['Live stores', base + '#stores', false],
      ['Pricing', '/pricing', false],
      ['Templates', '/templates', false],
      ['Blogs', '/blogs', false]
    ].map(([label, href, hasMega]) =>
      hasMega
        ? `<div class="nav-item"><a class="nav-link" href="${href}">${label} ${chevron}</a><div class="mega"><div class="mega-panel"><div class="mega-title">Features</div>${megaHtml}</div></div></div>`
        : `<a class="nav-link" href="${href}">${label}</a>`
    ).join('');
    return `<div class="lt lt-chrome">
<header class="header is-scrolled">
  <a class="announce" href="https://play.google.com/store/apps/details?id=com.shreemnepal.shreemshop" target="_blank" rel="noopener noreferrer">
    <span>Run your store from your phone.<span class="announce-more"> Orders, stock and live sales in the Android app.</span></span>
    <b>Get the app ${arrow}</b>
  </a>
  <nav class="nav" aria-label="Main">
    <div class="nav-inner">
      <button type="button" class="nav-toggle" aria-label="Open menu" aria-expanded="false">${icon('M3 6h18M3 12h18M3 18h18')}</button>
      <a class="logo" aria-label="SHREEM Shop home" href="/"><img src="${logo}" alt="" width="368" height="176"></a>
      <div class="nav-links">${links}</div>
      <div class="nav-actions">
        <button type="button" class="theme-toggle" aria-label="Switch to dark mode" title="Dark mode"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"></path></svg></button>
        <a class="nav-link" href="/login">Sign in</a>
        <a class="btn btn-nav" href="/login">Start free</a>
      </div>
    </div>
  </nav>
</header>
${page.home ? '' : '<div class="lt-chrome-spacer" aria-hidden="true"></div>'}
</div>`;
  }

  const footerCols = [
    ['Platform', [
      ['Payments', '/#features'], ['Couriers', '/#features'], ['Order flow', '/#workflow'],
      ['Dashboard', '/#dashboard'], ['Sales channels', '/#channels'],
      ['Android app', 'https://play.google.com/store/apps/details?id=com.shreemnepal.shreemshop', true]
    ]],
    ['Build', [['Themes', '/templates'], ['Apps', '/apps'], ['Developer guide', '/develop'], ['Domains', '/settings/domains']]],
    ['Company', [['Pricing', '/pricing'], ['Blogs', '/blogs'], ['Privacy', '/privacy-policy'], ['Terms', '/terms-of-service']]],
    ['Contact', [['WhatsApp', 'https://wa.me/9779761158811', true], ['info@shreem.shop', 'mailto:info@shreem.shop', true], ['Bhaktapur, Nepal', null]]]
  ];

  function footer(page) {
    if (page.noChrome) return '';
    const logo = asset('https://shreem.shop/images/logos/shreem-shop-black.png');
    const cols = footerCols.map(([title, items]) =>
      `<div><h3>${title}</h3><ul>${items.map(([label, href, ext]) =>
        `<li>${href ? `<a href="${href}"${ext ? ' target="_blank" rel="noopener noreferrer"' : ''}>${label}</a>` : `<span>${label}</span>`}</li>`
      ).join('')}</ul></div>`
    ).join('');
    return `<div class="lt lt-chrome"><footer class="footer"><div class="container"><div class="footer-card">
<div class="footer-cols">
  <div class="footer-brand"><a class="logo" aria-label="SHREEM Shop home" href="/"><img src="${logo}" alt="" width="368" height="176"></a><p>The commerce operating system for businesses starting in Nepal and growing beyond it.</p></div>
  ${cols}
</div>
<div class="footer-bottom"><span>© 2026 SHREEM Nepal</span><div class="socials"><a href="https://www.instagram.com/shreem.shop" target="_blank" rel="noopener noreferrer">Instagram</a><a href="https://www.facebook.com/shreem.shop" target="_blank" rel="noopener noreferrer">Facebook</a><a href="https://www.tiktok.com/@shreem.shop" target="_blank" rel="noopener noreferrer">TikTok</a></div></div>
</div></div></footer></div>`;
  }

  function floatbar(page) {
    if (page.noChrome) return '';
    return `<div class="lt lt-float"><form class="floatbar is-visible" aria-hidden="false"><label class="prompt">
<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="2.5" width="10" height="19" rx="2.5"></rect><path d="M11 18.5h2"></path></svg>
<span class="sr-only">Choose your shop name</span>
<input type="text" placeholder="yourshop" autocomplete="off" autocapitalize="none" spellcheck="false" name="shop">
<span class="prompt-suffix" aria-hidden="true">.shreem.shop</span>
<button class="btn btn-primary" type="submit">Claim free store</button>
</label></form></div>`;
  }

  return { header, footer, floatbar, icon, arrow, chevron };
};
