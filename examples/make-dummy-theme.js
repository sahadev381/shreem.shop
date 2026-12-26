// Generates app/examples/shreem-theme-dummy.zip — a documented starter theme bundle.
// Runs with plain Node.js (no dependencies). Edit the strings below to make new starter packs.
const fs = require('fs');
const path = require('path');
const { zipStore } = require('./zip-store');

const manifest = {
  name: 'Dummy Lotus Studio',
  category: 'Custom',
  tier: 'free',
  price: 0,
  tagline: 'A starter theme you can rename, recolour and reship.',
  description: 'Dummy SHREEM theme bundle for learning the format. Change the name, palette, layout and CSS, then re-zip and upload from Custom Theme Studio.',
  bestFor: 'Starter / demo storefront',
  colors: {
    primary: '#C94F7C',
    secondary: '#1D1C19',
    canvas: '#F8F3F6',
    surface: '#FFFDF8',
    ink: '#1C1B18',
    rule: '#E9D7DF'
  },
  font: 'Fraunces',
  hero: 'lookbook',
  grid: 'roomy',
  sections: { hero: true, trustBadges: true, about: true, testimonials: true },
  features: ['ZIP bundle starter', 'Custom CSS', 'Custom HTML banner', 'One-click apply'],
  customCss: '',
  customHtml: ''
};

const styleCss = `/* ============================================================
   SHREEM Custom Theme — style.css
   Edit freely. Useful tokens: --brand, --canvas, --surface,
   --ink, --ink-2, --rule, --font-display, --font-mono
   ============================================================ */

/* Example: subtle top rule on the store header */
.sf-header { border-bottom: 2px solid var(--brand); }

/* Example: brand-coloured prices and category pills */
.sf-price { color: var(--brand); }
.sf-cat-pill.active { background: var(--brand); border-color: var(--brand); color: #FFFDF8; }

/* Example: framed product cards */
.sf-card { border: 1px solid var(--rule); }
.sf-card:hover { border-color: var(--brand); }

/* Example: custom banner block spacing */
.sf-custom-block { margin-top: 18px; }
`;

const customHtml = `<div style="border:1px solid var(--brand);background:var(--surface);padding:16px 20px;margin:22px auto;max-width:1200px;display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">
  <div>
    <div style="font-family:var(--font-mono);font-size:10px;letter-spacing:.14em;text-transform:uppercase;color:var(--brand)">CUSTOM THEME BUNDLE</div>
    <b style="font-family:var(--font-display);font-size:18px">Yo banner custom.html bata aayo</b>
  </div>
  <span style="font-family:var(--font-mono);font-size:11px;color:var(--ink-2)">Edit this file → re-zip → upload again</span>
</div>`;

const readme = `# SHREEM Dummy Theme .zip

Yo ek **working starter theme bundle** ho. Teslai edit garera jati pani custom theme banauna sakchha.

## Bhitra ke chha
- \`shreem-theme.json\` — theme ko naam, category, colours, font, hero/grid layout, sections, features
- \`style.css\` — custom CSS overrides (SHREEM storefront CSS variables use garera)
- \`custom.html\` — catalogue mathi dekha parne custom HTML banner

## Kasari use garne
1. Zip extract garu.
2. \`shreem-theme.json\` ma \`name\`, \`tagline\`, \`colors\`, \`hero\`, \`grid\` badlu.
   - \`hero\`: editorial | banner | split | strip | dark | lookbook | playful
   - \`grid\`: standard | compact | dense | roomy | lookbook | index
   - \`font\`: Fraunces | DM Sans | IBM Plex Mono | Georgia | Noto Sans Devanagari
3. \`style.css\` ra \`custom.html\` afno design anusar edit garu.
4. Tinai files select garera **zip** banau (root ma \`shreem-theme.json\` huna parchha).
5. SHREEM Dashboard → **Custom Theme Studio** → "Upload a Theme File" ma zip upload garu.
6. **Preview ↗** heru, **Apply** garu, man pare \`Publish to Store\` garu.

## Rules
- Zip ≤ 300 KB, files ≤ 30, path traversal (\`..\`) allowed hudaina.
- \`<script>\`, \`@import\`, \`javascript:\`, inline \`on*\` handlers security ko lagi auto-strip hunchha.
- \`shreem-theme.json\` ma \`customCss\` / \`customHtml\` lekhya bhaye \`style.css\` / \`custom.html\` sanga join hunchha.
`;

const files = {
  'shreem-theme.json': JSON.stringify(manifest, null, 2) + '\n',
  'style.css': styleCss,
  'custom.html': customHtml + '\n',
  'README.md': readme
};

const out = path.join(__dirname, 'shreem-theme-dummy.zip');
fs.writeFileSync(out, zipStore(files));
console.log('Wrote', out, fs.statSync(out).size, 'bytes');
