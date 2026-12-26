const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const SRC = path.join(ROOT, 'src');
const DIST = path.join(ROOT, 'dist');
const PUBLIC = path.join(ROOT, 'public');
const assetMap = JSON.parse(fs.readFileSync(path.join(SRC, 'asset-map.json'), 'utf8'));

function asset(url) {
  if (!url) return '';
  const clean = url.replace(/&amp;/g, '&');
  const absolute = clean.startsWith('/') ? 'https://shreem.shop' + clean : clean;
  if (assetMap[clean]) return '/assets/' + assetMap[clean];
  if (assetMap[absolute]) return '/assets/' + assetMap[absolute];
  if (clean.startsWith('/')) return clean;
  return clean;
}

function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const src = path.join(from, entry.name);
    const dst = path.join(to, entry.name);
    if (entry.isDirectory()) copyDir(src, dst);
    else fs.copyFileSync(src, dst);
  }
}

const ctx = { asset, esc: (s) => String(s == null ? '' : s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;') };

const chrome = require('./src/chrome.js')(ctx);
const pages = require('./src/pages.js')(ctx);

fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(DIST, { recursive: true });

const cssFiles = fs.readdirSync(path.join(SRC, 'css')).filter(f => f.endsWith('.css')).sort();
const cssLinks = cssFiles.map(f => `<link rel="stylesheet" href="/css/${f}">`).join('\n');
const jsFiles = fs.readdirSync(path.join(SRC, 'js')).filter(f => f.endsWith('.js')).sort();
const jsLinks = jsFiles.map(f => `<script src="/js/${f}" defer></script>`).join('\n');

for (const [route, page] of Object.entries(pages)) {
  const html = `<!doctype html>
<html lang="en" class="light mk-scrolled" data-scroll-behavior="smooth">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${page.title || 'SHREEM Shop'}</title>
<meta name="description" content="${page.description || ''}">
<link rel="icon" href="/shreem-mark.svg">
${cssLinks}
</head>
<body class="${page.bodyClass || 'shreem-body'}">
${page.noChrome ? '' : chrome.header(page)}
${page.content}
${chrome.floatbar(page)}
${chrome.footer(page)}
${jsLinks}
</body>
</html>`;
  const dir = route === 'index' ? DIST : path.join(DIST, route);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), html);
  if (route !== 'index') fs.writeFileSync(path.join(DIST, route + '.html'), html);
}

fs.mkdirSync(path.join(DIST, 'css'), { recursive: true });
fs.mkdirSync(path.join(DIST, 'js'), { recursive: true });
for (const f of cssFiles) fs.copyFileSync(path.join(SRC, 'css', f), path.join(DIST, 'css', f));
for (const f of jsFiles) fs.copyFileSync(path.join(SRC, 'js', f), path.join(DIST, 'js', f));
copyDir(PUBLIC, DIST);
console.log('Built', Object.keys(pages).length, 'pages into', DIST);
