// PackagePrices.gs: selling price = approved supplier cost x (1 + markup), owner-fixed prices win, catalogue fallback,
// customer channel free of costs/markups, owner-only settings with validation, workbook tabs, CSV export, and the
// recommendation's customerPrice switch. Runs against in-memory stand-ins for Sheets, Cache and Properties.
const assert = require('node:assert/strict'), vm = require('node:vm'), fs = require('node:fs'), path = require('node:path');
const dir = path.join(__dirname, '..', 'apps-script');
const results = []; const check = (name, fn) => { cache.clear(); fn(); results.push(name); };

const props = new Map(), cache = new Map(), audits = [], tabs = new Map();
let sup = {}, catalog = [];
const DAY = 86400000, iso = daysAgo => new Date(Date.now() - daysAgo * DAY).toISOString();
function tab() { let rows = []; return { get rows() { return rows; }, clearContents: () => { rows = []; }, setFrozenRows: () => {}, getRange: () => ({ setValues: v => { rows = v.map(r => r.slice()); } }) }; }
const ctx = {
  Date, JSON, Math, Number, String, Object, Array, Set, Map, isNaN, console: { log: () => {} },
  prop_: k => props.get(k) || '', fail_: x => { throw Error(x); }, lock_: f => f(), safeCell_: v => v,
  PropertiesService: { getScriptProperties: () => ({ setProperty: (k, v) => props.set(k, v) }) },
  CacheService: { getScriptCache: () => ({ get: k => cache.get(k) || null, put: (k, v) => cache.set(k, v), remove: k => cache.delete(k) }) },
  supRows_: name => (sup[name] || []).map(r => Object.assign({}, r)),
  supAudit_: (...a) => audits.push(a),
  pricingData_: () => ({ catalog, settings: { Installation: 0.1, 'Institutional installation': 0.15, Tax: 0.2 } }),
  pricingDb_: () => ({ getSheetByName: n => tabs.get(n) || null, insertSheet: n => { const t = tab(); tabs.set(n, t); return t; } }),
  requireRole_: (i, roles) => { if (!i || !roles.includes(i.role)) throw Error('FORBIDDEN'); return { user_id: 'u-' + i.role, role: i.role }; },
};
vm.createContext(ctx);
for (const f of ['PackagePriceConfig.gs', 'PackagePrices.gs', 'RecommendationConfig.gs', 'Recommendation.gs']) vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx);
vm.runInContext('this.PP_CONFIG_ = PP_CONFIG_;', ctx);
const deq = (a, b, m) => assert.equal(JSON.stringify(a), JSON.stringify(b), m);
const route = (role, operation, payload = {}) => ctx.priceAdminRoute_({ operation, payload, identity: role ? { role } : null });
const row = (sku, r) => route('OWNER', 'price.table').rows.find(x => x.sku === sku);

function reset() {
  props.clear(); audits.length = 0; tabs.clear();
  catalog = [['HC-PV-600', '600W panel', 'Unit', 1300, 0, 0, 1300, 1300, 'Hardware'], ['HC-BAT-512-48', '5.12 Kwh 48v LiFePO4 battery', 'Unit', 12000, 0, 0, 12000, 12000, 'Hardware'],
    ['HC-LAB-RES', 'Installation', 'Job', 0.1, 0, 0, 0.1, 0.1, 'Service']];
  sup = {
    Suppliers: [{ supplier_id: 'S1', name: 'Acme Solar', status: 'ACTIVE' }, { supplier_id: 'S2', name: 'Beta Energy', status: 'ACTIVE' }, { supplier_id: 'S3', name: 'Gone Ltd', status: 'SUSPENDED' }],
    Supplier_Products: [{ product_id: 'P1', supplier_id: 'S1', hover_sku: 'HC-INV-5K48', status: 'ACTIVE' }, { product_id: 'P2', supplier_id: 'S2', hover_sku: 'HC-INV-5K48', status: 'ACTIVE' },
      { product_id: 'P3', supplier_id: 'S1', hover_sku: 'HC-INV-12K48', status: 'ACTIVE' }, { product_id: 'P4', supplier_id: 'S3', hover_sku: 'HC-BAT-1024-48', status: 'ACTIVE' },
      { product_id: 'P5', supplier_id: 'S1', hover_sku: 'HC-PV-720', status: 'ACTIVE' }],
    Supplier_Prices: [
      { price_id: 'old', supplier_id: 'S1', product_id: 'P1', hover_sku: 'HC-INV-5K48', price_pesewas: 500000, approved_at: iso(20), superseded_at: iso(3) },
      { price_id: 'a', supplier_id: 'S1', product_id: 'P1', hover_sku: 'HC-INV-5K48', price_pesewas: 600000, approved_at: iso(3), confirmed_at: iso(3), superseded_at: '' },
      { price_id: 'b', supplier_id: 'S2', product_id: 'P2', hover_sku: 'HC-INV-5K48', price_pesewas: 560000, approved_at: iso(5), confirmed_at: iso(5), superseded_at: '' },
      { price_id: 'c', supplier_id: 'S1', product_id: 'P3', hover_sku: 'HC-INV-12K48', price_pesewas: 1300000, approved_at: iso(1), superseded_at: '' },
      { price_id: 'd', supplier_id: 'S3', product_id: 'P4', hover_sku: 'HC-BAT-1024-48', price_pesewas: 1600000, approved_at: iso(1), superseded_at: '' },
      { price_id: 'e', supplier_id: 'S1', product_id: 'P5', hover_sku: 'HC-PV-720', price_pesewas: 123456, approved_at: iso(40), superseded_at: '' },
    ],
  };
}

