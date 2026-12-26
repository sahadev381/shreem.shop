// Import a SHREEM theme .zip into the running platform via the Theme Studio API.
// Usage: node app/examples/import-theme-zip.js <path-to-theme.zip> [--publish] [--base http://127.0.0.1:3100]
// Localizes external cdn.zalient.shop media into /assets/themes/<slug>/ and rebrands text to SHREEM.
const fs = require('fs');
const path = require('path');
const { readZip } = require('../server/lib/zip-read');
const { zipStore } = require('./zip-store');

const args = process.argv.slice(2);
const zipPath = args.find(a => !a.startsWith('--'));
const publish = args.includes('--publish');
const baseArg = args.indexOf('--base');
const BASE = baseArg >= 0 ? args[baseArg + 1] : 'http://127.0.0.1:3100';
const EMAIL = process.env.SHREEM_EMAIL || 'demo@shreem.local';
const PASSWORD = process.env.SHREEM_PASSWORD || 'demo1234';

if (!zipPath) {
  console.error('Usage: node app/examples/import-theme-zip.js <theme.zip> [--publish] [--base URL]');
  process.exit(1);
}

const rebrand = s => String(s).replace(/zalient/gi, 'SHREEM');
const ASSET_HOST = /https:\/\/cdn\.zalient\.shop\/media\/([A-Za-z0-9._-]+)/g;

async function main() {
  const original = fs.readFileSync(zipPath);
  const files = readZip(original);
  const manifestName = Object.keys(files).find(n => /^(shreem-theme|theme|manifest)\.json$/i.test(n));
  if (!manifestName) throw new Error('Missing shreem-theme.json in ZIP root');
  const meta = JSON.parse(files[manifestName].toString('utf8'));
  const themeName = meta.name || path.basename(zipPath, '.zip');
  const assetDir = path.join(__dirname, '..', 'platform', 'assets', 'themes',
    themeName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'imported');
  fs.mkdirSync(assetDir, { recursive: true });

  // Collect all external media URLs across HTML and CSS
  const textFiles = Object.keys(files).filter(n => /\.(html?|css|json)$/i.test(n));
  const urls = new Set();
  for (const name of textFiles) {
    for (const m of files[name].toString('utf8').matchAll(ASSET_HOST)) urls.add(m[0]);
  }

  const map = new Map();
  let downloaded = 0;
  for (const url of urls) {
    const file = url.split('/').pop();
    const dest = path.join(assetDir, file);
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const buf = Buffer.from(await r.arrayBuffer());
      fs.writeFileSync(dest, buf);
      map.set(url, '/assets/themes/' + path.basename(assetDir) + '/' + file);
      downloaded++;
    } catch (e) {
      console.warn('  ! Could not localize', file, '-', e.message);
    }
  }

  const cleaned = {};
  for (const [name, content] of Object.entries(files)) {
    let s = content.toString('utf8');
    for (const [url, local] of map) s = s.split(url).join(local);
    cleaned[name] = rebrand(s);
  }

  const leftover = Object.entries(cleaned).filter(([n, s]) => /\.(html?|css|json)$/i.test(n) && /cdn\.(?:zalient|SHREEM)\.shop/i.test(s)).map(([n]) => n);
  if (leftover.length) throw new Error('Unlocalized CDN media left in: ' + leftover.join(', '));

  const repacked = zipStore(cleaned);
  console.log(`Prepared "${themeName}": ${Object.keys(cleaned).length} files, ${downloaded}/${urls.size} media localized, ${repacked.length} bytes`);

  // Login to obtain session cookie
  const loginRes = await fetch(BASE + '/api/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: EMAIL, password: PASSWORD })
  });
  const login = await loginRes.json();
  if (!loginRes.ok || !login.ok) throw new Error('Login failed: ' + JSON.stringify(login));
  const cookie = (loginRes.headers.get('set-cookie') || '').split(';')[0];
  if (!cookie) throw new Error('No session cookie returned');

  const uploadRes = await fetch(BASE + '/api/themes/custom', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ filename: path.basename(zipPath), contentBase64: repacked.toString('base64') })
  });
  const upload = await uploadRes.json();
  if (!uploadRes.ok || !upload.ok) throw new Error('Upload failed: ' + JSON.stringify(upload));
  const theme = upload.theme;
  console.log('Created:', theme.id, '|', theme.name, '| slug:', theme.slug);

  if (publish) {
    const pubRes = await fetch(BASE + '/api/themes/custom/' + theme.customThemeId + '/publish', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ status: 'public' })
    });
    const pub = await pubRes.json();
    if (!pubRes.ok || !pub.ok) throw new Error('Publish failed: ' + JSON.stringify(pub));
    console.log('Published to Theme Store gallery.');
  }

  console.log('Preview: ' + BASE + '/templates/custom/' + theme.slug);
  console.log('Gallery: ' + BASE + '/templates');
}

main().catch(e => { console.error(e); process.exit(1); });
