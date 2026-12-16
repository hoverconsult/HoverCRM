// Solar Mall customer API. Unsigned public channel with a fixed allowlist, size limits,
// a honeypot and rate limits. It never returns staff, supplier cost or margin data, and it
// never trusts prices sent by the browser: every estimate is recomputed from the pricing workbook.
const PORTAL_VERSION='1.2.0-phase3';
const PORTAL_SCHEMA={
  Portal_Requests:['company_id','request_id','reference','kind','created_at','name','phone_e164','email','location','customer_type','package_id','items_json','estimate_pesewas','feasibility_status','referral_code','notes','status','handled_by','handled_at'],
  Portal_Tickets:['company_id','ticket_id','reference','created_at','name','phone_e164','email','location','gps','category','priority','installed_by','system_summary','description','status','assigned_user_id','resolved_at'],
  Portal_Systems:['company_id','system_id','reference','created_at','name','phone_e164','email','location','gps','installed_by','install_year','inverter','battery','panels','other_equipment','notes','status'],
  Referrers:['company_id','referrer_id','code','created_at','name','phone_e164','email','status'],
  Referral_Commissions:['company_id','commission_id','referral_code','request_id','request_reference','created_at','basis_pesewas','commission_pct','commission_pesewas','status','approved_by','paid_at'],
  Portal_Ticket_Photos:['company_id','photo_id','ticket_id','reference','drive_file_id','mime_type','checksum','uploaded_at']
};
const PORTAL_PHOTO_LIMIT=3;
const PORTAL_TICKET_CATEGORIES=['NO_POWER','BATTERY','INVERTER_ALARM','SOLAR_LOW','BREAKER_TRIPS','MAINTENANCE','UPGRADE','OTHER'];
const PORTAL_STATUSES={Portal_Requests:['NEW','CONTACTED','QUOTED','WON','LOST'],Portal_Tickets:['OPEN','ASSIGNED','RESOLVED','CLOSED'],Portal_Systems:['NEW','VERIFIED','REJECTED'],Referral_Commissions:['PENDING','APPROVED','PAID','VOID']};

function portalSheet_(name){const keys=PORTAL_SCHEMA[name];if(!keys)fail_('INVALID_INPUT');const d=db_();let s=d.getSheetByName(name);if(!s){s=d.insertSheet(name);s.getRange(1,1,1,keys.length).setValues([keys]);s.setFrozenRows(1);}headers_(s,keys);return s;}
function portalRows_(name){const keys=PORTAL_SCHEMA[name];return portalSheet_(name).getDataRange().getValues().slice(1).filter(r=>r.some(v=>v!=='')).map(r=>Object.fromEntries(keys.map((k,i)=>[k,r[i]]))).filter(r=>r.company_id===company_());}
function portalAdd_(name,row){const keys=PORTAL_SCHEMA[name];row=Object.assign({company_id:company_()},row);if(Object.keys(row).some(k=>!keys.includes(k)))fail_('INVALID_INPUT');portalSheet_(name).appendRow(keys.map(k=>safeCell_(row[k]===undefined?'':row[k])));return row;}
function portalPatch_(name,key,id,changes){const keys=PORTAL_SCHEMA[name],s=portalSheet_(name),rows=s.getDataRange().getValues(),hits=[];for(let i=1;i<rows.length;i++)if(rows[i][0]===company_()&&rows[i][keys.indexOf(key)]===id)hits.push(i);if(hits.length!==1)fail_('NOT_FOUND');for(const k of Object.keys(changes))if(!keys.includes(k)||k===key||k==='company_id')fail_('INVALID_INPUT');for(const k of Object.keys(changes))s.getRange(hits[0]+1,keys.indexOf(k)+1).setValue(safeCell_(changes[k]));}

