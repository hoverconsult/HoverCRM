// Phase 3: field work orders made from Solar Mall problem reports (Portal_Tickets).
// - A SUPERVISOR or OWNER approves an OPEN ticket: that creates one work order (HC-W-yymmdd-XXXXX).
// - Work orders carry: assigned technician, scheduled date, status PENDING / IN_PROGRESS / DONE / CANCELLED,
//   staff notes, a work log and evidence photos (private Drive folder Portal/WorkOrders/<ref>).
// - Technicians see and change only the jobs assigned to them; only managers assign, cancel or reopen.
// - Customer messages: ticket received, work order assigned (and re-scheduled), work done.
//   Email goes out through MailApp when the customer gave an email. There is no WhatsApp or SMS API in this
//   system, so every message is also logged as a WhatsApp message for staff to send with one tap (wa.me link).
// Tabs create themselves (same pattern as Payments.gs / Suppliers.gs); the 59-tab core schema is untouched.
const WO_VERSION='1.0.0-phase3';
const WO_SCHEMA={
  Portal_Work_Orders:['company_id','work_order_id','reference','ticket_id','ticket_reference','created_at','created_by','customer_name','phone_e164','email','location','gps','category','priority','description','technician_user_id','scheduled_date','status','notes','completion_summary','started_at','completed_at','cancel_reason','updated_at'],
  Portal_Work_Logs:['company_id','log_id','work_order_id','created_at','user_id','kind','status_from','status_to','text','minutes'],
  Portal_Work_Photos:['company_id','photo_id','work_order_id','uploaded_by','drive_file_id','mime_type','checksum','caption','uploaded_at'],
  Customer_Notifications:['company_id','notification_id','created_at','event','ticket_reference','work_order_id','channel','recipient','message','status','detail','handled_by','handled_at']
};
const WO_STATUSES=['PENDING','IN_PROGRESS','DONE','CANCELLED'];
const WO_MANAGERS=['OWNER','SUPERVISOR'];
const WO_PHOTO_LIMIT=12;
const WO_EVENTS=['TICKET_RECEIVED','WORK_ORDER_ASSIGNED','WORK_ORDER_DONE'];
const WO_CATEGORY_TEXT={NO_POWER:'no power from the system',BATTERY:'battery problem',INVERTER_ALARM:'inverter alarm',SOLAR_LOW:'low solar output',BREAKER_TRIPS:'breaker tripping',MAINTENANCE:'maintenance request',UPGRADE:'upgrade request',OTHER:'service request'};

