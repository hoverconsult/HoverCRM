// Field jobs (Phase 3) in the Apps Script staff console, with a stand-in google.script.run.
// Technician: lands on Field jobs, start, log work, photos (resized to JPEG), done with customer summary; no manager controls.
// Supervisor: approve a problem report as a work order, assign, cancel needs a reason, WhatsApp messages to send.
const {chromium}=require('playwright'),fs=require('fs'),assert=require('assert');
const SHOTS=process.env.SHOTS||'';
const mock=role=>`<script>
const S={jobs:[{workOrderId:'w1',reference:'HC-W-261215-ABCDE',ticketId:'t1',ticketReference:'HC-T-261215-QWERT',customerName:'Ama <b>Mensah</b>',phone:'233244358000',email:'ama@example.com',location:'Dawhenya',gps:'GA-123-4567',category:'NO_POWER',priority:'EMERGENCY',description:'No power since morning',technicianId:'u-tech',technicianEmail:'kwame@hover.test',scheduledDate:'2026-12-16',status:'PENDING',notes:'Bring spare breaker',photoCount:0,logCount:1}]};
window.google={script:{run:new Proxy({},{get(t,k){if(k==='withSuccessHandler')return s=>({withFailureHandler:f=>new Proxy({},{get(_,name){return (...a)=>{logCall(JSON.stringify([name,a[0],a[1]]));setTimeout(()=>{
 if(name==='nativeLogin')return s({session:'x'.repeat(43),role:'${role}'});if(name!=='nativeCall')return s(true);const [op,p]=a,ok=d=>s({success:true,data:d});
 if(op==='wo.list')return ok(S.jobs.filter(j=>p.status==='ACTIVE'?['PENDING','IN_PROGRESS'].includes(j.status):!p.status||j.status===p.status));
 if(op==='wo.summary')return ok('${role}'==='TECHNICIAN'?{pending:1,inProgress:0,unassigned:0,dueToday:1,doneLast7Days:0}:{pending:1,inProgress:0,unassigned:0,dueToday:1,doneLast7Days:0,openTicketsToApprove:1,whatsappToSend:1});
 if(op==='wo.setStatus'){S.jobs[0].status=p.status;return ok({workOrderId:'w1',status:p.status})}
 if(op==='wo.technicians')return ok([{userId:'u-tech',email:'kwame@hover.test'},{userId:'u-tech2',email:'yaw@hover.test'}]);
 if(op==='wo.notifications')return ok(S.sent?[]:[{notificationId:'n1',event:'WORK_ORDER_ASSIGNED',ticketReference:'HC-T-261215-QWERT',recipient:'233244358000',channel:'WHATSAPP',status:'PENDING_STAFF',message:'Hello Ama, a technician has been assigned.',whatsappUrl:'https://wa.me/233244358000?text=Hello%20Ama'}]);
 if(op==='wo.markNotified'){S.sent=true;return ok({status:'SENT_BY_STAFF'})}
 if(op==='wo.read')return ok({...S.jobs[0],logs:[{at:'2026-12-15T10:00:00Z',by:'sup@hover.test',kind:'STATUS',from:'',to:'PENDING',text:'Work order created'},{at:'2026-12-15T11:00:00Z',by:'kwame@hover.test',kind:'WORK',text:'Tightened isolator',minutes:45}],photos:[]});
 if(op==='wo.photos')return ok([{photoId:'p1',source:'CUSTOMER',caption:'Sent by the customer',mimeType:'image/png',uploadedAt:'2026-12-15',base64:'iVBORw0KGgo='}]);
 if(op==='portal.adminList')return ok(p.table==='Portal_Tickets'?[{ticket_id:'t9',reference:'HC-T-261215-ZZZZZ',name:'Esi',status:'OPEN',priority:'URGENT',category:'BATTERY',description:'Drains',phone_e164:'233551112222'}]:[]);
 if(op==='portal.summary')return ok({newRequests:0,openTickets:1,emergencyTickets:0,newSystems:0,referrers:0,pendingCommissionPesewas:0,approvedCommissionPesewas:0,commissionPct:5});
 if(op==='wo.approveTicket')return ok({workOrderId:'w9',reference:'HC-W-261215-NEWWO',status:'PENDING',customerNotified:true});
 if(op==='workspace.list')return ok({jobs:[]});
 return ok({ok:1})},5)}}})})}})}};</script>`;
