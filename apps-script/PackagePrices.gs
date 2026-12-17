// Live selling prices for components and engineered packages.
//
// How a selling price is found for each SKU (first match wins):
//   1. OWNER_FIXED   - a price the owner fixed (e.g. 15kWh battery GHS24,000, 12kW inverter GHS15,000). The
//                      formula never replaces it. If it falls below cost x (1 + minimum markup) it is flagged.
//   2. SUPPLIER_COST - the current approved supplier cost (Supplier_Prices, filled by the supplier portal once
//                      staff approve) x (1 + markup). Markup = per-SKU markup if set, else the standard markup,
//                      never below the minimum markup. Rounded UP to the whole cedi.
//   3. CATALOGUE     - the existing live price list (pricing workbook Catalog tab), unchanged.
//   4. NO_PRICE      - nothing on file: customers see "price on quotation".
//
// Settings live in Script Property SUPPLIER_SETTINGS (same JSON as the supplier portal): standardMarkup (0.25),
// minMarkup (0.15), skuMarkup {sku: fraction}, fixedPrices {sku: GHS}, costBasis (LATEST | LOWEST | HIGHEST
// across suppliers), showPackagePrices (false until the owner switches it on).
//
// Rules: supplier costs and markups are returned only to OWNER/SUPERVISOR. The customer channel (ppPublic_)
// returns selling prices in whole GHS and nothing else. Live Pricing.gs (33 SKUs / 1,774 lines) is not changed:
// this module only reads its Catalog and Settings and writes two extra tabs (Selling_Prices, Package_Prices).
const PP_VERSION = '1.0.0';
const PP_BASES = ['LATEST', 'LOWEST', 'HIGHEST'];
const PP_NON_ITEMS = ['HC-LAB-RES', 'HC-LAB-INS', 'HC-TAX'];
const PP_CACHE_KEY = 'pp:v1';
const PP_SKU_RE = /^HC-[A-Z0-9-]{2,30}$/;

/* ---------- settings ---------- */
function ppRawSettings_() { try { const s = JSON.parse(prop_('SUPPLIER_SETTINGS') || '{}'); return s && typeof s === 'object' ? s : {}; } catch (e) { return {}; } }
function ppDefaultFixed_() { const o = {}; for (const k of Object.keys(PP_CONFIG_.ownerPrices)) o[k] = PP_CONFIG_.ownerPrices[k].ghs; return o; }
function ppSettings_() {
  const s = ppRawSettings_(), frac = (v, d) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 2 ? v : d);
  const obj = v => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
  return {
    standardMarkup: frac(s.standardMarkup, 0.25), minMarkup: frac(s.minMarkup, 0.15),
    skuMarkup: obj(s.skuMarkup) || {}, fixedPrices: obj(s.fixedPrices) || ppDefaultFixed_(),
    costBasis: PP_BASES.includes(s.costBasis) ? s.costBasis : 'LATEST', showPackagePrices: s.showPackagePrices === true,
    priceStaleDays: Number.isSafeInteger(s.priceStaleDays) ? s.priceStaleDays : 30,
  };
}

/* ---------- arithmetic (integers only) ---------- */
function ppBp_(fraction) { return Math.round(fraction * 10000); }
// cost in pesewas x (1 + bp/10000), rounded up to the whole cedi.
function ppSellGhs_(costPesewas, bp) { return Math.floor((costPesewas * (10000 + bp) + 999999) / 1000000); }

/* ---------- inputs ---------- */
function ppCatalogue_() {
  try {
    const d = pricingData_(), out = {};
    for (const r of d.catalog) if (!PP_NON_ITEMS.includes(String(r[0]))) out[String(r[0])] = { item: String(r[1]), unit: String(r[2]), ghs: typeof r[7] === 'number' && r[7] > 0 ? Math.ceil(r[7] - 1e-9) : null };
    return { items: out, settings: d.settings || {} };
  } catch (e) { return { items: {}, settings: {} }; }
}
// Current approved supplier cost per Hover SKU. Only approved rows ever reach Supplier_Prices.
function ppCosts_(s) {
  if (typeof supRows_ !== 'function') return {};
  const sups = {}, prods = {}, by = {};
  for (const x of supRows_('Suppliers')) sups[x.supplier_id] = x;
  for (const x of supRows_('Supplier_Products')) prods[x.product_id] = x;
  for (const r of supRows_('Supplier_Prices')) {
    const sku = String(r.hover_sku || ''), cost = Number(r.price_pesewas), sup = sups[r.supplier_id], prod = prods[r.product_id];
    if (!sku || r.superseded_at || !Number.isSafeInteger(cost) || cost <= 0) continue;
    if (!sup || sup.status !== 'ACTIVE' || (prod && (prod.status !== 'ACTIVE' || String(prod.hover_sku || '') !== sku))) continue;
    if (r.valid_until && Date.parse(r.valid_until) + 86400000 < Date.now()) continue;
    const seen = String(r.confirmed_at || r.approved_at), stale = (Date.now() - Date.parse(seen)) / 86400000 > s.priceStaleDays;
    (by[sku] = by[sku] || []).push({ costPesewas: cost, supplierId: r.supplier_id, supplierName: String(sup.name), approvedAt: String(r.approved_at), confirmedAt: seen, stale, offers: 0 });
  }
  const out = {};
  for (const sku of Object.keys(by)) {
    const a = by[sku].sort((x, y) => s.costBasis === 'LOWEST' ? x.costPesewas - y.costPesewas : s.costBasis === 'HIGHEST' ? y.costPesewas - x.costPesewas : y.approvedAt.localeCompare(x.approvedAt));
    out[sku] = Object.assign({}, a[0], { offers: a.length });
  }
  return out;
}