/* ---------- storage ---------- */
function woSheet_(name){const keys=WO_SCHEMA[name];if(!keys)fail_('INVALID_INPUT');const d=db_();let s=d.getSheetByName(name);if(!s){s=d.insertSheet(name);s.getRange(1,1,1,keys.length).setValues([keys]);s.setFrozenRows(1);}headers_(s,keys);return s;}
function woRows_(name){const keys=WO_SCHEMA[name];return woSheet_(name).getDataRange().getValues().slice(1).filter(r=>r.some(v=>v!=='')).map(r=>Object.fromEntries(keys.map((k,i)=>[k,r[i]]))).filter(r=>r.company_id===company_());}
function woAdd_(name,row){const keys=WO_SCHEMA[name];row=Object.assign({company_id:company_()},row);if(Object.keys(row).some(k=>!keys.includes(k)))fail_('INVALID_INPUT');woSheet_(name).appendRow(keys.map(k=>safeCell_(row[k]===undefined?'':row[k])));return row;}
function woPatch_(name,key,id,changes){const keys=WO_SCHEMA[name],s=woSheet_(name),rows=s.getDataRange().getValues(),hits=[];for(let i=1;i<rows.length;i++)if(rows[i][0]===company_()&&rows[i][keys.indexOf(key)]===id)hits.push(i);if(hits.length!==1)fail_('NOT_FOUND');for(const k of Object.keys(changes))if(!keys.includes(k)||k===key||k==='company_id')fail_('INVALID_INPUT');for(const k of Object.keys(changes))s.getRange(hits[0]+1,keys.indexOf(k)+1).setValue(safeCell_(changes[k]));}
function woOne_(id){if(typeof id!=='string'||!id||id.length>100)fail_('INVALID_INPUT');const a=woRows_('Portal_Work_Orders').filter(w=>w.work_order_id===id);if(a.length!==1)fail_('NOT_FOUND');return a[0];}
function woNow_(){return new Date().toISOString();}
function woRef_(){const a='ABCDEFGHJKLMNPQRSTUVWXYZ23456789',have=new Set(woRows_('Portal_Work_Orders').map(w=>w.reference));for(;;){let s='';for(let i=0;i<5;i++)s+=a.charAt(Math.floor(Math.random()*a.length));const r='HC-W-'+Utilities.formatDate(new Date(),'Africa/Accra','yyMMdd')+'-'+s;if(!have.has(r))return r;}}
function woDate_(v){if(v===undefined||v===null||v==='')return '';if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||isNaN(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v)fail_('INVALID_INPUT');if(Date.parse(v)<Date.now()-2*86400000||Date.parse(v)>Date.now()+366*86400000)fail_('INVALID_INPUT');return v;}
function woDateText_(v){const d=v instanceof Date?v.toISOString().slice(0,10):String(v||'');if(!/^\d{4}-\d{2}-\d{2}/.test(d))return '';const t=new Date(d.slice(0,10)+'T12:00:00Z');return Utilities.formatDate(t,'Africa/Accra','EEE d MMM yyyy');}
function woTechnician_(id){if(typeof id!=='string'||!id)fail_('INVALID_INPUT');const t=records_('Users').filter(u=>u.user_id===id);if(t.length!==1||t[0].role!=='TECHNICIAN'||t[0].status!=='ACTIVE')fail_('CONFLICT');return t[0];}
// A technician may only see or change jobs assigned to them.
function woScope_(w,u){if(u.role==='TECHNICIAN'&&w.technician_user_id!==u.user_id)fail_('NOT_FOUND');return w;}
function woLog_(w,u,kind,from,to,text,minutes){return woAdd_('Portal_Work_Logs',{log_id:id_(),work_order_id:w.work_order_id,created_at:woNow_(),user_id:u.user_id,kind,status_from:from||'',status_to:to||'',text:text||'',minutes:minutes===undefined?'':minutes});}

