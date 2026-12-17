// Payments.gs against an in-memory stand-in for Sheets, Drive, Cache, Properties, Paystack and Mail.
// Covers master-instruction acceptance tests 11-17 and 19, plus ledger, numbering and receipt rules.
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const dir=path.join(__dirname,'..','apps-script');
const results=[];const check=(name,fn)=>{cache.clear();fn();results.push(name);}; // fresh rate-limit window per scenario

/* ---------- stand-in services ---------- */
const sheets=new Map(),cache=new Map(),audits=[],mails=[];let lockDepth=0,lockCalls=0;
const props=new Map([['TOKEN_SIGNING_SECRET','t'.repeat(43)],['API_SIGNING_SECRET','a'.repeat(43)],['DRIVE_ROOT_ID','root'],['OWNER_EMAIL','owner@hc.test']]);
// Like Sheets: a leading apostrophe forces text and is not part of the stored value.
const cell=v=>typeof v==='string'&&v[0]==="'"?v.slice(1):v;
function sheet(){const rows=[];return {rows,getRange:(r,c)=>({setValues:v=>{rows[r-1]=v[0].slice();},setValue:v=>{rows[r-1][c-1]=cell(v);}}),setFrozenRows:()=>{},appendRow:r=>rows.push(r.map(cell)),getDataRange:()=>({getValues:()=>rows.map(r=>r.slice())})};}
const files=new Map();
function folder(p){return {path:p,getSharingAccess:()=>'PRIVATE',createFile:blob=>{const id='file'+files.size;const f={...blob,path:p,access:'ANYONE_WITH_LINK'};files.set(id,f);return {getId:()=>id,setSharing:(a,perm)=>{f.access=a;f.permission=perm;},getSharingAccess:()=>f.access};}};}
// Paystack sandbox: transactions keyed by reference. Anything else is "not found".
const paystack=new Map();let fetchLog=[];
const UrlFetchApp={fetch:(url,o)=>{fetchLog.push({url,o});assert.equal(o.headers.Authorization,'Bearer '+props.get('PAYSTACK_SECRET_KEY'));
  if(url.endsWith('/transaction/initialize')){const b=JSON.parse(o.payload);return res(200,{status:true,data:{authorization_url:'https://checkout.paystack.com/abc'+b.reference,reference:b.reference}});}
  const ref=decodeURIComponent(url.split('/transaction/verify/')[1]||'');const tx=paystack.get(ref);return tx?res(200,{status:true,data:tx}):res(400,{status:false,message:'Transaction reference not found'});}};
