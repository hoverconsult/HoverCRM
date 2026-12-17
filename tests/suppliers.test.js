// Suppliers.gs against an in-memory stand-in for Sheets, Drive, Cache, Properties, ScriptApp and Mail.
// Covers: secure revocable links, supplier isolation, validation, pending-until-approved, price history,
// stale/unverified stock, auto-apply rules, quotation upload, confirmation job idempotency and trigger control.
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const dir=path.join(__dirname,'..','apps-script');
const results=[];const check=(name,fn)=>{cache.clear();fn();results.push(name);};

/* ---------- stand-in services ---------- */
const sheets=new Map(),cache=new Map(),audits=[],mails=[];let lockDepth=0,lockCalls=0,clock=0;
const props=new Map([['TOKEN_SIGNING_SECRET','t'.repeat(43)],['API_SIGNING_SECRET','a'.repeat(43)],['DRIVE_ROOT_ID','root'],['OWNER_EMAIL','owner@hc.test']]);
const cell=v=>typeof v==='string'&&v[0]==="'"?v.slice(1):v;
function sheet(){const rows=[];return {rows,getRange:(r,c)=>({setValues:v=>{rows[r-1]=v[0].slice();},setValue:v=>{rows[r-1][c-1]=cell(v);}}),setFrozenRows:()=>{},appendRow:r=>rows.push(r.map(cell)),getDataRange:()=>({getValues:()=>rows.map(r=>r.slice())})};}
const files=new Map();
function folder(p){return {path:p,getSharingAccess:()=>'PRIVATE',createFile:blob=>{const id='file'+files.size;const f={...blob,path:p,access:'ANYONE_WITH_LINK'};files.set(id,f);return {getId:()=>id,setSharing:(a)=>{f.access=a;},getSharingAccess:()=>f.access};}};}
let triggers=[];
const ScriptApp={WeekDay:{MONDAY:'MONDAY'},getProjectTriggers:()=>triggers.map(t=>({getHandlerFunction:()=>t.fn,getUniqueId:()=>t.id})),deleteTrigger:x=>{triggers=triggers.filter(t=>t.id!==x.getUniqueId());},
  newTrigger:fn=>{const t={fn,id:'trig'+Math.random().toString(36).slice(2)};const b={timeBased:()=>b,everyDays:n=>{t.every=n;return b;},onWeekDay:d=>{t.weekday=d;return b;},atHour:h=>{t.hour=h;return b;},create:()=>{triggers.push(t);return t;}};return b;}};
