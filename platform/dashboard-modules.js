// ==================== PAYMENTS ====================
TABS.payments = {
  title: 'Payments',
  async render(view) {
    const d = await App.api('/api/payments');
    const pend = d.payments.filter(p => p.status === 'pending_verification');
    const g = d.gatewayConfig;
    view.innerHTML = `
      <div class="dash-head"><div><h1>Payments & QR Verification</h1><p class="small muted" style="margin:4px 0 0">Approve customer QR screenshots, track gateway settlements — Sandbox vs Live adapter status below</p></div></div>
      <div class="grid-2" style="margin-bottom:18px">
        <div class="card">
          <h3 style="margin:0 0 8px;font-size:14.5px">Gateway Adapter Status</h3>
          <div class="small" style="line-height:1.8">
            <b>eSewa:</b> <span class="badge ${g.esewa.hasLiveKeys ? 'badge-green' : 'badge-amber'}">${g.esewa.hasLiveKeys ? 'Live Keys Detected' : 'Test Keys (EPAYTEST)'}</span> • HMAC-SHA256 active<br>
            <b>Khalti:</b> <span class="badge ${g.khalti.hasLiveKeys ? 'badge-green' : 'badge-amber'}">${g.khalti.hasLiveKeys ? 'Secret Key Set' : 'Sandbox Simulator'}</span> • Lookup verification ready
          </div>
          <p class="small muted" style="margin:10px 0 0">Current shop mode: <b>${esc(App.shop.payment_mode.toUpperCase())}</b> (change in Shop Settings). For live payments, set <code>ESEWA_PRODUCT_CODE</code>, <code>ESEWA_SECRET</code>, <code>KHALTI_SECRET_KEY</code> in <code>.env</code> and switch shop mode to Live.</p>
        </div>
        <div class="card">
          <h3 style="margin:0 0 8px;font-size:14.5px">Manual QR Proof Queue</h3>
          ${pend.length ? pend.map(p => {
            const refParts = String(p.gateway_ref || '').split(' | proof: ');
            return `<div style="border:1px solid var(--ochre-soft);background:var(--ochre-soft);border-radius:4px;padding:12px;margin-bottom:10px">
              <div style="display:flex;justify-content:space-between"><b>Rs ${p.amount} • Order ${esc(p.order_number)}</b><span class="small muted">Ref: ${esc(refParts[0] || '-')}</span></div>
              ${refParts[1] ? `<img src="${esc(refParts[1])}" style="max-height:140px;margin-top:8px;border-radius:8px;border:1px solid #ddd">` : ''}
              <div style="display:flex;gap:8px;margin-top:10px"><button class="btn btn-sm btn-success" onclick="App.reviewPayment(${p.id},'approve')">✓ Approve & Mark Paid</button><button class="btn btn-sm btn-outline" onclick="App.reviewPayment(${p.id},'reject')">Reject</button></div>
            </div>`;
          }).join('') : '<p class="small muted">No unverified QR payment submissions waiting.</p>'}
        </div>
      </div>
      <div class="table-wrap"><table class="table"><thead><tr><th>Date</th><th>Order</th><th>Method</th><th>Amount</th><th>Purpose</th><th>Status</th><th>Ref / Txn</th></tr></thead><tbody>
        ${d.payments.map(p => `<tr><td class="small">${fmtDT(p.created_at)}</td><td class="mono small">${esc(p.order_number || 'Plan / Shop')}</td><td style="text-transform:uppercase;font-weight:700">${esc(p.method)}</td><td><b>${money(p.amount)}</b></td><td class="small">${esc(p.purpose)}</td><td><span class="badge ${p.status === 'success' ? 'badge-green' : p.status === 'pending_verification' ? 'badge-amber' : p.status === 'failed' ? 'badge-red' : 'badge-gray'}">${esc(p.status)}</span></td><td class="small mono">${esc(p.gateway_ref || p.pidx || p.txn_uuid || '').slice(0, 30)}</td></tr>`).join('')}
      </tbody></table></div>`;
  }
};
App.reviewPayment = async function (id, action) {
  try { await App.api(`/api/payments/${id}/${action}`, { method: 'POST' }); App.toast(action === 'approve' ? 'Payment approved & order updated!' : 'Rejected'); TABS.payments.render(document.getElementById('view')); } catch (e) { App.toast(e.message); }
};

// ==================== UDHARO KHATA ====================
TABS.khata = {
  title: 'Udharo Khata',
  async render(view) {
    const d = await App.api('/api/khata');
    view.innerHTML = `
      <div class="dash-head">
        <div><h1>Digital Udharo Khata</h1><p class="small muted" style="margin:4px 0 0">Track customer credit, partial payments & reminders — <span style="color:var(--ochre);font-weight:700">*SHREEM bhandaa naya*</span></p></div>
        <button class="btn btn-primary" onclick="location.hash='pos'">Record via POS</button>
      </div>
      <div class="grid-3" style="margin-bottom:18px">
        <div class="card"><div class="kpi-label">Total Credit Outstanding</div><div class="kpi-value" style="color:var(--ochre)">${money(d.totalOutstanding)}</div></div>
        <div class="card"><div class="kpi-label">Accounts With Balance</div><div class="kpi-value">${d.accounts.filter(a => a.balance > 0).length}</div></div>
        <div class="card"><div class="kpi-label">Overdue Accounts</div><div class="kpi-value" style="color:var(--oxblood)">${d.overdueCount}</div></div>
      </div>
      <div class="grid-2" style="grid-template-columns:1.5fr 1fr;align-items:start">
        <div class="table-wrap"><table class="table"><thead><tr><th>Customer</th><th>Balance</th><th>Limit</th><th>Actions</th></tr></thead><tbody>
          ${d.accounts.map(a => `<tr><td><b>${esc(a.name)}</b><div class="small muted">${esc(a.phone)} ${a.overdue ? '<span class="badge badge-red">OVERDUE</span>' : ''}</div></td><td><b style="color:${a.balance > 0 ? 'var(--oxblood)' : 'var(--sage)'}">${money(a.balance)}</b></td><td class="small muted">Rs ${Number(a.credit_limit).toLocaleString()}</td><td><div style="display:flex;gap:4px;flex-wrap:wrap"><button class="btn btn-sm btn-success" onclick="App.khataEntryModal(${a.id},'payment')">+ Paid</button><button class="btn btn-sm btn-outline" onclick="App.khataEntryModal(${a.id},'credit')">+ Udharo</button><button class="btn btn-sm btn-primary" onclick="App.khataRemind(${a.id})">Remind</button><button class="btn btn-sm btn-ghost" onclick="App.khataDetail(${a.id})">Statement</button></div></td></tr>`).join('') || '<tr><td colspan="4" class="muted" style="padding:20px;text-align:center">No Udharo accounts active. Use POS payment method "Udharo" to give credit.</td></tr>'}
        </tbody></table></div>
        <div class="card"><h3 style="margin:0 0 10px;font-size:14.5px">Recent Ledger Activity</h3>
          ${d.recent.map(e => `<div style="padding:8px 0;border-bottom:1px solid var(--surface-2);font-size:12.5px"><div style="display:flex;justify-content:space-between"><b>${esc(e.customer_name)}</b><span style="color:${e.type === 'credit' ? 'var(--oxblood)' : 'var(--sage)'};font-weight:700">${e.type === 'credit' ? '+' : '−'} Rs ${e.amount.toLocaleString()}</span></div><div class="muted small">${esc(e.note)} • Bal: Rs ${e.balance_after.toLocaleString()}</div></div>`).join('') || '<p class="small muted">No ledger entries yet.</p>'}
        </div>
      </div>`;
  }
};

App.khataEntryModal = function (customerId, type) {
  App.openModal(`<h3 style="margin:0 0 12px">${type === 'payment' ? 'Record Khata Payment Received' : 'Add Manual Udharo (Goods Credit)'}</h3>
    <div class="form-stack">
      <input id="ke-amt" type="number" class="input" placeholder="Amount (Rs) *">
      <input id="ke-note" class="input" placeholder="Note e.g. Cash payment / Goods khata #12">
      ${type === 'credit' ? '<input id="ke-due" type="date" class="input">' : ''}
      <button class="btn btn-primary btn-lg" onclick="App.saveKhataEntry(${customerId},'${type}')">Save Ledger Entry</button>
    </div>`);
};
App.saveKhataEntry = async function (id, type) {
  try {
    const d = await App.api(`/api/khata/${id}/entry`, { method: 'POST', body: { type, amount: Number(document.getElementById('ke-amt').value || 0), note: document.getElementById('ke-note').value, dueDate: type === 'credit' ? document.getElementById('ke-due').value : '' } });
    App.closeModal(); App.toast('Ledger updated — new balance Rs ' + d.balance.toLocaleString()); TABS.khata.render(document.getElementById('view'));
  } catch (e) { App.toast(e.message); }
};
App.khataRemind = async function (id) {
  try {
    const d = await App.api(`/api/khata/${id}/reminder`);
    App.openModal(`<h3 style="margin:0 0 10px">Polite Udharo Reminder</h3><div class="notice notice-info" style="white-space:pre-wrap">${esc(d.message)}</div>
      <div style="display:flex;gap:8px"><a class="btn btn-success" href="${esc(d.whatsappUrl)}" target="_blank">Open in WhatsApp →</a><button class="btn btn-outline" onclick="App.copy('${esc(d.message)}')">Copy Message</button><a class="btn btn-outline" href="${esc(d.statementUrl)}" target="_blank">View Statement</a></div>`);
  } catch (e) { App.toast(e.message); }
};
App.khataDetail = async function (id) {
  const d = await App.api(`/api/khata/${id}`);
  App.openModal(`<h3 style="margin:0 0 4px">Khata Statement — ${esc(d.customer.name)}</h3><p class="small muted">Balance: <b>Rs ${d.balance.toLocaleString()}</b></p>
    <div class="table-wrap" style="max-height:340px;overflow-y:auto"><table class="table"><thead><tr><th>Date</th><th>Particulars</th><th>Udharo +</th><th>Paid −</th></tr></thead><tbody>
      ${d.ledger.slice().reverse().map(e => `<tr><td class="small">${new Date(e.created_at).toLocaleDateString()}</td><td class="small">${esc(e.note)}</td><td>${e.type === 'credit' ? money(e.amount) : ''}</td><td style="color:var(--sage)">${e.type === 'payment' ? money(e.amount) : ''}</td></tr>`).join('')}
    </tbody></table></div>
    <a class="btn btn-outline btn-sm" href="${esc(d.statementUrl)}" target="_blank" style="margin-top:12px">Open Printable Public Statement ↗</a>`);
};

