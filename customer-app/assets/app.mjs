import { money, TYPE_LABEL, findPackage, options, estimate, nearestPackage, voltageWarning, packageAction, cartAdd, cartSet, cartLines, cartTotal, applyLivePrices, stockOf, canBuy, stockLabel, referralFromUrl, normalisePhone, whatsappLink, requestMessage, partsFor } from './lib.mjs';
import { api, apiReady, errorText } from './api.mjs';
import { renderPay, handlePaystackReturn } from './pay.mjs';

const cfg = window.HC_CONFIG || {};
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem('hc:' + k)) ?? d; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem('hc:' + k, JSON.stringify(v)); } catch {} },
};

// Referral code from ?ref= is remembered for 60 days on this device.
const urlRef = referralFromUrl(location.href);
if (urlRef) store.set('ref', { code: urlRef, at: Date.now() });
const savedRef = store.get('ref', null);
const referralCode = savedRef && Date.now() - savedRef.at < 60 * 864e5 ? savedRef.code : '';

let catalogue = { items: [] }, packages = { packages: [] };
let cart = store.get('cart', []);
const wa = text => whatsappLink(cfg.whatsapp || '233244358113', text);
$('#foot-wa').href = wa('Hello Hover Consult.');

/* ---------- Routing ---------- */
function route() {
  const [path, query] = location.hash.replace(/^#/, '').split('?');
  const parts = path.split('/').filter(Boolean);
  const params = new URLSearchParams(query || '');
  let view = parts[0] || 'home';
  if (view === 'packages' && parts[1]) view = 'package';
  if (!$(`[data-view="${view}"]`)) view = 'home';
  for (const v of $$('[data-view]')) v.hidden = v.dataset.view !== view;
  for (const a of $$('.primary a, .tabbar a')) {
    const target = a.getAttribute('href').replace('#/', '') || 'home';
    a.toggleAttribute('aria-current', target === view || (view === 'package' && target === 'packages') || (view === 'cart' && target === 'components'));
  }
  if (view === 'package') renderPackage(decodeURIComponent(parts[1]), params.get('c'));
  if (view === 'cart') renderCart();
  if (view === 'report') selectTab(['register', 'track'].includes(params.get('tab')) ? params.get('tab') : 'problem');
  if (view === 'refer') renderReferMine();
  if (view === 'pay') renderPay($('#pay-body'), decodeURIComponent(parts[1] || ''));
  document.title = (view === 'home' ? '' : $(`[data-view="${view}"] h1`)?.textContent + ' | ') + 'SolarMallGH by Hover Consult';
  $('#main').focus({ preventScroll: true });
  window.scrollTo(0, 0);
}
addEventListener('hashchange', route);

/* ---------- Components ---------- */
let activeCat = 'All';
function renderCatalogue() {
  const cats = ['All', ...new Set(catalogue.items.map(i => i.category))];
  $('#cat-filters').innerHTML = cats.map(c => `<button type="button" role="tab" aria-selected="${c === activeCat}" data-cat="${esc(c)}">${esc(c)}</button>`).join('');
  const items = catalogue.items.filter(i => activeCat === 'All' || i.category === activeCat);
  const groups = [...new Set(items.map(i => i.category))];
  $('#catalogue').innerHTML = groups.map(g => `
    <div class="cat-group"><h2>${esc(g)}</h2><ul class="items">${items.filter(i => i.category === g).map(i => {
      const inCart = cart.find(l => l.sku === i.sku), st = stockOf(i), label = stockLabel(i), ok = canBuy(i);
      return `<li class="item${ok ? '' : ' oos'}"><div><b>${esc(i.item)}</b><small>Per ${esc(i.unit.toLowerCase())}</small>${label ? `<span class="stock stock-${st.toLowerCase().replace(/_/g, '-')}">${esc(label)}</span>` : ''}</div>
        <span class="price">${money(i.pricePesewas)}</span>
        ${ok ? `<button type="button" class="btn add ${inCart ? 'in' : ''}" data-add="${esc(i.sku)}">${inCart ? `In list (${inCart.qty})` : 'Add to list'}</button>`
    : `<button type="button" class="btn add" disabled aria-disabled="true" aria-label="${esc(i.item)} is out of stock">Out of stock</button>`}</li>`;
    }).join('')}</ul></div>`).join('');
}
$('#cat-filters').addEventListener('click', e => { const b = e.target.closest('[data-cat]'); if (b) { activeCat = b.dataset.cat; renderCatalogue(); } });
$('#catalogue').addEventListener('click', e => {
  const b = e.target.closest('[data-add]'); if (!b || b.disabled) return;
  if (!canBuy(catalogue.items.find(i => i.sku === b.dataset.add))) return;
  cart = cartAdd(cart, b.dataset.add); saveCart(); renderCatalogue();
  $(`[data-add="${CSS.escape(b.dataset.add)}"]`)?.focus();
});
function saveCart() {
  store.set('cart', cart);
  const n = cart.reduce((s, l) => s + l.qty, 0), el = $('#cart-count');
  el.textContent = n; el.hidden = !n;
}

/* ---------- Cart / component request ---------- */
function contactFields(prefix = '') {
  return `<fieldset class="contact"><legend>Your contact details</legend>
    <label>Full name<input name="name" autocomplete="name" maxlength="120" required></label>
    <label>Phone (WhatsApp)<input name="phone" type="tel" autocomplete="tel" inputmode="tel" placeholder="024 123 4567" required></label>
    <label>Email (optional)<input name="email" type="email" autocomplete="email" maxlength="254"></label>
    <label>Delivery or installation location<input name="location" maxlength="300" required></label>
    <label>Notes (optional)<textarea name="notes" rows="2" maxlength="1000"></textarea></label>
    <label class="check"><input type="checkbox" name="consent" required> I agree that Hover Consult may contact me about this request.</label>
    </fieldset><input class="hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">`;
}
function renderCart() {
  const lines = cartLines(cart, catalogue.items), total = cartTotal(lines);
  if (!lines.length) {
    $('#cart').innerHTML = `<div class="empty"><p>Your list is empty. Add panels, batteries, inverters or protection from the component price list.</p><a class="btn" href="#/components">Browse components</a></div>${recentOrders()}`;
    return;
  }
  $('#cart').innerHTML = `<table class="boq"><thead><tr><th scope="col">Item</th><th scope="col">Qty</th><th scope="col" class="num">Amount</th></tr></thead><tbody>
    ${lines.map(l => `<tr${l.outOfStock ? ' class="oos"' : ''}><td>${esc(l.item)}<small>${money(l.pricePesewas)} per ${esc(l.unit.toLowerCase())}</small>${l.outOfStock ? '<span class="stock stock-out-of-stock">Out of stock</span>' : ''}</td>
      <td><input class="qty" type="number" min="0" max="500" value="${l.qty}" data-qty="${esc(l.sku)}" aria-label="Quantity of ${esc(l.item)}"></td>
      <td class="num">${money(l.amountPesewas)}</td></tr>`).join('')}
    </tbody><tfoot><tr><th scope="row" colspan="2">Estimate</th><td class="num total">${money(total)}</td></tr></tfoot></table>
    ${voltageWarning(lines) ? `<p class="warnbox" role="note">${esc(voltageWarning(lines))}</p>` : ''}
    <p class="note">Excludes taxes, delivery and installation; we quote any of these separately.</p>
    ${lines.some(l => l.outOfStock) ? `<div class="warnbox" role="alert"><p>Some items in your list are out of stock. Remove them to continue, or message us on WhatsApp for an alternative.</p><button type="button" class="btn ghost small" id="drop-oos">Remove out-of-stock items</button></div>` : ''}
    ${NEXT_STEPS}
    <form id="cart-form" class="form" novalidate>
      <fieldset class="seg"><legend>Customer</legend>
        <label><input type="radio" name="customerType" value="residential" checked> Home</label>
        <label><input type="radio" name="customerType" value="institutional"> Business or institution</label></fieldset>
      ${contactFields()}
      <button class="btn" type="submit">Send my component request</button>
      <div class="result" aria-live="polite"></div>
    </form>`;
  $('#cart').oninput = e => { const q = e.target.closest('[data-qty]'); if (!q) return; cart = cartSet(cart, q.dataset.qty, q.value); saveCart(); };
  $('#cart').onchange = e => { if (e.target.closest('[data-qty]')) renderCart(); };
  $('#cart-form').onsubmit = e => {
    if (lines.some(l => l.outOfStock)) { e.preventDefault(); return showResult(e.target, 'Remove the out-of-stock items first.', false); }
    return submitRequest(e, 'COMPONENTS', { lines, total });
  };
  const drop = $('#drop-oos');
  if (drop) drop.onclick = () => { cart = cart.filter(l => canBuy(catalogue.items.find(i => i.sku === l.sku))); saveCart(); renderCart(); renderCatalogue(); };
}

const NEXT_STEPS = `<ol class="steps" aria-label="How ordering works">
  <li><b>Send your request.</b> You get a reference number straight away.</li>
  <li><b>We confirm.</b> Our team checks stock and delivery, then calls or messages you.</li>
  <li><b>Pay securely.</b> Pay straight away with Paystack, or use the payment link we send you. Mobile Money and bank transfer also work, and you get a receipt.</li></ol>`;
// Requests sent from this device, so the customer can find their reference again.
function rememberOrder(o) { store.set('orders', [o, ...store.get('orders', [])].slice(0, 10)); }
function orderSummary(o) {
  return `<table class="boq"><thead><tr><th scope="col">Item</th><th scope="col">Qty</th><th scope="col" class="num">Amount</th></tr></thead><tbody>
    ${o.lines.map(l => `<tr><td>${esc(l.item)}</td><td>${esc(l.qty)}</td><td class="num">${money(l.amountPesewas)}</td></tr>`).join('')}
    </tbody><tfoot><tr><th scope="row" colspan="2">Estimate</th><td class="num total">${money(o.total)}</td></tr></tfoot></table>`;
}
function recentOrders() {
  const list = store.get('orders', []);
  if (!list.length) return '';
  return `<h2 class="recent-h">Your recent requests</h2><ul class="recent">${list.map(o => `<li><b>${esc(o.reference || 'Sent on WhatsApp')}</b>
    <span>${esc(new Date(o.at).toLocaleDateString('en-GH', { day: 'numeric', month: 'short', year: 'numeric' }))} · ${o.lines.length} item${o.lines.length === 1 ? '' : 's'} · ${money(o.total)}${o.pay ? ` · <a href="#/pay/${esc(o.pay.token)}">Pay or see status</a>` : ''}</span></li>`).join('')}</ul>
    <p class="note">Keep your reference number. It is on any payment receipt we send you.</p>`;
}
function payBlock(o, email) {
  if (!o.pay) return '';
  return `<form class="paynow" id="paynow" novalidate>
    <h2>Pay now</h2>
    <p>Pay <b>${money(o.total)}</b> for order ${esc(o.reference)} securely with Paystack (card or Mobile Money). We will call you to confirm stock and delivery.</p>
    <label>Email for your Paystack receipt<input name="email" type="email" autocomplete="email" maxlength="254" required value="${esc(email || '')}"></label>
    <button class="btn pay" type="submit">Pay ${money(o.total)} with Paystack</button>
    <p class="small">Prefer bank transfer or MoMo to our account? <a href="#/pay/${esc(o.pay.token)}">See other ways to pay</a>.</p>
    <div class="result" aria-live="polite"></div></form>`;
}
async function startPaystack(e, o) {
  e.preventDefault();
  const form = e.target, email = String(new FormData(form).get('email') || '').trim(), btn = $('button[type="submit"]', form);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { $('[name="email"]', form).setAttribute('aria-invalid', 'true'); return showResult(form, 'Enter your email. Paystack sends your receipt there.', false); }
  btn.disabled = true; showResult(form, 'Opening Paystack…', true);
  try {
    form.dataset.idem ||= (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
    const r = await api('pay.paystackStart', { token: o.pay.token, amountPesewas: o.total, email, idempotencyKey: form.dataset.idem }, 'pay');
    if (r.mode === 'API' && /^https:\/\/checkout\.paystack\.com\//.test(r.authorizationUrl || '')) {
      sessionStorage.setItem('hc:payToken', o.pay.token); location.href = r.authorizationUrl; return;
    }
  } catch {}
  // Direct checkout is not switched on (or failed): the payment page shows the amount and every way to pay.
  location.hash = '#/pay/' + o.pay.token;
}
function renderOrderSent(o, waHref, phone, email) {
  $('#cart').innerHTML = `<div class="sent" role="status">
    <h2>Request sent</h2>
    <p>Your reference is <b class="ref">${esc(o.reference)}</b>. We will contact you on ${esc(phone)}.</p></div>
    ${orderSummary(o)}
    ${payBlock(o, email)}
    <h2 class="recent-h">What happens next</h2>${NEXT_STEPS}
    <div class="actions"><a class="btn ghost" href="${waHref}" target="_blank" rel="noopener">Also message us on WhatsApp</a>
    <a class="btn ghost" href="#/components">Continue shopping</a></div>`;
  $('#cart').oninput = $('#cart').onchange = null;
  const pf = $('#paynow'); if (pf) pf.onsubmit = e => startPaystack(e, o);
  $('#main').focus({ preventScroll: true }); window.scrollTo(0, 0);
}

/* ---------- Package finder ---------- */
function finderState() {
  return { load: $('#f-load').value, hours: $('#f-hours').value, type: $('[name="f-type"]:checked').value, cust: $('[name="f-cust"]:checked').value };
}
function renderFinder() {
  const s = finderState(), pkg = findPackage(packages.packages, s.load, s.hours, s.type), out = $('#finder-result');
  if (!pkg) { out.innerHTML = `<p class="empty">No package for this combination. Message us and we will size one for you.</p>`; return; }
  const est = estimate(pkg, s.cust), act = packageAction(pkg);
  out.innerHTML = `<article class="pick tone-${act.tone}">
    <div class="pick-main">
      <span class="badge tone-${act.tone}">${act.badge}</span>
      <h2>${pkg.load.toLocaleString('en-GH')} W for ${pkg.hours} hours</h2>
      <p class="spec">${specLine(pkg)}</p>
      ${priceBlock(est)}
      <a class="btn" href="#/packages/${encodeURIComponent(pkg.id)}?c=${s.cust}">See materials and diagram</a>
    </div>
    <img class="pick-thumb" src="${esc(pkg.schematic)}" alt="Connection diagram preview for ${esc(pkg.id)}" loading="lazy" width="600" height="410">
  </article>`;
}
function priceBlock(est) {
  return est ? `<p class="pick-total">${money(est.total)}<small>estimate incl. installation, excl. tax</small></p>`
    : `<p class="pick-total quote">Price on quotation<small>${esc(packages.meta?.priceNote || 'Confirmed in your formal quotation.')}</small></p>`;
}
function specLine(p) {
  const bits = [`${p.inverterKw} kW inverter`, `${p.batteryKwh} kWh lithium battery`];
  if (p.pvKwp) bits.push(`${p.pvKwp} kWp solar`);
  return bits.map(esc).join(', ');
}
function fillFinder() {
  const ps = packages.packages, saved = store.get('finder', {});
  $('#f-load').innerHTML = options(ps, 'load').map(v => `<option value="${v}">${v.toLocaleString('en-GH')} W</option>`).join('');
  $('#f-hours').innerHTML = options(ps, 'hours').map(v => `<option value="${v}">${v} hours</option>`).join('');
  if (saved.load) $('#f-load').value = saved.load;
  if (saved.hours) $('#f-hours').value = saved.hours;
  if (saved.type) $(`[name="f-type"][value="${saved.type}"]`).checked = true;
  if (saved.cust) $(`[name="f-cust"][value="${saved.cust}"]`).checked = true;
  $('#finder').addEventListener('change', () => { store.set('finder', finderState()); renderFinder(); });
  renderFinder();
}

/* ---------- Package detail: materials beside schematic ---------- */
const ROLE_ORDER = ['panel', 'inverter', 'battery', 'protection', 'earthing', 'mounting', 'cabling', 'service', 'other'];
const ROLE_NAME = { panel: 'Solar', inverter: 'Inverter', battery: 'Storage', protection: 'Protection and switchgear', earthing: 'Earthing', mounting: 'Mounting', cabling: 'Cables and accessories', service: 'Delivery', other: 'Other' };
function renderPackage(id, custParam) {
  const pkg = packages.packages.find(p => p.id === id), root = $('#pkg');
  if (!pkg) { root.innerHTML = `<div class="empty"><p>We could not find package ${esc(id)}.</p><a class="btn" href="#/packages">Find a package</a></div>`; return; }
  const cust = custParam === 'institutional' ? 'institutional' : 'residential', est = estimate(pkg, cust), act = packageAction(pkg), f = pkg.feasibility;
  const roles = ROLE_ORDER.filter(r => pkg.lines.some(l => l.role === r));
  root.innerHTML = `
  <a class="back" href="#/packages">Change load or backup time</a>
  <header class="pkg-head">
    <div><h1>${pkg.load.toLocaleString('en-GH')} W for ${pkg.hours} hours</h1>
    <p class="spec">${esc(TYPE_LABEL[pkg.type])}: ${specLine(pkg)}. Package ${esc(pkg.id)}.</p></div>
    <span class="badge tone-${act.tone}">${act.badge}</span>
  </header>
  <div class="split">
    <div class="materials">
      <div class="verdict tone-${act.tone}">
        <p>${esc(act.summary)}</p>
        ${f.notes.length ? `<ul>${f.notes.map(n => `<li class="lvl-${n.level.toLowerCase()}">${esc(n.text)}</li>`).join('')}</ul>` : ''}
        ${pkg.estBackupHours ? `<p class="small">Estimated backup at full load: about ${esc(pkg.estBackupHours)} hours.${pkg.estDailySolarKwh ? ` Solar output on a typical day: about ${esc(pkg.estDailySolarKwh)} kWh.` : ''}</p>` : ''}
      </div>
      <h2>Material list</h2>
      <table class="boq"><thead><tr><th scope="col">Item</th><th scope="col" class="num">Qty</th></tr></thead>
      ${roles.map(r => `<tbody><tr class="grp"><th scope="rowgroup" colspan="2">${ROLE_NAME[r]}</th></tr>${pkg.lines.filter(l => l.role === r).map(l => `<tr><td>${esc(l.item)}</td><td class="num">${esc(l.qty)}</td></tr>`).join('')}</tbody>`).join('')}
      <tfoot><tr class="sum"><th scope="row">${est ? 'Estimate incl. installation' : 'Price'}</th><td class="num total">${est ? money(est.total) : 'On quotation'}</td></tr></tfoot></table>
      <p class="note">${est ? 'Excludes taxes. Your formal quotation follows a site survey and engineering approval.' : esc(packages.meta?.priceNote || '')}</p>
      ${pkg.upgrade?.length ? `<h2>Room to grow</h2><ul class="plain">${pkg.upgrade.map(u => `<li>${esc(u)}</li>`).join('')}</ul>` : ''}
      ${pkg.installScope?.length ? `<h2>Installation includes</h2><ul class="plain">${pkg.installScope.map(u => `<li>${esc(u)}</li>`).join('')}</ul>` : ''}
      ${f.protectionToConfirm.length ? `<details class="confirm"><summary>Protection shown in the diagram and confirmed at survey</summary><p>The diagram shows the full recommended protection. These items are sized and priced in your formal quotation:</p><ul>${f.protectionToConfirm.map(x => `<li>${esc(x)}</li>`).join('')}</ul></details>` : ''}
      <div class="live" id="live"></div>
    </div>
    <figure class="schematic">
      <button type="button" class="zoom-btn" aria-label="Enlarge connection diagram"><img src="${esc(pkg.schematic)}" alt="Single-line connection diagram for ${esc(pkg.id)}: solar, inverter, batteries, changeover, surge protection, breakers and loads" width="1200" height="820"></button>
      <figcaption>Connection diagram. Tap to enlarge.</figcaption>
    </figure>
    <div class="parts"><h2>What each part does</h2><dl>${partsFor(pkg).map(p => `<dt>${esc(p.name)}</dt><dd>${esc(p.text)}</dd>`).join('')}</dl></div>
  </div>
  <section class="request">
    <h2>${esc(act.label)}</h2>
    <p>${act.kind === 'REDESIGN' ? 'Send your details and our engineer replies with a corrected design and price for the same load and backup time.' : act.kind === 'ENGINEERED' ? 'Send your details and we prepare your quotation and book a site survey. Nothing is charged until you accept it.' : 'Send your details and we will call to book a site survey. Nothing is charged until you accept a formal quotation.'}</p>
    <form id="pkg-form" class="form" novalidate>${contactFields()}<button class="btn" type="submit">${esc(act.label)}</button><div class="result" aria-live="polite"></div></form>
  </section>`;
  $('.zoom-btn', root).onclick = () => { const d = $('#zoom'); $('img', d).src = pkg.schematic; $('img', d).alt = `Connection diagram ${pkg.id}`; d.showModal(); };
  $('#pkg-form').onsubmit = e => submitRequest(e, act.kind, { pkg, total: est?.total, customerType: cust });
  if (apiReady() && pkg.installation) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'btn ghost small'; b.textContent = 'Check today\'s price';
    b.onclick = async () => {
      b.disabled = true;
      try { const q = await api('portal.quote', { packageId: pkg.id, customerType: cust }); $('#live').innerHTML = `<p class="ok">Today's price from our pricing system: <b>${money(q.total)}</b>.</p>`; }
      catch (err) { $('#live').innerHTML = `<p class="err">${esc(errorText(err))}</p>`; }
    };
    $('#live').append(b);
  }
}

/* ---------- Route 3: recommend from the customer's needs ---------- */
// First use of the calculator in a visit is reported to the staff console (Website & careers). Best effort, no cookies.
let calcReported = false;
function reportCalculatorStart() {
  if (calcReported || !apiReady()) return; calcReported = true;
  let session = '';
  try { session = sessionStorage.getItem('hc:visit') || ('v-' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36)); sessionStorage.setItem('hc:visit', session); } catch { session = ''; }
  api('site.event', { type: 'CALCULATOR_START', page: '/solarmallgh/#/recommend', title: 'SolarMallGH calculator', session }, 'site').catch(() => {});
}
['input', 'change'].forEach(ev => $('#rec-form').addEventListener(ev, reportCalculatorStart, { once: true }));
$('#rec-form').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target, loadW = Math.round(Number(f.loadW.value)), hours = Math.round(Number(f.hours.value)), type = f.type.value, out = $('#rec-result');
  if (!(loadW >= 100 && loadW <= 50000 && hours >= 1 && hours <= 24)) { out.innerHTML = `<p class="err">Enter a load between 100 and 50,000 W and a backup time of 1 to 24 hours.</p>`; return; }
  let rec = null;
  if (apiReady()) { try { rec = await api('portal.recommend', { loadW, hours, type }); } catch { rec = null; } }
  const pkg = rec?.packageId ? packages.packages.find(p => p.id === rec.packageId) : nearestPackage(packages.packages, loadW, hours, type);
  if (!rec && !pkg) { out.innerHTML = `<p class="empty">This is larger than our standard packages. <a href="${wa(`Hello Hover Consult. I need about ${loadW} W for ${hours} hours (${TYPE_LABEL[type]}). Please design a system for me.`)}" target="_blank" rel="noopener">Message our engineer</a> and we will design it for you.</p>`; return; }
  const inv = rec ? rec.inverter.kw : pkg.inverterKw, bat = rec ? rec.battery.nominalKwh : pkg.batteryKwh, pv = rec ? (rec.solar?.kwp || 0) : pkg.pvKwp;
  const backup = rec ? rec.estBackupHours : pkg.estBackupHours, act = packageAction(rec ? { feasibility: { status: rec.status } } : pkg);
  const ups = rec ? [rec.upgrade] : pkg.upgrade || [];
  out.innerHTML = `<article class="pick tone-${act.tone}"><div class="pick-main">
    <span class="badge tone-${act.tone}">${act.badge}</span>
    <h2>Recommended: ${esc(inv)} kW inverter, ${esc(bat)} kWh battery${pv ? `, ${esc(pv)} kWp solar` : ''}</h2>
    <p class="spec">For ${loadW.toLocaleString('en-GH')} W over ${hours} hours. Estimated backup at that load: about ${esc(backup)} hours.</p>
    ${ups.length ? `<ul class="plain">${ups.map(u => `<li>${esc(u)}</li>`).join('')}</ul>` : ''}
    <p class="small">${esc(packages.meta?.priceNote || '')}</p>
    ${pkg ? `<a class="btn" href="#/packages/${encodeURIComponent(pkg.id)}">See the closest standard package</a>` : ''}
  </div></article>`;
});

