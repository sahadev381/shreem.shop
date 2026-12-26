const crypto = require('crypto');
const NDC = require('nepali-date-converter');
const NepaliDate = NDC.default || NDC;

const BS_MONTHS_EN = ['Baisakh', 'Jestha', 'Ashadh', 'Shrawan', 'Bhadra', 'Ashwin', 'Kartik', 'Mangsir', 'Poush', 'Magh', 'Falgun', 'Chaitra'];
const BS_MONTHS_NP = ['बैशाख', 'जेठ', 'असार', 'श्रावण', 'भाद्र', 'आश्विन', 'कार्तिक', 'मंसिर', 'पुस', 'माघ', 'फाल्गुन', 'चैत्र'];
const NP_DIGITS = ['०', '१', '२', '३', '४', '५', '६', '७', '८', '९'];

function toDevanagari(input) {
  return String(input).replace(/\d/g, d => NP_DIGITS[Number(d)]);
}

function toBS(input = new Date()) {
  const d = input instanceof Date ? new Date(input) : new Date(input);
  // Use local noon to avoid timezone boundary shifts
  const localNoon = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12, 0, 0);
  const nd = new NepaliDate(localNoon);
  const year = Number(nd.getYear());
  const month = Number(nd.getMonth()); // 0-indexed
  const day = Number(nd.getDate());
  return {
    year,
    month: month + 1,
    day,
    iso: `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    label: `${BS_MONTHS_EN[month]} ${day}, ${year}`,
    labelNp: `${BS_MONTHS_NP[month]} ${toDevanagari(day)}, ${toDevanagari(year)}`
  };
}

// Districts with delivery zone classification for courier pricing
const ZONE_META = {
  valley: { name: 'Kathmandu Valley', baseRate: 100, codCharge: 40, etaDays: '1 day' },
  terai: { name: 'Terai / Urban Hub', baseRate: 140, codCharge: 50, etaDays: '2–3 days' },
  hills: { name: 'Hill Districts', baseRate: 160, codCharge: 50, etaDays: '3–4 days' },
  mountain: { name: 'Mountain / Remote', baseRate: 230, codCharge: 60, etaDays: '5–7 days' }
};

const DISTRICT_ZONE_LIST = [
  ['Kathmandu', 'valley'], ['Lalitpur', 'valley'], ['Bhaktapur', 'valley'],
  ['Morang', 'terai'], ['Sunsari', 'terai'], ['Saptari', 'terai'], ['Siraha', 'terai'], ['Dhanusha', 'terai'],
  ['Mahottari', 'terai'], ['Sarlahi', 'terai'], ['Rautahat', 'terai'], ['Bara', 'terai'], ['Parsa', 'terai'],
  ['Chitwan', 'terai'], ['Nawalpur', 'terai'], ['Nawalparasi East', 'terai'], ['Parasi', 'terai'], ['Rupandehi', 'terai'],
  ['Kapilvastu', 'terai'], ['Arghakhanchi', 'terai'], ['Gulmi', 'hills'], ['Palpa', 'hills'], ['Dang', 'terai'],
  ['Banke', 'terai'], ['Bardiya', 'terai'], ['Surkhet', 'terai'], ['Kailali', 'terai'], ['Kanchanpur', 'terai'],
  ['Udayapur', 'hills'], ['Sindhuli', 'hills'], ['Makwanpur', 'hills'], ['Chitlang', 'hills'], ['Tanahun', 'hills'],
  ['Syangja', 'hills'], ['Kaski', 'hills'], ['Lamjung', 'hills'], ['Gorkha', 'hills'], ['Dhading', 'hills'],
  ['Nuwakot', 'hills'], ['Rasuwa', 'mountain'], ['Sindhupalchok', 'mountain'], ['Kavrepalanchok', 'hills'],
  ['Dolakha', 'mountain'], ['Ramechhap', 'hills'], ['Okhaldhunga', 'mountain'], ['Khotang', 'mountain'],
  ['Udayapur West', 'hills'], ['Sangkhuvasabha', 'mountain'], ['Sankhuwasabha', 'mountain'], ['Bhojpur', 'hills'],
  ['Dhankuta', 'hills'], ['Terhathum', 'hills'], ['Taplejung', 'mountain'], ['Panchthar', 'hills'],
  ['Ilam', 'terai'], ['Jhapa', 'terai'], ['Solukhumbu', 'mountain'], ['Khotang West', 'mountain'],
  ['Myagdi', 'mountain'], ['Baglung', 'hills'], ['Parbat', 'hills'], ['Mustang', 'mountain'],
  ['Manang', 'mountain'], ['Rolpa', 'mountain'], ['Pyuthan', 'hills'], ['Rukum East', 'mountain'],
  ['Rukum West', 'mountain'], ['Salyan', 'mountain'], ['Dolpa', 'mountain'], ['Jumla', 'mountain'],
  ['Kalikot', 'mountain'], ['Mugu', 'mountain'], ['Humla', 'mountain'], ['Bajura', 'mountain'],
  ['Bajhang', 'mountain'], ['Darchula', 'mountain'], ['Baitadi', 'mountain'], ['Dadeldhura', 'mountain'],
  ['Achham', 'mountain'], ['Doti', 'hills']
];

const DISTRICTS = [];
const seen = new Set();
for (const [name, zone] of DISTRICT_ZONE_LIST) {
  if (seen.has(name) || zone === 'Chitlang' ) continue;
  if (name === 'Chitlang' || name === 'Nawalparasi East' || name === 'Khotang West' || name === 'Udayapur West') continue;
  seen.add(name);
  DISTRICTS.push({ name, zone, ...ZONE_META[zone] });
}

const FESTIVALS = [
  { key: 'dashain', name: 'Bada Dashain', nameNp: 'बडादशैं', month: 10, day: 15, tagline: 'Dashain shopping spree — festive combos & family gifts' },
  { key: 'tihar', name: 'Tihar / Deepawali', nameNp: 'तिहार', month: 11, day: 5, tagline: 'Festival of lights — gift bundles, mala & tihar specials' },
  { key: 'chhath', name: 'Chhath Parva', nameNp: 'छठ पर्व', month: 11, day: 10, tagline: 'Chhath essentials delivered on time' },
  { key: 'teej', name: 'Haritalika Teej', nameNp: 'हरितालिका तीज', month: 9, day: 5, tagline: 'Teej red & gold collection — special festival offer' },
  { key: 'holi', name: 'Holi', nameNp: 'होली', month: 3, day: 6, tagline: 'Holi colors & celebration combos' },
  { key: 'nepali_newyear', name: 'Nepali Naya Barsha', nameNp: 'नेपाली नयाँ वर्ष', month: 4, day: 14, tagline: 'New Year 2084 fresh start offers' },
  { key: 'christmas', name: 'Christmas & English New Year', nameNp: 'ख्रिसमस', month: 12, day: 25, tagline: 'Year-end gifts & holiday bundles' }
];

function normalizePhone(raw) {
  if (!raw) return '';
  let digits = String(raw).replace(/\D/g, '');
  if (digits.startsWith('00977')) digits = digits.slice(4);
  else if (digits.startsWith('977') && digits.length >= 12) digits = digits.slice(3);
  if (digits.length === 9 && digits.startsWith('8')) digits = '0' + digits;
  return digits;
}

function phoneHash(raw) {
  const n = normalizePhone(raw);
  if (!n) return '';
  return crypto.createHash('sha256').update('shreem-risk-v1:' + n).digest('hex').slice(0, 32);
}

function distance(a, b) {
  a = String(a || '').toLowerCase();
  b = String(b || '').toLowerCase();
  if (a === b) return 0;
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return dp[a.length][b.length];
}

function matchScore(query, target) {
  q = String(query || '').toLowerCase().trim();
  t = String(target || '').toLowerCase().trim();
  if (!q || !t) return 0;
  if (t === q) return 1;
  if (t.includes(q)) return 0.85;
  const qTokens = q.split(/\s+/);
  const tTokens = t.split(/\s+/);
  let score = 0;
  for (const qt of qTokens) {
    if (qt.length < 2) continue;
    let best = 0;
    for (const tt of tTokens) {
      if (tt.includes(qt) || qt.includes(tt)) best = Math.max(best, 0.8);
      else {
        const d = distance(qt, tt);
        if (d <= 2 && Math.min(qt.length, tt.length) >= 4) best = Math.max(best, 1 - d / Math.max(qt.length, tt.length));
      }
    }
    score += best;
  }
  return score / Math.max(qTokens.filter(x => x.length >= 2).length, 1);
}

module.exports = {
  BS_MONTHS_EN, BS_MONTHS_NP,
  toDevanagari, toBS, normalizePhone, phoneHash,
  ZONE_META, DISTRICTS, FESTIVALS, matchScore, distance
};
