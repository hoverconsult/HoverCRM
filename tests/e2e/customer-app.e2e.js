// Browser test of the customer app against a mocked Apps Script endpoint.
// Run: (cd customer-app && python3 -m http.server 8765) & node tests/e2e/customer-app.e2e.js
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const BASE=process.env.BASE||'http://localhost:8765/',API='https://script.google.com/macros/s/TEST123/exec';
(async()=>{
  const b=await chromium.launch(),errors=[],calls=[];
  const ctx=await b.newContext({viewport:{width:1280,height:900}});
  await ctx.route(/fonts\.googleapis/,r=>r.abort());
  await ctx.route(/config\.js$/,r=>r.fulfill({contentType:'text/javascript',body:`window.HC_CONFIG={apiUrl:'${API}',whatsapp:'233244358113'}`}));
  await ctx.route(API,async r=>{const body=JSON.parse(r.request().postData());calls.push(body);assert.equal(r.request().headers()['content-type'].startsWith('text/plain'),true);
    const data={'portal.config':{commissionPct:5},'portal.order':{reference:'HC-R-261213-ABCDE',estimatePesewas:123400,lines:[]},'portal.ticket':{reference:'HC-T-261213-ABCDE',status:'OPEN'},'portal.registerSystem':{reference:'HC-S-261213-ABCDE'},'portal.referral.join':{code:'HCTEST22',commissionPct:5},'portal.quote':{total:5860400},'portal.ticketPhoto':{photoId:'p1',count:1},'portal.ticketStatus':{reference:'HC-T-261215-ABCDE',stage:'ASSIGNED',workOrderReference:'HC-W-261215-QWERT',scheduledDate:'2026-12-18',completionSummary:''}}[body.operation];
    r.fulfill({contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({success:true,data})});});
  const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));
  // Referral link is remembered
  await p.goto(BASE+'?ref=HCFRIEND#/components');await p.waitForSelector('[data-add]');
  // Components: add two items, submit
  await p.locator('[data-add]').first().click();await p.locator('[data-add]').nth(1).click();
  assert.equal(await p.textContent('#cart-count'),'2');
  await p.goto(BASE+'#/cart');await p.waitForSelector('#cart-form');
  await p.click('#cart-form button[type=submit]');assert.match(await p.textContent('#cart-form .result'),/highlighted/);
  await p.fill('#cart-form [name=name]','Ama Mensah');await p.fill('#cart-form [name=phone]','024 435 8113');await p.fill('#cart-form [name=location]','Dawhenya');await p.check('#cart-form [name=consent]');
  await p.click('#cart-form button[type=submit]');await p.waitForSelector('#cart-form .result.ok');
  let o=calls.find(c=>c.operation==='portal.order');assert.equal(o.channel,'customer');assert.equal(o.payload.kind,'COMPONENTS');assert.equal(o.payload.items.length,2);assert.equal(o.payload.referralCode,'HCFRIEND');
  assert.match(await p.textContent('#cart-form .result'),/HC-R-261213-ABCDE/);assert.equal(await p.isHidden('#cart-count'),true,'cart cleared');
  // Package that passes: request package, schematic beside materials
  await p.goto(BASE+'#/packages/HC-2000-4H-BS');await p.waitForSelector('#pkg-form');
  assert.equal(await p.locator('.schematic img').getAttribute('src'),'schematics/HC-2000-4H-BS.svg');
  assert.equal(await p.locator('.boq tbody tr:not(.grp)').count()>5,true);assert.match(await p.textContent('#pkg .badge'),/Engineer checked/);
  const mat=await p.locator('.materials').boundingBox(),fig=await p.locator('.schematic').boundingBox();assert(fig.x>mat.x+mat.width-1,'diagram sits beside materials on desktop');
  await p.click('#live button');await p.waitForSelector('#live .ok');
  await p.fill('#pkg-form [name=name]','Kofi');await p.fill('#pkg-form [name=phone]','0201234567');await p.fill('#pkg-form [name=location]','Tema');await p.check('#pkg-form [name=consent]');
  await p.click('#pkg-form button[type=submit]');await p.waitForSelector('#pkg-form .result.ok');
  o=calls.filter(c=>c.operation==='portal.order').at(-1);assert.equal(o.payload.kind,'PACKAGE');assert.equal(o.payload.packageId,'HC-2000-4H-BS');assert.equal(o.payload.feasibility,'PASS');
  // Failing package: only a redesign request is offered
  await p.goto(BASE+'#/packages/HC-3000-12H-BS');await p.waitForSelector('text=Needs redesign');
  assert.match(await p.textContent('#pkg .badge'),/Needs redesign/);assert.match(await p.textContent('#pkg-form button[type=submit]'),/corrected design/);
  await p.fill('#pkg-form [name=name]','Kofi');await p.fill('#pkg-form [name=phone]','0201234567');await p.fill('#pkg-form [name=location]','Tema');await p.check('#pkg-form [name=consent]');
  await p.click('#pkg-form button[type=submit]');await p.waitForSelector('#pkg-form .result.ok');
  assert.equal(calls.filter(c=>c.operation==='portal.order').at(-1).payload.kind,'REDESIGN');
  // Finder updates result
  await p.goto(BASE+'#/packages');await p.selectOption('#f-load','5000');await p.check('[name=f-type][value=BS]');await p.waitForTimeout(100);
  assert.match(await p.textContent('#finder-result h2'),/5,000 W/);
  // Report a problem and register a system
  await p.goto(BASE+'#/report');await p.fill('#ticket-form [name=description]','Battery drains in one hour');await p.fill('#ticket-form [name=name]','Esi');await p.fill('#ticket-form [name=phone]','0551112222');await p.fill('#ticket-form [name=location]','Kasoa');
  await p.setInputFiles('#ticket-form [name=photos]',[{name:'a.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==','base64')}]);await p.waitForSelector('#ticket-thumbs img');
  await p.click('#ticket-form button[type=submit]');await p.waitForSelector('#ticket-form .result.ok >> text=photo attached');assert.match(await p.textContent('#ticket-form .result'),/HC-T-/);
  const photo=calls.find(c=>c.operation==='portal.ticketPhoto');assert.equal(photo.payload.reference,'HC-T-261213-ABCDE');assert.equal(photo.payload.phone,'0551112222');assert(Buffer.from(photo.payload.base64,'base64')[0]===255,'sent as JPEG');
  await p.click('[data-tab=register]');await p.fill('#system-form [name=inverter]','Growatt 5kW');await p.fill('#system-form [name=name]','Esi');await p.fill('#system-form [name=phone]','0551112222');await p.fill('#system-form [name=location]','Kasoa');
  await p.click('#system-form button[type=submit]');await p.waitForSelector('#system-form .result.ok');
  // Referral join shows share link
  await p.goto(BASE+'#/refer');await p.fill('#refer-form [name=name]','Yaw');await p.fill('#refer-form [name=phone]','0244000000');await p.check('#refer-form [name=consent]');
  await p.click('#refer-form button[type=submit]');await p.waitForSelector('#refer-mine .code');assert.match(await p.inputValue('#ref-link'),/\?ref=HCTEST22$/);
  // No staff entry points on customer pages
  const txt=await p.evaluate(()=>document.body.innerText);assert(!/staff|technician|warehouse|admin/i.test(txt),txt.match(/.{30}(staff|technician|warehouse|admin).{30}/i)?.[0]);
  // Track my report: reference + phone, shows stage and planned date
  await p.goto(BASE+'#/report?tab=track');await p.waitForSelector('#track-form:not([hidden])');
  await p.fill('#track-form [name=reference]','hc-t-26');await p.fill('#track-form [name=phone]','0244358113');await p.click('#track-form button[type=submit]');assert.match(await p.textContent('#track-form .result'),/exactly as you received it/);
  await p.fill('#track-form [name=reference]','hc-t-261215-abcde');await p.click('#track-form button[type=submit]');await p.waitForSelector('#track-form .result.ok ol.track');
  const tr=calls.filter(c=>c.operation==='portal.ticketStatus').pop();assert.deepEqual(tr.payload,{reference:'HC-T-261215-ABCDE',phone:'0244358113'});
  assert.equal(await p.locator('#track-form ol.track li.done').count(),2);assert.match(await p.textContent('#track-form li.now'),/Technician assigned/);assert.match(await p.textContent('#track-form .result'),/Planned visit: .*2026/);
  // Without an API URL the app falls back to WhatsApp
  const p2=await b.newPage();await p2.route(/fonts\.googleapis/,r=>r.abort());
  // Never let a test reach the live Apps Script: force an empty API URL for this page.
  await p2.route(/config\.js$/,r=>r.fulfill({contentType:'text/javascript',body:"window.HC_CONFIG={apiUrl:'',whatsapp:'233244358113'}"}));await p2.route(/script\.google\.com/,r=>r.abort());await p2.goto(BASE+'#/report');
  await p2.fill('#ticket-form [name=description]','No power');await p2.fill('#ticket-form [name=name]','Esi');await p2.fill('#ticket-form [name=phone]','0551112222');await p2.fill('#ticket-form [name=location]','Kasoa');
  await p2.click('#ticket-form button[type=submit]');await p2.waitForSelector('#ticket-form .result.err a[href^="https://wa.me/233244358113"]');
  assert.deepEqual(errors,[]);console.log('PASS: customer app e2e (components, package+schematic, redesign guard, report, register, referral, ticket photos, track my report, WhatsApp fallback)');await b.close();
})().catch(e=>{console.error(e);process.exit(1);});