function portalCommissionPct_(){const v=Number(prop_('REFERRAL_COMMISSION_PCT')||0);return Number.isFinite(v)&&v>=0&&v<=20?v:0;}
function portalReference_(prefix){const d=Utilities.formatDate(new Date(),'Africa/Accra','yyMMdd'),a='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';let s='';for(let i=0;i<5;i++)s+=a.charAt(Math.floor(Math.random()*a.length));return 'HC-'+prefix+'-'+d+'-'+s;}
function portalLimit_(bucket,max,seconds){const c=CacheService.getScriptCache(),k='portal:'+bucket,n=Number(c.get(k)||0);if(n>=max)fail_('RETRYABLE');c.put(k,String(n+1),seconds);}
function portalContact_(p){const name=textField_(p.name,120),phone=phone_(p.phone),email=textField_(p.email||'',254,false).toLowerCase();if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))fail_('INVALID_INPUT');return {name,phone_e164:phone,email,location:textField_(p.location||'',300,false)};}
function portalWrite_(p){if(p.website)fail_('INVALID_INPUT');portalLimit_('w:'+Math.floor(Date.now()/60000),40,120);const phone=phone_(p.phone);portalLimit_('p:'+tokenHash_(phone),8,3600);}
function portalReferrer_(code){if(!code)return null;if(typeof code!=='string'||!/^[A-Z0-9]{6,10}$/.test(code))return null;const r=portalRows_('Referrers').find(x=>x.code===code&&x.status==='ACTIVE');return r||null;}

function portalEstimate_(p,d){
  if(p.kind==='COMPONENTS'){
    if(!Array.isArray(p.items)||!p.items.length||p.items.length>40)fail_('INVALID_INPUT');
    const cat=new Map(d.catalog.map(r=>[r[0],r])),seen=new Set();
    const lines=p.items.map(i=>{const x=cat.get(i&&i.sku);if(!x||seen.has(i.sku)||['HC-LAB-RES','HC-LAB-INS','HC-TAX'].includes(i.sku)||!Number.isInteger(i.qty)||i.qty<1||i.qty>500)fail_('INVALID_INPUT');seen.add(i.sku);const unit=cents_(x[7]);return {sku:i.sku,item:x[1],qty:i.qty,unitPesewas:unit,amountPesewas:unit*i.qty};});
    return {lines,total:lines.reduce((s,l)=>s+l.amountPesewas,0),packageId:''};
  }
  if(p.kind==='ENGINEERED'){
    // v2 engineered package: no approved price yet, so no estimate is recorded; staff quote after engineering review.
    if(typeof p.packageId!=='string'||!/^HC-\d{3,5}-\d{1,2}H-(B|BS)$/.test(p.packageId))fail_('INVALID_INPUT');
    return {lines:[],total:0,packageId:p.packageId};
  }
  if(typeof p.packageId!=='string'||p.packageId.length>40)fail_('INVALID_INPUT');
  const q=calculate_(p.packageId,p.customerType,d);
  return {lines:q.lines.map(l=>({sku:l.sku,item:l.item,qty:l.quantity,unitPesewas:l.unitPricePesewas,amountPesewas:l.amountPesewas})),total:q.total,packageId:q.packageId};
}

function portalOrder_(p){
  if(!['COMPONENTS','PACKAGE','REDESIGN','ENGINEERED'].includes(p.kind)||!['residential','institutional'].includes(p.customerType)||p.consent!==true)fail_('INVALID_INPUT');
  if(p.website)fail_('INVALID_INPUT');const c=portalContact_(p),feas=['PASS','WARN','FAIL','UNREVIEWED','CONDITIONAL','UNVERIFIED','ENGINEERING_REVIEW_REQUIRED',''].includes(p.feasibility||'')?(p.feasibility||''):'';
  if(p.kind==='PACKAGE'&&feas==='FAIL')fail_('CONFLICT');
  const est=portalEstimate_(p,pricingData_());
  if(p.kind==='COMPONENTS'&&portalOutOfStock_(est.lines).length)fail_('CONFLICT'); // an item sold out since the page loaded
  portalWrite_(p);
  const out=lock_(()=>{
    const ref=portalReferrer_(p.referralCode),code=ref&&String(ref.phone_e164)!==c.phone_e164?ref.code:'';
    const row=portalAdd_('Portal_Requests',Object.assign({request_id:id_(),reference:portalReference_('R'),kind:p.kind,created_at:new Date().toISOString(),customer_type:p.customerType,package_id:est.packageId,items_json:JSON.stringify(est.lines.map(l=>({sku:l.sku,item:l.item,qty:l.qty,unitPesewas:l.unitPesewas,amountPesewas:l.amountPesewas}))),estimate_pesewas:est.total,feasibility_status:feas,referral_code:code,notes:textField_(p.notes||'',1000,false),status:'NEW'},c));
    if(code){const pct=portalCommissionPct_();portalAdd_('Referral_Commissions',{commission_id:id_(),referral_code:code,request_id:row.request_id,request_reference:row.reference,created_at:row.created_at,basis_pesewas:est.total,commission_pct:pct,commission_pesewas:Math.round(est.total*pct/100),status:'PENDING'});}
    return {reference:row.reference,estimatePesewas:est.total,lines:est.lines,status:'NEW'};
  });
  if(p.kind==='COMPONENTS')Object.assign(out,portalPayNow_(out,c));
  return out;
}

