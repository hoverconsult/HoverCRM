// Browser test of the staff console Suppliers panel against a mocked google.script.run.
const {chromium}=require('playwright'),fs=require('fs'),assert=require('assert'),path=require('path');
const SHOTS=process.env.SHOTS||'';
(async()=>{const b=await chromium.launch(),errs=[],calls=[];
async function open(role){const p=await b.newPage({viewport:{width:900,height:1000}});p.on('pageerror',e=>errs.push(e.message));p.on('dialog',d=>d.accept());await p.exposeFunction('logCall',x=>calls.push(JSON.parse(x)));
const mock=`<script>
const D={'sup.summary':{pending:1,suppliers:1,products:1,stockConfirmed:0,stockStale:1,stockUnverified:0,pricesStale:0,lastRun:null,settings:{trigger:{enabled:false,frequency:'DAILY',hour:8}}},
'sup.sub.list':[{submissionId:'v1',reference:'HC-V-261213-AAAAAA',supplierName:'Menshark <i>Solar</i>',kind:'UPDATE',source:'PORTAL',name:'Deye 5kW',hoverSku:'',hoverSkuSuggested:'HC-INV-5K48',pricePesewas:740000,previousPricePesewas:660000,priceChangePct:12.1,stockStatus:'IN_STOCK',stockQty:5,hasQuote:true,status:'PENDING',submittedAt:'2026-12-13T10:00:00Z'}],
'sup.availability':{items:[{hoverSku:'HC-INV-5K48',item:'5kW 48V hybrid inverter',offers:[{supplierName:'Menshark',pricePesewas:660000,stockStatus:'IN_STOCK',stockQty:12,stockState:'STALE',priceState:'CURRENT'}],confirmedSuppliers:0,bestConfirmedPesewas:null,bestConfirmedSupplier:''}]},
'sup.supplier.list':[{supplierId:'s1',code:'SUP-ABCDE',name:'Menshark Solar',contactName:'Kofi',email:'k@m.test',phone:'233244000111',whatsapp:'',categories:['INVERTER'],status:'ACTIVE',activeLink:null,pending:1}],
'sup.link.issue':{linkId:'l1',url:'https://hoverconsult.github.io/hovercrm/supplier.html#'+'S'.repeat(43),expiresAt:'2027-06-11T00:00:00Z',whatsappUrl:'https://wa.me/233244000111?text=x'},
'sup.sub.quote':{mimeType:'image/png',base64:'iVBORw0KGgo='},
'sup.settings.get':{portalUrl:'https://hoverconsult.github.io/hovercrm/supplier.html',linkDays:180,staleDays:7,priceStaleDays:30,notifyEmails:'',autoApply:{confirmUnchanged:true,stockOnly:false,priceChangePct:0},trigger:{enabled:false,frequency:'DAILY',hour:8,autoIssueLinks:true},triggerInstalled:0},
'sup.settings.save':{trigger:{enabled:true,frequency:'WEEKLY',hour:7}},'sup.runs.list':{runs:[],requests:[]},'sup.job.run':{sent:2,failed:0,skipped:1,whatsappPending:1,whatsappLinks:['Rabai: https://wa.me/233244000222?text=x']},
'pay.summary':{settings:{}},'pay.sub.list':[],'portal.adminList':[],'portal.summary':{}};
window.google={script:{run:new Proxy({},{get(t,k){if(k==='withSuccessHandler')return s=>({withFailureHandler:f=>new Proxy({},{get(_,name){return (...a)=>{if(name==='nativeCall')logCall(JSON.stringify([a[0],a[1]]));setTimeout(()=>{if(name==='nativeLogin')s({session:'x'.repeat(43),role:'${role}'});else if(name==='nativeCall')s({success:true,data:D[a[0]]===undefined?{ok:1}:D[a[0]]});else s({})},5)}}})})}})}};</script>`;
await p.setContent(fs.readFileSync('apps-script/Index.html','utf8').replace('<head>','<head>'+mock));await p.fill('#email','s@x.com');await p.fill('#key','k');await p.click('#login');return p;}
const nav=async(p,id)=>{await p.click('[data-nav='+id+']');};
// Supervisor: reviews, issues links, cannot change settings or suspend
let p=await open('SUPERVISOR');await nav(p,'suppliers');await p.waitForSelector('#suppliers:not([hidden]) #vsubs .prow');
assert.equal(await p.locator('[data-nav=payments]').count(),0,'supervisor has no payments entry');assert((await p.textContent('#vsum')).includes('1 supplier updates to review'));
assert((await p.innerHTML('#vsubs')).includes('Menshark &lt;i&gt;Solar&lt;/i&gt;'),'escaped');assert((await p.textContent('#vsubs')).includes('was GH¢6,600.00, +12.1%'));
assert.equal(await p.inputValue('#vsubs select'),'HC-INV-5K48','suggested Hover item preselected');
await p.click('text=View quotation');await p.waitForSelector('#vview img');
await p.click('#vsubs >> text=Approve');await p.waitForTimeout(80);
assert.deepEqual(calls.find(c=>c[0]==='sup.sub.approve')[1],{submissionIds:['v1'],note:'',hoverSku:'HC-INV-5K48'});
await p.click('#vsubs >> text=Reject');await p.waitForTimeout(80);assert.ok(calls.some(c=>c[0]==='sup.sub.reject'));
await p.click('[data-v=suppliers]');await p.waitForSelector('#vsups .prow');
await p.click('text=Add a supplier');await p.fill('#vname','RT Solar');await p.fill('#vemail','rt@x.test');await p.click('#vcreate');await p.waitForTimeout(80);
assert.equal(calls.find(c=>c[0]==='sup.supplier.create')[1].name,'RT Solar');
assert.equal(await p.locator('#vsups >> text=Suspend (owner)').count(),0,'supervisor cannot suspend');
await p.click('text=Issue link');await p.waitForSelector('#vsups input[readonly]');assert((await p.inputValue('#vsups input[readonly]')).includes('supplier.html#'));assert(await p.locator('#vsups >> text=Send on WhatsApp').count());
await p.click('[data-v=avail]');await p.waitForSelector('#vavail table');assert((await p.textContent('#vavail')).includes('[STALE]'));
await p.click('[data-v=requests]');await p.waitForSelector('#vs_enabled');assert(await p.isDisabled('#vs_enabled'));assert.equal(await p.locator('text=Save supplier settings').count(),0);
// Owner: can switch on the schedule and run now
p=await open('OWNER');await nav(p,'suppliers');await p.waitForSelector('#suppliers:not([hidden])');await p.click('[data-v=requests]');await p.waitForSelector('#vs_enabled:not([disabled])');
await p.selectOption('#vs_enabled','true');await p.selectOption('#vs_frequency','WEEKLY');await p.fill('#vs_hour','7');await p.click('text=Save supplier settings');await p.waitForTimeout(80);
const saved=calls.filter(c=>c[0]==='sup.settings.save').pop()[1];assert.deepEqual(saved.trigger,{enabled:true,frequency:'WEEKLY',hour:7,autoIssueLinks:true});assert.equal(saved.staleDays,7);
await p.click('text=Send requests now');await p.waitForSelector('#vview a');assert((await p.textContent('#vview')).includes('Emailed 2'));
if(SHOTS){await p.click('[data-v=review]');await p.waitForSelector('#vsubs .prow');await p.locator('#suppliers').screenshot({path:path.join(SHOTS,'console-suppliers.png')});}
// Finance and technicians do not see the panel
p=await open('FINANCE');await nav(p,'payments');await p.waitForSelector('#payments:not([hidden])');assert.equal(await p.locator('[data-nav=suppliers]').count(),0,'finance has no suppliers entry');
assert.deepEqual(errs,[]);await b.close();console.log('PASS: staff console suppliers panel (review, quotation, links, roles, schedule)');
})().catch(e=>{console.error(e);process.exit(1)});
