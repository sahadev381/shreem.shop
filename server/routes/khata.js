const crypto = require('crypto');
const { get, all, insert, now } = require('../db');
const { requireShop } = require('../auth');
const { khataBalance } = require('../order-engine');
const { round2 } = require('../util');
const { normalizePhone, toBS } = require('../lib/nepali');

const STATEMENT_SECRET = process.env.STATEMENT_SECRET || 'shreem-khata-statement-secret-v1';

function statementSig(customerId) {
  return crypto
    .createHmac('sha256', STATEMENT_SECRET)
    .update('khata:' + customerId)
    .digest('hex')
    .slice(0, 24);
}

function registerKhataRoutes(app) {
  app.get('/api/khata', requireShop(), (req, res) => {
    const customers = all('SELECT * FROM customers WHERE shop_id = ? ORDER BY name', req.shop.id);
    const rows = [];
    let totalOutstanding = 0,
      overdueCount = 0;
    const today = now().slice(0, 10);
    for (const c of customers) {
      const bal = khataBalance(c.id);
      if (bal !== 0) {
        const lastEntry = get('SELECT * FROM khata_entries WHERE customer_id = ? ORDER BY id DESC LIMIT 1', c.id);
        const overdue =
          get(
            "SELECT COUNT(*) AS c FROM khata_entries WHERE customer_id = ? AND type = 'credit' AND due_date != '' AND due_date < ? AND amount > 0",
            c.id,
            today,
          ).c > 0;
        if (overdue && bal > 0) overdueCount++;
        if (bal > 0) totalOutstanding = round2(totalOutstanding + bal);
        rows.push({
          ...c,
          balance: bal,
          overdue,
          lastActivity: lastEntry ? lastEntry.created_at : c.created_at,
          lastNote: lastEntry ? lastEntry.note : '',
        });
      }
    }
    rows.sort((a, b) => b.balance - a.balance);
    const recent = all(
      `SELECT k.*, c.name AS customer_name FROM khata_entries k JOIN customers c ON c.id = k.customer_id WHERE k.shop_id = ? ORDER BY k.id DESC LIMIT 20`,
      req.shop.id,
    );
    res.json({ accounts: rows, totalOutstanding, overdueCount, recent });
  });

  app.get('/api/khata/:customerId', requireShop(), (req, res) => {
    const c = get('SELECT * FROM customers WHERE id = ? AND shop_id = ?', req.params.customerId, req.shop.id);
    if (!c) return res.status(404).json({ error: 'Customer not found' });
    const ledger = all('SELECT * FROM khata_entries WHERE customer_id = ? ORDER BY id ASC', c.id);
    const baseUrl = process.env.PUBLIC_BASE_URL || `http://${req.get('host')}`;
    const stmtUrl = `${baseUrl}/khata-statement/${c.id}?sig=${statementSig(c.id)}`;
    res.json({ customer: c, balance: khataBalance(c.id), ledger, statementUrl: stmtUrl });
  });

  app.post('/api/khata/:customerId/entry', requireShop(), (req, res) => {
    const c = get('SELECT * FROM customers WHERE id = ? AND shop_id = ?', req.params.customerId, req.shop.id);
    if (!c) return res.status(404).json({ error: 'Customer not found' });
    const b = req.body || {};
    const amount = round2(Number(b.amount || 0));
    if (amount <= 0) return res.status(400).json({ error: 'Amount must be greater than zero' });
    const type = b.type === 'credit' ? 'credit' : 'payment';
    const prev = khataBalance(c.id);
    const next = round2(type === 'credit' ? prev + amount : prev - amount);
    insert('khata_entries', {
      shop_id: req.shop.id,
      customer_id: c.id,
      order_id: b.orderId || null,
      type,
      amount,
      balance_after: next,
      note: b.note || (type === 'payment' ? 'Payment received (cash/bank)' : 'Udharo goods given'),
      due_date: type === 'credit' ? b.dueDate || new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10) : '',
      created_at: now(),
    });
    res.json({ ok: true, balance: next });
  });

  app.get('/api/khata/:customerId/reminder', requireShop(), (req, res) => {
    const c = get('SELECT * FROM customers WHERE id = ? AND shop_id = ?', req.params.customerId, req.shop.id);
    if (!c) return res.status(404).json({ error: 'Customer not found' });
    const bal = khataBalance(c.id);
    const baseUrl = process.env.PUBLIC_BASE_URL || `http://${req.get('host')}`;
    const stmtUrl = `${baseUrl}/khata-statement/${c.id}?sig=${statementSig(c.id)}`;
    const msg = `Namaste ${c.name}! ${req.shop.name} bata yogartha chha ki tapaiko khata ma baki *Rs ${bal.toLocaleString()}* rakheko chha. Pata-lage samma bujhabta garidinuhuna anurodh. Statement hernu: ${stmtUrl} — Dhanyabad!`;
    const phone = normalizePhone(c.phone).replace(/^0/, '977');
    res.json({ balance: bal, message: msg, whatsappUrl: `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`, statementUrl: stmtUrl });
  });

  // Public statement (signed link, no login — safe to share on WhatsApp)
  app.get('/api/public/khata-statement/:customerId', (req, res) => {
    if (String(req.query.sig || '') !== statementSig(Number(req.params.customerId)))
      return res.status(403).json({ error: 'Invalid statement signature' });
    const c = get('SELECT * FROM customers WHERE id = ?', req.params.customerId);
    if (!c) return res.status(404).json({ error: 'Customer not found' });
    const shop = get('SELECT name, phone, address FROM shops WHERE id = ?', c.shop_id);
    const ledger = all('SELECT * FROM khata_entries WHERE customer_id = ? ORDER BY id DESC LIMIT 50', c.id).map((e) => ({
      ...e,
      bs: toBS(e.created_at).label,
    }));
    res.json({ customer: { name: c.name, phone: c.phone }, shop, balance: khataBalance(c.id), ledger });
  });
}

module.exports = { registerKhataRoutes };