/* ---------- engine ---------- */
function ppCompute_() {
  const s = ppSettings_(), cat = ppCatalogue_(), costs = ppCosts_(s), cfg = PP_CONFIG_.items;
  const skus = [...new Set(Object.keys(cfg).concat(Object.keys(cat.items), Object.keys(costs), Object.keys(s.fixedPrices)))].filter(k => !PP_NON_ITEMS.includes(k)).sort();
  const rows = skus.map(sku => {
    const c = costs[sku] || null, fixed = Number.isSafeInteger(s.fixedPrices[sku]) ? s.fixedPrices[sku] : null, catRow = cat.items[sku];
    const skuMk = typeof s.skuMarkup[sku] === 'number' ? s.skuMarkup[sku] : null, markup = Math.max(skuMk != null ? skuMk : s.standardMarkup, s.minMarkup);
    const formula = c ? ppSellGhs_(c.costPesewas, ppBp_(markup)) : null, floor = c ? ppSellGhs_(c.costPesewas, ppBp_(s.minMarkup)) : null;
    let selling = null, source = 'NO_PRICE'; const alerts = [];
    if (fixed != null) { selling = fixed; source = 'OWNER_FIXED'; if (floor != null && fixed < floor) alerts.push('FIXED_BELOW_MINIMUM_MARKUP'); }
    else if (formula != null) { selling = formula; source = 'SUPPLIER_COST'; }
    else if (catRow && catRow.ghs != null) { selling = catRow.ghs; source = 'CATALOGUE'; }
    if (c && c.stale) alerts.push('SUPPLIER_COST_STALE');
    const info = cfg[sku] || [catRow ? catRow.item : '', catRow ? catRow.unit : '', ''];
    return {
      sku, item: info[0], unit: info[1], cls: info[2], sellingGhs: selling, source, alerts,
      costPesewas: c ? c.costPesewas : null, supplier: c ? c.supplierName : '', supplierOffers: c ? c.offers : 0,
      costUpdatedAt: c ? c.confirmedAt : '', markup, markupSource: skuMk != null ? 'SKU' : 'STANDARD',
      formulaGhs: formula, minimumGhs: floor, fixedGhs: fixed,
      actualMarkup: c && selling != null ? Math.round((selling * 100 / c.costPesewas - 1) * 10000) / 10000 : null,
    };
  });
  const price = {}; for (const r of rows) if (r.sellingGhs != null) price[r.sku] = r.sellingGhs;
  const rate = k => { const v = cat.settings[k]; return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1 ? v : null; };
  const inst = rate('Installation'), instI = rate('Institutional installation'), tax = rate('Tax');
  const packages = Object.keys(PP_CONFIG_.boq).sort().map(id => {
    const lines = PP_CONFIG_.boq[id], missing = lines.filter(l => price[l[0]] == null).map(l => l[0]);
    const materials = missing.length ? null : lines.reduce((a, l) => a + Math.ceil(price[l[0]] * l[1] - 1e-9), 0);
    const total = r => (materials == null || r == null ? null : materials + Math.round(materials * r)); // materials + installation, excl. tax (as the Solar Mall shows)
    return { packageId: id, lines: lines.length, missing, materialsGhs: materials, residentialGhs: total(inst), institutionalGhs: total(instI), complete: materials != null && inst != null && instI != null };
  });
  return { version: PP_VERSION, computedAt: new Date().toISOString(), settings: s, rows, price, packages, rates: { installation: inst, institutionalInstallation: instI, tax } };
}

