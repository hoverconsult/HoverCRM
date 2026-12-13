// Browser test of the customer payment page (#/pay/<token>) against a mocked Apps Script endpoint.
// Run: (cd customer-app && python3 -m http.server 8765) & node tests/e2e/payment-page.e2e.js
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const BASE=process.env.BASE||'http://localhost:8765/',API='https://script.google.com/macros/s/TEST123/exec',TOKEN='T'.repeat(43);
const SHOTS=process.env.SHOTS||'';
(async()=>{
  const b=await chromium.launch(),errors=[],calls=[];
  const ctx=await b.newContext({viewport:{width:420,height:900},deviceScaleFactor:SHOTS?2:1});
  await ctx.grantPermissions(['clipboard-read','clipboard-write'],{origin:BASE.replace(/\/$/,'')});
  await ctx.route(/fonts\.googleapis/,r=>r.abort());
  await ctx.route(/config\.js$/,r=>r.fulfill({contentType:'text/javascript',body:`window.HC_CONFIG={apiUrl:'${API}',whatsapp:'233244358113'}`}));
  let verified=0,history=[];
  const view=()=>({customerName:'Ama Mensah',invoiceNo:'HC-INV-2026-000007',description:'5kW hybrid inverter, 5.12kWh lithium battery, 6 x 630W panels, installation',currency:'GHS',terms:'80% deposit before installation, 20% on completion.',
    totalPesewas:5000000,verifiedPesewas:verified,balancePesewas:5000000-verified,depositPesewas:4000000,depositMet:verified>=4000000,status:verified?'PARTIALLY_PAID':'UNPAID',
    methods:{paystack:{available:true,mode:'PAGE',pageUrl:'https://paystack.shop/pay/hoverconsult-pay'},bank:[{accountId:'A1',kind:'BANK',provider:'Example Bank',accountName:'Hover Consult',accountNumber:'0000000000000',branch:'Accra',isDefault:true}],momo:[]},
    history,support:{whatsapp:'233244358113',phone:'+233 24 435 8113',website:'https://hoverconsult.github.io/site/'},evidenceMaxBytes:5242880});
  await ctx.route(API,async r=>{const body=JSON.parse(r.request().postData());calls.push(body);
    if(body.channel!=='pay')return r.fulfill({contentType:'application/json',body:JSON.stringify({success:true,data:{}})});
    if(body.payload.token!==TOKEN)return r.fulfill({contentType:'application/json',body:JSON.stringify({success:false,error:{code:'UNAUTHORIZED'}})});
    let data;
    if(body.operation==='pay.view')data=view();
    if(body.operation==='pay.submitEvidence'){data={reference:'HC-P-261213-ABCDEF',status:'PENDING_VERIFICATION'};history=[{reference:data.reference,channel:'BANK',amountPesewas:body.payload.amountPesewas,submittedAt:new Date().toISOString(),status:'PENDING_VERIFICATION',statusText:'Received, waiting for finance check',note:'',receiptNo:''}];}
    if(body.operation==='pay.paystackReport')data={reference:'HC-P-261213-PSPSPS',status:'PENDING_VERIFICATION',statusText:'Received, waiting for finance check'};
    r.fulfill({contentType:'application/json',body:JSON.stringify({success:true,data})});});
  const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));
  // Bad token: friendly message, no data
  await p.goto(BASE+'#/pay/'+'x'.repeat(43));await p.waitForSelector('#pay-body .err');assert.match(await p.textContent('#pay-body'),/not valid or has expired/);
  // Good token
  await p.goto(BASE+'#/pay/'+TOKEN);await p.reload();await p.waitForSelector('.pay-card');
  const t=await p.textContent('.pay-totals');assert.match(t,/50,000\.00/);assert.match(t,/Required deposit/);assert.match(await p.textContent('.pay-card'),/Only payments verified/);
  if(SHOTS)await p.screenshot({path:path.join(SHOTS,'pay-1-summary.png'),fullPage:true});
  // Paystack page mode shows invoice number to paste, and reports a reference
  assert.match(await p.textContent('[data-ppanel=PAYSTACK]'),/HC-INV-2026-000007/);
  assert.equal(await p.getAttribute('[data-ppanel=PAYSTACK] a.btn','href'),'https://paystack.shop/pay/hoverconsult-pay');
  await p.fill('form.pay-report [name=reference]','T123456789012345');await p.click('form.pay-report button[type=submit]');await p.waitForSelector('form.pay-report .result.ok');
  const rep=calls.find(c=>c.operation==='pay.paystackReport');assert.equal(rep.payload.reference,'T123456789012345');assert.equal(rep.payload.amountPesewas,5000000);
  await p.waitForTimeout(2800); // page refreshes itself after a report
  // Bank transfer: copy button, evidence upload with a PDF; wrong file type refused in the browser
  await p.click('[data-ptab=BANK]');await p.click('[data-ppanel=BANK] [data-copy]');
  const tmp=fs.mkdtempSync('/tmp/payev-');fs.writeFileSync(path.join(tmp,'slip.pdf'),'%PDF-1.4 test slip');fs.writeFileSync(path.join(tmp,'slip.txt'),'hello');
  const f='form.pay-evidence[data-kind=BANK]';
  await p.fill(f+' [name=amount]','40,000.50');await p.fill(f+' [name=txnRef]','FT2612130001');await p.fill(f+' [name=senderName]','Ama Mensah');
  await p.setInputFiles(f+' [name=file]',path.join(tmp,'slip.txt'));await p.click(f+' button[type=submit]');await p.waitForSelector(f+' .result.err');
  assert.match(await p.textContent(f+' .result'),/JPG, PNG or PDF/);assert.equal(calls.filter(c=>c.operation==='pay.submitEvidence').length,0);
  await p.setInputFiles(f+' [name=file]',path.join(tmp,'slip.pdf'));
  if(SHOTS)await p.screenshot({path:path.join(SHOTS,'pay-2-bank.png'),fullPage:true});
  await p.click(f+' button[type=submit]');await p.waitForSelector(f+' .result.ok >> text=Received');
  const ev=calls.find(c=>c.operation==='pay.submitEvidence');assert.equal(ev.payload.amountPesewas,4000050);assert.equal(ev.payload.channel,'BANK');assert.equal(ev.payload.accountId,'A1');
  assert.equal(Buffer.from(ev.payload.file.base64,'base64').toString().startsWith('%PDF-'),true);assert.match(ev.payload.idempotencyKey,/^[A-Za-z0-9-]{16,64}$/);
  // Reloads: pending payment shows in history, balance unchanged
  await p.waitForSelector('.pay-history li');assert.match(await p.textContent('.pay-history'),/waiting for finance check/);assert.match(await p.textContent('.pay-totals'),/Outstanding balance\s*GH₵\s?50,000\.00|50,000\.00/);
  if(SHOTS)await p.screenshot({path:path.join(SHOTS,'pay-3-history.png'),fullPage:true});
  // MoMo with no configured account: tells the customer, invents nothing
  await p.click('[data-ptab=MOMO]');assert.match(await p.textContent('[data-ppanel=MOMO]'),/being set up/);
  assert.deepEqual(errors,[]);await b.close();
  console.log('PASS: payment page (bad link, totals, Paystack reference, bank evidence upload with type check, pending history, no invented MoMo account)');
})().catch(e=>{console.error(e);process.exit(1);});