function res(code,body){return {getResponseCode:()=>code,getContentText:()=>JSON.stringify(body)};}
const toSigned=b=>[...b].map(x=>x>127?x-256:x);
const ctx={Date,JSON,Math,Number,String,Object,Array,Set,Map,console:{log:()=>{}},isNaN,encodeURIComponent,
  SCHEMA:{Audit_Log:['company_id','audit_id','actor_id','action','entity_type','entity_id','before_json','after_json','request_id','occurred_at']},
  db_:()=>({getSheetByName:n=>sheets.get(n)||null,insertSheet:n=>{const s=sheet();sheets.set(n,s);return s;}}),
  headers_:(s,k)=>{if(JSON.stringify(s.rows[0])!==JSON.stringify(k))throw Error('SCHEMA_MISMATCH');},
  company_:()=>'HC',fail_:x=>{throw Error(x);},prop_:k=>props.get(k)||'',
  lock_:f=>{lockCalls++;if(lockDepth)throw Error('nested lock');lockDepth++;try{return f();}finally{lockDepth--;}},
  safeCell_:v=>(typeof v==='string'&&/^[\s]*[=+@-]/.test(v)?"'"+v:v),
  append_:(n,row)=>audits.push(row),audit_:(...a)=>audits.push(a),
  requireRole_:(i,roles)=>{if(!i||!roles.includes(i.role))throw Error('FORBIDDEN');return {user_id:'u-'+i.role,role:i.role};},
  folderChild_:(parent,name)=>folder(parent.path+'/'+name),brandLogo_:()=>'data:image/png;base64,AAAA',
  Utilities:{getUuid:()=>crypto.randomUUID(),formatDate:(d,tz,f)=>f.replace('yyyy',d.getUTCFullYear()).replace('yy',String(d.getUTCFullYear()).slice(2)).replace('MMM','Dec').replace('MM',String(d.getUTCMonth()+1).padStart(2,'0')).replace('dd',String(d.getUTCDate()).padStart(2,'0')).replace(/\bd\b/,d.getUTCDate()).replace('HH','00').replace('mm','00'),
    base64Decode:b=>toSigned(Buffer.from(b,'base64')),base64Encode:b=>Buffer.from(Array.isArray(b)?b.map(x=>x&255):b).toString('base64'),
    computeDigest:(a,b)=>toSigned(crypto.createHash('sha256').update(Buffer.from(b.map(x=>x&255))).digest()),DigestAlgorithm:{SHA_256:1},
    computeHmacSha256Signature:(s,k)=>toSigned(crypto.createHmac('sha256',k).update(s).digest()),base64EncodeWebSafe:b=>Buffer.from(b.map(x=>x&255)).toString('base64').replace(/\+/g,'-').replace(/\//g,'_'),
    newBlob:(bytes,mime,name)=>({bytes,mime,name,getAs:m=>({mime:m,setName(){return this;},getBytes:()=>[37,80,68,70]})})},
  DriveApp:{Access:{PRIVATE:'PRIVATE'},Permission:{NONE:'NONE'},getFolderById:()=>folder('root'),getFileById:id=>({getBlob:()=>({getBytes:()=>files.get(id).bytes||[37,80,68,70]})})},
  CacheService:{getScriptCache:()=>({get:k=>cache.get(k),put:(k,v)=>cache.set(k,v),remove:k=>cache.delete(k)})},
  PropertiesService:{getScriptProperties:()=>({getProperty:k=>props.get(k)||null,setProperty:(k,v)=>props.set(k,v),getProperties:()=>Object.fromEntries(props),deleteProperty:k=>props.delete(k)})},
  ContentService:{createTextOutput:s=>({setMimeType:()=>JSON.parse(s)}),MimeType:{JSON:'json'}},
  MailApp:{sendEmail:m=>mails.push(m)},UrlFetchApp,portalHandle_:()=>({success:false})};
vm.createContext(ctx);
for(const f of ['Commercial.gs','Security.gs','Acceptance.gs','Payments.gs','Router.gs'])vm.runInContext(fs.readFileSync(path.join(dir,f),'utf8'),ctx);
ctx.records_=()=>[];

/* ---------- helpers ---------- */
const OWNER={role:'OWNER'},FIN={role:'FINANCE'},SUP={role:'SUPERVISOR'},TECH={role:'TECHNICIAN'};
const staff=(operation,payload,identity=FIN)=>ctx.route_({operation,payload,identity,requestId:'r'});
const pay=(operation,payload)=>ctx.payHandle_({channel:'pay',operation,payload});
const post=o=>ctx.doPost({postData:{contents:JSON.stringify(o)}});
const rows=n=>ctx.payRows_(n);
const idem=()=>crypto.randomUUID();
const jpeg=(seed)=>Buffer.concat([Buffer.from([255,216,255,224]),Buffer.from('JFIF evidence '+seed)]).toString('base64');
const pdf=(seed)=>Buffer.from('%PDF-1.4 bank slip '+seed).toString('base64');
const age=id=>{const s=sheets.get('Pay_Accounts'),k=vm.runInContext('PAY_SCHEMA',ctx).Pay_Accounts,row=s.rows.find(r=>r[k.indexOf('account_id')]===id);row[k.indexOf('created_at')]=new Date(Date.now()-120000).toISOString();};
function account(kind,number){const a=staff('pay.accounts.add',{kind,provider:kind==='BANK'?'Test Bank':'MTN',accountName:'Hover Consult Test',accountNumber:number,branch:'Test'},OWNER);age(a.accountId);staff('pay.accounts.approve',{accountId:a.accountId,confirmLast4:number.slice(-4)},OWNER);return a.accountId;}
function invoice(total,extra={}){const inv=staff('pay.invoice.create',Object.assign({customer:{name:'Ama Mensah',phone:'0244000001',email:'ama@example.test'},description:'5kW hybrid system',totalPesewas:total},extra));const l=staff('pay.link.issue',{invoiceId:inv.invoice_id});return {inv,token:l.token,link:l};}
const view=t=>pay('pay.view',{token:t}).data;
function evidence(token,accountId,amount,ref,file=jpeg(ref)){return pay('pay.submitEvidence',{token,channel:'BANK',accountId,amountPesewas:amount,txnRef:ref,paidOn:'2026-12-12',senderName:'Ama Mensah',idempotencyKey:idem(),file:{base64:file,name:file.startsWith('JVBER')?'slip.pdf':'slip.jpg'}});}
const subId=ref=>rows('Pay_Submissions').find(s=>s.reference===ref).submission_id;

/* ---------- setup ---------- */
const BANK=account('BANK','1234567890123');

check('Customer links are random 43-char tokens; invoice numbers are sequential under lock',()=>{
  const a=invoice(1000000),b=invoice(500000);
  assert.match(a.token,/^[-_A-Za-z0-9]{43}$/);assert.notEqual(a.token,b.token);
  assert.match(a.inv.invoice_no,/^HC-INV-\d{4}-000001$/);assert.match(b.inv.invoice_no,/^HC-INV-\d{4}-000002$/);
  assert.ok(!rows('Pay_Links').some(l=>String(l.token_hash).includes(a.token)),'token stored only as hash');
  assert.match(a.link.url,/#\/pay\/[-_A-Za-z0-9]{43}$/,'token travels in the URL fragment');
});

check('Test 19: another customer\'s invoice cannot be reached by a predictable or altered URL',()=>{
  const a=invoice(800000),b=invoice(900000);
  assert.equal(view(a.token).invoiceNo,a.inv.invoice_no);
  for(const guess of [b.inv.invoice_no,b.inv.invoice_id,a.token.slice(0,-1)+(a.token.endsWith('A')?'B':'A'),'x'.repeat(43),'']){const r=pay('pay.view',{token:guess});assert.equal(r.success,false);assert.equal(r.error.code,'UNAUTHORIZED');}
  staff('pay.link.revoke',{linkId:a.link.linkId});assert.equal(pay('pay.view',{token:a.token}).error.code,'UNAUTHORIZED','revoked link stops working');
  const v=view(b.token);assert.ok(!JSON.stringify(v).includes(b.inv.invoice_id),'internal ids not exposed');
});

check('Test 11: an unverified bank deposit receipt does not reduce the invoice balance',()=>{
  const {token}=invoice(1000000,{depositBp:8000,gates:{INSTALLATION:8000}});
  const r=evidence(token,BANK,800000,'TRF-11-A');assert.equal(r.success,true);assert.equal(r.data.status,'PENDING_VERIFICATION');
  const v=view(token);assert.equal(v.verifiedPesewas,0);assert.equal(v.balancePesewas,1000000);assert.equal(v.status,'UNPAID');assert.equal(v.depositMet,false);
  assert.equal(v.history[0].statusText,'Received, waiting for finance check');
  assert.ok(!rows('Pay_Receipts').length||!rows('Pay_Receipts').some(x=>x.submission_id===subId(r.data.reference)),'no receipt before verification');
});

check('Test 12: a duplicate payment submission does not generate a second financial credit',()=>{
  const {inv,token}=invoice(600000);
  const k=idem(),body={token,channel:'BANK',accountId:BANK,amountPesewas:300000,txnRef:'TRF 12 X',paidOn:'2026-12-12',senderName:'Ama',idempotencyKey:k,file:{base64:jpeg('12'),name:'a.jpg'}};
  const first=pay('pay.submitEvidence',body).data,again=pay('pay.submitEvidence',body).data;
  assert.equal(again.reference,first.reference);assert.equal(again.repeated,true,'same idempotency key returns the same submission');
  const sameRef=pay('pay.submitEvidence',{...body,txnRef:'trf-12-x',idempotencyKey:idem(),file:{base64:jpeg('other'),name:'b.jpg'}}).data;assert.equal(sameRef.status,'DUPLICATE','same transaction reference');
  const sameFile=pay('pay.submitEvidence',{...body,txnRef:'TRF-12-Y',idempotencyKey:idem()}).data;assert.equal(sameFile.status,'DUPLICATE','same evidence file hash');
  staff('pay.sub.verify',{submissionId:subId(first.reference),confirmedPesewas:300000,method:'BANK_STATEMENT',note:'Seen on statement 12/12'});
  assert.equal(view(token).verifiedPesewas,300000,'credited once');assert.equal(rows('Pay_Allocations').filter(a=>a.invoice_id===inv.invoice_id).length,1);
});

check('Test 12b: verifying the same submission twice, or a duplicate, throws CONFLICT and credits once',()=>{
  const {inv,token}=invoice(400000);const r=evidence(token,BANK,200000,'TRF-12B').data,id=subId(r.reference);
  staff('pay.sub.verify',{submissionId:id,confirmedPesewas:200000,method:'BANK_STATEMENT',note:'ok'});
  assert.throws(()=>staff('pay.sub.verify',{submissionId:id,confirmedPesewas:200000,method:'BANK_STATEMENT',note:'ok'}),/CONFLICT/);
  assert.equal(rows('Pay_Allocations').filter(a=>a.submission_id===id).length,1);assert.equal(view(token).verifiedPesewas,200000);
});

check('Test 13: a verified partial payment updates the outstanding balance correctly',()=>{
  const {inv,token}=invoice(1234567);const r=evidence(token,BANK,500000,'TRF-13').data;
  const out=staff('pay.sub.verify',{submissionId:subId(r.reference),confirmedPesewas:450000,method:'BANK_STATEMENT',note:'Statement shows 4,500.00 not 5,000.00'});
  assert.equal(out.invoice.verifiedPesewas,450000);assert.equal(out.invoice.balancePesewas,784567);assert.equal(out.invoice.status,'PARTIALLY_PAID');
  const v=view(token);assert.equal(v.balancePesewas,784567);assert.equal(v.history[0].amountPesewas,450000,'customer sees the confirmed amount');assert.match(v.history[0].receiptNo,/^HC-RCT-\d{4}-\d{6}$/);
  assert.equal(rows('Pay_Invoices').find(i=>i.invoice_id===inv.invoice_id).status,'PARTIALLY_PAID');
});

check('Test 14: only a verified allocation meeting the deposit threshold authorizes the stage',()=>{
  const {inv,token}=invoice(1000000,{depositBp:8000,gates:{PROCUREMENT:5000,INSTALLATION:8000,DISPATCH:10000}});
  const slip=evidence(token,BANK,800000,'TRF-14-A').data;
  assert.equal(staff('pay.gate',{invoiceId:inv.invoice_id,stage:'INSTALLATION'}).authorized,false,'uploaded slip alone does not authorize');
  staff('pay.sub.verify',{submissionId:subId(slip.reference),confirmedPesewas:799999,method:'BANK_STATEMENT',note:'1 pesewa short'});
  let g=staff('pay.gate',{invoiceId:inv.invoice_id,stage:'INSTALLATION'});assert.equal(g.authorized,false);assert.equal(g.requiredPesewas,800000);
  assert.equal(staff('pay.gate',{invoiceId:inv.invoice_id,stage:'PROCUREMENT'}).authorized,true);
  const top=evidence(token,BANK,100,'TRF-14-B').data;staff('pay.sub.verify',{submissionId:subId(top.reference),confirmedPesewas:1,method:'BANK_STATEMENT',note:'top-up'});
  g=staff('pay.gate',{invoiceId:inv.invoice_id,stage:'INSTALLATION'});assert.equal(g.authorized,true);assert.equal(view(token).depositMet,true);
  assert.equal(staff('pay.gate',{invoiceId:inv.invoice_id,stage:'DISPATCH'}).authorized,false);
  const none=invoice(500000);assert.equal(staff('pay.gate',{invoiceId:none.inv.invoice_id,stage:'INSTALLATION'}).reason,'NO_APPROVED_TERMS','no universal default terms');
});

check('Test 15: an unauthorized user cannot change bank or MoMo beneficiary details',()=>{
  for(const who of [FIN,SUP,TECH,null])for(const op of ['pay.accounts.add','pay.accounts.approve','pay.accounts.deactivate','pay.accounts.setDefault'])
    assert.throws(()=>staff(op,{kind:'MOMO',provider:'MTN',accountName:'X',accountNumber:'0240000000',accountId:BANK,confirmLast4:'0123'},who),/FORBIDDEN/);
  const before=view(invoice(100000).token).methods.momo.length;
  const m=staff('pay.accounts.add',{kind:'MOMO',provider:'MTN',accountName:'Hover Consult',accountNumber:'0240000009'},OWNER);
  assert.equal(view(invoice(100000).token).methods.momo.length,before,'pending account not shown to customers');
  assert.throws(()=>staff('pay.accounts.approve',{accountId:m.accountId,confirmLast4:'0009'},OWNER),/RETRYABLE/,'cooling-off before approval');age(m.accountId);
  assert.throws(()=>staff('pay.accounts.approve',{accountId:m.accountId,confirmLast4:'1111'},OWNER),/INVALID_INPUT/,'wrong last 4 digits');
  staff('pay.accounts.approve',{accountId:m.accountId,confirmLast4:'0009'},OWNER);
  assert.equal(view(invoice(100000).token).methods.momo.length,before+1);
  assert.ok(audits.some(a=>a.action==='BENEFICIARY_ADDED')&&audits.some(a=>a.action==='BENEFICIARY_APPROVED'));
  assert.ok(mails.some(m=>/awaiting approval/.test(m.subject)),'owner alerted on beneficiary change');
  assert.throws(()=>staff('pay.settings.save',{paystackPageUrl:'https://evil.example/pay'},FIN),/FORBIDDEN/);
  assert.throws(()=>staff('pay.settings.save',{paystackPageUrl:'https://evil.example/pay'},OWNER),/INVALID_INPUT/);
});

check('Test 16: a forged Paystack webhook cannot create a verified payment',()=>{
  const {inv,token}=invoice(700000);
  const forged={event:'charge.success',data:{reference:'FAKE-REF-001',amount:700000,currency:'GHS',status:'success',metadata:{invoice_id:inv.invoice_id}}};
  let r=post(forged);assert.equal(r.success,false);assert.equal(r.error.code,'UNAUTHORIZED','raw webhook JSON is not accepted by /exec');
  r=post({channel:'pay',operation:'pay.webhook',payload:forged});assert.equal(r.success,false);assert.equal(r.error.code,'NOT_FOUND','no unauthenticated webhook operation exists');
  // A customer (or attacker holding the link) claims a Paystack reference that Paystack does not know.
  props.set('PAYSTACK_SECRET_KEY','sk_live_'+'x'.repeat(30));
  r=post({channel:'pay',operation:'pay.paystackReport',payload:{token,reference:'FAKE-REF-001',amountPesewas:700000}});
  assert.equal(r.success,true);assert.equal(r.data.status,'PENDING_VERIFICATION');assert.equal(view(token).verifiedPesewas,0);
  // A real but failed transaction, a GHS amount from another invoice, and a test-mode charge are all refused.
  paystack.set('PS-FAILED',{reference:'PS-FAILED',status:'failed',amount:700000,currency:'GHS',domain:'live',metadata:{custom_fields:[{value:inv.invoice_no}]}});
  paystack.set('PS-OTHER',{reference:'PS-OTHER',status:'success',amount:700000,currency:'GHS',domain:'live',metadata:{custom_fields:[{value:'HC-INV-2026-999999'}]}});
  paystack.set('PS-TEST',{reference:'PS-TEST',status:'success',amount:700000,currency:'GHS',domain:'test',metadata:{custom_fields:[{value:inv.invoice_no}]}});
  for(const ref of ['PS-FAILED','PS-OTHER','PS-TEST'])assert.equal(pay('pay.paystackReport',{token,reference:ref}).data.status,'UNDER_REVIEW',ref);
  assert.equal(view(token).verifiedPesewas,0);assert.equal(rows('Pay_Allocations').filter(a=>a.invoice_id===inv.invoice_id).length,0);
  // A genuine charge tagged with this invoice is credited at Paystack's amount, not the claimed one.
  paystack.set('PS-GOOD-1',{id:991,reference:'PS-GOOD-1',status:'success',amount:250000,currency:'GHS',domain:'live',paid_at:'2026-12-13T10:00:00Z',metadata:{custom_fields:[{display_name:'Quotation / Invoice / Order Reference',value:' '+inv.invoice_no.toLowerCase()+' '}]}});
  r=pay('pay.paystackReport',{token,reference:'PS-GOOD-1',amountPesewas:700000}).data;assert.equal(r.status,'VERIFIED');
  assert.equal(view(token).verifiedPesewas,250000);
  // Replaying the same good reference on another invoice cannot credit twice.
  const other=invoice(300000);assert.equal(pay('pay.paystackReport',{token:other.token,reference:'PS-GOOD-1'}).data.status,'DUPLICATE');assert.equal(view(other.token).verifiedPesewas,0);
  // Finance cannot hand-verify a Paystack claim while API verification is available; the owner can override with a note.
  const fake=rows('Pay_Submissions').find(s=>s.txn_ref==='FAKE-REF-001');
  assert.throws(()=>staff('pay.sub.verify',{submissionId:fake.submission_id,confirmedPesewas:700000,method:'PAYSTACK_DASHBOARD',note:'trust me'},FIN),/FORBIDDEN/);
  assert.throws(()=>staff('pay.sub.verify',{submissionId:fake.submission_id,confirmedPesewas:700000,method:'PAYSTACK_API',note:'x'},OWNER),/INVALID_INPUT/,'API method cannot be claimed by hand');
  props.delete('PAYSTACK_SECRET_KEY');
});

check('Paystack API mode: initialize with exact GHS amount and invoice metadata; credit only after verify',()=>{
  props.set('PAYSTACK_SECRET_KEY','sk_live_'+'y'.repeat(30));staff('pay.settings.save',{paystackMode:'API'},OWNER);
  const {inv,token}=invoice(900000),k=idem();
  const s=pay('pay.paystackStart',{token,amountPesewas:900000,email:'ama@example.test',idempotencyKey:k}).data;
  assert.equal(s.mode,'API');assert.match(s.authorizationUrl,/^https:\/\/checkout\.paystack\.com\//);
  const init=JSON.parse(fetchLog.find(f=>f.url.endsWith('/initialize')).o.payload);assert.equal(init.amount,900000);assert.equal(init.currency,'GHS');assert.equal(init.metadata.invoice_id,inv.invoice_id);
  assert.equal(pay('pay.paystackStart',{token,amountPesewas:900000,email:'ama@example.test',idempotencyKey:k}).data.reference,s.reference,'idempotent start');
  assert.equal(pay('pay.paystackStart',{token,amountPesewas:900001,email:'ama@example.test',idempotencyKey:idem()}).success,false,'cannot exceed balance');
  assert.equal(view(token).verifiedPesewas,0,'starting checkout credits nothing');
  const sub=rows('Pay_Submissions').find(x=>x.txn_ref===s.reference);
  paystack.set(s.reference,{id:5,reference:s.reference,status:'success',amount:900000,currency:'GHS',domain:'live',metadata:{invoice_id:inv.invoice_id,submission_id:sub.submission_id}});
  cache.delete('pay:reconcile');assert.equal(ctx.payReconcileJob().verified,1,'scheduled reconciliation verifies it');
  assert.equal(view(token).status,'PAID');assert.equal(ctx.payReconcileJob().throttled,true);
  staff('pay.settings.save',{paystackMode:'PAGE'},OWNER);props.delete('PAYSTACK_SECRET_KEY');
  assert.equal(pay('pay.paystackStart',{token:invoice(100000).token,amountPesewas:100000}).data.mode,'PAGE','without a key, customers use the payment page');
});

check('Test 17: an uploaded payment receipt is stored private and is never exposed as a public link',()=>{
  const {inv,token}=invoice(500000);const r=evidence(token,BANK,500000,'TRF-17',pdf('17'));assert.equal(r.success,true);
  const sub=rows('Pay_Submissions').find(s=>s.reference===r.data.reference),f=files.get(sub.evidence_file_id);
  assert.equal(f.access,'PRIVATE');assert.equal(f.permission,'NONE');assert.equal(f.mime,'application/pdf');
  assert.match(f.path,new RegExp('^root/Finance/Payment Evidence/\\d{4}/\\d{2}/'+inv.invoice_no+'$'));assert.equal(f.name,sub.submission_id+'.pdf');
  const customerFacing=JSON.stringify([r,pay('pay.view',{token})]);assert.ok(!customerFacing.includes(sub.evidence_file_id)&&!/drive\.google|docs\.google/.test(customerFacing));
  assert.throws(()=>staff('pay.sub.evidence',{submissionId:sub.submission_id},TECH),/FORBIDDEN/);
  assert.equal(staff('pay.sub.evidence',{submissionId:sub.submission_id},FIN).mimeType,'application/pdf','finance views it through the signed-in console');
});

check('Evidence upload: type decided by file bytes; 5 MB limit; JPG/PNG/PDF only',()=>{
  const {token}=invoice(500000);const base={token,channel:'BANK',accountId:BANK,amountPesewas:1000,paidOn:'2026-12-12',senderName:'Ama'};
  const exe=Buffer.from('MZ\x90\x00 fake exe').toString('base64'),html=Buffer.from('<html><script>x</script>').toString('base64');
  for(const [file,why] of [[{base64:exe,name:'slip.jpg'},'exe renamed .jpg'],[{base64:html,name:'slip.pdf'},'html renamed .pdf'],[{base64:jpeg('n'),name:'slip.pdf'},'name/content mismatch'],[{base64:Buffer.alloc(5242881,1).fill(Buffer.from([255,216,255]),0,3).toString('base64'),name:'big.jpg'},'over 5 MB']])
    assert.equal(pay('pay.submitEvidence',{...base,txnRef:'T-'+why,idempotencyKey:idem(),file}).error.code,'INVALID_INPUT',why);
  const png=Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),Buffer.from('png')]).toString('base64');
  assert.equal(pay('pay.submitEvidence',{...base,txnRef:'T-PNG',idempotencyKey:idem(),file:{base64:png,name:'s.png'}}).data.status,'PENDING_VERIFICATION');
  assert.equal(pay('pay.submitEvidence',{...base,accountId:'not-an-account',txnRef:'T-ACC',idempotencyKey:idem(),file:{base64:png,name:'s.png'}}).error.code,'INVALID_INPUT','receiving account must be an active one');
});