// SKUs that approved supplier stock says are sold out. Unknown stock never blocks an order.
function portalOutOfStock_(lines){let st={};try{st=typeof supPublicStock_==='function'?supPublicStock_():{};}catch(e){st={};}return lines.filter(l=>st[l.sku]&&st[l.sku].status==='OUT_OF_STOCK').map(l=>l.sku);}
// Order lines for the customer's payment page (Payments.gs payView_). Only item, quantity and amount leave the server.
function portalOrderItems_(reference){
  if(!reference)return [];const r=portalRows_('Portal_Requests').find(x=>x.reference===reference);if(!r)return [];
  let items=[];try{items=JSON.parse(r.items_json||'[]');}catch(e){return [];}
  return Array.isArray(items)?items.slice(0,40).map(i=>({sku:String(i.sku||''),item:String(i.item||''),qty:Number(i.qty)||0,amountPesewas:Number.isFinite(Number(i.amountPesewas))?Number(i.amountPesewas):null})).filter(i=>i.qty>0):[];
}

// Pay now: a component order gets an invoice for its estimate and a secure pay link straight away, so the
// customer can go to Paystack from the confirmation screen. Packages still need an engineered quotation first.
// Owner can switch this off with Script Property PORTAL_PAY_NOW = OFF. Best effort: the order is already saved.
function portalPayNow_(order,c){
  if(String(prop_('PORTAL_PAY_NOW')||'ON').toUpperCase()==='OFF'||typeof payInvoiceCreate_!=='function'||typeof payLinkIssue_!=='function')return {};
  try{
    const who={user_id:'PORTAL'},inv=payInvoiceCreate_({totalPesewas:order.estimatePesewas,customer:{name:c.name,phone:c.phone_e164,email:c.email},sourceType:'PORTAL_REQUEST',sourceRef:order.reference,description:'SolarMallGH component order '+order.reference},who);
    const link=payLinkIssue_({invoiceId:inv.invoice_id},who);
    return {pay:{token:link.token,invoiceNo:link.invoiceNo,amountPesewas:order.estimatePesewas,email:c.email}};
  }catch(e){console.log('pay now '+order.reference+': '+e.message);return {};}
}

function portalTicket_(p){
  if(!PORTAL_TICKET_CATEGORIES.includes(p.category)||!['NORMAL','URGENT','EMERGENCY'].includes(p.priority||'NORMAL')||!['HOVER','OTHER','UNKNOWN'].includes(p.installedBy||'UNKNOWN'))fail_('INVALID_INPUT');
  const c=portalContact_(p),desc=textField_(p.description,2000);portalWrite_(p);
  const out=lock_(()=>{const row=portalAdd_('Portal_Tickets',Object.assign({ticket_id:id_(),reference:portalReference_('T'),created_at:new Date().toISOString(),gps:textField_(p.gps||'',30,false),category:p.category,priority:p.priority||'NORMAL',installed_by:p.installedBy||'UNKNOWN',system_summary:textField_(p.systemSummary||'',300,false),description:desc,status:'OPEN'},c));return {reference:row.reference,status:row.status};});
  // Phase 3: acknowledge the customer (email if given; WhatsApp message queued for staff) and alert staff. Best effort.
  if(typeof woTicketReceived_==='function')woTicketReceived_(out.reference);
  return out;
}

