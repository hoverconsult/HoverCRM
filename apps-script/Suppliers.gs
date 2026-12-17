// Supplier (vendor) price and stock portal.
//
// What it does:
// - Each supplier gets a secure, revocable link to a page on the Solar Mall site (supplier.html#<token>).
//   There they list components, price, stock, lead time, warranty, replenishment date and attach a quotation.
// - Everything a supplier sends lands in Supplier_Submissions as PENDING. Staff approve or reject in the
//   staff console. Only approved values become the supplier's current price (Supplier_Prices, append-only
//   history) and stock (Supplier_Stock, append-only history).
// - A time-driven trigger (supConfirmationJob, off until the owner switches it on) emails each active supplier
//   a "confirm or update your prices and stock" request and gives staff WhatsApp links for suppliers without email.
//
// Rules this module enforces:
// - A supplier link sees only that supplier's own products and submissions. No other supplier, no Hover selling
//   price, no margin, no customer data is ever returned on the supplier channel.
// - Tokens are 43-char HMACs of the link id; only an 'H'-prefixed hash is stored. Revoking a link or suspending
//   a supplier stops it immediately.
// - Stock is CONFIRMED only when an approved stock record is younger than staleDays. Older = STALE; none = UNVERIFIED.
//   Pending submissions never count as confirmed.
// - Nothing here writes to the customer catalogue or quotations. A supplier price is a procurement cost and is never
//   shown to customers. PackagePrices.gs turns the approved cost into a selling price (cost x (1 + owner markup)).
// - Auto-apply is off for prices and new products by default; the owner can allow narrow rules in settings.
const SUP_VERSION='1.0.0';
const SUP_SCHEMA={
  Suppliers:['company_id','supplier_id','code','name','contact_name','email','phone_e164','whatsapp_e164','location','categories','status','notes','created_at','created_by','last_request_at','last_response_at'],
  Supplier_Links:['company_id','link_id','supplier_id','token_hash','created_at','created_by','expires_at','revoked_at','revoked_by','last_used_at'],
  Supplier_Products:['company_id','product_id','supplier_id','supplier_sku','hover_sku','name','brand','model','category','unit','specs','warranty_months','status','created_at','created_from','updated_at','mapped_by'],
  Supplier_Submissions:['company_id','submission_id','reference','batch_id','supplier_id','product_id','kind','source','supplier_sku','hover_sku_suggested','name','brand','model','category','unit','specs','price_pesewas','currency','moq','price_valid_until','stock_qty','stock_status','lead_days','warranty_months','replenish_on','quote_file_id','quote_hash','quote_mime','notes','status','submitted_at','reviewed_by','reviewed_at','review_note','idempotency_key'],
  Supplier_Prices:['company_id','price_id','supplier_id','product_id','hover_sku','price_pesewas','currency','moq','valid_from','valid_until','submission_id','approved_by','approved_at','confirmed_at','superseded_at'],
  Supplier_Stock:['company_id','stock_id','supplier_id','product_id','hover_sku','stock_qty','stock_status','lead_days','replenish_on','confirmed_at','submission_id','approved_by','approved_at'],
  Supplier_Confirmations:['company_id','confirmation_id','run_id','supplier_id','requested_at','channel','status','detail','responded_at'],
  Supplier_Runs:['company_id','run_id','trigger','started_at','finished_at','suppliers','sent','whatsapp_pending','skipped','failed','note']
};
const SUP_CATEGORIES=['INVERTER','BATTERY','PANEL','MOUNTING','CABLE','PROTECTION','CHARGE_CONTROLLER','ACCESSORY','OTHER'];
const SUP_STOCK=['IN_STOCK','LOW_STOCK','OUT_OF_STOCK','ON_ORDER'];
const SUP_KINDS=['NEW_PRODUCT','UPDATE','CONFIRM','DISCONTINUE'];
const SUP_SUB_STATUSES=['PENDING','APPROVED','AUTO_APPLIED','REJECTED','SUPERSEDED'];
const SUP_ADMIN=['OWNER','SUPERVISOR'];
const SUP_FREQ={DAILY:1,EVERY_2_DAYS:2,WEEKLY:7};
const SUP_DEFAULTS={portalUrl:'https://hoverconsult.github.io/hovercrm/supplier.html',linkDays:180,staleDays:7,priceStaleDays:30,quoteMaxBytes:5242880,notifyEmails:'',
  autoApply:{confirmUnchanged:true,stockOnly:false,priceChangePct:0},
  trigger:{enabled:false,frequency:'DAILY',hour:8,autoIssueLinks:true}};

/* ---------- storage (self-creating tabs, same pattern as Payments.gs) ---------- */
function supSheet_(name){const keys=SUP_SCHEMA[name];if(!keys)fail_('INVALID_INPUT');const d=db_();let s=d.getSheetByName(name);if(!s){s=d.insertSheet(name);s.getRange(1,1,1,keys.length).setValues([keys]);s.setFrozenRows(1);}headers_(s,keys);return s;}
function supRows_(name){const keys=SUP_SCHEMA[name];return supSheet_(name).getDataRange().getValues().slice(1).filter(r=>r.some(v=>v!=='')).map(r=>Object.fromEntries(keys.map((k,i)=>[k,r[i]]))).filter(r=>r.company_id===company_());}
function supAdd_(name,row){const keys=SUP_SCHEMA[name];row=Object.assign({company_id:company_()},row);if(Object.keys(row).some(k=>!keys.includes(k)))fail_('INVALID_INPUT');supSheet_(name).appendRow(keys.map(k=>safeCell_(row[k]===undefined?'':row[k])));return row;}
function supPatch_(name,key,id,changes){const keys=SUP_SCHEMA[name],s=supSheet_(name),rows=s.getDataRange().getValues(),hits=[];for(let i=1;i<rows.length;i++)if(rows[i][0]===company_()&&rows[i][keys.indexOf(key)]===id)hits.push(i);if(hits.length!==1)fail_('NOT_FOUND');for(const k of Object.keys(changes))if(!keys.includes(k)||k===key||k==='company_id')fail_('INVALID_INPUT');for(const k of Object.keys(changes))s.getRange(hits[0]+1,keys.indexOf(k)+1).setValue(safeCell_(changes[k]));}
function supOne_(name,key,id){const a=supRows_(name).filter(r=>r[key]===id);if(a.length!==1)fail_('NOT_FOUND');return a[0];}
function supNow_(){return new Date().toISOString();}
function supInt_(v,min,max){const n=Number(v);if(!Number.isSafeInteger(n)||n<min||n>max)fail_('INVALID_INPUT');return n;}
function supOptInt_(v,min,max){return v===undefined||v===null||v===''?'':supInt_(v,min,max);}
function supDate_(v,allowPast){if(v===undefined||v===null||v==='')return '';if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||isNaN(Date.parse(v)))fail_('INVALID_INPUT');if(!allowPast&&Date.parse(v)<Date.now()-2*86400000)fail_('INVALID_INPUT');return v;}
function supAudit_(actor,action,entity,before,after){
  try{const keys=SCHEMA.Audit_Log,row={company_id:company_(),audit_id:id_(),actor_id:actor,action,entity_type:'SUPPLIER',entity_id:entity,before_json:before===undefined?'':JSON.stringify(before),after_json:after===undefined?'':JSON.stringify(after),occurred_at:supNow_()};append_('Audit_Log',Object.fromEntries(Object.entries(row).filter(([k])=>keys.includes(k))));}
  catch(e){audit_(actor,action,entity);}
}
function supLimit_(bucket,max,seconds){const c=CacheService.getScriptCache(),k='sup:'+bucket,n=Number(c.get(k)||0);if(n>=max)fail_('RETRYABLE');c.put(k,String(n+1),seconds);}
function supRef_(){const a='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';let s='';for(let i=0;i<6;i++)s+=a.charAt(Math.floor(Math.random()*a.length));return 'HC-V-'+Utilities.formatDate(new Date(),'Africa/Accra','yyMMdd')+'-'+s;}
function supCode_(){const a='ABCDEFGHJKLMNPQRSTUVWXYZ23456789',have=new Set(supRows_('Suppliers').map(s=>s.code));for(;;){let s='SUP-';for(let i=0;i<5;i++)s+=a.charAt(Math.floor(Math.random()*a.length));if(!have.has(s))return s;}}

