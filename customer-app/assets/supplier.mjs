// Supplier portal: supplier.html#<token>. The token comes from Hover Consult and stays in the URL
// fragment, so it is never sent to the web host. The server returns only this supplier's own items.
import { api } from './api.mjs';
import { CATEGORIES, CATEGORY_LABEL, STOCK, STOCK_LABEL, ghsToPesewas, pesewasToGhs, parseCsv, readXlsx, rowsToItems, stripMeta } from './supplier-lib.mjs';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (sel, root = document) => root.querySelector(sel);
const money = p => (p == null ? '—' : new Intl.NumberFormat('en-GH', { style: 'currency', currency: 'GHS', minimumFractionDigits: 2 }).format(p / 100));
const day = iso => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join(''));
const supApi = (op, payload) => api(op, Object.assign({ token: state.token }, payload), 'supplier');
const ERR = {
  UNAUTHORIZED: 'This supplier link is not valid, has expired or was replaced. Ask Hover Consult procurement for a new link.',
  INVALID_INPUT: 'Some details look wrong. Check prices (numbers only), dates (YYYY-MM-DD) and the quotation file (PDF, JPG or PNG, up to 5 MB).',
  CONFLICT: 'Nothing to confirm yet: your items are waiting for Hover Consult review, or you have not listed any. Add or update items below.',
  RETRYABLE: 'Too many attempts. Wait a few minutes and try again.',
  NOT_CONFIGURED: 'The supplier portal is not switched on yet. Contact Hover Consult procurement.',
};
const errText = e => ERR[e?.code] || 'We could not reach Hover Consult. Check your connection and try again.';
const STATE_TEXT = { CONFIRMED: 'Stock confirmed', STALE: 'Stock needs confirming', UNVERIFIED: 'Stock not verified', CURRENT: 'Price current', STALE_P: 'Price needs confirming', EXPIRED: 'Price expired', NONE: 'No price yet' };

const state = { token: '', data: null, newItems: [], bulk: null, busy: false };

