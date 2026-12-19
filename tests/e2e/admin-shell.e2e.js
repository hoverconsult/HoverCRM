// Browser test of the staff console shell (sidebar, role-filtered sections, mobile menu, session expiry) against a stand-in google.script.run.
const {chromium}=require('playwright'),fs=require('fs'),assert=require('assert');
const SHOTS=process.env.SHOTS||'';
const mock=role=>`<script>
const W={jobs:[{work_order_id:'w1aaaaaaa',status:'ASSIGNED',scope:'No power after storm',lead_user_id:'u2',ticket_id:'t1',release_id:''}],
customers:[{customer_id:'c1',name:'Ama <b>Mensah</b>',phone_e164:'233244000001',email:'ama@example.com',source:'STAFF',status:'ACTIVE'},{customer_id:'c2',name:'Kofi Boateng',phone_e164:'233200000002',email:'',source:'STAFF',status:'ACTIVE'}],
properties:[{property_id:'p1',customer_id:'c1',address:'12 Palm St, Dawhenya'}],quotes:[{quote_id:'q1xxxxxxxx',customer_id:'c1',property_id:'p1',status:'ISSUED',accepted_revision_id:''}],
tickets:[{ticket_id:'t1',category:'DIAGNOSTICS',symptoms:'No power',priority:'URGENT',status:'OPEN',assigned_user_id:'u2'}],users:[{user_id:'u1',email:'owner@hover.test',role:'OWNER',status:'ACTIVE'},{user_id:'u2',email:'tech@hover.test',role:'TECHNICIAN',status:'ACTIVE'}],
releases:[{release_id:'r1zzzzzzz',work_order_id:'w1aaaaaaa',status:'AUTHORIZED',authorized_at:'2026-12-13T10:00:00Z'}],assets:[]};
const D={'workspace.list':W,'portal.summary':{newRequests:3,openTickets:2,emergencyTickets:1,newSystems:1,referrers:4,pendingCommissionPesewas:293020,approvedCommissionPesewas:0,commissionPct:5},
'pay.summary':{pendingSubmissions:2,openInvoices:3,outstandingPesewas:12500000,verifiedPesewas:4000000,accountsPending:1,settings:{integrationStatus:'PAGE_MANUAL_CHECK'}},'pay.sub.list':[],'portal.adminList':[],
'stock.list':[{stockId:'s1',sku:'HC-PV-630',location:'Main warehouse',onHand:24,reserved:6}],'catalog.list':[['HC-PV-630','630 W panel','PANEL','pc',95000]],'appointment.list':[{appointment_id:'a1',work_order_id:'w1aaaaaaa',start_at:'2026-12-15T09:00:00Z',status:'SCHEDULED',version:1}],
'quote.read':{quote:{quote_id:'q1xxxxxxxx'},revisions:[{revision_id:'rev1yyyyyy',total:5860400}]},'quote.pdf':{documentId:'d1',fileId:'f1',fileName:'Quotation-HC-Q-REV1YYYY-R1-Ama.pdf',url:'https://drive.google.com/file/d/f1/view',downloadUrl:'https://drive.google.com/uc?export=download&id=f1',pdfBase64:'JVBERi0xLjQK'},'health.check':{version:'x',status:'core-only'},'wo.list':[],'wo.summary':{pending:1,inProgress:0,unassigned:1,dueToday:0,doneLast7Days:0},'wo.technicians':[],'wo.notifications':[],'quote.calculate':{total:5860400,lines:[{item:'Panel',quantity:6}]}};
let expired=false;window.__expire=()=>expired=true;
window.google={script:{run:new Proxy({},{get(t,k){if(k==='withSuccessHandler')return s=>({withFailureHandler:f=>new Proxy({},{get(_,name){return (...a)=>{logCall(JSON.stringify([name,a[0],a[1]]));setTimeout(()=>{if(name==='nativeLogin')s({session:'x'.repeat(43),role:'${role}'});else if(name==='nativeCall'){if(expired)return s({success:false,error:{code:'UNAUTHORIZED'}});const op=a[0];s(op in D?{success:true,data:D[op]}:{success:true,data:{ok:1}})}else s(true)},5)}}})})}})}};</script>`;
const VIS={OWNER:['dashboard','customers','quotes','portal','website','payments','jobs','work','stock','suppliers','packages','staff','settings'],SUPERVISOR:['dashboard','portal','website','jobs','work','suppliers','packages','settings'],FINANCE:['dashboard','payments','packages','settings'],TECHNICIAN:['dashboard','jobs','work','packages','settings'],WAREHOUSE:['dashboard','stock','packages','settings']};
(async()=>{const b=await chromium.launch(),errs=[],html=fs.readFileSync('apps-script/Index.html','utf8');
async function open(role,vp){const calls=[];const p=await b.newPage({viewport:vp||{width:1280,height:860}});p.on('pageerror',e=>errs.push(role+': '+e.message));p.on('dialog',d=>d.accept());await p.exposeFunction('logCall',x=>calls.push(JSON.parse(x)));
 await p.setContent(html.replace('<head>','<head>'+mock(role)));assert(await p.isVisible('#signin'));assert(await p.isHidden('#app'));
 await p.fill('#email',role.toLowerCase()+'@hover.test');await p.fill('#key','k');await p.click('#login');await p.waitForSelector(role==='TECHNICIAN'?'#app:not([hidden]) [data-view=jobs]:not([hidden])':'#app:not([hidden]) .kpi');return {p,calls}}
for(const role of Object.keys(VIS)){const {p,calls}=await open(role);
 const nav=await p.$$eval('[data-nav]',bs=>bs.map(b=>b.dataset.nav));assert.deepEqual(nav.sort(),[...VIS[role]].sort(),role+' nav');
 assert.equal(await p.textContent('#whorole'),role);
 for(const v of VIS[role]){await p.click('[data-nav="'+v+'"]');await p.waitForTimeout(40);assert(await p.isVisible('.view[data-view="'+v+'"]'),role+' sees '+v);assert.equal(await p.locator('.view:not([hidden])').count(),1);
  if(SHOTS&&role==='OWNER')await p.screenshot({path:SHOTS+'/owner-'+v+'.png',fullPage:true})}
 // the server is never asked for data outside the role
 const ops=calls.filter(c=>c[0]==='nativeCall').map(c=>c[1]);
 if(!['OWNER','FINANCE'].includes(role))assert(!ops.some(o=>o.startsWith('pay.')),role+' pay ops');
 if(!['OWNER','SUPERVISOR'].includes(role))assert(!ops.some(o=>o.startsWith('portal.')),role+' portal ops');
 if(role!=='OWNER')assert(!ops.includes('catalog.list'),role+' catalog');
 if(role==='OWNER'){await p.click('[data-nav=dashboard]');await p.waitForSelector('.kpi');assert((await p.textContent('#dkpis')).includes('Payments to verify'));assert((await p.textContent('#dattn')).includes('emergency'));
  await p.click('[data-nav=customers]');await p.waitForSelector('#ctable td');assert((await p.innerHTML('#ctable')).includes('Ama &lt;b&gt;Mensah&lt;/b&gt;'),'escaped');await p.fill('#csearch','kofi');assert.equal(await p.locator('#ctable tbody tr').count(),1);
  await p.click('summary:has-text("Add a customer")');await p.fill('#cname','Yaw');await p.fill('#cphone','0240000003');await p.click('#ccreate');await p.waitForTimeout(60);assert(calls.some(c=>c[1]==='customer.create'&&c[2].phone==='0240000003'));
  await p.click('[data-nav=quotes]');await p.waitForSelector('#qtable td');await p.click('#qtable button:has-text("Open")');await p.waitForSelector('#qview pre');assert((await p.textContent('#qview')).includes('Acceptance link'));
  // quotation PDF downloads in the browser and offers a Drive link
  const [dl]=await Promise.all([p.waitForEvent('download'),p.click('#qview button:has-text("PDF of revision")')]);assert.equal(dl.suggestedFilename(),'Quotation-HC-Q-REV1YYYY-R1-Ama.pdf');
  await p.waitForSelector('#qmsg a:has-text("Open in Google Drive")');assert.equal(await p.getAttribute('#qmsg a:has-text("Open in Google Drive")','href'),'https://drive.google.com/file/d/f1/view');assert(await p.isVisible('#qmsg button:has-text("Download PDF")'));
  await p.click('summary:has-text("Create a quotation")');await p.click('#qcreate');await p.waitForTimeout(60);const qc=calls.find(c=>c[1]==='quote.create');assert.deepEqual(qc[2],{customerId:'c1',propertyId:'p1',packageId:'HC-500-4H-B',customerType:'residential'});
  await p.click('[data-nav=packages]');await p.click('#price');await p.waitForFunction(()=>document.getElementById('estimate').textContent.includes('GH'));assert(await p.isVisible('#ktable td'));
  await p.click('[data-nav=staff]');await p.waitForSelector('#utable td');assert(await p.isVisible('#invite'));
  await p.click('[data-nav=suppliers]');assert(await p.isHidden('#vplaceholder'));assert(await p.isVisible('#suppliers'));
  await p.click('[data-nav=settings]');await p.click('#sethealth');await p.waitForFunction(()=>document.getElementById('setmsg').textContent.includes('core-only'));
  // advanced runner still works
  await p.click('summary:has-text("Advanced")');await p.selectOption('#operation','stock.list');await p.click('#execute');await p.waitForFunction(()=>document.getElementById('result').textContent.includes('HC-PV-630'));
  // session expiry returns to sign-in
  await p.evaluate(()=>window.__expire());await p.click('[data-nav=dashboard]');await p.waitForSelector('#signin:not([hidden])');assert((await p.textContent('#status')).includes('session ended'));}
 if(role==='TECHNICIAN'){await p.click('[data-nav=work]');await p.waitForSelector('#wtable td');const opts=await p.$$eval('#wops_op option',o=>o.map(x=>x.value));assert(opts.includes('installation.receive')&&!opts.includes('service.assign'),'tech ops '+opts);assert(await p.isHidden('[data-w=tickets]'))}
 if(role==='WAREHOUSE'){await p.click('[data-nav=stock]');await p.waitForSelector('#stable td');await p.click('summary:has-text("Record a stock receipt")');await p.fill('#ssku','HC-PV-630');await p.fill('#sloc','Main');await p.fill('#sqty','4');await p.fill('#skey','DN-1');await p.click('#sreceive');await p.waitForTimeout(60);assert.deepEqual(calls.find(c=>c[1]==='stock.receipt')[2],{sku:'HC-PV-630',location:'Main',quantity:4,receiptKey:'DN-1'})}
 if(role!=='OWNER'){await p.click('#logout');await p.waitForSelector('#signin:not([hidden])');assert(await p.isHidden('#app'));assert.equal(await p.locator('[data-nav]').count(),0)}
 await p.close()}
// mobile: sidebar is off-canvas until the menu button is pressed
const {p}=await open('OWNER',{width:390,height:800});assert(!(await p.locator('#side').evaluate(e=>e.getBoundingClientRect().right>0)),'sidebar hidden on mobile');
await p.click('#menu');await p.waitForTimeout(300);assert(await p.locator('#side').evaluate(e=>e.getBoundingClientRect().left>=0));if(SHOTS)await p.screenshot({path:SHOTS+'/mobile-menu.png'});
await p.click('[data-nav=payments]');await p.waitForTimeout(300);assert(await p.locator('#side').evaluate(e=>e.getBoundingClientRect().right<=0),'menu closes after choosing');if(SHOTS)await p.screenshot({path:SHOTS+'/mobile-payments.png'});
assert.deepEqual(errs,[]);await b.close();console.log('PASS: admin shell (role navigation for 5 roles, data loads, forms, advanced runner, session expiry, mobile menu)')})().catch(e=>{console.error(e);process.exit(1)});