// ==================== SOCIAL INBOX AI ====================
TABS.inbox = {
  title: 'Social Inbox AI',
  async render(view, platform = App.inboxFilter || 'all') {
    App.inboxFilter = platform;
    const d = await App.api('/api/inbox?platform=' + platform);
    App.inboxCache = d.messages;
    if (!d.messages.find(m => m.id === App.selectedInboxId)) App.selectedInboxId = d.messages[0] ? d.messages[0].id : null;
    const plats = [['all', 'All'], ['whatsapp', 'WhatsApp'], ['messenger', 'Messenger'], ['instagram_dm', 'Instagram'], ['tiktok_live', 'TikTok Live'], ['facebook_live', 'FB Live']];
    const selected = d.messages.find(m => m.id === App.selectedInboxId);

    view.innerHTML = `
      <div class="dash-head">
        <div><h1>Social DM Inbox + AI Replies</h1><p class="small muted" style="margin:4px 0 0">AI checks real stock & price, drafts Roman-Nepali replies and creates one-tap checkout holds — <span style="color:var(--accent);font-weight:700">convert DMs to orders in 1 click</span></p></div>
        <button class="btn btn-primary" onclick="App.simDmModal()">+ Simulate Incoming DM</button>
      </div>
      <div class="tabs">${plats.map(([k, l]) => `<button class="tab-btn ${platform === k ? 'active' : ''}" onclick="TABS.inbox.render(document.getElementById('view'),'${k}')">${l} ${d.counts[k] && d.counts[k].unread ? '(' + d.counts[k].unread + ')' : ''}</button>`).join('')}</div>

      <div class="grid-2" style="grid-template-columns: 380px minmax(0,1fr); align-items:stretch">
        <div class="card" style="padding:10px;max-height:640px;overflow-y:auto">
          ${d.messages.map(m => `<div style="padding:11px;border-radius:4px;cursor:pointer;background:${m.id === App.selectedInboxId ? 'var(--accent-soft)' : 'transparent'};border:1px solid ${m.id === App.selectedInboxId ? '#F1C9DA' : 'transparent'}" onclick="App.selectInbox(${m.id})">
            <div style="display:flex;justify-content:space-between;align-items:center"><b class="small">${esc(m.sender_name)}</b><span class="badge ${m.status === 'converted' ? 'badge-green' : m.status === 'replied' ? 'badge-blue' : 'badge-amber'}">${m.status}</span></div>
            <div class="small" style="color:var(--ink-2);margin:4px 0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(m.message)}</div>
            <div class="small muted" style="font-size:11px">${esc(m.platform)} • ${esc(m.intent)}</div>
          </div>`).join('') || '<p class="small muted" style="padding:12px">No messages in this inbox yet.</p>'}
        </div>
        <div class="card">${selected ? renderInboxDetail(selected) : '<p class="muted">Select a message</p>'}</div>
      </div>`;
  }
};

function renderInboxDetail(m) {
  return `<div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:10px">
    <div><b style="font-size:16px">${esc(m.sender_name)}</b> <span class="badge badge-blue">${esc(m.platform)}</span><div class="small muted">Intent: <b>${esc(m.intent)}</b></div></div>
  </div>
  <div style="background:var(--surface-2);padding:14px;border-radius:5px;border-left:4px solid var(--accent)"><div class="small muted">Customer message:</div><div style="font-size:14px;margin-top:4px">"${esc(m.message)}"</div></div>
  ${m.product ? `<div class="notice notice-info small" style="display:flex;justify-content:space-between"><span>Matched product: <b>${esc(m.product.title)}</b> — Rs ${m.product.price} (stock ${m.product.stock})</span></div>` : ''}
  <div style="margin-top:14px">
    <label class="label">AI Drafted Reply (editable)</label>
    <textarea id="inbox-reply-text" class="input" rows="8">${esc(m.ai_reply || '')}</textarea>
  </div>
  <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">
    <button class="btn btn-primary" onclick="App.saveInboxReply(${m.id})">SAVE Save Reply</button>
    <button class="btn btn-success" onclick="App.convertInboxModal(${m.id})">CART Convert to Order</button>
  </div>`;
}

App.selectInbox = function (id) {
  App.selectedInboxId = id;
  const m = App.inboxCache.find(x => x.id === id);
  if (m) m.ai_reply = document.getElementById('inbox-reply-text') ? m.ai_reply : m.ai_reply;
  TABS.inbox.render(document.getElementById('view'), App.inboxFilter || 'all');
};
App.saveInboxReply = async function (id) {
  try { await App.api(`/api/inbox/${id}/reply`, { method: 'POST', body: { reply: document.getElementById('inbox-reply-text').value } }); App.toast('Reply saved & logged in outbox'); TABS.inbox.render(document.getElementById('view')); } catch (e) { App.toast(e.message); }
};
App.convertInboxModal = function (id) {
  const m = App.inboxCache.find(x => x.id === id);
  App.openModal(`<h3 style="margin:0 0 8px">Convert Chat to Real Order</h3><p class="small muted">Product: ${m && m.product ? esc(m.product.title) : 'From linked cart hold'}</p>
    <div class="form-stack" style="margin-top:12px">
      <input id="ci-name" class="input" value="${esc(m ? m.sender_name : '')}" placeholder="Customer name">
      <input id="ci-phone" class="input" placeholder="Customer 10-digit phone * (98...)">
      <input id="ci-addr" class="input" placeholder="Delivery address">
      <select id="ci-dist" class="select">${App.districts.map(d => `<option>${d.name}</option>`).join('')}</select>
      <select id="ci-pay" class="select"><option value="esewa">eSewa (send pay link)</option><option value="khalti">Khalti</option><option value="cod">COD</option></select>
      <button class="btn btn-primary btn-lg" onclick="App.doConvertInbox(${id})">Create Order</button>
    </div>`);
};
App.doConvertInbox = async function (id) {
  try {
    const d = await App.api(`/api/inbox/${id}/convert`, { method: 'POST', body: { customerName: document.getElementById('ci-name').value, customerPhone: document.getElementById('ci-phone').value, address: document.getElementById('ci-addr').value, district: document.getElementById('ci-dist').value, paymentMethod: document.getElementById('ci-pay').value } });
    App.closeModal(); App.toast('Order created: ' + d.order.order_number + ' — opening details');
    App.openOrderModal(d.order.id);
  } catch (e) { App.toast(e.message); }
};
App.simDmModal = function () {
  App.openModal(`<h3 style="margin:0 0 10px">Simulate Incoming Social Message</h3>
    <p class="small muted">Real external webhooks can POST to <code class="mono">/api/webhooks/social/${esc(App.shop.slug)}</code> to land in this inbox automatically.</p>
    <div class="form-stack">
      <select id="sd-plat" class="select"><option value="messenger">Messenger</option><option value="whatsapp">WhatsApp</option><option value="instagram_dm">Instagram DM</option><option value="tiktok_live">TikTok Live</option></select>
      <input id="sd-name" class="input" value="Rina Shrestha" placeholder="Sender name">
      <textarea id="sd-msg" class="input" rows="3" placeholder="e.g. Honey ko price kati? 2 pcs Pokhara pathau na">Pashmina shawl price kati? 2 pcs order garney thiye Pokhara pathaidai</textarea>
      <button class="btn btn-primary" onclick="App.sendSimDm()">Simulate & Analyze with AI</button>
    </div>`);
};
App.sendSimDm = async function () {
  try {
    await App.api('/api/inbox/ingest', { method: 'POST', body: { platform: document.getElementById('sd-plat').value, senderName: document.getElementById('sd-name').value, message: document.getElementById('sd-msg').value } });
    App.closeModal(); App.toast('Message analyzed & cart hold link generated!'); TABS.inbox.render(document.getElementById('view'));
  } catch (e) { App.toast(e.message); }
};

// ==================== LIVE ORDER STUDIO ====================
TABS.live = {
  title: 'Live Order Studio',
  async render(view) {
    view.innerHTML = `
      <div class="dash-head">
        <div><h1>Live Commerce Order Studio</h1><p class="small muted" style="margin:4px 0 0">TikTok & Facebook Live comment-to-cart automation — *SHREEM le DM replace garna link dine philosophy ma chha, hamro engine Live comment batai order banaunchha*</p></div>
        <a class="btn btn-outline" href="/s/${esc(App.shop.slug)}" target="_blank">Open Store ↗</a>
      </div>
      <div class="grid-3" style="margin-bottom:18px">
        <div class="card" style="border-color:var(--oxblood);background:linear-gradient(135deg,var(--oxblood-soft),#fff)">
          <h3 style="margin:0 0 8px">● Simulate TikTok Live Rush</h3>
          <p class="small muted">Generates real viewer comments (BOOK 2, price?, Pokhara delivery, wholesale) using your live catalog & creates stock-aware cart links.</p>
          <button class="btn btn-danger btn-lg" onclick="App.runLiveSim(12,'tiktok_live')">Simulate 12 Live Comments</button>
        </div>
        <div class="card">
          <h3 style="margin:0 0 8px">● Simulate Facebook Live Rush</h3>
          <p class="small muted">Facebook Live sellers get instant hold links for every commenter — no more typing in Messenger manually.</p>
          <button class="btn btn-primary btn-lg" onclick="App.runLiveSim(12,'facebook_live')">Simulate 12 FB Live Comments</button>
        </div>
        <div class="card">
          <h3 style="margin:0 0 8px">↗ Convert Holds to Orders</h3>
          <p class="small muted">One-click converts unclaimed live-comment cart holds into real <code>live_comment</code> channel orders with stock deduction.</p>
          <button class="btn btn-success btn-lg" onclick="App.convertLiveBatch()">Convert Recent Holds →</button>
        </div>
      </div>
      <div class="card" id="live-feed-card">
        <h3 style="margin:0 0 10px">Live Comment Feed & AI Action Log</h3>
        <div id="live-feed" class="small muted">Click a simulate button above to start a live comment stream — watch AI classify intent, calculate stock & build cart links in real time.</div>
      </div>`;
  }
};

