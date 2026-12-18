// Website & careers section of the Apps Script staff console, with a stand-in google.script.run.
// Owner: dashboard tiles, inbox (mark read), post a job, applications (status + notify, CV download, broadcast), gallery upload, alert settings.
// Supervisor: same section, settings read-only. Technician/finance: no Website section.
const {chromium}=require('playwright'),fs=require('fs'),assert=require('assert');
const SHOTS=process.env.SHOTS||'';
const mock=role=>`<script>
const S={events:[{eventId:'e1',createdAt:'2026-12-18T08:00:00Z',type:'CONSULTATION_BOOKING',label:'Consultation booking',lead:true,page:'/book-consultation.html',name:'Ama <b>Mensah</b>',email:'ama@example.com',phone:'0244358000',summary:'Hourly consultation · review my 5kW quote',details:{paymentReference:'T123',preferredDate:'2026-12-22'},status:'NEW',emailed:'YES'}],
 jobs:[],apps:[{applicationId:'a1',reference:'HC-A-261218-ABCDE',jobId:'j1',jobTitle:'Solar technician',createdAt:'2026-12-18T09:00:00Z',name:'Yaw Boateng',email:'yaw@example.com',phone:'233244111222',location:'Kumasi',coverNote:'3 years',cvLink:'',hasCv:true,cvName:'Yaw CV.pdf',status:'NEW',staffNotes:''}],gallery:[]};
window.google={script:{run:new Proxy({},{get(t,k){if(k==='withSuccessHandler')return s=>({withFailureHandler:f=>new Proxy({},{get(_,name){return (...a)=>{logCall(JSON.stringify([name,a[0],a[1]]));setTimeout(()=>{
 if(name==='nativeLogin')return s({session:'x'.repeat(43),role:'${role}'});if(name!=='nativeCall')return s(true);const [op,p]=a,ok=d=>s({success:true,data:d});
 if(op==='web.summary')return ok({unread:S.events.filter(e=>e.status==='NEW').length,last24h:{leads:1,calculatorStarts:3,clinicViews:9,applications:1},last7d:{leads:4,calculatorStarts:12,clinicViews:40,applications:2,consultations:2},topArticles7d:[{title:'Lithium vs lead-acid',views:7}],openJobs:S.jobs.length,newApplications:S.apps.filter(x=>x.status==='NEW').length,galleryPublished:S.gallery.length,recipients:['owner@hover.test']});
 if(op==='web.events')return ok(p.kind==='ACTIVITY'?[{eventId:'c1',createdAt:'2026-12-18T07:00:00Z',type:'CALCULATOR_START',label:'Calculator session started',page:'/',title:'Load estimator'}]:S.events.filter(e=>!p.status||e.status===p.status));
 if(op==='web.markRead'){S.events.forEach(e=>{if(p.all||p.eventIds.includes(e.eventId))e.status='READ'});return ok({marked:1})}
 if(op==='web.jobs.list')return ok(S.jobs);
 if(op==='web.jobs.save'){S.jobs.push({jobId:'j1',reference:'HC-J-261218-QQQQQ',title:p.title,location:p.location,employmentType:p.employmentType,status:p.status,live:p.status==='OPEN',closingDate:p.closingDate,summary:p.summary,applications:0,newApplications:0});return ok({jobId:'j1',reference:'HC-J-261218-QQQQQ'})}
 if(op==='web.apps.list')return ok(S.apps);
 if(op==='web.apps.update'){S.apps[0].status=p.status;return ok({applicationId:'a1',status:p.status,notified:p.notify})}
 if(op==='web.apps.cv')return ok({name:'Yaw CV.pdf',mimeType:'application/pdf',base64:btoa('%PDF-1.7 test')});
 if(op==='web.apps.message')return ok({sent:p.applicationIds.length,failed:0});
 if(op==='web.gallery.list')return ok(S.gallery);
 if(op==='web.gallery.add'){S.gallery.push({itemId:'g1',title:p.title,location:p.location,imageUrl:'data:image/jpeg;base64,'+p.base64,published:p.published});return ok({itemId:'g1'})}
 if(op==='web.gallery.update'){S.gallery[0].published=p.published;return ok({itemId:'g1'})}
 if(op==='web.gallery.remove'){S.gallery=[];return ok({removed:true})}
 if(op==='web.settings')return ok({notifyEmails:['owner@hover.test'],instantTypes:['CONSULTATION_BOOKING','JOB_APPLICATION'],digest:{enabled:true,hour:18}});
 if(op==='web.settings.save')return ok({notifyEmails:p.notifyEmails.split(/,\\s*/),instantTypes:p.instantTypes,digest:p.digest});
 if(op==='web.testEmail')return ok({status:'SENT',to:['owner@hover.test']});
 if(op==='portal.summary')return ok({newRequests:0,openTickets:0,emergencyTickets:0,newSystems:0,pendingCommissionPesewas:0});
 if(op==='wo.summary')return ok({pending:0,inProgress:0,unassigned:0,dueToday:0,openTicketsToApprove:0,whatsappToSend:0});
 if(op==='pay.summary')return ok({pendingSubmissions:0,outstandingPesewas:0,openInvoices:0,verifiedPesewas:0});
 if(op==='workspace.list')return ok({jobs:[],customers:[],quotes:[],tickets:[],releases:[]});
 return ok({})},5)}}})})}})}};</script>`;
