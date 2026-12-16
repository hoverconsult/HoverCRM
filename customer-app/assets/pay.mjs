// Customer payment page: #/pay/<token>. The token comes from Hover Consult (invoice link) and
// lives only in the URL fragment, so it is never sent to the web host. Balances shown here are
// computed by the server from verified payments only.
import { api } from './api.mjs';

export const moneyExact = p => new Intl.NumberFormat('en-GH', { style: 'currency', currency: 'GHS', minimumFractionDigits: 2 }).format(p / 100);
// "1,250.50" -> 125050 pesewas; rejects anything that is not a positive amount with at most 2 decimals.
export function ghsToPesewas(text) {
  const s = String(text ?? '').replace(/[,\s]/g, '').replace(/^GH[S¢₵]?/i, '');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const [w, f = ''] = s.split('.');
  const n = Number(w) * 100 + Number((f + '00').slice(0, 2));
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}
export const MAX_EVIDENCE = 5 * 1024 * 1024;
export function evidenceKind(bytes) {
  const b = bytes;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if ([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => b[i] === v)) return 'image/png';
  if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46 && b[4] === 0x2d) return 'application/pdf';
  return '';
}
const payApi = (op, payload) => api(op, payload, 'pay');
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join(''));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const CHANNEL = { PAYSTACK: 'Paystack (online)', BANK: 'Bank transfer', MOMO: 'Mobile Money' };
const STATUS = { UNPAID: 'Unpaid', PARTIALLY_PAID: 'Part paid', PAID: 'Paid in full', OVERPAID: 'Overpaid', REFUNDED: 'Refunded' };
const PAY_ERRORS = {
  UNAUTHORIZED: 'This payment link is not valid or has expired. Ask Hover Consult for a new link.',
  INVALID_INPUT: 'Some details look wrong. Check the amount, the reference, the date and the file (JPG, PNG or PDF, up to 5 MB).',
  CONFLICT: 'This invoice has no balance left to pay online. Contact us if you think this is wrong.',
  RETRYABLE: 'Too many attempts. Wait a few minutes and try again.',
  NOT_FOUND: 'We could not find that receipt.',
  NOT_CONFIGURED: 'Online payments are not switched on yet. Contact us on WhatsApp.',
};
const errText = e => PAY_ERRORS[e?.code] || 'We could not reach Hover Consult. Check your connection and try again.';

let state = { token: '', data: null };

export async function renderPay(root, token) {
  state = { token, data: null };
  root.innerHTML = '<p class="muted">Loading your invoice…</p>';
  try { state.data = await payApi('pay.view', { token }); } catch (e) { root.innerHTML = `<p class="err">${esc(errText(e))}</p>`; return; }
  draw(root);
}

function accountCard(a) {
  const rows = [['Bank', a.kind === 'BANK' ? a.provider : ''], ['Network', a.kind === 'MOMO' ? a.provider : ''], ['Account name', a.accountName],
    [a.kind === 'MOMO' ? 'MoMo number' : 'Account number', a.accountNumber], ['Branch', a.branch], ['Merchant ID', a.merchantId]].filter(r => r[1]);
  return `<li class="acct">${a.isDefault ? '<span class="badge pass">Preferred</span>' : ''}<dl>${rows.map(([k, v]) =>
    `<div><dt>${esc(k)}</dt><dd>${esc(v)} <button type="button" class="copy" data-copy="${esc(v)}" aria-label="Copy ${esc(k)}">Copy</button></dd></div>`).join('')}</dl>
    ${a.instructions ? `<p class="small">${esc(a.instructions)}</p>` : ''}</li>`;
}

