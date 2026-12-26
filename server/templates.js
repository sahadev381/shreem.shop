// SHREEM Storefront Theme Store catalog
// Each template is a real layout + palette + typography + section preset, not just a color swatch.
const { get, all } = require('./db');
const { getSetting, setSetting } = require('./saas-config');

const TEMPLATES = [
  {
    id: 'lotus',
    name: 'Lotus Editorial',
    category: 'Editorial',
    tier: 'free',
    price: 0,
    compareAt: 0,
    badge: 'SHREEM ORIGINAL',
    tagline: 'Warm paper, considered type, quiet confidence.',
    description: 'The house style of SHREEM. Hairline ledger rules, Fraunces display serif and a calm paper canvas that lets Nepali craft speak for itself.',
    bestFor: 'Craft, gifts, lifestyle, boutiques',
    colors: { primary: '#C94F7C', secondary: '#1D1C19' },
    font: 'Fraunces',
    hero: 'editorial',
    grid: 'standard',
    sections: { hero: true, trustBadges: true, about: true, testimonials: true },
    swatch: { canvas: '#F6F3EC', surface: '#FFFDF8', ink: '#1C1B18', accent: '#C94F7C', rule: '#DFD9CC' },
    features: ['Editorial split hero', 'Ledger trust strip', 'Wholesale / B2B toggle', 'B.S. VAT invoice ready']
  },
  {
    id: 'marigold',
    name: 'Marigold Bazaar',
    category: 'Festive',
    tier: 'free',
    price: 0,
    compareAt: 0,
    badge: 'FREE FOREVER',
    tagline: 'Warm, bright and built for Dashain & Teej rushes.',
    description: 'A dense, high-energy bazaar layout with a festive ticker, compact product grid and strong call-to-action blocks for seasonal promotions.',
    bestFor: 'Festive goods, groceries, puja supplies',
    colors: { primary: '#C28A2E', secondary: '#7A2E2E' },
    font: 'DM Sans',
    hero: 'banner',
    grid: 'compact',
    sections: { hero: true, trustBadges: true, about: false, testimonials: true },
    swatch: { canvas: '#FBF7EE', surface: '#FFFDF8', ink: '#2A2118', accent: '#C28A2E', rule: '#E8DCC5' },
    features: ['Festive announcement ticker', 'Compact 4-column catalog', 'Fast COD & eSewa checkout', 'Festival campaign ready']
  },
  {
    id: 'verdant',
    name: 'Verdant Market',
    category: 'Grocery',
    tier: 'free',
    price: 0,
    compareAt: 0,
    badge: 'FREE FOREVER',
    tagline: 'Fresh, organic and effortless to browse.',
    description: 'Pine green accents, category-first navigation and generous product cards designed for everyday essentials and repeat orders.',
    bestFor: 'Organic, groceries, tea & coffee, health',
    colors: { primary: '#3B6B52', secondary: '#1D1C19' },
    font: 'DM Sans',
    hero: 'split',
    grid: 'roomy',
    sections: { hero: true, trustBadges: true, about: true, testimonials: false },
    swatch: { canvas: '#F2F5F0', surface: '#FCFDFB', ink: '#1C2A22', accent: '#3B6B52', rule: '#D7E2D8' },
    features: ['Category-first browsing', 'Roomy product cards', 'Trust & delivery strip', 'Wholesale / B2B toggle']
  },
  {
    id: 'paper',
    name: 'Paper & Ink',
    category: 'Minimal',
    tier: 'free',
    price: 0,
    compareAt: 0,
    badge: 'FREE FOREVER',
    tagline: 'Monochrome restraint with a printer’s eye.',
    description: 'A quiet, almost typographic storefront: no hero art, no decoration, just crisp rules, uppercase mono labels and a disciplined catalogue.',
    bestFor: 'Books, stationery, architecture, studios',
    colors: { primary: '#1D1C19', secondary: '#5A5E4E' },
    font: 'Georgia',
    hero: 'strip',
    grid: 'index',
    sections: { hero: true, trustBadges: false, about: true, testimonials: false },
    swatch: { canvas: '#FAF9F6', surface: '#FFFFFF', ink: '#1D1C19', accent: '#1D1C19', rule: '#E2E0D8' },
    features: ['Typographic masthead', 'Index-style catalogue', 'Zero visual clutter', 'Instant load on 3G']
  },
  {
    id: 'nocturne',
    name: 'Nocturne',
    category: 'Bold',
    tier: 'premium',
    price: 13000,
    compareAt: 18000,
    badge: 'LAUNCH OFFER · 28% OFF',
    tagline: 'Charcoal ground, hard corners, one loud accent.',
    description: 'Built the other way round. Dark canvas, hairline grids, square edges and a single high-voltage accent that only appears when it matters.',
    bestFor: 'Streetwear, audio, hardware, gym gear',
    colors: { primary: '#E0483E', secondary: '#141413' },
    font: 'DM Sans',
    hero: 'dark',
    grid: 'dense',
    sections: { hero: true, trustBadges: true, about: false, testimonials: false },
    swatch: { canvas: '#141413', surface: '#1D1C19', ink: '#F6F3EC', accent: '#E0483E', rule: '#34332E' },
    features: ['Full dark storefront', 'Hard-edge square system', 'Dense 4-column catalogue', 'High-contrast cart drawer']
  },
  {
    id: 'atelier',
    name: 'Atelier Lookbook',
    category: 'Fashion',
    tier: 'premium',
    price: 15000,
    compareAt: 18000,
    badge: 'LAUNCH OFFER · 17% OFF',
    tagline: 'An editorial lookbook that sells.',
    description: 'Centered serif masthead, full-width lookbook hero and airy two-column product storytelling for fashion, handbags and fragrance.',
    bestFor: 'Fashion, handbags, perfume, beauty',
    colors: { primary: '#B84C32', secondary: '#2B2320' },
    font: 'Fraunces',
    hero: 'lookbook',
    grid: 'lookbook',
    sections: { hero: true, trustBadges: false, about: true, testimonials: true },
    swatch: { canvas: '#F8F4EF', surface: '#FFFDF9', ink: '#2B2320', accent: '#B84C32', rule: '#E5DAD0' },
    features: ['Centered serif masthead', 'Lookbook hero composition', 'Airy 2-column grid', 'Editorial about & reviews']
  },
  {
    id: 'kiddo',
    name: 'Little Joy',
    category: 'Kids',
    tier: 'premium',
    price: 5000,
    compareAt: 11000,
    badge: 'LAUNCH OFFER · 55% OFF',
    tagline: 'Playful, soft and easy for parents to shop.',
    description: 'Cheerful colour pairings, rounded product tiles and a friendly hero tailored to children’s clothing, toys and baby essentials.',
    bestFor: 'Kidswear, toys, baby care, gifts',
    colors: { primary: '#4C8FA8', secondary: '#E29A4B' },
    font: 'DM Sans',
    hero: 'playful',
    grid: 'roomy',
    sections: { hero: true, trustBadges: true, about: true, testimonials: true },
    swatch: { canvas: '#F2F8FA', surface: '#FFFFFF', ink: '#23333A', accent: '#4C8FA8', rule: '#D3E5EB' },
    features: ['Soft playful hero', 'Rounded product tiles', 'Parent-friendly trust strip', 'Fast mobile checkout']
  },
  {
    id: 'velocity',
    name: 'Velocity',
    category: 'Sports',
    tier: 'premium',
    price: 8000,
    compareAt: 14000,
    badge: 'LAUNCH OFFER · 43% OFF',
    tagline: 'Built for speed, gear and performance.',
    description: 'Angular badges, dark statement hero and a tight catalogue grid made for automotive parts, sports gear and performance equipment.',
    bestFor: 'Automotive, sports, electronics',
    colors: { primary: '#D95D24', secondary: '#181A1D' },
    font: 'DM Sans',
    hero: 'dark',
    grid: 'dense',
    sections: { hero: true, trustBadges: true, about: false, testimonials: true },
    swatch: { canvas: '#181A1D', surface: '#22252A', ink: '#F6F3EC', accent: '#D95D24', rule: '#34383F' },
    features: ['Statement dark hero', 'Angular numeric badges', 'Dense catalogue grid', 'Spec-forward product cards']
  }
];

