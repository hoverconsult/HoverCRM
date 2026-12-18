// Website module: lead copies → instant e-mail, activity → digest, careers (jobs, CV upload, applicant updates), gallery.
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const dir=path.join(__dirname,'..','apps-script');
const files=new Map();let sharing=[];
function folder(p){return {path:p,getSharingAccess:()=>'P',createFile:blob=>{const id='f'+files.size;files.set(id,{...blob,path:p,trashed:false});return {getId:()=>id,setSharing:(a,b)=>sharing.push([id,a,b])};}};}
const sheets=new Map(),cache=new Map(),props=new Map([['OWNER_EMAIL','owner@hover.test'],['DRIVE_ROOT_ID','root']]),audits=[],mails=[],triggers=[];let quota=100;
const users=[{user_id:'u-owner',role:'OWNER'},{user_id:'u-sup',role:'SUPERVISOR'},{user_id:'u-tech',role:'TECHNICIAN'},{user_id:'u-fin',role:'FINANCE'}];
function sheet(){const rows=[];return {rows,getRange:(r,c,nr,nc)=>({setValues:v=>{rows[r-1]=v[0].slice();},setValue:v=>{rows[r-1][c-1]=v;}}),setFrozenRows:()=>{},appendRow:r=>rows.push(r.slice()),deleteRow:i=>rows.splice(i-1,1),getDataRange:()=>({getValues:()=>rows.map(r=>r.slice())})};}
const ctx={Date,JSON,Math,Number,String,Object,Array,Set,Map,console,encodeURIComponent,
  db_:()=>({getSheetByName:n=>sheets.get(n)||null,insertSheet:n=>{const s=sheet();sheets.set(n,s);return s;}}),
  headers_:(s,k)=>{if(JSON.stringify(s.rows[0])!==JSON.stringify(k))throw Error('SCHEMA_MISMATCH');},
  company_:()=>'HC',fail_:x=>{throw Error(x)},lock_:f=>f(),prop_:k=>props.get(k)||'',safeCell_:v=>(typeof v==='string'&&/^[\s]*[=+@-]/.test(v)?"'"+v:v),id_:()=>crypto.randomUUID(),
  emailAddress_:v=>typeof v==='string'&&/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(v),
  phone_:v=>{let s=String(v||'').replace(/[ ()-]/g,'');if(/^0\d{9}$/.test(s))s='233'+s.slice(1);s=s.replace(/^\+/,'');if(!/^233\d{9}$/.test(s))throw Error('INVALID_INPUT');return s;},
  requireRole_:(i,roles)=>{const u=i&&users.find(x=>x.user_id===i.id);if(!u||!roles.includes(u.role))throw Error('FORBIDDEN');return u;},audit_:(...a)=>audits.push(a),
  folderChild_:(parent,name)=>folder(parent.path+'/'+name),
  PropertiesService:{getScriptProperties:()=>({setProperty:(k,v)=>props.set(k,v)})},
  ScriptApp:{getProjectTriggers:()=>triggers.slice(),deleteTrigger:t=>triggers.splice(triggers.indexOf(t),1),newTrigger:fn=>({timeBased:()=>({everyDays:()=>({atHour:h=>({create:()=>triggers.push({fn,h,getHandlerFunction:()=>fn})})})})}),getService:()=>({getUrl:()=>'https://script.google.com/macros/s/X/exec'})},
  MailApp:{getRemainingDailyQuota:()=>quota,sendEmail:m=>mails.push(m)},
  Utilities:{formatDate:(d,tz,f)=>f==='yyMMdd'?'261218':f==='yyyy-MM-dd'?new Date(d).toISOString().slice(0,10):'Fri 18 Dec 2026, 09:00',
    base64Decode:b=>[...Buffer.from(b,'base64')].map(x=>x>127?x-256:x),base64Encode:b=>Buffer.from(b.map(x=>x&255)).toString('base64'),base64EncodeWebSafe:b=>Buffer.from(b.map(x=>x&255)).toString('base64url'),
    computeDigest:(a,s)=>[...crypto.createHash('sha256').update(String(s)).digest()],newBlob:(bytes,mime,name)=>({bytes,mime,name}),DigestAlgorithm:{SHA_256:1}},
  DriveApp:{Access:{PRIVATE:'P',ANYONE_WITH_LINK:'L'},Permission:{VIEW:'V'},getFolderById:()=>folder('root'),getFileById:id=>({getBlob:()=>({getBytes:()=>files.get(id).bytes}),getName:()=>files.get(id).name,getMimeType:()=>files.get(id).mime,setTrashed:t=>{files.get(id).trashed=t;}})},
  CacheService:{getScriptCache:()=>({get:k=>cache.get(k),put:(k,v)=>cache.set(k,v)})}};