/* ---------- settings ---------- */
function supSettings_(){let s={};try{s=JSON.parse(prop_('SUPPLIER_SETTINGS')||'{}');}catch(e){s={};}const d=SUP_DEFAULTS;return Object.assign({},d,s,{autoApply:Object.assign({},d.autoApply,s.autoApply||{}),trigger:Object.assign({},d.trigger,s.trigger||{})});}
function supTriggerInstalled_(){try{return ScriptApp.getProjectTriggers().filter(t=>t.getHandlerFunction()==='supConfirmationJob').length;}catch(e){return -1;}}
function supSettingsView_(){const s=supSettings_();return Object.assign({},s,{triggerInstalled:supTriggerInstalled_(),version:SUP_VERSION});}
function supSettingsSave_(p,u){
  const cur=supSettings_(),next=JSON.parse(JSON.stringify(cur));
  if(p.portalUrl!==undefined){const v=textField_(p.portalUrl,300);if(!/^https:\/\/[^\s"'<>#]+$/.test(v))fail_('INVALID_INPUT');next.portalUrl=v;}
  if(p.linkDays!==undefined)next.linkDays=supInt_(p.linkDays,1,730);
  if(p.staleDays!==undefined)next.staleDays=supInt_(p.staleDays,1,90);
  if(p.priceStaleDays!==undefined)next.priceStaleDays=supInt_(p.priceStaleDays,1,365);
  if(p.quoteMaxBytes!==undefined)next.quoteMaxBytes=supInt_(p.quoteMaxBytes,1048576,10485760);
  if(p.notifyEmails!==undefined){const list=textField_(p.notifyEmails,1000,false).split(/[,;\s]+/).filter(Boolean);if(list.length>10||list.some(e=>!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)))fail_('INVALID_INPUT');next.notifyEmails=list.join(',');}
  const a=p.autoApply||{};
  if(a.confirmUnchanged!==undefined){if(typeof a.confirmUnchanged!=='boolean')fail_('INVALID_INPUT');next.autoApply.confirmUnchanged=a.confirmUnchanged;}
  if(a.stockOnly!==undefined){if(typeof a.stockOnly!=='boolean')fail_('INVALID_INPUT');next.autoApply.stockOnly=a.stockOnly;}
  if(a.priceChangePct!==undefined)next.autoApply.priceChangePct=supInt_(a.priceChangePct,0,20);
  const t=p.trigger||{};
  if(t.enabled!==undefined){if(typeof t.enabled!=='boolean')fail_('INVALID_INPUT');next.trigger.enabled=t.enabled;}
  if(t.frequency!==undefined){if(!SUP_FREQ[t.frequency])fail_('INVALID_INPUT');next.trigger.frequency=t.frequency;}
  if(t.hour!==undefined)next.trigger.hour=supInt_(t.hour,0,23);
  if(t.autoIssueLinks!==undefined){if(typeof t.autoIssueLinks!=='boolean')fail_('INVALID_INPUT');next.trigger.autoIssueLinks=t.autoIssueLinks;}
  PropertiesService.getScriptProperties().setProperty('SUPPLIER_SETTINGS',JSON.stringify(next));
  supApplyTrigger_(next.trigger);
  supAudit_(u.user_id,'SUPPLIER_SETTINGS_CHANGED','settings',cur,next);
  return supSettingsView_();
}
// Replaces any existing schedule with exactly one trigger matching the settings (or none when disabled).
function supApplyTrigger_(t){
  for(const x of ScriptApp.getProjectTriggers())if(x.getHandlerFunction()==='supConfirmationJob')ScriptApp.deleteTrigger(x);
  if(!t.enabled)return 0;
  const b=ScriptApp.newTrigger('supConfirmationJob').timeBased();
  if(t.frequency==='WEEKLY')b.onWeekDay(ScriptApp.WeekDay.MONDAY).atHour(t.hour).create();else b.everyDays(SUP_FREQ[t.frequency]).atHour(t.hour).create();
  return 1;
}

/* ---------- links ---------- */
// The token is derived from the link id, so the confirmation job can e-mail a supplier their current link
// without the raw token ever being stored. Rotating (new link id) or revoking ends the old link.
function supTokenFor_(linkId){return hmac_('SUPLINK:'+linkId,prop_('TOKEN_SIGNING_SECRET'));}
function supLinkHash_(t){return 'H'+tokenHash_(t);}
function supLinkUrl_(token){return supSettings_().portalUrl.replace(/#.*$/,'')+'#'+token;}
function supActiveLink_(supplierId,links){return (links||supRows_('Supplier_Links')).filter(l=>l.supplier_id===supplierId&&!l.revoked_at&&Date.parse(l.expires_at)>Date.now()).sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at)))[0]||null;}
// Must be called inside lock_.
function supIssueLinkLocked_(sup,actorId,days){
  const now=supNow_();for(const l of supRows_('Supplier_Links').filter(l=>l.supplier_id===sup.supplier_id&&!l.revoked_at))supPatch_('Supplier_Links','link_id',l.link_id,{revoked_at:now,revoked_by:actorId});
  const id=id_(),token=supTokenFor_(id),exp=new Date(Date.now()+days*86400000).toISOString();
  supAdd_('Supplier_Links',{link_id:id,supplier_id:sup.supplier_id,token_hash:supLinkHash_(token),created_at:now,created_by:actorId,expires_at:exp});
  supAudit_(actorId,'SUPPLIER_LINK_ISSUED',sup.supplier_id,undefined,{link_id:id,expires_at:exp});
  return {linkId:id,token,url:supLinkUrl_(token),expiresAt:exp};
}
function supWaText_(sup,url){return 'Hello '+(sup.contact_name||sup.name)+', this is Hover Consult. Please confirm or update your component prices and stock on your private supplier page: '+url+' (do not share this link).';}
function supLinkIssue_(p,u){
  const sup=supOne_('Suppliers','supplier_id',p.supplierId);if(sup.status!=='ACTIVE')fail_('CONFLICT');
  const s=supSettings_(),days=p.days===undefined?s.linkDays:supInt_(p.days,1,730);
  return lock_(()=>{const l=supIssueLinkLocked_(sup,u.user_id,days),wa=sup.whatsapp_e164||sup.phone_e164;return Object.assign(l,{supplierName:sup.name,whatsappUrl:wa?'https://wa.me/'+wa+'?text='+encodeURIComponent(supWaText_(sup,l.url)):''});});
}
function supLinkRevoke_(p,u){return lock_(()=>{const l=supOne_('Supplier_Links','link_id',p.linkId);if(!l.revoked_at){supPatch_('Supplier_Links','link_id',l.link_id,{revoked_at:supNow_(),revoked_by:u.user_id});supAudit_(u.user_id,'SUPPLIER_LINK_REVOKED',l.supplier_id,undefined,{link_id:l.link_id});}return {linkId:l.link_id,revoked:true};});}

/* ---------- suppliers (staff) ---------- */
function supContact_(p,partial){
  const out={};
  if(!partial||p.name!==undefined)out.name=textField_(p.name,150);
  if(!partial||p.contactName!==undefined)out.contact_name=textField_(p.contactName||'',150,false);
  if(!partial||p.email!==undefined){const e=textField_(p.email||'',254,false).toLowerCase();if(e&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))fail_('INVALID_INPUT');out.email=e;}
  if(!partial||p.phone!==undefined)out.phone_e164=p.phone?phone_(p.phone):'';
  if(!partial||p.whatsapp!==undefined)out.whatsapp_e164=p.whatsapp?phone_(p.whatsapp):'';
  if(!partial||p.location!==undefined)out.location=textField_(p.location||'',200,false);
  if(!partial||p.categories!==undefined){const c=Array.isArray(p.categories)?p.categories:[];if(c.length>SUP_CATEGORIES.length||c.some(x=>!SUP_CATEGORIES.includes(x)))fail_('INVALID_INPUT');out.categories=c.join(',');}
  if(!partial||p.notes!==undefined)out.notes=textField_(p.notes||'',500,false);
  return out;
}
function supSupplierCreate_(p,u){
  const c=supContact_(p,false);if(!c.email&&!c.phone_e164&&!c.whatsapp_e164)fail_('INVALID_INPUT'); // need a way to reach them
  return lock_(()=>{if(supRows_('Suppliers').some(s=>String(s.name).trim().toLowerCase()===c.name.toLowerCase()))fail_('CONFLICT');
    const row=supAdd_('Suppliers',Object.assign({supplier_id:id_(),code:supCode_(),status:'ACTIVE',created_at:supNow_(),created_by:u.user_id},c));
    supAudit_(u.user_id,'SUPPLIER_CREATED',row.supplier_id,undefined,{name:row.name,code:row.code});return supSupplierView_(row);});
}
function supSupplierUpdate_(p,u){return lock_(()=>{const s=supOne_('Suppliers','supplier_id',p.supplierId),c=supContact_(p,true);if(c.name&&supRows_('Suppliers').some(x=>x.supplier_id!==s.supplier_id&&String(x.name).trim().toLowerCase()===c.name.toLowerCase()))fail_('CONFLICT');if(Object.keys(c).length)supPatch_('Suppliers','supplier_id',s.supplier_id,c);supAudit_(u.user_id,'SUPPLIER_UPDATED',s.supplier_id,undefined,c);return supSupplierView_(supOne_('Suppliers','supplier_id',s.supplier_id));});}
function supSupplierStatus_(p,u){if(!['ACTIVE','SUSPENDED'].includes(p.status))fail_('INVALID_INPUT');return lock_(()=>{const s=supOne_('Suppliers','supplier_id',p.supplierId);supPatch_('Suppliers','supplier_id',s.supplier_id,{status:p.status});
  if(p.status==='SUSPENDED')for(const l of supRows_('Supplier_Links').filter(l=>l.supplier_id===s.supplier_id&&!l.revoked_at))supPatch_('Supplier_Links','link_id',l.link_id,{revoked_at:supNow_(),revoked_by:u.user_id});
  supAudit_(u.user_id,'SUPPLIER_'+p.status,s.supplier_id,{status:s.status},{status:p.status});return {supplierId:s.supplier_id,status:p.status};});}