(async()=>{const b=await chromium.launch(),errs=[],html=fs.readFileSync('apps-script/Index.html','utf8');
async function open(role,vp){const calls=[];const p=await b.newPage({viewport:vp||{width:1200,height:900}});p.on('pageerror',e=>errs.push(role+': '+e.message));await p.exposeFunction('logCall',x=>calls.push(JSON.parse(x)));
 await p.setContent(html.replace('<head>','<head>'+mock(role)));await p.fill('#email',role.toLowerCase()+'@hover.test');await p.fill('#key','k');await p.click('#login');return {p,calls,ops:()=>calls.filter(c=>c[0]==='nativeCall').map(c=>[c[1],c[2]])}}

// ---- Technician on a phone ----
{const {p,ops}=await open('TECHNICIAN',{width:390,height:844});
 await p.waitForSelector('[data-view=jobs]:not([hidden]) .job');assert.equal(await p.textContent('#vtitle'),'Field jobs','technician lands on Field jobs');
 assert((await p.innerHTML('#jlist')).includes('Ama &lt;b&gt;Mensah&lt;/b&gt;'),'customer name escaped');
 assert.equal(await p.getAttribute('.job a[href^="tel:"]','href'),'tel:+233244358000');assert.match(await p.getAttribute('.job a[href*="google.com/maps"]','href'),/GA-123-4567/);
 assert.equal(await p.locator('text=Save assignment').count(),0,'no manager controls');assert(await p.isHidden('#jnotescard'));
 assert(!ops().some(o=>['wo.technicians','wo.notifications','wo.assign'].includes(o[0])),'technician never asks for manager data');
 if(SHOTS)await p.screenshot({path:SHOTS+'/tech-jobs.png',fullPage:true});
 await p.click('text=Start job');await p.waitForSelector('text=Mark done…');
 await p.click('text=Log work…');await p.fill('.job textarea','Tightened DC isolator terminal');await p.fill('.job input[type=number]','45');await p.click('text=Save log entry');await p.waitForTimeout(60);
 await p.setInputFiles('.job input[type=file]',{name:'site.png',mimeType:'image/png',buffer:fs.readFileSync('customer-app/assets/icon-192.png')});await p.waitForFunction(()=>/photo\(s\) added/.test(document.getElementById('jmsg').textContent));
 await p.click('text=Mark done…');await p.click('text=Confirm job done');assert.match(await p.textContent('#jmsg'),/short work summary/,'summary required');
 await p.fill('.job textarea >> nth=0','Replaced faulty breaker; system tested OK');await p.fill('.job textarea >> nth=1','Customer signed');await p.click('text=Confirm job done');await p.waitForFunction(()=>/marked done/.test(document.getElementById('jmsg').textContent));
 await p.click('[data-j=DONE]');await p.waitForSelector('.job');await p.click('text=Details & photos');await p.waitForSelector('#jdetail:not([hidden]) .jphotos img');assert.match(await p.textContent('#jdetail'),/Tightened isolator \(45 min\)/);
 const o=ops();const st=o.filter(x=>x[0]==='wo.setStatus').map(x=>x[1]);assert.deepEqual(st.map(x=>x.status),['IN_PROGRESS','DONE']);assert.equal(st[1].completionSummary,'Replaced faulty breaker; system tested OK');assert.equal(st[1].note,'Customer signed');
 const lg=o.find(x=>x[0]==='wo.log');assert.deepEqual(lg[1],{workOrderId:'w1',text:'Tightened DC isolator terminal',minutes:45});
 const ph=o.find(x=>x[0]==='wo.photo');assert(ph[1].base64.startsWith('/9j/'),'photo sent as JPEG');assert(ph[1].base64.length<2800000);
 await p.close()}

// ---- Supervisor ----
{const {p,ops}=await open('SUPERVISOR');await p.waitForSelector('#app:not([hidden]) .kpi');
 assert.match(await p.textContent('#dattn'),/1 problem report\(s\) waiting to be approved/);
 await p.click('[data-nav=portal]');await p.click('[data-t=Portal_Tickets]');await p.click('text=Approve as work order…');await p.waitForSelector('.prow select[aria-label=Technician]');
 await p.selectOption('.prow select[aria-label=Technician]','u-tech2');await p.fill('.prow input[type=date]','2026-12-18');await p.fill('.prow input[aria-label="Note for the technician"]','Call before going');await p.click('text=Create work order');
 await p.waitForFunction(()=>/HC-W-261215-NEWWO created/.test(document.getElementById('pmsg').textContent));
 assert.deepEqual(ops().find(x=>x[0]==='wo.approveTicket')[1],{ticketId:'t9',technicianId:'u-tech2',scheduledDate:'2026-12-18',notes:'Call before going'});
 await p.click('[data-nav=jobs]');await p.waitForSelector('.job');await p.waitForSelector('#jnotes .prow');
 assert.equal(await p.getAttribute('#jnotes a.wa','href'),'https://wa.me/233244358000?text=Hello%20Ama');
 if(SHOTS)await p.screenshot({path:SHOTS+'/supervisor-jobs.png',fullPage:true});
 await p.click('#jnotes >> text=Mark sent');await p.waitForSelector('#jnotes >> text=Nothing to send.');
 await p.selectOption('.job select[aria-label=Technician]','u-tech2');await p.click('text=Save assignment');await p.waitForTimeout(60);
 await p.click('text=Cancel job');assert.match(await p.textContent('#jmsg'),/reason/);
 await p.fill('.job input[aria-label="Reason for cancelling"]','Duplicate report');await p.click('text=Cancel job');await p.waitForTimeout(60);
 const o=ops();assert.deepEqual(o.find(x=>x[0]==='wo.assign')[1],{workOrderId:'w1',technicianId:'u-tech2',scheduledDate:'2026-12-16'});
 assert.deepEqual(o.find(x=>x[0]==='wo.setStatus')[1],{workOrderId:'w1',status:'CANCELLED',reason:'Duplicate report'});assert.deepEqual(o.find(x=>x[0]==='wo.markNotified')[1],{notificationId:'n1'});
 await p.close()}
assert.deepEqual(errs,[]);console.log('PASS: field jobs console (technician phone flow: start, log, JPEG photo, done with customer summary; supervisor: approve ticket, WhatsApp messages, assign, cancel reason)');await b.close()})().catch(e=>{console.error(e);process.exit(1)});