const toSigned=b=>[...b].map(x=>x>127?x-256:x);
const RealDate=Date;class FakeDate extends RealDate{constructor(...a){if(a.length)super(...a);else super(RealDate.now()+clock);}static now(){return RealDate.now()+clock;}}
const ctx={Date:FakeDate,JSON,Math,Number,String,Object,Array,Set,Map,Infinity,console:{log:()=>{}},isNaN,encodeURIComponent,
  SCHEMA:{Audit_Log:['company_id','audit_id','actor_id','action','entity_type','entity_id','before_json','after_json','request_id','occurred_at']},
  db_:()=>({getSheetByName:n=>sheets.get(n)||null,insertSheet:n=>{const s=sheet();sheets.set(n,s);return s;}}),
  headers_:(s,k)=>{if(JSON.stringify(s.rows[0])!==JSON.stringify(k))throw Error('SCHEMA_MISMATCH');},
  company_:()=>'HC',fail_:x=>{throw Error(x);},prop_:k=>props.get(k)||'',
  lock_:f=>{lockCalls++;if(lockDepth)throw Error('nested lock');lockDepth++;try{return f();}finally{lockDepth--;}},
  safeCell_:v=>(typeof v==='string'&&/^[\s]*[=+@-]/.test(v)?"'"+v:v),
  append_:(n,row)=>audits.push(row),audit_:(...a)=>audits.push(a),
  requireRole_:(i,roles)=>{if(!i||!roles.includes(i.role))throw Error('FORBIDDEN');return {user_id:'u-'+i.role,role:i.role};},
  folderChild_:(parent,name)=>folder(parent.path+'/'+name),
  pricingData_:()=>({catalog:[['HC-INV-5K48','5kW 48V hybrid inverter','Unit',7000,0,0,9000,9000,'Hardware'],['HC-BAT-512-48','5.12 Kwh 48v LiFePO4 battery','Unit',9000,0,0,12000,12000,'Hardware'],['HC-LAB-RES','Labour','Job',1,0,0,1,1,'Service']]}),
  Utilities:{getUuid:()=>crypto.randomUUID(),formatDate:(d,tz,f)=>f.replace('yyyy',d.getUTCFullYear()).replace('yy',String(d.getUTCFullYear()).slice(2)).replace('MM',String(d.getUTCMonth()+1).padStart(2,'0')).replace('dd',String(d.getUTCDate()).padStart(2,'0')),
    base64Decode:b=>toSigned(Buffer.from(b,'base64')),base64Encode:b=>Buffer.from(Array.isArray(b)?b.map(x=>x&255):b).toString('base64'),
    computeDigest:(a,b)=>toSigned(crypto.createHash('sha256').update(Buffer.from(b.map(x=>x&255))).digest()),DigestAlgorithm:{SHA_256:1},
    computeHmacSha256Signature:(s,k)=>toSigned(crypto.createHmac('sha256',k).update(s).digest()),base64EncodeWebSafe:b=>Buffer.from(b.map(x=>x&255)).toString('base64').replace(/\+/g,'-').replace(/\//g,'_'),
    newBlob:(bytes,mime,name)=>({bytes,mime,name})},
  DriveApp:{Access:{PRIVATE:'PRIVATE'},Permission:{NONE:'NONE'},getFolderById:()=>folder('root'),getFileById:id=>({getBlob:()=>({getBytes:()=>files.get(id).bytes})})},
  CacheService:{getScriptCache:()=>({get:k=>cache.get(k),put:(k,v)=>cache.set(k,v),remove:k=>cache.delete(k)})},
  PropertiesService:{getScriptProperties:()=>({getProperty:k=>props.get(k)||null,setProperty:(k,v)=>props.set(k,v),getProperties:()=>Object.fromEntries(props),deleteProperty:k=>props.delete(k)})},
  ContentService:{createTextOutput:s=>({setMimeType:()=>JSON.parse(s)}),MimeType:{JSON:'json'}},
  MailApp:{sendEmail:m=>{if(m.to==='bounce@sup.test')throw Error('Invalid email');mails.push(m);}},ScriptApp,
  portalHandle_:()=>({success:false}),payHandle_:()=>({success:false}),payAdminRoute_:()=>{throw Error('NOT_IMPLEMENTED');}};
vm.createContext(ctx);
for(const f of ['Commercial.gs','Security.gs','Acceptance.gs','Suppliers.gs','Router.gs'])vm.runInContext(fs.readFileSync(path.join(dir,f),'utf8'),ctx);

/* ---------- helpers ---------- */
const OWNER={role:'OWNER'},SUP={role:'SUPERVISOR'},FIN={role:'FINANCE'},TECH={role:'TECHNICIAN'};
const plain=x=>x===undefined?x:JSON.parse(JSON.stringify(x));
const staff=(operation,payload,identity=SUP)=>plain(ctx.route_({operation,payload,identity,requestId:'r'}));
const vend=(operation,payload)=>plain(ctx.supHandle_({channel:'supplier',operation,payload}));
const post=o=>ctx.doPost({postData:{contents:JSON.stringify(o)}});
const rows=n=>ctx.supRows_(n);
const idem=()=>crypto.randomUUID();
const pdf=seed=>Buffer.from('%PDF-1.4 quotation '+seed).toString('base64');
const days=n=>{clock+=n*86400000;};
function supplier(name,extra={}){const s=staff('sup.supplier.create',Object.assign({name,contactName:'Kofi',email:name.toLowerCase().replace(/\W/g,'')+'@sup.test',phone:'0244000111',categories:['INVERTER','BATTERY']},extra));const l=staff('sup.link.issue',{supplierId:s.supplierId});return {s,token:l.token,link:l};}
const view=t=>{const r=vend('sup.view',{token:t});assert.ok(r.success,JSON.stringify(r));return r.data;};
const NEW={name:'Deye 5kW 48V hybrid inverter',brand:'Deye',model:'SUN-5K-SG04',category:'INVERTER',unit:'Unit',supplierSku:'DY-5K',hoverSku:'HC-INV-5K48',pricePesewas:650000,stockStatus:'IN_STOCK',stockQty:12,leadDays:2,warrantyMonths:60};
const pending=()=>staff('sup.sub.list',{status:'PENDING'});

/* ---------- scenarios ---------- */
const A=supplier('Menshark Test'),B=supplier('RT Test');

check('Only owner/supervisor can manage suppliers; owner-only settings, suspension and manual job',()=>{
  for(const who of [FIN,TECH,null])assert.throws(()=>staff('sup.supplier.list',{},who),/FORBIDDEN/);
  assert.throws(()=>staff('sup.settings.save',{staleDays:5},SUP),/FORBIDDEN/);
  assert.throws(()=>staff('sup.supplier.setStatus',{supplierId:A.s.supplierId,status:'SUSPENDED'},SUP),/FORBIDDEN/);
  assert.throws(()=>staff('sup.job.run',{},SUP),/FORBIDDEN/);
  assert.throws(()=>staff('sup.supplier.create',{name:'Menshark test',email:'x@y.z'}),/CONFLICT/,'duplicate names refused');
  assert.throws(()=>staff('sup.supplier.create',{name:'No Contact Ltd'}),/INVALID_INPUT/,'needs email or phone');
  const list=staff('sup.supplier.list');assert.equal(list.length,2);assert.ok(list[0].code.startsWith('SUP-'));assert.ok(list[0].activeLink);
});

check('Links: 43-char token, only a hash stored, URL fragment; rotate and revoke end old links',()=>{
  assert.match(A.token,/^[-_a-zA-Z0-9]{43}$/);assert.ok(A.link.url.endsWith('supplier.html#'+A.token));
  const raw=JSON.stringify([...sheets.values()].map(s=>s.rows));assert.ok(!raw.includes(A.token),'raw token never stored');
  assert.ok(view(A.token));
  const again=staff('sup.link.issue',{supplierId:A.s.supplierId});assert.notEqual(again.token,A.token);
  assert.equal(vend('sup.view',{token:A.token}).error.code,'UNAUTHORIZED','old link rotated out');A.token=again.token;
  assert.ok(again.whatsappUrl.startsWith('https://wa.me/233244000111?text='));
  staff('sup.link.revoke',{linkId:again.linkId});assert.equal(vend('sup.view',{token:A.token}).error.code,'UNAUTHORIZED');
  A.token=staff('sup.link.issue',{supplierId:A.s.supplierId}).token;
  assert.equal(vend('sup.view',{token:'x'.repeat(43)}).error.code,'UNAUTHORIZED');assert.equal(vend('sup.view',{token:'short'}).error.code,'UNAUTHORIZED');
  days(181);assert.equal(vend('sup.view',{token:A.token}).error.code,'UNAUTHORIZED','expired');days(-181);
});

check('Supplier listing stays PENDING; nothing is current until staff approve',()=>{
  const r=vend('sup.submit',{token:A.token,idempotencyKey:idem(),items:[NEW,{name:'Bad',category:'NOPE',pricePesewas:1,stockStatus:'IN_STOCK'}],file:{base64:pdf('A1'),name:'q.pdf'}});
  assert.ok(r.success);assert.equal(r.data.saved,1);assert.equal(r.data.pending,1);assert.deepEqual(r.data.results.map(x=>x.ok),[true,false]);
  const v=view(A.token);assert.equal(v.products.length,0,'no product until approved');assert.equal(v.submissions[0].status,'PENDING');
  assert.equal(rows('Supplier_Prices').length,0);assert.equal(rows('Supplier_Stock').length,0);
  assert.ok(mails.some(m=>m.subject.includes('Supplier update to review')),'staff notified');
  const f=[...files.values()].pop();assert.equal(f.access,'PRIVATE');assert.ok(f.path.includes('Procurement/Supplier Quotations/'+A.s.code));
});

check('Approval creates product, first price and confirmed stock; quotation viewable by staff only',()=>{
  const p=pending();assert.equal(p.length,1);assert.equal(p[0].hoverSkuSuggested,'HC-INV-5K48');assert.ok(p[0].hasQuote);
  assert.equal(staff('sup.sub.quote',{submissionId:p[0].submissionId}).mimeType,'application/pdf');
  const out=staff('sup.sub.approve',{submissionId:p[0].submissionId,hoverSku:'HC-INV-5K48'});A.pid=out[0].productId;
  const v=view(A.token),x=v.products[0];assert.equal(x.pricePesewas,650000);assert.equal(x.stockState,'CONFIRMED');assert.equal(x.hoverSku,'HC-INV-5K48');assert.equal(x.priceState,'CURRENT');
  assert.equal(staff('sup.sub.approve',{submissionId:p[0].submissionId})[0].changed,false,'approving twice is a no-op');
  assert.deepEqual(JSON.parse(vm.runInContext('JSON.stringify(supPublicStock_())',ctx)),{'HC-INV-5K48':{status:'IN_STOCK'}},'customer stock: status only, no quantities, costs or supplier names');
  assert.throws(()=>staff('sup.product.map',{productId:A.pid,hoverSku:'HC-NOT-REAL'}),/INVALID_INPUT/);
});

check('Supplier isolation: B sees nothing of A; no Hover selling price or margin in the supplier view',()=>{
  const v=view(B.token);assert.equal(v.products.length,0);assert.equal(v.submissions.length,0);
  const text=JSON.stringify(v);for(const leak of ['650000','Menshark','margin','supplierId','supplier_id','priceP'])assert.ok(!text.includes(leak),'leak: '+leak);
  assert.deepEqual(v.hoverCatalogue.map(c=>Object.keys(c).sort().join()),['item,sku,unit','item,sku,unit'],'Hover item names only, labour row excluded');
  const r=vend('sup.submit',{token:B.token,idempotencyKey:idem(),items:[{productId:A.pid,pricePesewas:1000,stockStatus:'IN_STOCK'}]});
  assert.equal(r.data.saved,0);assert.equal(r.data.results[0].error,'NOT_FOUND','cannot touch another supplier\'s product');
});

check('Validation: dates, quantities, out-of-stock consistency, file type by bytes, payload limits',()=>{
  const bad=[{...NEW,supplierSku:'X1',pricePesewas:-5},{...NEW,supplierSku:'X2',stockStatus:'OUT_OF_STOCK',stockQty:4},{...NEW,supplierSku:'X3',replenishOn:'2020-01-01'},{...NEW,supplierSku:'X4',hoverSku:'=CMD()'},{...NEW,supplierSku:'DY-5K'},{productId:A.pid}];
  const r=vend('sup.submit',{token:A.token,idempotencyKey:idem(),items:bad});assert.equal(r.data.saved,0);assert.deepEqual(r.data.results.map(x=>x.error),['INVALID_INPUT','INVALID_INPUT','INVALID_INPUT','INVALID_INPUT','CONFLICT','INVALID_INPUT']);
  const exe=Buffer.from('MZ\x90\x00executable!').toString('base64');
  assert.equal(vend('sup.submit',{token:A.token,idempotencyKey:idem(),items:[{...NEW,supplierSku:'Q9'}],file:{base64:exe,name:'q.pdf'}}).error.code,'INVALID_INPUT');
  assert.equal(vend('sup.submit',{token:A.token,idempotencyKey:'short',items:[NEW]}).error.code,'INVALID_INPUT');
  assert.equal(vend('sup.nope',{token:A.token}).error.code,'NOT_FOUND');
  assert.equal(post({channel:'supplier',operation:'sup.view',payload:{token:A.token}}).success,true,'doPost routes supplier channel');
  assert.equal(post({channel:'supplier',operation:'sup.summary',payload:{}}).error.code,'NOT_FOUND','staff ops not reachable on supplier channel');
});

check('Price change: default manual review; approval appends history and supersedes old price',()=>{
  const k=idem(),r=vend('sup.submit',{token:A.token,idempotencyKey:k,items:[{productId:A.pid,pricePesewas:663000}]});assert.equal(r.data.pending,1);
  assert.equal(vend('sup.submit',{token:A.token,idempotencyKey:k,items:[{productId:A.pid,pricePesewas:663000}]}).data.repeated,true,'idempotent resubmit');
  assert.equal(view(A.token).products[0].pricePesewas,650000,'old price still current while pending');
  const p=pending()[0];assert.equal(p.previousPricePesewas,650000);assert.equal(p.priceChangePct,2);
  // newer update replaces the older pending one
  vend('sup.submit',{token:A.token,idempotencyKey:idem(),items:[{productId:A.pid,pricePesewas:660000,stockStatus:'LOW_STOCK',stockQty:3}]});
  const ps=pending();assert.equal(ps.length,1);assert.equal(ps[0].pricePesewas,660000);assert.equal(rows('Supplier_Submissions').filter(x=>x.status==='SUPERSEDED').length,1);
  staff('sup.sub.approve',{submissionIds:[ps[0].submissionId]});
  const h=staff('sup.product.history',{productId:A.pid});assert.equal(h.prices.length,2);assert.ok(h.prices[0].supersededAt);assert.ok(!h.prices[1].supersededAt);
  const x=view(A.token).products[0];assert.equal(x.pricePesewas,660000);assert.equal(x.stockStatus,'LOW_STOCK');assert.equal(x.stockQty,3);
});

check('Stale and unverified stock never shows as confirmed; availability is staff-only procurement cost',()=>{
  days(8);let x=view(A.token);assert.equal(x.products[0].stockState,'STALE');assert.equal(x.needsConfirmation,true);
  assert.deepEqual(JSON.parse(vm.runInContext('JSON.stringify(supPublicStock_())',ctx)),{},'stale stock is not shown to customers (and never blocks an order)');
  let av=staff('sup.availability');let inv=av.items.find(i=>i.hoverSku==='HC-INV-5K48');assert.equal(inv.confirmedSuppliers,0);assert.equal(inv.bestConfirmedPesewas,null);assert.match(av.note,/never shown to customers/);
  // confirmAll (auto rule confirmUnchanged=true by default) re-confirms the approved values only
  const c=vend('sup.confirmAll',{token:A.token,idempotencyKey:idem()});assert.equal(c.data.autoApplied,1);
  x=view(A.token);assert.equal(x.products[0].stockState,'CONFIRMED');assert.equal(x.products[0].pricePesewas,660000);
  inv=staff('sup.availability').items.find(i=>i.hoverSku==='HC-INV-5K48');assert.equal(inv.bestConfirmedPesewas,660000);assert.equal(inv.bestConfirmedSupplier,'Menshark Test');
  days(31);x=view(A.token);assert.equal(x.products[0].priceState,'STALE');days(-31);
  assert.equal(vend('sup.confirmAll',{token:B.token,idempotencyKey:idem()}).error.code,'CONFLICT','nothing approved to confirm');
  // a product with a pending change is not swept up by "everything is the same"
  vend('sup.submit',{token:A.token,idempotencyKey:idem(),items:[{productId:A.pid,pricePesewas:700000}]});
  assert.equal(vend('sup.confirmAll',{token:A.token,idempotencyKey:idem()}).error.code,'CONFLICT');
  staff('sup.sub.reject',{submissionIds:pending().map(p=>p.submissionId),note:'Price rise not agreed'});
  assert.equal(view(A.token).submissions[0].note,'Price rise not agreed','rejection reason shown to supplier');
  assert.throws(()=>staff('sup.sub.reject',{submissionIds:['nope'],note:''}),/INVALID_INPUT/,'reject needs a reason');
});

check('Auto-apply rules (owner): small price change and stock-only; new products always wait',()=>{
  assert.equal(view(A.token).products[0].pricePesewas,660000);
  staff('sup.settings.save',{autoApply:{priceChangePct:3,stockOnly:true}},OWNER);
  let r=vend('sup.submit',{token:A.token,idempotencyKey:idem(),items:[{productId:A.pid,pricePesewas:673200,stockStatus:'IN_STOCK',stockQty:20}]});assert.equal(r.data.autoApplied,1,'2% within 3%');
  r=vend('sup.submit',{token:A.token,idempotencyKey:idem(),items:[{productId:A.pid,pricePesewas:740000}]});assert.equal(r.data.pending,1,'10% needs review');
  r=vend('sup.submit',{token:A.token,idempotencyKey:idem(),items:[{...NEW,supplierSku:'DY-8K',name:'Deye 8kW'}]});assert.equal(r.data.pending,1,'new product always reviewed');
  r=vend('sup.submit',{token:A.token,idempotencyKey:idem(),items:[{productId:A.pid,stockStatus:'OUT_OF_STOCK',leadDays:14,replenishOn:new FakeDate(FakeDate.now()+10*86400000).toISOString().slice(0,10)}]});
  assert.equal(r.data.autoApplied,1,'stock-only update auto-applies under the stockOnly rule');
  assert.equal(pending().filter(p=>p.productId===A.pid).length,0,'and it replaced the pending 10% price change');
  staff('sup.settings.save',{autoApply:{priceChangePct:0,stockOnly:false}},OWNER);
  const all=pending();staff('sup.sub.approve',{submissionIds:all.map(p=>p.submissionId)});
  const x=view(A.token).products.find(p=>p.productId===A.pid);assert.equal(x.stockStatus,'OUT_OF_STOCK');assert.equal(x.stockQty,0);assert.equal(x.pricePesewas,673200);
  assert.equal(vm.runInContext('supPublicStock_()',ctx)['HC-INV-5K48'].status,'OUT_OF_STOCK','customer stock follows the approved supplier stock');
  assert.ok(!staff('sup.availability').items.find(i=>i.hoverSku==='HC-INV-5K48').offers.find(o=>o.productId===A.pid).available,'out of stock is not available');
  assert.ok(staff('sup.availability').items.some(i=>i.hoverSku==='UNMAPPED'),'unmapped new product listed separately');
});

check('Confirmation job: off by default, owner switches trigger on/off, idempotent, logged, WhatsApp fallback',()=>{
  assert.equal(staff('sup.settings.get').trigger.enabled,false);assert.equal(triggers.length,0);
  assert.deepEqual(plain(ctx.supConfirmationJob({triggerUid:'forged'})),{ignored:true},'only real project triggers can start it');
  const C=supplier('Rabai Test',{email:'',phone:'0244000222'}),D=supplier('Bounce Test',{email:'bounce@sup.test'});
  staff('sup.settings.save',{trigger:{enabled:true,frequency:'DAILY',hour:7}},OWNER);assert.equal(triggers.length,1);assert.equal(triggers[0].hour,7);
  staff('sup.settings.save',{trigger:{frequency:'WEEKLY'}},OWNER);assert.equal(triggers.length,1,'re-saving replaces, never duplicates');assert.equal(triggers[0].weekday,'MONDAY');
  staff('sup.settings.save',{trigger:{frequency:'DAILY'}},OWNER);
  const before=mails.length;days(2);const r=ctx.supConfirmationJob({triggerUid:triggers[0].id});
  assert.equal(r.suppliers,4);assert.equal(r.sent,2);assert.equal(r.whatsappPending,1);assert.equal(r.failed,1);
  const toA=mails.slice(before).find(m=>m.to==='mensharktest@sup.test');assert.ok(toA.body.includes('supplier.html#'));
  const tokA=toA.body.match(/supplier\.html#([-_a-zA-Z0-9]{43})/)[1];assert.equal(tokA,A.token,'emails the current link, not a new one');
  assert.ok(!toA.body.includes('RT Test'),'each email has only that supplier\'s data');
  const digest=mails.slice(before).find(m=>m.subject.startsWith('Supplier price/stock requests'));assert.ok(digest.body.includes('https://wa.me/233244000222?text='));
  // same window: nothing re-sent
  const again=ctx.supConfirmationJob({triggerUid:triggers[0].id});assert.equal(again.sent,0);assert.equal(again.whatsappPending,0);assert.equal(again.skipped,3,'only the failed email is retried');
  const log=staff('sup.runs.list');assert.equal(log.runs.length,2);assert.equal(log.runs[1].sent,2);assert.ok(log.requests.some(q=>q.status==='FAILED'));
  days(1);vend('sup.confirmAll',{token:A.token,idempotencyKey:idem()});assert.ok(rows('Supplier_Confirmations').some(c=>c.supplier_id===A.s.supplierId&&c.status==='RESPONDED'),'reply marks the request RESPONDED');
  const r3=staff('sup.job.run',{},OWNER);assert.ok(rows('Supplier_Confirmations').filter(c=>c.supplier_id===A.s.supplierId).pop().detail.includes('updated in the last day'));assert.ok(r3.sent>=1);
  staff('sup.settings.save',{trigger:{enabled:false}},OWNER);assert.equal(triggers.length,0);
  assert.deepEqual(plain(ctx.supConfirmationJob({triggerUid:'x'})),{ignored:true});
});

check('Suspending a supplier revokes access immediately; admin bulk import stays pending',()=>{
  staff('sup.supplier.setStatus',{supplierId:B.s.supplierId,status:'SUSPENDED'},OWNER);
  assert.equal(vend('sup.view',{token:B.token}).error.code,'UNAUTHORIZED');assert.throws(()=>staff('sup.link.issue',{supplierId:B.s.supplierId}),/CONFLICT/);
  staff('sup.supplier.setStatus',{supplierId:B.s.supplierId,status:'ACTIVE'},OWNER);assert.equal(vend('sup.view',{token:B.token}).error.code,'UNAUTHORIZED','old link stays dead after reactivation');
  const r=staff('sup.bulkImport',{supplierId:B.s.supplierId,idempotencyKey:idem(),items:[{...NEW,supplierSku:'RT-1'},{...NEW,supplierSku:'RT-2',name:'Battery',category:'BATTERY'}]});
  assert.equal(r.saved,2);assert.equal(r.pending,2);assert.equal(r.autoApplied,0);
  assert.equal(staff('sup.sub.list',{status:'PENDING',supplierId:B.s.supplierId}).length,2);
});

check('Locking and tab headers',()=>{
  assert.equal(lockDepth,0);assert.ok(lockCalls>30);
  for(const name of Object.keys(vm.runInContext('SUP_SCHEMA',ctx)))if(sheets.has(name))assert.deepEqual(sheets.get(name).rows[0],vm.runInContext('SUP_SCHEMA',ctx)[name]);
});

console.log(results.map(r=>'PASS: '+r).join('\n'));