/* ---------- customer-safe outputs (cached) ---------- */
function ppPublic_() {
  const c = CacheService.getScriptCache(), hit = c.get(PP_CACHE_KEY);
  if (hit) { try { return JSON.parse(hit); } catch (e) { /* recompute */ } }
  const r = ppCompute_(), pk = {};
  if (r.settings.showPackagePrices) for (const p of r.packages) if (p.complete) pk[p.packageId] = { residential: p.residentialGhs, institutional: p.institutionalGhs };
  const out = { currency: 'GHS', updatedAt: r.computedAt, components: r.price, packagePrices: r.settings.showPackagePrices, packages: pk, stock: ppStockSafe_(),
    note: 'Selling prices in whole Ghana cedis. Package prices include installation and exclude tax. Delivery and site conditions are confirmed in your quotation.' };
  try { c.put(PP_CACHE_KEY, JSON.stringify(out), 600); } catch (e) { /* too large for cache: serve uncached */ }
  return out;
}
// {sku: {status}} from approved supplier stock (Suppliers.gs). Never throws; {} when suppliers are not set up.
function ppStockSafe_() { try { return typeof supPublicStock_ === 'function' ? supPublicStock_() : {}; } catch (e) { return {}; } }
// {sku: GHS} for other modules (recommendation ranking). Never throws.
function ppSellingMapSafe_() { try { return ppPublic_().components; } catch (e) { return {}; } }
function ppPackagePriceSafe_(packageId) { try { const p = ppPublic_(); return p.packages[packageId] || null; } catch (e) { return null; } }

/* ---------- workbook tabs (pricing workbook; staff only) ---------- */
function ppWriteTab_(name, header, rows) {
  const d = pricingDb_(); let s = d.getSheetByName(name); if (!s) s = d.insertSheet(name);
  s.clearContents(); const all = [header].concat(rows.map(r => r.map(v => safeCell_(v == null ? '' : v))));
  s.getRange(1, 1, all.length, header.length).setValues(all); s.setFrozenRows(1); return all.length - 1;
}
function ppPublishSheets_(r) {
  r = r || ppCompute_();
  const a = ppWriteTab_('Selling_Prices', ['sku', 'item', 'unit', 'selling_ghs', 'price_source', 'supplier', 'supplier_cost_ghs', 'markup_pct', 'markup_source', 'minimum_selling_ghs', 'owner_fixed_ghs', 'cost_updated_at', 'alerts', 'refreshed_at'],
    r.rows.map(x => [x.sku, x.item, x.unit, x.sellingGhs, x.source, x.supplier, x.costPesewas == null ? '' : x.costPesewas / 100, Math.round(x.markup * 1000) / 10, x.markupSource, x.minimumGhs, x.fixedGhs, x.costUpdatedAt, x.alerts.join(' '), r.computedAt]));
  const b = ppWriteTab_('Package_Prices', ['package_id', 'materials_ghs', 'residential_excl_tax_ghs', 'institutional_excl_tax_ghs', 'status', 'skus_without_price', 'refreshed_at'],
    r.packages.map(p => [p.packageId, p.materialsGhs, p.residentialGhs, p.institutionalGhs, p.complete ? 'PRICED' : 'INCOMPLETE', p.missing.join(' '), r.computedAt]));
  return { sellingPrices: a, packagePrices: b, refreshedAt: r.computedAt };
}
// Call after anything that can move a price (supplier approval, markup change). Never throws.
function ppChanged_() {
  try { CacheService.getScriptCache().remove(PP_CACHE_KEY); } catch (e) { /* ignore */ }
  try { return ppPublishSheets_(); } catch (e) { console.log('pp publish: ' + e.message); return null; }
}