function supSupplierView_(s,links,subs){const l=links?supActiveLink_(s.supplier_id,links):null;return {supplierId:s.supplier_id,code:s.code,name:s.name,contactName:s.contact_name,email:s.email,phone:String(s.phone_e164||''),whatsapp:String(s.whatsapp_e164||''),location:s.location,categories:String(s.categories||'').split(',').filter(Boolean),status:s.status,notes:s.notes,createdAt:s.created_at,lastRequestAt:s.last_request_at,lastResponseAt:s.last_response_at,
  activeLink:l?{linkId:l.link_id,createdAt:l.created_at,expiresAt:l.expires_at,lastUsedAt:l.last_used_at}:null,pending:subs?subs.filter(x=>x.supplier_id===s.supplier_id&&x.status==='PENDING').length:undefined};}

/* ---------- current state (approved values only) ---------- */
function supAgeDays_(iso){const t=Date.parse(iso);return isNaN(t)?Infinity:(Date.now()-t)/86400000;}
function supCurrentPrice_(productId,prices){return (prices||supRows_('Supplier_Prices')).filter(r=>r.product_id===productId&&!r.superseded_at).sort((a,b)=>String(b.approved_at).localeCompare(String(a.approved_at)))[0]||null;}
function supCurrentStock_(productId,stock){return (stock||supRows_('Supplier_Stock')).filter(r=>r.product_id===productId).sort((a,b)=>String(b.confirmed_at).localeCompare(String(a.confirmed_at)))[0]||null;}
function supPriceState_(pr,s){if(!pr)return 'NONE';if(pr.valid_until&&Date.parse(pr.valid_until)+86400000<Date.now())return 'EXPIRED';return supAgeDays_(pr.confirmed_at||pr.approved_at)>s.priceStaleDays?'STALE':'CURRENT';}
// The only place "confirmed" stock is decided: an APPROVED record younger than staleDays.
function supStockState_(st,s){if(!st)return 'UNVERIFIED';return supAgeDays_(st.confirmed_at)>s.staleDays?'STALE':'CONFIRMED';}
function supProductState_(prod,prices,stock,s){
  const pr=supCurrentPrice_(prod.product_id,prices),st=supCurrentStock_(prod.product_id,stock),priceState=supPriceState_(pr,s),stockState=supStockState_(st,s);
  return {productId:prod.product_id,supplierSku:prod.supplier_sku,hoverSku:prod.hover_sku,name:prod.name,brand:prod.brand,model:prod.model,category:prod.category,unit:prod.unit,specs:prod.specs,warrantyMonths:prod.warranty_months===''?'':Number(prod.warranty_months),status:prod.status,
    pricePesewas:pr?Number(pr.price_pesewas):null,moq:pr&&pr.moq!==''?Number(pr.moq):'',priceValidUntil:pr?pr.valid_until:'',priceApprovedAt:pr?pr.approved_at:'',priceConfirmedAt:pr?(pr.confirmed_at||pr.approved_at):'',priceState,
    stockQty:st&&st.stock_qty!==''?Number(st.stock_qty):null,stockStatus:st?st.stock_status:'',leadDays:st&&st.lead_days!==''?Number(st.lead_days):'',replenishOn:st?st.replenish_on:'',stockConfirmedAt:st?st.confirmed_at:'',stockState,
    available:stockState==='CONFIRMED'&&['IN_STOCK','LOW_STOCK'].includes(st.stock_status)&&!(st.stock_qty===0)&&prod.status==='ACTIVE'};
}

// Customer-facing stock per Hover SKU (Solar Mall badges). Uses approved, fresh (CONFIRMED) supplier stock only and
// never exposes quantities, costs or supplier names. Any supplier able to supply wins: IN_STOCK > LOW_STOCK > ON_ORDER;
// OUT_OF_STOCK only when every confirmed supplier of that SKU says out (or 0 units). SKUs without confirmed stock are left out.
function supPublicStock_(){
  const s=supSettings_(),stock=supRows_('Supplier_Stock'),active=new Set(supRows_('Suppliers').filter(x=>x.status==='ACTIVE').map(x=>x.supplier_id)),by={};
  for(const prod of supRows_('Supplier_Products')){
    if(prod.status!=='ACTIVE'||!prod.hover_sku||prod.hover_sku==='UNMAPPED'||!active.has(prod.supplier_id))continue;
    const st=supCurrentStock_(prod.product_id,stock);if(supStockState_(st,s)!=='CONFIRMED'||!SUP_STOCK.includes(st.stock_status))continue;
    const zero=st.stock_qty!==''&&st.stock_qty!==null&&Number(st.stock_qty)===0;
    (by[prod.hover_sku]=by[prod.hover_sku]||[]).push({status:zero&&st.stock_status!=='ON_ORDER'?'OUT_OF_STOCK':st.stock_status,lead:st.lead_days===''||st.lead_days===null?null:Number(st.lead_days)});
  }
  const out={};
  for(const sku of Object.keys(by)){
    const list=by[sku],has=k=>list.some(x=>x.status===k);
    if(has('IN_STOCK'))out[sku]={status:'IN_STOCK'};
    else if(has('LOW_STOCK'))out[sku]={status:'LOW_STOCK'};
    else if(has('ON_ORDER')){const l=list.filter(x=>x.status==='ON_ORDER'&&Number.isFinite(x.lead)).map(x=>x.lead);out[sku]=l.length?{status:'ON_ORDER',leadDays:Math.min.apply(null,l)}:{status:'ON_ORDER'};}
    else out[sku]={status:'OUT_OF_STOCK'};
  }
  return out;
}

