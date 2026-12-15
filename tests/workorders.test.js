// Phase 3 acceptance: problem report -> approved work order -> technician job -> customer notifications.
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const dir=path.join(__dirname,'..','apps-script');
const fixture=JSON.parse(fs.readFileSync(path.join(__dirname,'pricing-fixture.json'),'utf8'));
const files=new Map(),folders=[];function folder(p){folders.push(p);return {path:p,getSharingAccess:()=>'P',createFile:blob=>{const id='f'+files.size;files.set(id,{...blob,path:p});return {getId:()=>id};}};}
const sheets=new Map(),cache=new Map(),props=new Map([['OWNER_EMAIL','owner@hover.test'],['DRIVE_ROOT_ID','root']]);const audits=[],mails=[];let mailFails=false;
const users=[{company_id:'HC',user_id:'u-owner',email:'owner@hover.test',role:'OWNER',status:'ACTIVE'},{company_id:'HC',user_id:'u-sup',email:'sup@hover.test',role:'SUPERVISOR',status:'ACTIVE'},
  {company_id:'HC',user_id:'u-tech1',email:'kwame@hover.test',role:'TECHNICIAN',status:'ACTIVE'},{company_id:'HC',user_id:'u-tech2',email:'yaw@hover.test',role:'TECHNICIAN',status:'ACTIVE'},
  {company_id:'HC',user_id:'u-old',email:'old@hover.test',role:'TECHNICIAN',status:'DISABLED'},{company_id:'HC',user_id:'u-wh',email:'wh@hover.test',role:'WAREHOUSE',status:'ACTIVE'}];
function sheet(){const rows=[];return {rows,getRange:(r,c)=>({setValues:v=>{rows[r-1]=v[0].slice();},setValue:v=>{rows[r-1][c-1]=v;}}),setFrozenRows:()=>{},appendRow:r=>rows.push(r.slice()),getDataRange:()=>({getValues:()=>rows.map(r=>r.slice())})};}
const ctx={Date,JSON,Math,Number,String,Object,Array,Set,Map,console,encodeURIComponent,
  db_:()=>({getSheetByName:n=>sheets.get(n)||null,insertSheet:n=>{const s=sheet();sheets.set(n,s);return s;}}),
  headers_:(s,k)=>{if(JSON.stringify(s.rows[0])!==JSON.stringify(k))throw Error('SCHEMA_MISMATCH');},
  company_:()=>'HC',fail_:x=>{throw Error(x)},lock_:f=>f(),tokenHash_:x=>'h:'+x,prop_:k=>props.get(k)||'',safeCell_:v=>(typeof v==='string'&&/^[\s]*[=+@-]/.test(v)?"'"+v:v),
  records_:t=>{if(t!=='Users')throw Error('unexpected table '+t);return users.map(u=>({...u}));},
  config_:()=>({phone:'233244358113'}),pricingData_:()=>fixture,
  requireRole_:(i,roles)=>{const u=i&&users.find(x=>x.user_id===i.id);if(!u||!roles.includes(u.role))throw Error('FORBIDDEN');return u;},audit_:(...a)=>audits.push(a),
  MailApp:{getRemainingDailyQuota:()=>100,sendEmail:m=>{if(mailFails)throw Error('Service invoked too many times');mails.push(m);}},
  Utilities:{getUuid:()=>Math.random().toString(16).slice(2),formatDate:(d,tz,f)=>f==='yyMMdd'?'261215':f==='yyyy-MM-dd'?new Date(d).toISOString().slice(0,10):'Tue 22 Dec 2026',base64Decode:b=>[...Buffer.from(b,'base64')].map(x=>x>127?x-256:x),base64Encode:b=>Buffer.from(Array.isArray(b)?b.map(x=>x&255):b).toString('base64'),computeDigest:(a,b)=>[...require('crypto').createHash('sha256').update(Buffer.from(b.map(x=>x&255))).digest()],newBlob:(bytes,mime,name)=>({bytes,mime,name}),DigestAlgorithm:{SHA_256:1}},
  DriveApp:{Access:{PRIVATE:'P'},getFolderById:()=>folder('root'),getFileById:id=>({getBlob:()=>({getBytes:()=>files.get(id).bytes})})},
  folderChild_:(parent,name)=>folder(parent.path+'/'+name),
  CacheService:{getScriptCache:()=>({get:k=>cache.get(k),put:(k,v)=>cache.set(k,v)})}};
