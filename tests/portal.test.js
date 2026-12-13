// Customer portal API: allowlist, validation, server-side pricing, referral commission and admin guards.
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const dir=path.join(__dirname,'..','apps-script');
const fixture=JSON.parse(fs.readFileSync(path.join(__dirname,'pricing-fixture.json'),'utf8'));
const sheets=new Map(),cache=new Map(),props=new Map([['REFERRAL_COMMISSION_PCT','5']]);let audits=[];
function sheet(name){const rows=[];return {rows,getRange:(r,c,h,w)=>({setValues:v=>{rows[r-1]=v[0].slice();},getValues:()=>[rows[r-1]||[]],setValue:v=>{rows[r-1][c-1]=v;}}),setFrozenRows:()=>{},appendRow:r=>rows.push(r.slice()),getDataRange:()=>({getValues:()=>rows.map(r=>r.slice())}),getLastColumn:()=>rows[0]?rows[0].length:0};}
const ctx={Date,JSON,Math,Number,String,Object,Array,Set,Map,console,
  db_:()=>({getSheetByName:n=>sheets.get(n)||null,insertSheet:n=>{const s=sheet(n);sheets.set(n,s);return s;}}),
  headers_:(s,k)=>{if(JSON.stringify(s.rows[0])!==JSON.stringify(k))throw Error('SCHEMA_MISMATCH');},
  company_:()=>'HC',fail_:x=>{throw Error(x)},lock_:f=>f(),tokenHash_:x=>'h:'+x,prop_:k=>props.get(k)||'',safeCell_:v=>(typeof v==='string'&&/^[\s]*[=+@-]/.test(v)?"'"+v:v),
  config_:()=>({phone:'233244358113'}),pricingData_:()=>fixture,previewPricing_:(id,t)=>ctx.calculate_(id,t,fixture),
  requireRole_:(i,roles)=>{if(!i||!roles.includes(i.role))throw Error('FORBIDDEN');return {user_id:'u-'+i.role,role:i.role};},audit_:(...a)=>audits.push(a),
  Utilities:{getUuid:()=>Math.random().toString(16).slice(2),formatDate:()=>'261213'},
  CacheService:{getScriptCache:()=>({get:k=>cache.get(k),put:(k,v)=>cache.set(k,v)})},
  PropertiesService:{getScriptProperties:()=>({setProperty:(k,v)=>props.set(k,v)})}};
vm.createContext(ctx);
for(const f of ['Pricing.gs','Commercial.gs','CustomerPortal.gs'])vm.runInContext(fs.readFileSync(path.join(dir,f),'utf8'),ctx);
ctx.pricingData_=()=>fixture;
const call=(operation,payload)=>ctx.portalHandle_({channel:'customer',operation,payload});
const pkg=fixture.packages[0][0],sku=fixture.catalog[0][0];
const contact={name:'Ama Mensah',phone:'024 435 8113',location:'Dawhenya'};

// Allowlist and config
assert.equal(call('workspace.list',{}).success,false);
assert.equal(call('diagnostics.run',{}).error.code,'NOT_FOUND');
assert.equal(call('portal.config',{}).data.commissionPct,5);

// Server recomputes package price; browser prices are ignored
let r=call('portal.order',{...contact,kind:'PACKAGE',packageId:pkg,customerType:'residential',consent:true,feasibility:'PASS',estimatePesewas:1});
assert.equal(r.success,true);assert.equal(r.data.estimatePesewas,ctx.calculate_(pkg,'residential',fixture).total);assert.match(r.data.reference,/^HC-R-261213-[A-Z2-9]{5}$/);
// Infeasible packages cannot be ordered as-is, only as a redesign request
assert.equal(call('portal.order',{...contact,kind:'PACKAGE',packageId:pkg,customerType:'residential',consent:true,feasibility:'FAIL'}).error.code,'CONFLICT');
assert.equal(call('portal.order',{...contact,kind:'REDESIGN',packageId:pkg,customerType:'residential',consent:true,feasibility:'FAIL'}).success,true);
// Components: catalogue price × qty; formula rows and bad quantities rejected
r=call('portal.order',{...contact,kind:'COMPONENTS',items:[{sku,qty:2}],customerType:'residential',consent:true});
assert.equal(r.data.estimatePesewas,Math.round(fixture.catalog[0][7]*100)*2);
assert.equal(call('portal.order',{...contact,kind:'COMPONENTS',items:[{sku:'HC-TAX',qty:1}],customerType:'residential',consent:true}).success,false);
assert.equal(call('portal.order',{...contact,kind:'COMPONENTS',items:[{sku,qty:0}],customerType:'residential',consent:true}).success,false);
assert.equal(call('portal.order',{...contact,kind:'COMPONENTS',items:[{sku,qty:1}],customerType:'residential'}).success,false,'consent required');
// Honeypot, bad phone
assert.equal(call('portal.order',{...contact,website:'x',kind:'COMPONENTS',items:[{sku,qty:1}],customerType:'residential',consent:true}).success,false);
assert.equal(call('portal.ticket',{...contact,phone:'12345',category:'NO_POWER',description:'Dead'}).success,false);

