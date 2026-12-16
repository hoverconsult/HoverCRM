// Unified customer payments: invoices, per-invoice payment links, bank/MoMo/Paystack channels,
// evidence upload, finance verification, allocation ledger, receipts and payment-gated stages.
//
// Rules this module enforces:
// - Money is integer pesewas. Balances come from Pay_Allocations only (never from pending evidence).
// - Customers reach an invoice only through a random 43-char token. Only its HMAC hash is stored.
// - Evidence files live in the private Drive root under Finance/Payment Evidence/YYYY/MM/<invoice>.
//   Files are forced PRIVATE and their ids/URLs are never sent to the customer.
// - Paystack money is credited only after a server-side call to the Paystack verify API
//   (or a finance user's recorded check). Redirects, webhooks posted to /exec and screenshots never credit.
// - Beneficiary (bank/MoMo) accounts: owner only, two-step add+approve, never edited in place.
// - Numbering, allocation and status changes run inside LockService (lock_).
const PAY_VERSION='1.0.0';
const PAY_SCHEMA={
  Pay_Invoices:['company_id','invoice_id','invoice_no','customer_id','customer_name','customer_phone','customer_email','source_type','source_ref','description','total_pesewas','currency','deposit_bp','gates_json','terms_text','due_at','status','issued_at','issued_by','cancelled_at','cancelled_by'],
  Pay_Links:['company_id','link_id','invoice_id','token_hash','created_at','created_by','expires_at','revoked_at','revoked_by'],
  Pay_Accounts:['company_id','account_id','kind','provider','account_name','account_number','branch','merchant_id','currency','instructions','status','display_order','is_default','created_at','created_by','approved_at','approved_by','deactivated_at','deactivated_by'],
  Pay_Submissions:['company_id','submission_id','reference','invoice_id','customer_id','channel','account_id','amount_pesewas','currency','txn_ref','txn_key','paid_on','sender_name','sender_phone','remarks','evidence_file_id','evidence_hash','evidence_mime','evidence_bytes','idempotency_key','status','submitted_at','reviewed_by','reviewed_at','verification_method','verified_pesewas','review_note','duplicate_of','gateway_json'],
  Pay_Allocations:['company_id','allocation_id','submission_id','invoice_id','amount_pesewas','kind','reason','created_at','created_by','related_id'],
  Pay_Receipts:['company_id','receipt_id','receipt_no','submission_id','invoice_id','amount_pesewas','drive_file_id','issued_at','issued_by']
};
const PAY_SUB_STATUSES=['SUBMITTED','PENDING_VERIFICATION','UNDER_REVIEW','VERIFIED','REJECTED','DUPLICATE','REVERSED','REFUNDED'];
const PAY_OPEN=['SUBMITTED','PENDING_VERIFICATION','UNDER_REVIEW'];
const PAY_STAGES=['PROCUREMENT','INSTALLATION','DISPATCH'];
const PAY_METHODS=['BANK_STATEMENT','MOMO_STATEMENT','PAYSTACK_API','PAYSTACK_DASHBOARD','CASH_COUNTED','OTHER'];
const PAY_FINANCE=['OWNER','FINANCE'];
const PAY_DEFAULTS={paystackPageUrl:'https://paystack.shop/pay/hoverconsult-pay',paystackMode:'PAGE',environment:'LIVE',webhookEndpoint:'',notifyEmails:'',website:'https://hoverconsult.github.io/site/',whatsapp:'233244358113',supportPhone:'+233 24 435 8113',portalUrl:'https://hoverconsult.github.io/hovercrm/',evidenceMaxBytes:5242880,linkDays:90};

/* ---------- storage (self-creating tabs, same pattern as CustomerPortal.gs) ---------- */
function paySheet_(name){const keys=PAY_SCHEMA[name];if(!keys)fail_('INVALID_INPUT');const d=db_();let s=d.getSheetByName(name);if(!s){s=d.insertSheet(name);s.getRange(1,1,1,keys.length).setValues([keys]);s.setFrozenRows(1);}headers_(s,keys);return s;}
function payRows_(name){const keys=PAY_SCHEMA[name];return paySheet_(name).getDataRange().getValues().slice(1).filter(r=>r.some(v=>v!=='')).map(r=>Object.fromEntries(keys.map((k,i)=>[k,r[i]]))).filter(r=>r.company_id===company_());}
function payAdd_(name,row){const keys=PAY_SCHEMA[name];row=Object.assign({company_id:company_()},row);if(Object.keys(row).some(k=>!keys.includes(k)))fail_('INVALID_INPUT');paySheet_(name).appendRow(keys.map(k=>safeCell_(row[k]===undefined?'':row[k])));return row;}
function payPatch_(name,key,id,changes){const keys=PAY_SCHEMA[name],s=paySheet_(name),rows=s.getDataRange().getValues(),hits=[];for(let i=1;i<rows.length;i++)if(rows[i][0]===company_()&&rows[i][keys.indexOf(key)]===id)hits.push(i);if(hits.length!==1)fail_('NOT_FOUND');for(const k of Object.keys(changes))if(!keys.includes(k)||k===key||k==='company_id')fail_('INVALID_INPUT');for(const k of Object.keys(changes))s.getRange(hits[0]+1,keys.indexOf(k)+1).setValue(safeCell_(changes[k]));}
function payOne_(name,key,id){const a=payRows_(name).filter(r=>r[key]===id);if(a.length!==1)fail_('NOT_FOUND');return a[0];}
function payNow_(){return new Date().toISOString();}
function payInt_(v,min,max){const n=Number(v);if(!Number.isSafeInteger(n)||n<min||n>max)fail_('INVALID_INPUT');return n;}

