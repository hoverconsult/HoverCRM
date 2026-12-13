// Customer data matches the approved BoQ and carries no internal cost data; lib helpers behave.
import assert from 'node:assert/strict';import fs from 'node:fs';
import * as L from '../customer-app/assets/lib.mjs';
const P=JSON.parse(fs.readFileSync(new URL('../customer-app/data/packages.json',import.meta.url))).packages;
const C=JSON.parse(fs.readFileSync(new URL('../customer-app/data/catalogue.json',import.meta.url))).items;
const fx=JSON.parse(fs.readFileSync(new URL('./pricing-fixture.json',import.meta.url)));
assert.equal(P.length,168);
for(const row of fx.packages){const p=P.find(x=>x.id===row[0]);assert(p,row[0]);
  const m=fx.boq.filter(r=>r[0]===row[0]).reduce((s,r)=>s+Math.round(r[3]*Math.round(fx.catalog.find(x=>x[0]===r[1])[7]*100)),0);
  assert.equal(p.materialsPesewas,m,row[0]);assert.equal(p.installation.residential,Math.round(m*.2));assert.equal(p.installation.institutional,Math.round(m*.25));
  assert(fs.existsSync(new URL('../customer-app/'+p.schematic,import.meta.url)),p.schematic);assert(['PASS','WARN','FAIL'].includes(p.feasibility.status));}
for(const i of C){const c=fx.catalog.find(x=>x[0]===i.sku);assert.equal(i.pricePesewas,Math.round(c[7]*100));}
const blob=JSON.stringify({P,C});assert(!/cost|margin|supplier|uplift|delta|low price|high price/i.test(blob),'no internal pricing fields');
assert.equal(P.filter(p=>L.packageAction(p).kind==='REDESIGN').length,P.filter(p=>p.feasibility.status==='FAIL').length);
// lib
let cart=L.cartAdd([], 'A');cart=L.cartAdd(cart,'A',2);assert.deepEqual(cart,[{sku:'A',qty:3}]);assert.deepEqual(L.cartSet(cart,'A',0),[]);assert.equal(L.cartSet(cart,'A',9999)[0].qty,500);
assert.equal(L.normalisePhone('024 435 8113'),'233244358113');assert.equal(L.normalisePhone('+233 20 123 4567'),'233201234567');assert.equal(L.normalisePhone('12345'),'');
assert.equal(L.referralFromUrl('https://x.test/?ref=hcab12cd#/'),'HCAB12CD');assert.equal(L.referralFromUrl('https://x.test/?ref=<script>'),'');
const pkg=P.find(p=>p.id==='HC-2000-4H-BS');assert(L.partsFor(pkg).some(p=>p.key==='panel'));assert(!L.partsFor(P.find(p=>p.id==='HC-500-4H-B')).some(p=>p.key==='panel'));
assert.match(L.requestMessage('PACKAGE',{pkg,total:100,contact:{name:'Ama'}}),/HC-2000-4H-BS/);
console.log('PASS: customer data matches approved BoQ for 168 packages, 24 catalogue items; no internal pricing fields; lib helpers');