/* ---------- Form submission (online first, WhatsApp fallback) ---------- */
function readForm(form) {
  const d = Object.fromEntries(new FormData(form));
  d.consent = !!form.querySelector('[name="consent"]')?.checked;
  return d;
}
function validate(form) {
  for (const el of $$('input,select,textarea', form)) el.removeAttribute('aria-invalid');
  const bad = $$('[required]', form).filter(el => (el.type === 'checkbox' ? !el.checked : !el.value.trim()));
  const phone = $('[name="phone"]', form);
  if (phone && phone.value && !normalisePhone(phone.value)) bad.push(phone);
  for (const el of bad) el.setAttribute('aria-invalid', 'true');
  if (bad.length) { bad[0].focus(); return 'Fill in the highlighted fields. Phone numbers use the Ghana format, for example 024 123 4567.'; }
  return '';
}
function showResult(form, html, ok) { const r = $('.result', form); r.className = 'result ' + (ok ? 'ok' : 'err'); r.innerHTML = html; }
async function submitRequest(e, kind, ctx) {
  e.preventDefault();
  const form = e.target, problem = validate(form);
  if (problem) return showResult(form, esc(problem), false);
  const d = readForm(form), btn = $('button[type="submit"]', form);
  const contact = { name: d.name, location: d.location };
  const payload = { kind, name: d.name, phone: d.phone, email: d.email, location: d.location, notes: d.notes, consent: d.consent, website: d.website, referralCode,
    customerType: ctx.customerType || d.customerType || 'residential' };
  if (kind === 'COMPONENTS') payload.items = cart.map(l => ({ sku: l.sku, qty: l.qty }));
  else { payload.packageId = ctx.pkg.id; payload.feasibility = ctx.pkg.feasibility.status; }
  btn.disabled = true;
  try {
    const res = await api('portal.order', payload);
    const msg = requestMessage(kind, { ...ctx, contact, total: res.estimatePesewas, reference: res.reference, referralCode });
    if (kind === 'COMPONENTS') {
      const order = { reference: res.reference, at: Date.now(), lines: ctx.lines.map(l => ({ item: l.item, qty: l.qty, amountPesewas: l.amountPesewas })), total: res.estimatePesewas ?? ctx.total,
        pay: res.pay && /^[-_a-zA-Z0-9]{43}$/.test(res.pay.token || '') ? { token: res.pay.token, invoiceNo: res.pay.invoiceNo || '' } : null };
      rememberOrder(order); cart = []; saveCart(); renderOrderSent(order, wa(msg), d.phone, d.email); return;
    }
    showResult(form, `<p><b>Request sent.</b> Your reference is <b>${esc(res.reference)}</b>. We will contact you on ${esc(d.phone)}.</p><a class="btn ghost small" href="${wa(msg)}" target="_blank" rel="noopener">Also message us on WhatsApp</a>`, true);
    form.reset(); $$('input,select,textarea,button', form).forEach(x => (x.disabled = true));
  } catch (err) {
    const msg = requestMessage(kind, { ...ctx, contact, referralCode });
    if (kind === 'COMPONENTS' && err?.code === 'CONFLICT') {
      // An item sold out after the page loaded: refresh stock and show which one.
      const note = '<p>One or more items just went out of stock. Remove them and send again, or message us on WhatsApp for an alternative.</p>';
      showResult(form, note, false); btn.disabled = false;
      api('portal.prices').then(live => {
        ({ catalogue, packages } = applyLivePrices(catalogue, packages, live)); renderCatalogue(); renderCart();
        const f = $('#cart-form'); if (f) showResult(f, note, false); // keep the explanation after the refresh
      }).catch(() => {});
      return;
    }
    showResult(form, `<p>${esc(errorText(err))}</p><a class="btn" href="${wa(msg)}" target="_blank" rel="noopener">Send on WhatsApp</a>`, false);
    btn.disabled = false;
  }
}