/* ---------- owner settings ---------- */
function ppPct_(v, min, max) { const n = Number(v); if (typeof v !== 'number' || !Number.isFinite(n) || n < min || n > max) fail_('INVALID_INPUT'); return Math.round(n * 100) / 10000; }
function ppSettingsSave_(p, u) {
  const known = new Set(ppCompute_().rows.map(r => r.sku));
  const raw = ppRawSettings_(), cur = ppSettings_(), next = Object.assign({}, raw);
  next.standardMarkup = p.standardMarkupPct !== undefined ? ppPct_(p.standardMarkupPct, 0, 200) : cur.standardMarkup;
  next.minMarkup = p.minMarkupPct !== undefined ? ppPct_(p.minMarkupPct, 0, 100) : cur.minMarkup;
  if (next.standardMarkup < next.minMarkup) fail_('INVALID_INPUT');
  const sku = k => { if (!PP_SKU_RE.test(k) || !known.has(k)) fail_('INVALID_INPUT'); return k; };
  const sm = Object.assign({}, cur.skuMarkup);
  if (p.skuMarkupPct !== undefined) {
    if (!p.skuMarkupPct || typeof p.skuMarkupPct !== 'object' || Object.keys(p.skuMarkupPct).length > 100) fail_('INVALID_INPUT');
    for (const k of Object.keys(p.skuMarkupPct)) { sku(k); const v = p.skuMarkupPct[k]; if (v === null) delete sm[k]; else sm[k] = ppPct_(v, 0, 200); }
  }
  for (const k of Object.keys(sm)) if (sm[k] < next.minMarkup) fail_('INVALID_INPUT');
  next.skuMarkup = sm;
  const fx = Object.assign({}, cur.fixedPrices);
  if (p.fixedPricesGhs !== undefined) {
    if (!p.fixedPricesGhs || typeof p.fixedPricesGhs !== 'object' || Object.keys(p.fixedPricesGhs).length > 100) fail_('INVALID_INPUT');
    for (const k of Object.keys(p.fixedPricesGhs)) { sku(k); const v = p.fixedPricesGhs[k]; if (v === null) delete fx[k]; else { if (!Number.isSafeInteger(v) || v < 1 || v > 10000000) fail_('INVALID_INPUT'); fx[k] = v; } }
  }
  next.fixedPrices = fx;
  if (p.costBasis !== undefined) { if (!PP_BASES.includes(p.costBasis)) fail_('INVALID_INPUT'); next.costBasis = p.costBasis; }
  if (p.showPackagePrices !== undefined) { if (typeof p.showPackagePrices !== 'boolean') fail_('INVALID_INPUT'); next.showPackagePrices = p.showPackagePrices; }
  PropertiesService.getScriptProperties().setProperty('SUPPLIER_SETTINGS', JSON.stringify(next));
  const pick = o => ({ standardMarkup: o.standardMarkup, minMarkup: o.minMarkup, skuMarkup: o.skuMarkup, fixedPrices: o.fixedPrices, costBasis: o.costBasis, showPackagePrices: o.showPackagePrices });
  if (typeof supAudit_ === 'function') supAudit_(u.user_id, 'SELLING_PRICE_SETTINGS_CHANGED', 'settings', pick(cur), pick(next));
  ppChanged_();
  return ppSettings_();
}

/* ---------- exports (customer-safe: selling prices only) ---------- */
function ppCsv_(rows) { return rows.map(r => r.map(v => { const t = v == null ? '' : String(v); return /[",\n]/.test(t) || /^[=+@-]/.test(t) ? '"' + (/^[=+@-]/.test(t) ? "'" : '') + t.replace(/"/g, '""') + '"' : t; }).join(',')).join('\n') + '\n'; }
function ppExport_(kind) {
  const r = ppCompute_(), day = r.computedAt.slice(0, 10);
  if (kind === 'components') return { filename: 'selling_prices_' + day + '.csv', csv: ppCsv_([['sku', 'item', 'unit', 'selling_price_ghs', 'price_source', 'date']].concat(r.rows.filter(x => x.sellingGhs != null).map(x => [x.sku, x.item, x.unit, x.sellingGhs, x.source, day]))) };
  if (kind === 'packages') return { filename: 'approved_package_prices_' + day + '.csv', csv: ppCsv_([['package_id', 'materials_ghs', 'residential_excl_tax_ghs', 'institutional_excl_tax_ghs', 'status', 'skus_without_price', 'date']].concat(r.packages.map(p => [p.packageId, p.materialsGhs, p.residentialGhs, p.institutionalGhs, p.complete ? 'PRICED' : 'INCOMPLETE', p.missing.join(' '), day]))) };
  fail_('INVALID_INPUT');
}

/* ---------- staff console routing (route_ 'price.*') ---------- */
function priceAdminRoute_(r) {
  const p = r.payload || {}, adm = () => requireRole_(r.identity, ['OWNER', 'SUPERVISOR']), owner = () => requireRole_(r.identity, ['OWNER']);
  switch (r.operation) {
    case 'price.table': { adm(); const x = ppCompute_(); return { version: x.version, computedAt: x.computedAt, settings: x.settings, rows: x.rows, rates: x.rates,
      packages: { total: x.packages.length, priced: x.packages.filter(q => q.complete).length, list: x.packages } }; }
    case 'price.settings.save': { const u = owner(); return lock_(() => ppSettingsSave_(p, u)); }
    case 'price.publish': { owner(); CacheService.getScriptCache().remove(PP_CACHE_KEY); return ppPublishSheets_(); }
    case 'price.export': adm(); return ppExport_(p.kind);
    default: fail_('NOT_IMPLEMENTED');
  }
}