vm.createContext(ctx);vm.runInContext(fs.readFileSync(path.join(dir,'Website.gs'),'utf8'),ctx);
const plain=x=>JSON.parse(JSON.stringify(x));
const pub=(operation,payload)=>plain(ctx.siteHandle_({channel:'site',operation,payload}));
const as=(id,operation,payload)=>plain(ctx.webRoute_({operation,payload:payload||{},identity:{id}}));
const err=(fn,code)=>assert.throws(fn,e=>e.message===code,'expected '+code);
const rows=t=>ctx.webRows_(t);
const b64=buf=>Buffer.from(buf).toString('base64');
const PDF=b64(Buffer.concat([Buffer.from('%PDF-1.7\n'),Buffer.alloc(200,65)])),JPG=b64(Buffer.from([0xff,0xd8,0xff,0xe0,1,2,3,4]));

// 1. Consultation booking copy → stored + instant e-mail to the owner, reply-to the client, WhatsApp link
let r=pub('site.lead',{type:'CONSULTATION_BOOKING',page:'/book-consultation.html',fields:{name:'Ama Mensah',phone:'024 435 8000',email:'ama@example.com',paymentReference:'T123',preferredDate:'2026-12-22',preferredTime:'10:30–11:30',mode:'Google Meet',message:'=HYPERLINK("x") review my 5kW quote',website:''}});
assert.equal(r.success,true);
let ev=rows('Site_Events');assert.equal(ev.length,1);assert.equal(ev[0].type,'CONSULTATION_BOOKING');assert.equal(ev[0].emailed,'YES');assert.equal(ev[0].status,'NEW');
assert.equal(mails.length,1);assert.equal(mails[0].to,'owner@hover.test');assert.equal(mails[0].replyTo,'ama@example.com');assert.match(mails[0].subject,/Consultation booking — Ama Mensah/);
assert.match(mails[0].body,/Preferred date: 2026-12-22/);assert.match(mails[0].body,/https:\/\/wa\.me\/233244358000/);assert.match(mails[0].body,/script\.google\.com/);
const IDX=k=>vm.runInContext('WEB_SCHEMA',ctx).Site_Events.indexOf(k);
assert.equal(sheets.get('Site_Events').rows[1][IDX('summary')].slice(0,2),"'=",'formula text neutralised in the sheet');
// honeypot, unknown types, empty contact, bad field names are refused or silently dropped
mails.length=0;
assert.equal(pub('site.lead',{type:'CONSULTATION_BOOKING',fields:{name:'Bot',website:'spam'}}).success,true);assert.equal(rows('Site_Events').length,1,'honeypot stores nothing');assert.equal(mails.length,0);
assert.equal(pub('site.lead',{type:'CALCULATOR_START',fields:{name:'x'}}).error.code,'INVALID_INPUT');
assert.equal(pub('site.lead',{type:'NEWSLETTER_SIGNUP',fields:{note:'hi'}}).error.code,'INVALID_INPUT','needs some contact');
assert.equal(pub('site.lead',{type:'NEWSLETTER_SIGNUP',fields:{'bad key':'x',email:'a@b.co'}}).error.code,'INVALID_INPUT');
assert.equal(pub('site.lead',{type:'NEWSLETTER_SIGNUP',fields:{email:'a@b.co',x:{}}}).error.code,'INVALID_INPUT');
assert.equal(pub('web.events',{}).error.code,'NOT_FOUND','staff ops not reachable from the site channel');
// per-email flood limit
for(let i=0;i<6;i++)assert.equal(pub('site.lead',{type:'NEWSLETTER_SIGNUP',fields:{email:'flood@example.com'}}).success,true);
assert.equal(pub('site.lead',{type:'NEWSLETTER_SIGNUP',fields:{email:'flood@example.com'}}).error.code,'RETRYABLE');