/* ---------- Report a problem / register system ---------- */
function selectTab(name) {
  for (const t of $$('[data-tab]')) t.setAttribute('aria-selected', String(t.dataset.tab === name));
  for (const p of $$('[data-panel]')) p.hidden = p.dataset.panel !== name;
}
$$('[data-tab]').forEach(t => t.addEventListener('click', () => selectTab(t.dataset.tab)));
async function simpleSubmit(e, op, describe) {
  e.preventDefault();
  const form = e.target, problem = validate(form);
  if (problem) return showResult(form, esc(problem), false);
  const d = readForm(form), btn = $('button[type="submit"]', form);
  if (op === 'portal.registerSystem' && !d.inverter && !d.battery && !d.panels) return showResult(form, 'Enter at least one of inverter, batteries or solar panels.', false);
  if (d.installYear) d.installYear = Number(d.installYear);
  btn.disabled = true;
  try {
    delete d.photos;
    const res = await api(op, d);
    let extra = '';
    if (op === 'portal.ticket' && ticketPhotos.length) {
      showResult(form, `<p>Report sent (${esc(res.reference)}). Uploading photos…</p>`, true);
      const sent = await sendTicketPhotos(res.reference, d.phone);
      extra = sent === ticketPhotos.length ? ` ${sent} photo${sent === 1 ? '' : 's'} attached.` : ` ${sent} of ${ticketPhotos.length} photos attached; send the rest on WhatsApp with your reference.`;
      ticketPhotos = []; $('#ticket-thumbs').innerHTML = '';
    }
    showResult(form, `<p><b>${op === 'portal.ticket' ? 'Problem report sent.' : 'System registered.'}</b> Your reference is <b>${esc(res.reference)}</b>. Keep it for follow-up.${esc(extra)}</p>`, true);
    form.reset();
  } catch (err) {
    showResult(form, `<p>${esc(errorText(err))}</p><a class="btn" href="${wa(describe(d))}" target="_blank" rel="noopener">Send on WhatsApp</a>`, false);
  } finally { btn.disabled = false; }
}
/* Track a problem report: reference + the same phone. Shows stage, planned date and the work summary. */
const TRACK_STEPS = [['RECEIVED', 'Report received'], ['APPROVED', 'Approved for a technician visit'], ['ASSIGNED', 'Technician assigned'], ['IN_PROGRESS', 'Work in progress'], ['DONE', 'Work completed']];
const longDate = v => { const d = new Date(String(v).slice(0, 10) + 'T12:00:00Z'); return isNaN(d) ? '' : d.toLocaleDateString('en-GH', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }); };
$('#track-form').addEventListener('submit', async e => {
  e.preventDefault();
  const form = e.target, d = readForm(form), btn = $('button[type="submit"]', form);
  d.reference = String(d.reference || '').trim().toUpperCase();
  if (!/^HC-T-\d{6}-[A-Z2-9]{5}$/.test(d.reference)) return showResult(form, 'Enter the reference exactly as you received it, for example HC-T-261215-ABCDE.', false);
  if (!normalisePhone(d.phone)) return showResult(form, 'Enter a Ghana phone number, for example 024 123 4567.', false);
  btn.disabled = true;
  try {
    const s = await api('portal.ticketStatus', { reference: d.reference, phone: d.phone });
    const at = TRACK_STEPS.findIndex(x => x[0] === s.stage);
    const steps = TRACK_STEPS.filter(x => x[0] !== (s.stage === 'APPROVED' ? 'ASSIGNED' : 'APPROVED'));
    const list = steps.map(([k, label]) => `<li class="${TRACK_STEPS.findIndex(x => x[0] === k) <= at ? 'done' : ''}${k === s.stage ? ' now' : ''}">${esc(label)}</li>`).join('');
    showResult(form, `<p><b>${esc(s.reference)}</b>${s.workOrderReference ? ' · work order ' + esc(s.workOrderReference) : ''}</p><ol class="track">${list}</ol>` +
      (s.scheduledDate ? `<p>Planned visit: <b>${esc(longDate(s.scheduledDate))}</b>. The technician will call before coming.</p>` : '') +
      (s.stage === 'DONE' && s.completionSummary ? `<p>What was done: ${esc(s.completionSummary)}</p><p>If the problem comes back, message us on WhatsApp with your reference.</p>` : '') +
      `<a class="btn ghost small" href="${wa('Hello Hover Consult. I am asking about my problem report ' + s.reference + '.')}" target="_blank" rel="noopener">Message us on WhatsApp</a>`, true);
  } catch (err) {
    showResult(form, `<p>${esc(errorText(err))}</p><a class="btn" href="${wa('Hello Hover Consult. What is the status of my problem report ' + d.reference + '?')}" target="_blank" rel="noopener">Ask on WhatsApp</a>`, false);
  } finally { btn.disabled = false; }
});