check('One payment allocated across two invoices of the same customer; overpayment flagged',()=>{
  const a=invoice(300000),b=invoice(200000);const r=evidence(a.token,BANK,600000,'TRF-SPLIT').data;
  assert.throws(()=>staff('pay.sub.verify',{submissionId:subId(r.reference),confirmedPesewas:600000,method:'BANK_STATEMENT',note:'x',allocations:[{invoiceId:a.inv.invoice_id,amountPesewas:300000},{invoiceId:b.inv.invoice_id,amountPesewas:200000}]}),/INVALID_INPUT/,'allocations must add up');
  const out=staff('pay.sub.verify',{submissionId:subId(r.reference),confirmedPesewas:600000,method:'BANK_STATEMENT',note:'split',allocations:[{invoiceId:a.inv.invoice_id,amountPesewas:400000},{invoiceId:b.inv.invoice_id,amountPesewas:200000}]});
  assert.equal(out.receipts.length,2);assert.equal(view(a.token).status,'OVERPAID');assert.equal(view(b.token).status,'PAID');
});

check('Reversal and refund keep the original records and write negative adjustments',()=>{
  const {inv,token}=invoice(500000);const r=evidence(token,BANK,500000,'TRF-REV').data,id=subId(r.reference);
  staff('pay.sub.verify',{submissionId:id,confirmedPesewas:500000,method:'BANK_STATEMENT',note:'ok'});
  assert.throws(()=>staff('pay.sub.refund',{submissionId:id,amountPesewas:100000,reason:'x'},FIN),/FORBIDDEN/);
  let o=staff('pay.sub.refund',{submissionId:id,amountPesewas:100000,reason:'Battery returned'},OWNER);assert.equal(o.status,'VERIFIED');assert.equal(view(token).balancePesewas,100000);
  o=staff('pay.sub.reverse',{submissionId:id,reason:'Bank recalled the transfer'},OWNER);assert.equal(o.status,'REVERSED');assert.equal(view(token).verifiedPesewas,0);
  const al=rows('Pay_Allocations').filter(a=>a.submission_id===id);assert.deepEqual(al.map(a=>[a.kind,a.amount_pesewas]),[['ALLOCATION',500000],['REFUND',-100000],['REVERSAL',-400000]]);
  assert.equal(view(token).status,'REFUNDED');
});