// 2. Activity: counted once per visitor/page, no instant e-mail by default
mails.length=0;const n0=rows('Site_Events').length;
assert.equal(pub('site.event',{type:'CLINIC_VIEW',page:'/clinic/lithium/',title:'Lithium vs lead-acid',session:'sess-12345678'}).data.recorded,true);
assert.equal(pub('site.event',{type:'CLINIC_VIEW',page:'/clinic/lithium/',title:'Lithium vs lead-acid',session:'sess-12345678'}).data.recorded,false);
assert.equal(pub('site.event',{type:'CALCULATOR_START',page:'/',session:'sess-12345678'}).data.recorded,true);
assert.equal(pub('site.event',{type:'CALCULATOR_START',page:'/',session:'bad session!'}).error.code,'INVALID_INPUT');
assert.equal(pub('site.event',{type:'CONSULTATION_BOOKING',page:'/'}).error.code,'INVALID_INPUT');
assert.equal(rows('Site_Events').length,n0+2);assert.equal(mails.length,0);

// 3. Console: roles, summary, list, mark read
err(()=>as('u-tech','web.events'),'FORBIDDEN');err(()=>as('u-fin','web.summary'),'FORBIDDEN');err(()=>as('u-sup','web.settings.save',{notifyEmails:'x@y.co'}),'FORBIDDEN');
let s=as('u-sup','web.summary');assert.equal(s.last24h.clinicViews,1);assert.equal(s.last24h.calculatorStarts,1);assert.equal(s.unread,7);assert.deepEqual(s.topArticles7d,[{title:'Lifestyle',views:0}].slice(0,0).concat([{title:'Lithium vs lead-acid',views:1}]));
const leads=as('u-sup','web.events',{kind:'LEADS'});assert.equal(leads.length,7);assert.equal(leads.at(-1).details.preferredTime,'10:30–11:30');assert.equal(as('u-sup','web.events',{kind:'ACTIVITY'}).length,2);
assert.equal(as('u-sup','web.markRead',{eventIds:[leads.at(-1).eventId]}).marked,1);assert.equal(as('u-sup','web.summary').unread,6);
assert.equal(as('u-owner','web.markRead',{all:true}).marked,8);assert.equal(as('u-sup','web.summary').unread,0);

// 4. Settings: recipients, instant types, digest trigger, test e-mail
err(()=>as('u-owner','web.settings.save',{notifyEmails:'not-an-email'}),'INVALID_INPUT');err(()=>as('u-owner','web.settings.save',{instantTypes:['NOPE']}),'INVALID_INPUT');
let st=as('u-owner','web.settings.save',{notifyEmails:'Boss@Example.com, ops@example.com',instantTypes:['CONSULTATION_BOOKING','JOB_APPLICATION','CALCULATOR_START'],digest:{enabled:true,hour:19}});
assert.deepEqual(st.notifyEmails,['boss@example.com','ops@example.com']);assert.deepEqual(triggers.map(t=>[t.fn,t.h]),[['webDigestJob',19]]);
as('u-owner','web.settings.save',{digest:{enabled:true,hour:7}});assert.deepEqual(triggers.map(t=>[t.fn,t.h]),[['webDigestJob',7]],'one trigger only');
mails.length=0;assert.equal(as('u-owner','web.testEmail').status,'SENT');assert.equal(mails[0].to,'boss@example.com,ops@example.com');
mails.length=0;pub('site.event',{type:'CALCULATOR_START',page:'/solarmallgh/#/recommend',session:'sess-abcdefgh'});assert.equal(mails.length,1,'calculator instant alert when switched on');assert.match(mails[0].subject,/Calculator session started/);
mails.length=0;pub('site.lead',{type:'NEWSLETTER_SIGNUP',fields:{email:'news@example.com'}});assert.equal(mails.length,0,'newsletter no longer instant');assert.equal(rows('Site_Events').at(-1).emailed,'NO');
mails.length=0;assert.equal(ctx.webDigestJob(),'SENT');assert.match(mails[0].subject,/Daily summary: \d+ submission\(s\), 2 calculator session\(s\), 1 Clinic read\(s\)/);assert.match(mails[0].body,/1 × Lithium vs lead-acid/);
quota=0;assert.equal(pub('site.lead',{type:'CONSULTATION_BOOKING',fields:{name:'Kofi',phone:'0551112222'}}).success,true,'lead saved when mail quota is spent');assert.equal(rows('Site_Events').at(-1).emailed,'FAILED');quota=100;