function evidenceForm(kind, accounts, d) {
  if (!accounts.length) return `<p class="note">${kind === 'BANK' ? 'Bank' : 'Mobile Money'} payment details are being set up. Please pay online with Paystack, or <a href="https://wa.me/${esc(d.support.whatsapp)}">contact us on WhatsApp</a>.</p>`;
  const today = new Date().toISOString().slice(0, 10);
  return `<ul class="accts">${accounts.map(accountCard).join('')}</ul>
  <form class="form pay-evidence" data-kind="${kind}" novalidate>
    <h3>After you pay, send us the details</h3>
    <label>${kind === 'BANK' ? 'Account you paid into' : 'Number you paid to'}<select name="accountId" required>${accounts.map(a => `<option value="${esc(a.accountId)}">${esc(a.provider)} · ${esc(a.accountNumber)}</option>`).join('')}</select></label>
    <label>Amount paid (GHS)<input name="amount" inputmode="decimal" required value="${(Math.max(0, d.balancePesewas) / 100).toFixed(2)}"></label>
    <label>${kind === 'BANK' ? 'Bank transaction reference' : 'MoMo transaction ID'}<input name="txnRef" maxlength="100" required></label>
    <label>Date paid<input name="paidOn" type="date" max="${today}" value="${today}" required></label>
    <label>${kind === 'BANK' ? 'Depositor name' : 'Sender name'}<input name="senderName" maxlength="150" autocomplete="name" required></label>
    <label>${kind === 'BANK' ? 'Depositor phone (optional)' : 'Sender MoMo number'}<input name="senderPhone" type="tel" inputmode="tel" ${kind === 'MOMO' ? 'required' : ''}></label>
    <label>Proof of payment (photo or PDF of the slip or MoMo message)<input name="file" type="file" accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf" required><small>JPG, PNG or PDF, up to 5 MB.</small></label>
    <label>Remarks (optional)<textarea name="remarks" rows="2" maxlength="500"></textarea></label>
    <button class="btn" type="submit">Send payment details</button>
    <div class="result" aria-live="polite"></div>
  </form>`;
}

// Paystack payment page link with the amount pre-filled (Paystack "pre-filling a payment page": ?amount=, ?email=,
// in cedis). Only for the PAGE mode, when no Paystack API key is set in Apps Script.
export function paystackPageLink(pageUrl, pesewas, email) {
  let u; try { u = new URL(pageUrl); } catch { return ''; }
  if (u.protocol !== 'https:' || !/(^|\.)paystack\.(shop|com)$/.test(u.hostname)) return '';
  if (pesewas > 0) u.searchParams.set('amount', (pesewas / 100).toFixed(2).replace(/\.00$/, ''));
  if (email) u.searchParams.set('email', email);
  return u.toString();
}

function orderTable(d) {
  const items = Array.isArray(d.items) ? d.items.filter(i => i && i.qty > 0) : [];
  if (!items.length) return `<p class="pay-desc">${esc(d.description)}</p>`;
  return `<table class="boq pay-items"><thead><tr><th scope="col">Item</th><th scope="col">Qty</th><th scope="col" class="num">Amount</th></tr></thead><tbody>
    ${items.map(i => `<tr><td>${esc(i.item || i.sku)}</td><td>${esc(i.qty)}</td><td class="num">${Number.isFinite(i.amountPesewas) ? moneyExact(i.amountPesewas) : ''}</td></tr>`).join('')}
    </tbody></table>`;
}