/* ---------- customer + staff messages ---------- */
function woAppUrl_(){return prop_('CUSTOMER_APP_URL')||'https://hoverconsult.github.io/hovercrm/';}
function woFirst_(name){return String(name||'').trim().split(/\s+/)[0]||'there';}
function woMessage_(event,x){
  const hi='Hello '+woFirst_(x.name)+', ',phone='+'+config_().phone,track='Track it: '+woAppUrl_()+'#/report?tab=track (reference '+x.ticketRef+' and your phone number).';
  if(event==='TICKET_RECEIVED')return hi+'Hover Consult has received your problem report '+x.ticketRef+' ('+(WO_CATEGORY_TEXT[x.category]||'service request')+'). Our service team will contact you to arrange a visit. '+(x.priority==='EMERGENCY'?'For your safety, switch off the main breaker and keep away from the equipment. ':'')+'For anything urgent call or WhatsApp '+phone+'. '+track;
  if(event==='WORK_ORDER_ASSIGNED')return hi+'a Hover Consult technician has been assigned to your problem report '+x.ticketRef+' (work order '+x.woRef+'). '+(x.date?'Planned visit: '+woDateText_(x.date)+'. The technician will call before coming.':'We will call you to agree a visit date.')+' Questions: '+phone+'. '+track;
  if(event==='WORK_ORDER_DONE')return hi+'the work on your problem report '+x.ticketRef+' has been completed. '+(x.summary?'What was done: '+x.summary+' ':'')+'If the problem comes back, reply to this message or call '+phone+' and quote '+x.ticketRef+'. Thank you for choosing Hover Consult.';
  fail_('INVALID_INPUT');
}
function woSubject_(event,ref){return {TICKET_RECEIVED:'We received your problem report '+ref,WORK_ORDER_ASSIGNED:'Technician assigned for '+ref,WORK_ORDER_DONE:'Work completed for '+ref}[event];}
function woWaUrl_(phone,text){return 'https://wa.me/'+String(phone).replace(/\D/g,'')+'?text='+encodeURIComponent(text);}
// Records the customer messages for one event (inside the caller's lock) and returns what to e-mail afterwards.
function woQueue_(event,x){
  if(!WO_EVENTS.includes(event))fail_('INVALID_INPUT');
  const msg=woMessage_(event,x),now=woNow_(),out=[];
  if(emailAddress_(x.email)){const r=woAdd_('Customer_Notifications',{notification_id:id_(),created_at:now,event,ticket_reference:x.ticketRef,work_order_id:x.woId||'',channel:'EMAIL',recipient:x.email,message:msg,status:'QUEUED'});out.push({id:r.notification_id,to:x.email,subject:woSubject_(event,x.ticketRef),body:msg+'\n\nHover Consult'});}
  if(x.phone)woAdd_('Customer_Notifications',{notification_id:id_(),created_at:now,event,ticket_reference:x.ticketRef,work_order_id:x.woId||'',channel:'WHATSAPP',recipient:String(x.phone),message:msg,status:'PENDING_STAFF'});
  return out;
}
// Sends queued e-mails outside the lock. Never throws: messaging must not undo the work order change.
function woSend_(mails){
  for(const m of mails||[]){let status='SENT',detail='';
    try{if(m.id&&MailApp.getRemainingDailyQuota()<1){status='FAILED';detail='Daily email quota used up';}else MailApp.sendEmail({to:m.to,subject:m.subject,body:m.body,name:'Hover Consult'});}catch(e){status='FAILED';detail=String(e.message).slice(0,200);}
    if(m.id)try{lock_(()=>woPatch_('Customer_Notifications','notification_id',m.id,{status,detail,handled_at:woNow_()}));}catch(e){console.log('notification status: '+e.message);}
  }
}
function woStaffEmails_(){const list=[prop_('OWNER_EMAIL')];try{for(const u of records_('Users'))if(u.role==='SUPERVISOR'&&u.status==='ACTIVE')list.push(u.email);}catch(e){}return list.map(e=>String(e||'').trim().toLowerCase()).filter(emailAddress_).filter((e,i,a)=>a.indexOf(e)===i);}
function woStaffMail_(subject,body){const to=woStaffEmails_();return to.length?[{to:to.join(','),subject,body}]:[];}

// Called by portalTicket_ after a customer files a problem report. Best effort; never blocks the ticket.
function woTicketReceived_(ref){
  try{
    const mails=lock_(()=>{const t=portalRows_('Portal_Tickets').find(x=>x.reference===ref);if(!t)return [];
      const x={name:t.name,email:t.email,phone:t.phone_e164,ticketRef:t.reference,category:t.category,priority:t.priority};
      const wa=woWaUrl_(t.phone_e164,woMessage_('TICKET_RECEIVED',x));
      return woQueue_('TICKET_RECEIVED',x).concat(woStaffMail_((t.priority==='EMERGENCY'?'EMERGENCY ':'')+'New problem report '+t.reference,
        'New Solar Mall problem report '+t.reference+'\nPriority: '+t.priority+'\nCategory: '+t.category+'\nCustomer: '+t.name+', +'+t.phone_e164+(t.email?', '+t.email:'')+'\nLocation: '+t.location+(t.gps?' ('+t.gps+')':'')+'\n\n'+t.description+'\n\nAcknowledge on WhatsApp: '+wa+'\n\nApprove it as a work order in the staff console: Customer portal > Problem reports.'));});
    woSend_(mails);
  }catch(e){console.log('ticket notification: '+e.message);}
}

