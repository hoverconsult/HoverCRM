// Customer portal API: allowlist, validation, server-side pricing, referral commission and admin guards.
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const dir=path.join(__dirname,'..','apps-script');
const fixture=JSON.parse(fs.readFileSync(path.join(__dirname,'pricing-fixture.json'),'utf8'));
const files=new Map();function folder(path){return {path,getSharingAccess:()=>'P',createFile:blob=>{const id='f'+files.size;files.set(id,{...blob,path});return {getId:()=>id};}};}
const sheets=new Map(),cache=new Map(),props=new Map([['REFERRAL_COMMISSION_PCT','5']]);let audits=[];
function sheet(name){const rows=[];return {rows,getRange:(r,c,h,w)=>({setValues:v=>{rows[r-1]=v[0].slice();},getValues:()=>[rows[r-1]||[]],setValue:v=>{rows[r-1][c-1]=v;}}),setFrozenRows:()=>{},appendRow:r=>rows.push(r.slice()),getDataRange:()=>({getValues:()=>rows.map(r=>r.slice())}),getLastColumn:()=>rows[0]?rows[0].length:0};}
const ctx={Date,JSON,Math,Number,String,Object,Array,Set,Map,console,
  db_:()=>({getSheetByName:n=>sheets.get(n)||null,insertSheet:n=>{const s=sheet(n);sheets.set(n,s);return s;}}),
  headers_:(s,k)=>{if(JSON.stringify(s.rows[0])!==JSON.stringify(k))throw Error('SCHEMA_MISMATCH');},
  company_:()=>'HC',fail_:x=>{throw Error(x)},lock_:f=>f(),tokenHash_:x=>'h:'+x,prop_:k=>props.get(k)||'',safeCell_:v=>(typeof v==='string'&&/^[\s]*[=+@-]/.test(v)?"'"+v:v),
  config_:()=>({phone:'233244358113'}),pricingData_:()=>fixture,previewPricing_:(id,t)=>ctx.calculate_(id,t,fixture),
  requireRole_:(i,roles)=>{if(!i||!roles.includes(i.role))throw Error('FORBIDDEN');return {user_id:'u-'+i.role,role:i.role};},audit_:(...a)=>audits.push(a),
  Utilities:{getUuid:()=>Math.random().toString(16).slice(2),formatDate:()=>'261213',base64Decode:b=>[...Buffer.from(b,'base64')].map(x=>x>127?x-256:x),base64Encode:b=>Buffer.from(Array.isArray(b)?b.map(x=>x&255):b).toString('base64'),computeDigest:(a,b)=>[...require('crypto').createHash('sha256').update(Buffer.from(b.map(x=>x&255))).digest()],newBlob:(bytes,mime,name)=>({bytes,mime,name}),DigestAlgorithm:{SHA_256:1}},
  DriveApp:{Access:{PRIVATE:'P'},getFolderById:()=>folder('root'),getFileById:id=>({getBlob:()=>({getBytes:()=>files.get(id).bytes})})},
  folderChild_:(parent,name)=>folder(parent.path+'/'+name),
  CacheService:{getScriptCache:()=>({get:k=>cache.get(k),put:(k,v)=>cache.set(k,v)})},
  PropertiesService:{getScriptProperties:()=>({setProperty:(k,v)=>props.set(k,v)})}};