check('cost x 1.25 rounded up to the cedi; latest approved cost by default; superseded rows ignored', () => {
  reset();
  const r = row('HC-INV-5K48');
  assert.equal(r.source, 'SUPPLIER_COST'); assert.equal(r.costPesewas, 600000); assert.equal(r.supplier, 'Acme Solar'); assert.equal(r.supplierOffers, 2);
  assert.equal(r.sellingGhs, 7500); // 6,000 x 1.25
  const pv = row('HC-PV-720'); assert.equal(pv.sellingGhs, 1544); // 1,234.56 x 1.25 = 1,543.2 -> 1,544
  deq([...pv.alerts], ['SUPPLIER_COST_STALE']); // 40 days > 30-day price stale limit
});

check('owner-fixed prices win over the formula and are flagged only if below the minimum markup', () => {
  reset();
  const r = row('HC-INV-12K48');
  assert.equal(r.source, 'OWNER_FIXED'); assert.equal(r.sellingGhs, 15000); assert.equal(r.formulaGhs, 16250); deq([...r.alerts], []);
  sup.Supplier_Prices.find(x => x.price_id === 'c').price_pesewas = 1400000; // 14,000 x 1.15 = 16,100 > 15,000
  const r2 = row('HC-INV-12K48'); assert.equal(r2.sellingGhs, 15000); deq([...r2.alerts], ['FIXED_BELOW_MINIMUM_MARKUP']);
  assert.equal(row('HC-BAT-1500-48').sellingGhs, 24000); // owner price with no supplier cost yet
});

check('suspended suppliers, expired prices and products moved to another SKU are ignored', () => {
  reset();
  assert.equal(row('HC-BAT-1024-48').source, 'NO_PRICE'); // only offer is from a suspended supplier
  sup.Supplier_Prices.find(x => x.price_id === 'a').valid_until = new Date(Date.now() - 3 * DAY).toISOString().slice(0, 10);
  assert.equal(row('HC-INV-5K48').costPesewas, 560000); // falls back to the second supplier's current price
  sup.Supplier_Products.find(x => x.product_id === 'P2').hover_sku = 'HC-INV-10K48';
  assert.equal(row('HC-INV-5K48').source, 'NO_PRICE');
});

check('cost basis LOWEST / HIGHEST picks across suppliers', () => {
  reset();
  route('OWNER', 'price.settings.save', { costBasis: 'LOWEST' }); assert.equal(row('HC-INV-5K48').sellingGhs, 7000); // 5,600 x 1.25
  route('OWNER', 'price.settings.save', { costBasis: 'HIGHEST' }); assert.equal(row('HC-INV-5K48').sellingGhs, 7500);
});

check('per-SKU markup and standard markup changes flow through; never below the minimum', () => {
  reset();
  route('OWNER', 'price.settings.save', { standardMarkupPct: 30, skuMarkupPct: { 'HC-PV-720': 20 } });
  assert.equal(row('HC-INV-5K48').sellingGhs, 7800); // 6,000 x 1.30
  const pv = row('HC-PV-720'); assert.equal(pv.markupSource, 'SKU'); assert.equal(pv.sellingGhs, 1482); // 1,234.56 x 1.2 = 1,481.47 -> 1,482
  assert.throws(() => route('OWNER', 'price.settings.save', { minMarkupPct: 22 }), /INVALID_INPUT/); // SKU markup 20% < new minimum
  route('OWNER', 'price.settings.save', { skuMarkupPct: { 'HC-PV-720': null } });
  assert.equal(row('HC-PV-720').markupSource, 'STANDARD');
  const saved = JSON.parse(props.get('SUPPLIER_SETTINGS')); assert.equal(saved.standardMarkup, 0.3); deq(saved.skuMarkup, {});
});