/* ---------- validation of supplier rows ---------- */
function supItem_(it,products,supplierId){
  if(!it||typeof it!=='object'||Array.isArray(it))fail_('INVALID_INPUT');
  let prod=null,kind;
  if(it.productId){prod=products.find(x=>x.product_id===it.productId&&x.supplier_id===supplierId);if(!prod)fail_('NOT_FOUND');kind=it.discontinue===true?'DISCONTINUE':'UPDATE';}
  else{kind='NEW_PRODUCT';const sku=textField_(it.supplierSku||'',60,false);if(sku&&products.some(x=>x.supplier_id===supplierId&&String(x.supplier_sku).toLowerCase()===sku.toLowerCase()&&x.status==='ACTIVE'))fail_('CONFLICT');}
  const row={kind,product_id:prod?prod.product_id:'',supplier_sku:textField_(it.supplierSku||(prod?String(prod.supplier_sku):''),60,false)};
  if(kind==='NEW_PRODUCT'){
    row.name=textField_(it.name,150);if(!SUP_CATEGORIES.includes(it.category))fail_('INVALID_INPUT');row.category=it.category;row.unit=textField_(it.unit||'Unit',20);
    row.brand=textField_(it.brand||'',80,false);row.model=textField_(it.model||'',80,false);row.specs=textField_(it.specs||'',300,false);
  }
  if(it.hoverSku!==undefined&&it.hoverSku!==''){if(typeof it.hoverSku!=='string'||!/^HC-[A-Z0-9-]{2,30}$/.test(it.hoverSku))fail_('INVALID_INPUT');row.hover_sku_suggested=it.hoverSku;}
  if(kind!=='DISCONTINUE'){
    row.price_pesewas=it.pricePesewas===undefined||it.pricePesewas===null||it.pricePesewas===''?'':supInt_(it.pricePesewas,100,100000000000);
    if(kind==='NEW_PRODUCT'&&row.price_pesewas==='')fail_('INVALID_INPUT');
    row.moq=supOptInt_(it.moq,1,100000);row.price_valid_until=supDate_(it.priceValidUntil,false);
    if(it.stockStatus!==undefined&&it.stockStatus!==''){if(!SUP_STOCK.includes(it.stockStatus))fail_('INVALID_INPUT');row.stock_status=it.stockStatus;}else if(kind==='NEW_PRODUCT')fail_('INVALID_INPUT');else row.stock_status='';
    row.stock_qty=supOptInt_(it.stockQty,0,1000000);if(row.stock_status==='OUT_OF_STOCK'&&row.stock_qty==='')row.stock_qty=0;if(row.stock_status==='OUT_OF_STOCK'&&row.stock_qty!==0)fail_('INVALID_INPUT');
    row.lead_days=supOptInt_(it.leadDays,0,365);row.warranty_months=supOptInt_(it.warrantyMonths,0,360);row.replenish_on=supDate_(it.replenishOn,false);
    if(kind==='UPDATE'&&row.price_pesewas===''&&row.stock_status===''&&row.lead_days===''&&row.warranty_months===''&&row.replenish_on==='')fail_('INVALID_INPUT'); // nothing to update
  }
  row.notes=textField_(it.notes||'',500,false);
  return row;
}
// Quotation file: PDF, JPEG or PNG decided by the bytes, not the name or the browser's claim.
function supQuoteFile_(f,max){
  if(!f||typeof f.base64!=='string'||!/^[A-Za-z0-9+/]+={0,2}$/.test(f.base64)||f.base64.length>Math.ceil(max/3)*4+4)fail_('INVALID_INPUT');
  const bytes=Utilities.base64Decode(f.base64);if(bytes.length<8||bytes.length>max)fail_('INVALID_INPUT');const b=bytes.slice(0,8).map(x=>x&255);
  let mime='',ext='';if(b[0]===255&&b[1]===216&&b[2]===255){mime='image/jpeg';ext='.jpg';}else if([137,80,78,71,13,10,26,10].every((v,i)=>b[i]===v)){mime='image/png';ext='.png';}else if(b[0]===37&&b[1]===80&&b[2]===68&&b[3]===70&&b[4]===45){mime='application/pdf';ext='.pdf';}else fail_('INVALID_INPUT');
  return {bytes,mime,ext,hash:Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,bytes))};
}
function supStoreQuote_(sup,batchId,file){
  const root=DriveApp.getFolderById(prop_('DRIVE_ROOT_ID'));if(root.getSharingAccess()!==DriveApp.Access.PRIVATE)fail_('FORBIDDEN');
  const folder=folderChild_(folderChild_(folderChild_(folderChild_(root,'Procurement'),'Supplier Quotations'),sup.code),Utilities.formatDate(new Date(),'Africa/Accra','yyyy'));
  const f=folder.createFile(Utilities.newBlob(file.bytes,file.mime,batchId+file.ext));f.setSharing(DriveApp.Access.PRIVATE,DriveApp.Permission.NONE);
  if(f.getSharingAccess()!==DriveApp.Access.PRIVATE)fail_('FORBIDDEN');return f.getId();
}

/* ---------- applying approved values (must be called inside lock_) ---------- */
function supApplyLocked_(sub,actorId,status,note){
  const now=supNow_(),s=supSettings_();let prod=sub.product_id?supOne_('Supplier_Products','product_id',sub.product_id):null;
  if(sub.kind==='NEW_PRODUCT'){
    prod={product_id:id_(),supplier_id:sub.supplier_id,supplier_sku:sub.supplier_sku,hover_sku:'',name:sub.name,brand:sub.brand,model:sub.model,category:sub.category,unit:sub.unit,specs:sub.specs,warranty_months:sub.warranty_months,status:'ACTIVE',created_at:now,created_from:sub.submission_id,updated_at:now};
    supAdd_('Supplier_Products',prod);
  }
  if(!prod||prod.supplier_id!==sub.supplier_id)fail_('CONFLICT');
  if(sub.kind==='DISCONTINUE'){supPatch_('Supplier_Products','product_id',prod.product_id,{status:'DISCONTINUED',updated_at:now});}
  else if(sub.kind==='CONFIRM'){
    const pr=supCurrentPrice_(prod.product_id),st=supCurrentStock_(prod.product_id);if(!pr||!st)fail_('CONFLICT');
    supPatch_('Supplier_Prices','price_id',pr.price_id,{confirmed_at:now});
    supAdd_('Supplier_Stock',{stock_id:id_(),supplier_id:prod.supplier_id,product_id:prod.product_id,hover_sku:prod.hover_sku,stock_qty:st.stock_qty,stock_status:st.stock_status,lead_days:st.lead_days,replenish_on:st.replenish_on,confirmed_at:now,submission_id:sub.submission_id,approved_by:actorId,approved_at:now});
  }else{
    const changes={updated_at:now};if(sub.warranty_months!==''&&sub.kind==='UPDATE')changes.warranty_months=sub.warranty_months;
    if(prod.status==='DISCONTINUED')changes.status='ACTIVE';if(sub.kind==='UPDATE')supPatch_('Supplier_Products','product_id',prod.product_id,changes);
    if(sub.price_pesewas!==''){
      for(const old of supRows_('Supplier_Prices').filter(r=>r.product_id===prod.product_id&&!r.superseded_at))supPatch_('Supplier_Prices','price_id',old.price_id,{superseded_at:now});
      supAdd_('Supplier_Prices',{price_id:id_(),supplier_id:prod.supplier_id,product_id:prod.product_id,hover_sku:prod.hover_sku,price_pesewas:Number(sub.price_pesewas),currency:'GHS',moq:sub.moq,valid_from:now.slice(0,10),valid_until:sub.price_valid_until,submission_id:sub.submission_id,approved_by:actorId,approved_at:now,confirmed_at:now});
    }else{const pr=supCurrentPrice_(prod.product_id);if(pr)supPatch_('Supplier_Prices','price_id',pr.price_id,{confirmed_at:now});}
    const st=supCurrentStock_(prod.product_id),pick=(v,k)=>v!==''?v:(st?st[k]:'');
    const status=pick(sub.stock_status,'stock_status');
    if(status)supAdd_('Supplier_Stock',{stock_id:id_(),supplier_id:prod.supplier_id,product_id:prod.product_id,hover_sku:prod.hover_sku,stock_qty:sub.stock_status===''?pick(sub.stock_qty,'stock_qty'):sub.stock_qty,stock_status:status,lead_days:pick(sub.lead_days,'lead_days'),replenish_on:pick(sub.replenish_on,'replenish_on'),confirmed_at:now,submission_id:sub.submission_id,approved_by:actorId,approved_at:now});
  }
  supPatch_('Supplier_Submissions','submission_id',sub.submission_id,{status,product_id:prod.product_id,reviewed_by:actorId,reviewed_at:now,review_note:note||''});
  return prod.product_id;
}
// Auto-apply rules. Anything not matched here waits for a person.
function supAutoRule_(row,prod,s){
  if(row.kind==='NEW_PRODUCT'||row.kind==='DISCONTINUE'||!prod||prod.status!=='ACTIVE')return '';
  const pr=supCurrentPrice_(prod.product_id),st=supCurrentStock_(prod.product_id);
  if(row.kind==='CONFIRM')return s.autoApply.confirmUnchanged&&pr&&st&&supPriceState_(pr,s)!=='EXPIRED'?'Auto: unchanged prices and stock confirmed by supplier':'';
  if(!pr||!st)return '';
  const priceChanged=row.price_pesewas!==''&&Number(row.price_pesewas)!==Number(pr.price_pesewas);
  if(row.moq!==''&&String(row.moq)!==String(pr.moq))return '';
  if(row.price_valid_until!==''&&row.price_valid_until!==pr.valid_until)return '';
  if(row.warranty_months!==''&&String(row.warranty_months)!==String(prod.warranty_months))return '';
  if(priceChanged){const pct=s.autoApply.priceChangePct;if(!pct)return '';const diff=Math.abs(Number(row.price_pesewas)-Number(pr.price_pesewas))/Number(pr.price_pesewas)*100;if(diff>pct)return '';return 'Auto: price change '+diff.toFixed(1)+'% within '+pct+'% rule';}
  return s.autoApply.stockOnly?'Auto: stock/lead-time update with no price change':'';
}