/* Ticket photos: resized in the browser to a JPEG under about 1 MB, then sent one by one after the ticket exists. */
let ticketPhotos = [];
async function shrink(file) {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  for (const q of [0.82, 0.7, 0.55]) { const url = c.toDataURL('image/jpeg', q); if (url.length < 1.4e6) return url; }
  return c.toDataURL('image/jpeg', 0.45);
}
$('#ticket-form [name="photos"]').addEventListener('change', async e => {
  const chosen = [...e.target.files].slice(0, 3);
  ticketPhotos = [];
  for (const f of chosen) { try { ticketPhotos.push(await shrink(f)); } catch {} }
  $('#ticket-thumbs').innerHTML = ticketPhotos.map((u, i) => `<li><img src="${u}" alt="Selected photo ${i + 1}"></li>`).join('');
  if (e.target.files.length > 3) $('#ticket-thumbs').insertAdjacentHTML('beforeend', '<li class="small">Only the first 3 photos are sent.</li>');
});
async function sendTicketPhotos(reference, phone) {
  let sent = 0;
  for (const url of ticketPhotos) { try { await api('portal.ticketPhoto', { reference, phone, base64: url.split(',')[1] }); sent++; } catch {} }
  return sent;
}
$('#ticket-form').addEventListener('submit', e => simpleSubmit(e, 'portal.ticket', d => {
  const cat = $('#ticket-form [name="category"]').selectedOptions[0].text;
  return `Hello Hover Consult. Problem report from ${d.name}, ${d.location}${d.gps ? ' (' + d.gps + ')' : ''}. ${cat}. Urgency: ${d.priority}. ${d.description}${d.systemSummary ? ' System: ' + d.systemSummary + '.' : ''}${ticketPhotos.length ? ' I will attach photos here.' : ''}`;
}));
$('#system-form').addEventListener('submit', e => simpleSubmit(e, 'portal.registerSystem', d =>
  `Hello Hover Consult. Please register my system. ${d.name}, ${d.location}. Inverter: ${d.inverter || '-'}. Batteries: ${d.battery || '-'}. Panels: ${d.panels || '-'}. Installed by: ${d.installedBy}${d.installYear ? ', ' + d.installYear : ''}.`));

