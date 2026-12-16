// Solar Mall: live selling prices (portal.prices) overlay the static price files safely.
import assert from 'node:assert/strict';
import { applyLivePrices, estimate, cartLines, cartTotal } from '../customer-app/assets/lib.mjs';

const catalogue = { items: [{ sku: 'HC-INV-5K48', item: '5kW', unit: 'Unit', pricePesewas: 900000 }, { sku: 'HC-PV-600', item: '600W', unit: 'Unit', pricePesewas: 130000 }] };
const packages = { packages: [{ id: 'HC-500-4H-B', load: 500, hours: 4, type: 'B' }, { id: 'HC-500-4H-BS', load: 500, hours: 4, type: 'BS' }] };

// no / bad response: unchanged
for (const bad of [null, undefined, 'x', { currency: 'USD', components: { 'HC-INV-5K48': 1 } }]) {
  const r = applyLivePrices(catalogue, packages, bad);
  assert.equal(r.catalogue, catalogue); assert.equal(r.packages, packages);
}
const live = { currency: 'GHS', components: { 'HC-INV-5K48': 7250, 'HC-PV-600': -5 }, packagePrices: false, packages: { 'HC-500-4H-B': { residential: 30000, institutional: 31000 } } };
let r = applyLivePrices(catalogue, packages, live);
assert.equal(r.catalogue.items[0].pricePesewas, 725000); // GHS -> pesewas
assert.equal(r.catalogue.items[1].pricePesewas, 130000); // invalid live value ignored
assert.equal(catalogue.items[0].pricePesewas, 900000); // input not mutated
assert.equal(estimate(r.packages.packages[0], 'residential'), null); // package prices switched off
assert.equal(cartTotal(cartLines([{ sku: 'HC-INV-5K48', qty: 2 }], r.catalogue.items)), 1450000);
r = applyLivePrices(catalogue, packages, { ...live, packagePrices: true });
assert.deepEqual(estimate(r.packages.packages[0], 'institutional'), { total: 3100000 });
assert.equal(estimate(r.packages.packages[1], 'residential'), null); // no live price for this one
console.log('live prices (Solar Mall): OK');

// Stock flags: live supplier stock, static fallback, and unknown stock never blocks a purchase.
{
  const { stockOf, canBuy, stockLabel } = await import('../customer-app/assets/lib.mjs');
  const s = applyLivePrices(catalogue, packages, { currency: 'GHS', components: {}, stock: { 'HC-INV-5K48': { status: 'OUT_OF_STOCK' }, 'HC-PV-600': { status: 'ON_ORDER', leadDays: 5 }, 'HC-X': { status: 'BOGUS' } } });
  assert.equal(stockOf(s.catalogue.items[0]), 'OUT_OF_STOCK'); assert.equal(canBuy(s.catalogue.items[0]), false);
  assert.equal(stockLabel(s.catalogue.items[1]), 'On order · about 5 days'); assert.equal(canBuy(s.catalogue.items[1]), true);
  assert.equal(stockOf(catalogue.items[0]), ''); assert.equal(canBuy(catalogue.items[0]), true); // input not mutated; unknown = buyable
  assert.equal(canBuy({ sku: 'A', stockQty: 0 }), false); assert.equal(canBuy({ sku: 'A', stockQty: 3 }), true); // static file fallback
  assert.equal(stockOf(applyLivePrices(catalogue, packages, { currency: 'GHS', stock: { 'HC-INV-5K48': { status: 'BOGUS' } } }).catalogue.items[0]), '');
  const lines = cartLines([{ sku: 'HC-INV-5K48', qty: 1 }, { sku: 'HC-PV-600', qty: 2 }], s.catalogue.items);
  assert.deepEqual(lines.map(l => l.outOfStock), [true, false]);
  console.log('stock flags (Solar Mall): OK');
}