/* ---------- views ---------- */
function woView_(w,users,photos,logs){const tech=users.find(u=>u.user_id===w.technician_user_id);return {workOrderId:w.work_order_id,reference:w.reference,ticketId:w.ticket_id,ticketReference:w.ticket_reference,createdAt:w.created_at,customerName:w.customer_name,phone:String(w.phone_e164||''),email:w.email,location:w.location,gps:w.gps,category:w.category,priority:w.priority,description:w.description,technicianId:w.technician_user_id,technicianEmail:tech?tech.email:'',scheduledDate:w.scheduled_date instanceof Date?w.scheduled_date.toISOString().slice(0,10):String(w.scheduled_date||''),status:w.status,notes:w.notes,completionSummary:w.completion_summary,startedAt:w.started_at,completedAt:w.completed_at,cancelReason:w.cancel_reason,updatedAt:w.updated_at,photoCount:photos.filter(p=>p.work_order_id===w.work_order_id).length,logCount:logs.filter(l=>l.work_order_id===w.work_order_id).length};}
function woUsers_(){return records_('Users').map(u=>({user_id:u.user_id,email:u.email,role:u.role,status:u.status}));}
function woList_(p,u){
  if(p.status!==undefined&&p.status!==''&&!WO_STATUSES.includes(p.status)&&p.status!=='ACTIVE')fail_('INVALID_INPUT');
  const users=woUsers_(),photos=woRows_('Portal_Work_Photos'),logs=woRows_('Portal_Work_Logs');
  let rows=woRows_('Portal_Work_Orders').filter(w=>u.role!=='TECHNICIAN'||w.technician_user_id===u.user_id);
  if(p.status==='ACTIVE')rows=rows.filter(w=>['PENDING','IN_PROGRESS'].includes(w.status));else if(p.status)rows=rows.filter(w=>w.status===p.status);
  const rank={EMERGENCY:0,URGENT:1,NORMAL:2};
  return rows.sort((a,b)=>(rank[a.priority]-rank[b.priority])||String(a.scheduled_date||'9').localeCompare(String(b.scheduled_date||'9'))||String(b.created_at).localeCompare(String(a.created_at))).slice(0,300).map(w=>woView_(w,users,photos,logs));
}
function woRead_(p,u){const w=woScope_(woOne_(p.workOrderId),u),users=woUsers_(),who=id=>(users.find(x=>x.user_id===id)||{}).email||'';
  const logs=woRows_('Portal_Work_Logs').filter(l=>l.work_order_id===w.work_order_id).map(l=>({logId:l.log_id,at:l.created_at,by:who(l.user_id),kind:l.kind,from:l.status_from,to:l.status_to,text:l.text,minutes:l.minutes===''?null:Number(l.minutes)}));
  const photos=woRows_('Portal_Work_Photos').filter(x=>x.work_order_id===w.work_order_id).map(x=>({photoId:x.photo_id,caption:x.caption,uploadedAt:x.uploaded_at,by:who(x.uploaded_by)}));
  const ticketPhotos=portalRows_('Portal_Ticket_Photos').filter(x=>x.ticket_id===w.ticket_id).length;
  return Object.assign(woView_(w,users,woRows_('Portal_Work_Photos'),woRows_('Portal_Work_Logs')),{logs,photos,customerPhotoCount:ticketPhotos});}
function woSummary_(u){const rows=woRows_('Portal_Work_Orders').filter(w=>u.role!=='TECHNICIAN'||w.technician_user_id===u.user_id),n=s=>rows.filter(w=>w.status===s).length,today=Utilities.formatDate(new Date(),'Africa/Accra','yyyy-MM-dd');
  const out={pending:n('PENDING'),inProgress:n('IN_PROGRESS'),unassigned:rows.filter(w=>w.status==='PENDING'&&!w.technician_user_id).length,dueToday:rows.filter(w=>['PENDING','IN_PROGRESS'].includes(w.status)&&String(w.scheduled_date instanceof Date?w.scheduled_date.toISOString().slice(0,10):w.scheduled_date)===today).length,doneLast7Days:rows.filter(w=>w.status==='DONE'&&Date.parse(w.completed_at)>Date.now()-7*86400000).length};
  if(u.role!=='TECHNICIAN'){out.openTicketsToApprove=portalRows_('Portal_Tickets').filter(t=>t.status==='OPEN').length;out.whatsappToSend=woRows_('Customer_Notifications').filter(x=>x.status==='PENDING_STAFF').length;}
  return out;}