(async()=>{const b=await chromium.launch(),errs=[],html=fs.readFileSync('apps-script/Index.html','utf8');
async function open(role,vp){const calls=[];const p=await b.newPage({viewport:vp||{width:1280,height:900},acceptDownloads:true});p.on('pageerror',e=>errs.push(role+': '+e.message));await p.exposeFunction('logCall',x=>calls.push(JSON.parse(x)));
 await p.setContent(html.replace('<head>','<head>'+mock(role)));await p.fill('#email',role.toLowerCase()+'@hover.test');await p.fill('#key','k');await p.click('#login');return {p,ops:()=>calls.filter(c=>c[0]==='nativeCall').map(c=>[c[1],c[2]])}}

// ---- Owner ----
{const {p,ops}=await open('OWNER');await p.waitForSelector('#app:not([hidden]) .kpi');
 assert.match(await p.textContent('#dkpis'),/Consultation bookings, 7 days/);assert.match(await p.textContent('#dattn'),/1 unread website submission/);assert.match(await p.textContent('#dattn'),/1 new job application/);
 assert.equal((await p.textContent('[data-nav=website] .badge')).trim(),'2');
 await p.click('[data-nav=website]');await p.waitForSelector('.xev');assert.equal(await p.textContent('#vtitle'),'Website & careers');
 assert.match(await p.textContent('#xsum'),/2 consultation booking\(s\)\), 12 calculator session\(s\), 40 Clinic read\(s\)/);
 assert((await p.innerHTML('#xview')).includes('Ama &lt;b&gt;Mensah&lt;/b&gt;'),'name escaped');assert.equal(await p.getAttribute('.xev a[href^="https://wa.me"]','href'),'https://wa.me/233244358000');
 if(SHOTS)await p.screenshot({path:SHOTS+'/website-inbox.png',fullPage:true});
 await p.click('.xev >> text=Mark read');await p.waitForSelector('text=No unread website submissions');assert.deepEqual(ops().find(o=>o[0]==='web.markRead')[1],{eventIds:['e1']});
 await p.click('[data-x=activity]');await p.waitForSelector('text=Most-read Power Clinic articles');assert.match(await p.textContent('#xview'),/Lithium vs lead-acid — 7 read/);
 // job post
 await p.click('[data-x=jobs]');await p.click('text=Post a new job');await p.click('text=Publish job post');assert.match(await p.textContent('#xmsg'),/required/);
 const f='.xjobform';await p.fill(f+' input >> nth=0','Solar technician');await p.fill(f+' input >> nth=2','Kumasi');await p.fill(f+' textarea >> nth=0','Install hybrid systems');await p.fill(f+' input[type=date]','2027-01-31');
 await p.click('text=Publish job post');await p.waitForFunction(()=>/HC-J-261218-QQQQQ created/.test(document.getElementById('xmsg').textContent));
 const js=ops().find(o=>o[0]==='web.jobs.save')[1];assert.equal(js.title,'Solar technician');assert.equal(js.employmentType,'FULL_TIME');assert.equal(js.status,'OPEN');assert.equal(js.closingDate,'2027-01-31');
 await p.waitForSelector('#xjobs td');assert.match(await p.textContent('#xjobs'),/Solar technician/);
 // applications
 await p.click('[data-x=apps]');await p.waitForSelector('.xapp');
 const [dl]=await Promise.all([p.waitForEvent('download'),p.click('text=Download CV (Yaw CV.pdf)')]);assert.equal(dl.suggestedFilename(),'Yaw CV.pdf');
 await p.selectOption('.xapp select','INTERVIEW');await p.fill('.xapp input[aria-label="Staff notes"]','Strong practical');await p.click('.xapp >> text=Save');await p.waitForFunction(()=>/applicant emailed/.test(document.getElementById('xmsg').textContent));
 assert.deepEqual(ops().find(o=>o[0]==='web.apps.update')[1],{applicationId:'a1',status:'INTERVIEW',staffNotes:'Strong practical',notify:true});
 await p.waitForSelector('.xapp');await p.click('text=Send to selected');assert.match(await p.textContent('#xmsg'),/Select applicants/);
 await p.click('text=Select all');await p.fill('#xbsub','Interview: {position}');await p.fill('#xbbody','Hello {name}');await p.click('text=Send to selected');await p.waitForFunction(()=>/Sent 1 email/.test(document.getElementById('xmsg').textContent));
 // gallery
 await p.click('[data-x=gallery]');await p.waitForSelector('text=Add a completed job');
 await p.setInputFiles('#xview .card input[type=file]',{name:'site.png',mimeType:'image/png',buffer:fs.readFileSync('customer-app/assets/icon-192.png')});await p.fill('#xview .card input >> nth=1','5 kW hybrid, East Legon');
 await p.click('text=Upload photo');await p.waitForSelector('.xgrid img');const add=ops().find(o=>o[0]==='web.gallery.add')[1];assert(add.base64.startsWith('/9j/'),'resized to JPEG');assert.equal(add.published,true);
 await p.click('text=Hide from website');await p.waitForSelector('text=Show on website');
 await p.click('text=Remove…');await p.click('text=Confirm remove');await p.waitForSelector('text=No photos yet');
 // settings
 await p.click('[data-x=settings]');await p.waitForSelector('text=Save alert settings');await p.fill('#xview .card input >> nth=0','owner@hover.test, ops@hover.test');await p.check('#xt_CALCULATOR_START');await p.fill('#xview input[type=number]','7');
 await p.click('text=Save alert settings');await p.waitForFunction(()=>/daily summary at 7:00/.test(document.getElementById('xmsg').textContent));
 const ss=ops().find(o=>o[0]==='web.settings.save')[1];assert.equal(ss.notifyEmails,'owner@hover.test, ops@hover.test');assert(ss.instantTypes.includes('CALCULATOR_START')&&ss.instantTypes.includes('JOB_APPLICATION'));assert.deepEqual(ss.digest,{enabled:true,hour:7});
 await p.click('text=Send a test email');await p.waitForFunction(()=>/Test email sent/.test(document.getElementById('xmsg').textContent));
 await p.close()}
// ---- Supervisor: section visible, settings read-only; phone layout ----
{const {p}=await open('SUPERVISOR',{width:390,height:844});await p.waitForSelector('#app:not([hidden]) .kpi');await p.click('#menu');await p.click('[data-nav=website]');await p.waitForSelector('.xev');
 const wide=await p.evaluate(()=>[...document.querySelectorAll('[data-view=website] *')].filter(e=>!e.closest('.tabs')&&e.getBoundingClientRect().right>innerWidth+1).map(e=>e.tagName+'.'+e.className+' '+Math.round(e.getBoundingClientRect().right)));assert.deepEqual(wide,[],'no sideways scroll on a phone');
 await p.click('[data-x=settings]');await p.waitForSelector('text=Only the owner can change alert settings');assert.equal(await p.locator('text=Save alert settings').count(),0);
 if(SHOTS)await p.screenshot({path:SHOTS+'/website-phone.png',fullPage:true});await p.close()}
for(const role of ['TECHNICIAN','FINANCE']){const {p,ops}=await open(role);await p.waitForSelector('#app:not([hidden])');await p.waitForTimeout(100);assert.equal(await p.locator('[data-nav=website]').count(),0,role+' has no Website section');assert(!ops().some(o=>o[0].startsWith('web.')),role+' never calls web.*');await p.close()}
await b.close();assert.deepEqual(errs,[]);console.log('PASS: Website & careers console section (inbox, activity, jobs, applications, gallery, alert settings, roles)');})().catch(e=>{console.error(e);process.exit(1)});