App.runLiveSim = async function (count, platform) {
  const feed = document.getElementById('live-feed');
  feed.innerHTML = '<p class="muted">● Live comments streaming…</p>';
  try {
    const d = await App.api('/api/live/simulate', { method: 'POST', body: { count, platform } });
    feed.innerHTML = `<div class="notice notice-ok">Stream complete: <b>${d.total}</b> comments → <b>${d.orderIntents}</b> order intents, <b>${d.holdsCreated}</b> checkout links auto-created!</div>
      ${d.messages.map(m => `<div style="padding:10px 0;border-bottom:1px solid var(--surface-2);display:flex;justify-content:space-between;gap:10px;align-items:center;flex-wrap:wrap">
        <div style="flex:1;min-width:240px"><b>${esc(m.sender_name)}</b> <span class="small muted">@${esc(m.platform)}</span><div style="font-size:13.5px;margin-top:3px">"${esc(m.message)}"</div><div class="small muted" style="margin-top:3px">Intent: <b>${esc(m.intent)}</b></div></div>
        <div style="display:flex;gap:6px;align-items:center">${m.hold_token ? `<a class="btn btn-sm btn-primary" href="/cart/hold/${m.hold_token}" target="_blank">Checkout Link ↗</a>` : ''}<button class="btn btn-sm btn-outline" onclick="App.copyFromInput('live-ai-${m.id}')">Copy AI Reply</button><input type="hidden" id="live-ai-${m.id}" value="${esc(m.ai_reply)}"></div>
      </div>`).join('')}`;
    App.toast('Live simulation complete — holds created!');
  } catch (e) { App.toast(e.message); }
};
App.copyFromInput = id => App.copy(document.getElementById(id).value);

App.convertLiveBatch = async function () {
  try {
    const d = await App.api('/api/holds/convert', { method: 'POST', body: {} });
    App.openModal(`<h3 style="margin:0 0 10px">Batch Hold Conversion Result</h3>
      <p class="small">Converted <b>${d.converted}</b> hold(s) into orders.</p>
      ${d.results.map(r => `<div class="small" style="padding:6px 0;border-bottom:1px solid var(--surface-2)">${r.ok ? `✓ Order <b>${r.orderNumber}</b> — Rs ${r.total}` : `✕ ${esc(r.error)}`}</div>`).join('') || '<p class="small muted">No pending live-comment holds to convert (run a simulation first!).</p>'}
      <button class="btn btn-primary" style="margin-top:12px" onclick="App.closeModal();location.hash='orders'">View Orders</button>`);
  } catch (e) { App.toast(e.message); }
};

// ==================== COD RISK SHIELD ====================
TABS['cod-shield'] = {
  title: 'COD Risk Shield',
  async render(view) {
    const d = await App.api('/api/cod-shield');
    const s = d.stats;
    view.innerHTML = `
      <div class="dash-head">
        <div><h1>COD Risk Shield & Advance Payment</h1><p class="small muted" style="margin:4px 0 0">Nepal ko #1 pain point — fake COD, phone number cross-store reputation network (privacy-hashed) & partial advance</p></div>
        <button class="btn btn-primary" onclick="App.bulkReleaseCod()">Release Held Queue</button>
      </div>
      <div class="grid-4" style="margin-bottom:18px">
        <div class="card"><div class="kpi-label">Held for Verification</div><div class="kpi-value" style="color:var(--oxblood)">${s.heldCount}</div></div>
        <div class="card"><div class="kpi-label">Advance Collected (COD)</div><div class="kpi-value" style="color:var(--sage)">${money(s.advanceCollected)}</div></div>
        <div class="card"><div class="kpi-label">Delivered COD Orders</div><div class="kpi-value">${s.deliveredCod}</div></div>
        <div class="card"><div class="kpi-label">Avg COD Risk Score</div><div class="kpi-value">${s.avgRisk}/100</div></div>
      </div>

      <div class="grid-2" style="margin-bottom:18px">
        <div class="card">
          <h3 style="margin:0 0 10px;font-size:15px">Shield Settings</h3>
          <div class="form-stack">
            <div class="form-row-2"><div><label class="label">Advance Amount on COD (Rs)</label><input id="cs-adv" type="number" class="input" value="${s.shieldSettings.cod_advance}"></div><div><label class="label">Auto-hold Risk Threshold (0–100)</label><input id="cs-block" type="number" class="input" value="${s.shieldSettings.cod_risk_block}"></div></div>
            <label style="display:flex;gap:8px;align-items:center;font-size:13px"><input type="checkbox" id="cs-verify" ${s.shieldSettings.cod_verify_required ? 'checked' : ''}> Require verification / hold for high-risk COD orders</label>
            <label style="display:flex;gap:8px;align-items:center;font-size:13px"><input type="checkbox" id="cs-auto" ${s.shieldSettings.cod_auto_hold ? 'checked' : ''}> Auto-hold critical-risk COD orders before courier booking</label>
            <button class="btn btn-primary" onclick="App.saveShieldSettings()">Save Shield Settings</button>
          </div>
        </div>
        <div class="card">
          <h3 style="margin:0 0 6px;font-size:15px">Live Phone Risk Lookup</h3>
          <p class="small muted" style="margin:0 0 10px">Try demo phones: <code>9849999999</code> (high-risk repeat refuser) vs <code>9851111111</code> (trusted repeat buyer)</p>
          <div style="display:flex;gap:8px"><input id="cs-phone" class="input" value="9849999999" placeholder="Phone number"><button class="btn btn-primary" onclick="App.checkPhone()">Check Risk</button></div>
          <div id="cs-result" style="margin-top:12px"></div>
        </div>
      </div>

      <div class="card" style="margin-bottom:18px">
        <h3 style="margin:0 0 12px;font-size:15px">Orders Held / Flagged for COD Verification</h3>
        <div class="table-wrap"><table class="table"><thead><tr><th>Order</th><th>Customer</th><th>Total</th><th>Risk</th><th>Actions</th></tr></thead><tbody>
          ${d.held.map(o => `<tr><td class="mono small">${esc(o.order_number)}<div class="small muted">${statusBadge(o.status)}</div></td><td>${esc(o.shipping_name)}<div class="small muted">${esc(o.shipping_phone)}</div></td><td><b>${money(o.total)}</b></td><td>${riskBadge(o.cod_risk_score, o.cod_risk_level)}</td><td><div style="display:flex;gap:5px;flex-wrap:wrap"><a class="btn btn-sm btn-success" href="${esc(o.whatsappUrl)}" target="_blank">Send WhatsApp Link</a><button class="btn btn-sm btn-outline" onclick="App.copy('${esc(o.confirmUrl)}')">Copy Link</button><button class="btn btn-sm btn-outline" onclick="App.openOrderModal(${o.id})">Open</button></div></td></tr>`).join('') || '<tr><td colspan="5" class="small muted">No risky COD orders currently held ✦</td></tr>'}
        </tbody></table></div>
      </div>

      <div class="card"><h3 style="margin:0 0 10px;font-size:15px">Repeat-Flagged Customer Profiles</h3>
        <div class="table-wrap"><table class="table"><thead><tr><th>Customer</th><th>Phone</th><th>Risk Score</th><th>Refused Deliveries</th><th>Delivered</th></tr></thead><tbody>
          ${d.riskyCustomers.map(c => `<tr><td>${esc(c.name)}</td><td class="mono small">${esc(c.phone)}</td><td>${riskBadge(c.risk.score, c.risk.level)}</td><td>${c.risk.stats.refused}</td><td>${c.risk.stats.delivered}</td></tr>`).join('') || '<tr><td colspan="5" class="small muted">None</td></tr>'}
        </tbody></table></div>
      </div>`;
  }
};

App.saveShieldSettings = async function () {
  try {
    await App.api('/api/shop/current', { method: 'PUT', body: { cod_advance: Number(document.getElementById('cs-adv').value || 0), cod_risk_block: Number(document.getElementById('cs-block').value || 75), cod_verify_required: document.getElementById('cs-verify').checked, cod_auto_hold: document.getElementById('cs-auto').checked } });
    await App.loadShopHeader(); App.toast('Shield settings saved');
  } catch (e) { App.toast(e.message); }
};
App.checkPhone = async function () {
  try {
    const d = await App.api('/api/cod-shield/check-phone', { method: 'POST', body: { phone: document.getElementById('cs-phone').value, address: 'Baneshwor' } });
    const r = d.risk;
    document.getElementById('cs-result').innerHTML = `<div style="font-size:18px;font-weight:800">${riskBadge(r.score, r.level)}</div>
      <div class="small" style="margin:8px 0"><b>Recommendation:</b> ${esc(r.recommendation)}</div>
      ${r.signals.map(s => `<div class="small" style="color:${s.weight > 0 ? 'var(--oxblood)' : 'var(--sage)'};margin-top:3px">${s.weight > 0 ? '▲ +' + s.weight : '▼ ' + s.weight} — ${esc(s.text)}</div>`).join('')}`;
  } catch (e) { App.toast(e.message); }
};
App.bulkReleaseCod = async function () {
  const d = await App.api('/api/cod-shield/bulk-release', { method: 'POST', body: {} });
  App.toast('Released ' + d.released + ' orders'); TABS['cod-shield'].render(document.getElementById('view'));
};

