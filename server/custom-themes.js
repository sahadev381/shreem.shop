// SHREEM Custom Theme Studio — validation, sanitization and catalog conversion
const { get, all, insert, update, now, slugify } = require('./db');
const { parseJson } = require('./util');

const HERO_OPTIONS = ['editorial', 'banner', 'split', 'strip', 'dark', 'lookbook', 'playful'];
const GRID_OPTIONS = ['standard', 'compact', 'dense', 'roomy', 'lookbook', 'index'];
const FONT_OPTIONS = ['Fraunces', 'DM Sans', 'IBM Plex Mono', 'Georgia', 'Noto Sans Devanagari'];
const SECTION_KEYS = ['hero', 'trustBadges', 'about', 'testimonials'];
const HEX = /^#[0-9a-fA-F]{3,8}$/;

function sanitizeCss(input) {
  return String(input || '')
    .slice(0, 120000)
    .replace(/<\/\s*style/gi, '')
    .replace(/<script[\s\S]*?<\/\s*script>/gi, '')
    .replace(/@import\b[^;]*;?/gi, '')
    .replace(/expression\s*\(/gi, '')
    .replace(/javascript\s*:/gi, '')
    .replace(/behavior\s*:/gi, '')
    .replace(/-moz-binding\s*:/gi, '')
    .replace(/url\s*\(\s*['"]?\s*(?:javascript|data\s*:\s*text\/html)/gi, 'url(blocked:');
}

function sanitizeHtml(input) {
  return String(input || '')
    .slice(0, 80000)
    .replace(/<script[\s\S]*?<\/\s*script>/gi, '')
    .replace(/<iframe[\s\S]*?<\/\s*iframe>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript\s*:/gi, '')
    .replace(/<(?:object|embed|form|meta|link|style|base)\b[^>]*>/gi, '');
}

function cleanColor(v, fallback) {
  const s = String(v || '').trim();
  return HEX.test(s) ? s : fallback;
}

function normalizeTheme(input = {}) {
  const name = String(input.name || '').trim().slice(0, 60) || 'My Custom Theme';
  const colorsIn = input.colors || {};
  const primary = cleanColor(colorsIn.primary, '#C94F7C');
  const secondary = cleanColor(colorsIn.secondary, '#1D1C19');
  const sectionsIn = input.sections || {};
  const sections = {};
  for (const k of SECTION_KEYS) sections[k] = sectionsIn[k] !== false;
  const features = Array.isArray(input.features)
    ? input.features.map(f => String(f).trim().slice(0, 60)).filter(Boolean).slice(0, 8)
    : ['Custom CSS & HTML', 'One-click apply', 'Live preview'];
  return {
    name,
    category: String(input.category || 'Custom').trim().slice(0, 30) || 'Custom',
    tier: input.tier === 'premium' ? 'premium' : 'free',
    price: Math.max(0, Math.min(100000, Number(input.price || 0))),
    tagline: String(input.tagline || '').trim().slice(0, 160),
    description: String(input.description || '').trim().slice(0, 600),
    best_for: String(input.bestFor || input.best_for || 'Custom storefront').trim().slice(0, 100),
    colors_json: JSON.stringify({
      primary, secondary,
      canvas: cleanColor(colorsIn.canvas, '#F6F3EC'),
      surface: cleanColor(colorsIn.surface, '#FFFDF8'),
      ink: cleanColor(colorsIn.ink, '#1C1B18'),
      rule: cleanColor(colorsIn.rule, '#DFD9CC')
    }),
    font: FONT_OPTIONS.includes(input.font) ? input.font : 'DM Sans',
    hero: HERO_OPTIONS.includes(input.hero) ? input.hero : 'editorial',
    grid: GRID_OPTIONS.includes(input.grid) ? input.grid : 'standard',
    sections_json: JSON.stringify(sections),
    features_json: JSON.stringify(features),
    custom_css: sanitizeCss(input.customCss || input.custom_css),
    custom_html: sanitizeHtml(input.customHtml || input.custom_html)
  };
}

function uniqueSlug(name) {
  const base = slugify(name).slice(0, 40) || 'theme';
  let slug = base, i = 2;
  while (get('SELECT id FROM custom_themes WHERE slug = ?', slug)) slug = `${base}-${i++}`;
  return slug;
}

function createCustomTheme(shopId, userId, input) {
  const t = normalizeTheme(input);
  const ts = now();
  const id = insert('custom_themes', {
    ...t, owner_shop_id: shopId, created_by: userId, slug: uniqueSlug(t.name),
    status: 'private', moderation: 'approved', created_at: ts, updated_at: ts
  });
  return get('SELECT * FROM custom_themes WHERE id = ?', id);
}

function updateCustomTheme(id, input) {
  const t = normalizeTheme(input);
  update('custom_themes', 'id = ?', [id], { ...t, updated_at: now() });
  return get('SELECT * FROM custom_themes WHERE id = ?', id);
}

function catalogShape(row) {
  const c = parseJson(row.colors_json, {});
  return {
    id: 'custom:' + row.id,
    slug: row.slug,
    name: row.name,
    category: row.category,
    tier: row.tier,
    price: Number(row.price || 0),
    compareAt: 0,
    badge: row.status === 'public' ? 'COMMUNITY THEME' : 'CUSTOM THEME',
    tagline: row.tagline,
    description: row.description,
    bestFor: row.best_for,
    colors: { primary: c.primary || '#C94F7C', secondary: c.secondary || '#1D1C19' },
    font: row.font,
    hero: row.hero,
    grid: row.grid,
    sections: parseJson(row.sections_json, {}),
    swatch: {
      canvas: c.canvas || '#F6F3EC', surface: c.surface || '#FFFDF8',
      ink: c.ink || '#1C1B18', accent: c.primary || '#C94F7C', rule: c.rule || '#DFD9CC'
    },
    features: parseJson(row.features_json, []),
    custom: true,
    customThemeId: row.id,
    customCss: row.custom_css,
    customHtml: row.custom_html,
    ownerShopId: row.owner_shop_id,
    status: row.status,
    createdAt: row.created_at
  };
}

function getCustomById(id) {
  const num = Number(String(id || '').replace(/^custom:/, ''));
  if (!num) return null;
  return get('SELECT * FROM custom_themes WHERE id = ?', num);
}

function publicCustomCatalog() {
  return all("SELECT * FROM custom_themes WHERE status = 'public' AND moderation = 'approved' ORDER BY id DESC").map(catalogShape);
}

function shopCustomCatalog(shopId) {
  return all('SELECT * FROM custom_themes WHERE owner_shop_id = ? ORDER BY id DESC', shopId).map(catalogShape);
}

module.exports = {
  HERO_OPTIONS, GRID_OPTIONS, FONT_OPTIONS, SECTION_KEYS,
  sanitizeCss, sanitizeHtml, normalizeTheme, createCustomTheme, updateCustomTheme,
  catalogShape, getCustomById, publicCustomCatalog, shopCustomCatalog
};