/* ---------- manager actions ---------- */
function woAssignChanges_(w,p,u){
  const tech=woTechnician_(p.technicianId),date=woDate_(p.scheduledDate);
  const changed=tech.user_id!==w.technician_user_id||date!==String(w.scheduled_date instanceof Date?w.scheduled_date.toISOString().slice(0,10):(w.scheduled_date||''));
  return {tech,date,changed};
}
function woApprove_(p,u){
  if(typeof p.ticketId!=='string'||!p.ticketId)fail_('INVALID_INPUT');const notes=textField_(p.notes||'',2000,false);
  if(p.technicianId!==undefined&&p.technicianId!=='')woTechnician_(p.technicianId);woDate_(p.scheduledDate);
  const res=lock_(()=>{
    const t=portalRows_('Portal_Tickets').find(x=>x.ticket_id===p.ticketId);if(!t)fail_('NOT_FOUND');
    if(t.status!=='OPEN'||woRows_('Portal_Work_Orders').some(w=>w.ticket_id===t.ticket_id&&w.status!=='CANCELLED'))fail_('CONFLICT');
    const tech=p.technicianId?woTechnician_(p.technicianId):null,date=woDate_(p.scheduledDate),now=woNow_();
    const w=woAdd_('Portal_Work_Orders',{work_order_id:id_(),reference:woRef_(),ticket_id:t.ticket_id,ticket_reference:t.reference,created_at:now,created_by:u.user_id,customer_name:t.name,phone_e164:t.phone_e164,email:t.email,location:t.location,gps:t.gps,category:t.category,priority:t.priority,description:t.description,technician_user_id:tech?tech.user_id:'',scheduled_date:date,status:'PENDING',notes,updated_at:now});
    portalPatch_('Portal_Tickets','ticket_id',t.ticket_id,{status:'ASSIGNED',assigned_user_id:tech?tech.user_id:''});
    woLog_(w,u,'STATUS','','PENDING','Work order created from problem report '+t.reference+(tech?' and assigned to '+tech.email:'')+(date?' for '+date:''));
    audit_(u.user_id,'WORK_ORDER_CREATED',w.work_order_id);
    const mails=tech?woAssignedMessages_(w,tech,date):[];
    return {out:{workOrderId:w.work_order_id,reference:w.reference,status:w.status,technicianId:w.technician_user_id,scheduledDate:date,customerNotified:!!tech},mails};
  });
  woSend_(res.mails);return res.out;
}
function woAssignedMessages_(w,tech,date){
  const x={name:w.customer_name,email:w.email,phone:w.phone_e164,ticketRef:w.ticket_reference,woRef:w.reference,woId:w.work_order_id,date};
  return woQueue_('WORK_ORDER_ASSIGNED',x).concat(emailAddress_(tech.email)?[{to:tech.email,subject:'New job '+w.reference+(w.priority!=='NORMAL'?' ('+w.priority+')':''),body:'You have been assigned work order '+w.reference+' (problem report '+w.ticket_reference+').\nPriority: '+w.priority+'\nPlanned date: '+(date?woDateText_(date):'not fixed yet')+'\nCustomer: '+w.customer_name+', +'+w.phone_e164+'\nLocation: '+w.location+(w.gps?' ('+w.gps+')':'')+'\nProblem: '+(WO_CATEGORY_TEXT[w.category]||w.category)+'\n\n'+w.description+'\n\nOpen the staff console > Field jobs to start the job, log work and add photos.'}]:[]);
}
function woAssign_(p,u){
  const res=lock_(()=>{const w=woOne_(p.workOrderId);if(!['PENDING','IN_PROGRESS'].includes(w.status))fail_('CONFLICT');
    const {tech,date,changed}=woAssignChanges_(w,p,u);if(!changed)return {out:{workOrderId:w.work_order_id,changed:false},mails:[]};
    woPatch_('Portal_Work_Orders','work_order_id',w.work_order_id,{technician_user_id:tech.user_id,scheduled_date:date,updated_at:woNow_()});
    portalPatch_('Portal_Tickets','ticket_id',w.ticket_id,{assigned_user_id:tech.user_id});
    woLog_(w,u,'ASSIGN',w.status,w.status,'Assigned to '+tech.email+(date?' for '+date:''));audit_(u.user_id,'WORK_ORDER_ASSIGNED',w.work_order_id);
    return {out:{workOrderId:w.work_order_id,changed:true,technicianId:tech.user_id,scheduledDate:date,customerNotified:true},mails:woAssignedMessages_(Object.assign({},w,{technician_user_id:tech.user_id}),tech,date)};});
  woSend_(res.mails);return res.out;
}
function woMarkNotified_(p,u){if(typeof p.notificationId!=='string')fail_('INVALID_INPUT');return lock_(()=>{const n=woRows_('Customer_Notifications').find(x=>x.notification_id===p.notificationId);if(!n)fail_('NOT_FOUND');if(n.channel!=='WHATSAPP'||!['PENDING_STAFF','SKIPPED'].includes(n.status))fail_('CONFLICT');const status=p.skip===true?'SKIPPED':'SENT_BY_STAFF';woPatch_('Customer_Notifications','notification_id',n.notification_id,{status,handled_by:u.user_id,handled_at:woNow_()});return {notificationId:n.notification_id,status};});}
function woNotifications_(p){if(p.status!==undefined&&p.status!==''&&!['PENDING_STAFF','SENT_BY_STAFF','SKIPPED','QUEUED','SENT','FAILED'].includes(p.status))fail_('INVALID_INPUT');
  return woRows_('Customer_Notifications').filter(n=>!p.status||n.status===p.status).slice(-200).reverse().map(n=>({notificationId:n.notification_id,createdAt:n.created_at,event:n.event,ticketReference:n.ticket_reference,workOrderId:n.work_order_id,channel:n.channel,recipient:String(n.recipient),message:n.message,status:n.status,detail:n.detail,handledAt:n.handled_at,whatsappUrl:n.channel==='WHATSAPP'?woWaUrl_(n.recipient,n.message):''}));}