// ==================== PASAL AI COPILOT ====================
TABS.ai = {
  title: 'Pasal AI Copilot',
  async render(view) {
    view.innerHTML = `
      <div class="dash-head"><div><h1>Pasal AI Copilot & Growth Studio</h1><p class="small muted" style="margin:4px 0 0">SHREEM ko AI customer sanga kura garchha — <b>hamro AI shopkeeper ko personal staff ho</b> (Roman-Nepali command → real DB update)</p></div></div>
      <div class="grid-2" style="align-items:start;grid-template-columns:1.1fr 1fr">
        <div class="card">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">
            <h3 style="margin:0;font-size:15px">◈ Shopkeeper Command Center</h3>
            <div><button class="btn btn-sm btn-outline" onclick="App.voiceInput()" title="Voice input">MIC️ Voice</button> <button class="btn btn-sm btn-outline" onclick="App.speakLast()" title="Read last reply">SOUND</button></div>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px">
            ${['pashmina ko price 4500 rakh', 'honey stock 20 thap', 'aaja ko sales', 'low stock', 'himalayan honey ma 10% off', 'coupon TEEJ15 15%'].map(q => `<button class="btn btn-sm btn-outline" style="font-size:11.5px" onclick="document.getElementById('cp-input').value='${esc(q)}'">${esc(q)}</button>`).join('')}
          </div>
          <div id="cp-chat" style="height:360px;overflow-y:auto;border:1px solid var(--rule);border-radius:5px;padding:12px;background:var(--surface-2)">
            <div class="notice notice-info small">Namaste! Roman-Nepali ma likhnus: <i>"pashmina ko price 4500 rakh"</i> — ma action preview dekhaunchhu, tapai <b>Confirm</b> thichnu bhayo bhane matra database change hunchha.</div>
          </div>
          <div style="display:flex;gap:8px;margin-top:10px">
            <input id="cp-input" class="input" placeholder="Type command e.g. dhaka topi stock 50 thap…" onkeydown="if(event.key==='Enter')App.copilotSend()">
            <button class="btn btn-primary" onclick="App.copilotSend()">Send</button>
          </div>
        </div>

        <div style="display:grid;gap:16px">
          <div class="card">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">
              <h3 style="margin:0;font-size:15px">◆ Morning Shop Briefing</h3>
              <button class="btn btn-sm btn-outline" onclick="App.loadBriefing()">Refresh</button>
            </div>
            <div class="tabs" style="margin-bottom:8px"><button class="tab-btn active" id="br-tab-en" onclick="App.switchBriefingLang('en')">English</button><button class="tab-btn" id="br-tab-np" onclick="App.switchBriefingLang('np')">नेपाली</button></div>
            <div id="briefing-box" class="small" style="white-space:pre-line;line-height:1.65;color:var(--ink-2)">Loading briefing…</div>
          </div>

          <div class="card">
            <h3 style="margin:0 0 8px;font-size:15px">✦ Festival Campaign Autopilot</h3>
            <div style="display:flex;gap:8px"><select id="fest-select" class="select"></select><button class="btn btn-primary" onclick="App.genFestival()">Generate</button></div>
            <div id="fest-result" style="margin-top:12px"></div>
          </div>

          <div class="card">
            <h3 style="margin:0 0 6px;font-size:15px">◈ AI Theme-from-Logo Generator</h3>
            <p class="small muted" style="margin:0 0 10px">Upload your shop logo or banner — browser extracts dominant brand colors and builds your store theme.</p>
            <input type="file" accept="image/*" class="input" onchange="App.extractLogoColors(this)">
            <div id="theme-swatches" style="display:flex;gap:10px;margin-top:12px;flex-wrap:wrap"></div>
          </div>
        </div>
      </div>`;
    App.lastCopilotActions = [];
    App.loadBriefing();
    App.loadFestivals();
  }
};

App.copilotSend = async function () {
  const input = document.getElementById('cp-input');
  const text = input.value.trim();
  if (!text) return;
  input.value = '';
  const chat = document.getElementById('cp-chat');
  chat.insertAdjacentHTML('beforeend', `<div style="margin:10px 0;padding:10px 14px;background:var(--accent);color:#fff;border-radius:5px;margin-left:40px;font-size:13.5px">${esc(text)}</div>`);
  try {
    const d = await App.api('/api/ai/copilot', { method: 'POST', body: { message: text } });
    App.lastCopilotActions = d.actions;
    App.lastCopilotText = d.reply;
    const actionHtml = d.actions.map((a, i) => `<div style="margin-top:6px;padding:8px 10px;border-radius:8px;background:#fff;border:1px solid var(--rule);font-size:12.5px">${esc(a.preview)}</div>`).join('');
    const confirmBtn = d.requiresConfirmation ? `<button class="btn btn-primary btn-sm" style="margin-top:10px" onclick="App.copilotConfirm(this)">✓ Confirm & Apply Changes</button>` : '';
    chat.insertAdjacentHTML('beforeend', `<div style="margin:10px 0;padding:12px 14px;background:var(--accent-soft);border-radius:5px;margin-right:20px;font-size:13px"><div>${esc(d.reply)}</div>${actionHtml}${confirmBtn}</div>`);
    chat.scrollTop = chat.scrollHeight;
  } catch (e) { App.toast(e.message); }
};

App.copilotConfirm = async function (btn) {
  btn.disabled = true; btn.textContent = 'Applying…';
  try {
    const d = await App.api('/api/ai/copilot/execute', { method: 'POST', body: { actions: App.lastCopilotActions } });
    App.lastCopilotActions = [];
    document.getElementById('cp-chat').insertAdjacentHTML('beforeend', `<div class="notice notice-ok small">${d.results.map(r => (r.ok ? '✓ ' : '✕ ') + esc(r.message)).join('<br>')}</div>`);
    const chat = document.getElementById('cp-chat'); chat.scrollTop = chat.scrollHeight;
    App.loadBriefing();
  } catch (e) { App.toast(e.message); btn.disabled = false; }
};

App.speakLast = function () {
  if (window.speechSynthesis && App.lastCopilotText) {
    const u = new SpeechSynthesisUtterance(App.lastCopilotText); u.lang = 'en-IN';
    window.speechSynthesis.speak(u);
  } else App.toast('Browser speech synthesis not available');
};

App.voiceInput = function () {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) return App.toast('Voice recognition supported on Chrome/Edge (HTTPS or localhost). Type command for now.');
  const rec = new SR();
  rec.lang = 'ne-NP'; rec.interimResults = false;
  App.toast('MIC️ Listening… speak your command');
  rec.onresult = (e) => { document.getElementById('cp-input').value = e.results[0][0].transcript; App.copilotSend(); };
  rec.onerror = () => App.toast('Mic permission / speech error — try typing');
  rec.start();
};

App.loadBriefing = async function () {
  try {
    const d = await App.api('/api/ai/briefing');
    App.briefingData = d;
    App.renderBriefing('en');
  } catch (e) { document.getElementById('briefing-box').textContent = e.message; }
};
App.switchBriefingLang = function (l) {
  document.getElementById('br-tab-en').classList.toggle('active', l === 'en');
  document.getElementById('br-tab-np').classList.toggle('active', l === 'np');
  App.renderBriefing(l);
};
App.renderBriefing = function (l) {
  if (!App.briefingData) return;
  document.getElementById('briefing-box').textContent = l === 'np' ? App.briefingData.briefingNp : App.briefingData.briefingEn;
};

App.loadFestivals = async function () {
  const d = await App.api('/api/ai/festivals');
  const sel = document.getElementById('fest-select');
  if (sel) sel.innerHTML = d.festivals.map(f => `<option value="${f.key}">${esc(f.name)} (${f.daysLeft} days left)</option>`).join('');
};
App.genFestival = async function () {
  try {
    const key = document.getElementById('fest-select').value;
    const d = await App.api('/api/ai/festival-campaign', { method: 'POST', body: { festivalKey: key, applyBanner: false } });
    document.getElementById('fest-result').innerHTML = `<div class="notice notice-ok small"><b>Coupon created:</b> ${esc(d.code)} (${d.value}% OFF)</div>
      <div class="small" style="margin-top:8px"><b>Banner (EN):</b> ${esc(d.bannerEn)}</div>
      <div class="small" style="margin-top:6px"><b>Banner (नेपाली):</b> ${esc(d.bannerNp)}</div>
      <div style="background:var(--surface-2);padding:10px;border-radius:4px;font-size:12px;margin-top:10px;white-space:pre-wrap">${esc(d.whatsapp)}</div>
      <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap"><button class="btn btn-sm btn-outline" onclick="App.applyFestBanner('${esc(d.bannerEn)}')">Apply Banner Live</button><button class="btn btn-sm btn-success" onclick="App.copyFestivalMsg(this)" data-msg="${esc(d.whatsapp)}">Copy WhatsApp Blast</button></div>`;
  } catch (e) { App.toast(e.message); }
};
App.copyFestivalMsg = btn => App.copy(btn.dataset.msg);
App.applyFestBanner = async function (banner) {
  await App.api('/api/shop/current', { method: 'PUT', body: { announcement: banner } });
  App.toast('Storefront announcement updated live!');
};

App.extractLogoColors = function (input) {
  const file = input.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (e) => {
    const img = new Image();
    img.onload = async () => {
      const canvas = document.createElement('canvas');
      const w = 120, h = Math.max(1, Math.round(img.height * (120 / img.width)));
      canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, w, h);
      const data = ctx.getImageData(0, 0, w, h).data;
      const buckets = {};
      for (let i = 0; i < data.length; i += 16) {
        const r = data[i], g = data[i + 1], b = data[i + 2], a = data[i + 3];
        if (a < 128 || (r > 242 && g > 242 && b > 242) || (r < 18 && g < 18 && b < 18)) continue;
        const qr = Math.round(r / 24) * 24, qg = Math.round(g / 24) * 24, qb = Math.round(b / 24) * 24;
        const key = `${qr},${qg},${qb}`;
        buckets[key] = (buckets[key] || 0) + 1;
      }
      const sorted = Object.entries(buckets).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k]) => {
        const [r, g, b] = k.split(',').map(Number);
        return '#' + [r, g, b].map(v => Math.min(255, v).toString(16).padStart(2, '0')).join('');
      });
      const palette = sorted.length ? sorted : ['var(--accent)', 'var(--ink)'];
      const d = await App.api('/api/ai/theme-palette', { method: 'POST', body: { colors: palette } });
      const p = d.palette;
      App.extractedPalette = p;
      document.getElementById('theme-swatches').innerHTML = `<div style="display:flex;gap:8px;width:100%">${[p.primary, p.secondary, p.accent].map(c => `<div style="flex:1;text-align:center"><div style="height:38px;border-radius:8px;background:${c}"></div><small class="mono small">${c}</small></div>`).join('')}</div>
        <button class="btn btn-primary btn-sm" style="margin-top:12px" onclick="App.applyExtractedTheme()">Apply This Theme to Storefront</button>`;
    };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
};
App.applyExtractedTheme = async function () {
  if (!App.extractedPalette) return;
  await App.api('/api/shop/current', { method: 'PUT', body: { primary_color: App.extractedPalette.primary, secondary_color: App.extractedPalette.secondary } });
  App.toast('Storefront theme updated from your logo colors!');
};