function portalSystem_(p){
  if(!['HOVER','OTHER','UNKNOWN'].includes(p.installedBy||'UNKNOWN'))fail_('INVALID_INPUT');
  const year=p.installYear===undefined||p.installYear===''?'':Number(p.installYear);if(year!==''&&(!Number.isInteger(year)||year<2000||year>new Date().getFullYear()))fail_('INVALID_INPUT');
  const c=portalContact_(p),t=(k,n)=>textField_(p[k]||'',n,false);
  if(!t('inverter',200)&&!t('battery',200)&&!t('panels',200))fail_('INVALID_INPUT');portalWrite_(p);
  return lock_(()=>{const row=portalAdd_('Portal_Systems',Object.assign({system_id:id_(),reference:portalReference_('S'),created_at:new Date().toISOString(),gps:t('gps',30),installed_by:p.installedBy||'UNKNOWN',install_year:year,inverter:t('inverter',200),battery:t('battery',200),panels:t('panels',200),other_equipment:t('otherEquipment',500),notes:t('notes',1000),status:'NEW'},c));return {reference:row.reference,status:row.status};});
}

function portalReferralJoin_(p){
  if(p.consent!==true)fail_('INVALID_INPUT');const c=portalContact_(p);portalWrite_(p);
  return lock_(()=>{const existing=portalRows_('Referrers').find(r=>String(r.phone_e164)===c.phone_e164);if(existing)return {code:existing.code,commissionPct:portalCommissionPct_(),existing:true};
    const used=new Set(portalRows_('Referrers').map(r=>r.code)),a='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';let code='';do{code='HC';for(let i=0;i<6;i++)code+=a.charAt(Math.floor(Math.random()*a.length));}while(used.has(code));
    portalAdd_('Referrers',{referrer_id:id_(),code,created_at:new Date().toISOString(),name:c.name,phone_e164:c.phone_e164,email:c.email,status:'ACTIVE'});return {code,commissionPct:portalCommissionPct_(),existing:false};});
}

function portalReferralStatus_(p){
  portalLimit_('rs:'+Math.floor(Date.now()/60000),60,120);const phone=phone_(p.phone);
  const r=portalReferrer_(p.code);if(!r||String(r.phone_e164)!==phone)fail_('NOT_FOUND');
  const sum=s=>portalRows_('Referral_Commissions').filter(x=>x.referral_code===r.code&&x.status===s).reduce((a,x)=>a+Number(x.commission_pesewas||0),0);
  return {code:r.code,referrals:portalRows_('Referral_Commissions').filter(x=>x.referral_code===r.code&&x.status!=='VOID').length,pendingPesewas:sum('PENDING'),approvedPesewas:sum('APPROVED'),paidPesewas:sum('PAID'),commissionPct:portalCommissionPct_()};
}