// 5. Careers: jobs, public listing, applications with CV, duplicates, status lookups, applicant updates
err(()=>as('u-sup','web.jobs.save',{title:'Installer',location:'Accra',summary:'x',employmentType:'FREELANCE',status:'OPEN'}),'INVALID_INPUT');
const job=as('u-sup','web.jobs.save',{title:'Solar installation technician',department:'Operations',location:'Kumasi',summary:'Install and commission hybrid systems.',description:'Full description',requirements:'NVTI or HND',employmentType:'FULL_TIME',status:'OPEN',closingDate:'2099-01-31'});
assert.match(job.reference,/^HC-J-261218-[A-Z2-9]{5}$/);
as('u-sup','web.jobs.save',{title:'Draft role',location:'Tamale',summary:'Not yet',employmentType:'INTERNSHIP',status:'DRAFT'});
as('u-sup','web.jobs.save',{title:'Expired role',location:'Accra',summary:'Old',employmentType:'CONTRACT',status:'OPEN',closingDate:'2020-01-01'});
let jobs=pub('site.jobs',{}).data;assert.deepEqual(jobs.map(j=>j.title),['Solar installation technician'],'only open, unexpired jobs are public');assert.equal(jobs[0].closingDate,'2099-01-31');assert.equal(jobs[0].status,undefined);
mails.length=0;
const apply=x=>pub('site.apply',Object.assign({jobId:job.jobId,name:'Yaw Boateng',email:'yaw@example.com',phone:'0244111222',location:'Kumasi',coverNote:'I have 3 years experience.',consent:true,cv:{name:'Yaw CV.pdf',mimeType:'application/pdf',base64:PDF}},x));
assert.equal(apply({consent:false}).error.code,'INVALID_INPUT');assert.equal(apply({cv:undefined}).error.code,'INVALID_INPUT','CV or link required');
assert.equal(apply({cv:{name:'cv.exe',base64:b64(Buffer.from('MZ....'))}}).error.code,'INVALID_INPUT','only PDF/DOC/DOCX');
assert.equal(apply({cv:{name:'cv.pdf',base64:b64(Buffer.alloc(2900000,1))}}).error.code,'INVALID_INPUT','size limit');
assert.equal(apply({jobId:'nope'}).error.code,'NOT_FOUND');
const a1=apply({});assert.equal(a1.success,true);assert.match(a1.data.reference,/^HC-A-261218-[A-Z2-9]{5}$/);
assert.equal(apply({}).error.code,'CONFLICT','one live application per job and e-mail');
const cvFile=[...files.values()].find(f=>/Careers/.test(f.path));assert.match(cvFile.path,/root\/Website\/Careers\/HC-J-/);assert.equal(cvFile.mime,'application/pdf');
assert(mails.some(m=>m.to==='boss@example.com,ops@example.com'&&/Job application — Yaw Boateng/.test(m.subject)&&/CV: uploaded/.test(m.body)),'owner alerted');
assert(mails.some(m=>m.to==='yaw@example.com'&&/Application received/.test(m.subject)&&m.body.includes(a1.data.reference)),'applicant acknowledged');
const a2=pub('site.apply',{jobId:'GENERAL',name:'Esi',email:'esi@example.com',phone:'0201234567',consent:true,cvLink:'https://drive.google.com/file/d/abc/view'});assert.equal(a2.success,true);
assert.equal(pub('site.apply',{jobId:'GENERAL',name:'Esi',email:'esi2@example.com',phone:'0201234567',consent:true,cvLink:'javascript:alert(1)'}).error.code,'INVALID_INPUT');
assert.equal(pub('site.applicationStatus',{reference:a1.data.reference,email:'YAW@example.com'}).data.statusText,'received');
assert.equal(pub('site.applicationStatus',{reference:a1.data.reference,email:'other@example.com'}).error.code,'NOT_FOUND');
const list=as('u-sup','web.apps.list',{});assert.equal(list.length,2);const yaw=list.find(a=>a.name==='Yaw Boateng');assert.equal(yaw.hasCv,true);
const cv=as('u-sup','web.apps.cv',{applicationId:yaw.applicationId});assert.equal(cv.mimeType,'application/pdf');assert.equal(cv.base64,PDF);
assert.equal(as('u-sup','web.jobs.list').find(j=>j.jobId===job.jobId).newApplications,1);
mails.length=0;const up=as('u-sup','web.apps.update',{applicationId:yaw.applicationId,status:'INTERVIEW',staffNotes:'Strong',notify:true});assert.equal(up.notified,true);
assert.match(mails[0].body,/invited to interview/);assert.equal(pub('site.applicationStatus',{reference:a1.data.reference,email:'yaw@example.com'}).data.status,'INTERVIEW');
mails.length=0;const bc=as('u-owner','web.apps.message',{applicationIds:list.map(a=>a.applicationId),subject:'Hover Consult open day for {position}',body:'Hello {name}, your reference {reference}.'});
assert.deepEqual(bc,{sent:2,failed:0});assert(mails.some(m=>m.to==='yaw@example.com'&&m.subject==='Hover Consult open day for Solar installation technician'&&m.body.startsWith('Hello Yaw, your reference HC-A-')));
assert.equal(as('u-sup','web.apps.messages',{applicationId:yaw.applicationId}).length,2,'status update + broadcast logged');
quota=1;err(()=>as('u-owner','web.apps.message',{applicationIds:list.map(a=>a.applicationId),subject:'x',body:'y'}),'RETRYABLE');quota=100;