// ==================== SATHI RESELLER ====================
TABS.affiliates = {
  title: 'Sathi Reseller',
  async render(view) {
    const d = await App.api('/api/affiliates');
    view.innerHTML = `
      <div class="dash-head"><div><h1>Sathi Reseller Network</h1><p class="small muted" style="margin:4px 0 0">Creators & resellers sell your catalog without holding stock — commission auto-credits on delivery</p></div></div>
      <div class="grid-3" style="margin-bottom:18px">
        <div class="card"><div class="kpi-label">Pending Reseller Payouts</div><div class="kpi-value" style="color:var(--ochre)">${money(d.totalPendingPayout)}</div></div>
        <div class="card"><div class="kpi-label">Active Resellers</div><div class="kpi-value">${d.affiliates.filter(a => a.status === 'active').length}</div></div>
        <div class="card"><div class="kpi-label">Total Catalog Shares (Clicks)</div><div class="kpi-value">${d.affiliates.reduce((s, a) => s + a.clicks, 0)}</div></div>
      </div>
      <div class="card" style="margin-bottom:18px;padding:16px">
        <div class="form-row-2" style="grid-template-columns:1.3fr 1fr 1fr 110px auto;gap:8px;align-items:end">
          <div><label class="label">Reseller Name</label><input id="af-name" class="input" placeholder="e.g. Priya TikTok Creator"></div>
          <div><label class="label">Phone</label><input id="af-phone" class="input" placeholder="98..."></div>
          <div><label class="label">Code</label><input id="af-code" class="input" placeholder="PRIYA10"></div>
          <div><label class="label">Rate %</label><input id="af-rate" type="number" value="${d.defaultRate}" class="input"></div>
          <button class="btn btn-primary" onclick="App.addAffiliate()">+ Add Reseller</button>
        </div>
      </div>
      <div class="table-wrap" style="margin-bottom:20px"><table class="table"><thead><tr><th>Reseller</th><th>Rate</th><th>Orders (Delivered)</th><th>Pending Balance</th><th>Total Paid Out</th><th>Actions</th></tr></thead><tbody>
        ${d.affiliates.map(a => `<tr><td><b>${esc(a.name)}</b><div class="small muted">Code <span class="mono">${esc(a.code)}</span> • ${a.clicks} clicks</div></td><td>${a.commission_rate}%</td><td>${a.stats.orders} (${a.stats.delivered})</td><td><b style="color:var(--sage)">${money(a.balance_earned)}</b></td><td class="small muted">${money(a.total_paid)}</td><td><div style="display:flex;gap:4px;flex-wrap:wrap"><a class="btn btn-sm btn-primary" href="/r/${esc(a.code)}" target="_blank">Storefront ↗</a><button class="btn btn-sm btn-outline" onclick="App.copy('${esc(a.link)}')">Copy Link</button><button class="btn btn-sm btn-success" onclick="App.payoutAff(${a.id},${a.balance_earned})">Pay Out</button></div></td></tr>`).join('')}
      </tbody></table></div>
      <div class="card"><h3 style="margin:0 0 10px;font-size:14.5px">Commission Ledger (triggered when reseller orders are Delivered)</h3>
        <div class="table-wrap"><table class="table"><thead><tr><th>Order</th><th>Reseller</th><th>Order Total</th><th>Commission</th><th>Status</th></tr></thead><tbody>
          ${d.conversions.map(c => `<tr><td class="mono small">${esc(c.order_number)}</td><td>${esc(c.affiliate_name)}</td><td>${money(c.order_total)}</td><td><b>${money(c.commission)}</b></td><td><span class="badge ${c.status === 'paid' ? 'badge-green' : 'badge-blue'}">${c.status}</span></td></tr>`).join('') || '<tr><td colspan="5" class="small muted">No commission conversions yet. Deliver an order with an affiliate code to trigger.</td></tr>'}
        </tbody></table></div>
      </div>`;
  }
};
App.addAffiliate = async function () {
  try {
    await App.api('/api/affiliates', { method: 'POST', body: { name: document.getElementById('af-name').value, phone: document.getElementById('af-phone').value, code: document.getElementById('af-code').value, commission_rate: Number(document.getElementById('af-rate').value) } });
    App.toast('Reseller added'); TABS.affiliates.render(document.getElementById('view'));
  } catch (e) { App.toast(e.message); }
};
App.payoutAff = async function (id, maxBal) {
  if (maxBal <= 0) return App.toast('No pending commission balance to pay out');
  if (!confirm(`Confirm payout of Rs ${maxBal.toLocaleString()} to this reseller?`)) return;
  await App.api(`/api/affiliates/${id}/payout`, { method: 'POST', body: { amount: maxBal } });
  App.toast('Payout recorded'); TABS.affiliates.render(document.getElementById('view'));
};

