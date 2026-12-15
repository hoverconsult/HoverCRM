// Browser test of the supplier portal (supplier.html#<token>) against a mocked Apps Script endpoint.
// Run: (cd customer-app && python3 -m http.server 8765) & node tests/e2e/supplier-page.e2e.js
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const BASE=process.env.BASE||'http://localhost:8765/',API='https://script.google.com/macros/s/TEST123/exec',TOKEN='S'.repeat(43);
const SHOTS=process.env.SHOTS||'';
(async()=>{
  const b=await chromium.launch(),errors=[],calls=[];
  const ctx=await b.newContext({viewport:{width:420,height:900},deviceScaleFactor:SHOTS?2:1});
  await ctx.route(/fonts\.googleapis/,r=>r.abort());
  await ctx.route(/config\.js$/,r=>r.fulfill({contentType:'text/javascript',body:`window.HC_CONFIG={apiUrl:'${API}',whatsapp:'233244358113'}`}));
  const old=new Date(Date.now()-9*86400000).toISOString();
  let subs=[{reference:'HC-V-261201-AAAAAA',kind:'UPDATE',productId:'p1',name:'Deye 5kW <b>inverter</b>',pricePesewas:640000,stockStatus:'IN_STOCK',stockQty:10,status:'REJECTED',statusText:'Not accepted',submittedAt:old,note:'Price above agreed rate'}];
  const view=()=>({supplier:{name:'Menshark Solar',code:'SUP-ABCDE',contactName:'Kofi'},linkExpiresAt:'2027-06-11T00:00:00Z',staleDays:7,priceStaleDays:30,quoteMaxBytes:5242880,
    categories:['INVERTER','BATTERY'],stockStatuses:['IN_STOCK'],hoverCatalogue:[{sku:'HC-INV-5K48',item:'5kW 48V hybrid inverter',unit:'Unit'},{sku:'HC-BAT-512-48',item:'5.12 Kwh 48v LiFePO4 battery',unit:'Unit'}],
    products:[{productId:'p1',supplierSku:'DY-5K',hoverSku:'HC-INV-5K48',name:'Deye 5kW <b>inverter</b>',brand:'Deye',model:'SUN-5K',category:'INVERTER',unit:'Unit',warrantyMonths:60,status:'ACTIVE',pricePesewas:650000,moq:'',priceState:'CURRENT',stockQty:12,stockStatus:'IN_STOCK',leadDays:2,replenishOn:'',stockConfirmedAt:old,stockState:'STALE'},
      {productId:'p2',supplierSku:'PY-1',hoverSku:'',name:'Pylontech 5.12kWh',brand:'Pylontech',model:'US5000',category:'BATTERY',unit:'Unit',warrantyMonths:'',status:'ACTIVE',pricePesewas:980000,moq:'',priceState:'CURRENT',stockQty:4,stockStatus:'LOW_STOCK',leadDays:'',replenishOn:'',stockConfirmedAt:new Date().toISOString(),stockState:'CONFIRMED'}],
    submissions:subs,needsConfirmation:true});
  await ctx.route(API,async r=>{const body=JSON.parse(r.request().postData());calls.push(body);
    const reply=o=>r.fulfill({contentType:'application/json',body:JSON.stringify(o)});
    if(body.channel!=='supplier')return reply({success:false,error:{code:'NOT_FOUND'}});
    if(body.payload.token!==TOKEN)return reply({success:false,error:{code:'UNAUTHORIZED'}});
    if(body.operation==='sup.view')return reply({success:true,data:view()});
    if(body.operation==='sup.confirmAll')return reply({success:true,data:{saved:2,autoApplied:2,pending:0}});
    if(body.operation==='sup.submit'){const n=body.payload.items.length;subs=[{reference:'HC-V-261213-BBBBBB',kind:'NEW_PRODUCT',productId:'',name:'Jinko 630W',pricePesewas:120000,stockStatus:'IN_STOCK',stockQty:200,status:'PENDING',statusText:'Waiting for Hover Consult review',submittedAt:new Date().toISOString(),note:''}].concat(subs);
      return reply({success:true,data:{batchReference:'HC-V-261213-BBBBBB',saved:n,autoApplied:0,pending:n,results:body.payload.items.map((x,i)=>({row:i+1,ok:true}))}});}
    return reply({success:false,error:{code:'NOT_FOUND'}});});
  const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error'&&!/fonts/.test(m.text()+(m.location().url||'')))errors.push(m.text()+' '+m.location().url);});

  // bad / missing token
  await p.goto(BASE+'supplier.html#'+'x'.repeat(43));await p.waitForSelector('#s-body .err');assert.match(await p.textContent('#s-body'),/not valid/);
  await p.goto(BASE+'supplier.html');await p.waitForSelector('#s-body .err');

  // good token
  await p.goto(BASE+'supplier.html#'+TOKEN);await p.waitForSelector('.s-prod');
  assert.equal(await p.textContent('#s-title'),'Menshark Solar');
  assert.ok((await p.innerHTML('.s-prod')).includes('Deye 5kW &lt;b&gt;inverter&lt;/b&gt;'),'escaped');
  assert.match(await p.textContent('.s-prod[data-id=p1]'),/Stock needs confirming/);assert.match(await p.textContent('.s-prod[data-id=p2]'),/Stock confirmed/);
  assert.match(await p.textContent('.s-table'),/Price above agreed rate/);
  if(SHOTS)await p.screenshot({path:path.join(SHOTS,'supplier-1-home.png'),fullPage:true});

  await p.click('#s-same');await p.waitForSelector('#s-same-msg:not([hidden])');assert.match(await p.textContent('#s-same-msg'),/2 item\(s\) confirmed/);
  assert.equal(calls.filter(c=>c.operation==='sup.confirmAll').length,1);await p.waitForTimeout(1400);

  // change a price on p1
  assert.ok(await p.isDisabled('#s-send'));
  await p.click('.s-prod[data-id=p1] summary');await p.fill('.s-prod[data-id=p1] [name=price]','6,630');await p.selectOption('.s-prod[data-id=p1] [name=stockStatus]','LOW_STOCK');await p.fill('.s-prod[data-id=p1] [name=stockQty]','3');
  assert.equal(await p.textContent('#s-count'),'1 change(s) ready to send');
  // add a new component (validation first)
  await p.click('details.s-card:has(#s-new) > summary');await p.click('#s-new button[type=submit]');assert.match(await p.textContent('#s-new-err'),/item name, category, stock status, price/);
  await p.fill('#s-new [name=name]','Jinko 630W');await p.selectOption('#s-new [name=category]','PANEL');await p.fill('#s-new [name=price]','1200');await p.selectOption('#s-new [name=stockStatus]','IN_STOCK');await p.fill('#s-new [name=stockQty]','200');await p.fill('#s-new [name=supplierSku]','JK-630');
  await p.click('#s-new button[type=submit]');await p.waitForSelector('#s-new-list li');assert.equal(await p.textContent('#s-count'),'2 change(s) ready to send');
  // bulk file
  await p.click('details.s-card:has(#s-file) > summary');await p.setInputFiles('#s-file','tests/fixtures/supplier-filled.xlsx');await p.waitForSelector('#s-bulk p');
  const bulkText=await p.textContent('#s-bulk');assert.match(bulkText,/2 row\(s\) ready/);assert.match(bulkText,/BAD-1/);
  assert.equal(await p.textContent('#s-count'),'4 change(s) ready to send');
  // quotation must be a real PDF/JPG/PNG
  await p.setInputFiles('#s-quote',{name:'quote.pdf',mimeType:'application/pdf',buffer:Buffer.from('MZ not a pdf')});await p.click('#s-send');await p.waitForFunction(()=>/PDF, JPG or PNG/.test(document.querySelector('#s-msg').textContent));
  await p.setInputFiles('#s-quote',{name:'quote.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4 quotation')});
  if(SHOTS)await p.screenshot({path:path.join(SHOTS,'supplier-2-changes.png'),fullPage:true});
  await p.click('#s-send');await p.waitForFunction(()=>/Sent 4 line/.test(document.querySelector('#s-msg').textContent));
  const sent=calls.find(c=>c.operation==='sup.submit').payload;
  assert.match(sent.idempotencyKey,/^[A-Za-z0-9-]{16,64}$/);assert.equal(sent.file.name,'quote.pdf');assert.equal(Buffer.from(sent.file.base64,'base64').toString(),'%PDF-1.4 quotation');
  assert.deepEqual(sent.items[0],{productId:'p1',pricePesewas:663000,stockStatus:'LOW_STOCK',stockQty:3});
  assert.deepEqual(sent.items[1],{name:'Jinko 630W',category:'PANEL',supplierSku:'JK-630',unit:'Unit',stockStatus:'IN_STOCK',pricePesewas:120000,stockQty:200});
  assert.equal(sent.items[2].supplierSku,'DY-5K');assert.equal(sent.items[2].productId,'p1','bulk row with an existing code updates that product');assert.equal(sent.items[3].supplierSku,'PY-512');
  assert.ok(sent.items.every(i=>!Object.keys(i).some(k=>k.startsWith('_'))),'no client-only fields sent');
  await p.waitForFunction(()=>/received/.test(document.querySelector('#s-msg')?.textContent||''),null,{timeout:5000});
  assert.match(await p.textContent('.s-table'),/Waiting for Hover Consult review/);
  if(SHOTS)await p.screenshot({path:path.join(SHOTS,'supplier-3-sent.png'),fullPage:true});
  assert.deepEqual(errors,[]);assert.ok(calls.every(c=>c.channel==='supplier'));
  await b.close();console.log('PASS: supplier portal page (bad link, confirm-all, edit, add, bulk xlsx, quotation check, send payload)');
})().catch(e=>{console.error(e);process.exit(1);});
