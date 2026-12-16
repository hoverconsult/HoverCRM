// Pure helpers shared by the app and the tests. No DOM access here.
export const money = p => new Intl.NumberFormat('en-GH', { style: 'currency', currency: 'GHS', maximumFractionDigits: 0 }).format(p / 100);

export const TYPE_LABEL = { B: 'Backup only', BS: 'Solar and backup' };

export function findPackage(packages, load, hours, type) {
  return packages.find(p => p.load === Number(load) && p.hours === Number(hours) && p.type === type) || null;
}

export function options(packages, key) {
  return [...new Set(packages.map(p => p[key]))].sort((a, b) => a - b);
}

// Engineered packages carry a price only once the owner approves it (pkg.price); otherwise null.
export function estimate(pkg, customerType) {
  if (!pkg || !['residential', 'institutional'].includes(customerType)) throw Error('Invalid selection');
  if (pkg.price) return { total: pkg.price[customerType] };
  if (pkg.installation) { const installation = pkg.installation[customerType]; return { materials: pkg.materialsPesewas, installation, total: pkg.materialsPesewas + installation }; }
  return null;
}

// Nearest standard package at or above what the customer needs (Route 3 offline fallback).
export function nearestPackage(packages, loadW, hours, type) {
  const loads = options(packages, 'load'), hrs = options(packages, 'hours');
  const l = loads.find(x => x >= Number(loadW)), h = hrs.find(x => x >= Number(hours));
  return l && h ? findPackage(packages, l, h, type) : null;
}

// R21: retail purchases may mix voltage classes; warn, never block.
export function voltageWarning(lines) {
  const classes = [...new Set(lines.filter(l => l.system && /^(INV|BAT)$/.test(l.sku.split('-')[1])).map(l => l.system))];
  return classes.length > 1 ? `Your list mixes ${classes.join(' and ')} inverters or batteries. These do not work together; message us if you are not sure.` : '';
}

// What a customer may do with a package, driven by the engineering audit.
export function packageAction(pkg) {
  const s = pkg?.feasibility?.status;
  if (s === 'UNVERIFIED') return { kind: 'ENGINEERED', label: 'Request a quotation', tone: 'warn', badge: 'Datasheet check pending', summary: 'This design follows our 5 kW / 48 V engineering rules. Before we quote, our engineer confirms the exact equipment ratings from the manufacturer\'s datasheets.' };
  if (s === 'ENGINEERING_REVIEW_REQUIRED') return { kind: 'ENGINEERED', label: 'Request an engineered design', tone: 'warn', badge: 'Engineer designs it', summary: 'This size needs a design our engineer completes for your site. Send your details and we prepare the design and quotation.' };
  if (s === 'CONDITIONAL') return { kind: 'PACKAGE', label: 'Request this package', tone: 'warn', badge: 'Works with conditions', summary: 'This design works, with the conditions below confirmed by our engineer at survey.' };
  if (s === 'PASS') return { kind: 'PACKAGE', label: 'Request this package', tone: 'pass', badge: 'Engineer checked', summary: 'This combination works as listed. A site survey confirms cable runs and mounting.' };
  if (s === 'WARN') return { kind: 'PACKAGE', label: 'Request this package', tone: 'warn', badge: 'Works with conditions', summary: 'This combination works, with the conditions below confirmed by our engineer at survey.' };
  return { kind: 'REDESIGN', label: 'Request a corrected design', tone: 'fail', badge: 'Needs redesign', summary: 'We do not sell this combination as listed. Our engineer will send you a corrected design for the same load and backup time.' };
}

// Live selling prices from portal.prices (whole GHS; never costs). Returns new objects; the static files stay the
// offline fallback. Package prices only appear when the owner has switched them on and every line is priced.
export function applyLivePrices(catalogue, packages, live) {
  if (!live || typeof live !== 'object' || live.currency !== 'GHS') return { catalogue, packages };
  const ghs = v => (Number.isSafeInteger(v) && v > 0 ? v * 100 : null);
  const stock = live.stock && typeof live.stock === 'object' ? live.stock : {};
  const items = catalogue.items.map(i => {
    const p = ghs(live.components?.[i.sku]), st = stock[i.sku];
    let out = p ? { ...i, pricePesewas: p, live: true } : i;
    if (st && STOCK_STATES.includes(st.status)) out = { ...out, stockStatus: st.status, leadDays: Number.isInteger(st.leadDays) && st.leadDays >= 0 ? st.leadDays : undefined };
    return out;
  });
  const pk = live.packagePrices ? live.packages || {} : {};
  const list = packages.packages.map(p => {
    const x = pk[p.id], r = ghs(x?.residential), n = ghs(x?.institutional);
    return r && n ? { ...p, price: { residential: r, institutional: n }, live: true } : p;
  });
  return { catalogue: { ...catalogue, items }, packages: { ...packages, packages: list } };
}

// Stock: live supplier stock (portal.prices .stock) or, offline, stockStatus / stockQty in catalogue.json.
// No information means "ask us" and never blocks a purchase; only OUT_OF_STOCK (or 0 units) does.
export const STOCK_STATES = ['IN_STOCK', 'LOW_STOCK', 'ON_ORDER', 'OUT_OF_STOCK'];
export function stockOf(item) {
  if (!item) return '';
  if (STOCK_STATES.includes(item.stockStatus)) return item.stockStatus;
  if (item.stockQty === 0) return 'OUT_OF_STOCK';
  return '';
}
export const canBuy = item => stockOf(item) !== 'OUT_OF_STOCK';
export function stockLabel(item) {
  const s = stockOf(item);
  if (s === 'OUT_OF_STOCK') return 'Out of stock';
  if (s === 'LOW_STOCK') return 'Low stock';
  if (s === 'IN_STOCK') return 'In stock';
  if (s === 'ON_ORDER') return item.leadDays ? `On order · about ${item.leadDays} day${item.leadDays === 1 ? '' : 's'}` : 'On order';
  return '';
}