/* ---------- technician (and manager) actions ---------- */
// PENDING -> IN_PROGRESS -> DONE. Managers can also cancel (from PENDING or IN_PROGRESS) and reopen DONE.
function woSetStatus_(p,u){
  if(!WO_STATUSES.includes(p.status))fail_('INVALID_INPUT');const manager=WO_MANAGERS.includes(u.role);
  const note=textField_(p.note||'',2000,false),summary=textField_(p.completionSummary||'',600,false),reason=textField_(p.reason||'',500,false);
  const res=lock_(()=>{
    const w=woScope_(woOne_(p.workOrderId),u),from=w.status,to=p.status,now=woNow_(),ch={status:to,updated_at:now};
    const allowed={PENDING:['IN_PROGRESS','CANCELLED'],IN_PROGRESS:['DONE','CANCELLED','PENDING'],DONE:['IN_PROGRESS'],CANCELLED:[]}[from]||[];
    if(!allowed.includes(to))fail_('CONFLICT');
    if(!manager&&(to==='CANCELLED'||from==='DONE'||to==='PENDING'))fail_('FORBIDDEN');
    if(to==='IN_PROGRESS'&&from==='PENDING'){if(!w.technician_user_id)fail_('CONFLICT');ch.started_at=now;}
    if(to==='DONE'){if(!summary)fail_('INVALID_INPUT');ch.completed_at=now;ch.completion_summary=summary;}
    if(to==='CANCELLED'){if(!reason)fail_('INVALID_INPUT');ch.cancel_reason=reason;}
    if(from==='DONE')ch.completed_at='';
    woPatch_('Portal_Work_Orders','work_order_id',w.work_order_id,ch);
    const t={DONE:{status:'RESOLVED',resolved_at:now},CANCELLED:{status:'OPEN',assigned_user_id:''},IN_PROGRESS:from==='DONE'?{status:'ASSIGNED',resolved_at:''}:null}[to];
    if(t)try{portalPatch_('Portal_Tickets','ticket_id',w.ticket_id,t);}catch(e){if(e.message!=='NOT_FOUND')throw e;}
    woLog_(w,u,'STATUS',from,to,[to==='DONE'?summary:'',to==='CANCELLED'?reason:'',note].filter(Boolean).join(' | '));
    audit_(u.user_id,'WORK_ORDER_'+to,w.work_order_id);
    let mails=[];
    if(to==='DONE'){const x={name:w.customer_name,email:w.email,phone:w.phone_e164,ticketRef:w.ticket_reference,woRef:w.reference,woId:w.work_order_id,summary};
      mails=woQueue_('WORK_ORDER_DONE',x).concat(woStaffMail_('Job done: '+w.reference+' ('+w.ticket_reference+')','Work order '+w.reference+' was marked done by '+(records_('Users').find(x=>x.user_id===u.user_id)||{}).email+'.\nCustomer: '+w.customer_name+', +'+w.phone_e164+'\nSummary for the customer: '+summary+(note?'\nInternal note: '+note:'')+'\n\nSend the WhatsApp message: '+woWaUrl_(w.phone_e164,woMessage_('WORK_ORDER_DONE',x))));}
    return {out:{workOrderId:w.work_order_id,status:to,customerNotified:to==='DONE'},mails};
  });
  woSend_(res.mails);return res.out;
}
function woAddLog_(p,u){const text=textField_(p.text,2000);let minutes='';if(p.minutes!==undefined&&p.minutes!==''&&p.minutes!==null){minutes=Number(p.minutes);if(!Number.isInteger(minutes)||minutes<0||minutes>1440)fail_('INVALID_INPUT');}
  return lock_(()=>{const w=woScope_(woOne_(p.workOrderId),u);if(w.status==='CANCELLED')fail_('CONFLICT');const l=woLog_(w,u,'WORK','','',text,minutes);woPatch_('Portal_Work_Orders','work_order_id',w.work_order_id,{updated_at:l.created_at});return {logId:l.log_id};});}