function tokenFromHash() { const t = decodeURIComponent(location.hash.replace(/^#\/?/, '')); return /^[-_a-zA-Z0-9]{43}$/.test(t) ? t : ''; }

async function load() {
  const body = $('#s-body');
  state.token = tokenFromHash();
  if (!state.token) { $('#s-sub').textContent = ''; body.innerHTML = `<p class="err">${esc(ERR.UNAUTHORIZED)}</p>`; return; }
  try { state.data = await supApi('sup.view', {}); } catch (e) { $('#s-sub').textContent = ''; body.innerHTML = `<p class="err">${esc(errText(e))}</p>`; return; }
  draw();
}

const opt = (list, labels, cur, blank) => (blank ? `<option value="">${esc(blank)}</option>` : '') + list.map(v => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(labels[v] || v)}</option>`).join('');

function productCard(p) {
  const pending = state.data.submissions.find(s => s.productId === p.productId && s.status === 'PENDING');
  const priceBadge = p.priceState === 'STALE' ? 'STALE_P' : p.priceState;
  const dis = p.status === 'DISCONTINUED';
  return `<article class="s-prod" data-id="${esc(p.productId)}">
    <header><b>${esc(p.name)}</b><span class="meta">${esc([p.brand, p.model, p.supplierSku && 'Code ' + p.supplierSku].filter(Boolean).join(' · '))}</span>
      ${dis ? '<span class="badge state-NONE">Stopped selling</span>' : `<span class="badge state-${esc(p.stockState)}">${esc(STATE_TEXT[p.stockState])}</span><span class="badge state-${esc(p.priceState)}">${esc(STATE_TEXT[priceBadge])}</span>`}
      ${pending ? '<span class="badge state-PENDING">Update waiting for review</span>' : ''}</header>
    <div class="s-now"><span>Price on record: <b>${money(p.pricePesewas)}</b>${p.unit ? ' / ' + esc(p.unit) : ''}</span><span>Stock: <b>${esc(STOCK_LABEL[p.stockStatus] || '—')}${p.stockQty != null ? ' (' + esc(p.stockQty) + ')' : ''}</b></span>
      ${p.leadDays !== '' ? `<span>Lead time: <b>${esc(p.leadDays)} days</b></span>` : ''}${p.stockConfirmedAt ? `<span class="meta">Last confirmed ${esc(day(p.stockConfirmedAt))}</span>` : ''}</div>
    <details><summary>Change price or stock</summary><div class="s-grid">
      <label>New price (GH¢ per unit)<input name="price" inputmode="decimal" placeholder="${esc(pesewasToGhs(p.pricePesewas))}" autocomplete="off"></label>
      <label>Stock status<select name="stockStatus">${opt(STOCK, STOCK_LABEL, '', 'No change')}</select></label>
      <label>Quantity in stock<input name="stockQty" type="number" min="0" step="1" placeholder="${esc(p.stockQty ?? '')}"></label>
      <label>Lead time (days)<input name="leadDays" type="number" min="0" max="365" step="1" placeholder="${esc(p.leadDays)}"></label>
      <label>Restock date<input name="replenishOn" type="date"></label>
      <label>Price valid until<input name="priceValidUntil" type="date"></label>
      <label>Warranty (months)<input name="warrantyMonths" type="number" min="0" max="360" step="1" placeholder="${esc(p.warrantyMonths)}"></label>
      <label class="wide">Note for Hover Consult<input name="notes" maxlength="500"></label>
      <label class="check wide"><input type="checkbox" name="discontinue"> We no longer sell this item</label>
    </div></details></article>`;
}

function newItemForm() {
  const cat = state.data.hoverCatalogue;
  return `<form id="s-new" class="form" novalidate><div class="s-grid">
    <label class="wide">Item name *<input name="name" maxlength="150" required></label>
    <label>Category *<select name="category" required>${opt(CATEGORIES, CATEGORY_LABEL, '', 'Choose…')}</select></label>
    <label>Brand<input name="brand" maxlength="80"></label><label>Model<input name="model" maxlength="80"></label>
    <label>Your item code<input name="supplierSku" maxlength="60"></label>
    <label>Unit<input name="unit" value="Unit" maxlength="20"></label>
    <label>Price to Hover Consult (GH¢ per unit) *<input name="price" inputmode="decimal" required></label>
    <label>Minimum order qty<input name="moq" type="number" min="1" step="1"></label>
    <label>Stock status *<select name="stockStatus" required>${opt(STOCK, STOCK_LABEL, '', 'Choose…')}</select></label>
    <label>Quantity in stock<input name="stockQty" type="number" min="0" step="1"></label>
    <label>Lead time (days)<input name="leadDays" type="number" min="0" max="365" step="1"></label>
    <label>Warranty (months)<input name="warrantyMonths" type="number" min="0" max="360" step="1"></label>
    <label>Restock date<input name="replenishOn" type="date"></label>
    <label>Price valid until<input name="priceValidUntil" type="date"></label>
    ${cat.length ? `<label class="wide">Same product as this Hover item (optional)<select name="hoverSku"><option value="">Not sure / none</option>${cat.map(c => `<option value="${esc(c.sku)}">${esc(c.item)} (${esc(c.sku)})</option>`).join('')}</select></label>` : ''}
    <label class="wide">Key specs<input name="specs" maxlength="300" placeholder="e.g. 5kW, 48V, 2 MPPT, IP65"></label>
    <label class="wide">Note for Hover Consult<input name="notes" maxlength="500"></label>
  </div><p class="err" id="s-new-err" hidden></p><button class="btn ghost" type="submit">Add to my list</button></form>
  <ul class="s-new-list" id="s-new-list"></ul>`;
}

function draw() {
  const d = state.data;
  $('#s-title').textContent = d.supplier.name;
  $('#s-sub').textContent = `Supplier code ${d.supplier.code}. Private link, valid until ${day(d.linkExpiresAt)}. Please keep your prices and stock up to date; stock is treated as unconfirmed after ${d.staleDays} days.`;
  const active = d.products.filter(p => p.status === 'ACTIVE'), canConfirm = active.some(p => p.pricePesewas != null && p.stockStatus);
  const pend = d.submissions.filter(s => s.status === 'PENDING').length;
  $('#s-body').innerHTML = `
    <div class="s-banner ${d.needsConfirmation ? '' : 'ok'}">
      ${d.needsConfirmation ? '<h2>Please confirm your prices and stock</h2><p>If nothing has changed since your last update, press the button. Otherwise change the items below and send.</p>' : `<h2>${active.length ? 'Your list is up to date' : 'Welcome'}</h2><p>${active.length ? 'Thank you. Update anything that changes.' : 'Add the components you can supply below, one by one or with the Excel template.'}</p>`}
      <div class="row">${canConfirm ? '<button class="btn" type="button" id="s-same">Everything is still the same</button>' : ''}${pend ? `<span class="badge state-PENDING">${pend} update(s) waiting for Hover Consult review</span>` : ''}</div>
      <p class="result" id="s-same-msg" hidden></p>
    </div>
    <section class="s-card"><h2>Your components <span class="meta">${active.length} listed</span></h2>
      ${d.products.length ? d.products.map(productCard).join('') : '<p class="muted">No components yet. Add them below.</p>'}</section>
    <details class="s-card" ${d.products.length ? '' : 'open'}><summary>Add a component</summary>${newItemForm()}</details>
    <details class="s-card"><summary>List many items at once (Excel or CSV)</summary>
      <ol><li>Download the template: <a href="templates/Hover_Supplier_Price_Book_Template.xlsx" download>Excel price book (.xlsx, all Hover items listed)</a> or <a href="templates/Hover_Supplier_Price_List_Template.csv" download>CSV</a>.</li>
      <li>On the <b>Items</b> sheet, fill quantity, price and stock status for the items you supply. Leave the others blank. To update later, upload the same file again with new figures.</li>
      <li>Choose the filled file here, check the preview, then press <b>Send to Hover Consult</b>.</li></ol>
      <label for="s-file">Filled price list (.xlsx or .csv)</label><input id="s-file" type="file" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv">
      <div id="s-bulk"></div></details>
    <section class="s-card"><h2>Recent updates</h2>${historyTable(d.submissions)}</section>
    <div class="s-actions"><span class="count" id="s-count">No changes yet</span>
      <label class="small" style="margin:0">Quotation (optional, PDF/JPG/PNG)<input id="s-quote" type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"></label>
      <button class="btn" type="button" id="s-send" disabled>Send to Hover Consult</button><p class="result" id="s-msg" hidden></p></div>`;
  wire();
}

function historyTable(subs) {
  if (!subs.length) return '<p class="muted">Nothing sent yet.</p>';
  const KIND = { NEW_PRODUCT: 'New item', UPDATE: 'Update', CONFIRM: 'Confirmed unchanged', DISCONTINUE: 'Stopped selling' };
  return `<div class="s-table-wrap"><table class="s-table"><thead><tr><th>Sent</th><th>Item</th><th>What</th><th>Price</th><th>Stock</th><th>Status</th></tr></thead><tbody>${subs.slice(0, 40).map(s =>
    `<tr><td>${esc(day(s.submittedAt))}<br><small>${esc(s.reference)}</small></td><td>${esc(s.name)}</td><td>${esc(KIND[s.kind] || s.kind)}</td><td>${s.pricePesewas != null ? money(s.pricePesewas) : ''}</td><td>${esc(STOCK_LABEL[s.stockStatus] || '')}${s.stockQty != null ? ' (' + esc(s.stockQty) + ')' : ''}</td>
    <td><span class="badge state-${esc(s.status === 'AUTO_APPLIED' ? 'CONFIRMED' : s.status === 'APPROVED' ? 'CONFIRMED' : s.status)}">${esc(s.statusText)}</span>${s.note ? `<br><small>${esc(s.note)}</small>` : ''}</td></tr>`).join('')}</tbody></table></div>`;
}

/* ---------- collecting changes ---------- */
function readProductChanges() {
  const items = [], errors = [];
  for (const card of document.querySelectorAll('.s-prod')) {
    const f = n => card.querySelector(`[name="${n}"]`), id = card.dataset.id, p = state.data.products.find(x => x.productId === id), it = { productId: id };
    if (f('discontinue').checked) { it.discontinue = true; items.push(it); card.classList.add('changed'); continue; }
    const price = f('price').value.trim();
    if (price) { const v = ghsToPesewas(price); if (v == null) errors.push(p.name + ': price must be a number like 6500 or 6500.00'); else it.pricePesewas = v; }
    if (f('stockStatus').value) it.stockStatus = f('stockStatus').value;
    for (const k of ['stockQty', 'leadDays', 'warrantyMonths']) { const v = f(k).value.trim(); if (v !== '') { const n = Number(v); if (!Number.isInteger(n) || n < 0) errors.push(p.name + ': ' + k + ' must be a whole number'); else it[k] = n; } }
    for (const k of ['replenishOn', 'priceValidUntil', 'notes']) if (f(k).value.trim()) it[k] = f(k).value.trim();
    if (it.stockQty !== undefined && !it.stockStatus) it.stockStatus = it.stockQty === 0 ? 'OUT_OF_STOCK' : (p.stockStatus && p.stockStatus !== 'OUT_OF_STOCK' ? p.stockStatus : 'IN_STOCK');
    if (it.stockStatus === 'OUT_OF_STOCK' && it.stockQty === undefined) it.stockQty = 0;
    const changed = Object.keys(it).length > 1 && !(Object.keys(it).length === 2 && it.notes);
    card.classList.toggle('changed', changed);
    if (changed) items.push(it);
  }
  return { items, errors };
}
function refreshCount() {
  const { items } = readProductChanges(), n = items.length + state.newItems.length + (state.bulk ? state.bulk.items.length : 0);
  $('#s-count').textContent = n ? `${n} change(s) ready to send` : 'No changes yet';
  $('#s-send').disabled = !n || state.busy;
}
function drawNewList() {
  $('#s-new-list').innerHTML = state.newItems.map((it, i) => `<li><b>${esc(it.name)}</b> · ${money(it.pricePesewas)} · ${esc(STOCK_LABEL[it.stockStatus])}<button type="button" class="btn ghost small" data-rm="${i}">Remove</button></li>`).join('');
  refreshCount();
}

async function fileToBase64(file) {
  const bytes = new Uint8Array(await file.arrayBuffer()); let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
function okFileHead(bytes) {
  const b = bytes; return (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) || [0x89, 0x50, 0x4e, 0x47].every((v, i) => b[i] === v) || (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46);
}

function wire() {
  $('#s-body').addEventListener('input', refreshCount);
  $('#s-body').addEventListener('change', refreshCount);
  $('#s-same')?.addEventListener('click', async e => {
    const b = e.currentTarget, msg = $('#s-same-msg'); b.disabled = true;
    try { const r = await supApi('sup.confirmAll', { idempotencyKey: uuid() }); msg.hidden = false; msg.className = 'result ok'; msg.textContent = `Thank you. ${r.saved} item(s) confirmed${r.pending ? `, ${r.pending} waiting for review` : ''}.`; setTimeout(load, 1200); }
    catch (err) { msg.hidden = false; msg.className = 'result err'; msg.textContent = errText(err); b.disabled = false; }
  });
  $('#s-new').addEventListener('submit', e => {
    e.preventDefault(); const f = new FormData(e.target), errBox = $('#s-new-err'), it = {}, errs = [];
    for (const k of ['name', 'category', 'brand', 'model', 'supplierSku', 'unit', 'stockStatus', 'replenishOn', 'priceValidUntil', 'hoverSku', 'specs', 'notes']) { const v = String(f.get(k) || '').trim(); if (v) it[k] = v; }
    if (!it.name) errs.push('item name'); if (!it.category) errs.push('category'); if (!it.stockStatus) errs.push('stock status');
    const price = ghsToPesewas(f.get('price')); if (price == null) errs.push('price (numbers only, e.g. 6500)'); else it.pricePesewas = price;
    for (const k of ['moq', 'stockQty', 'leadDays', 'warrantyMonths']) { const v = String(f.get(k) || '').trim(); if (v !== '') it[k] = Number(v); }
    if (it.stockStatus === 'OUT_OF_STOCK') it.stockQty = 0;
    if (it.supplierSku && (state.newItems.some(x => x.supplierSku && x.supplierSku.toLowerCase() === it.supplierSku.toLowerCase()) || state.data.products.some(p => p.status === 'ACTIVE' && String(p.supplierSku).toLowerCase() === it.supplierSku.toLowerCase()))) errs.push('a different item code (this one is already on your list)');
    if (errs.length) { errBox.hidden = false; errBox.textContent = 'Please fill in: ' + errs.join(', ') + '.'; return; }
    errBox.hidden = true; state.newItems.push(it); e.target.reset(); drawNewList();
  });
  $('#s-new-list').addEventListener('click', e => { const i = e.target.dataset.rm; if (i !== undefined) { state.newItems.splice(Number(i), 1); drawNewList(); } });
  $('#s-file').addEventListener('change', async e => {
    const file = e.target.files[0], box = $('#s-bulk'); state.bulk = null; box.innerHTML = '';
    if (!file) return refreshCount();
    try {
      const rows = /\.csv$/i.test(file.name) ? parseCsv(await file.text()) : await readXlsx(await file.arrayBuffer());
      const products = state.data.products.map(p => ({ productId: p.productId, supplierSku: p.supplierSku, hoverSku: p.hoverSku, name: p.name, status: p.status }));
      state.bulk = rowsToItems(rows, { products, catalogue: state.data.hoverCatalogue });
      const { items, errors } = state.bulk;
      box.innerHTML = `<p><b>${items.length}</b> row(s) ready (${items.filter(i => i._update).length} updates, ${items.filter(i => !i._update).length} new).${errors.length ? ` <b>${errors.length}</b> row(s) need fixing and will not be sent:` : ''}</p>
        ${errors.length ? `<ul class="s-errors">${errors.map(x => `<li>Row ${esc(x.row)}: ${esc(x.message)}</li>`).join('')}</ul>` : ''}
        ${items.length ? `<div class="s-table-wrap"><table class="s-table"><thead><tr><th>Row</th><th>Item</th><th>Price</th><th>Stock</th><th></th></tr></thead><tbody>${items.map(i => `<tr><td>${i._line}</td><td>${esc(i._label)}</td><td>${i.pricePesewas ? money(i.pricePesewas) : ''}</td><td>${esc(STOCK_LABEL[i.stockStatus] || '')}${i.stockQty != null ? ' (' + i.stockQty + ')' : ''}</td><td>${i._update ? 'Update' : 'New'}</td></tr>`).join('')}</tbody></table></div>` : ''}`;
      if (!items.length) state.bulk = null;
    } catch (err) { box.innerHTML = '<p class="err">We could not read this file. Use the Hover Consult template saved as .xlsx or .csv.</p>'; }
    refreshCount();
  });
  $('#s-send').addEventListener('click', send);
}

async function send() {
  const msg = $('#s-msg'), btn = $('#s-send'), { items, errors } = readProductChanges();
  const show = (cls, text) => { msg.hidden = false; msg.className = 'result ' + cls; msg.textContent = text; };
  if (errors.length) return show('err', errors.join('. '));
  const all = items.concat(state.newItems, state.bulk ? state.bulk.items : []).map(stripMeta);
  if (!all.length) return;
  const payload = { idempotencyKey: uuid(), items: all, bulk: !!state.bulk && !items.length && !state.newItems.length };
  const qf = $('#s-quote').files[0];
  if (qf) {
    if (qf.size > (state.data.quoteMaxBytes || 5242880)) return show('err', 'The quotation file is larger than 5 MB.');
    const head = new Uint8Array(await qf.slice(0, 8).arrayBuffer()); if (!okFileHead(head)) return show('err', 'The quotation must be a PDF, JPG or PNG file.');
    payload.file = { name: qf.name, base64: await fileToBase64(qf) };
  }
  state.busy = true; btn.disabled = true; show('', 'Sending…');
  try {
    const r = await supApi('sup.submit', payload), bad = (r.results || []).filter(x => !x.ok);
    show(bad.length ? 'err' : 'ok', `Sent ${r.saved} line(s)${r.batchReference ? ' (reference ' + r.batchReference + ')' : ''}. ${r.autoApplied ? r.autoApplied + ' accepted straight away, ' : ''}${r.pending || 0} waiting for Hover Consult review.${bad.length ? ' ' + bad.length + ' line(s) were not accepted: ' + bad.map(x => 'line ' + x.row + ' (' + (x.error === 'CONFLICT' ? 'item code already used' : 'check the values') + ')').join(', ') + '.' : ''}`);
    if (r.saved) { state.newItems = []; state.bulk = null; setTimeout(() => load().then(() => { const m = $('#s-msg'); if (m) { m.hidden = false; m.className = 'result ok'; m.textContent = 'Thank you. Your update was received.'; } }), 1500); }
  } catch (e) { show('err', errText(e)); }
  finally { state.busy = false; refreshCount(); }
}

window.addEventListener('hashchange', load);
load();