// Cart: [{sku, qty}] kept small and validated against the catalogue.
export function cartAdd(cart, sku, qty = 1) {
  const next = cart.map(l => ({ ...l }));
  const line = next.find(l => l.sku === sku);
  if (line) line.qty = Math.min(500, line.qty + qty); else next.push({ sku, qty: Math.max(1, Math.min(500, qty)) });
  return next.filter(l => l.qty > 0);
}
export function cartSet(cart, sku, qty) {
  const q = Math.max(0, Math.min(500, Math.floor(Number(qty) || 0)));
  return cart.map(l => (l.sku === sku ? { ...l, qty: q } : l)).filter(l => l.qty > 0);
}
export function cartLines(cart, items) {
  const bySku = new Map(items.map(i => [i.sku, i]));
  return cart.filter(l => bySku.has(l.sku)).map(l => {
    const i = bySku.get(l.sku);
    return { ...i, qty: l.qty, amountPesewas: i.pricePesewas * l.qty, outOfStock: !canBuy(i) };
  });
}
export const cartTotal = lines => lines.reduce((s, l) => s + l.amountPesewas, 0);

export function referralFromUrl(href) {
  try {
    const code = new URL(href).searchParams.get('ref');
    return code && /^[A-Z0-9]{6,10}$/.test(code.toUpperCase()) ? code.toUpperCase() : '';
  } catch { return ''; }
}

export function normalisePhone(v) {
  let s = String(v || '').replace(/[\s()-]/g, '');
  if (/^0\d{9}$/.test(s)) s = '233' + s.slice(1);
  s = s.replace(/^\+/, '');
  return /^233\d{9}$/.test(s) ? s : '';
}

export function whatsappLink(number, text) {
  return 'https://wa.me/' + number + '?text=' + encodeURIComponent(text);
}

export function requestMessage(kind, { pkg, lines, contact, total, reference, referralCode }) {
  const head = reference ? `Reference ${reference}. ` : '';
  const who = contact?.name ? `My name is ${contact.name}${contact.location ? ', in ' + contact.location : ''}. ` : '';
  const ref = referralCode ? ` Referral code ${referralCode}.` : '';
  if (kind === 'COMPONENTS') {
    const list = lines.map(l => `${l.qty} × ${l.item}`).join('; ');
    return `Hello Hover Consult. ${head}${who}I would like to buy: ${list}. Estimate ${money(total)}.${ref}`;
  }
  const what = kind === 'REDESIGN' ? 'a corrected design for' : kind === 'ENGINEERED' ? 'a quotation for' : 'package';
  const est = total ? ` Estimate ${money(total)}.` : '';
  return `Hello Hover Consult. ${head}${who}I would like ${what} ${pkg.id} (${pkg.load} W, ${pkg.hours} h, ${TYPE_LABEL[pkg.type]}).${est}${ref}`;
}

// Plain-language explanations of each part a customer sees in a diagram.
export const PARTS = [
  { key: 'panel', name: 'Solar panels', text: 'Turn sunlight into DC electricity that charges your batteries and runs your loads during the day.' },
  { key: 'inverter', name: 'Hybrid inverter', text: 'The heart of the system. Converts battery and solar DC into 230V AC for your home, and charges the batteries from solar, grid or generator.' },
  { key: 'battery', name: 'Lithium (LiFePO4) batteries', text: 'Store energy for when the grid is off. A built-in BMS protects each battery from over-charge and over-discharge.' },
  { key: 'ats', name: 'Changeover / ATS', text: 'Switches your supply between grid, generator and inverter automatically, so you never back-feed the grid.' },
  { key: 'spd', name: 'Surge protection (SPD)', text: 'Diverts lightning and grid surges to earth before they reach your inverter and appliances.' },
  { key: 'dcbreaker', name: 'DC breakers and isolators', text: 'Let a technician safely disconnect the panels or batteries, and trip if a DC fault draws too much current.' },
  { key: 'acbreaker', name: 'AC breakers (MCB) and RCD', text: 'Protect each circuit in your distribution board. The RCD trips in milliseconds if current leaks to a person or to earth.' },
  { key: 'busbar', name: 'Bus bar', text: 'A solid copper bar that joins several batteries in parallel with equal cable lengths, so they share load evenly.' },
  { key: 'earthing', name: 'Earthing system', text: 'Earth rod and bonding cable that give fault and surge currents a safe path into the ground.' },
];

export function partsFor(pkg) {
  const keys = new Set(['inverter', 'battery', 'ats', 'spd', 'dcbreaker', 'acbreaker', 'earthing']);
  if (pkg.type === 'BS' || pkg.pvKwp > 0) keys.add('panel');
  const batteries = pkg.lines.filter(l => l.role === 'battery').reduce((s, l) => s + l.qty, 0);
  if (batteries > 1) keys.add('busbar');
  return PARTS.filter(p => keys.has(p.key));
}
