// Customer data matches the approved BoQ and carries no internal cost data; lib helpers behave.
import assert from 'node:assert/strict';import fs from 'node:fs';
import * as L from '../customer-app/assets/lib.mjs';
const P=JSON.parse(fs.readFileSync(new URL('../customer-app/data/packages.json',import.meta.url))).packages;
const C=JSON.parse(fs.readFileSync(new URL('../customer-app/data/catalogue.json',import.meta.url))).items;
const fx=JSON.parse(fs.readFileSync(new URL('./pricing-fixture.json',import.meta.url)));
// Route 2: engineered packages only (5kW/48V platform), same 168 IDs as the v2 engine, no unapproved prices.
const ENG=fs.readFileSync(new URL('../engineering/out/packages_v2.csv',import.meta.url),'utf8').trim().split('\n').slice(1).map(l=>l.split(','));
assert.equal(P.length,168);assert.deepEqual(P.map(p=>p.id).sort(),ENG.map(r=>r[0]).sort());
const STAT=['PASS','CONDITIONAL','UNVERIFIED','ENGINEERING_REVIEW_REQUIRED','FAIL'];
for(const p of P){
  assert.equal(p.policy,'ENGINEERED_PACKAGE');assert(p.inverterKw>=5,p.id);assert(p.batteryKwh>=5.12,p.id);
  for(const l of p.lines.filter(l=>['inverter','battery'].includes(l.role)))assert.match(l.sku,/48$/,p.id+' uses 48V only');
  assert(STAT.includes(p.feasibility.status));
  if(!['PASS','CONDITIONAL'].includes(p.feasibility.status))assert.equal(p.price,null,p.id+' unapproved design must not show a price');
  assert(p.lines.every(l=>!('amountPesewas' in l)&&!('unitPesewas' in l)),p.id+' no line prices');
  assert(!p.feasibility.notes.some(n=>/R\d\d|MISSING|A\b.*BMS/.test(n.text)),p.id+' no rule codes');
  assert(fs.existsSync(new URL('../customer-app/'+p.schematic,import.meta.url)),p.schematic);
  const svg=fs.readFileSync(new URL('../customer-app/'+p.schematic,import.meta.url),'utf8');assert(!/INTERNAL|UNVERIFIED|ENGINEERING/.test(svg),p.id+' customer diagram has no internal status');}
// Route 1: full retail catalogue incl. 24V at approved v1 prices, tagged with voltage class
for(const i of C){const c=fx.catalog.find(x=>x[0]===i.sku);assert.equal(i.pricePesewas,Math.round(c[7]*100));}
assert(C.some(i=>i.system==='24V')&&C.some(i=>i.system==='48V'),'retail keeps 24V and 48V');
const blob=JSON.stringify({P,C});assert(!/cost|margin|supplier|uplift|delta|low price|high price|procure|markup/i.test(blob),'no internal pricing fields');
assert.equal(P.filter(p=>L.packageAction(p).kind==='REDESIGN').length,P.filter(p=>p.feasibility.status==='FAIL').length);
assert(P.filter(p=>p.feasibility.status==='UNVERIFIED').every(p=>L.packageAction(p).kind==='ENGINEERED'));
assert.equal(L.estimate(P[0],'residential'),null);
assert.equal(L.nearestPackage(P,3200,7,'BS').id,'HC-3500-8H-BS');assert.equal(L.nearestPackage(P,20000,4,'B'),null);
assert.match(L.voltageWarning([{sku:'HC-INV-3K24',system:'24V'},{sku:'HC-BAT-512-48',system:'48V'}]),/24V and 48V/);assert.equal(L.voltageWarning([{sku:'HC-INV-5K48',system:'48V'},{sku:'HC-BAT-512-48',system:'48V'}]),'');
// lib
let cart=L.cartAdd([], 'A');cart=L.cartAdd(cart,'A',2);assert.deepEqual(cart,[{sku:'A',qty:3}]);assert.deepEqual(L.cartSet(cart,'A',0),[]);assert.equal(L.cartSet(cart,'A',9999)[0].qty,500);
assert.equal(L.normalisePhone('024 435 8113'),'233244358113');assert.equal(L.normalisePhone('+233 20 123 4567'),'233201234567');assert.equal(L.normalisePhone('12345'),'');
assert.equal(L.referralFromUrl('https://x.test/?ref=hcab12cd#/'),'HCAB12CD');assert.equal(L.referralFromUrl('https://x.test/?ref=<script>'),'');
const pkg=P.find(p=>p.id==='HC-2000-4H-BS');assert(L.partsFor(pkg).some(p=>p.key==='panel'));assert(!L.partsFor(P.find(p=>p.id==='HC-500-4H-B')).some(p=>p.key==='panel'));
assert.match(L.requestMessage('ENGINEERED',{pkg,contact:{name:'Ama'}}),/quotation for HC-2000-4H-BS/);assert.doesNotMatch(L.requestMessage('ENGINEERED',{pkg}),/Estimate/);
console.log('PASS: 168 engineered 5kW/48V packages (no unapproved prices, customer diagrams), retail catalogue incl. 24V, R21 warning, no internal pricing fields; lib helpers');
