// Generates app/examples/shreem-theme-dummy.zip — a documented starter theme bundle.
// Runs with plain Node.js (no dependencies). Edit the strings below to make new starter packs.
const fs = require('fs');
const path = require('path');

const TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[i] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function zipStore(files) {
  const locals = [], centrals = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const nameBuf = Buffer.from(name, 'utf8');
    const data = Buffer.from(content, 'utf8');
    const crc = crc32(data);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0, 6); lh.writeUInt16LE(0, 8);
    lh.writeUInt16LE(0, 10); lh.writeUInt16LE(0, 12); lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(data.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26); lh.writeUInt16LE(0, 28);
    locals.push(lh, nameBuf, data);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0, 8); ch.writeUInt16LE(0, 10); ch.writeUInt16LE(0, 12); ch.writeUInt16LE(0, 14);
    ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(data.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28); ch.writeUInt16LE(0, 30); ch.writeUInt16LE(0, 32);
    ch.writeUInt16LE(0, 34); ch.writeUInt16LE(0, 36); ch.writeUInt32LE(0, 38); ch.writeUInt32LE(offset, 42);
    centrals.push(ch, nameBuf);
    offset += lh.length + nameBuf.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(0, 4); eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(Object.keys(files).length, 8); eocd.writeUInt16LE(Object.keys(files).length, 10);
  eocd.writeUInt32LE(cd.length, 12); eocd.writeUInt32LE(offset, 16); eocd.writeUInt16LE(0, 20);
  return Buffer.concat([...locals, cd, eocd]);
}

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