// ==================== STOREFRONT & THEME ====================
TABS.storefront = {
  title: 'Storefront & Theme',
  async render(view) {
    const s = (await App.api('/api/shop/current')).shop;
    const prods = (await App.api('/api/products')).products;
    const tplData = await App.api('/api/templates').catch(() => ({ templates: [] }));
    const activeTpl = tplData.templates.find(t => t.id === (s.theme_id || s.template_id)) || tplData.templates[0];
    App.productsCache = prods;
    const sections = s.sections || {};
    const secList = [['hero', 'Hero Banner'], ['trustBadges', 'Trust Badges Row'], ['about', 'About Store Section'], ['testimonials', 'Customer Reviews Section']];
    view.innerHTML = `
      <div class="dash-head">
        <div><h1>Storefront, Themes & One-Tap Links</h1><p class="small muted" style="margin:4px 0 0">Customize brand colors, sections & generate direct cart checkout links — <a href="/s/${esc(s.slug)}" target="_blank">Open Live Store ↗</a></p></div>
        <a class="btn btn-primary" href="/s/${esc(s.slug)}" target="_blank">Preview Storefront ↗</a>
      </div>
      <div class="notice" style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:16px">
        <div><div class="eyebrow">ACTIVE THEME</div><b style="font-family:var(--font-display);font-size:18px">${esc(activeTpl ? activeTpl.name : 'Lotus Editorial')}</b><div class="small muted">${esc(activeTpl ? activeTpl.tagline : '')} · ${tplData.templates.length} designs available in the Theme Store</div></div>
        <a class="btn btn-sm btn-primary" href="/templates">Browse Theme Store →</a>
      </div>
      <div class="grid-2" style="align-items:start">
        <div class="card form-stack">
          <h3 style="margin:0;font-size:15px">Visual Theme & Branding</h3>
          <div><label class="label">Preset Themes</label><div style="display:flex;gap:8px;flex-wrap:wrap">
            ${[['Lotus Editorial', '#C94F7C', '#1D1C19', 'lotus'], ['Marigold Bazaar', '#C28A2E', '#7A2E2E', 'marigold'], ['Verdant Market', '#3B6B52', '#1D1C19', 'verdant'], ['Paper & Ink', '#1D1C19', '#5A5E4E', 'paper']].map(([n, c1, c2, tid]) => `<button class="btn btn-sm btn-outline" onclick="document.getElementById('th-c1').value='${c1}';document.getElementById('th-c2').value='${c2}';document.getElementById('th-id').value='${tid}';document.getElementById('th-prev').style.background='${c1}'">${n}</button>`).join('')}
          </div></div>
          <div id="th-prev" style="height:64px;border:1px solid var(--rule);border-radius:4px;background:${esc(s.primary_color)}"></div>
          <div class="form-row-2"><div><label class="label">Primary Brand Color</label><input type="color" id="th-c1" class="input" style="height:42px;padding:4px" value="${esc(s.primary_color)}"></div><div><label class="label">Secondary Color</label><input type="color" id="th-c2" class="input" style="height:42px;padding:4px" value="${esc(s.secondary_color)}"></div></div>
          <input type="hidden" id="th-id" value="${esc(s.theme_id)}">
          <div><label class="label">Font Family</label><select id="th-font" class="select">${[['Geist', 'Studio Default'], ['Fraunces', 'Fraunces (Editorial Serif)'], ['Georgia', 'Georgia (Serif)'], ['DM Sans', 'DM Sans (Clean Sans)']].map(([v, l]) => `<option value="${v}" ${s.font_family === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
          <div><label class="label">Tagline (Hero Headline)</label><input id="th-tag" class="input" value="${esc(s.tagline)}"></div>
          <div><label class="label">Description</label><textarea id="th-desc" class="input" rows="2">${esc(s.description)}</textarea></div>
          <div><label class="label">Announcement Bar (top of store)</label><input id="th-ann" class="input" value="${esc(s.announcement)}"></div>
          <div><label class="label">Banner Image URL (optional)</label><input id="th-ban" class="input" value="${esc(s.banner_url)}"></div>
          <h4 style="margin:6px 0 0">Page Sections</h4>
          ${secList.map(([k, label]) => `<label style="display:flex;gap:8px;align-items:center;font-size:13.5px"><input type="checkbox" class="sec-chk" data-key="${k}" ${sections[k] !== false ? 'checked' : ''}> ${label}</label>`).join('')}
          <button class="btn btn-primary btn-lg" onclick="App.saveTheme()">Save & Publish Theme</button>
        </div>

        <div class="card">
          <h3 style="margin:0 0 8px;font-size:15px">↗ One-Tap Checkout Link Builder</h3>
          <p class="small muted" style="margin-top:0">Create a pre-loaded cart link — share on WhatsApp, Messenger, TikTok bio or Instagram story. Customer just enters phone & pays.</p>
          <div class="form-stack">
            <div><label class="label">Select Product</label><select id="otl-prod" class="select">${prods.filter(p => p.status === 'active').map(p => `<option value="${p.id}">${esc(p.title)} (Rs ${p.price})</option>`).join('')}</select></div>
            <div class="form-row-2"><div><label class="label">Quantity</label><input id="otl-qty" type="number" value="1" class="input"></div><div><label class="label">Customer Phone (optional)</label><input id="otl-phone" class="input" placeholder="98..."></div></div>
            <button class="btn btn-primary" onclick="App.makeCheckoutLink()">Generate Checkout Link</button>
            <div id="otl-out"></div>
          </div>
          <hr style="border:0;border-top:1px solid var(--surface-2);margin:22px 0">
          <h3 style="margin:0 0 8px;font-size:15px">Logo & Manual QR Upload</h3>
          <div class="form-stack">
            <div><label class="label">Store Logo URL</label><input id="th-logo" class="input" value="${esc(s.logo_url)}" placeholder="/uploads/... or image URL"></div>
            <button class="btn btn-sm btn-outline" onclick="App.saveLogoOnly()">Save Logo</button>
          </div>
        </div>
      </div>`;
  }
};

App.saveTheme = async function () {
  const sections = {};
  document.querySelectorAll('.sec-chk').forEach(c => sections[c.dataset.key] = c.checked);
  await App.api('/api/shop/current', { method: 'PUT', body: { primary_color: document.getElementById('th-c1').value, secondary_color: document.getElementById('th-c2').value, theme_id: document.getElementById('th-id').value, font_family: document.getElementById('th-font').value, tagline: document.getElementById('th-tag').value, description: document.getElementById('th-desc').value, announcement: document.getElementById('th-ann').value, banner_url: document.getElementById('th-ban').value, sections } });
  App.toast('Theme published to your storefront!');
};
App.saveLogoOnly = async function () { await App.api('/api/shop/current', { method: 'PUT', body: { logo_url: document.getElementById('th-logo').value } }); App.toast('Logo updated'); };
App.makeCheckoutLink = async function () {
  try {
    const d = await App.api('/api/holds/create', { method: 'POST', body: { items: [{ productId: Number(document.getElementById('otl-prod').value), qty: Number(document.getElementById('otl-qty').value || 1) }], customerPhone: document.getElementById('otl-phone').value } });
    document.getElementById('otl-out').innerHTML = `<div class="notice notice-ok small" style="word-break:break-all">${esc(d.url)}</div><div style="display:flex;gap:8px"><button class="btn btn-sm btn-primary" onclick="App.copy('${esc(d.url)}')">Copy Link</button><a class="btn btn-sm btn-outline" href="${esc(d.url)}" target="_blank">Test Link ↗</a></div>`;
  } catch (e) { App.toast(e.message); }
};

// ==================== DEVELOPER: DOMAINS, API KEYS, WEBHOOKS ====================
TABS.developer = {
  title: 'Domains, API & Webhooks',
  async render(view, sub = App.devSub || 'domains') {
    App.devSub = sub;
    view.innerHTML = `<div class="tabs">
      ${[['domains', 'DOMAIN Custom Domains'], ['keys', '◇ API Keys & Headless REST'], ['webhooks', '↗ Webhooks']].map(([k, l]) => `<button class="tab-btn ${sub === k ? 'active' : ''}" onclick="TABS.developer.render(document.getElementById('view'),'${k}')">${l}</button>`).join('')}
    </div><div id="dev-body" class="card">Loading…</div>`;
    const body = document.getElementById('dev-body');
    if (sub === 'domains') {
      const d = await App.api('/api/domains');
      body.innerHTML = `<h3 style="margin:0 0 10px">Custom Domain Mapping</h3>
        <p class="small muted">Connect your own domain — point its CNAME to <code>shops.shreem.shop</code> (or locally test via hosts file <code>127.0.0.1 yourdomain.com</code>; server resolves hostnames to stores!).</p>
        <div style="display:flex;gap:8px;margin:12px 0"><input id="dm-name" class="input" placeholder="e.g. myshop.com.np"><button class="btn btn-primary" onclick="App.addDomain()">Connect Domain</button></div>
        <div class="table-wrap"><table class="table"><thead><tr><th>Domain</th><th>Status</th><th>Verification Record</th><th>Actions</th></tr></thead><tbody>
          ${d.domains.map(dm => `<tr><td><b>${esc(dm.domain)}</b></td><td><span class="badge ${dm.verified ? 'badge-green' : 'badge-amber'}">${esc(dm.status)}</span></td><td class="small mono">CNAME → shops.shreem.shop<br>${esc(dm.verification_token)}</td><td><div style="display:flex;gap:5px"><button class="btn btn-sm btn-outline" onclick="App.verifyDomain(${dm.id})">Verify DNS</button><a class="btn btn-sm btn-outline" href="http://${esc(dm.domain)}:3000" target="_blank">Open ↗</a><button class="btn btn-sm btn-ghost" onclick="App.delDomain(${dm.id})">✕</button></div></td></tr>`).join('')}
        </tbody></table></div>`;
    } else if (sub === 'keys') {
      const d = await App.api('/api/api-keys');
      body.innerHTML = `<h3 style="margin:0 0 8px">Headless API Keys</h3>
        <p class="small muted">Use Bearer tokens against <code>/api/v1/products</code>, <code>/api/v1/orders</code>, <code>/api/v1/customers</code> — headless commerce API!</p>
        <div class="form-row-2" style="margin-bottom:12px"><input id="ak-name" class="input" placeholder="Key name e.g. Warehouse ERP"><select id="ak-scope" class="select"><option value="read">Read only</option><option value="readwrite">Read & Write</option></select></div>
        <button class="btn btn-primary" onclick="App.createApiKey()">Generate New API Key</button>
        <div id="ak-new-box" style="margin-top:12px"></div>
        <div class="table-wrap" style="margin-top:16px"><table class="table"><thead><tr><th>Name</th><th>Prefix</th><th>Scopes</th><th>Last Used</th><th>Status</th></tr></thead><tbody>
          ${d.keys.map(k => `<tr><td>${esc(k.name)}</td><td class="mono small">${esc(k.prefix)}</td><td>${esc(k.scopes)}</td><td class="small muted">${k.last_used_at ? fmtDT(k.last_used_at) : 'Never'}</td><td>${k.revoked ? '<span class="badge badge-red">Revoked</span>' : `<button class="btn btn-sm btn-outline" onclick="App.revokeApiKey(${k.id})">Revoke</button>`}</td></tr>`).join('')}
        </tbody></table></div>`;
    } else {
      const d = await App.api('/api/webhooks');
      body.innerHTML = `<h3 style="margin:0 0 8px">Outgoing HMAC-Signed Webhooks</h3>
        <p class="small muted">Fires on <code>order.created</code>, <code>order.updated</code>, <code>payment.succeeded</code>. Signature header: <code>X-Shop-Signature: sha256=...</code>. Test locally using our built-in echo receiver: <code class="mono">${location.origin}/api/dev/webhook-echo</code></p>
        <div style="display:flex;gap:8px;margin:12px 0"><input id="wh-url" class="input" value="${location.origin}/api/dev/webhook-echo"><input id="wh-events" class="input" style="max-width:270px" value="order.created,order.updated"><button class="btn btn-primary" onclick="App.addWebhook()">Add Webhook</button></div>
        <div class="table-wrap" style="margin-bottom:16px"><table class="table"><thead><tr><th>Endpoint</th><th>Events</th><th>Actions</th></tr></thead><tbody>
          ${d.webhooks.map(w => `<tr><td class="mono small">${esc(w.url)}</td><td class="small">${esc(w.events)}</td><td><button class="btn btn-sm btn-primary" onclick="App.testWebhook(${w.id})">Send Test Ping</button> <button class="btn btn-sm btn-ghost" onclick="App.delWebhook(${w.id})">Delete</button></td></tr>`).join('')}
        </tbody></table></div>
        <h4 style="margin:0 0 8px">Delivery Logs</h4>
        <div class="table-wrap"><table class="table"><thead><tr><th>Event</th><th>Result</th><th>Duration</th><th>Time</th></tr></thead><tbody>
          ${d.logs.map(l => `<tr><td class="mono small">${esc(l.event)}</td><td>${l.ok ? `<span class="badge badge-green">HTTP ${l.status_code}</span>` : `<span class="badge badge-red">${esc(l.error || 'HTTP ' + l.status_code)}</span>`}</td><td class="small">${l.duration_ms}ms</td><td class="small muted">${fmtDT(l.created_at)}</td></tr>`).join('') || '<tr><td colspan="4" class="small muted">No webhook deliveries yet.</td></tr>'}
        </tbody></table></div>`;
    }
  }
};

App.addDomain = async function () { try { await App.api('/api/domains', { method: 'POST', body: { domain: document.getElementById('dm-name').value } }); TABS.developer.render(document.getElementById('view'), 'domains'); } catch (e) { App.toast(e.message); } };
App.verifyDomain = async function (id) { const d = await App.api(`/api/domains/${id}/verify`, { method: 'POST', body: { sandbox: true } }); App.toast('Domain active (' + d.domain.status + ')'); TABS.developer.render(document.getElementById('view'), 'domains'); };
App.delDomain = async function (id) { await App.api('/api/domains/' + id, { method: 'DELETE' }); TABS.developer.render(document.getElementById('view'), 'domains'); };
App.createApiKey = async function () {
  const d = await App.api('/api/api-keys', { method: 'POST', body: { name: document.getElementById('ak-name').value, scopes: document.getElementById('ak-scope').value } });
  document.getElementById('ak-new-box').innerHTML = `<div class="notice notice-ok small"><b>${d.warning}</b><div class="mono" style="margin-top:6px;word-break:break-all;font-size:13px">${esc(d.apiKey)}</div><button class="btn btn-sm btn-primary" style="margin-top:8px" onclick="App.testApiKey('${esc(d.apiKey)}')">Test GET /api/v1/products with this key</button></div><pre id="api-test-out" style="background:var(--ink);color:#a5f3fc;padding:12px;border-radius:4px;font-size:11px;overflow-x:auto"></pre>`;
};
App.testApiKey = async function (key) {
  const r = await fetch('/api/v1/products', { headers: { Authorization: 'Bearer ' + key } });
  const j = await r.json();
  document.getElementById('api-test-out').textContent = `HTTP ${r.status}\n` + JSON.stringify(j, null, 2).slice(0, 1200);
};
App.revokeApiKey = async function (id) { await App.api('/api/api-keys/' + id, { method: 'DELETE' }); TABS.developer.render(document.getElementById('view'), 'keys'); };
App.addWebhook = async function () { try { await App.api('/api/webhooks', { method: 'POST', body: { url: document.getElementById('wh-url').value, events: document.getElementById('wh-events').value } }); App.toast('Webhook added'); TABS.developer.render(document.getElementById('view'), 'webhooks'); } catch (e) { App.toast(e.message); } };
App.delWebhook = async function (id) { await App.api('/api/webhooks/' + id, { method: 'DELETE' }); TABS.developer.render(document.getElementById('view'), 'webhooks'); };
App.testWebhook = async function (id) {
  const d = await App.api(`/api/webhooks/${id}/test`, { method: 'POST' });
  App.toast(d.result.ok ? `Webhook delivered! HTTP ${d.result.status_code}` : 'Delivery failed: ' + d.result.error);
  setTimeout(() => TABS.developer.render(document.getElementById('view'), 'webhooks'), 400);
};

// ==================== BILLING, PLANS, STAFF, OUTBOX ====================
TABS.billing = {
  title: 'Plans & Staff',
  async render(view) {
    const d = await App.api('/api/plans');
    let staff = [];
    try { staff = (await App.api('/api/staff')).staff; } catch {}
    view.innerHTML = `
      <div class="dash-head"><div><h1>Plans, Staff & Roles</h1><p class="small muted" style="margin:4px 0 0">0% commission on every plan. Cancel anytime — never charged automatically behind your back.</p></div></div>
      <div class="grid-4" style="margin-bottom:24px">
        ${d.plans.map(p => `<div class="card" style="border-color:${App.shop.plan === p.id ? 'var(--accent)' : 'var(--rule)'};border-width:${App.shop.plan === p.id ? '2px' : '1px'}">
          <b style="font-size:17px">${esc(p.name)}</b> ${App.shop.plan === p.id ? '<span class="badge badge-blue">CURRENT</span>' : ''}
          <div style="font-size:28px;font-weight:800;margin:10px 0">Rs ${p.monthly.toLocaleString()}<small class="muted" style="font-size:12px;font-weight:400">/mo</small></div>
          <ul class="small muted" style="padding-left:18px;min-height:110px">${p.perks.map(x => `<li>${esc(x)}</li>`).join('')}</ul>
          <button class="btn ${App.shop.plan === p.id ? 'btn-outline' : 'btn-primary'}" style="width:100%" onclick="App.subscribePlan('${p.id}')">${App.shop.plan === p.id ? 'Active (Renew)' : 'Upgrade to ' + esc(p.name)}</button>
        </div>`).join('')}
      </div>

      <div class="grid-2" style="align-items:start">
        <div class="card">
          <h3 style="margin:0 0 10px;font-size:15px">Staff & Role Permissions</h3>
          <div class="form-row-2" style="margin-bottom:8px"><input id="st-email" class="input" placeholder="Staff email"><input id="st-name" class="input" placeholder="Full name"></div>
          <div style="display:flex;gap:8px"><select id="st-role" class="select" style="max-width:170px"><option value="manager">Manager</option><option value="admin">Admin</option><option value="warehouse">Warehouse</option><option value="viewer">Viewer</option></select><button class="btn btn-primary" onclick="App.inviteStaff()">Add Staff</button></div>
          <div class="small muted" style="margin-top:8px">Existing user emails join immediately; new emails get a temporary password shown once here.</div>
          <div id="st-temp-out" style="margin-top:8px"></div>
          <div class="table-wrap" style="margin-top:12px"><table class="table"><thead><tr><th>Name</th><th>Email</th><th>Role</th><th></th></tr></thead><tbody>
            ${staff.map(s => `<tr><td>${esc(s.name)}</td><td class="small">${esc(s.email)}</td><td><span class="badge badge-blue">${esc(s.role)}</span></td><td>${s.role !== 'owner' ? `<button class="btn btn-sm btn-ghost" onclick="App.removeStaff(${s.member_id})">Remove</button>` : ''}</td></tr>`).join('')}
          </tbody></table></div>
        </div>
        <div class="card">
          <div style="display:flex;justify-content:space-between;align-items:center"><h3 style="margin:0;font-size:15px">▤ Sandbox Email Outbox</h3><button class="btn btn-sm btn-outline" onclick="App.loadOutbox()">Refresh</button></div>
          <p class="small muted" style="margin:6px 0 10px">OTP login codes, social replies & system emails generated without SMTP are logged here.</p>
          <div id="outbox-list" style="max-height:320px;overflow-y:auto"></div>
        </div>
      </div>`;
    App.loadOutbox();
  }
};
App.subscribePlan = async function (plan) { await App.api('/api/plans/subscribe', { method: 'POST', body: { plan, period: 'monthly' } }); await App.loadShopHeader(); App.toast('Plan updated to ' + plan); TABS.billing.render(document.getElementById('view')); };
App.inviteStaff = async function () {
  try {
    const d = await App.api('/api/staff', { method: 'POST', body: { email: document.getElementById('st-email').value, name: document.getElementById('st-name').value, role: document.getElementById('st-role').value } });
    document.getElementById('st-temp-out').innerHTML = d.tempPassword ? `<div class="notice notice-warn small">Account created for <b>${esc(d.staffEmail)}</b> — temporary password: <b class="mono">${d.tempPassword}</b> (share once, ask to change)</div>` : `<div class="notice notice-ok small">Updated role for ${esc(d.staffEmail)}</div>`;
    TABS.billing.render(document.getElementById('view'));
    document.getElementById('st-temp-out').innerHTML = `<div class="notice notice-warn small">Staff invited! Check temp credentials above if new account.</div>`;
  } catch (e) { App.toast(e.message); }
};
App.removeStaff = async function (memberId) { await App.api('/api/staff/' + memberId, { method: 'DELETE' }); TABS.billing.render(document.getElementById('view')); };
App.loadOutbox = async function () {
  const d = await (await fetch('/api/auth/outbox')).json();
  const el = document.getElementById('outbox-list');
  if (el) el.innerHTML = (d.emails || []).map(e => `<div style="padding:8px 0;border-bottom:1px solid var(--surface-2);font-size:12px"><div style="font-weight:700">${esc(e.subject)}</div><div class="muted">To: ${esc(e.to_email)} • ${esc(e.kind)}</div><div style="margin-top:2px;white-space:pre-wrap">${esc(e.body).slice(0, 160)}</div></div>`).join('') || '<p class="small muted">Outbox is empty.</p>';
};

// ==================== SETTINGS ====================
TABS.settings = {
  title: 'Shop Settings',
  async render(view) {
    const s = (await App.api('/api/shop/current')).shop;
    view.innerHTML = `
      <div class="dash-head"><div><h1>Shop Settings</h1><p class="small muted" style="margin:4px 0 0">Business details, VAT/PAN, manual QR & payment mode</p></div></div>
      <div class="grid-2" style="align-items:start">
        <div class="card form-stack">
          <h3 style="margin:0;font-size:15px">Business Profile</h3>
          <div class="form-row-2"><div><label class="label">Store Name</label><input id="se-name" class="input" value="${esc(s.name)}"></div><div><label class="label">Store URL Slug</label><input class="input" value="${esc(s.slug)}" disabled></div></div>
          <div class="form-row-2"><div><label class="label">Phone</label><input id="se-phone" class="input" value="${esc(s.phone)}"></div><div><label class="label">Email</label><input id="se-email" class="input" value="${esc(s.contact_email)}"></div></div>
          <div><label class="label">Address</label><input id="se-addr" class="input" value="${esc(s.address)}"></div>
          <div class="form-row-2"><div><label class="label">District</label><select id="se-dist" class="select">${App.districts.map(d => `<option ${s.district === d.name ? 'selected' : ''}>${d.name}</option>`).join('')}</select></div><div><label class="label">Default Store Language</label><select id="se-lang" class="select"><option value="en" ${s.default_lang === 'en' ? 'selected' : ''}>English</option><option value="np" ${s.default_lang === 'np' ? 'selected' : ''}>नेपाली (Nepali)</option></select></div></div>
          <button class="btn btn-primary" onclick="App.saveSettingsProfile()">Save Profile</button>
        </div>

        <div class="card form-stack">
          <h3 style="margin:0;font-size:15px">Tax, Payment & Gateways</h3>
          <div class="form-row-2"><div><label class="label">Business PAN Number</label><input id="se-pan" class="input" value="${esc(s.pan_number)}" placeholder="e.g. 609123456"></div><div><label class="label">VAT Rate (%)</label><input id="se-vrate" type="number" class="input" value="${s.vat_rate}"></div></div>
          <label style="display:flex;gap:8px;align-items:center;font-size:13.5px"><input type="checkbox" id="se-vat" ${s.vat_enabled ? 'checked' : ''}> Charge VAT on online checkout & invoices</label>
          <div class="form-row-2"><div><label class="label">Free Delivery Above (Rs)</label><input id="se-freeship" type="number" class="input" value="${s.free_shipping_threshold}"></div><div><label class="label">Payment Gateway Mode</label><select id="se-pmode" class="select"><option value="sandbox" ${s.payment_mode === 'sandbox' ? 'selected' : ''}>Sandbox (Built-in simulator + HMAC)</option><option value="live" ${s.payment_mode === 'live' ? 'selected' : ''}>Live (Use .env merchant keys)</option></select></div></div>
          <div><label class="label">Manual QR / FonePay QR Image URL</label><input id="se-qr" class="input" value="${esc(s.manual_qr_url)}" placeholder="Upload your wallet QR image URL"><input type="file" accept="image/*" onchange="App.uploadManualQr(this)" style="margin-top:6px"></div>
          <div><label class="label">QR Merchant Name</label><input id="se-qrname" class="input" value="${esc(s.manual_qr_name)}" placeholder="Name on your QR code"></div>
          <button class="btn btn-primary" onclick="App.saveSettingsTax()">Save Tax & Payment Settings</button>
        </div>
      </div>`;
  }
};
App.saveSettingsProfile = async function () {
  await App.api('/api/shop/current', { method: 'PUT', body: { name: document.getElementById('se-name').value, phone: document.getElementById('se-phone').value, contact_email: document.getElementById('se-email').value, address: document.getElementById('se-addr').value, district: document.getElementById('se-dist').value, default_lang: document.getElementById('se-lang').value } });
  await App.loadShopHeader(); App.toast('Shop profile saved');
};
App.saveSettingsTax = async function () {
  await App.api('/api/shop/current', { method: 'PUT', body: { pan_number: document.getElementById('se-pan').value, vat_rate: Number(document.getElementById('se-vrate').value), vat_enabled: document.getElementById('se-vat').checked, free_shipping_threshold: Number(document.getElementById('se-freeship').value), payment_mode: document.getElementById('se-pmode').value, manual_qr_url: document.getElementById('se-qr').value, manual_qr_name: document.getElementById('se-qrname').value } });
  await App.loadShopHeader(); App.toast('Tax & payment settings saved');
};
App.uploadManualQr = async function (input) {
  const f = input.files[0]; if (!f) return;
  const b64 = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(f); });
  const d = await App.api('/api/upload', { method: 'POST', body: { filename: f.name, dataBase64: b64 } });
  document.getElementById('se-qr').value = d.url;
  App.toast('QR image uploaded — click Save to apply');
};

// ==================== CUSTOM THEME STUDIO ====================
TABS.themeStudio = {
  title: 'Custom Theme Studio',
  async render(view) {
    const d = await App.api('/api/themes/custom');
    const o = d.options;
    view.innerHTML = `
      <div class="dash-head">
        <div><h1>Custom Theme Studio</h1><p class="small muted" style="margin:4px 0 0">Develop your own storefront theme — upload a <b>.json</b> or <b>.html</b> package, or build one here with custom CSS &amp; HTML. Preview live, then apply in one click.</p></div>
        <button class="btn btn-sm btn-outline" onclick="App.tsDownloadStarter()">Download Starter .json</button>
      </div>
      <div class="grid-2" style="align-items:start">
        <div class="card form-stack">
          <h3 style="margin:0;font-size:15px">Upload a Theme File</h3>
          <p class="small muted" style="margin:0">Supported: <code>.zip</code> theme bundle (<code>shreem-theme.json</code> + <code>style.css</code> + <code>custom.html</code>), <code>shreem-theme.json</code>, or a standalone <code>.html</code> file with an optional <code>&lt;!-- SHREEM-THEME: {...} --&gt;</code> metadata comment.</p>
          <input type="file" id="ts-file" accept=".zip,.json,.html,.htm" class="input" onchange="App.tsUpload(this)">
          <div class="small muted">Need a starting point? <a href="/examples/shreem-theme-dummy.zip" download>Download dummy theme .zip</a> and edit it to make your own.</div>
          <div id="ts-upload-msg" class="small muted"></div>
          <hr style="border:0;border-top:1px solid var(--rule);margin:6px 0">
          <h3 style="margin:0;font-size:15px">Build From Scratch</h3>
          <div class="form-row-2"><div><label class="label">Theme Name</label><input id="ts-name" class="input" placeholder="My Shop Theme"></div><div><label class="label">Category</label><input id="ts-cat" class="input" value="Custom"></div></div>
          <div><label class="label">Tagline</label><input id="ts-tag" class="input" placeholder="Short editorial line"></div>
          <div><label class="label">Description</label><textarea id="ts-desc" class="input" rows="2"></textarea></div>
          <div class="form-row-2"><div><label class="label">Primary Colour</label><input id="ts-c1" type="color" class="input" style="height:42px;padding:4px" value="#C94F7C"></div><div><label class="label">Secondary Colour</label><input id="ts-c2" type="color" class="input" style="height:42px;padding:4px" value="#1D1C19"></div></div>
          <div class="form-row-2"><div><label class="label">Hero Layout</label><select id="ts-hero" class="select">${o.heroes.map(h => `<option value="${h}">${h}</option>`).join('')}</select></div><div><label class="label">Product Grid</label><select id="ts-grid" class="select">${o.grids.map(g => `<option value="${g}">${g}</option>`).join('')}</select></div></div>
          <div><label class="label">Font</label><select id="ts-font" class="select">${o.fonts.map(f => `<option value="${esc(f)}">${esc(f)}</option>`).join('')}</select></div>
          <div><label class="label">Custom CSS (scoped to your storefront)</label><textarea id="ts-css" class="input mono" rows="5" placeholder=".sf-header{letter-spacing:.06em} .sf-price{color:var(--brand)}"></textarea></div>
          <div><label class="label">Custom HTML Banner (above catalogue)</label><textarea id="ts-html" class="input mono" rows="3" placeholder="&lt;div class=&quot;notice&quot;&gt;Your custom promo block&lt;/div&gt;"></textarea></div>
          <button class="btn btn-primary btn-lg" onclick="App.tsSave()">Save Custom Theme</button>
        </div>
        <div class="card">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px"><h3 style="margin:0;font-size:15px">My Themes (${d.mine.length})</h3><a href="/templates" class="btn btn-sm btn-outline" target="_blank">Theme Store ↗</a></div>
          ${d.mine.length ? d.mine.map(t => `<div class="card" style="padding:14px;margin-bottom:10px;background:var(--surface-2)">
            <div style="display:flex;justify-content:space-between;gap:10px;align-items:flex-start">
              <div><span class="stamp">${t.status === 'public' ? 'PUBLISHED' : 'PRIVATE'} · ${esc(t.hero)} / ${esc(t.grid)}</span><h4 style="margin:6px 0 2px;font-family:var(--font-display);font-size:17px">${esc(t.name)}</h4><div class="small muted">${esc(t.tagline || t.description || '')}</div></div>
              <span style="width:20px;height:20px;background:${esc(t.colors.primary)};border:1px solid var(--rule);flex:none"></span>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:12px">
              <button class="btn btn-sm btn-primary" onclick="App.tsApply(${t.customThemeId})">${d.activeTemplateId === t.id ? 'Active ✓' : 'Apply'}</button>
              <a class="btn btn-sm btn-outline" href="/templates/custom/${esc(t.slug)}" target="_blank">Preview ↗</a>
              <button class="btn btn-sm btn-outline" onclick="App.tsPublish(${t.customThemeId},'${t.status === 'public' ? 'private' : 'public'}')">${t.status === 'public' ? 'Unpublish' : 'Publish to Store'}</button>
              <button class="btn btn-sm btn-outline" onclick="App.tsDelete(${t.customThemeId})">Delete</button>
            </div>
          </div>`).join('') : `<div class="notice small">No custom themes yet. Upload a .json/.html package or build one on the left. Once published, it also appears in the public <a href="/templates" target="_blank">Theme Store</a>.</div>`}
        </div>
      </div>`;
  }
};

App.tsSave = async function () {
  try {
    await App.api('/api/themes/custom', { method: 'POST', body: {
      name: document.getElementById('ts-name').value,
      category: document.getElementById('ts-cat').value,
      tagline: document.getElementById('ts-tag').value,
      description: document.getElementById('ts-desc').value,
      colors: { primary: document.getElementById('ts-c1').value, secondary: document.getElementById('ts-c2').value },
      hero: document.getElementById('ts-hero').value,
      grid: document.getElementById('ts-grid').value,
      font: document.getElementById('ts-font').value,
      customCss: document.getElementById('ts-css').value,
      customHtml: document.getElementById('ts-html').value
    }});
    App.toast('Custom theme saved! Preview or apply it on the right.');
    TABS.themeStudio.render(document.getElementById('view'));
  } catch (e) { App.toast(e.message); }
};

App.tsUpload = async function (input) {
  const f = input.files[0]; if (!f) return;
  const b64 = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(f); });
  const msg = document.getElementById('ts-upload-msg');
  msg.textContent = 'Uploading & validating…';
  try {
    const d = await App.api('/api/themes/custom', { method: 'POST', body: { filename: f.name, contentBase64: b64 } });
    msg.textContent = 'Uploaded "' + d.theme.name + '" — preview or apply it on the right.';
    App.toast('Theme uploaded: ' + d.theme.name);
    TABS.themeStudio.render(document.getElementById('view'));
  } catch (e) { msg.textContent = e.message; App.toast(e.message); }
};

App.tsApply = async function (id) {
  try { await App.api('/api/themes/custom/' + id + '/apply', { method: 'POST', body: {} }); App.toast('Custom theme applied to your storefront!'); TABS.themeStudio.render(document.getElementById('view')); App.loadShopHeader(); }
  catch (e) { App.toast(e.message); }
};
App.tsPublish = async function (id, status) {
  try { await App.api('/api/themes/custom/' + id + '/publish', { method: 'POST', body: { status } }); App.toast(status === 'public' ? 'Published to Theme Store' : 'Set back to private'); TABS.themeStudio.render(document.getElementById('view')); }
  catch (e) { App.toast(e.message); }
};
App.tsDelete = async function (id) {
  if (!confirm('Delete this custom theme?')) return;
  try { await App.api('/api/themes/custom/' + id, { method: 'DELETE' }); App.toast('Theme deleted'); TABS.themeStudio.render(document.getElementById('view')); }
  catch (e) { App.toast(e.message); }
};
App.tsDownloadStarter = function () {
  const starter = {
    name: 'My SHREEM Theme', category: 'Custom', tier: 'free', price: 0,
    tagline: 'Crafted for my own shop', description: 'A bespoke storefront theme.',
    bestFor: 'My products', colors: { primary: '#C94F7C', secondary: '#1D1C19', canvas: '#F6F3EC', surface: '#FFFDF8', ink: '#1C1B18', rule: '#DFD9CC' },
    font: 'Fraunces', hero: 'editorial', grid: 'standard',
    sections: { hero: true, trustBadges: true, about: true, testimonials: true },
    features: ['Custom CSS & HTML', 'One-click apply', 'Live preview'],
    customCss: '/* Your CSS overrides — use var(--brand), var(--canvas), var(--ink) */\n.sf-header{letter-spacing:.02em}',
    customHtml: '<div class="notice" style="margin:20px 0">Welcome to my shop — custom HTML block.</div>'
  };
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(starter, null, 2)], { type: 'application/json' }));
  a.download = 'shreem-theme.json'; a.click();
  URL.revokeObjectURL(a.href);
};

// Boot!
App.init();