function woSaveNotes_(p,u){const notes=textField_(p.notes||'',2000,false);return lock_(()=>{const w=woOne_(p.workOrderId);woPatch_('Portal_Work_Orders','work_order_id',w.work_order_id,{notes,updated_at:woNow_()});return {workOrderId:w.work_order_id};});}
function woPhoto_(p,u){
  const img=portalImage_(p.base64),caption=textField_(p.caption||'',200,false);
  return lock_(()=>{const w=woScope_(woOne_(p.workOrderId),u);if(w.status==='CANCELLED')fail_('CONFLICT');
    const existing=woRows_('Portal_Work_Photos').filter(x=>x.work_order_id===w.work_order_id);if(existing.length>=WO_PHOTO_LIMIT)fail_('CONFLICT');
    const checksum=Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,img.bytes)),dup=existing.find(x=>x.checksum===checksum);if(dup)return {photoId:dup.photo_id,count:existing.length};
    const root=DriveApp.getFolderById(prop_('DRIVE_ROOT_ID'));if(root.getSharingAccess()!==DriveApp.Access.PRIVATE)fail_('FORBIDDEN');
    const folder=folderChild_(folderChild_(folderChild_(root,'Portal'),'WorkOrders'),w.reference),id=id_(),file=folder.createFile(Utilities.newBlob(img.bytes,img.mime,id+img.ext));
    woAdd_('Portal_Work_Photos',{photo_id:id,work_order_id:w.work_order_id,uploaded_by:u.user_id,drive_file_id:file.getId(),mime_type:img.mime,checksum,caption,uploaded_at:woNow_()});
    woLog_(w,u,'PHOTO','','',caption||'Photo added');
    return {photoId:id,count:existing.length+1};});
}
// Job photos plus (optionally) the customer's own ticket photos, as base64 for the console. Max 12 + 3.
function woPhotos_(p,u){const w=woScope_(woOne_(p.workOrderId),u),blob=id=>Utilities.base64Encode(DriveApp.getFileById(id).getBlob().getBytes());
  const job=woRows_('Portal_Work_Photos').filter(x=>x.work_order_id===w.work_order_id).slice(0,WO_PHOTO_LIMIT).map(x=>({photoId:x.photo_id,source:'TECHNICIAN',caption:x.caption,mimeType:x.mime_type,uploadedAt:x.uploaded_at,base64:blob(x.drive_file_id)}));
  const cust=p.includeCustomer===true?portalRows_('Portal_Ticket_Photos').filter(x=>x.ticket_id===w.ticket_id).slice(0,3).map(x=>({photoId:x.photo_id,source:'CUSTOMER',caption:'Sent by the customer',mimeType:x.mime_type,uploadedAt:x.uploaded_at,base64:blob(x.drive_file_id)})):[];
  return cust.concat(job);}