// Deposit still owed on an invoice with payment terms (packages): offered as a second, smaller choice.
const depositDue = d => (d.depositPesewas && !d.depositMet ? Math.min(Math.max(0, d.depositPesewas - d.verifiedPesewas), d.balancePesewas) : 0);
function payButton(d) {
  const ps = d.methods.paystack, bal = Math.max(0, d.balancePesewas), label = `Pay ${moneyExact(bal)} with Paystack`, dep = depositDue(d);
  const depBtn = dep > 0 && dep < bal;
  if (!ps.available) return `<p class="note">Online payment is not available right now. <a href="https://wa.me/${esc(d.support.whatsapp)}" target="_blank" rel="noopener">WhatsApp us</a> and we will help you pay.</p>`;
  if (ps.mode === 'API') return `<form class="pay-online" novalidate>
      ${d.emailOnFile ? '' : '<label>Email for your receipt<input name="email" type="email" autocomplete="email" maxlength="254" required></label>'}
      <button class="btn pay big" type="submit" data-amount="${bal}">${label}</button>
      ${depBtn ? `<button class="btn ghost small full" type="submit" data-amount="${dep}">Pay only the deposit now (${moneyExact(dep)})</button>` : ''}
      <p class="small center">Card or Mobile Money · secured by Paystack</p><div class="result" aria-live="polite"></div></form>`;
  return `<div class="pay-online-page">
      <a class="btn pay big" data-paypage href="${esc(paystackPageLink(ps.pageUrl, bal))}" target="_blank" rel="noopener" data-copyref="${esc(d.invoiceNo)}">${label}</a>
      ${depBtn ? `<a class="btn ghost small full" href="${esc(paystackPageLink(ps.pageUrl, dep))}" target="_blank" rel="noopener" data-copyref="${esc(d.invoiceNo)}">Pay only the deposit now (${moneyExact(dep)})</a>` : ''}
      <p class="small center">Card or Mobile Money · secured by Paystack. If Paystack asks for a reference, use <b>${esc(d.invoiceNo)}</b> <button type="button" class="copy" data-copy="${esc(d.invoiceNo)}">Copy</button></p>
      <details class="pay-more"><summary>Already paid on Paystack? Confirm it here</summary>
      <form class="form pay-report" novalidate><label>Paystack reference (from your receipt email)<input name="reference" maxlength="100" required placeholder="e.g. T123456789012345"></label>
      <button class="btn" type="submit">Confirm my payment</button><div class="result" aria-live="polite"></div></form></details></div>`;
}

function otherWays(d) {
  const bank = d.methods.bank || [], momo = d.methods.momo || [];
  if (!bank.length && !momo.length) return `<p class="small center">Want to pay by bank transfer or Mobile Money? <a href="https://wa.me/${esc(d.support.whatsapp)}" target="_blank" rel="noopener">WhatsApp us</a>.</p>`;
  const tabs = [bank.length && ['BANK', 'Bank transfer', bank], momo.length && ['MOMO', 'Mobile Money', momo]].filter(Boolean);
  return `<details class="pay-more"><summary>Paid another way? Bank transfer or Mobile Money</summary>
    ${tabs.length > 1 ? `<div class="tabs" role="tablist" aria-label="Payment method">${tabs.map(([k, n], i) => `<button type="button" role="tab" data-ptab="${k}" aria-selected="${i === 0}">${n}</button>`).join('')}</div>` : ''}
    ${tabs.map(([k, , a], i) => `<div data-ppanel="${k}"${i ? ' hidden' : ''}>${evidenceForm(k, a, d)}</div>`).join('')}</details>`;
}

function draw(root) {
  const d = state.data;
  const open = d.balancePesewas > 0, paidSome = d.verifiedPesewas > 0;
  const pending = d.history.some(h => ['PENDING_VERIFICATION', 'UNDER_REVIEW'].includes(h.status));
  root.innerHTML = `
  <div class="pay-card checkout">
    <div class="pay-head"><div><small>${d.orderRef ? 'Order' : 'Invoice'}</small><b>${esc(d.orderRef || d.invoiceNo)}</b></div>${d.status !== 'UNPAID' ? `<span class="badge ${d.status === 'PAID' ? 'pass' : ''}">${esc(STATUS[d.status] || d.status)}</span>` : ''}</div>
    ${orderTable(d)}
    <dl class="pay-sum">
      ${paidSome ? `<div><dt>Order total</dt><dd>${moneyExact(d.totalPesewas)}</dd></div><div><dt>Paid</dt><dd>−${moneyExact(d.verifiedPesewas)}</dd></div>` : ''}
      ${depositDue(d) > 0 ? `<div><dt>Deposit needed before installation</dt><dd>${moneyExact(depositDue(d))}</dd></div>` : ''}
      <div class="due"><dt>${open ? (paidSome ? 'Left to pay' : 'Total to pay') : 'Total'}</dt><dd>${moneyExact(open ? d.balancePesewas : d.totalPesewas)}</dd></div>
    </dl>
    ${d.terms ? `<p class="small">${esc(d.terms)}</p>` : ''}
    ${open ? payButton(d) : '<p class="result ok">Paid in full. Thank you.</p>'}
    ${open && pending ? '<p class="small center">We have your payment details and are confirming them. This page updates once confirmed.</p>' : ''}
  </div>
  ${open ? otherWays(d) : ''}
  ${d.history.length ? `<h2>Payments</h2><ul class="pay-history">${d.history.map(h => `<li><div><b>${moneyExact(h.amountPesewas)}</b> · ${esc(CHANNEL[h.channel] || h.channel)}<small>${esc(new Date(h.submittedAt).toLocaleDateString('en-GH', { day: 'numeric', month: 'short', year: 'numeric' }))} · Ref ${esc(h.reference)}</small>${h.note ? `<small class="ask">We need more information: ${esc(h.note)}</small>` : ''}</div>
    <div><span class="badge ${h.status === 'VERIFIED' ? 'pass' : ['REJECTED', 'DUPLICATE', 'REVERSED'].includes(h.status) ? 'fail' : 'warn'}">${esc(h.statusText)}</span>
    ${h.receiptNo ? `<button type="button" class="btn ghost small" data-receipt="${esc(h.receiptNo)}">Receipt ${esc(h.receiptNo)}</button>` : ''}</div></li>`).join('')}</ul>` : ''}
  <p class="small center">Invoice ${esc(d.invoiceNo)} · Questions? <a href="https://wa.me/${esc(d.support.whatsapp)}" target="_blank" rel="noopener">WhatsApp us</a> or call <a href="tel:${esc(d.support.phone.replace(/\s/g, ''))}">${esc(d.support.phone)}</a>.</p>`;
  wire(root);
}

