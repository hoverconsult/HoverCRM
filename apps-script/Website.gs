// Website module: what happens on hoverconsult.com reaches the staff console and the owner's inbox.
// Public channel 'site' (doPost → siteHandle_, Vercel /api/public allowlist):
//   site.event       calculator starts and Power Clinic article reads (activity, rolled into a daily digest e-mail)
//   site.lead        copy of every website form (consultation booking, technical review, quote verification, EV
//                    assessment, Clinic submission/comment, product review, newsletter) → instant e-mail to the owner
//   site.jobs        open job posts for /careers/
//   site.apply       job application with CV (PDF/DOC/DOCX, private Drive folder Website/Careers) or a CV link
//   site.applicationStatus  applicant checks their status with reference + e-mail
//   site.gallery     published "Jobs delivered" photos for /our-work/ and the home page
// Staff console (route_ → 'web.' prefix → webRoute_): OWNER and SUPERVISOR; settings OWNER only.
// Tabs create themselves (same pattern as WorkOrders.gs); the 59-tab core schema is untouched.
// The corporate site's own Apps Script ("Hover Consult Web") still receives the forms as before; this is a copy.
const WEB_VERSION='1.0.0-website';
const WEB_SCHEMA={
  Site_Events:['company_id','event_id','created_at','type','page','title','session','name','email','phone','summary','details_json','status','emailed','handled_by','handled_at'],
  Site_Jobs:['company_id','job_id','reference','title','department','location','employment_type','summary','description','requirements','closing_date','status','created_at','created_by','updated_at'],
  Job_Applications:['company_id','application_id','reference','job_id','job_title','created_at','name','email','phone_e164','location','cover_note','cv_link','cv_drive_file_id','cv_name','cv_mime','status','staff_notes','updated_at','updated_by'],
  Applicant_Messages:['company_id','message_id','created_at','application_id','recipient','subject','body','status','detail','sent_by'],
  Site_Gallery:['company_id','item_id','created_at','created_by','title','location','system_size','category','caption','completed_on','drive_file_id','image_url','published','sort_order','updated_at']
};
const WEB_MANAGERS=['OWNER','SUPERVISOR'];
const WEB_ACTIVITY=['CALCULATOR_START','CLINIC_VIEW'];
const WEB_LEADS=['CONSULTATION_BOOKING','TECH_REVIEW_REQUEST','QUOTE_VERIFICATION','EV_ASSESSMENT','CLINIC_SUBMISSION','CLINIC_COMMENT','PRODUCT_REVIEW','NEWSLETTER_SIGNUP'];
const WEB_TYPES=WEB_ACTIVITY.concat(WEB_LEADS,['JOB_APPLICATION']);
const WEB_LABEL={CALCULATOR_START:'Calculator session started',CLINIC_VIEW:'Power Clinic article read',CONSULTATION_BOOKING:'Consultation booking',TECH_REVIEW_REQUEST:'Technical review request',QUOTE_VERIFICATION:'Quotation verification request',EV_ASSESSMENT:'Solar-for-EV assessment',CLINIC_SUBMISSION:'Power Clinic submission',CLINIC_COMMENT:'Power Clinic comment',PRODUCT_REVIEW:'Product review',NEWSLETTER_SIGNUP:'Newsletter sign-up',JOB_APPLICATION:'Job application'};
const WEB_DEFAULT_INSTANT=WEB_LEADS.concat(['JOB_APPLICATION']);
const WEB_JOB_TYPES=['FULL_TIME','PART_TIME','CONTRACT','INTERNSHIP','NATIONAL_SERVICE'];
const WEB_JOB_STATUSES=['DRAFT','OPEN','CLOSED'];
const WEB_APP_STATUSES=['NEW','REVIEWING','SHORTLISTED','INTERVIEW','OFFERED','HIRED','REJECTED','WITHDRAWN'];
const WEB_APP_STATUS_TEXT={NEW:'received',REVIEWING:'under review',SHORTLISTED:'shortlisted',INTERVIEW:'invited to interview',OFFERED:'offered the role',HIRED:'hired',REJECTED:'not progressing this time',WITHDRAWN:'withdrawn'};
const WEB_CV_MAX=2800000;
const WEB_GALLERY_MAX=2800000;