vm.createContext(ctx);
for(const f of ['Pricing.gs','Commercial.gs','CustomerPortal.gs','RecommendationConfig.gs','Recommendation.gs'])vm.runInContext(fs.readFileSync(path.join(dir,f),'utf8'),ctx);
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
// Route 3 recommendation is a public, rate-limited, customer-safe operation
r=call('portal.recommend',{loadW:3200,hours:7,type:'BS'});assert.equal(r.success,true);assert.equal(r.data.packageId,'HC-3500-8H-BS');assert.equal(r.data.customerPrice,null);
assert.equal(call('portal.recommend',{loadW:3200,hours:7,type:'Z'}).error.code,'INVALID_INPUT');
// Engineered (v2) packages: quotation request, no estimate recorded, strict package id
r=call('portal.order',{...contact,kind:'ENGINEERED',packageId:'HC-3500-8H-BS',customerType:'residential',consent:true,feasibility:'UNVERIFIED'});
assert.equal(r.success,true);assert.equal(r.data.estimatePesewas,0);
assert.equal(sheets.get('Portal_Requests').rows.at(-1)[sheets.get('Portal_Requests').rows[0].indexOf('feasibility_status')],'UNVERIFIED');
assert.equal(call('portal.order',{...contact,kind:'ENGINEERED',packageId:'=HYPERLINK()',customerType:'residential',consent:true}).error.code,'INVALID_INPUT');
// Components: catalogue price × qty; formula rows and bad quantities rejected
r=call('portal.order',{...contact,kind:'COMPONENTS',items:[{sku,qty:2}],customerType:'residential',consent:true});
assert.equal(r.data.estimatePesewas,Math.round(fixture.catalog[0][7]*100)*2);
// Pay now: component orders get an invoice + pay link for the server estimate; packages do not; owner can switch off.
const payCalls=[];ctx.payInvoiceCreate_=(q,u)=>{payCalls.push(['inv',q,u]);return {invoice_id:'inv1'};};ctx.payLinkIssue_=(q,u)=>{payCalls.push(['link',q,u]);return {token:'t'.repeat(43),invoiceNo:'INV-1'};};
r=call('portal.order',{...contact,phone:'024 435 8116',email:'ama@example.com',kind:'COMPONENTS',items:[{sku,qty:2}],customerType:'residential',consent:true});
assert.equal(r.data.pay.token,'t'.repeat(43));assert.equal(r.data.pay.amountPesewas,r.data.estimatePesewas);
assert.equal(payCalls[0][1].totalPesewas,r.data.estimatePesewas);assert.equal(payCalls[0][1].sourceType,'PORTAL_REQUEST');assert.equal(payCalls[0][1].sourceRef,r.data.reference);assert.equal(payCalls[0][1].customer.email,'ama@example.com');
assert.equal(call('portal.order',{...contact,phone:'024 435 8117',kind:'PACKAGE',packageId:pkg,customerType:'residential',consent:true,feasibility:'PASS'}).data.pay,undefined,'packages need a quotation first');
props.set('PORTAL_PAY_NOW','OFF');assert.equal(call('portal.order',{...contact,phone:'024 435 8114',kind:'COMPONENTS',items:[{sku,qty:1}],customerType:'residential',consent:true}).data.pay,undefined);props.delete('PORTAL_PAY_NOW');
ctx.payInvoiceCreate_=()=>{throw Error('SCHEMA_MISMATCH')};r=call('portal.order',{...contact,phone:'024 435 8115',kind:'COMPONENTS',items:[{sku,qty:1}],customerType:'residential',consent:true});assert.equal(r.success,true,'order still saved when invoicing fails');assert.equal(r.data.pay,undefined);
delete ctx.payInvoiceCreate_;delete ctx.payLinkIssue_;
// Order lines are kept with names and amounts for the checkout page; sold-out items are refused, unknown stock is not.
const items=ctx.portalOrderItems_(r.data.reference);assert.equal(items.length,1);assert.equal(items[0].sku,sku);assert.equal(items[0].qty,1);assert.ok(items[0].item);assert.equal(items[0].amountPesewas,r.data.estimatePesewas);
assert.equal(ctx.portalOrderItems_('HC-R-NOPE').length,0);
ctx.supPublicStock_=()=>({[sku]:{status:'OUT_OF_STOCK'}});
assert.equal(call('portal.order',{...contact,phone:'024 435 8118',kind:'COMPONENTS',items:[{sku,qty:1}],customerType:'residential',consent:true}).error.code,'CONFLICT','sold-out item refused');
ctx.supPublicStock_=()=>({[sku]:{status:'ON_ORDER',leadDays:5}});
assert.equal(call('portal.order',{...contact,phone:'024 435 8118',kind:'COMPONENTS',items:[{sku,qty:1}],customerType:'residential',consent:true}).success,true,'on-order items can still be ordered');
ctx.supPublicStock_=()=>{throw Error('sheet missing');};
assert.equal(call('portal.order',{...contact,phone:'024 435 8119',kind:'COMPONENTS',items:[{sku,qty:1}],customerType:'residential',consent:true}).success,true,'stock lookup failure never blocks an order');
delete ctx.supPublicStock_;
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