/* ---------- supplier side (public channel, token scoped) ---------- */
function supContext_(token){
  if(typeof token!=='string'||!/^[-_a-zA-Z0-9]{43}$/.test(token))fail_('UNAUTHORIZED');
  const h=supLinkHash_(token),links=supRows_('Supplier_Links').filter(l=>equal_(String(l.token_hash),h));if(links.length!==1)fail_('UNAUTHORIZED');
  const link=links[0];if(link.revoked_at||!(Date.parse(link.expires_at)>Date.now()))fail_('UNAUTHORIZED');
  const sup=supOne_('Suppliers','supplier_id',link.supplier_id);if(sup.status!=='ACTIVE')fail_('UNAUTHORIZED');
  supLimit_('t:'+h.slice(1,17)+':'+Math.floor(Date.now()/3600000),300,3700);return {link,sup,h};
}
function supTouch_(link){const c=CacheService.getScriptCache(),k='sup:used:'+link.link_id;if(c.get(k))return;c.put(k,'1',3600);try{supPatch_('Supplier_Links','link_id',link.link_id,{last_used_at:supNow_()});}catch(e){}}
function supHoverCatalogue_(){try{return pricingData_().catalog.filter(r=>!['HC-LAB-RES','HC-LAB-INS','HC-TAX'].includes(r[0])).map(r=>({sku:String(r[0]),item:String(r[1]),unit:String(r[2])}));}catch(e){return [];}} // names only, never prices
const SUP_STATUS_TEXT={PENDING:'Waiting for Hover Consult review',APPROVED:'Accepted',AUTO_APPLIED:'Accepted (confirmed)',REJECTED:'Not accepted',SUPERSEDED:'Replaced by a newer update'};
function supView_(p){
  const {link,sup}=supContext_(p.token),s=supSettings_(),prices=supRows_('Supplier_Prices'),stock=supRows_('Supplier_Stock');supTouch_(link);
  const products=supRows_('Supplier_Products').filter(x=>x.supplier_id===sup.supplier_id).map(x=>{const v=supProductState_(x,prices,stock,s);delete v.available;return v;});
  const subs=supRows_('Supplier_Submissions').filter(x=>x.supplier_id===sup.supplier_id).sort((a,b)=>String(b.submitted_at).localeCompare(String(a.submitted_at))).slice(0,100)
    .map(x=>({reference:x.reference,kind:x.kind,productId:x.product_id,name:x.name||((products.find(p=>p.productId===x.product_id)||{}).name||''),pricePesewas:x.price_pesewas===''?null:Number(x.price_pesewas),stockStatus:x.stock_status,stockQty:x.stock_qty===''?null:Number(x.stock_qty),status:x.status,statusText:SUP_STATUS_TEXT[x.status],submittedAt:x.submitted_at,note:x.status==='REJECTED'?String(x.review_note||''):'',hasQuote:!!x.quote_file_id}));
  return {supplier:{name:sup.name,code:sup.code,contactName:sup.contact_name},linkExpiresAt:link.expires_at,staleDays:s.staleDays,priceStaleDays:s.priceStaleDays,quoteMaxBytes:s.quoteMaxBytes,
    categories:SUP_CATEGORIES,stockStatuses:SUP_STOCK,hoverCatalogue:supHoverCatalogue_(),products,submissions:subs,
    needsConfirmation:products.some(x=>x.status==='ACTIVE'&&(x.stockState!=='CONFIRMED'||x.priceState!=='CURRENT'))};
}
function supIdem_(v){if(typeof v!=='string'||!/^[A-Za-z0-9-]{16,64}$/.test(v))fail_('INVALID_INPUT');return v;}
// Batch submit (one form or one bulk file). Each row is validated on its own; invalid rows are returned, not saved.
function supSubmitRows_(sup,items,opts){
  const s=supSettings_(),idem=opts.idempotencyKey,products=supRows_('Supplier_Products');
  if(!Array.isArray(items)||!items.length||items.length>300)fail_('INVALID_INPUT');
  const prior=supRows_('Supplier_Submissions').filter(x=>x.idempotency_key&&x.idempotency_key===idem&&x.supplier_id===sup.supplier_id);
  if(prior.length)return {batchReference:prior[0].reference,saved:prior.length,repeated:true,results:[]};
  const results=[],good=[];
  items.forEach((it,i)=>{try{const r=supItem_(it,products,sup.supplier_id);if(good.some(g=>g.product_id&&g.product_id===r.product_id))fail_('CONFLICT');good.push(r);results.push({row:i+1,ok:true});}catch(e){results.push({row:i+1,ok:false,error:String(e.message)});}});
  if(!good.length)return {saved:0,results};
  const file=opts.file?supQuoteFile_(opts.file,s.quoteMaxBytes):null;
  return lock_(()=>{
    if(supRows_('Supplier_Submissions').some(x=>x.idempotency_key===idem&&x.supplier_id===sup.supplier_id))return {saved:0,repeated:true,results:[]};
    const batch=id_(),now=supNow_(),quoteId=file?supStoreQuote_(sup,batch,file):'';let auto=0,pending=0;const refs=[];
    const open=supRows_('Supplier_Submissions').filter(x=>x.supplier_id===sup.supplier_id&&x.status==='PENDING');
    for(const r of good){
      // A newer pending update for the same product replaces the older one, so staff review only the latest.
      if(r.product_id)for(const o of open.filter(o=>o.product_id===r.product_id))supPatch_('Supplier_Submissions','submission_id',o.submission_id,{status:'SUPERSEDED',reviewed_at:now,review_note:'Replaced by a newer update from the supplier'});
      const row=Object.assign({submission_id:id_(),reference:supRef_(),batch_id:batch,supplier_id:sup.supplier_id,source:opts.source,currency:'GHS',quote_file_id:quoteId,quote_hash:file?file.hash:'',quote_mime:file?file.mime:'',status:'PENDING',submitted_at:now,idempotency_key:idem},r);
      supAdd_('Supplier_Submissions',row);refs.push(row.reference);
      const prod=r.product_id?products.find(x=>x.product_id===r.product_id):null,why=opts.source==='PORTAL'?supAutoRule_(r,prod,s):'';
      if(why){supApplyLocked_(row,'SUPPLIER:'+sup.code,'AUTO_APPLIED',why);auto++;}else pending++;
    }
    supPatch_('Suppliers','supplier_id',sup.supplier_id,{last_response_at:now});
    for(const c of supRows_('Supplier_Confirmations').filter(c=>c.supplier_id===sup.supplier_id&&['SENT','WHATSAPP_PENDING'].includes(c.status)&&!c.responded_at))supPatch_('Supplier_Confirmations','confirmation_id',c.confirmation_id,{status:'RESPONDED',responded_at:now});
    supAudit_(opts.actor||('SUPPLIER:'+sup.code),'SUPPLIER_SUBMISSION',sup.supplier_id,undefined,{batch,rows:good.length,auto,pending,source:opts.source});
    if(pending)supNotify_(supStaffEmails_(),'Supplier update to review: '+sup.name,sup.name+' sent '+good.length+' line(s) ('+pending+' waiting for review'+(auto?', '+auto+' confirmed automatically':'')+'). Open Suppliers > Review in the staff console. Nothing is used until you approve it.');
    return {batchReference:refs[0],saved:good.length,autoApplied:auto,pending,results};
  });
}
function supSubmit_(p){const {sup,h}=supContext_(p.token),idem=supIdem_(p.idempotencyKey);supLimit_('s:'+h.slice(1,17)+':'+Math.floor(Date.now()/3600000),20,3700);return supSubmitRows_(sup,p.items,{idempotencyKey:idem,file:p.file,source:p.bulk===true?'BULK':'PORTAL'});}
// "Everything is still the same": one CONFIRM per active product that already has an approved price and stock.
function supConfirmAll_(p){
  const {sup,h}=supContext_(p.token),idem=supIdem_(p.idempotencyKey),prices=supRows_('Supplier_Prices'),stock=supRows_('Supplier_Stock'),pend=new Set(supRows_('Supplier_Submissions').filter(x=>x.supplier_id===sup.supplier_id&&x.status==='PENDING').map(x=>x.product_id));supLimit_('s:'+h.slice(1,17)+':'+Math.floor(Date.now()/3600000),20,3700);
  const ids=supRows_('Supplier_Products').filter(x=>x.supplier_id===sup.supplier_id&&x.status==='ACTIVE'&&supCurrentPrice_(x.product_id,prices)&&supCurrentStock_(x.product_id,stock)&&!pend.has(x.product_id)).map(x=>x.product_id);
  if(!ids.length)fail_('CONFLICT');
  return supSubmitConfirms_(sup,ids,idem);
}
function supSubmitConfirms_(sup,ids,idem){
  const s=supSettings_();
  return lock_(()=>{
    if(supRows_('Supplier_Submissions').some(x=>x.idempotency_key===idem&&x.supplier_id===sup.supplier_id))return {saved:0,repeated:true};
    const now=supNow_(),batch=id_(),products=supRows_('Supplier_Products');let auto=0;
    for(const id of ids){const prod=products.find(x=>x.product_id===id),row={submission_id:id_(),reference:supRef_(),batch_id:batch,supplier_id:sup.supplier_id,product_id:id,kind:'CONFIRM',source:'PORTAL',supplier_sku:prod.supplier_sku,price_pesewas:'',currency:'GHS',moq:'',price_valid_until:'',stock_qty:'',stock_status:'',lead_days:'',warranty_months:'',replenish_on:'',notes:'',status:'PENDING',submitted_at:now,idempotency_key:idem};
      supAdd_('Supplier_Submissions',row);const why=supAutoRule_(row,prod,s);if(why){supApplyLocked_(row,'SUPPLIER:'+sup.code,'AUTO_APPLIED',why);auto++;}}
    supPatch_('Suppliers','supplier_id',sup.supplier_id,{last_response_at:now});
    for(const c of supRows_('Supplier_Confirmations').filter(c=>c.supplier_id===sup.supplier_id&&['SENT','WHATSAPP_PENDING'].includes(c.status)&&!c.responded_at))supPatch_('Supplier_Confirmations','confirmation_id',c.confirmation_id,{status:'RESPONDED',responded_at:now});
    supAudit_('SUPPLIER:'+sup.code,'SUPPLIER_CONFIRMED_ALL',sup.supplier_id,undefined,{products:ids.length,auto});
    return {saved:ids.length,autoApplied:auto,pending:ids.length-auto};
  });
}

