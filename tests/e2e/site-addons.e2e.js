// hoverconsult.com additions in a real browser, on a stand-in corporate site built by tools/vercel-build.mjs:
// form copies (valid submissions only, no honeypot, no files), calculator start once, Clinic article read,
// Careers (jobs, CV upload, status check), Our work gallery (live photos replace the illustrative ones), Branches.
const {chromium}=require('playwright'),assert=require('assert'),fs=require('fs'),path=require('path'),os=require('os'),http=require('http');
const SHOTS=process.env.SHOTS||'';
(async()=>{
 const site=fs.mkdtempSync(path.join(os.tmpdir(),'site-e2e-'));fs.mkdirSync(path.join(site,'clinic','lithium'),{recursive:true});fs.mkdirSync(path.join(site,'assets','panels'),{recursive:true});
 const page=(body,attrs='')=>`<!doctype html><html><head><meta charset="utf-8"><title>T | Hover Consult</title></head><body${attrs}><main>${body}</main><footer class="site-footer"><div><strong>Explore</strong><a href="shop.html">Hardware guide and shop</a></div></footer></body></html>`;
 fs.writeFileSync(path.join(site,'index.html'),page(`<nav id="primaryNav"><a href="#c">Load Estimator</a><a class="nav-cta" href="book-consultation.html">Book</a></nav>
<section id="calculator"><button id="addLoad" type="button">Add appliance</button><input id="w" value="10"></section>
<section class="request-section"><form id="requestForm" novalidate><label>Full name <span aria-hidden="true">*</span><input name="name" required></label><label>Phone <span aria-hidden="true">*</span><input name="phone" required></label><label>Requirement <span aria-hidden="true">*</span><textarea name="message" required></textarea></label><input name="website" class="honeypot"><button type="submit">Send</button></form></section>
<script>document.getElementById('requestForm').addEventListener('submit',e=>{e.preventDefault();window.siteHandled=(window.siteHandled||0)+1})</script>`));
 fs.writeFileSync(path.join(site,'book-consultation.html'),page(`<form id="bookingForm"><select id="paymentService"><option>Hourly consultation — GHS 100</option></select><input name="name" required value=""><input name="email" type="email" required><input name="paymentReference" required><input id="paymentProof" name="paymentProof" type="file"><textarea name="message"></textarea><button type="submit">Send</button></form><script>document.getElementById('bookingForm').addEventListener('submit',e=>e.preventDefault())</script>`));
 fs.writeFileSync(path.join(site,'clinic','lithium','index.html'),page('<h1>Lithium</h1>',' data-article-id="lithium" data-article-title="Lithium vs lead-acid"'));
 fs.writeFileSync(path.join(site,'styles.css'),'body{font-family:sans-serif}');
 for(const f of ['installation.jpg','technical-support.jpg','solar-panels.jpg','protection.jpg','engineering.jpg','solar-pump.jpg'])fs.copyFileSync('customer-app/assets/icon-192.png',path.join(site,'assets','panels',f));
 process.env.SITE_DIR=site;process.env.APP_BASE_URL='https://hoverconsult.com';
 const {build}=await import('../../tools/vercel-build.mjs');build();
 const root=path.join(__dirname,'..','..','public');
 const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.jpg':'image/jpeg','.mjs':'text/javascript'};
 const srv=http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split('?')[0]);if(p.endsWith('/'))p+='index.html';const f=path.join(root,p);if(!f.startsWith(root)||!fs.existsSync(f)){r.writeHead(404);return r.end()}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});fs.createReadStream(f).pipe(r)}).listen(0);
 const base='http://127.0.0.1:'+srv.address().port;
 const b=await chromium.launch(),errs=[],calls=[];let live=false;
 const ctx=await b.newContext();
 await ctx.route('**/api/public',async r=>{const x=JSON.parse(r.request().postData());calls.push(x);assert.equal(x.channel,'site');let data={recorded:true};
  if(x.operation==='site.jobs')data=[{jobId:'j1',reference:'HC-J-261218-ABCDE',title:'Solar technician',department:'Operations',location:'Kumasi',employmentType:'FULL_TIME',summary:'Install <b>hybrid</b> systems.',description:'Full',requirements:'NVTI',closingDate:'2027-01-31'}];
  if(x.operation==='site.gallery')data=live?[{itemId:'g1',title:'5 kW hybrid',location:'East Legon',systemSize:'5 kW',completedOn:'2026-11-30',imageUrl:'https://drive.google.com/thumbnail?id=abc_1&sz=w1600'},{itemId:'g2',title:'Bad',imageUrl:'javascript:alert(1)'}]:[];
  if(x.operation==='site.apply')data={reference:'HC-A-261218-ZZZZZ'};
  if(x.operation==='site.applicationStatus'){if(x.payload.email!=='yaw@example.com')return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({success:false,error:{code:'NOT_FOUND'}})});data={reference:'HC-A-261218-ZZZZZ',position:'Solar technician',status:'INTERVIEW',statusText:'invited to interview',updatedAt:'2026-12-18'}}
  await r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({success:true,data})})});
 await ctx.route('https://drive.google.com/**',r=>r.fulfill({status:200,contentType:'image/png',body:fs.readFileSync('customer-app/assets/icon-192.png')}));
 await ctx.route('https://fonts.googleapis.com/**',r=>r.fulfill({status:200,contentType:'text/css',body:''}));
 const ops=op=>calls.filter(c=>c.operation===op);
 const open=async(u,vp)=>{const p=await ctx.newPage();if(vp)await p.setViewportSize(vp);p.on('pageerror',e=>errs.push(u+': '+e.message));await p.goto(base+u);return p};

 // Home: labels, footer, sections, calculator once, form copy only when valid and not a bot
 {const p=await open('/');await p.waitForSelector('#our-work .hc-tile.sample');
  assert.equal(await p.locator('label .hc-lbl .req').count(),3,'required star joined to its label');
  assert.match(await p.textContent('footer'),/Our work.*Careers.*Branches.*SolarMallGH shop/s);
  assert.equal(await p.locator('#branches .hc-branch').count(),3);assert.doesNotMatch(await p.textContent('#branches'),/TO BE UPDATED/,'placeholders never shown');
  assert.match(await p.textContent('#branch-kumasi'),/Call head office for directions/);assert.equal(await p.locator('#branch-kumasi a[href^="tel:"]').getAttribute('href'),'tel:+233244358113');
  assert.match(await p.locator('#primaryNav').innerHTML(),/<a href="\/our-work\/">Our Work<\/a><a data-solarmallgh/);
  await p.click('#addLoad');await p.fill('#w','20');await p.fill('#w','30');await p.waitForTimeout(150);assert.equal(ops('site.event').length,1,'calculator start counted once');
  const ev=ops('site.event')[0].payload;assert.equal(ev.type,'CALCULATOR_START');assert.match(ev.session,/^v-[a-z0-9]+$/);
  await p.click('#requestForm [type=submit]');await p.waitForTimeout(100);assert.equal(ops('site.lead').length,0,'invalid form not copied');
  await p.fill('[name=name]','Ama');await p.fill('[name=phone]','0244358000');await p.fill('[name=message]','8 hours backup');await p.click('#requestForm [type=submit]');await p.waitForTimeout(150);
  assert.equal(await p.evaluate(()=>window.siteHandled),2,'site handler still runs');
  const lead=ops('site.lead');assert.equal(lead.length,1);assert.deepEqual(lead[0].payload,{type:'TECH_REVIEW_REQUEST',page:'/',fields:{name:'Ama',phone:'0244358000',message:'8 hours backup'}});
  await p.click('#requestForm [type=submit]');await p.waitForTimeout(100);assert.equal(ops('site.lead').length,1,'same submission not copied twice');
  await p.evaluate(()=>{document.querySelector('[name=website]').value='bot'});await p.fill('[name=name]','Bot');await p.click('#requestForm [type=submit]');await p.waitForTimeout(100);assert.equal(ops('site.lead').length,1,'honeypot not copied');
  if(SHOTS)await p.screenshot({path:SHOTS+'/home-sections.png',fullPage:true});await p.close()}
 // Booking: service name copied, file name only
 {const p=await open('/book-consultation.html');await p.fill('[name=name]','Kofi');await p.fill('[name=email]','kofi@example.com');await p.fill('[name=paymentReference]','T999');await p.setInputFiles('#paymentProof',{name:'proof.png',mimeType:'image/png',buffer:Buffer.from([1,2,3])});
  await p.click('[type=submit]');await p.waitForTimeout(150);const l=ops('site.lead').at(-1).payload;assert.equal(l.type,'CONSULTATION_BOOKING');assert.equal(l.fields.paymentService,'Hourly consultation — GHS 100');assert.match(l.fields.attachments,/^proof\.png/);assert.equal(l.fields.paymentProof,undefined);await p.close()}
 // Clinic article read
 {const p=await open('/clinic/lithium/');await p.waitForTimeout(150);const e=ops('site.event').at(-1).payload;assert.equal(e.type,'CLINIC_VIEW');assert.equal(e.title,'Lithium vs lead-acid');assert.equal(e.page,'/clinic/lithium/');await p.close()}
 // Careers
 {const p=await open('/careers/?job=HC-J-261218-ABCDE');await p.waitForSelector('.hc-job h3');assert((await p.innerHTML('#jobs')).includes('Install &lt;b&gt;hybrid&lt;/b&gt; systems.'),'escaped');
  assert.equal(await p.inputValue('#jobSelect'),'j1');assert.equal(await p.getAttribute('[data-hc-menu]','aria-expanded'),'false');
  await p.click('#applyForm [type=submit]');assert.match(await p.textContent('#applyStatus'),/required fields/);
  await p.fill('[name=name]','Yaw Boateng');await p.fill('#applyForm [name=phone]','0244111222');await p.fill('#applyForm [name=email]','yaw@example.com');await p.check('[name=consent]');
  await p.click('#applyForm [type=submit]');assert.match(await p.textContent('#applyStatus'),/Attach your CV/);
  await p.setInputFiles('#cvFile',{name:'cv.exe',mimeType:'application/octet-stream',buffer:Buffer.from('MZ')});await p.click('#applyForm [type=submit]');assert.match(await p.textContent('#applyStatus'),/PDF or Word/);
  await p.setInputFiles('#cvFile',{name:'Yaw CV.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.7 hello')});await p.click('#applyForm [type=submit]');await p.waitForFunction(()=>/HC-A-261218-ZZZZZ/.test(document.getElementById('applyStatus').textContent));
  const a=ops('site.apply')[0].payload;assert.equal(a.jobId,'j1');assert.equal(a.phone,'0244111222');assert.equal(Buffer.from(a.cv.base64,'base64').toString(),'%PDF-1.7 hello');assert.equal(a.consent,true);
  await p.fill('#statusForm [name=reference]','HC-A-261218-ZZZZZ');await p.fill('#statusForm [name=email]','yaw@example.com');await p.click('#statusForm [type=submit]');await p.waitForFunction(()=>/invited to interview/.test(document.getElementById('statusResult').textContent));
  await p.fill('#statusForm [name=email]','x@example.com');await p.click('#statusForm [type=submit]');await p.waitForFunction(()=>/No application matches/.test(document.getElementById('statusResult').textContent));
  await p.setViewportSize({width:390,height:844});await p.click('[data-hc-menu]');assert.equal(await p.getAttribute('[data-hc-menu]','aria-expanded'),'true');
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'careers fits a phone');
  if(SHOTS)await p.screenshot({path:SHOTS+'/careers-phone.png',fullPage:true});await p.close()}
 // Our work: live photos replace illustrative tiles, unsafe URLs dropped, lightbox, Facebook only on request
 {live=true;const p=await open('/our-work/');await p.waitForSelector('[data-hc-gallery][data-live=true]');assert.equal(await p.locator('.hc-tile').count(),1);assert.equal(await p.locator('.hc-tile.sample').count(),0);assert(await p.isHidden('[data-hc-gallery-note]'));
  assert.equal(await p.locator('iframe').count(),0,'no Facebook iframe until asked');await p.click('#fbLoad');assert.match(await p.getAttribute('#fbFeed iframe','src'),/^https:\/\/www\.facebook\.com\/plugins\/page\.php\?href=https%3A%2F%2Fwww\.facebook\.com%2FHoverconsult/);
  await p.click('.hc-tile button');await p.waitForSelector('.hc-lightbox img',{state:'visible',timeout:5000});await p.keyboard.press('Escape');assert(await p.isHidden('.hc-lightbox'));await p.close()}
 // Branches page
 {const p=await open('/branches/');assert.equal(await p.locator('.hc-branch').count(),3);assert.doesNotMatch(await p.textContent('main'),/TO BE UPDATED/);assert.match(await p.getAttribute('#branch-tamale .acts a','href'),/maps\/search\/\?api=1&query=Tamale%2C%20Ghana/);await p.close()}
 await b.close();srv.close();fs.rmSync(site,{recursive:true,force:true});
 assert.deepEqual(errs,[]);console.log('PASS: hoverconsult.com additions (form copies, activity, careers, gallery, branches, layout fixes)');
})().catch(e=>{console.error(e);process.exit(1)});