/* ---------- Referrals ---------- */
const shareUrl = code => { const u = new URL(location.href); u.hash = ''; u.search = '?ref=' + code; return u.toString(); };
function renderReferMine() {
  const mine = store.get('myReferral', null), box = $('#refer-mine');
  if (!mine) { box.hidden = true; $('#refer-form').hidden = false; return; }
  const link = shareUrl(mine.code), text = `I use Hover Consult for solar and backup power. See packages with full material lists and wiring diagrams: ${link}`;
  box.hidden = false; $('#refer-form').hidden = true;
  box.innerHTML = `<div class="ref-card"><p>Your referral code</p><p class="code">${esc(mine.code)}</p>
    <input readonly value="${esc(link)}" aria-label="Your referral link" id="ref-link">
    <div class="row"><button class="btn" type="button" id="ref-share">Share my link</button><a class="btn ghost" href="https://wa.me/?text=${encodeURIComponent(text)}" target="_blank" rel="noopener">Share on WhatsApp</a></div>
    ${mine.commissionPct ? `<p class="small">Current commission: ${esc(mine.commissionPct)}% of the paid sale value, paid after the customer completes payment.</p>` : '<p class="small">Commission rate is confirmed by Hover Consult when your referral buys.</p>'}</div>`;
  $('#ref-share').onclick = async () => {
    if (navigator.share) { try { await navigator.share({ title: 'SolarMallGH by Hover Consult', text, url: link }); } catch {} }
    else { await navigator.clipboard?.writeText(link); $('#ref-share').textContent = 'Link copied'; }
  };
}
$('#refer-form').addEventListener('submit', async e => {
  e.preventDefault();
  const form = e.target, problem = validate(form);
  if (problem) return showResult(form, esc(problem), false);
  const d = readForm(form);
  try {
    const res = await api('portal.referral.join', d);
    store.set('myReferral', { code: res.code, commissionPct: res.commissionPct });
    renderReferMine();
  } catch (err) {
    showResult(form, `<p>${esc(errorText(err))}</p><a class="btn" href="${wa(`Hello Hover Consult. I would like to join the referral programme. ${d.name}, ${d.phone}.`)}" target="_blank" rel="noopener">Ask on WhatsApp</a>`, false);
  }
});
$('#refer-status').addEventListener('submit', async e => {
  e.preventDefault();
  const form = e.target, problem = validate(form);
  if (problem) return showResult(form, esc(problem), false);
  const d = readForm(form);
  try {
    const s = await api('portal.referral.status', { code: d.code.trim().toUpperCase(), phone: d.phone });
    showResult(form, `<p>${s.referrals} referral${s.referrals === 1 ? '' : 's'}. Pending ${money(s.pendingPesewas)}, approved ${money(s.approvedPesewas)}, paid ${money(s.paidPesewas)}.</p>`, true);
  } catch (err) { showResult(form, esc(errorText(err)), false); }
});