// Ticket photos: reference + same phone, JPEG/PNG only, max 3, duplicates not stored twice
const jpeg=Buffer.from([255,216,255,224,1,2,3,4,255,217]).toString('base64'),jpeg2=Buffer.from([255,216,255,224,9,9,9,9,255,217]).toString('base64');
const tk=call('portal.ticket',{name:'Abena',phone:'0209998888',location:'Ho',category:'NO_POWER',description:'Dead since morning'}).data;
assert.equal(call('portal.ticketPhoto',{reference:tk.reference,phone:'0201111111',base64:jpeg}).error.code,'NOT_FOUND','phone must match');
assert.equal(call('portal.ticketPhoto',{reference:tk.reference,phone:'0209998888',base64:Buffer.from('GIF89a....').toString('base64')}).error.code,'INVALID_INPUT','only jpeg/png');
let ph=call('portal.ticketPhoto',{reference:tk.reference,phone:'0209998888',base64:jpeg});assert.equal(ph.success,true);assert.equal(ph.data.count,1);
assert.equal(call('portal.ticketPhoto',{reference:tk.reference,phone:'0209998888',base64:jpeg}).data.count,1,'duplicate not stored');
call('portal.ticketPhoto',{reference:tk.reference,phone:'0209998888',base64:jpeg2});
call('portal.ticketPhoto',{reference:tk.reference,phone:'0209998888',base64:Buffer.from([255,216,255,224,7,7,255,217]).toString('base64')});
assert.equal(call('portal.ticketPhoto',{reference:tk.reference,phone:'0209998888',base64:Buffer.from([255,216,255,224,6,6,255,217]).toString('base64')}).error.code,'CONFLICT','max 3');
assert([...files.values()].every(f=>f.path==='root/Portal/Tickets/'+tk.reference));
assert.equal(call('portal.ticket',{...contact,phone:'0261231234',category:'OTHER',description:'x'.repeat(30000)}).error.code,'INVALID_INPUT','large payload only for photos');
const tid=sheets.get('Portal_Tickets').rows.find(r=>r.includes(tk.reference))[1];
assert.throws(()=>ctx.portalAdminRoute_({operation:'portal.ticketPhotos',payload:{ticketId:tid},identity:{role:'TECHNICIAN'}}),/FORBIDDEN/);
const pics=ctx.portalAdminRoute_({operation:'portal.ticketPhotos',payload:{ticketId:tid},identity:{role:'SUPERVISOR'}});assert.equal(pics.length,3);assert.equal(pics[0].base64,jpeg);
// Summary and commission adjustment
call('portal.order',{name:'Yaa',phone:'0573334444',kind:'COMPONENTS',items:[{sku,qty:1}],customerType:'residential',consent:true,referralCode:j.code});
const sum=ctx.portalAdminRoute_({operation:'portal.summary',payload:{},identity:{role:'OWNER'}});assert(sum.newRequests>=3);assert(sum.openTickets>=2);assert.equal(sum.commissionPct,7);
const pend=sheets.get('Referral_Commissions').rows.slice(1).find(r=>r[hdr.indexOf('status')]==='PENDING');
assert(pend);{const adj=ctx.portalAdminRoute_({operation:'portal.adjustCommission',payload:{id:pend[1],basisPesewas:1000000},identity:{role:'OWNER'}});assert.equal(adj.commissionPesewas,Math.round(1000000*Number(pend[hdr.indexOf('commission_pct')])/100));}
assert.throws(()=>ctx.portalAdminRoute_({operation:'portal.adjustCommission',payload:{id:cid,basisPesewas:1},identity:{role:'OWNER'}}),/CONFLICT/,'paid commission locked');
assert.throws(()=>ctx.portalAdminRoute_({operation:'portal.adjustCommission',payload:{id:cid,basisPesewas:1},identity:{role:'SUPERVISOR'}}),/FORBIDDEN/);
console.log('PASS: customer portal allowlist, pricing, feasibility guard, tickets, systems, referrals, rate limit, ticket photos, summary, commission adjustment and admin guards');
