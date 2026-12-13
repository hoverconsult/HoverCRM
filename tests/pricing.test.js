const fs=require('fs'),vm=require('vm'),assert=require('assert');
const c={};vm.createContext(c);vm.runInContext(fs.readFileSync(__dirname+'/../apps-script/Pricing.gs','utf8')+'\nfunction fail_(x){throw Error(x)}',c);
const d=JSON.parse(fs.readFileSync(__dirname+'/pricing-fixture.json','utf8'));
assert.equal(d.packages.length,168);assert.equal(d.catalog.length,33);assert.equal(d.boq.length,1774);
for(const p of d.packages){for(const t of ['residential','institutional']){const q=c.calculate_(p[0],t,d);assert.equal(q.total,q.materials+q.installation+q.tax);assert.equal(q.materials,d.boq.filter(r=>r[0]===p[0]).reduce((s,r)=>s+Math.round(r[3]*Math.round(d.catalog.find(x=>x[0]===r[1])[7]*100)),0));assert.equal(q.installation,Math.round(q.materials*(t==='residential'?.2:.25)));assert(q.engineeringApprovalRequired);}}
assert.throws(()=>c.calculate_('bad','residential',d));assert.throws(()=>c.calculate_(d.packages[0][0],'bad',d));console.log('PASS: 336 package calculations and 2 rejection tests');