/* ---------- staff review ---------- */
function supDecide_(p,u,approve){
  const ids=Array.isArray(p.submissionIds)?p.submissionIds:[p.submissionId];if(!ids.length||ids.length>100||ids.some(x=>typeof x!=='string'))fail_('INVALID_INPUT');
  const note=approve?textField_(p.note||'',500,false):textField_(p.note,500);
  const res=lock_(()=>{const out=[];for(const id of ids){const sub=supOne_('Supplier_Submissions','submission_id',id);if(sub.status!=='PENDING'){out.push({submissionId:id,status:sub.status,changed:false});continue;}
    if(approve){const pid=supApplyLocked_(sub,u.user_id,'APPROVED',note);if(p.hoverSku&&ids.length===1)supMapLocked_(pid,p.hoverSku,u);out.push({submissionId:id,status:'APPROVED',productId:pid,changed:true});}
    else{supPatch_('Supplier_Submissions','submission_id',id,{status:'REJECTED',reviewed_by:u.user_id,reviewed_at:supNow_(),review_note:note});out.push({submissionId:id,status:'REJECTED',changed:true});}
    supAudit_(u.user_id,approve?'SUPPLIER_SUBMISSION_APPROVED':'SUPPLIER_SUBMISSION_REJECTED',id,{status:'PENDING'},{status:approve?'APPROVED':'REJECTED',note});}
    return out;});
  if(approve&&res.some(x=>x.changed)&&typeof ppChanged_==='function')ppChanged_(); // selling prices follow approved costs
  return res;
}
function supMapLocked_(productId,hoverSku,u){
  if(hoverSku!==''&&(typeof hoverSku!=='string'||!/^HC-[A-Z0-9-]{2,30}$/.test(hoverSku)))fail_('INVALID_INPUT');
  const cat=supHoverCatalogue_();if(hoverSku&&cat.length&&!cat.some(c=>c.sku===hoverSku))fail_('INVALID_INPUT');
  const prod=supOne_('Supplier_Products','product_id',productId);supPatch_('Supplier_Products','product_id',productId,{hover_sku:hoverSku,mapped_by:u.user_id,updated_at:supNow_()});
  supAudit_(u.user_id,'SUPPLIER_PRODUCT_MAPPED',productId,{hover_sku:prod.hover_sku},{hover_sku:hoverSku});return {productId,hoverSku};
}
function supSubView_(x,sups,products,prices){
  const sup=sups.find(s=>s.supplier_id===x.supplier_id)||{},prod=x.product_id?products.find(p=>p.product_id===x.product_id):null,cur=prod?supCurrentPrice_(prod.product_id,prices):null;
  const was=cur?Number(cur.price_pesewas):null,now=x.price_pesewas===''?null:Number(x.price_pesewas);
  return {submissionId:x.submission_id,reference:x.reference,batchId:x.batch_id,supplierId:x.supplier_id,supplierName:sup.name,supplierCode:sup.code,productId:x.product_id,kind:x.kind,source:x.source,
    name:x.name||(prod?prod.name:''),brand:x.brand||(prod?prod.brand:''),model:x.model||(prod?prod.model:''),category:x.category||(prod?prod.category:''),unit:x.unit||(prod?prod.unit:''),specs:x.specs,supplierSku:x.supplier_sku,hoverSku:prod?prod.hover_sku:'',hoverSkuSuggested:x.hover_sku_suggested,
    pricePesewas:now,previousPricePesewas:was,priceChangePct:was&&now?Math.round((now-was)/was*1000)/10:null,moq:x.moq,priceValidUntil:x.price_valid_until,stockQty:x.stock_qty===''?null:Number(x.stock_qty),stockStatus:x.stock_status,leadDays:x.lead_days,warrantyMonths:x.warranty_months,replenishOn:x.replenish_on,
    hasQuote:!!x.quote_file_id,notes:x.notes,status:x.status,submittedAt:x.submitted_at,reviewedBy:x.reviewed_by,reviewedAt:x.reviewed_at,reviewNote:x.review_note};
}
// Staff view per Hover SKU: approved supplier costs and confirmed stock. Procurement cost only, never a selling price.
function supAvailability_(){
  const s=supSettings_(),sups=supRows_('Suppliers'),prices=supRows_('Supplier_Prices'),stock=supRows_('Supplier_Stock'),cat=supHoverCatalogue_(),by={};
  for(const prod of supRows_('Supplier_Products').filter(x=>x.status==='ACTIVE')){
    const sup=sups.find(x=>x.supplier_id===prod.supplier_id);if(!sup||sup.status!=='ACTIVE')continue;
    const v=supProductState_(prod,prices,stock,s),key=prod.hover_sku||'UNMAPPED';(by[key]=by[key]||[]).push(Object.assign({supplierName:sup.name,supplierCode:sup.code},v));
  }
  const skus=cat.map(c=>c.sku).concat(Object.keys(by).filter(k=>!cat.some(c=>c.sku===k)));
  return {note:'Supplier prices are procurement costs (what we pay). They are never shown to customers. Selling prices = approved cost × the owner markup (Packages & pricing).',staleDays:s.staleDays,
    items:skus.map(sku=>{const offers=(by[sku]||[]).sort((a,b)=>(a.pricePesewas||Infinity)-(b.pricePesewas||Infinity)),ok=offers.filter(o=>o.available&&o.priceState==='CURRENT');const c=cat.find(x=>x.sku===sku);
      return {hoverSku:sku,item:c?c.item:(sku==='UNMAPPED'?'Not yet matched to a Hover item':''),offers,confirmedSuppliers:ok.length,bestConfirmedPesewas:ok.length?ok[0].pricePesewas:null,bestConfirmedSupplier:ok.length?ok[0].supplierName:''};})};
}
function supSummary_(){
  const s=supSettings_(),sups=supRows_('Suppliers'),subs=supRows_('Supplier_Submissions'),prices=supRows_('Supplier_Prices'),stock=supRows_('Supplier_Stock'),prods=supRows_('Supplier_Products').filter(x=>x.status==='ACTIVE');
  const states=prods.map(x=>supProductState_(x,prices,stock,s)),runs=supRows_('Supplier_Runs');
  return {suppliers:sups.filter(x=>x.status==='ACTIVE').length,pending:subs.filter(x=>x.status==='PENDING').length,products:prods.length,
    stockConfirmed:states.filter(x=>x.stockState==='CONFIRMED').length,stockStale:states.filter(x=>x.stockState==='STALE').length,stockUnverified:states.filter(x=>x.stockState==='UNVERIFIED').length,pricesStale:states.filter(x=>x.priceState!=='CURRENT').length,
    lastRun:runs.length?runs[runs.length-1]:null,settings:supSettingsView_()};
}

