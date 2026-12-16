// Supplier portal helpers: money parsing, CSV, XLSX reading (real openpyxl files) and bulk-row validation.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ghsToPesewas, parseCsv, toCsv, templateCsv, readXlsx, rowsToItems, toIsoDate, pickCategory, pickStock, TEMPLATE_COLUMNS, stripMeta } from '../customer-app/assets/supplier-lib.mjs';
const out = [];const t = async (n, f) => { await f(); out.push(n); };
const buf = p => { const b = readFileSync(p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };

await t('money and field parsing', () => {
  assert.equal(ghsToPesewas('6,500.50'), 650050); assert.equal(ghsToPesewas('GH¢ 9,800'), 980000); assert.equal(ghsToPesewas(6500.5), 650050);
  for (const bad of ['', 'abc', '-5', '1.234', '0']) assert.equal(ghsToPesewas(bad), null, bad);
  assert.equal(toIsoDate('15/01/2027'), '2027-01-15'); assert.equal(toIsoDate(46418), '2027-01-31'); assert.equal(toIsoDate('2027-1-5'), '2027-01-05'); assert.equal(toIsoDate('soon'), null);
  assert.equal(pickCategory('Solar panel'), 'PANEL'); assert.equal(pickCategory('batteries'), 'BATTERY'); assert.equal(pickCategory('Gadget'), '');
  assert.equal(pickStock('In stock'), 'IN_STOCK'); assert.equal(pickStock('out_of_stock'), 'OUT_OF_STOCK'); assert.equal(pickStock('maybe'), '');
});
await t('CSV round trip, quotes, semicolons and formula-safe cells', () => {
  const rows = parseCsv('﻿a,b\r\n"x, y","say ""hi"""\n1;2\n\n');
  assert.deepEqual(rows, [['a', 'b'], ['x, y', 'say "hi"'], ['1', '2']]);
  assert.equal(toCsv([['=SUM(1)', 'ok']]), `"'=SUM(1)",ok\r\n`);
  assert.deepEqual(parseCsv(templateCsv())[0], TEMPLATE_COLUMNS.map(c => c[1]));
});
await t('XLSX template reads the Items sheet (headers only) and the Hover list has no prices', async () => {
  const rows = await readXlsx(buf('customer-app/templates/Hover_Supplier_Price_List_Template.xlsx'));
  assert.deepEqual(rows, [TEMPLATE_COLUMNS.map(c => c[1])]);
  const hover = await readXlsx(buf('customer-app/templates/Hover_Supplier_Price_List_Template.xlsx'), 'Hover items');
  assert.deepEqual(hover[0], ['Hover item code', 'Hover item name', 'Unit']); assert.ok(hover.length > 20); assert.ok(hover.every(r => r.length <= 3));
});
await t('Filled XLSX -> validated items: new, update-by-code, row errors', async () => {
  const rows = await readXlsx(buf('tests/fixtures/supplier-filled.xlsx'));
  const products = [{ productId: 'p-exist', supplierSku: 'EXIST-1', name: 'Existing panel', status: 'ACTIVE' }];
  const catalogue = [{ sku: 'HC-INV-5K48' }, { sku: 'HC-BAT-512-48' }];
  const { items, errors } = rowsToItems(rows, { products, catalogue });
  assert.equal(items.length, 3); assert.equal(errors.length, 1);
  const [a, b, c] = items.map(stripMeta);
  assert.deepEqual(a, { supplierSku: 'DY-5K', name: 'Deye 5kW 48V hybrid inverter', category: 'INVERTER', unit: 'Unit', brand: 'Deye', model: 'SUN-5K', specs: '5kW, 48V', pricePesewas: 650050, stockStatus: 'IN_STOCK', stockQty: 12, leadDays: 2, warrantyMonths: 60, moq: 1, priceValidUntil: '2027-01-31', hoverSku: 'HC-INV-5K48', notes: 'Fast seller' });
  assert.equal(b.category, 'BATTERY'); assert.equal(b.pricePesewas, 980000); assert.equal(b.stockStatus, 'OUT_OF_STOCK'); assert.equal(b.stockQty, 0); assert.equal(b.replenishOn, '2027-01-15');
  assert.deepEqual(c, { productId: 'p-exist', supplierSku: 'EXIST-1', pricePesewas: 700000, stockStatus: 'LOW_STOCK', stockQty: 3 });
  assert.match(errors[0].message, /^BAD-1: item name is missing; category not recognised.*price must be.*stock status must be.*quantity must be.*restock date.*HC-NOPE not found/);
  assert.equal(errors[0].row, 4);
});
await t('Unknown header row and duplicate codes are reported', () => {
  assert.match(rowsToItems([['foo', 'bar'], ['1', '2']]).errors[0].message, /Header row not recognised/);
  const h = TEMPLATE_COLUMNS.map(c => c[1]), row = ['X1', 'Thing', 'Cable', '', '', '', 'm', '10', '', 'In stock', '5'];
  const r = rowsToItems([h, row, row]); assert.equal(r.items.length, 1); assert.match(r.errors[0].message, /appears twice/);
});
await t('Price book: blank pre-listed lines skipped, filled lines load, re-upload updates instead of duplicating', async () => {
  const catalogue = JSON.parse(readFileSync('customer-app/data/catalogue.json', 'utf8')).items.map(i => ({ sku: i.sku }));
  const blank = await readXlsx(buf('customer-app/templates/Hover_Supplier_Price_Book_Template.xlsx'));
  assert.ok(blank.length > 30); assert.deepEqual(rowsToItems(blank, { catalogue }), { items: [], errors: [] });
  const sheets = ['Instructions', 'Supplier details', 'Summary'];
  for (const s of sheets) assert.ok((await readXlsx(buf('customer-app/templates/Hover_Supplier_Price_Book_Template.xlsx'), s)).length > 3, s);
  const rows = await readXlsx(buf('tests/fixtures/supplier-pricebook-filled.xlsx'));
  const first = rowsToItems(rows, { catalogue });
  assert.equal(first.errors.length, 0); assert.equal(first.items.length, 4); assert.ok(first.items.every(i => !i._update));
  const [bat, inv, ats, extra] = first.items.map(stripMeta);
  assert.deepEqual(inv, { supplierSku: '', name: '5kW 48V hybrid inverter', category: 'INVERTER', unit: 'Unit', brand: '', model: '', specs: '48V hybrid inverter, 5kW rated AC output, PV input at least 6,200W', pricePesewas: 100000, stockStatus: 'IN_STOCK', stockQty: 10, leadDays: 3, priceValidUntil: '2027-03-31', hoverSku: 'HC-INV-5K48' });
  assert.equal(bat.pricePesewas, 200050); assert.equal(bat.brand, 'TestBrand');
  assert.equal(ats.stockStatus, 'OUT_OF_STOCK'); assert.equal(ats.hoverSku, undefined); assert.equal(extra.name, '560W solar panel'); assert.equal(extra.leadDays, undefined);
  // second upload: products created from the first one, one mapped to a Hover code, one only by name
  const products = [{ productId: 'p-inv', supplierSku: '', hoverSku: 'HC-INV-5K48', name: 'Inverter (renamed)', status: 'ACTIVE' },
    { productId: 'p-ats', supplierSku: '', hoverSku: '', name: 'Automatic changeover / ATS', status: 'ACTIVE' },
    { productId: 'p-a', supplierSku: '', hoverSku: 'HC-BAT-1500-48', name: 'A', status: 'ACTIVE' }, { productId: 'p-b', supplierSku: '', hoverSku: 'HC-BAT-1500-48', name: 'B', status: 'ACTIVE' }];
  const again = rowsToItems(rows, { products, catalogue });
  assert.equal(again.errors.length, 0);
  assert.deepEqual(again.items.map(i => [i._update, i.productId || null]), [[false, null], [true, 'p-inv'], [true, 'p-ats'], [false, null]]); // two battery matches: ambiguous, stays new
});
console.log(out.map(n => 'PASS: ' + n).join('\n'));