// Customer photo for a ticket they just created: needs the ticket reference and the same phone,
// within 24 hours, at most PORTAL_PHOTO_LIMIT photos, JPEG/PNG only, ≤2 MB. Stored in the private Drive root.
function portalImage_(base64){if(typeof base64!=='string'||base64.length>2800000||!/^[A-Za-z0-9+/]+={0,2}$/.test(base64))fail_('INVALID_INPUT');const bytes=Utilities.base64Decode(base64);if(bytes.length<4||bytes.length>2097152)fail_('INVALID_INPUT');const b=bytes.map(x=>x&255);const jpeg=b[0]===255&&b[1]===216&&b[2]===255;const png=[137,80,78,71,13,10,26,10].every((v,i)=>b[i]===v);if(!jpeg&&!png)fail_('INVALID_INPUT');return {bytes,mime:jpeg?'image/jpeg':'image/png',ext:jpeg?'.jpg':'.png'};}
function portalTicketPhoto_(p){
  if(typeof p.reference!=='string'||!/^HC-T-\d{6}-[A-Z2-9]{5}$/.test(p.reference))fail_('INVALID_INPUT');const phone=phone_(p.phone);
  portalLimit_('ph:'+Math.floor(Date.now()/60000),30,120);
  const t=portalRows_('Portal_Tickets').find(x=>x.reference===p.reference);
  if(!t||String(t.phone_e164)!==phone||!(Date.parse(t.created_at)>Date.now()-86400000))fail_('NOT_FOUND');
  const img=portalImage_(p.base64);
  return lock_(()=>{const existing=portalRows_('Portal_Ticket_Photos').filter(x=>x.ticket_id===t.ticket_id);if(existing.length>=PORTAL_PHOTO_LIMIT)fail_('CONFLICT');
    const checksum=Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,img.bytes)),dup=existing.find(x=>x.checksum===checksum);if(dup)return {photoId:dup.photo_id,count:existing.length};
    const root=DriveApp.getFolderById(prop_('DRIVE_ROOT_ID'));if(root.getSharingAccess()!==DriveApp.Access.PRIVATE)fail_('FORBIDDEN');
    const folder=folderChild_(folderChild_(folderChild_(root,'Portal'),'Tickets'),t.reference),id=id_(),file=folder.createFile(Utilities.newBlob(img.bytes,img.mime,id+img.ext));
    portalAdd_('Portal_Ticket_Photos',{photo_id:id,ticket_id:t.ticket_id,reference:t.reference,drive_file_id:file.getId(),mime_type:img.mime,checksum,uploaded_at:new Date().toISOString()});
    return {photoId:id,count:existing.length+1};});
}

function portalRoute_(op,p){
  switch(op){
    case 'portal.config':return {version:PORTAL_VERSION,whatsapp:config_().phone,commissionPct:portalCommissionPct_(),currency:'GHS'};
    case 'portal.prices':portalLimit_('pp:'+Math.floor(Date.now()/60000),600,120);return ppPublic_();
    case 'portal.recommend':portalLimit_('r:'+Math.floor(Date.now()/60000),300,120);return portalRecommend_(p);
    case 'portal.quote':portalLimit_('q:'+Math.floor(Date.now()/60000),300,120);return previewPricing_(p.packageId,p.customerType);
    case 'portal.order':return portalOrder_(p);
    case 'portal.ticket':return portalTicket_(p);
    case 'portal.registerSystem':return portalSystem_(p);
    case 'portal.referral.join':return portalReferralJoin_(p);
    case 'portal.referral.status':return portalReferralStatus_(p);
    case 'portal.ticketPhoto':return portalTicketPhoto_(p);
    case 'portal.ticketStatus':return woTicketStatus_(p);
    default:fail_('NOT_FOUND');
  }
}

// Called from doPost for {channel:'customer', operation, payload}. Returns a response object.
function portalHandle_(raw){
  try{
    if(!raw||typeof raw.operation!=='string'||raw.operation.length>40)fail_('INVALID_INPUT');
    const p=raw.payload||{};if(typeof p!=='object'||Array.isArray(p)||JSON.stringify(p).length>(raw.operation==='portal.ticketPhoto'?2900000:20000))fail_('INVALID_INPUT');
    return {success:true,data:portalRoute_(raw.operation,p)};
  }catch(e){const code=String(e.message);return {success:false,error:{code:['INVALID_INPUT','NOT_FOUND','CONFLICT','RETRYABLE','INVALID_PRICE'].includes(code)?code:'INTERNAL'}};}
}