/* ---------- customer status lookup (public channel, via portalRoute_) ---------- */
function woTicketStatus_(p){
  if(typeof p.reference!=='string'||!/^HC-T-\d{6}-[A-Z2-9]{5}$/.test(p.reference))fail_('INVALID_INPUT');const phone=phone_(p.phone);
  portalLimit_('ts:'+Math.floor(Date.now()/60000),60,120);portalLimit_('tsp:'+tokenHash_(phone),20,3600);
  const t=portalRows_('Portal_Tickets').find(x=>x.reference===p.reference);if(!t||String(t.phone_e164)!==phone)fail_('NOT_FOUND');
  const w=woRows_('Portal_Work_Orders').filter(x=>x.ticket_id===t.ticket_id&&x.status!=='CANCELLED').pop();
  const stage=w?{PENDING:w.technician_user_id?'ASSIGNED':'APPROVED',IN_PROGRESS:'IN_PROGRESS',DONE:'DONE'}[w.status]:({OPEN:'RECEIVED',ASSIGNED:'APPROVED',RESOLVED:'DONE',CLOSED:'DONE'}[t.status]||'RECEIVED');
  const date=w?(w.scheduled_date instanceof Date?w.scheduled_date.toISOString().slice(0,10):String(w.scheduled_date||'')):'';
  return {reference:t.reference,receivedAt:t.created_at,category:t.category,priority:t.priority,stage,workOrderReference:w?w.reference:'',scheduledDate:stage==='DONE'?'':date,completedAt:w&&w.status==='DONE'?w.completed_at:'',completionSummary:w&&w.status==='DONE'?w.completion_summary:''};
}

/* ---------- routing (staff console → route_) ---------- */
function woRoute_(r){
  const p=r.payload||{},all=['OWNER','SUPERVISOR','TECHNICIAN'];
  switch(r.operation){
    case 'wo.summary':return woSummary_(requireRole_(r.identity,all));
    case 'wo.list':return woList_(p,requireRole_(r.identity,all));
    case 'wo.read':return woRead_(p,requireRole_(r.identity,all));
    case 'wo.setStatus':return woSetStatus_(p,requireRole_(r.identity,all));
    case 'wo.log':return woAddLog_(p,requireRole_(r.identity,all));
    case 'wo.photo':return woPhoto_(p,requireRole_(r.identity,all));
    case 'wo.photos':return woPhotos_(p,requireRole_(r.identity,all));
    case 'wo.approveTicket':return woApprove_(p,requireRole_(r.identity,WO_MANAGERS));
    case 'wo.assign':return woAssign_(p,requireRole_(r.identity,WO_MANAGERS));
    case 'wo.notes':return woSaveNotes_(p,requireRole_(r.identity,WO_MANAGERS));
    case 'wo.technicians':requireRole_(r.identity,WO_MANAGERS);return records_('Users').filter(u=>u.role==='TECHNICIAN'&&u.status==='ACTIVE').map(u=>({userId:u.user_id,email:u.email}));
    case 'wo.notifications':requireRole_(r.identity,WO_MANAGERS);return woNotifications_(p);
    case 'wo.markNotified':return woMarkNotified_(p,requireRole_(r.identity,WO_MANAGERS));
    default:fail_('NOT_IMPLEMENTED');
  }
}