check('Customer sees requested-evidence notes, but never internal notes; finance roles enforced',()=>{
  const {token}=invoice(500000);const r=evidence(token,BANK,500000,'TRF-NOTE').data,id=subId(r.reference);
  staff('pay.sub.review',{submissionId:id,note:'internal: amount looks odd'});assert.equal(view(token).history[0].note,'');
  staff('pay.sub.requestEvidence',{submissionId:id,note:'Please upload the full bank statement page'});assert.equal(view(token).history[0].note,'Please upload the full bank statement page');
  staff('pay.sub.reject',{submissionId:id,note:'internal: not on statement'});assert.equal(view(token).history[0].note,'');
  for(const op of ['pay.summary','pay.sub.list','pay.invoice.list','pay.invoice.create','pay.sub.verify'])assert.throws(()=>staff(op,{},SUP),/FORBIDDEN/,op);
});

check('Accepted quotation: invoice copies the accepted revision total, not current prices',()=>{
  const data={Quotations:[{company_id:'HC',quote_id:'Q1',customer_id:'C1',status:'ACCEPTED',accepted_revision_id:'R1'}],Quote_Revisions:[{company_id:'HC',revision_id:'R1',total:4567800}],Customers:[{company_id:'HC',customer_id:'C1',name:'Kofi',phone_e164:'233200000000',email:''}]};
  ctx.records_=n=>data[n]||[];const inv=staff('pay.invoice.create',{quoteId:'Q1',description:'Accepted quote Q1',depositBp:8000});
  assert.equal(inv.total_pesewas,4567800);assert.throws(()=>staff('pay.invoice.create',{quoteId:'Q1',description:'again'}),/CONFLICT/,'one live invoice per quote');ctx.records_=()=>[];
});