// Staff console (nativeCall → route_). Owner/supervisor only.
function portalAdminRoute_(r){
  const p=r.payload||{};
  switch(r.operation){
    case 'portal.adminList':{requireRole_(r.identity,['OWNER','SUPERVISOR']);if(!PORTAL_SCHEMA[p.table])fail_('INVALID_INPUT');const rows=portalRows_(p.table);return rows.slice(-200).reverse();}
    case 'portal.setCommission':{const u=requireRole_(r.identity,['OWNER']);const v=Number(p.pct);if(!Number.isFinite(v)||v<0||v>20)fail_('INVALID_INPUT');PropertiesService.getScriptProperties().setProperty('REFERRAL_COMMISSION_PCT',String(v));audit_(u.user_id,'REFERRAL_COMMISSION_SET',String(v));return {commissionPct:v};}
    case 'portal.updateStatus':{const u=requireRole_(r.identity,['OWNER','SUPERVISOR']);const keys={Portal_Requests:'request_id',Portal_Tickets:'ticket_id',Portal_Systems:'system_id',Referral_Commissions:'commission_id'}[p.table];if(!keys||!PORTAL_STATUSES[p.table].includes(p.status)||typeof p.id!=='string')fail_('INVALID_INPUT');if(p.table==='Referral_Commissions'&&u.role!=='OWNER')fail_('FORBIDDEN');return lock_(()=>{const ch={status:p.status};if(p.table==='Portal_Requests'){ch.handled_by=u.user_id;ch.handled_at=new Date().toISOString();}if(p.table==='Portal_Tickets'&&['RESOLVED','CLOSED'].includes(p.status))ch.resolved_at=new Date().toISOString();if(p.table==='Referral_Commissions'){ch.approved_by=u.user_id;if(p.status==='PAID')ch.paid_at=new Date().toISOString();}portalPatch_(p.table,keys,p.id,ch);audit_(u.user_id,'PORTAL_STATUS_'+p.status,p.id);return {id:p.id,status:p.status};});}
    case 'portal.summary':{requireRole_(r.identity,['OWNER','SUPERVISOR']);const count=(t,st)=>portalRows_(t).filter(x=>st.includes(x.status)).length;const com=portalRows_('Referral_Commissions');return {newRequests:count('Portal_Requests',['NEW']),openTickets:count('Portal_Tickets',['OPEN','ASSIGNED']),emergencyTickets:portalRows_('Portal_Tickets').filter(x=>x.priority==='EMERGENCY'&&['OPEN','ASSIGNED'].includes(x.status)).length,newSystems:count('Portal_Systems',['NEW']),referrers:portalRows_('Referrers').length,pendingCommissionPesewas:com.filter(x=>x.status==='PENDING').reduce((a,x)=>a+Number(x.commission_pesewas||0),0),approvedCommissionPesewas:com.filter(x=>x.status==='APPROVED').reduce((a,x)=>a+Number(x.commission_pesewas||0),0),commissionPct:portalCommissionPct_()};}
    case 'portal.adjustCommission':{const u=requireRole_(r.identity,['OWNER']);const basis=Number(p.basisPesewas);if(typeof p.id!=='string'||!Number.isSafeInteger(basis)||basis<0||basis>1e12)fail_('INVALID_INPUT');return lock_(()=>{const c=portalRows_('Referral_Commissions').find(x=>x.commission_id===p.id);if(!c)fail_('NOT_FOUND');if(['PAID','VOID'].includes(c.status))fail_('CONFLICT');const amount=Math.round(basis*Number(c.commission_pct)/100);portalPatch_('Referral_Commissions','commission_id',p.id,{basis_pesewas:basis,commission_pesewas:amount});audit_(u.user_id,'REFERRAL_COMMISSION_ADJUSTED',p.id);return {id:p.id,basisPesewas:basis,commissionPesewas:amount};});}
    case 'portal.ticketPhotos':{requireRole_(r.identity,['OWNER','SUPERVISOR']);if(typeof p.ticketId!=='string')fail_('INVALID_INPUT');return portalRows_('Portal_Ticket_Photos').filter(x=>x.ticket_id===p.ticketId).slice(0,PORTAL_PHOTO_LIMIT).map(x=>({photoId:x.photo_id,mimeType:x.mime_type,uploadedAt:x.uploaded_at,base64:Utilities.base64Encode(DriveApp.getFileById(x.drive_file_id).getBlob().getBytes())}));}
    default:fail_('NOT_IMPLEMENTED');
  }
}