// Tickets and system registration
r=call('portal.ticket',{...contact,category:'BATTERY',priority:'URGENT',installedBy:'OTHER',description:'Battery drains in 1 hour'});
assert.equal(r.data.status,'OPEN');assert.match(r.data.reference,/^HC-T-/);
assert.equal(call('portal.ticket',{...contact,category:'HACK',description:'x'}).success,false);
assert.equal(call('portal.registerSystem',{...contact,installedBy:'OTHER'}).success,false,'needs at least one component');
assert.equal(call('portal.registerSystem',{...contact,installedBy:'OTHER',inverter:'Growatt 5kW',installYear:2023}).success,true);
// Formula injection neutralised
call('portal.ticket',{...contact,category:'OTHER',description:'=HYPERLINK("x")'});
assert(sheets.get('Portal_Tickets').rows.at(-1).includes('\'=HYPERLINK("x")'));

// Referrals: join is idempotent per phone; commission snapshot recorded; self-referral ignored
const ref={name:'Kofi Boateng',phone:'0201234567',consent:true};
const j=call('portal.referral.join',ref).data;assert.match(j.code,/^HC[A-Z2-9]{6}$/);assert.equal(call('portal.referral.join',ref).data.code,j.code);
r=call('portal.order',{name:'Esi',phone:'0551112222',kind:'PACKAGE',packageId:pkg,customerType:'residential',consent:true,referralCode:j.code});
const com=sheets.get('Referral_Commissions').rows.at(-1),hdr=sheets.get('Referral_Commissions').rows[0];
assert.equal(com[hdr.indexOf('commission_pesewas')],Math.round(r.data.estimatePesewas*0.05));assert.equal(com[hdr.indexOf('status')],'PENDING');
call('portal.order',{...ref,kind:'PACKAGE',packageId:pkg,customerType:'residential'});
assert.equal(sheets.get('Referral_Commissions').rows.length,2,'self-referral not credited');
const st=call('portal.referral.status',{code:j.code,phone:'0201234567'}).data;assert.equal(st.referrals,1);assert.equal(st.pendingPesewas,Math.round(r.data.estimatePesewas*0.05));
assert.equal(call('portal.referral.status',{code:j.code,phone:'0244358113'}).success,false,'status needs matching phone');

// Rate limit per phone
let limited=false;for(let i=0;i<10;i++)if(call('portal.ticket',{...contact,phone:'0277000000',category:'OTHER',description:'x'}).error?.code==='RETRYABLE')limited=true;assert(limited);

// Admin operations: staff roles only, owner-only commission changes
assert.throws(()=>ctx.portalAdminRoute_({operation:'portal.adminList',payload:{table:'Portal_Tickets'},identity:null}));
assert.throws(()=>ctx.portalAdminRoute_({operation:'portal.setCommission',payload:{pct:7},identity:{role:'SUPERVISOR'}}),/FORBIDDEN/);
assert.equal(ctx.portalAdminRoute_({operation:'portal.setCommission',payload:{pct:7},identity:{role:'OWNER'}}).commissionPct,7);assert.equal(call('portal.config',{}).data.commissionPct,7);
assert.throws(()=>ctx.portalAdminRoute_({operation:'portal.setCommission',payload:{pct:50},identity:{role:'OWNER'}}));
assert(ctx.portalAdminRoute_({operation:'portal.adminList',payload:{table:'Portal_Tickets'},identity:{role:'SUPERVISOR'}}).length>0);
const cid=com[hdr.indexOf('commission_id')];
assert.throws(()=>ctx.portalAdminRoute_({operation:'portal.updateStatus',payload:{table:'Referral_Commissions',id:cid,status:'PAID'},identity:{role:'SUPERVISOR'}}),/FORBIDDEN/);
assert.equal(ctx.portalAdminRoute_({operation:'portal.updateStatus',payload:{table:'Referral_Commissions',id:cid,status:'PAID'},identity:{role:'OWNER'}}).status,'PAID');
assert.equal(call('portal.referral.status',{code:j.code,phone:'0201234567'}).data.paidPesewas,Math.round(r.data.estimatePesewas*0.05));

// Responses never carry cost/margin fields
assert(!/cost|margin|supplier/i.test(vm.runInContext('JSON.stringify(PORTAL_SCHEMA)',ctx)));
console.log('PASS: customer portal allowlist, pricing, feasibility guard, tickets, systems, referrals, rate limit and admin guards');
