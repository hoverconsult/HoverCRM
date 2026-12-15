// Native HTML service. All browser-callable methods explicitly authenticate or allowlist public operations.
function doGet(){return HtmlService.createHtmlOutputFromFile('Index').setTitle('Hover Consult Energy CRM').addMetaTag('viewport','width=device-width, initial-scale=1');}
function nativeRandom_(){return hmac_(Utilities.getUuid()+Utilities.getUuid()+Date.now(),prop_('TOKEN_SIGNING_SECRET'));}
function nativeSetup_(){
  provisionResources_(); const initialized=initializeSystem_(); const checks=runSystemDiagnostics_();
  if(Object.values(checks.checks).some(c=>!c.pass))throw Error('Diagnostics failed');
  const email=prop_('OWNER_EMAIL').trim().toLowerCase();
  const u=records_('Users').find(x=>x.email===email&&x.role==='OWNER'&&x.status==='ACTIVE');
  if(!u)fail_('FORBIDDEN');
  const key='nativeCredential:'+u.user_id, props=PropertiesService.getScriptProperties();
  let credential=null;
  lock_(()=>{if(!props.getProperty(key)){credential=nativeRandom_();props.setProperty(key,tokenHash_(credential));}});
  const result={initialized,checks,ownerEmail:email,initialAccessKey:credential,url:ScriptApp.getService().getUrl()};
  // The initial key is returned once to the editor operator, never to the public page.
  console.log(JSON.stringify(result));return result;
}
function nativeLogin(email,key){
  if(typeof email!=='string'||email.length>254||!nativeKeyShape_(key))fail_('UNAUTHORIZED');
  return lock_(()=>{const cache=CacheService.getScriptCache(),bucket='native-login:'+tokenHash_(email.trim().toLowerCase()),n=Number(cache.get(bucket)||0);if(n>=8)fail_('RETRYABLE');cache.put(bucket,String(n+1),300);
    const users=records_('Users').filter(u=>String(u.email).toLowerCase()===email.trim().toLowerCase()&&u.status==='ACTIVE');
    if(users.length!==1||!equal_(prop_('nativeCredential:'+users[0].user_id),tokenHash_(key)))fail_('UNAUTHORIZED');
    const u=users[0],session=nativeRandom_();cache.put('native-session:'+tokenHash_(session),JSON.stringify({id:u.user_id,credentialHash:tokenHash_(key),expires:Date.now()+1800000}),1800);return {session,role:u.role};});
}
function nativeIdentity_(session){if(typeof session!=='string'||!/^[-_a-zA-Z0-9]{43}$/.test(session))fail_('UNAUTHORIZED');const raw=CacheService.getScriptCache().get('native-session:'+tokenHash_(session));if(!raw)fail_('UNAUTHORIZED');const s=JSON.parse(raw);if(s.expires<=Date.now()||!equal_(s.credentialHash,prop_('nativeCredential:'+s.id)))fail_('UNAUTHORIZED');const u=one_('Users','user_id',s.id);if(u.status!=='ACTIVE')fail_('FORBIDDEN');return {email:u.email,email_verified:true,sub:u.identity_subject||'native:'+u.user_id};}
// Accepts the generated 43-character access key or an owner-chosen password (12-128 characters).
// Both are stored only as tokenHash_ (HMAC-SHA256) in Script Properties, never in the sheet.
function nativeKeyShape_(key){return typeof key==='string'&&key.length>=12&&key.length<=128&&!/[\u0000-\u001f\u007f]/.test(key);}
// Run once from the Apps Script editor to set a password you can remember.
// 1. Project Settings > Script properties: add SET_PASSWORD = your new password (12+ characters).
//    Optional: add SET_PASSWORD_EMAIL = a staff email to reset someone else (default: OWNER_EMAIL).
// 2. Select setPasswordFromProperty in the Run menu and click Run. The SET_PASSWORD* properties are then deleted.
// Safe if called from the web page: it takes no input and does nothing unless an editor set SET_PASSWORD.
function setPasswordFromProperty(){
  const props=PropertiesService.getScriptProperties(),pw=props.getProperty('SET_PASSWORD'),target=String(props.getProperty('SET_PASSWORD_EMAIL')||prop_('OWNER_EMAIL')).trim().toLowerCase();
  if(pw===null)throw Error('Add the script property SET_PASSWORD first (Project Settings > Script properties).');
  try{
    if(!nativeKeyShape_(pw))throw Error('Password must be 12 to 128 characters. Nothing was changed.');
    const users=records_('Users').filter(u=>String(u.email).trim().toLowerCase()===target&&u.status==='ACTIVE');
    if(users.length!==1)throw Error('No single ACTIVE user with email '+target+' in the Users sheet. Nothing was changed.');
    const u=users[0];lock_(()=>props.setProperty('nativeCredential:'+u.user_id,tokenHash_(pw)));
    audit_(u.user_id,'NATIVE_PASSWORD_SET',u.user_id);
    const msg='Password set for '+target+' ('+u.role+'). Sign in with this email and the password. Older keys and open sessions no longer work.';console.log(msg);return msg;
  }finally{props.deleteProperty('SET_PASSWORD');props.deleteProperty('SET_PASSWORD_EMAIL');}
}
function nativeLogout(session){if(typeof session==='string'&&session.length===43)CacheService.getScriptCache().remove('native-session:'+tokenHash_(session));return true;}
function nativeInvite(session,email,role){const identity=nativeIdentity_(session),actor=requireRole_(identity,['OWNER']);return lock_(()=>{email=textField_(email,254).toLowerCase();if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!['TECHNICIAN','WAREHOUSE','SUPERVISOR','FINANCE'].includes(role))fail_('INVALID_INPUT');if(records_('Users').some(x=>String(x.email).toLowerCase()===email))fail_('CONFLICT');const id=id_(),key=nativeRandom_();add_('Users',{user_id:id,email,role,status:'ACTIVE',identity_subject:'native:'+id,discount_limit_pct:0});PropertiesService.getScriptProperties().setProperty('nativeCredential:'+id,tokenHash_(key));audit_(actor.user_id,'NATIVE_STAFF_INVITE',id);return {email,role,accessKey:key};});}
function nativeCall(operation,payload,session){try{if(typeof operation!=='string'||JSON.stringify(payload||{}).length>2800000)fail_('INVALID_INPUT');const publicOps=['quote.calculate','config.public','quote.previewAcceptance','quote.accept','installation.previewHandover','installation.acceptHandover'];const identity=publicOps.includes(operation)?null:nativeIdentity_(session);const data=route_({operation,payload:payload||{},identity,requestId:id_()});return {success:true,data:JSON.parse(JSON.stringify(data))};}catch(e){return {success:false,error:{code:['INVALID_INPUT','UNAUTHORIZED','FORBIDDEN','CONFLICT','NOT_FOUND','RETRYABLE','NOT_IMPLEMENTED','INVALID_PRICE','SCHEMA_MISMATCH'].includes(e.message)?e.message:'INTERNAL'}};}}