/* ---------- settings (one place for public links, contacts and integration mode) ---------- */
function paySettings_(){let s={};try{s=JSON.parse(prop_('PAY_SETTINGS')||'{}');}catch(e){s={};}return Object.assign({},PAY_DEFAULTS,s);}
function paySecret_(){return prop_('PAYSTACK_SECRET_KEY');}
function payApiReady_(s){const k=paySecret_();if(s.paystackMode!=='API'||!k)return false;return s.environment==='LIVE'?/^sk_live_\w{20,}$/.test(k):/^sk_test_\w{20,}$/.test(k);}
function paySettingsSave_(p,u){
  const cur=paySettings_(),next=Object.assign({},cur);
  const url=(v,host)=>{v=textField_(v,300);if(!/^https:\/\/[^\s"'<>]+$/.test(v)||(host&&!host.test(v)))fail_('INVALID_INPUT');return v;};
  if(p.paystackPageUrl!==undefined)next.paystackPageUrl=url(p.paystackPageUrl,/^https:\/\/(paystack\.shop|paystack\.com)\//);
  if(p.paystackMode!==undefined){if(!['PAGE','API'].includes(p.paystackMode))fail_('INVALID_INPUT');next.paystackMode=p.paystackMode;}
  if(p.environment!==undefined){if(!['TEST','LIVE'].includes(p.environment))fail_('INVALID_INPUT');next.environment=p.environment;}
  if(p.webhookEndpoint!==undefined)next.webhookEndpoint=p.webhookEndpoint?url(p.webhookEndpoint):'';
  if(p.notifyEmails!==undefined){const list=textField_(p.notifyEmails,1000,false).split(/[,;\s]+/).filter(Boolean);if(list.some(e=>!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))||list.length>10)fail_('INVALID_INPUT');next.notifyEmails=list.join(',');}
  if(p.website!==undefined)next.website=url(p.website);
  if(p.portalUrl!==undefined)next.portalUrl=url(p.portalUrl);
  if(p.whatsapp!==undefined){if(!/^233\d{9}$/.test(String(p.whatsapp)))fail_('INVALID_INPUT');next.whatsapp=String(p.whatsapp);}
  if(p.supportPhone!==undefined)next.supportPhone=textField_(p.supportPhone,30);
  if(p.evidenceMaxBytes!==undefined)next.evidenceMaxBytes=payInt_(p.evidenceMaxBytes,1048576,10485760);
  if(p.linkDays!==undefined)next.linkDays=payInt_(p.linkDays,1,365);
  if(next.paystackMode==='API'&&!payApiReady_(next))fail_('CONFLICT'); // needs PAYSTACK_SECRET_KEY matching the environment
  PropertiesService.getScriptProperties().setProperty('PAY_SETTINGS',JSON.stringify(next));
  payAudit_(u.user_id,'PAY_SETTINGS_CHANGED','settings',cur,next);
  return paySettingsView_();
}
function paySettingsView_(){const s=paySettings_();return Object.assign({},s,{secretConfigured:!!paySecret_(),apiActive:payApiReady_(s),integrationStatus:payApiReady_(s)?'API_VERIFICATION':(paySecret_()?'PAGE_WITH_API_CHECK':'PAGE_MANUAL_CHECK'),version:PAY_VERSION});}

function payAudit_(actor,action,entity,before,after){
  try{const keys=SCHEMA.Audit_Log,row={company_id:company_(),audit_id:id_(),actor_id:actor,action,entity_type:'PAYMENT',entity_id:entity,before_json:before===undefined?'':JSON.stringify(before),after_json:after===undefined?'':JSON.stringify(after),occurred_at:payNow_()};append_('Audit_Log',Object.fromEntries(Object.entries(row).filter(([k])=>keys.includes(k))));}
  catch(e){audit_(actor,action,entity);}
}

/* ---------- numbering (inside lock_ by callers) ---------- */
function paySeq_(kind){const y=Utilities.formatDate(new Date(),'Africa/Accra','yyyy'),props=PropertiesService.getScriptProperties(),k='PAY_SEQ:'+kind+':'+y,n=Number(props.getProperty(k)||0)+1;props.setProperty(k,String(n));return 'HC-'+kind+'-'+y+'-'+String(n).padStart(6,'0');}
function payRef_(){const a='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';let s='';for(let i=0;i<6;i++)s+=a.charAt(Math.floor(Math.random()*a.length));return 'HC-P-'+Utilities.formatDate(new Date(),'Africa/Accra','yyMMdd')+'-'+s;}
// Link hashes are stored with an 'H' prefix so a hash can never start with - + = @ (which Sheets input handling would treat specially).
function payLinkHash_(t){return 'H'+tokenHash_(t);}
function payToken_(){return hmac_(id_()+id_()+Date.now()+Math.random(),prop_('TOKEN_SIGNING_SECRET'));}

/* ---------- ledger ---------- */
function payLedger_(invoiceId,allocs){const rows=(allocs||payRows_('Pay_Allocations')).filter(a=>a.invoice_id===invoiceId);const net=rows.reduce((s,a)=>s+Number(a.amount_pesewas||0),0);return {net,refunded:rows.some(a=>a.kind==='REFUND')};}
function payStatus_(total,net,refunded){if(net<=0)return refunded?'REFUNDED':'UNPAID';if(net<total)return 'PARTIALLY_PAID';if(net===total)return 'PAID';return 'OVERPAID';}
function payGates_(inv){try{const g=JSON.parse(inv.gates_json||'{}');return g&&typeof g==='object'?g:{};}catch(e){return {};}}
function payNeed_(total,bp){return Math.ceil(Number(total)*Number(bp)/10000);}
function payTotals_(inv,allocs){
  const total=Number(inv.total_pesewas),l=payLedger_(inv.invoice_id,allocs),dep=payNeed_(total,inv.deposit_bp||0);
  return {totalPesewas:total,verifiedPesewas:l.net,balancePesewas:total-l.net,depositPesewas:dep,depositMet:dep>0?l.net>=dep:null,status:inv.status==='CANCELLED'?'CANCELLED':payStatus_(total,l.net,l.refunded)};
}
function payRefreshStatus_(invoiceId){const inv=payOne_('Pay_Invoices','invoice_id',invoiceId);if(inv.status==='CANCELLED')return;const st=payTotals_(inv).status;if(st!==inv.status)payPatch_('Pay_Invoices','invoice_id',invoiceId,{status:st});}
// Operational authorization: verified allocations only, against the invoice's own approved terms.
function payGate_(invoiceId,stage){
  if(!PAY_STAGES.includes(stage))fail_('INVALID_INPUT');const inv=payOne_('Pay_Invoices','invoice_id',invoiceId),t=payTotals_(inv),bp=payGates_(inv)[stage];
  if(inv.status==='CANCELLED')return {stage,authorized:false,reason:'CANCELLED'};
  if(bp===undefined||bp===null||bp==='')return {stage,authorized:false,reason:'NO_APPROVED_TERMS',verifiedPesewas:t.verifiedPesewas};
  const need=payNeed_(t.totalPesewas,bp);return {stage,authorized:t.verifiedPesewas>=need,requiredPesewas:need,verifiedPesewas:t.verifiedPesewas,thresholdBp:Number(bp),reason:t.verifiedPesewas>=need?'VERIFIED_THRESHOLD_MET':'AWAITING_VERIFIED_PAYMENT'};
}
function payStageAuthorized_(invoiceId,stage){return payGate_(invoiceId,stage).authorized===true;}

/* ---------- invoices and links (staff) ---------- */
function payTerms_(p){
  const dep=p.depositBp===undefined||p.depositBp===''?0:payInt_(p.depositBp,0,10000),gates={};
  for(const k of Object.keys(p.gates||{})){if(!PAY_STAGES.includes(k))fail_('INVALID_INPUT');gates[k]=payInt_(p.gates[k],0,10000);}
  return {deposit_bp:dep,gates_json:JSON.stringify(gates),terms_text:textField_(p.terms||'',1000,false)};
}
function payInvoiceCreate_(p,u){
  let total,cust,source='MANUAL',ref=textField_(p.sourceRef||'',100,false),customerId='';
  if(p.quoteId){ // copy the accepted revision's approved total; never recompute from current prices
    const q=one_('Quotations','quote_id',p.quoteId);if(q.status!=='ACCEPTED'||!q.accepted_revision_id)fail_('CONFLICT');
    const r=one_('Quote_Revisions','revision_id',q.accepted_revision_id),c=one_('Customers','customer_id',q.customer_id);
    total=Number(r.total);cust={name:c.name,phone:String(c.phone_e164),email:c.email||''};customerId=c.customer_id;source='QUOTE';ref=q.quote_id;
    if(payRows_('Pay_Invoices').some(i=>i.source_type==='QUOTE'&&i.source_ref===q.quote_id&&i.status!=='CANCELLED'))fail_('CONFLICT');
  }else{
    total=payInt_(p.totalPesewas,100,100000000000);const c=p.customer||{};
    cust={name:textField_(c.name,150),phone:phone_(c.phone),email:textField_(c.email||'',254,false).toLowerCase()};
    if(cust.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cust.email))fail_('INVALID_INPUT');
    if(p.sourceType){if(!['PORTAL_REQUEST','ORDER','MANUAL'].includes(p.sourceType))fail_('INVALID_INPUT');source=p.sourceType;}
  }
  const terms=payTerms_(p),desc=textField_(p.description,500),due=p.dueAt?new Date(p.dueAt):null;if(due&&isNaN(due))fail_('INVALID_INPUT');
  return lock_(()=>{
    const row=payAdd_('Pay_Invoices',Object.assign({invoice_id:id_(),invoice_no:paySeq_('INV'),customer_id:customerId||('PHONE:'+cust.phone),customer_name:cust.name,customer_phone:cust.phone,customer_email:cust.email,source_type:source,source_ref:ref,description:desc,total_pesewas:total,currency:'GHS',due_at:due?due.toISOString():'',status:'UNPAID',issued_at:payNow_(),issued_by:u.user_id},terms));
    payAudit_(u.user_id,'INVOICE_ISSUED',row.invoice_id,undefined,{invoice_no:row.invoice_no,total_pesewas:total,deposit_bp:terms.deposit_bp,gates:terms.gates_json});return row;});
}
function payLinkIssue_(p,u){
  const inv=payOne_('Pay_Invoices','invoice_id',p.invoiceId);if(inv.status==='CANCELLED')fail_('CONFLICT');
  const s=paySettings_(),days=p.days===undefined?s.linkDays:payInt_(p.days,1,365),token=payToken_(),exp=new Date(Date.now()+days*86400000).toISOString();
  return lock_(()=>{const row=payAdd_('Pay_Links',{link_id:id_(),invoice_id:inv.invoice_id,token_hash:payLinkHash_(token),created_at:payNow_(),created_by:u.user_id,expires_at:exp});payAudit_(u.user_id,'PAY_LINK_ISSUED',inv.invoice_id,undefined,{link_id:row.link_id,expires_at:exp});
    // Token goes in the URL fragment so it is never sent to GitHub Pages or in a Referer header.
    return {linkId:row.link_id,token,expiresAt:exp,url:s.portalUrl.replace(/#.*$/,'').replace(/\/?$/,'/')+'#/pay/'+token,invoiceNo:inv.invoice_no};});
}
function payLinkRevoke_(p,u){return lock_(()=>{const l=payOne_('Pay_Links','link_id',p.linkId);if(!l.revoked_at){payPatch_('Pay_Links','link_id',l.link_id,{revoked_at:payNow_(),revoked_by:u.user_id});payAudit_(u.user_id,'PAY_LINK_REVOKED',l.invoice_id,undefined,{link_id:l.link_id});}return {linkId:l.link_id,revoked:true};});}
function payInvoiceCancel_(p,u){return lock_(()=>{const inv=payOne_('Pay_Invoices','invoice_id',p.invoiceId);if(payLedger_(inv.invoice_id).net!==0||payRows_('Pay_Submissions').some(s=>s.invoice_id===inv.invoice_id&&PAY_OPEN.includes(s.status)))fail_('CONFLICT');payPatch_('Pay_Invoices','invoice_id',inv.invoice_id,{status:'CANCELLED',cancelled_at:payNow_(),cancelled_by:u.user_id});for(const l of payRows_('Pay_Links').filter(l=>l.invoice_id===inv.invoice_id&&!l.revoked_at))payPatch_('Pay_Links','link_id',l.link_id,{revoked_at:payNow_(),revoked_by:u.user_id});payAudit_(u.user_id,'INVOICE_CANCELLED',inv.invoice_id,{status:inv.status},{status:'CANCELLED',reason:textField_(p.reason,500)});return {invoiceId:inv.invoice_id,status:'CANCELLED'};});}

/* ---------- beneficiary accounts (owner only; add -> approve; never edited in place) ---------- */
function payAccountView_(a,full){const v={accountId:a.account_id,kind:a.kind,provider:a.provider,accountName:a.account_name,accountNumber:String(a.account_number),branch:a.branch,merchantId:a.merchant_id,currency:a.currency,instructions:a.instructions,isDefault:a.is_default===true||a.is_default==='TRUE',displayOrder:Number(a.display_order||0)};if(full)Object.assign(v,{status:a.status,createdAt:a.created_at,createdBy:a.created_by,approvedAt:a.approved_at,approvedBy:a.approved_by});return v;}
function payActiveAccounts_(){return payRows_('Pay_Accounts').filter(a=>a.status==='ACTIVE').sort((a,b)=>Number(a.display_order||0)-Number(b.display_order||0)).map(a=>payAccountView_(a,false));}
function payAccountAdd_(p,u){
  if(!['BANK','MOMO'].includes(p.kind))fail_('INVALID_INPUT');
  const number=textField_(String(p.accountNumber||''),40).replace(/\s+/g,'');
  if(p.kind==='MOMO'&&!/^0\d{9}$|^233\d{9}$/.test(number))fail_('INVALID_INPUT');if(p.kind==='BANK'&&!/^[0-9A-Za-z-]{6,30}$/.test(number))fail_('INVALID_INPUT');
  const row={account_id:id_(),kind:p.kind,provider:textField_(p.provider,80),account_name:textField_(p.accountName,150),account_number:number,branch:textField_(p.branch||'',100,false),merchant_id:textField_(p.merchantId||'',50,false),currency:'GHS',instructions:textField_(p.instructions||'',500,false),status:'PENDING_APPROVAL',display_order:p.displayOrder===undefined?0:payInt_(p.displayOrder,0,99),is_default:false,created_at:payNow_(),created_by:u.user_id};
  return lock_(()=>{payAdd_('Pay_Accounts',row);payAudit_(u.user_id,'BENEFICIARY_ADDED',row.account_id,undefined,payAccountView_(row,true));payNotify_(payStaffEmails_(),'Hover Consult: new '+row.kind+' payment account awaiting approval','A '+row.kind+' account ('+row.provider+', ending '+number.slice(-4)+') was added and is not shown to customers until it is approved. If you did not do this, do not approve it.');return payAccountView_(row,true);});
}
// Second, deliberate step: owner re-enters the last 4 digits. Only then customers can see the account.
function payAccountApprove_(p,u){return lock_(()=>{const a=payOne_('Pay_Accounts','account_id',p.accountId);if(a.status!=='PENDING_APPROVAL')fail_('CONFLICT');if(typeof p.confirmLast4!=='string'||!equal_(p.confirmLast4,String(a.account_number).slice(-4)))fail_('INVALID_INPUT');if(Date.parse(a.created_at)>Date.now()-60000)fail_('RETRYABLE');payPatch_('Pay_Accounts','account_id',a.account_id,{status:'ACTIVE',approved_at:payNow_(),approved_by:u.user_id});payAudit_(u.user_id,'BENEFICIARY_APPROVED',a.account_id,{status:a.status},{status:'ACTIVE'});payNotify_(payStaffEmails_(),'Hover Consult: payment account now live','The '+a.kind+' account '+a.provider+' ending '+String(a.account_number).slice(-4)+' is now shown to customers.');return {accountId:a.account_id,status:'ACTIVE'};});}
function payAccountDeactivate_(p,u){return lock_(()=>{const a=payOne_('Pay_Accounts','account_id',p.accountId);if(a.status==='INACTIVE')return {accountId:a.account_id,status:'INACTIVE'};payPatch_('Pay_Accounts','account_id',a.account_id,{status:'INACTIVE',is_default:false,deactivated_at:payNow_(),deactivated_by:u.user_id});payAudit_(u.user_id,'BENEFICIARY_DEACTIVATED',a.account_id,{status:a.status},{status:'INACTIVE'});return {accountId:a.account_id,status:'INACTIVE'};});}
function payAccountDefault_(p,u){return lock_(()=>{const a=payOne_('Pay_Accounts','account_id',p.accountId);if(a.status!=='ACTIVE')fail_('CONFLICT');for(const x of payRows_('Pay_Accounts').filter(x=>x.kind===a.kind&&(x.is_default===true||x.is_default==='TRUE')))payPatch_('Pay_Accounts','account_id',x.account_id,{is_default:false});payPatch_('Pay_Accounts','account_id',a.account_id,{is_default:true});payAudit_(u.user_id,'BENEFICIARY_DEFAULT',a.account_id);return {accountId:a.account_id,isDefault:true};});}

/* ---------- customer side ---------- */
function payLimit_(bucket,max,seconds){const c=CacheService.getScriptCache(),k='pay:'+bucket,n=Number(c.get(k)||0);if(n>=max)fail_('RETRYABLE');c.put(k,String(n+1),seconds);}
function payContext_(token){
  if(typeof token!=='string'||!/^[-_a-zA-Z0-9]{43}$/.test(token))fail_('UNAUTHORIZED');
  const h=payLinkHash_(token),links=payRows_('Pay_Links').filter(l=>equal_(String(l.token_hash),h));if(links.length!==1)fail_('UNAUTHORIZED');
  const link=links[0];if(link.revoked_at||!(Date.parse(link.expires_at)>Date.now()))fail_('UNAUTHORIZED');
  const inv=payOne_('Pay_Invoices','invoice_id',link.invoice_id);if(inv.status==='CANCELLED')fail_('UNAUTHORIZED');
  payLimit_('t:'+h.slice(1,17)+':'+Math.floor(Date.now()/3600000),200,3700);return {link,inv,h};
}
const PAY_STATUS_TEXT={SUBMITTED:'Started, not yet confirmed',PENDING_VERIFICATION:'Received, waiting for finance check',UNDER_REVIEW:'Being checked by finance',VERIFIED:'Verified',REJECTED:'Not accepted',DUPLICATE:'Already received (duplicate)',REVERSED:'Reversed',REFUNDED:'Refunded'};
function payView_(p){
  const {inv}=payContext_(p.token),s=paySettings_(),allocs=payRows_('Pay_Allocations'),t=payTotals_(inv,allocs),receipts=payRows_('Pay_Receipts').filter(r=>r.invoice_id===inv.invoice_id);
  const history=payRows_('Pay_Submissions').filter(x=>x.invoice_id===inv.invoice_id&&x.status!=='SUBMITTED').sort((a,b)=>String(b.submitted_at).localeCompare(String(a.submitted_at))).map(x=>{const r=receipts.find(r=>r.submission_id===x.submission_id);return {reference:x.reference,channel:x.channel,amountPesewas:Number(x.status==='VERIFIED'?x.verified_pesewas:x.amount_pesewas),submittedAt:x.submitted_at,status:x.status,statusText:PAY_STATUS_TEXT[x.status],note:x.status==='UNDER_REVIEW'&&String(x.review_note||'').indexOf('Customer: ')===0?String(x.review_note).slice(10):'',receiptNo:r?r.receipt_no:''};});
  const accounts=payActiveAccounts_();
  let items=[];if(inv.source_type==='PORTAL_REQUEST'&&typeof portalOrderItems_==='function'){try{items=portalOrderItems_(inv.source_ref);}catch(e){items=[];}}
  return Object.assign({customerName:inv.customer_name,invoiceNo:inv.invoice_no,orderRef:inv.source_type==='PORTAL_REQUEST'?inv.source_ref:'',items,emailOnFile:!!inv.customer_email,description:inv.description,currency:'GHS',terms:inv.terms_text,dueAt:inv.due_at,
    methods:{paystack:{available:!!s.paystackPageUrl,mode:payApiReady_(s)?'API':'PAGE',pageUrl:s.paystackPageUrl},bank:accounts.filter(a=>a.kind==='BANK'),momo:accounts.filter(a=>a.kind==='MOMO')},
    history,support:{whatsapp:s.whatsapp,phone:s.supportPhone,website:s.website},evidenceMaxBytes:s.evidenceMaxBytes},t);
}
function payKey_(channel,accountId,ref){return channel+':'+(accountId||'')+':'+String(ref).toUpperCase().replace(/[^A-Z0-9]/g,'');}
function payIdem_(v){if(typeof v!=='string'||!/^[A-Za-z0-9-]{16,64}$/.test(v))fail_('INVALID_INPUT');return v;}
// File type is decided by the bytes, not the name or the browser's MIME claim.
function payEvidenceFile_(f,max){
  if(!f||typeof f.base64!=='string'||!/^[A-Za-z0-9+/]+={0,2}$/.test(f.base64)||f.base64.length>Math.ceil(max/3)*4+4)fail_('INVALID_INPUT');
  const bytes=Utilities.base64Decode(f.base64);if(bytes.length<8||bytes.length>max)fail_('INVALID_INPUT');const b=bytes.slice(0,8).map(x=>x&255);
  let mime='',ext='';if(b[0]===255&&b[1]===216&&b[2]===255){mime='image/jpeg';ext='.jpg';}else if([137,80,78,71,13,10,26,10].every((v,i)=>b[i]===v)){mime='image/png';ext='.png';}else if(b[0]===37&&b[1]===80&&b[2]===68&&b[3]===70&&b[4]===45){mime='application/pdf';ext='.pdf';}else fail_('INVALID_INPUT');
  const name=typeof f.name==='string'?f.name.toLowerCase():'';if(name&&!{'.jpg':/\.(jpe?g)$/,'.png':/\.png$/,'.pdf':/\.pdf$/}[ext].test(name))fail_('INVALID_INPUT');
  return {bytes,mime,ext,hash:Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,bytes))};
}
function payStoreEvidence_(inv,subId,file){
  const root=DriveApp.getFolderById(prop_('DRIVE_ROOT_ID'));if(root.getSharingAccess()!==DriveApp.Access.PRIVATE)fail_('FORBIDDEN');
  const now=new Date(),y=Utilities.formatDate(now,'Africa/Accra','yyyy'),m=Utilities.formatDate(now,'Africa/Accra','MM');
  const folder=folderChild_(folderChild_(folderChild_(folderChild_(folderChild_(root,'Finance'),'Payment Evidence'),y),m),inv.invoice_no);
  const f=folder.createFile(Utilities.newBlob(file.bytes,file.mime,subId+file.ext));f.setSharing(DriveApp.Access.PRIVATE,DriveApp.Permission.NONE);
  if(f.getSharingAccess()!==DriveApp.Access.PRIVATE)fail_('FORBIDDEN');return f.getId();
}
function paySubmitEvidence_(p){
  const {inv,h}=payContext_(p.token),s=paySettings_();if(!['BANK','MOMO'].includes(p.channel))fail_('INVALID_INPUT');
  const acct=payRows_('Pay_Accounts').find(a=>a.account_id===p.accountId&&a.kind===p.channel&&a.status==='ACTIVE');if(!acct)fail_('INVALID_INPUT');
  const amount=payInt_(p.amountPesewas,100,100000000000),txn=textField_(p.txnRef,100),paidOn=textField_(p.paidOn,10);if(!/^\d{4}-\d{2}-\d{2}$/.test(paidOn)||Date.parse(paidOn)>Date.now()+86400000)fail_('INVALID_INPUT');
  const sender=textField_(p.senderName,150),senderPhone=p.senderPhone?phone_(p.senderPhone):'',remarks=textField_(p.remarks||'',500,false),idem=payIdem_(p.idempotencyKey);
  const prior=payRows_('Pay_Submissions').find(x=>x.idempotency_key===idem);if(prior){if(prior.invoice_id!==inv.invoice_id)fail_('CONFLICT');return {reference:prior.reference,status:prior.status,repeated:true};}
  const file=payEvidenceFile_(p.file,s.evidenceMaxBytes);payLimit_('s:'+h.slice(0,16)+':'+Math.floor(Date.now()/3600000),10,3700);payLimit_('sg:'+Math.floor(Date.now()/60000),30,120);
  return lock_(()=>{
    const all=payRows_('Pay_Submissions'),again=all.find(x=>x.idempotency_key===idem);if(again)return {reference:again.reference,status:again.status,repeated:true};
    const key=payKey_(p.channel,acct.account_id,txn),live=all.filter(x=>!['REJECTED','DUPLICATE'].includes(x.status));
    const dup=live.find(x=>x.txn_key===key)||live.find(x=>x.evidence_hash&&x.evidence_hash===file.hash);
    const id=id_(),row={submission_id:id,reference:payRef_(),invoice_id:inv.invoice_id,customer_id:inv.customer_id,channel:p.channel,account_id:acct.account_id,amount_pesewas:amount,currency:'GHS',txn_ref:txn,txn_key:key,paid_on:paidOn,sender_name:sender,sender_phone:senderPhone,remarks,evidence_hash:file.hash,evidence_mime:file.mime,evidence_bytes:file.bytes.length,idempotency_key:idem,submitted_at:payNow_()};
    if(dup){Object.assign(row,{status:'DUPLICATE',duplicate_of:dup.submission_id,evidence_file_id:dup.evidence_file_id,review_note:'Auto-flagged: same transaction reference or same evidence file as '+dup.reference});payAdd_('Pay_Submissions',row);return {reference:row.reference,status:'DUPLICATE',duplicateOf:dup.reference};}
    row.evidence_file_id=payStoreEvidence_(inv,id,file);row.status='PENDING_VERIFICATION';payAdd_('Pay_Submissions',row);
    payNotify_(payStaffEmails_(),'Payment evidence to verify: '+inv.invoice_no,inv.customer_name+' reports '+p.channel+' payment of GHS '+(amount/100).toFixed(2)+' (ref '+txn+'). Open the Payments panel in the staff console to verify. The invoice balance does not change until you verify it.');
    return {reference:row.reference,status:row.status};
  });
}

/* ---------- Paystack ---------- */
function payPaystackFetch_(method,path,body){
  const res=UrlFetchApp.fetch('https://api.paystack.co'+path,{method,contentType:'application/json',payload:body?JSON.stringify(body):undefined,headers:{Authorization:'Bearer '+paySecret_()},muteHttpExceptions:true});
  let out={};try{out=JSON.parse(res.getContentText());}catch(e){out={};}return {code:res.getResponseCode(),body:out};
}
function payPaystackStart_(p){
  const {inv,h}=payContext_(p.token),s=paySettings_(),t=payTotals_(inv);if(t.balancePesewas<=0)fail_('CONFLICT');
  const amount=payInt_(p.amountPesewas,100,t.balancePesewas);
  if(!payApiReady_(s))return {mode:'PAGE',pageUrl:s.paystackPageUrl,invoiceNo:inv.invoice_no,amountPesewas:amount};
  const email=textField_(p.email||inv.customer_email||'',254);if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))fail_('INVALID_INPUT');const idem=payIdem_(p.idempotencyKey);
  payLimit_('ps:'+h.slice(0,16)+':'+Math.floor(Date.now()/3600000),10,3700);
  return lock_(()=>{
    const prior=payRows_('Pay_Submissions').find(x=>x.idempotency_key===idem);if(prior){const g=JSON.parse(prior.gateway_json||'{}');return {mode:'API',reference:prior.txn_ref,authorizationUrl:g.authorization_url||''};}
    const id=id_(),reference='HCPS'+id.replace(/-/g,'').slice(0,20).toUpperCase();
    const r=payPaystackFetch_('post','/transaction/initialize',{email,amount,currency:'GHS',reference,callback_url:s.portalUrl.replace(/#.*$/,''),metadata:{invoice_id:inv.invoice_id,invoice_no:inv.invoice_no,submission_id:id,custom_fields:[{display_name:'Invoice',variable_name:'invoice_no',value:inv.invoice_no}]}});
    if(r.code!==200||!r.body.status||!r.body.data||!/^https:\/\/checkout\.paystack\.com\//.test(r.body.data.authorization_url||''))fail_('RETRYABLE');
    payAdd_('Pay_Submissions',{submission_id:id,reference:payRef_(),invoice_id:inv.invoice_id,customer_id:inv.customer_id,channel:'PAYSTACK',amount_pesewas:amount,currency:'GHS',txn_ref:reference,txn_key:payKey_('PAYSTACK','',reference),idempotency_key:idem,status:'SUBMITTED',submitted_at:payNow_(),gateway_json:JSON.stringify({authorization_url:r.body.data.authorization_url})});
    return {mode:'API',reference,authorizationUrl:r.body.data.authorization_url};
  });
}
// Customer tells us a Paystack reference (after paying on the page, or after the API checkout redirect).
// This never credits by itself: it records the claim and then asks Paystack.
function payPaystackReport_(p){
  const {inv,h}=payContext_(p.token),ref=textField_(p.reference,100);if(!/^[A-Za-z0-9._=-]{6,100}$/.test(ref))fail_('INVALID_INPUT');
  payLimit_('pr:'+h.slice(0,16)+':'+Math.floor(Date.now()/3600000),15,3700);
  const sub=lock_(()=>{
    const all=payRows_('Pay_Submissions'),key=payKey_('PAYSTACK','',ref),mine=all.find(x=>x.txn_key===key&&x.invoice_id===inv.invoice_id);
    if(mine){if(mine.status==='SUBMITTED')payPatch_('Pay_Submissions','submission_id',mine.submission_id,{status:'PENDING_VERIFICATION'});return payOne_('Pay_Submissions','submission_id',mine.submission_id);}
    const other=all.find(x=>x.txn_key===key&&!['REJECTED','DUPLICATE'].includes(x.status)),amount=p.amountPesewas?payInt_(p.amountPesewas,100,100000000000):0;
    const row={submission_id:id_(),reference:payRef_(),invoice_id:inv.invoice_id,customer_id:inv.customer_id,channel:'PAYSTACK',amount_pesewas:amount,currency:'GHS',txn_ref:ref,txn_key:key,idempotency_key:p.idempotencyKey?payIdem_(p.idempotencyKey):'',submitted_at:payNow_(),status:other?'DUPLICATE':'PENDING_VERIFICATION',duplicate_of:other?other.submission_id:''};
    payAdd_('Pay_Submissions',row);return row;
  });
  if(sub.status==='PENDING_VERIFICATION'&&paySecret_()){try{payPaystackVerify_(sub.submission_id,{user_id:'SYSTEM'},true);}catch(e){}}
  const now=payOne_('Pay_Submissions','submission_id',sub.submission_id);return {reference:now.reference,status:now.status,statusText:PAY_STATUS_TEXT[now.status]};
}
// Server-side check against Paystack. Credits only when every check passes; anything doubtful goes to a person.
function payPaystackVerify_(submissionId,u,auto){
  if(!paySecret_())fail_('CONFLICT');const s0=payOne_('Pay_Submissions','submission_id',submissionId);if(s0.channel!=='PAYSTACK')fail_('INVALID_INPUT');if(!PAY_OPEN.includes(s0.status))return {status:s0.status};
  const r=payPaystackFetch_('get','/transaction/verify/'+encodeURIComponent(s0.txn_ref)),tx=r.body&&r.body.data,s=paySettings_(),problems=[];
  if(r.code!==200||!r.body.status||!tx)problems.push('Paystack has no transaction with this reference');
  else{
    if(tx.status!=='success')problems.push('Paystack status is '+tx.status);
    if(tx.reference!==s0.txn_ref)problems.push('reference mismatch');
    if(tx.currency!=='GHS')problems.push('currency '+tx.currency);
    if(!Number.isSafeInteger(tx.amount)||tx.amount<=0)problems.push('bad amount');
    if((s.environment==='LIVE')!==(tx.domain==='live'))problems.push('test/live mismatch');
  }
  return lock_(()=>{
    const sub=payOne_('Pay_Submissions','submission_id',submissionId);if(!PAY_OPEN.includes(sub.status))return {status:sub.status};
    const inv=payOne_('Pay_Invoices','invoice_id',sub.invoice_id);
    if(tx&&!problems.length){
      const md=tx.metadata&&typeof tx.metadata==='object'?tx.metadata:{},fields=Array.isArray(md.custom_fields)?md.custom_fields:[];
      const linked=md.invoice_id?md.invoice_id===inv.invoice_id&&md.submission_id===sub.submission_id:fields.some(f=>f&&String(f.value||'').toUpperCase().replace(/\s+/g,'').includes(String(inv.invoice_no).toUpperCase()));
      if(!linked)problems.push('payment is not tagged with invoice '+inv.invoice_no);
      if(payRows_('Pay_Submissions').some(x=>x.submission_id!==sub.submission_id&&x.txn_key===sub.txn_key&&['VERIFIED','REVERSED','REFUNDED'].includes(x.status)))problems.push('already credited');
    }
    const gw=tx?{status:tx.status,amount:tx.amount,currency:tx.currency,paid_at:tx.paid_at||tx.paidAt||'',channel:tx.channel||'',domain:tx.domain||'',id:tx.id||''}:{http:r.code};
    if(problems.length){const ch={gateway_json:JSON.stringify(gw),review_note:'Paystack check: '+problems.join('; ')};if(!(auto&&!tx))ch.status='UNDER_REVIEW'; // not found yet on an automatic run: keep waiting
    payPatch_('Pay_Submissions','submission_id',sub.submission_id,ch);payAudit_(u.user_id,'PAYSTACK_CHECK_FAILED',sub.submission_id,undefined,{problems});return {status:ch.status||sub.status,problems};}
    return payCredit_(sub,inv,tx.amount,'PAYSTACK_API','Verified with Paystack API (txn '+(tx.id||'')+')',[{invoiceId:inv.invoice_id,amountPesewas:tx.amount}],u,JSON.stringify(gw));
  });
}
// Time-driven job. Safe to run any time: it only re-checks open Paystack claims, one run per 4 minutes.
function payReconcileJob(){
  if(!paySecret_())return {checked:0};const c=CacheService.getScriptCache();if(c.get('pay:reconcile'))return {checked:0,throttled:true};c.put('pay:reconcile','1',240);
  const cutoff=Date.now()-14*86400000,open=payRows_('Pay_Submissions').filter(x=>x.channel==='PAYSTACK'&&['SUBMITTED','PENDING_VERIFICATION'].includes(x.status)&&Date.parse(x.submitted_at)>cutoff).slice(0,40);
  let verified=0;for(const s of open){try{if(payPaystackVerify_(s.submission_id,{user_id:'SYSTEM'},true).status==='VERIFIED')verified++;}catch(e){console.log('reconcile '+s.reference+': '+e.message);}}
  return {checked:open.length,verified};
}
// Run once from the editor to schedule payReconcileJob every 15 minutes. Idempotent and throttled,
// because public (non-underscore) functions can also be called from the web page.
function payInstallTrigger(){const c=CacheService.getScriptCache();if(c.get('pay:trigger'))return 'already scheduled recently';for(const t of ScriptApp.getProjectTriggers())if(t.getHandlerFunction()==='payReconcileJob')ScriptApp.deleteTrigger(t);ScriptApp.newTrigger('payReconcileJob').timeBased().everyMinutes(15).create();c.put('pay:trigger','1',3600);return 'payReconcileJob scheduled every 15 minutes';}

/* ---------- finance verification ---------- */
// Must be called inside lock_. Creates allocations, marks VERIFIED, issues receipt, notifies.
function payCredit_(sub,inv,confirmed,method,note,allocations,u,gatewayJson){
  if(sub.status==='VERIFIED')fail_('CONFLICT');const allocs=payRows_('Pay_Allocations');if(allocs.some(a=>a.submission_id===sub.submission_id))fail_('CONFLICT');
  if(payRows_('Pay_Submissions').some(x=>x.submission_id!==sub.submission_id&&x.txn_key===sub.txn_key&&['VERIFIED','REVERSED','REFUNDED'].includes(x.status)))fail_('CONFLICT');
  const plan=(allocations&&allocations.length?allocations:[{invoiceId:inv.invoice_id,amountPesewas:confirmed}]).map(a=>({inv:payOne_('Pay_Invoices','invoice_id',a.invoiceId),amount:payInt_(a.amountPesewas,1,100000000000)}));
  if(plan.reduce((s,a)=>s+a.amount,0)!==confirmed||new Set(plan.map(a=>a.inv.invoice_id)).size!==plan.length||plan.some(a=>a.inv.status==='CANCELLED'||String(a.inv.customer_phone)!==String(inv.customer_phone)))fail_('INVALID_INPUT');
  const now=payNow_();
  for(const a of plan)payAdd_('Pay_Allocations',{allocation_id:id_(),submission_id:sub.submission_id,invoice_id:a.inv.invoice_id,amount_pesewas:a.amount,kind:'ALLOCATION',reason:note,created_at:now,created_by:u.user_id});
  const ch={status:'VERIFIED',reviewed_by:u.user_id,reviewed_at:now,verification_method:method,verified_pesewas:confirmed,review_note:note};if(gatewayJson)ch.gateway_json=gatewayJson;
  payPatch_('Pay_Submissions','submission_id',sub.submission_id,ch);
  for(const a of plan)payRefreshStatus_(a.inv.invoice_id);
  payAudit_(u.user_id,'PAYMENT_VERIFIED',sub.submission_id,{status:sub.status},{method,confirmed,allocations:plan.map(a=>({invoice_no:a.inv.invoice_no,amount:a.amount}))});
  const receipts=plan.map(a=>payIssueReceipt_(Object.assign({},sub,ch),a.inv,a.amount,u));
  try{payNotifyVerified_(inv,receipts[0],confirmed);}catch(e){console.log('notify: '+e.message);}
  return {status:'VERIFIED',verifiedPesewas:confirmed,receipts:receipts.map(r=>r.receipt_no),invoice:payTotals_(payOne_('Pay_Invoices','invoice_id',inv.invoice_id))};
}
function paySubVerify_(p,u){
  if(!PAY_METHODS.includes(p.method))fail_('INVALID_INPUT');const confirmed=payInt_(p.confirmedPesewas,1,100000000000),note=textField_(p.note,500);
  return lock_(()=>{const sub=payOne_('Pay_Submissions','submission_id',p.submissionId);if(!PAY_OPEN.includes(sub.status))fail_('CONFLICT');
    if(sub.channel==='PAYSTACK'&&paySecret_()&&u.role!=='OWNER')fail_('FORBIDDEN'); // with API available, only the owner may override by hand
    if(p.method==='PAYSTACK_API')fail_('INVALID_INPUT'); // API verification goes through pay.sub.paystackVerify only
    return payCredit_(sub,payOne_('Pay_Invoices','invoice_id',sub.invoice_id),confirmed,p.method,note,p.allocations,u);});
}
// Notes are internal unless toCustomer: then shown on the customer's payment page.
function paySubSet_(p,u,status,needNote,toCustomer){let note=needNote?textField_(p.note,500):textField_(p.note||'',500,false);if(note&&toCustomer)note='Customer: '+note;return lock_(()=>{const sub=payOne_('Pay_Submissions','submission_id',p.submissionId);if(!PAY_OPEN.includes(sub.status)&&!(status==='UNDER_REVIEW'&&sub.status==='UNDER_REVIEW'))fail_('CONFLICT');const ch={status,reviewed_by:u.user_id,reviewed_at:payNow_()};if(note)ch.review_note=note;if(status==='DUPLICATE'){const d=payOne_('Pay_Submissions','submission_id',p.duplicateOf);if(d.submission_id===sub.submission_id)fail_('INVALID_INPUT');ch.duplicate_of=d.submission_id;}payPatch_('Pay_Submissions','submission_id',sub.submission_id,ch);payAudit_(u.user_id,'PAYMENT_'+status,sub.submission_id,{status:sub.status},ch);return {submissionId:sub.submission_id,status};});}
// Reversal/refund: never deletes; writes negative allocations linked to the originals.
function paySubUnwind_(p,u,kind){
  const reason=textField_(p.reason,500);return lock_(()=>{const sub=payOne_('Pay_Submissions','submission_id',p.submissionId);if(sub.status!=='VERIFIED')fail_('CONFLICT');
    const mine=payRows_('Pay_Allocations').filter(a=>a.submission_id===sub.submission_id),byInv={};for(const a of mine)byInv[a.invoice_id]=(byInv[a.invoice_id]||0)+Number(a.amount_pesewas);
    const live=Object.entries(byInv).filter(([,v])=>v>0),total=live.reduce((s,[,v])=>s+v,0);let amount=kind==='REVERSAL'?total:payInt_(p.amountPesewas,1,total);const now=payNow_();
    for(const [invoiceId,v] of live){if(amount<=0)break;const take=Math.min(v,amount);amount-=take;payAdd_('Pay_Allocations',{allocation_id:id_(),submission_id:sub.submission_id,invoice_id:invoiceId,amount_pesewas:-take,kind,reason,created_at:now,created_by:u.user_id,related_id:sub.submission_id});payRefreshStatus_(invoiceId);}
    const left=payRows_('Pay_Allocations').filter(a=>a.submission_id===sub.submission_id).reduce((s,a)=>s+Number(a.amount_pesewas),0),status=kind==='REVERSAL'?'REVERSED':(left<=0?'REFUNDED':'VERIFIED');
    payPatch_('Pay_Submissions','submission_id',sub.submission_id,{status,review_note:String(sub.review_note||'')+' | '+kind+': '+reason});payAudit_(u.user_id,'PAYMENT_'+kind,sub.submission_id,{status:sub.status},{status,remaining:left});return {submissionId:sub.submission_id,status,remainingPesewas:left};});
}

/* ---------- receipts ---------- */
function payReceiptHtml_(r,inv,sub,t){
  const e=s=>String(s===undefined||s===null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),g=n=>'GHS '+(Number(n)/100).toLocaleString('en-GH',{minimumFractionDigits:2,maximumFractionDigits:2}),s=paySettings_();
  let logo='';try{logo=brandLogo_();}catch(x){logo='';}
  return '<html><head><style>body{font-family:Arial,sans-serif;color:#071B31;margin:36px}header{display:flex;align-items:center;gap:16px;border-bottom:4px solid #F5B91B;padding-bottom:12px}header img{width:72px;height:72px}h1{font-size:22px;margin:0}table{width:100%;border-collapse:collapse;margin-top:18px}td{padding:8px;border-bottom:1px solid #CFDAE6}td:first-child{color:#44566B;width:45%}.amt{font-size:20px;font-weight:bold;color:#075CAA}footer{margin-top:28px;font-size:11px;color:#44566B}</style></head><body>'+
  '<header>'+(logo?'<img src="'+logo+'">':'')+'<div><h1>Official Payment Receipt</h1><div>Hover Consult</div></div></header><table>'+
  [['Receipt number',r.receipt_no],['Date issued',Utilities.formatDate(new Date(r.issued_at),'Africa/Accra','d MMM yyyy, HH:mm')],['Customer',inv.customer_name],['Invoice / order',inv.invoice_no],['Description',inv.description],['Amount received','<span class="amt">'+g(r.amount_pesewas)+'</span>'],['Payment channel',{PAYSTACK:'Paystack (online)',BANK:'Bank transfer / deposit',MOMO:'Mobile Money'}[sub.channel]||sub.channel],['Transaction reference',sub.txn_ref],['Payment date',sub.paid_on||String(sub.reviewed_at||'').slice(0,10)],['Invoice total',g(t.totalPesewas)],['Verified payments to date',g(t.verifiedPesewas)],['Outstanding balance',g(Math.max(0,t.balancePesewas))]]
  .map(([k,v])=>'<tr><td>'+e(k)+'</td><td>'+(String(v).indexOf('<span')===0?v:e(v))+'</td></tr>').join('')+
  '</table><footer>This receipt was issued after Hover Consult finance verified the payment. '+e(s.website)+' · '+e(s.supportPhone)+' · WhatsApp '+e(s.whatsapp)+'</footer></body></html>';
}
function payIssueReceipt_(sub,inv,amount,u){
  const t=payTotals_(payOne_('Pay_Invoices','invoice_id',inv.invoice_id)),row={receipt_id:id_(),receipt_no:paySeq_('RCT'),submission_id:sub.submission_id,invoice_id:inv.invoice_id,amount_pesewas:amount,issued_at:payNow_(),issued_by:u.user_id};
  try{const pdf=Utilities.newBlob(payReceiptHtml_(row,inv,sub,t),'text/html','r.html').getAs('application/pdf').setName(row.receipt_no+'.pdf');
    const root=DriveApp.getFolderById(prop_('DRIVE_ROOT_ID'));if(root.getSharingAccess()!==DriveApp.Access.PRIVATE)fail_('FORBIDDEN');
    const f=folderChild_(folderChild_(folderChild_(root,'Finance'),'Receipts'),Utilities.formatDate(new Date(),'Africa/Accra','yyyy')).createFile(pdf);f.setSharing(DriveApp.Access.PRIVATE,DriveApp.Permission.NONE);row.drive_file_id=f.getId();}
  catch(e){console.log('receipt pdf: '+e.message);} // number is still reserved; staff can regenerate the PDF
  payAdd_('Pay_Receipts',row);return row;
}
function payReceiptPdf_(r){
  const inv=payOne_('Pay_Invoices','invoice_id',r.invoice_id),sub=payOne_('Pay_Submissions','submission_id',r.submission_id);
  if(!r.drive_file_id){return Utilities.newBlob(payReceiptHtml_(r,inv,sub,payTotals_(inv)),'text/html','r.html').getAs('application/pdf');}
  return DriveApp.getFileById(r.drive_file_id).getBlob();
}
function payCustomerReceipt_(p){const {inv}=payContext_(p.token);const r=payRows_('Pay_Receipts').find(x=>x.receipt_no===p.receiptNo&&x.invoice_id===inv.invoice_id);if(!r)fail_('NOT_FOUND');const sub=payOne_('Pay_Submissions','submission_id',r.submission_id);if(!['VERIFIED','REFUNDED'].includes(sub.status))fail_('NOT_FOUND');return {receiptNo:r.receipt_no,mimeType:'application/pdf',base64:Utilities.base64Encode(payReceiptPdf_(r).getBytes())};}

/* ---------- notifications (best effort; never block money logic) ---------- */
function payStaffEmails_(){return [prop_('OWNER_EMAIL')].concat(String(paySettings_().notifyEmails||'').split(',')).filter(Boolean).filter((e,i,a)=>a.indexOf(e)===i);}
function payNotify_(to,subject,body,attachments){try{if(!to||!to.length)return;MailApp.sendEmail({to:to.join(','),subject,body,attachments:attachments||[],name:'Hover Consult'});}catch(e){console.log('mail: '+e.message);}}
function payNotifyVerified_(inv,receipt,amount){
  const t=payTotals_(payOne_('Pay_Invoices','invoice_id',inv.invoice_id)),msg='Payment of GHS '+(amount/100).toFixed(2)+' for '+inv.invoice_no+' has been verified. Receipt '+receipt.receipt_no+'. Verified to date: GHS '+(t.verifiedPesewas/100).toFixed(2)+'. Outstanding: GHS '+(Math.max(0,t.balancePesewas)/100).toFixed(2)+'.';
  let pdf=[];try{pdf=[payReceiptPdf_(receipt)];}catch(e){pdf=[];}
  if(inv.customer_email)payNotify_([inv.customer_email],'Hover Consult payment receipt '+receipt.receipt_no,'Dear '+inv.customer_name+',\n\n'+msg+'\n\nThank you,\nHover Consult',pdf);
  payNotify_(payStaffEmails_(),'Verified: '+inv.invoice_no+' '+receipt.receipt_no,msg);
}

/* ---------- staff read models ---------- */
function paySubView_(x,invs){const inv=invs.find(i=>i.invoice_id===x.invoice_id)||{};return {submissionId:x.submission_id,reference:x.reference,invoiceId:x.invoice_id,invoiceNo:inv.invoice_no,customerName:inv.customer_name,customerPhone:String(inv.customer_phone||''),channel:x.channel,accountId:x.account_id,amountPesewas:Number(x.amount_pesewas||0),verifiedPesewas:Number(x.verified_pesewas||0),txnRef:x.txn_ref,paidOn:x.paid_on,senderName:x.sender_name,senderPhone:String(x.sender_phone||''),remarks:x.remarks,hasEvidence:!!x.evidence_file_id,evidenceMime:x.evidence_mime,status:x.status,submittedAt:x.submitted_at,reviewedBy:x.reviewed_by,reviewedAt:x.reviewed_at,method:x.verification_method,note:x.review_note,duplicateOf:x.duplicate_of,gateway:x.gateway_json?JSON.parse(x.gateway_json):null};}
function payInvoiceView_(inv,allocs){return Object.assign({invoiceId:inv.invoice_id,invoiceNo:inv.invoice_no,customerName:inv.customer_name,customerPhone:String(inv.customer_phone),customerEmail:inv.customer_email,sourceType:inv.source_type,sourceRef:inv.source_ref,description:inv.description,depositBp:Number(inv.deposit_bp||0),gates:payGates_(inv),terms:inv.terms_text,dueAt:inv.due_at,issuedAt:inv.issued_at},payTotals_(inv,allocs));}
function paySummary_(){const subs=payRows_('Pay_Submissions'),invs=payRows_('Pay_Invoices').filter(i=>i.status!=='CANCELLED'),allocs=payRows_('Pay_Allocations');const t=invs.map(i=>payTotals_(i,allocs));return {pendingSubmissions:subs.filter(x=>['PENDING_VERIFICATION','UNDER_REVIEW'].includes(x.status)).length,openInvoices:t.filter(x=>x.balancePesewas>0).length,outstandingPesewas:t.reduce((s,x)=>s+Math.max(0,x.balancePesewas),0),verifiedPesewas:t.reduce((s,x)=>s+x.verifiedPesewas,0),accountsPending:payRows_('Pay_Accounts').filter(a=>a.status==='PENDING_APPROVAL').length,settings:paySettingsView_()};}

/* ---------- routing ---------- */
// Public channel: doPost {channel:'pay', operation, payload}. Token-scoped; no staff data.
function payHandle_(raw){
  try{
    if(!raw||typeof raw.operation!=='string'||raw.operation.length>40)fail_('INVALID_INPUT');
    const p=raw.payload||{};if(typeof p!=='object'||Array.isArray(p)||JSON.stringify(p).length>(raw.operation==='pay.submitEvidence'?7400000:20000))fail_('INVALID_INPUT');
    payLimit_('g:'+Math.floor(Date.now()/60000),600,120);
    switch(raw.operation){
      case 'pay.view':return {success:true,data:payView_(p)};
      case 'pay.submitEvidence':return {success:true,data:paySubmitEvidence_(p)};
      case 'pay.paystackStart':return {success:true,data:payPaystackStart_(p)};
      case 'pay.paystackReport':return {success:true,data:payPaystackReport_(p)};
      case 'pay.receipt':return {success:true,data:payCustomerReceipt_(p)};
      default:fail_('NOT_FOUND');
    }
  }catch(e){const code=String(e.message);return {success:false,error:{code:['INVALID_INPUT','NOT_FOUND','CONFLICT','RETRYABLE','UNAUTHORIZED'].includes(code)?code:'INTERNAL'}};}
}
// Staff console (route_ via nativeCall or signed envelope).
function payAdminRoute_(r){
  const p=r.payload||{},fin=()=>requireRole_(r.identity,PAY_FINANCE),owner=()=>requireRole_(r.identity,['OWNER']);
  switch(r.operation){
    case 'pay.summary':fin();return paySummary_();
    case 'pay.settings.get':fin();return paySettingsView_();
    case 'pay.settings.save':{const u=owner();return lock_(()=>paySettingsSave_(p,u));}
    case 'pay.accounts.list':fin();return payRows_('Pay_Accounts').map(a=>payAccountView_(a,true));
    case 'pay.accounts.add':return payAccountAdd_(p,owner());
    case 'pay.accounts.approve':return payAccountApprove_(p,owner());
    case 'pay.accounts.deactivate':return payAccountDeactivate_(p,owner());
    case 'pay.accounts.setDefault':return payAccountDefault_(p,owner());
    case 'pay.invoice.create':return payInvoiceCreate_(p,fin());
    case 'pay.invoice.list':{fin();const allocs=payRows_('Pay_Allocations');return payRows_('Pay_Invoices').slice(-300).reverse().map(i=>Object.assign(payInvoiceView_(i,allocs),{status:i.status==='CANCELLED'?'CANCELLED':payTotals_(i,allocs).status}));}
    case 'pay.invoice.read':{fin();const inv=payOne_('Pay_Invoices','invoice_id',p.invoiceId),invs=payRows_('Pay_Invoices');return Object.assign(payInvoiceView_(inv),{submissions:payRows_('Pay_Submissions').filter(x=>x.invoice_id===inv.invoice_id).map(x=>paySubView_(x,invs)),allocations:payRows_('Pay_Allocations').filter(a=>a.invoice_id===inv.invoice_id),receipts:payRows_('Pay_Receipts').filter(x=>x.invoice_id===inv.invoice_id).map(x=>({receiptNo:x.receipt_no,amountPesewas:Number(x.amount_pesewas),issuedAt:x.issued_at})),links:payRows_('Pay_Links').filter(l=>l.invoice_id===inv.invoice_id).map(l=>({linkId:l.link_id,createdAt:l.created_at,expiresAt:l.expires_at,revokedAt:l.revoked_at})),gateStatus:PAY_STAGES.map(s=>payGate_(inv.invoice_id,s))});}
    case 'pay.invoice.cancel':return payInvoiceCancel_(p,owner());
    case 'pay.link.issue':return payLinkIssue_(p,fin());
    case 'pay.link.revoke':return payLinkRevoke_(p,fin());
    case 'pay.gate':fin();return payGate_(p.invoiceId,p.stage);
    case 'pay.sub.list':{fin();if(p.status&&!PAY_SUB_STATUSES.includes(p.status))fail_('INVALID_INPUT');const invs=payRows_('Pay_Invoices');return payRows_('Pay_Submissions').filter(x=>!p.status||x.status===p.status).slice(-300).reverse().map(x=>paySubView_(x,invs));}
    case 'pay.sub.evidence':{const u=fin();const x=payOne_('Pay_Submissions','submission_id',p.submissionId);if(!x.evidence_file_id)fail_('NOT_FOUND');payAudit_(u.user_id,'EVIDENCE_VIEWED',x.submission_id);return {mimeType:x.evidence_mime,base64:Utilities.base64Encode(DriveApp.getFileById(x.evidence_file_id).getBlob().getBytes())};}
    case 'pay.sub.review':return paySubSet_(p,fin(),'UNDER_REVIEW',false);
    case 'pay.sub.requestEvidence':return paySubSet_(p,fin(),'UNDER_REVIEW',true,true);
    case 'pay.sub.reject':return paySubSet_(p,fin(),'REJECTED',true);
    case 'pay.sub.flagDuplicate':return paySubSet_(p,fin(),'DUPLICATE',true);
    case 'pay.sub.verify':return paySubVerify_(p,fin());
    case 'pay.sub.paystackVerify':return payPaystackVerify_(p.submissionId,fin(),false);
    case 'pay.sub.reverse':return paySubUnwind_(p,owner(),'REVERSAL');
    case 'pay.sub.refund':return paySubUnwind_(p,owner(),'REFUND');
    case 'pay.receipt.get':{fin();const r=payRows_('Pay_Receipts').find(x=>x.receipt_no===p.receiptNo);if(!r)fail_('NOT_FOUND');return {receiptNo:r.receipt_no,mimeType:'application/pdf',base64:Utilities.base64Encode(payReceiptPdf_(r).getBytes())};}
    default:fail_('NOT_IMPLEMENTED');
  }
}