// 6. Gallery: image-only uploads, public link on the photo only, publish/unpublish, remove
err(()=>as('u-sup','web.gallery.add',{title:'x',base64:PDF}),'INVALID_INPUT');err(()=>as('u-tech','web.gallery.add',{title:'x',base64:JPG}),'FORBIDDEN');
const g=as('u-sup','web.gallery.add',{title:'5 kW hybrid, Dawhenya',location:'Dawhenya',systemSize:'5 kW / 10 kWh',category:'Residential',caption:'Anti-salt mounting',completedOn:'2026-11-30',base64:JPG});
assert.match(g.imageUrl,/^https:\/\/drive\.google\.com\/thumbnail\?id=f\d+&sz=w1600$/);assert.deepEqual(sharing.at(-1).slice(1),['L','V']);
as('u-sup','web.gallery.add',{title:'Hidden',base64:JPG,published:false});
assert.deepEqual(pub('site.gallery',{}).data.map(x=>x.title),['5 kW hybrid, Dawhenya']);
as('u-sup','web.gallery.update',{itemId:g.itemId,published:false});assert.equal(pub('site.gallery',{}).data.length,0);
err(()=>as('u-sup','web.gallery.update',{itemId:g.itemId,published:'yes'}),'INVALID_INPUT');
assert.equal(as('u-sup','web.gallery.remove',{itemId:g.itemId}).removed,true);assert.equal(as('u-sup','web.gallery.list').length,1);
assert.equal([...files.values()].filter(f=>f.trashed).length,1);
assert.equal(as('u-sup','web.summary').galleryPublished,0);
console.log('website: OK');