check('Secrets and money: settings never return the Paystack secret; all amounts are integers',()=>{
  props.set('PAYSTACK_SECRET_KEY','sk_live_'+'z'.repeat(30));const s=JSON.stringify(staff('pay.settings.get',{},FIN));assert.ok(!s.includes('sk_live_'));assert.equal(JSON.parse(s).secretConfigured,true);props.delete('PAYSTACK_SECRET_KEY');
  const {token}=invoice(100000);assert.equal(pay('pay.submitEvidence',{token,channel:'BANK',accountId:BANK,amountPesewas:1000.5,txnRef:'T-FLOAT',paidOn:'2026-12-12',senderName:'A',idempotencyKey:idem(),file:{base64:jpeg('f'),name:'f.jpg'}}).error.code,'INVALID_INPUT');
  for(const a of rows('Pay_Allocations'))assert.ok(Number.isSafeInteger(a.amount_pesewas));
  assert.equal(lockDepth,0);assert.ok(lockCalls>20,'mutations run under LockService');
});
check('Checkout page: SolarMallGH order lines, order reference and email-on-file flag; no lines for other invoices',()=>{
  ctx.portalOrderItems_=ref=>ref==='HC-R-1'?[{sku:'HC-PV-600',item:'600W panel',qty:4,amountPesewas:520000}]:[];
  const a=invoice(520000,{sourceType:'PORTAL_REQUEST',sourceRef:'HC-R-1'}),v=view(a.token);
  assert.equal(v.orderRef,'HC-R-1');assert.equal(v.items.length,1);assert.equal(v.items[0].item,'600W panel');assert.equal(v.emailOnFile,true);
  const b=invoice(100000,{customer:{name:'Kojo',phone:'0244000002'}}),w=view(b.token);assert.equal(w.orderRef,'');assert.equal(w.items.length,0);assert.equal(w.emailOnFile,false);
  ctx.portalOrderItems_=()=>{throw Error('sheet gone');};assert.equal(view(a.token).items.length,0,'missing order data never breaks the page');
  delete ctx.portalOrderItems_;
});

console.log(results.map(r=>'PASS: '+r).join('\n'));