/* ---------- storage ---------- */
function webSheet_(name){const keys=WEB_SCHEMA[name];if(!keys)fail_('INVALID_INPUT');const d=db_();let s=d.getSheetByName(name);if(!s){s=d.insertSheet(name);s.getRange(1,1,1,keys.length).setValues([keys]);s.setFrozenRows(1);}headers_(s,keys);return s;}
function webRows_(name){const keys=WEB_SCHEMA[name];return webSheet_(name).getDataRange().getValues().slice(1).filter(r=>r.some(v=>v!=='')).map(r=>Object.fromEntries(keys.map((k,i)=>[k,r[i]]))).filter(r=>r.company_id===company_());}
function webAdd_(name,row){const keys=WEB_SCHEMA[name];row=Object.assign({company_id:company_()},row);if(Object.keys(row).some(k=>!keys.includes(k)))fail_('INVALID_INPUT');webSheet_(name).appendRow(keys.map(k=>safeCell_(row[k]===undefined?'':row[k])));return row;}
function webPatch_(name,key,id,changes){const keys=WEB_SCHEMA[name],s=webSheet_(name),rows=s.getDataRange().getValues(),hits=[];for(let i=1;i<rows.length;i++)if(rows[i][0]===company_()&&rows[i][keys.indexOf(key)]===id)hits.push(i);if(hits.length!==1)fail_('NOT_FOUND');for(const k of Object.keys(changes))if(!keys.includes(k)||k===key||k==='company_id')fail_('INVALID_INPUT');for(const k of Object.keys(changes))s.getRange(hits[0]+1,keys.indexOf(k)+1).setValue(safeCell_(changes[k]));}
function webNow_(){return new Date().toISOString();}
function webRef_(prefix,existing){const a='ABCDEFGHJKLMNPQRSTUVWXYZ23456789',have=new Set(existing);for(;;){let s='';for(let i=0;i<5;i++)s+=a.charAt(Math.floor(Math.random()*a.length));const r=prefix+'-'+Utilities.formatDate(new Date(),'Africa/Accra','yyMMdd')+'-'+s;if(!have.has(r))return r;}}
function webText_(v,max,required){if(v===undefined||v===null)v='';if(typeof v!=='string')fail_('INVALID_INPUT');v=v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'').trim();if(v.length>max||(required&&!v))fail_('INVALID_INPUT');return v;}
function webLimit_(bucket,max,seconds){const c=CacheService.getScriptCache(),k='web:'+bucket,n=Number(c.get(k)||0);if(n>=max)fail_('RETRYABLE');c.put(k,String(n+1),seconds);}
function webDate_(v){if(v===undefined||v===null||v==='')return '';if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||isNaN(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v)fail_('INVALID_INPUT');return v;}
function webDay_(v){return v instanceof Date?v.toISOString().slice(0,10):String(v||'').slice(0,10);}
function webUrl_(v){v=webText_(v,500,false);if(v&&!/^https:\/\/[^\s<>"']+$/.test(v))fail_('INVALID_INPUT');return v;}
function webPhoneOpt_(v){if(v===undefined||v===null||v==='')return '';return phone_(v);}

/* ---------- e-mail ---------- */
function webSettings_(){
  let instant=WEB_DEFAULT_INSTANT,digest={enabled:true,hour:18};
  try{const x=JSON.parse(prop_('WEB_INSTANT_TYPES')||'null');if(Array.isArray(x))instant=x.filter(t=>WEB_TYPES.includes(t));}catch(e){}
  try{const x=JSON.parse(prop_('WEB_DIGEST')||'null');if(x&&typeof x==='object')digest={enabled:x.enabled!==false,hour:Number.isInteger(x.hour)&&x.hour>=0&&x.hour<=23?x.hour:18};}catch(e){}
  return {notifyEmails:webRecipients_(),instantTypes:instant,digest,version:WEB_VERSION};
}
// Who hears about website activity: Script Property WEB_NOTIFY_EMAILS (comma separated), else OWNER_EMAIL.
function webRecipients_(){const raw=prop_('WEB_NOTIFY_EMAILS')||prop_('OWNER_EMAIL');return String(raw||'').split(/[,;\s]+/).map(e=>e.trim().toLowerCase()).filter(emailAddress_).filter((e,i,a)=>a.indexOf(e)===i).slice(0,10);}
function webConsoleUrl_(){if(prop_('CONSOLE_URL'))return prop_('CONSOLE_URL');try{return ScriptApp.getService().getUrl()||'';}catch(e){return '';}}
// Never throws: a lead or application is saved even when mail is down or the daily quota is spent.
function webMail_(m){try{if(!m||!m.to)return {status:'SKIPPED',detail:'No recipient'};if(MailApp.getRemainingDailyQuota()<1)return {status:'FAILED',detail:'Daily email quota used up'};const o={to:m.to,subject:m.subject,body:m.body,name:'Hover Consult'};if(m.replyTo&&emailAddress_(m.replyTo))o.replyTo=m.replyTo;MailApp.sendEmail(o);return {status:'SENT',detail:''};}catch(e){return {status:'FAILED',detail:String(e.message).slice(0,200)};}}
function webAlert_(type,ev,lines){
  if(!webSettings_().instantTypes.includes(type))return 'NO';
  const to=webRecipients_();if(!to.length)return 'NO_RECIPIENT';
  const url=webConsoleUrl_();
  const body=[WEB_LABEL[type]+' on hoverconsult.com',''].concat(lines,['','Page: '+(ev.page||'-'),'Received: '+Utilities.formatDate(new Date(),'Africa/Accra','EEE d MMM yyyy, HH:mm')+' (Accra)','',url?'Open the staff console, Website & careers: '+url:'Open the staff console: Website & careers.','Reply to this e-mail to answer '+(ev.email?ev.name||'the sender':'—')+(ev.email?' directly.':' (no e-mail given).')]).join('\n');
  const r=webMail_({to:to.join(','),subject:'[Website] '+WEB_LABEL[type]+(ev.name?' — '+ev.name:''),body,replyTo:ev.email});
  return r.status==='SENT'?'YES':'FAILED';
}

/* ---------- public: activity + form copies ---------- */
function webEvent_(p){
  if(!WEB_ACTIVITY.includes(p.type))fail_('INVALID_INPUT');
  const page=webText_(p.page,200,false),title=webText_(p.title,200,false),session=webText_(p.session,64,false);
  if(session&&!/^[A-Za-z0-9-]{8,64}$/.test(session))fail_('INVALID_INPUT');
  // Count each visitor once per page and type every 6 hours; cap the sheet growth for bots.
  const c=CacheService.getScriptCache(),dk='web:seen:'+p.type+':'+(session||'anon')+':'+Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,page)).slice(0,22);
  if(session&&c.get(dk))return {recorded:false};
  webLimit_('act:'+Math.floor(Date.now()/60000),120,120);
  if(session)c.put(dk,'1',21600);
  const ev={event_id:id_(),created_at:webNow_(),type:p.type,page,title,session,summary:WEB_LABEL[p.type]+(title?': '+title:''),status:'NEW',emailed:'DIGEST'};
  lock_(()=>webAdd_('Site_Events',ev));
  if(webSettings_().instantTypes.includes(p.type)){const sent=webAlert_(p.type,ev,[ev.summary]);try{lock_(()=>webPatch_('Site_Events','event_id',ev.event_id,{emailed:sent}));}catch(e){}}
  return {recorded:true};
}
function webLead_(p){
  if(!WEB_LEADS.includes(p.type))fail_('INVALID_INPUT');
  const page=webText_(p.page,200,false),f=p.fields;
  if(!f||typeof f!=='object'||Array.isArray(f))fail_('INVALID_INPUT');
  const keys=Object.keys(f);if(!keys.length||keys.length>30)fail_('INVALID_INPUT');
  const clean={};for(const k of keys){if(!/^[A-Za-z][A-Za-z0-9_]{0,40}$/.test(k))fail_('INVALID_INPUT');const v=f[k];if(typeof v!=='string'||v.length>2000)fail_('INVALID_INPUT');if(v.trim())clean[k]=v.trim();}
  if(clean.website)return {received:true}; // honeypot: look successful, store nothing
  const name=webText_(clean.name||clean.fullName||'',120,false),email=String(clean.email||'').trim().toLowerCase(),phone=String(clean.phone||clean.whatsapp||'').trim().slice(0,30);
  if(!name&&!emailAddress_(email)&&!phone)fail_('INVALID_INPUT');
  webLimit_('lead:'+Math.floor(Date.now()/60000),30,120);
  if(emailAddress_(email))webLimit_('leadmail:'+email,6,600);
  const summary=[clean.service,clean.paymentService,clean.topic,clean.title,clean.product,clean.message||clean.comment||clean.concern].filter(Boolean).join(' · ').slice(0,300);
  const ev={event_id:id_(),created_at:webNow_(),type:p.type,page,title:webText_(clean.title||clean.articleTitle||'',200,false),session:'',name,email:emailAddress_(email)?email:'',phone,summary,details_json:JSON.stringify(clean),status:'NEW',emailed:'PENDING'};
  lock_(()=>webAdd_('Site_Events',ev));
  const lines=['Name: '+(name||'-'),'Phone/WhatsApp: '+(phone||'-')+(phone?'  https://wa.me/'+phone.replace(/\D/g,'').replace(/^0/,'233'):''),'E-mail: '+(ev.email||'-'),''].concat(Object.keys(clean).filter(k=>!['name','fullName','email','phone','website','consent','attribution'].includes(k)).map(k=>webLabelOf_(k)+': '+clean[k]));
  const sent=webAlert_(p.type,ev,lines);
  try{lock_(()=>webPatch_('Site_Events','event_id',ev.event_id,{emailed:sent}));}catch(e){console.log('lead status: '+e.message);}
  return {received:true};
}
function webLabelOf_(k){return k.replace(/_/g,' ').replace(/([a-z])([A-Z])/g,'$1 $2').toLowerCase().replace(/^./,c=>c.toUpperCase());}

/* ---------- public: careers ---------- */
function webJobOpen_(j){return j.status==='OPEN'&&(!j.closing_date||webDay_(j.closing_date)>=Utilities.formatDate(new Date(),'Africa/Accra','yyyy-MM-dd'));}
function webJobPublic_(j){return {jobId:j.job_id,reference:j.reference,title:j.title,department:j.department,location:j.location,employmentType:j.employment_type,summary:j.summary,description:j.description,requirements:j.requirements,closingDate:webDay_(j.closing_date)};}
function webPublicJobs_(){return webRows_('Site_Jobs').filter(webJobOpen_).map(webJobPublic_);}
function webCv_(cv){
  if(!cv||typeof cv!=='object'||typeof cv.base64!=='string'||typeof cv.name!=='string'||cv.name.length>150)fail_('INVALID_INPUT');
  if(cv.base64.length>Math.ceil(WEB_CV_MAX*4/3)+4)fail_('INVALID_INPUT');
  let bytes;try{bytes=Utilities.base64Decode(cv.base64);}catch(e){fail_('INVALID_INPUT');}
  if(!bytes.length||bytes.length>WEB_CV_MAX)fail_('INVALID_INPUT');
  const b=i=>bytes[i]&255,name=cv.name.replace(/[^\w .()-]/g,'_');
  if(b(0)===0x25&&b(1)===0x50&&b(2)===0x44&&b(3)===0x46)return {bytes,mime:'application/pdf',ext:'.pdf',name};
  if(b(0)===0x50&&b(1)===0x4b&&/\.docx$/i.test(name))return {bytes,mime:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',ext:'.docx',name};
  if(b(0)===0xd0&&b(1)===0xcf&&b(2)===0x11&&b(3)===0xe0&&/\.doc$/i.test(name))return {bytes,mime:'application/msword',ext:'.doc',name};
  fail_('INVALID_INPUT');
}
function webApply_(p){
  if(p.website)return {reference:'HC-A-000000-RECVD'}; // honeypot
  if(p.consent!==true)fail_('INVALID_INPUT');
  const name=webText_(p.name,120,true),email=String(p.email||'').trim().toLowerCase();if(!emailAddress_(email)||email.length>200)fail_('INVALID_INPUT');
  const phone=phone_(p.phone),location=webText_(p.location,120,false),cover=webText_(p.coverNote,3000,false),cvLink=webUrl_(p.cvLink);
  if(!p.cv&&!cvLink)fail_('INVALID_INPUT');
  const cv=p.cv?webCv_(p.cv):null;
  webLimit_('apply:'+Math.floor(Date.now()/60000),20,120);webLimit_('applymail:'+email,5,3600);
  let job={job_id:'GENERAL',title:'General application'};
  if(p.jobId!=='GENERAL'){if(typeof p.jobId!=='string')fail_('INVALID_INPUT');const j=webRows_('Site_Jobs').find(x=>x.job_id===p.jobId);if(!j||!webJobOpen_(j))fail_('NOT_FOUND');job=j;}
  const app=lock_(()=>{
    const all=webRows_('Job_Applications');
    if(all.some(a=>a.job_id===job.job_id&&String(a.email).toLowerCase()===email&&a.status!=='WITHDRAWN'))fail_('CONFLICT');
    const reference=webRef_('HC-A',all.map(a=>a.reference)),id=id_();let fileId='';
    if(cv){const root=DriveApp.getFolderById(prop_('DRIVE_ROOT_ID'));if(root.getSharingAccess()!==DriveApp.Access.PRIVATE)fail_('FORBIDDEN');
      const folder=folderChild_(folderChild_(folderChild_(root,'Website'),'Careers'),job.job_id==='GENERAL'?'General':String(job.reference||job.job_id));
      fileId=folder.createFile(Utilities.newBlob(cv.bytes,cv.mime,reference+' '+name.replace(/[^\w .-]/g,'_')+cv.ext)).getId();}
    return webAdd_('Job_Applications',{application_id:id,reference,job_id:job.job_id,job_title:job.title,created_at:webNow_(),name,email,phone_e164:phone,location,cover_note:cover,cv_link:cvLink,cv_drive_file_id:fileId,cv_name:cv?cv.name:'',cv_mime:cv?cv.mime:'',status:'NEW',staff_notes:'',updated_at:webNow_(),updated_by:''});
  });
  const ev={event_id:id_(),created_at:webNow_(),type:'JOB_APPLICATION',page:'/careers/',title:job.title,session:'',name,email,phone,summary:job.title+' · '+app.reference,details_json:JSON.stringify({reference:app.reference,applicationId:app.application_id}),status:'NEW',emailed:'PENDING'};
  try{lock_(()=>webAdd_('Site_Events',ev));}catch(e){console.log('application event: '+e.message);}
  const sent=webAlert_('JOB_APPLICATION',ev,['Position: '+job.title,'Reference: '+app.reference,'Name: '+name,'Phone/WhatsApp: +'+phone,'E-mail: '+email,'Location: '+(location||'-'),'CV: '+(cv?'uploaded ('+cv.name+'), download it in the console':'')+(cvLink?' link '+cvLink:''),'','Cover note:',cover||'-']);
  try{lock_(()=>webPatch_('Site_Events','event_id',ev.event_id,{emailed:sent}));}catch(e){}
  const ack=webMail_({to:email,subject:'Application received: '+job.title+' ('+app.reference+')',body:'Hello '+(name.split(/\s+/)[0]||'there')+',\n\nThank you for applying to Hover Consult for "'+job.title+'". Your reference is '+app.reference+'.\n\nWe review every application. If you are shortlisted we will contact you by e-mail or phone. You can check your status at https://hoverconsult.com/careers/#status with your reference and this e-mail address.\n\nHover Consult'});
  if(ack.status!=='SENT')console.log('applicant acknowledgement: '+ack.detail);
  return {reference:app.reference};
}
function webApplicationStatus_(p){
  if(typeof p.reference!=='string'||!/^HC-A-\d{6}-[A-Z2-9]{5}$/.test(p.reference))fail_('INVALID_INPUT');
  const email=String(p.email||'').trim().toLowerCase();if(!emailAddress_(email))fail_('INVALID_INPUT');
  webLimit_('status:'+Math.floor(Date.now()/60000),60,120);
  const a=webRows_('Job_Applications').find(x=>x.reference===p.reference&&String(x.email).toLowerCase()===email);if(!a)fail_('NOT_FOUND');
  return {reference:a.reference,position:a.job_title,status:a.status,statusText:WEB_APP_STATUS_TEXT[a.status]||'received',updatedAt:String(a.updated_at||a.created_at).slice(0,10)};
}
function webPublicGallery_(){return webRows_('Site_Gallery').filter(g=>g.published===true||g.published==='TRUE').sort((a,b)=>Number(a.sort_order||0)-Number(b.sort_order||0)||String(b.created_at).localeCompare(String(a.created_at))).slice(0,60).map(g=>({itemId:g.item_id,title:g.title,location:g.location,systemSize:g.system_size,category:g.category,caption:g.caption,completedOn:webDay_(g.completed_on),imageUrl:g.image_url}));}

function siteHandle_(raw){
  try{
    if(!raw||typeof raw.operation!=='string'||raw.operation.length>40)fail_('INVALID_INPUT');
    const p=raw.payload||{};if(typeof p!=='object'||Array.isArray(p)||JSON.stringify(p).length>(raw.operation==='site.apply'?3900000:40000))fail_('INVALID_INPUT');
    switch(raw.operation){
      case 'site.event':return {success:true,data:webEvent_(p)};
      case 'site.lead':return {success:true,data:webLead_(p)};
      case 'site.jobs':return {success:true,data:webPublicJobs_()};
      case 'site.apply':return {success:true,data:webApply_(p)};
      case 'site.applicationStatus':return {success:true,data:webApplicationStatus_(p)};
      case 'site.gallery':return {success:true,data:webPublicGallery_()};
      default:fail_('NOT_FOUND');
    }
  }catch(e){const code=String(e.message);return {success:false,error:{code:['INVALID_INPUT','NOT_FOUND','CONFLICT','RETRYABLE'].includes(code)?code:'INTERNAL'}};}
}

/* ---------- staff console ---------- */
function webEventView_(e){let details={};try{details=JSON.parse(e.details_json||'{}');}catch(x){}return {eventId:e.event_id,createdAt:e.created_at,type:e.type,label:WEB_LABEL[e.type]||e.type,lead:WEB_LEADS.includes(e.type)||e.type==='JOB_APPLICATION',page:e.page,title:e.title,name:e.name,email:e.email,phone:String(e.phone||''),summary:e.summary,details,status:e.status,emailed:e.emailed};}
function webSummary_(){
  const ev=webRows_('Site_Events'),now=Date.now(),since=d=>ev.filter(e=>Date.parse(e.created_at)>now-d*86400000),count=(rows,t)=>rows.filter(e=>e.type===t).length;
  const d1=since(1),d7=since(7),apps=webRows_('Job_Applications');
  return {unread:ev.filter(e=>e.status==='NEW'&&e.type!=='CLINIC_VIEW'&&e.type!=='CALCULATOR_START').length,
    last24h:{leads:d1.filter(e=>WEB_LEADS.includes(e.type)).length,calculatorStarts:count(d1,'CALCULATOR_START'),clinicViews:count(d1,'CLINIC_VIEW'),applications:count(d1,'JOB_APPLICATION')},
    last7d:{leads:d7.filter(e=>WEB_LEADS.includes(e.type)).length,calculatorStarts:count(d7,'CALCULATOR_START'),clinicViews:count(d7,'CLINIC_VIEW'),applications:count(d7,'JOB_APPLICATION'),consultations:count(d7,'CONSULTATION_BOOKING')},
    topArticles7d:webTop_(d7.filter(e=>e.type==='CLINIC_VIEW'),5),
    openJobs:webRows_('Site_Jobs').filter(webJobOpen_).length,newApplications:apps.filter(a=>a.status==='NEW').length,
    galleryPublished:webPublicGallery_().length,recipients:webRecipients_()};
}
function webTop_(rows,n){const m={};for(const e of rows){const k=e.title||e.page||'-';m[k]=(m[k]||0)+1;}return Object.entries(m).sort((a,b)=>b[1]-a[1]).slice(0,n).map(([title,views])=>({title,views}));}
function webEvents_(p){
  const kind=p.kind||'';if(!['','LEADS','ACTIVITY'].includes(kind))fail_('INVALID_INPUT');if(p.status&&!['NEW','READ'].includes(p.status))fail_('INVALID_INPUT');
  if(p.type&&!WEB_TYPES.includes(p.type))fail_('INVALID_INPUT');
  return webRows_('Site_Events').filter(e=>(!kind||(kind==='ACTIVITY')===WEB_ACTIVITY.includes(e.type))&&(!p.status||e.status===p.status)&&(!p.type||e.type===p.type)).slice(-300).reverse().map(webEventView_);
}
function webMarkRead_(p,u){
  return lock_(()=>{const keys=WEB_SCHEMA.Site_Events,s=webSheet_('Site_Events'),rows=s.getDataRange().getValues(),ids=Array.isArray(p.eventIds)?p.eventIds:null;
    if(!ids&&p.all!==true)fail_('INVALID_INPUT');if(ids&&(ids.length>500||ids.some(x=>typeof x!=='string')))fail_('INVALID_INPUT');
    const st=keys.indexOf('status'),by=keys.indexOf('handled_by'),at=keys.indexOf('handled_at'),idc=keys.indexOf('event_id'),now=webNow_();let n=0;
    for(let i=1;i<rows.length;i++){if(rows[i][0]!==company_()||rows[i][st]!=='NEW')continue;if(ids&&!ids.includes(rows[i][idc]))continue;rows[i][st]='READ';rows[i][by]=u.user_id;rows[i][at]=now;s.getRange(i+1,1,1,keys.length).setValues([rows[i].map(safeCell_)]);n++;}
    return {marked:n};});
}
function webSaveSettings_(p,u){
  const props=PropertiesService.getScriptProperties();
  if(p.notifyEmails!==undefined){const list=String(p.notifyEmails||'').split(/[,;\s]+/).map(e=>e.trim().toLowerCase()).filter(Boolean);if(list.length>10||list.some(e=>!emailAddress_(e)))fail_('INVALID_INPUT');props.setProperty('WEB_NOTIFY_EMAILS',list.join(','));}
  if(p.instantTypes!==undefined){if(!Array.isArray(p.instantTypes)||p.instantTypes.some(t=>!WEB_TYPES.includes(t)))fail_('INVALID_INPUT');props.setProperty('WEB_INSTANT_TYPES',JSON.stringify(p.instantTypes));}
  if(p.digest!==undefined){const d=p.digest;if(!d||typeof d!=='object'||typeof d.enabled!=='boolean'||!Number.isInteger(d.hour)||d.hour<0||d.hour>23)fail_('INVALID_INPUT');props.setProperty('WEB_DIGEST',JSON.stringify({enabled:d.enabled,hour:d.hour}));webApplyTrigger_(d);}
  audit_(u.user_id,'WEBSITE_SETTINGS_SAVED','');return webSettings_();
}
function webApplyTrigger_(d){for(const t of ScriptApp.getProjectTriggers())if(t.getHandlerFunction()==='webDigestJob')ScriptApp.deleteTrigger(t);if(d.enabled)ScriptApp.newTrigger('webDigestJob').timeBased().everyDays(1).atHour(d.hour).create();}
// Run once from the editor (or save settings in the console) to schedule the daily digest.
function webInstallDigest(){const c=CacheService.getScriptCache();if(c.get('web:trigger'))return 'already scheduled recently';c.put('web:trigger','1',3600);const s=webSettings_();webApplyTrigger_(s.digest);return s.digest.enabled?'webDigestJob scheduled daily at '+s.digest.hour+':00':'digest disabled';}
// Daily e-mail: calculator sessions, Clinic reads, leads and applications in the last 24 hours.
// Trigger handler; also reachable through google.script.run like payReconcileJob, so it takes no input and runs at most every 30 minutes.
function webDigestJob(){
  const c=CacheService.getScriptCache();if(c.get('web:digest'))return 'ran recently';c.put('web:digest','1',1800);
  const s=webSettings_();if(!s.digest.enabled)return 'disabled';const to=webRecipients_();if(!to.length)return 'no recipient';
  const ev=webRows_('Site_Events').filter(e=>Date.parse(e.created_at)>Date.now()-86400000);if(!ev.length)return 'nothing new';
  const n=t=>ev.filter(e=>e.type===t).length,leads=ev.filter(e=>WEB_LEADS.includes(e.type)||e.type==='JOB_APPLICATION');
  const body=['Hover Consult website — last 24 hours','','Calculator sessions started: '+n('CALCULATOR_START'),'Power Clinic article reads: '+n('CLINIC_VIEW'),'Form submissions: '+leads.length,'']
    .concat(webTop_(ev.filter(e=>e.type==='CLINIC_VIEW'),10).map(a=>'  '+a.views+' × '+a.title),[''],leads.length?['Submissions:']:[],leads.map(e=>'  '+String(e.created_at).slice(11,16)+' UTC  '+(WEB_LABEL[e.type]||e.type)+' — '+(e.name||'-')+(e.phone?' · '+e.phone:'')+(e.email?' · '+e.email:'')),['',webConsoleUrl_()?'Staff console: '+webConsoleUrl_():'']).join('\n');
  return webMail_({to:to.join(','),subject:'[Website] Daily summary: '+leads.length+' submission(s), '+n('CALCULATOR_START')+' calculator session(s), '+n('CLINIC_VIEW')+' Clinic read(s)',body}).status;
}
function webJobSave_(p,u){
  const title=webText_(p.title,120,true),department=webText_(p.department,80,false),location=webText_(p.location,120,true),summary=webText_(p.summary,400,true),description=webText_(p.description,6000,false),requirements=webText_(p.requirements,4000,false),closing=webDate_(p.closingDate);
  if(!WEB_JOB_TYPES.includes(p.employmentType)||!WEB_JOB_STATUSES.includes(p.status))fail_('INVALID_INPUT');
  return lock_(()=>{const now=webNow_(),row={title,department,location,employment_type:p.employmentType,summary,description,requirements,closing_date:closing,status:p.status,updated_at:now};
    if(p.jobId){if(typeof p.jobId!=='string'||!webRows_('Site_Jobs').some(j=>j.job_id===p.jobId))fail_('NOT_FOUND');webPatch_('Site_Jobs','job_id',p.jobId,row);audit_(u.user_id,'JOB_UPDATED',p.jobId);return {jobId:p.jobId};}
    const all=webRows_('Site_Jobs'),id=id_(),ref=webRef_('HC-J',all.map(j=>j.reference));webAdd_('Site_Jobs',Object.assign({job_id:id,reference:ref,created_at:now,created_by:u.user_id},row));audit_(u.user_id,'JOB_CREATED',id);return {jobId:id,reference:ref};});
}
function webJobsList_(){const apps=webRows_('Job_Applications');return webRows_('Site_Jobs').reverse().map(j=>Object.assign(webJobPublic_(j),{status:j.status,live:webJobOpen_(j),createdAt:j.created_at,applications:apps.filter(a=>a.job_id===j.job_id).length,newApplications:apps.filter(a=>a.job_id===j.job_id&&a.status==='NEW').length}));}
function webAppView_(a){return {applicationId:a.application_id,reference:a.reference,jobId:a.job_id,jobTitle:a.job_title,createdAt:a.created_at,name:a.name,email:a.email,phone:String(a.phone_e164||''),location:a.location,coverNote:a.cover_note,cvLink:a.cv_link,hasCv:!!a.cv_drive_file_id,cvName:a.cv_name,status:a.status,staffNotes:a.staff_notes,updatedAt:a.updated_at};}
function webAppsList_(p){if(p.status&&!WEB_APP_STATUSES.includes(p.status))fail_('INVALID_INPUT');return webRows_('Job_Applications').filter(a=>(!p.jobId||a.job_id===p.jobId)&&(!p.status||a.status===p.status)).reverse().slice(0,500).map(webAppView_);}
function webAppOne_(id){if(typeof id!=='string'||!id)fail_('INVALID_INPUT');const a=webRows_('Job_Applications').find(x=>x.application_id===id);if(!a)fail_('NOT_FOUND');return a;}
function webStatusMessage_(a,status){return 'Hello '+(String(a.name).split(/\s+/)[0]||'there')+',\n\nThis is an update on your application to Hover Consult for "'+a.job_title+'" (reference '+a.reference+'). Your application is now: '+WEB_APP_STATUS_TEXT[status]+'.\n\n'+(status==='INTERVIEW'?'We will contact you shortly to agree an interview time.\n\n':status==='REJECTED'?'Thank you for your interest. We will keep your details on file for future openings.\n\n':'')+'Hover Consult';}
function webAppUpdate_(p,u){
  const a=webAppOne_(p.applicationId),ch={updated_at:webNow_(),updated_by:u.user_id};
  if(p.status!==undefined){if(!WEB_APP_STATUSES.includes(p.status))fail_('INVALID_INPUT');ch.status=p.status;}
  if(p.staffNotes!==undefined)ch.staff_notes=webText_(p.staffNotes,3000,false);
  lock_(()=>webPatch_('Job_Applications','application_id',a.application_id,ch));audit_(u.user_id,'APPLICATION_UPDATED',a.application_id);
  let notified=false;
  if(p.notify===true&&ch.status&&ch.status!==a.status){const subject='Update on your application '+a.reference,body=webStatusMessage_(a,ch.status),r=webMail_({to:a.email,subject,body});notified=r.status==='SENT';
    lock_(()=>webAdd_('Applicant_Messages',{message_id:id_(),created_at:webNow_(),application_id:a.application_id,recipient:a.email,subject,body,status:r.status,detail:r.detail,sent_by:u.user_id}));}
  return {applicationId:a.application_id,status:ch.status||a.status,notified};
}
function webAppCv_(p){const a=webAppOne_(p.applicationId);if(!a.cv_drive_file_id)fail_('NOT_FOUND');const f=DriveApp.getFileById(a.cv_drive_file_id);return {name:a.cv_name||f.getName(),mimeType:a.cv_mime||f.getMimeType(),base64:Utilities.base64Encode(f.getBlob().getBytes())};}
// Broadcast to applicants (one e-mail each; {name}, {position} and {reference} are filled in per applicant).
function webAppMessage_(p,u){
  if(!Array.isArray(p.applicationIds)||!p.applicationIds.length||p.applicationIds.length>100)fail_('INVALID_INPUT');
  const subject=webText_(p.subject,150,true),body=webText_(p.body,5000,true),all=webRows_('Job_Applications'),targets=p.applicationIds.map(id=>all.find(a=>a.application_id===id));
  if(targets.some(t=>!t))fail_('NOT_FOUND');
  if(MailApp.getRemainingDailyQuota()<targets.length)fail_('RETRYABLE');
  let sent=0,failed=0;const log=[];
  for(const a of targets){const fill=s=>s.replace(/\{name\}/g,String(a.name).split(/\s+/)[0]||'there').replace(/\{position\}/g,a.job_title).replace(/\{reference\}/g,a.reference);
    const s=fill(subject),b=fill(body)+'\n\nHover Consult',r=webMail_({to:a.email,subject:s,body:b});r.status==='SENT'?sent++:failed++;
    log.push({message_id:id_(),created_at:webNow_(),application_id:a.application_id,recipient:a.email,subject:s,body:b,status:r.status,detail:r.detail,sent_by:u.user_id});}
  lock_(()=>{for(const m of log)webAdd_('Applicant_Messages',m);});audit_(u.user_id,'APPLICANTS_MESSAGED',String(sent));
  return {sent,failed};
}
function webAppMessages_(p){return webRows_('Applicant_Messages').filter(m=>!p.applicationId||m.application_id===p.applicationId).slice(-200).reverse().map(m=>({messageId:m.message_id,createdAt:m.created_at,applicationId:m.application_id,recipient:m.recipient,subject:m.subject,status:m.status,detail:m.detail}));}
function webImage_(b64){if(typeof b64!=='string'||b64.length>Math.ceil(WEB_GALLERY_MAX*4/3)+4)fail_('INVALID_INPUT');let bytes;try{bytes=Utilities.base64Decode(b64);}catch(e){fail_('INVALID_INPUT');}const b=i=>bytes[i]&255;
  if(b(0)===0xff&&b(1)===0xd8)return {bytes,mime:'image/jpeg',ext:'.jpg'};if(b(0)===0x89&&b(1)===0x50&&b(2)===0x4e&&b(3)===0x47)return {bytes,mime:'image/png',ext:'.png'};if(b(0)===0x52&&b(1)===0x49&&b(2)===0x46&&b(3)===0x46&&b(8)===0x57&&b(9)===0x45)return {bytes,mime:'image/webp',ext:'.webp'};fail_('INVALID_INPUT');}
function webGalleryAdd_(p,u){
  const title=webText_(p.title,120,true),location=webText_(p.location,120,false),size=webText_(p.systemSize,60,false),category=webText_(p.category,60,false),caption=webText_(p.caption,500,false),done=webDate_(p.completedOn),img=webImage_(p.base64);
  return lock_(()=>{const root=DriveApp.getFolderById(prop_('DRIVE_ROOT_ID'));if(root.getSharingAccess()!==DriveApp.Access.PRIVATE)fail_('FORBIDDEN');
    const id=id_(),file=folderChild_(folderChild_(root,'Website'),'Gallery').createFile(Utilities.newBlob(img.bytes,img.mime,id+img.ext));
    // Only the photo itself is public (view-only link), so the website can show it; the folders stay private.
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK,DriveApp.Permission.VIEW);
    const url='https://drive.google.com/thumbnail?id='+file.getId()+'&sz=w1600';
    webAdd_('Site_Gallery',{item_id:id,created_at:webNow_(),created_by:u.user_id,title,location,system_size:size,category,caption,completed_on:done,drive_file_id:file.getId(),image_url:url,published:p.published!==false,sort_order:0,updated_at:webNow_()});
    audit_(u.user_id,'GALLERY_ADDED',id);return {itemId:id,imageUrl:url};});
}
function webGalleryList_(){return webRows_('Site_Gallery').reverse().map(g=>({itemId:g.item_id,createdAt:g.created_at,title:g.title,location:g.location,systemSize:g.system_size,category:g.category,caption:g.caption,completedOn:webDay_(g.completed_on),imageUrl:g.image_url,published:g.published===true||g.published==='TRUE',sortOrder:Number(g.sort_order||0)}));}
function webGalleryUpdate_(p,u){
  if(typeof p.itemId!=='string'||!webRows_('Site_Gallery').some(g=>g.item_id===p.itemId))fail_('NOT_FOUND');const ch={updated_at:webNow_()};
  if(p.published!==undefined){if(typeof p.published!=='boolean')fail_('INVALID_INPUT');ch.published=p.published;}
  if(p.sortOrder!==undefined){if(!Number.isInteger(p.sortOrder)||Math.abs(p.sortOrder)>999)fail_('INVALID_INPUT');ch.sort_order=p.sortOrder;}
  for(const [k,c,m] of [['title','title',120],['location','location',120],['systemSize','system_size',60],['category','category',60],['caption','caption',500]])if(p[k]!==undefined)ch[c]=webText_(p[k],m,k==='title');
  if(p.completedOn!==undefined)ch.completed_on=webDate_(p.completedOn);
  lock_(()=>webPatch_('Site_Gallery','item_id',p.itemId,ch));audit_(u.user_id,'GALLERY_UPDATED',p.itemId);return {itemId:p.itemId};
}
function webGalleryRemove_(p,u){
  const g=webRows_('Site_Gallery').find(x=>x.item_id===p.itemId);if(!g)fail_('NOT_FOUND');
  try{DriveApp.getFileById(g.drive_file_id).setTrashed(true);}catch(e){console.log('gallery trash: '+e.message);}
  lock_(()=>{const keys=WEB_SCHEMA.Site_Gallery,s=webSheet_('Site_Gallery'),rows=s.getDataRange().getValues();for(let i=rows.length-1;i>=1;i--)if(rows[i][0]===company_()&&rows[i][keys.indexOf('item_id')]===g.item_id)s.deleteRow(i+1);});
  audit_(u.user_id,'GALLERY_REMOVED',g.item_id);return {itemId:g.item_id,removed:true};
}
function webRoute_(r){
  const p=r.payload||{};
  switch(r.operation){
    case 'web.summary':requireRole_(r.identity,WEB_MANAGERS);return webSummary_();
    case 'web.events':requireRole_(r.identity,WEB_MANAGERS);return webEvents_(p);
    case 'web.markRead':return webMarkRead_(p,requireRole_(r.identity,WEB_MANAGERS));
    case 'web.settings':requireRole_(r.identity,WEB_MANAGERS);return webSettings_();
    case 'web.settings.save':return webSaveSettings_(p,requireRole_(r.identity,['OWNER']));
    case 'web.testEmail':{requireRole_(r.identity,['OWNER']);const to=webRecipients_();if(!to.length)fail_('CONFLICT');return Object.assign({to},webMail_({to:to.join(','),subject:'[Website] Test notification',body:'Website notifications from hoverconsult.com will arrive at this address.\n\nHover Consult staff console'}));}
    case 'web.jobs.list':requireRole_(r.identity,WEB_MANAGERS);return webJobsList_();
    case 'web.jobs.save':return webJobSave_(p,requireRole_(r.identity,WEB_MANAGERS));
    case 'web.apps.list':requireRole_(r.identity,WEB_MANAGERS);return webAppsList_(p);
    case 'web.apps.update':return webAppUpdate_(p,requireRole_(r.identity,WEB_MANAGERS));
    case 'web.apps.cv':requireRole_(r.identity,WEB_MANAGERS);return webAppCv_(p);
    case 'web.apps.message':return webAppMessage_(p,requireRole_(r.identity,WEB_MANAGERS));
    case 'web.apps.messages':requireRole_(r.identity,WEB_MANAGERS);return webAppMessages_(p);
    case 'web.gallery.list':requireRole_(r.identity,WEB_MANAGERS);return webGalleryList_();
    case 'web.gallery.add':return webGalleryAdd_(p,requireRole_(r.identity,WEB_MANAGERS));
    case 'web.gallery.update':return webGalleryUpdate_(p,requireRole_(r.identity,WEB_MANAGERS));
    case 'web.gallery.remove':return webGalleryRemove_(p,requireRole_(r.identity,WEB_MANAGERS));
    default:fail_('NOT_FOUND');
  }
}