/* ---------- confirmation requests (time-driven) ---------- */
function supStaffEmails_(){return [prop_('OWNER_EMAIL')].concat(String(supSettings_().notifyEmails||'').split(',')).filter(Boolean).filter((e,i,a)=>a.indexOf(e)===i);}
function supNotify_(to,subject,body){try{if(!to||!to.length)return;MailApp.sendEmail({to:to.join(','),subject,body,name:'Hover Consult'});}catch(e){console.log('mail: '+e.message);}}
function supRequestBody_(sup,url,items,s){
  const g=n=>'GHS '+(Number(n)/100).toFixed(2);
  const lines=items.length?items.map(x=>'- '+x.name+(x.supplierSku?' ('+x.supplierSku+')':'')+': '+(x.pricePesewas!=null?g(x.pricePesewas):'no price')+', '+(x.stockStatus||'stock not given')+(x.stockQty!=null?' ('+x.stockQty+')':'')+(x.stockState!=='CONFIRMED'?' [needs confirmation]':'')).join('\n'):'You have not listed any components yet.';
  return 'Dear '+(sup.contact_name||sup.name)+',\n\nPlease confirm or update your prices and stock for Hover Consult. It takes a minute:\n'+url+'\n\nIf nothing has changed, open the link and press "Everything is still the same".\n\nWhat we have on record for you:\n'+lines+'\n\nStock is treated as unconfirmed after '+s.staleDays+' days without an update. This link is private to '+sup.name+'; please do not forward it.\n\nThank you,\nHover Consult Procurement';
}
// Trigger handler. Public name so ScriptApp can call it; it only runs when called by one of this project's own triggers.
function supConfirmationJob(e){
  let ok=false;try{ok=!!(e&&e.triggerUid)&&ScriptApp.getProjectTriggers().some(t=>t.getHandlerFunction()==='supConfirmationJob'&&String(t.getUniqueId())===String(e.triggerUid));}catch(x){ok=false;}
  if(!ok)return {ignored:true};return supRunJob_('TIME','SYSTEM');
}
function supRunJob_(trigger,actorId){
  const s=supSettings_();if(trigger==='TIME'&&!s.trigger.enabled)return {skipped:'DISABLED'};
  const c=CacheService.getScriptCache();if(c.get('sup:job'))return {skipped:'ALREADY_RUNNING'};c.put('sup:job','1',300);
  try{return supRunJobInner_(trigger,actorId,s);}finally{c.remove('sup:job');}
}
function supRunJobInner_(trigger,actorId,s){
  const windowMs=SUP_FREQ[s.trigger.frequency]*86400000-3*3600000,runId=id_(),started=supNow_();
  // 1) decide and record (inside the lock), 2) send mail (outside), 3) record outcome.
  const plan=lock_(()=>{
    const sups=supRows_('Suppliers').filter(x=>x.status==='ACTIVE'),conf=supRows_('Supplier_Confirmations'),links=supRows_('Supplier_Links'),out=[];
    for(const sup of sups){
      const last=conf.filter(x=>x.supplier_id===sup.supplier_id&&['QUEUED','SENT','WHATSAPP_PENDING','RESPONDED'].includes(x.status)).map(x=>Date.parse(x.requested_at)).sort((a,b)=>b-a)[0];
      let status='',detail='',channel='';
      if(last&&Date.now()-last<windowMs){status='SKIPPED';detail='Already asked in this period';}
      else if(sup.last_response_at&&supAgeDays_(sup.last_response_at)<0.8){status='SKIPPED';detail='Supplier updated in the last day';}
      let link=supActiveLink_(sup.supplier_id,links);
      if(!status&&!link){if(s.trigger.autoIssueLinks){const l=supIssueLinkLocked_(sup,actorId,s.linkDays);link={link_id:l.linkId};}else{status='SKIPPED';detail='No active link (auto-issue is off)';}}
      if(!status){channel=sup.email?'EMAIL':((sup.whatsapp_e164||sup.phone_e164)?'WHATSAPP_LINK':'');if(!channel){status='SKIPPED';detail='No email or phone on record';}else status='QUEUED';}
      const row={confirmation_id:id_(),run_id:runId,supplier_id:sup.supplier_id,requested_at:supNow_(),channel,status,detail};supAdd_('Supplier_Confirmations',row);
      if(status==='QUEUED')supPatch_('Suppliers','supplier_id',sup.supplier_id,{last_request_at:row.requested_at});
      out.push({row,sup,linkId:link?link.link_id:''});
    }
    supAdd_('Supplier_Runs',{run_id:runId,trigger,started_at:started,suppliers:sups.length,note:'running'});
    return out;
  });
  const prices=supRows_('Supplier_Prices'),stock=supRows_('Supplier_Stock'),prods=supRows_('Supplier_Products');let sent=0,wa=0,failed=0,skipped=0;const waLines=[];
  for(const x of plan){
    if(x.row.status!=='QUEUED'){skipped++;continue;}
    const url=supLinkUrl_(supTokenFor_(x.linkId)),items=prods.filter(p=>p.supplier_id===x.sup.supplier_id&&p.status==='ACTIVE').map(p=>supProductState_(p,prices,stock,s));
    let status,detail='';
    if(x.row.channel==='EMAIL'){try{MailApp.sendEmail({to:x.sup.email,subject:'Hover Consult: please confirm your prices and stock',body:supRequestBody_(x.sup,url,items,s),name:'Hover Consult Procurement'});status='SENT';sent++;}catch(e){status='FAILED';detail=String(e.message).slice(0,200);failed++;}}
    else{status='WHATSAPP_PENDING';wa++;const n=x.sup.whatsapp_e164||x.sup.phone_e164;waLines.push(x.sup.name+': https://wa.me/'+n+'?text='+encodeURIComponent(supWaText_(x.sup,url)));}
    try{lock_(()=>supPatch_('Supplier_Confirmations','confirmation_id',x.row.confirmation_id,{status,detail}));}catch(e){console.log('confirmation status: '+e.message);}
  }
  const summary={run_id:runId,trigger,started_at:started,finished_at:supNow_(),suppliers:plan.length,sent,whatsapp_pending:wa,skipped,failed,note:'ok'};
  try{lock_(()=>supPatch_('Supplier_Runs','run_id',runId,{finished_at:summary.finished_at,sent,whatsapp_pending:wa,skipped,failed,note:'ok'}));}catch(e){console.log('run log: '+e.message);}
  if(sent||wa||failed)supNotify_(supStaffEmails_(),'Supplier price/stock requests sent ('+sent+' email, '+wa+' WhatsApp to send)','Run '+runId+' ('+trigger+'): '+sent+' emailed, '+failed+' failed, '+skipped+' skipped.'+(waLines.length?'\n\nThese suppliers have no email. Tap each link to send the WhatsApp message:\n'+waLines.join('\n'):'')+'\n\nReplies appear in Suppliers > Review in the staff console.');
  return {runId,suppliers:plan.length,sent,whatsappPending:wa,skipped,failed,whatsappLinks:waLines};
}