check('settings: owner only, validated, audited, preserve supplier-portal keys', () => {
  reset(); props.set('SUPPLIER_SETTINGS', JSON.stringify({ staleDays: 9, trigger: { enabled: true } }));
  assert.throws(() => route('SUPERVISOR', 'price.settings.save', { standardMarkupPct: 10 }), /FORBIDDEN/);
  assert.throws(() => route('FINANCE', 'price.table'), /FORBIDDEN/);
  for (const bad of [{ standardMarkupPct: 10 }, { standardMarkupPct: '25' }, { minMarkupPct: -1 }, { fixedPricesGhs: { 'HC-NOPE-1': 100 } }, { fixedPricesGhs: { 'HC-INV-5K48': 1.5 } },
    { skuMarkupPct: { 'HC-INV-5K48': 5 } }, { costBasis: 'CHEAPEST' }, { showPackagePrices: 'yes' }])
    assert.throws(() => route('OWNER', 'price.settings.save', bad), /INVALID_INPUT/, JSON.stringify(bad));
  route('OWNER', 'price.settings.save', { fixedPricesGhs: { 'HC-INV-5K48': 7100, 'HC-INV-12K48': null } });
  assert.equal(row('HC-INV-5K48').sellingGhs, 7100); assert.equal(row('HC-INV-12K48').sellingGhs, 16250); // fixed price removed -> formula
  const saved = JSON.parse(props.get('SUPPLIER_SETTINGS')); assert.equal(saved.staleDays, 9); assert.equal(saved.trigger.enabled, true);
  assert.equal(audits.at(-1)[1], 'SELLING_PRICE_SETTINGS_CHANGED');
  assert.ok(tabs.get('Selling_Prices').rows.length > 30 && tabs.get('Package_Prices').rows.length === 169); // workbook tabs refreshed
});

check('catalogue fallback keeps today\'s price list for items without a supplier cost', () => {
  reset();
  const pv = row('HC-PV-600'); assert.equal(pv.source, 'CATALOGUE'); assert.equal(pv.sellingGhs, 1300);
  assert.ok(!route('OWNER', 'price.table').rows.some(r => ['HC-LAB-RES', 'HC-LAB-INS', 'HC-TAX'].includes(r.sku)));
});

check('customer channel: selling prices only, package prices only when switched on and complete', () => {
  reset();
  let pub = ctx.ppPublic_(); const text = JSON.stringify(pub);
  for (const w of ['cost', 'Cost', 'markup', 'Markup', 'supplier', 'Acme', '600000', 'pesewa']) assert.ok(!text.includes(w), 'leaks ' + w);
  assert.equal(pub.components['HC-INV-5K48'], 7500); assert.equal(pub.packagePrices, false); deq(pub.packages, {});
  // price every BoQ SKU, then switch package prices on
  const all = new Set(Object.values(ctx.PP_CONFIG_.boq).flat().map(l => l[0]));
  catalog = [...all].map(s => [s, s, 'Unit', 100, 0, 0, 100, 100, 'Hardware']);
  route('OWNER', 'price.settings.save', { showPackagePrices: true });
  pub = ctx.ppPublic_();
  assert.equal(Object.keys(pub.packages).length, 168);
  const id = 'HC-500-4H-B', lines = ctx.PP_CONFIG_.boq[id], m = lines.reduce((a, l) => a + Math.ceil(pub.components[l[0]] * l[1]), 0);
  deq(pub.packages[id], { residential: m + Math.round(m * 0.1), institutional: m + Math.round(m * 0.15) });
  assert.ok(cache.has('pp:v1'));
  // a missing price makes the package incomplete -> hidden from customers
  catalog = catalog.filter(r => r[0] !== 'HC-PRO-ATS'); cache.clear();
  deq(ctx.ppPublic_().packages, {});
});

check('recommendation returns customerPrice only when package prices are on', () => {
  reset();
  let r = ctx.portalRecommend_({ loadW: 450, hours: 4, type: 'B' });
  assert.equal(r.packageId, 'HC-500-4H-B'); assert.equal(r.customerPrice, null);
  const all = new Set(Object.values(ctx.PP_CONFIG_.boq).flat().map(l => l[0]));
  catalog = [...all].map(s => [s, s, 'Unit', 100, 0, 0, 100, 100, 'Hardware']);
  route('OWNER', 'price.settings.save', { showPackagePrices: true });
  r = ctx.portalRecommend_({ loadW: 450, hours: 4, type: 'B' });
  assert.ok(Number.isSafeInteger(r.customerPrice.residentialGhs) && r.customerPrice.packageId === 'HC-500-4H-B');
  assert.ok(!/cost|markup|supplier/i.test(JSON.stringify(r.customerPrice) + r.priceNote));
});

check('CSV exports carry selling prices only', () => {
  reset();
  const c = route('SUPERVISOR', 'price.export', { kind: 'components' });
  assert.match(c.filename, /^selling_prices_\d{4}-\d{2}-\d{2}\.csv$/);
  assert.equal(c.csv.split('\n')[0], 'sku,item,unit,selling_price_ghs,price_source,date');
  assert.ok(!/600000|Acme/.test(c.csv)); assert.ok(c.csv.includes('HC-INV-5K48'));
  const p = route('OWNER', 'price.export', { kind: 'packages' });
  assert.equal(p.csv.trim().split('\n').length, 169);
  assert.throws(() => route('OWNER', 'price.export', { kind: 'costs' }), /INVALID_INPUT/);
});

check('generated config has no costs', () => {
  const src = fs.readFileSync(path.join(dir, 'PackagePriceConfig.gs'), 'utf8');
  assert.ok(!/procurement|cost|Menshark|SUP-MEN/i.test(src.split('\n').slice(2).join('\n')));
  assert.equal(Object.keys(ctx.PP_CONFIG_.boq).length, 168);
});

console.log('package prices: ' + results.length + ' checks OK');