function templateOverrides() {
  return getSetting('template_overrides', {}) || {};
}

function getTemplates() {
  const overrides = templateOverrides();
  const builtin = TEMPLATES.map(t => ({ ...t, ...(overrides[t.id] || {}), id: t.id, swatch: t.swatch, features: t.features }));
  const { publicCustomCatalog } = require('./custom-themes');
  return [...builtin, ...publicCustomCatalog()];
}

function getTemplate(id) {
  return getTemplates().find(t => t.id === id) || null;
}

function isEntitled(shop, tpl) {
  if (!tpl || tpl.enabled === false) return false;
  if (tpl.tier !== 'premium' || Number(tpl.price || 0) <= 0) return true;
  if (tpl.custom && tpl.ownerShopId === shop.id) return true;
  if (['growth', 'enterprise'].includes(shop.plan)) return true;
  if (shop.is_superadmin) return true;
  const lic = get('SELECT id FROM shop_templates WHERE shop_id = ? AND template_id = ?', shop.id, tpl.id);
  return !!lic;
}

function licenseFor(shopId, templateId) {
  return get('SELECT * FROM shop_templates WHERE shop_id = ? AND template_id = ?', shopId, templateId);
}

function grantLicense(shopId, templateId, { source = 'free', amount = 0, invoiceNumber = '' } = {}) {
  const existing = licenseFor(shopId, templateId);
  if (existing) return existing;
  const id = require('./db').insert('shop_templates', {
    shop_id: shopId, template_id: templateId, source, amount,
    invoice_number: invoiceNumber, created_at: require('./db').now()
  });
  return get('SELECT * FROM shop_templates WHERE id = ?', id);
}

function applyTemplateToShop(shopId, tpl) {
  const { update } = require('./db');
  update('shops', 'id = ?', [shopId], {
    theme_id: tpl.id,
    custom_theme_id: tpl.custom ? tpl.customThemeId : null,
    theme_css: tpl.custom ? (tpl.customCss || '') : '',
    primary_color: tpl.colors.primary,
    secondary_color: tpl.colors.secondary,
    font_family: tpl.font,
    sections_json: JSON.stringify(tpl.sections),
    layout_json: JSON.stringify({ hero: tpl.hero, grid: tpl.grid })
  });
}

module.exports = {
  TEMPLATES, getTemplates, getTemplate, templateOverrides,
  setTemplateOverrides: v => setSetting('template_overrides', v),
  isEntitled, licenseFor, grantLicense, applyTemplateToShop
};