/* ---------- routing ---------- */
// Public channel: doPost {channel:'supplier', operation, payload}. Token-scoped; returns only the caller's own data.
function supHandle_(raw){
  try{
    if(!raw||typeof raw.operation!=='string'||raw.operation.length>40)fail_('INVALID_INPUT');
    const p=raw.payload||{};if(typeof p!=='object'||Array.isArray(p)||JSON.stringify(p).length>(raw.operation==='sup.submit'?7600000:20000))fail_('INVALID_INPUT');
    supLimit_('g:'+Math.floor(Date.now()/60000),300,120);
    switch(raw.operation){
      case 'sup.view':return {success:true,data:supView_(p)};
      case 'sup.submit':return {success:true,data:supSubmit_(p)};
      case 'sup.confirmAll':return {success:true,data:supConfirmAll_(p)};
      default:fail_('NOT_FOUND');
    }
  }catch(e){const code=String(e.message);return {success:false,error:{code:['INVALID_INPUT','NOT_FOUND','CONFLICT','RETRYABLE','UNAUTHORIZED'].includes(code)?code:'INTERNAL'}};}
}
// Staff console (route_ via nativeCall or signed envelope). OWNER and SUPERVISOR review; OWNER controls settings and suspension.
function supAdminRoute_(r){
  const p=r.payload||{},adm=()=>requireRole_(r.identity,SUP_ADMIN),owner=()=>requireRole_(r.identity,['OWNER']);
  switch(r.operation){
    case 'sup.summary':adm();return supSummary_();
    case 'sup.supplier.list':{adm();const links=supRows_('Supplier_Links'),subs=supRows_('Supplier_Submissions');return supRows_('Suppliers').map(s=>supSupplierView_(s,links,subs));}
    case 'sup.supplier.create':return supSupplierCreate_(p,adm());
    case 'sup.supplier.update':return supSupplierUpdate_(p,adm());
    case 'sup.supplier.setStatus':return supSupplierStatus_(p,owner());
    case 'sup.link.issue':return supLinkIssue_(p,adm());
    case 'sup.link.revoke':return supLinkRevoke_(p,adm());
    case 'sup.sub.list':{adm();if(p.status&&!SUP_SUB_STATUSES.includes(p.status))fail_('INVALID_INPUT');const sups=supRows_('Suppliers'),prods=supRows_('Supplier_Products'),prices=supRows_('Supplier_Prices');return supRows_('Supplier_Submissions').filter(x=>(!p.status||x.status===p.status)&&(!p.supplierId||x.supplier_id===p.supplierId)).slice(-400).reverse().map(x=>supSubView_(x,sups,prods,prices));}
    case 'sup.sub.approve':return supDecide_(p,adm(),true);
    case 'sup.sub.reject':return supDecide_(p,adm(),false);
    case 'sup.sub.quote':{const u=adm();const x=supOne_('Supplier_Submissions','submission_id',p.submissionId);if(!x.quote_file_id)fail_('NOT_FOUND');supAudit_(u.user_id,'SUPPLIER_QUOTE_VIEWED',x.submission_id);return {mimeType:x.quote_mime,base64:Utilities.base64Encode(DriveApp.getFileById(x.quote_file_id).getBlob().getBytes())};}
    case 'sup.product.list':{adm();const s=supSettings_(),prices=supRows_('Supplier_Prices'),stock=supRows_('Supplier_Stock');return supRows_('Supplier_Products').filter(x=>!p.supplierId||x.supplier_id===p.supplierId).map(x=>Object.assign({supplierId:x.supplier_id},supProductState_(x,prices,stock,s)));}
    case 'sup.product.map':{const u=adm();return lock_(()=>supMapLocked_(p.productId,p.hoverSku||'',u));}
    case 'sup.product.history':{adm();supOne_('Supplier_Products','product_id',p.productId);return {prices:supRows_('Supplier_Prices').filter(x=>x.product_id===p.productId).map(x=>({pricePesewas:Number(x.price_pesewas),moq:x.moq,validFrom:x.valid_from,validUntil:x.valid_until,approvedBy:x.approved_by,approvedAt:x.approved_at,confirmedAt:x.confirmed_at,supersededAt:x.superseded_at})),stock:supRows_('Supplier_Stock').filter(x=>x.product_id===p.productId).slice(-50).map(x=>({stockQty:x.stock_qty,stockStatus:x.stock_status,leadDays:x.lead_days,replenishOn:x.replenish_on,confirmedAt:x.confirmed_at,approvedBy:x.approved_by}))};}
    case 'sup.availability':adm();return supAvailability_();
    case 'sup.bulkImport':{const u=adm();const sup=supOne_('Suppliers','supplier_id',p.supplierId);return supSubmitRows_(sup,p.items,{idempotencyKey:supIdem_(p.idempotencyKey),file:p.file,source:'ADMIN',actor:u.user_id});}
    case 'sup.settings.get':adm();return supSettingsView_();
    case 'sup.settings.save':{const u=owner();return lock_(()=>supSettingsSave_(p,u));}
    case 'sup.job.run':{const u=owner();return supRunJob_('MANUAL',u.user_id);}
    case 'sup.runs.list':{adm();const sups=supRows_('Suppliers');return {runs:supRows_('Supplier_Runs').slice(-30).reverse(),requests:supRows_('Supplier_Confirmations').slice(-150).reverse().map(c=>Object.assign({},c,{supplierName:(sups.find(s=>s.supplier_id===c.supplier_id)||{}).name}))};}
    default:fail_('NOT_IMPLEMENTED');
  }
}