vm.createContext(ctx);
for(const f of ['Pricing.gs','Commercial.gs','Communications.gs','CustomerPortal.gs','WorkOrders.gs'])vm.runInContext(fs.readFileSync(path.join(dir,f),'utf8'),ctx);
ctx.records_=t=>{if(t!=='Users')throw Error('unexpected table '+t);return users.map(u=>({...u}));};ctx.config_=()=>({phone:'233244358113'});
const plain=x=>JSON.parse(JSON.stringify(x));
const call=(operation,payload)=>plain(ctx.portalHandle_({channel:'customer',operation,payload}));
const as=(id,operation,payload)=>plain(ctx.woRoute_({operation,payload:payload||{},identity:{id}}));
const err=(fn,code)=>assert.throws(fn,e=>e.message===code,'expected '+code);
const notes=()=>ctx.woRows_('Customer_Notifications');
const day=n=>new Date(Date.now()+n*86400000).toISOString().slice(0,10);
const PNG=Buffer.from([137,80,78,71,13,10,26,10,0,0,0,13,1,2,3]).toString('base64'),PNG2=Buffer.from([137,80,78,71,13,10,26,10,9,9]).toString('base64');

// 1. Ticket received: customer email + WhatsApp message for staff + staff alert with a wa.me link
let t=call('portal.ticket',{name:'Ama Mensah',phone:'024 435 8000',email:'ama@example.com',location:'Dawhenya',gps:'GA-123-4567',category:'NO_POWER',priority:'EMERGENCY',description:'No power since morning, inverter shows F01'});
assert.equal(t.success,true);const ref=t.data.reference;
let toAma=mails.filter(m=>m.to==='ama@example.com');assert.equal(toAma.length,1);assert.match(toAma[0].subject,new RegExp(ref));assert.match(toAma[0].body,/switch off the main breaker/);assert.match(toAma[0].body,/#\/report\?tab=track/);
const staff=mails.find(m=>/New problem report/.test(m.subject));assert(staff,'staff alerted');assert.match(staff.subject,/^EMERGENCY/);assert.equal(staff.to,'owner@hover.test,sup@hover.test');assert.match(staff.body,/https:\/\/wa\.me\/233244358000\?text=/);
assert.deepEqual(notes().map(n=>[n.event,n.channel,n.status]),[['TICKET_RECEIVED','EMAIL','SENT'],['TICKET_RECEIVED','WHATSAPP','PENDING_STAFF']]);
// No email given: only the WhatsApp message is queued; the ticket still succeeds if mail is down
mailFails=true;const t2=call('portal.ticket',{name:'Kofi',phone:'0551112222',location:'Tema',category:'BATTERY',description:'Battery drains'});mailFails=false;
assert.equal(t2.success,true);assert.equal(notes().filter(n=>n.ticket_reference===t2.data.reference).map(n=>n.channel).join(),'WHATSAPP');
const tid=ctx.portalRows_('Portal_Tickets').find(x=>x.reference===ref).ticket_id,tid2=ctx.portalRows_('Portal_Tickets').find(x=>x.reference===t2.data.reference).ticket_id;

// 2. Staff operations are not reachable from the public customer channel
assert.equal(call('wo.list',{}).error.code,'NOT_FOUND');assert.equal(call('wo.approveTicket',{ticketId:tid}).error.code,'NOT_FOUND');

// 3. Approval: managers only; technician must be an active TECHNICIAN; one live work order per ticket
err(()=>as('u-tech1','wo.approveTicket',{ticketId:tid}),'FORBIDDEN');err(()=>as('u-wh','wo.list'),'FORBIDDEN');
err(()=>as('u-sup','wo.approveTicket',{ticketId:tid,technicianId:'u-wh'}),'CONFLICT');
err(()=>as('u-sup','wo.approveTicket',{ticketId:tid,technicianId:'u-old'}),'CONFLICT');
err(()=>as('u-sup','wo.approveTicket',{ticketId:tid,technicianId:'u-tech1',scheduledDate:'2026-02-30'}),'INVALID_INPUT');
err(()=>as('u-sup','wo.approveTicket',{ticketId:tid,technicianId:'u-tech1',scheduledDate:day(-10)}),'INVALID_INPUT');
mails.length=0;
const wo=as('u-sup','wo.approveTicket',{ticketId:tid,technicianId:'u-tech1',scheduledDate:day(1),notes:'Bring spare 125A breaker'});
assert.match(wo.reference,/^HC-W-261215-[A-Z2-9]{5}$/);assert.equal(wo.status,'PENDING');assert.equal(wo.customerNotified,true);
assert.equal(ctx.portalRows_('Portal_Tickets').find(x=>x.ticket_id===tid).status,'ASSIGNED');
err(()=>as('u-owner','wo.approveTicket',{ticketId:tid}),'CONFLICT');
assert(mails.some(m=>m.to==='ama@example.com'&&/Technician assigned/.test(m.subject)&&/Planned visit/.test(m.body)),'customer told about assignment');
assert(mails.some(m=>m.to==='kwame@hover.test'&&/New job HC-W-/.test(m.subject)&&/GA-123-4567/.test(m.body)),'technician emailed the job');
// Approve without technician: no customer message until someone is assigned
const before=notes().length;const wo2=as('u-owner','wo.approveTicket',{ticketId:tid2});assert.equal(wo2.customerNotified,false);assert.equal(notes().length,before);
err(()=>as('u-owner','wo.setStatus',{workOrderId:wo2.workOrderId,status:'IN_PROGRESS'}),'CONFLICT');// cannot start without a technician
assert.equal(as('u-owner','wo.assign',{workOrderId:wo2.workOrderId,technicianId:'u-tech2'}).changed,true);
assert.equal(notes().filter(n=>n.event==='WORK_ORDER_ASSIGNED'&&n.work_order_id===wo2.workOrderId).length,1);
assert.equal(as('u-owner','wo.assign',{workOrderId:wo2.workOrderId,technicianId:'u-tech2'}).changed,false,'same assignment is a no-op');
assert.equal(notes().filter(n=>n.event==='WORK_ORDER_ASSIGNED'&&n.work_order_id===wo2.workOrderId).length,1,'no duplicate message');

// 4. Technicians see only their own jobs
assert.deepEqual(as('u-tech1','wo.list').map(w=>w.reference),[wo.reference]);assert.deepEqual(as('u-tech2','wo.list').map(w=>w.reference),[wo2.reference]);
assert.equal(as('u-sup','wo.list').length,2);assert.equal(as('u-sup','wo.list')[0].priority,'EMERGENCY','emergencies first');
err(()=>as('u-tech2','wo.read',{workOrderId:wo.workOrderId}),'NOT_FOUND');err(()=>as('u-tech2','wo.setStatus',{workOrderId:wo.workOrderId,status:'IN_PROGRESS'}),'NOT_FOUND');
err(()=>as('u-tech2','wo.log',{workOrderId:wo.workOrderId,text:'x'}),'NOT_FOUND');err(()=>as('u-tech2','wo.photo',{workOrderId:wo.workOrderId,base64:PNG}),'NOT_FOUND');
err(()=>as('u-tech1','wo.assign',{workOrderId:wo.workOrderId,technicianId:'u-tech1'}),'FORBIDDEN');err(()=>as('u-tech1','wo.notifications'),'FORBIDDEN');
const r1=as('u-tech1','wo.read',{workOrderId:wo.workOrderId});assert.equal(r1.customerName,'Ama Mensah');assert.equal(r1.phone,'233244358000');assert.equal(r1.notes,'Bring spare 125A breaker');assert.equal(r1.technicianEmail,'kwame@hover.test');

// 5. Customer tracking: needs the matching phone; shows stage and date, never staff identities
assert.equal(call('portal.ticketStatus',{reference:ref,phone:'0244358001'}).error.code,'NOT_FOUND');
assert.equal(call('portal.ticketStatus',{reference:'bad',phone:'0244358000'}).error.code,'INVALID_INPUT');
let st=call('portal.ticketStatus',{reference:ref,phone:'0244358000'}).data;assert.equal(st.stage,'ASSIGNED');assert.equal(st.scheduledDate,day(1));assert.equal(st.workOrderReference,wo.reference);
assert(!JSON.stringify(st).includes('@')&&!JSON.stringify(st).includes('u-tech'),'no staff identity leaks');
assert.equal(call('portal.ticketStatus',{reference:t2.data.reference,phone:'0551112222'}).data.stage,'ASSIGNED');

// 6. Technician job flow: start, log work, photos, done (summary required), no cancel/reopen
err(()=>as('u-tech1','wo.setStatus',{workOrderId:wo.workOrderId,status:'DONE',completionSummary:'x'}),'CONFLICT');// must start first
assert.equal(as('u-tech1','wo.setStatus',{workOrderId:wo.workOrderId,status:'IN_PROGRESS'}).status,'IN_PROGRESS');
assert.equal(call('portal.ticketStatus',{reference:ref,phone:'0244358000'}).data.stage,'IN_PROGRESS');
assert(as('u-tech1','wo.log',{workOrderId:wo.workOrderId,text:'Found loose DC isolator terminal; tightened',minutes:45}).logId);
err(()=>as('u-tech1','wo.log',{workOrderId:wo.workOrderId,text:'x',minutes:2000}),'INVALID_INPUT');err(()=>as('u-tech1','wo.log',{workOrderId:wo.workOrderId,text:'  '}),'INVALID_INPUT');
let ph=as('u-tech1','wo.photo',{workOrderId:wo.workOrderId,base64:PNG,caption:'Isolator after repair'});assert.equal(ph.count,1);
assert.equal(as('u-tech1','wo.photo',{workOrderId:wo.workOrderId,base64:PNG}).photoId,ph.photoId,'same photo twice is stored once');
err(()=>as('u-tech1','wo.photo',{workOrderId:wo.workOrderId,base64:Buffer.from('%PDF-1.4 hello').toString('base64')}),'INVALID_INPUT');
assert(folders.includes('root/Portal/WorkOrders/'+wo.reference),'private work order folder');
const pics=as('u-sup','wo.photos',{workOrderId:wo.workOrderId});assert.equal(pics.length,1);assert.equal(pics[0].base64,PNG);assert.equal(pics[0].source,'TECHNICIAN');
err(()=>as('u-tech1','wo.setStatus',{workOrderId:wo.workOrderId,status:'CANCELLED',reason:'x'}),'FORBIDDEN');
err(()=>as('u-tech1','wo.setStatus',{workOrderId:wo.workOrderId,status:'DONE'}),'INVALID_INPUT');// customer summary required
mails.length=0;
assert.equal(as('u-tech1','wo.setStatus',{workOrderId:wo.workOrderId,status:'DONE',completionSummary:'=Replaced DC isolator terminal; system tested OK',note:'Customer signed'}).status,'DONE');
const tk=ctx.portalRows_('Portal_Tickets').find(x=>x.ticket_id===tid);assert.equal(tk.status,'RESOLVED');assert(tk.resolved_at);
assert(mails.some(m=>m.to==='ama@example.com'&&/Work completed/.test(m.subject)&&/Replaced DC isolator/.test(m.body)),'customer told the job is done');
assert(mails.some(m=>/^Job done: /.test(m.subject)&&/wa\.me/.test(m.body)),'staff told, with WhatsApp link');
assert(sheets.get('Portal_Work_Orders').rows.some(r=>r.includes("'=Replaced DC isolator terminal; system tested OK")),'formula injection neutralised');
st=call('portal.ticketStatus',{reference:ref,phone:'0244358000'}).data;assert.equal(st.stage,'DONE');assert.match(st.completionSummary,/Replaced DC isolator/);assert.equal(st.scheduledDate,'');
err(()=>as('u-tech1','wo.setStatus',{workOrderId:wo.workOrderId,status:'IN_PROGRESS'}),'FORBIDDEN');// only managers reopen
assert.equal(as('u-sup','wo.setStatus',{workOrderId:wo.workOrderId,status:'IN_PROGRESS',note:'Customer says fault came back'}).status,'IN_PROGRESS');
assert.equal(ctx.portalRows_('Portal_Tickets').find(x=>x.ticket_id===tid).status,'ASSIGNED');
const hist=as('u-sup','wo.read',{workOrderId:wo.workOrderId});assert.deepEqual(hist.logs.map(l=>l.kind),['STATUS','STATUS','WORK','PHOTO','STATUS','STATUS']);assert.equal(hist.logs[2].minutes,45);assert.equal(hist.photos.length,1);

// 7. Cancel: managers only, reason required, ticket reopens and can be approved again
err(()=>as('u-owner','wo.setStatus',{workOrderId:wo2.workOrderId,status:'CANCELLED'}),'INVALID_INPUT');
assert.equal(as('u-owner','wo.setStatus',{workOrderId:wo2.workOrderId,status:'CANCELLED',reason:'Customer fixed it (battery breaker was off)'}).status,'CANCELLED');
assert.equal(ctx.portalRows_('Portal_Tickets').find(x=>x.ticket_id===tid2).status,'OPEN');
err(()=>as('u-owner','wo.setStatus',{workOrderId:wo2.workOrderId,status:'PENDING'}),'CONFLICT');err(()=>as('u-tech2','wo.log',{workOrderId:wo2.workOrderId,text:'x'}),'CONFLICT');
assert.equal(call('portal.ticketStatus',{reference:t2.data.reference,phone:'0551112222'}).data.stage,'RECEIVED');
assert(as('u-sup','wo.approveTicket',{ticketId:tid2,technicianId:'u-tech1'}).workOrderId,'cancelled ticket can be approved again');

// 8. Mail failure never blocks the job; the email row is FAILED for staff to see
mailFails=true;const wo3=ctx.woRows_('Portal_Work_Orders').find(w=>w.ticket_id===tid2&&w.status==='PENDING');
assert.equal(as('u-tech1','wo.setStatus',{workOrderId:wo3.work_order_id,status:'IN_PROGRESS'}).status,'IN_PROGRESS');
assert.equal(as('u-tech1','wo.setStatus',{workOrderId:wo.workOrderId,status:'DONE',completionSummary:'Replaced faulty breaker'}).status,'DONE');mailFails=false;
const lastMail=notes().filter(n=>n.work_order_id===wo.workOrderId&&n.channel==='EMAIL').pop();assert.equal(lastMail.status,'FAILED');assert.match(lastMail.detail,/too many/);

// 9. WhatsApp messages for staff: list with wa.me link, mark sent once
const pend=as('u-sup','wo.notifications',{status:'PENDING_STAFF'});assert(pend.length>=4);
const w0=pend.find(n=>n.event==='WORK_ORDER_DONE');assert(w0.whatsappUrl.startsWith('https://wa.me/233244358000?text=Hello%20Ama'));
assert.equal(as('u-sup','wo.markNotified',{notificationId:w0.notificationId}).status,'SENT_BY_STAFF');err(()=>as('u-sup','wo.markNotified',{notificationId:w0.notificationId}),'CONFLICT');
const em=notes().find(n=>n.channel==='EMAIL');err(()=>as('u-sup','wo.markNotified',{notificationId:em.notification_id}),'CONFLICT');
err(()=>as('u-sup','wo.notifications',{status:'BOGUS'}),'INVALID_INPUT');

// 10. Summary tiles
const s=as('u-sup','wo.summary');assert.equal(s.inProgress,1);assert.equal(s.doneLast7Days,1);assert.equal(s.openTicketsToApprove,0);assert(s.whatsappToSend>=3);
assert.deepEqual(Object.keys(as('u-tech2','wo.summary')).sort(),['doneLast7Days','dueToday','inProgress','pending','unassigned'],'technicians do not get office counts');
assert(audits.some(a=>a[1]==='WORK_ORDER_CREATED')&&audits.some(a=>a[1]==='WORK_ORDER_DONE')&&audits.some(a=>a[1]==='WORK_ORDER_CANCELLED'));
console.log('PASS: work orders (ticket approval, technician scope, status flow, work log, photos, cancel/reopen, customer tracking, email + WhatsApp notifications, mail failure tolerance)');
