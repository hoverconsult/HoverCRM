// Solar Mall stock flags and cookie notice, against a mocked Apps Script endpoint.
// Run: (cd customer-app && python3 -m http.server 8765) & node tests/e2e/stock-flags.e2e.js
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const BASE=process.env.BASE||'http://localhost:8765/',API='https://script.google.com/macros/s/TEST123/exec',SHOTS=process.env.SHOTS||'';
const items=JSON.parse(fs.readFileSync(path.join(__dirname,'..','..','customer-app','data','catalogue.json'),'utf8')).items;
const OUT=items[0],LATER=items[1],LIVE=items[2];
(async()=>{
  const b=await chromium.launch(),errors=[],calls=[];
  const ctx=await b.newContext({viewport:{width:420,height:900},deviceScaleFactor:SHOTS?2:1});
  await ctx.route(/fonts\.googleapis/,r=>r.abort());
  await ctx.route(/config\.js$/,r=>r.fulfill({contentType:'text/javascript',body:`window.HC_CONFIG={apiUrl:'${API}',whatsapp:'233244358113'}`}));
  let stock={[OUT.sku]:{status:'OUT_OF_STOCK'},[LATER.sku]:{status:'ON_ORDER',leadDays:5},[LIVE.sku]:{status:'IN_STOCK'}};
  await ctx.route(API,async r=>{const body=JSON.parse(r.request().postData());calls.push(body);
    const data={'portal.prices':{currency:'GHS',components:{},packagePrices:false,packages:{},stock},'portal.config':{commissionPct:0}}[body.operation];
    r.fulfill({contentType:'application/json',body:JSON.stringify(data?{success:true,data}:{success:false,error:{code:'CONFLICT'}})});});
  const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));
  // A customer who added the item before it sold out
  await p.goto(BASE);await p.evaluate(s=>localStorage.setItem('hc:cart',JSON.stringify([{sku:s,qty:2}])),OUT.sku);
  await p.goto(BASE+'#/components');await p.reload();
  // Cookie notice: shown once, links to the policy, gone after OK
  await p.waitForSelector('#hc-cookie');assert.equal(await p.getAttribute('#hc-cookie a','href'),'https://hoverconsult.com/cookies/');
  assert.match(await p.textContent('.foot .legal'),/Privacy policy · Cookie policy/);
  await p.waitForSelector(`[aria-label="${OUT.item} is out of stock"]`);
  const row=p.locator('.item',{has:p.locator(`text=${OUT.item}`)}).first();
  assert.match(await row.textContent(),/Out of stock/);assert.equal(await row.locator('button').isDisabled(),true,'Add button disabled');
  assert.match(await p.locator('.item',{has:p.locator(`text=${LATER.item}`)}).first().textContent(),/On order · about 5 days/);
  assert.match(await p.locator('.item',{has:p.locator(`text=${LIVE.item}`)}).first().textContent(),/In stock/);
  if(SHOTS)await p.screenshot({path:path.join(SHOTS,'stock-1-catalogue.png')});
  await p.click('#hc-cookie button');assert.equal(await p.$('#hc-cookie'),null);await p.reload();await p.waitForSelector('.item');assert.equal(await p.$('#hc-cookie'),null,'notice remembered');
  // Cart: sold-out line flagged, order blocked until removed
  await p.locator('[data-add]:not([disabled])').first().click();
  await p.goto(BASE+'#/cart');await p.waitForSelector('#drop-oos');
  if(SHOTS)await p.screenshot({path:path.join(SHOTS,'stock-2-cart.png'),fullPage:true});
  await p.fill('#cart-form [name=name]','Ama Mensah');await p.fill('#cart-form [name=phone]','024 435 8113');await p.fill('#cart-form [name=location]','Dawhenya');await p.check('#cart-form [name=consent]');
  await p.click('#cart-form button[type=submit]');assert.match(await p.textContent('#cart-form .result'),/Remove the out-of-stock items/);
  assert.equal(calls.filter(c=>c.operation==='portal.order').length,0,'nothing sent');
  await p.click('#drop-oos');await p.waitForSelector('#cart-form');assert.equal(await p.$('#drop-oos'),null);assert.equal(await p.locator('#cart tbody tr').count(),1);
  // Sold out between page load and submit: server says CONFLICT, the app refreshes stock and explains
  await p.fill('#cart-form [name=name]','Ama Mensah');await p.fill('#cart-form [name=phone]','024 435 8113');await p.fill('#cart-form [name=location]','Dawhenya');await p.check('#cart-form [name=consent]');
  stock={...stock,[LATER.sku]:{status:'OUT_OF_STOCK'}};
  await p.click('#cart-form button[type=submit]');await p.waitForSelector('#drop-oos');
  assert.match(await p.textContent('#cart-form .result'),/just went out of stock/);
  assert.equal(calls.filter(c=>c.operation==='portal.order').length,1);
  assert.deepEqual(errors,[]);await b.close();
  console.log('PASS: stock flags (out-of-stock badge and disabled Add, on-order and in-stock badges, cart blocks sold-out lines, server sold-out refusal) and cookie notice');
})().catch(e=>{console.error(e);process.exit(1);});