function result(form, html, ok) { const r = form.querySelector('.result'); r.className = 'result ' + (ok ? 'ok' : 'err'); r.innerHTML = html; }
const readFile = f => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(new Uint8Array(r.result)); r.onerror = rej; r.readAsArrayBuffer(f); });
const b64 = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };

function wire(root) {
  root.querySelectorAll('[data-ptab]').forEach(t => t.addEventListener('click', () => {
    root.querySelectorAll('[data-ptab]').forEach(x => x.setAttribute('aria-selected', String(x === t)));
    root.querySelectorAll('[data-ppanel]').forEach(p => { p.hidden = p.dataset.ppanel !== t.dataset.ptab; });
  }));
  root.querySelectorAll('[data-copy]').forEach(b => b.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = 'Copied'; } catch { b.textContent = 'Select and copy'; }
    setTimeout(() => { b.textContent = 'Copy'; }, 1800);
  }));
  root.querySelectorAll('[data-copyref]').forEach(a => a.addEventListener('click', () => { navigator.clipboard?.writeText(a.dataset.copyref).catch(() => {}); }));
  root.querySelectorAll('[data-receipt]').forEach(b => b.addEventListener('click', async () => {
    b.disabled = true;
    try {
      const r = await payApi('pay.receipt', { token: state.token, receiptNo: b.dataset.receipt });
      const blob = new Blob([Uint8Array.from(atob(r.base64), c => c.charCodeAt(0))], { type: 'application/pdf' });
      const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: r.receiptNo + '.pdf' }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } catch (e) { alertBox(b, errText(e)); } finally { b.disabled = false; }
  }));
  root.querySelectorAll('form.pay-evidence').forEach(form => {
    form.dataset.idem = uuid();
    form.addEventListener('submit', async e => {
      e.preventDefault(); const f = new FormData(form), btn = form.querySelector('button[type=submit]');
      const amount = ghsToPesewas(f.get('amount')), file = f.get('file');
      if (!amount) return result(form, 'Enter the amount you paid, for example 1500 or 1500.50.', false);
      if (!file || !file.size) return result(form, 'Attach a photo or PDF of your payment slip or MoMo message.', false);
      if (file.size > MAX_EVIDENCE) return result(form, 'That file is larger than 5 MB. Take a smaller photo or a screenshot.', false);
      btn.disabled = true; result(form, 'Sending…', true);
      try {
        const bytes = await readFile(file);
        if (!evidenceKind(bytes)) { btn.disabled = false; return result(form, 'Only JPG, PNG or PDF files can be sent.', false); }
        const r = await payApi('pay.submitEvidence', { token: state.token, channel: form.dataset.kind, accountId: f.get('accountId'), amountPesewas: amount, txnRef: f.get('txnRef'), paidOn: f.get('paidOn'),
          senderName: f.get('senderName'), senderPhone: f.get('senderPhone') || '', remarks: f.get('remarks') || '', idempotencyKey: form.dataset.idem, file: { base64: b64(bytes), name: file.name } });
        result(form, r.status === 'DUPLICATE' ? `We already have this payment (reference ${esc(r.duplicateOf || r.reference)}). No need to send it again.`
          : `Received. Your reference is <b>${esc(r.reference)}</b>. Our finance team will check it against our ${form.dataset.kind === 'BANK' ? 'bank statement' : 'MoMo records'}, then your balance and receipt update here.`, true);
        form.dataset.idem = uuid(); setTimeout(() => renderPay(root, state.token), 2500);
      } catch (err) { result(form, esc(errText(err)), false); } finally { btn.disabled = false; }
    });
  });
  const online = root.querySelector('form.pay-online');
  if (online) {
    const idem = {}; // one key per amount, so a repeat tap reuses the same Paystack checkout
    online.addEventListener('submit', async e => {
      e.preventDefault(); const f = new FormData(online), email = String(f.get('email') || '').trim();
      if (!state.data.emailOnFile && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return result(online, 'Enter your email. Paystack sends your receipt there.', false);
      const amount = Math.min(Number(e.submitter?.dataset.amount) || state.data.balancePesewas, state.data.balancePesewas);
      online.querySelectorAll('button').forEach(b => (b.disabled = true)); result(online, 'Opening Paystack…', true);
      try {
        const r = await payApi('pay.paystackStart', { token: state.token, amountPesewas: amount, email: email || undefined, idempotencyKey: (idem[amount] ||= uuid()) });
        if (r.mode === 'API' && /^https:\/\/checkout\.paystack\.com\//.test(r.authorizationUrl)) { sessionStorage.setItem('hc:payToken', state.token); location.href = r.authorizationUrl; return; }
        if (r.mode === 'PAGE' && r.pageUrl) { location.href = paystackPageLink(r.pageUrl, amount) || r.pageUrl; return; }
        result(online, 'Online checkout is not available right now. WhatsApp us and we will help you pay.', false); online.querySelectorAll('button').forEach(b => (b.disabled = false));
      } catch (err) { result(online, esc(errText(err)), false); online.querySelectorAll('button').forEach(b => (b.disabled = false)); }
    });
  }
  const report = root.querySelector('form.pay-report');
  if (report) report.addEventListener('submit', async e => {
    e.preventDefault(); const f = new FormData(report), amount = state.data.balancePesewas;
    report.querySelector('button').disabled = true;
    try {
      const r = await payApi('pay.paystackReport', { token: state.token, reference: String(f.get('reference')).trim(), amountPesewas: amount || undefined, idempotencyKey: uuid() });
      result(report, r.status === 'VERIFIED' ? 'Paystack confirmed your payment. Your balance and receipt are updated.' : r.status === 'DUPLICATE' ? 'This Paystack payment has already been recorded.'
        : `Thank you. Reference <b>${esc(r.reference)}</b>: ${esc(r.statusText)}. We will confirm it with Paystack.`, r.status !== 'DUPLICATE');
      setTimeout(() => renderPay(root, state.token), 2500);
    } catch (err) { result(report, esc(errText(err)), false); } finally { report.querySelector('button').disabled = false; }
  });
}
function alertBox(el, text) { const p = document.createElement('p'); p.className = 'err'; p.textContent = text; el.after(p); setTimeout(() => p.remove(), 6000); }

// Paystack sends the customer back to the site with ?reference=…; the token was kept in this tab only.
export async function handlePaystackReturn() {
  const q = new URLSearchParams(location.search), ref = q.get('reference') || q.get('trxref'), token = sessionStorage.getItem('hc:payToken');
  if (!ref || !token) return false;
  sessionStorage.removeItem('hc:payToken');
  history.replaceState(null, '', location.pathname + '#/pay/' + token);
  try { await payApi('pay.paystackReport', { token, reference: ref }); } catch {}
  return true;
}