/* ---------- Install (download) the app ---------- */
let deferred = null;
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; $('#install').hidden = false; });
if (!standalone && /iphone|ipad|ipod/i.test(navigator.userAgent)) $('#install').hidden = false;
$('#install').addEventListener('click', async () => {
  if (deferred) { deferred.prompt(); await deferred.userChoice; deferred = null; $('#install').hidden = true; return; }
  $('#install-text').textContent = /iphone|ipad|ipod/i.test(navigator.userAgent)
    ? 'In Safari, tap the Share button, then "Add to Home Screen".'
    : 'Open your browser menu and choose "Install app" or "Add to Home screen".';
  $('#install-help').showModal();
});
addEventListener('appinstalled', () => { $('#install').hidden = true; });

/* ---------- Boot ---------- */
async function boot() {
  saveCart();
  try {
    const [c, p] = await Promise.all([fetch('data/catalogue.json').then(r => r.json()), fetch('data/packages.json').then(r => r.json())]);
    catalogue = c; packages = p;
    renderCatalogue(); fillFinder();
  } catch {
    $('#catalogue').innerHTML = $('#finder-result').innerHTML = `<p class="err">Prices could not load. Check your connection, or <a href="${wa('Hello Hover Consult. I would like a price list.')}">ask us on WhatsApp</a>.</p>`;
  }
  await handlePaystackReturn().catch(() => {});
  route();
  // Live selling prices (supplier cost x owner markup) replace the static list when the price service answers.
  if (apiReady() && catalogue.items.length) api('portal.prices').then(live => {
    ({ catalogue, packages } = applyLivePrices(catalogue, packages, live));
    renderCatalogue(); renderFinder();
    const [path, query] = location.hash.replace(/^#\//, '').split('?'), [v, id] = path.split('/');
    if (v === 'packages' && id) renderPackage(decodeURIComponent(id), new URLSearchParams(query || '').get('c'));
    if (v === 'cart') renderCart();
  }).catch(() => {});
  if (apiReady()) api('portal.config').then(c => { if (c.commissionPct) $('#refer-intro').textContent += ` Current commission: ${c.commissionPct}% of the paid sale value.`; }).catch(() => {});
}
boot();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
