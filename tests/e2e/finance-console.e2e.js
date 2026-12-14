// Browser test of the staff console Payments panel against a mocked google.script.run.
const {chromium}=require('playwright'),fs=require('fs'),assert=require('assert');
(async()=>{const b=await chromium.launch(),errs=[],calls=[];
async function open(role){const p=await b.newPage({viewport:{width:900,height:1000}});p.on('pageerror',e=>errs.push(e.message));p.on('dialog',d=>d.accept('0009'));await p.exposeFunction('logCall',x=>calls.push(JSON.parse(x)));
const mock=`<script>
const sub={submissionId:'s1',reference:'HC-P-261213-AAAAAA',invoiceNo:'HC-INV-2026-000001',customerName:'Ama <i>M</i>',channel:'BANK',amountPesewas:4000000,txnRef:'FT1',paidOn:'2026-12-12',senderName:'Ama',senderPhone:'',hasEvidence:true,evidenceMime:'image/png',status:'PENDING_VERIFICATION',submittedAt:'2026-12-13'};
const D={'pay.summary':{pendingSubmissions:1,openInvoices:1,outstandingPesewas:5000000,verifiedPesewas:0,accountsPending:1,settings:{integrationStatus:'PAGE_MANUAL_CHECK'}},'pay.sub.list':[sub],
'pay.invoice.list':[{invoiceId:'i1',invoiceNo:'HC-INV-2026-000001',customerName:'Ama',customerPhone:'233244000001',description:'5kW system',totalPesewas:5000000,verifiedPesewas:0,balancePesewas:5000000,depositPesewas:4000000,depositMet:false,gates:{INSTALLATION:8000},status:'UNPAID',sourceType:'MANUAL',sourceRef:''}],
'pay.accounts.list':[{accountId:'a1',kind:'MOMO',provider:'MTN',accountName:'Hover Consult',accountNumber:'0240000009',status:'PENDING_APPROVAL',createdAt:'t',createdBy:'u'}],
'pay.settings.get':{paystackPageUrl:'https://paystack.shop/pay/hoverconsult-pay',paystackMode:'PAGE',environment:'LIVE',secretConfigured:false,integrationStatus:'PAGE_MANUAL_CHECK',linkDays:90,evidenceMaxBytes:5242880},
'pay.sub.evidence':{mimeType:'image/png',base64:'iVBORw0KGgo='},'pay.link.issue':{url:'https://hoverconsult.github.io/hovercrm/#/pay/'+'T'.repeat(43),expiresAt:'2027-03-13T00:00:00Z'}};
window.google={script:{run:new Proxy({},{get(t,k){if(k==='withSuccessHandler')return s=>({withFailureHandler:f=>new Proxy({},{get(_,name){return (...a)=>{if(name==='nativeCall')logCall(JSON.stringify([a[0],a[1]]));setTimeout(()=>{if(name==='nativeLogin')s({session:'x'.repeat(43),role:'${role}'});else if(name==='nativeCall')s({success:true,data:D[a[0]]||{ok:1}});else s({})},5)}}})})}})}};</script>`;
await p.setContent(fs.readFileSync('apps-script/Index.html','utf8').replace('<head>','<head>'+mock));await p.fill('#email','f@x.com');await p.fill('#key','k');await p.click('#login');await p.waitForSelector('#app:not([hidden])');const n=p.locator('[data-nav=payments]');if(await n.count())await n.click();return p;}
// Finance: sees payments, not the customer portal; can verify; cannot change accounts or settings
let p=await open('FINANCE');await p.waitForSelector('#payments:not([hidden]) #ysubs .prow');
assert(await p.isHidden('#portal'));assert((await p.textContent('#ysum')).includes('1 payments to verify'));assert((await p.innerHTML('#ysubs')).includes('Ama &lt;i&gt;M&lt;/i&gt;'),'escaped');
await p.click('text=View evidence');await p.waitForSelector('#yview img');
const row='#ysubs .prow';await p.fill(row+' input[aria-label^="Amount actually"]','40,000.00');await p.fill(row+' input[placeholder^="Note"]','GCB statement 13/12 line 4');
await p.click('text=Verify and issue receipt');await p.waitForTimeout(80);
const v=calls.find(c=>c[0]==='pay.sub.verify');assert.deepEqual(v[1],{submissionId:'s1',confirmedPesewas:4000000,method:'BANK_STATEMENT',note:'GCB statement 13/12 line 4'});
await p.click('[data-y=invoices]');await p.waitForSelector('#yinvs .prow');await p.click('text=Issue payment link');await p.waitForSelector('#yinvs input[readonly]');
assert((await p.inputValue('#yinvs input[readonly]')).includes('#/pay/'));
await p.click('[data-y=accounts]');await p.waitForSelector('#yaccts .prow');assert(await p.isHidden('#yaddacct'));assert.equal(await p.locator('#yaccts button').count(),0,'finance cannot approve/deactivate');
await p.click('[data-y=settings]');await p.waitForSelector('#ys_paystackPageUrl');assert(await p.getAttribute('#ys_paystackPageUrl','readonly')!==null);assert((await p.textContent('#yset')).includes('NOT set'));
// Owner: approves account by re-typing last 4 digits
p=await open('OWNER');await p.waitForSelector('#payments:not([hidden])');await p.click('[data-y=accounts]');await p.waitForSelector('#yaccts .prow');
await p.fill('#yaccts input[placeholder^="Re-type"]','0009');await p.click('text=Approve (customers will see it)');await p.waitForTimeout(80);
assert.deepEqual(calls.find(c=>c[0]==='pay.accounts.approve')[1],{accountId:'a1',confirmLast4:'0009'});
// Supervisor/technician: no payments panel
p=await open('TECHNICIAN');await p.waitForTimeout(100);assert(await p.isHidden('#payments'));
assert.deepEqual(errs,[]);await b.close();console.log('PASS: finance console (role visibility, evidence view, verify payload, link issue, owner-only accounts and settings)');
})().catch(e=>{console.error(e);process.exit(1)});
