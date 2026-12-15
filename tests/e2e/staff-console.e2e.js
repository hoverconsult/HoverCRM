const {chromium}=require('playwright'),fs=require('fs'),assert=require('assert');
(async()=>{const b=await chromium.launch(),p=await b.newPage({viewport:{width:900,height:1000}});const errs=[];p.on('pageerror',e=>errs.push(e.message));
const calls=[];await p.exposeFunction('logCall',x=>calls.push(x));
const mock=`<script>
const rows={Portal_Requests:[{request_id:'r1',reference:'HC-R-261213-ABCDE',name:'Ama <b>x</b>',kind:'PACKAGE',status:'NEW',phone_e164:'233244358113',estimate_pesewas:5860400,package_id:'HC-2000-4H-BS',items_json:'[{"sku":"HC-PV-630","qty":6}]',feasibility_status:'PASS',created_at:'2026-12-13'}],Portal_Tickets:[{ticket_id:'t1',reference:'HC-T-261213-ABCDE',name:'Esi',status:'OPEN',priority:'EMERGENCY',category:'NO_POWER',description:'Smoke',phone_e164:'233551112222'}],Portal_Systems:[],Referral_Commissions:[{commission_id:'c1',referral_code:'HCAB12CD',request_reference:'HC-R-261213-ABCDE',basis_pesewas:5860400,commission_pct:5,commission_pesewas:293020,status:'PENDING'}],Referrers:[]};
window.google={script:{run:new Proxy({},{get(t,k){if(k==='withSuccessHandler')return s=>({withFailureHandler:f=>new Proxy({},{get(_,name){return (...a)=>{logCall(JSON.stringify([name,a.slice(0,2)]));setTimeout(()=>{if(name==='nativeLogin')s({session:'x'.repeat(43),role:a[0].startsWith('sup')?'SUPERVISOR':'OWNER'});else if(name==='nativeCall'){const [op,pl]=a;const d=op==='portal.summary'?{newRequests:1,openTickets:1,emergencyTickets:1,newSystems:0,referrers:1,pendingCommissionPesewas:293020,approvedCommissionPesewas:0,commissionPct:5}:op==='portal.adminList'?rows[pl.table]:op==='portal.ticketPhotos'?[{photoId:'p',mimeType:'image/png',base64:'iVBORw0KGgo=',uploadedAt:'now'}]:{ok:1};s({success:true,data:d})}else s({})},5)}}})})}})}};</script>`;
const html=fs.readFileSync('apps-script/Index.html','utf8').replace('<head>','<head>'+mock);
await p.setContent(html);await p.fill('#email','owner@x.com');await p.fill('#key','k');await p.click('#login');await p.click('[data-nav=portal]');await p.waitForSelector('#portal:not([hidden]) .prow');
assert((await p.textContent('#psum')).includes('1 new requests'));assert((await p.innerHTML('#plist')).includes('Ama &lt;b&gt;x&lt;/b&gt;'),'escaped');
await p.selectOption('.prow select','CONTACTED');await p.click('.prow .acts button');await p.waitForTimeout(50);
await p.click('[data-t=Portal_Tickets]');await p.waitForSelector('text=View photos');await p.click('text=View photos');await p.waitForSelector('#pphotos img');
await p.click('[data-t=Referral_Commissions]');await p.waitForSelector('#pcommission:not([hidden])');await p.fill('.prow input[type=number]','40000');await p.click('text=Save final sale value');await p.waitForTimeout(50);
await p.fill('#prate','4');await p.click('#psaverate');await p.waitForTimeout(50);
await p.screenshot({path:'/tmp/shots/console.png',fullPage:true});
const ops=calls.map(c=>JSON.parse(c)).filter(c=>c[0]==='nativeCall').map(c=>c[1][0]+(c[1][1]&&c[1][1].status?':'+c[1][1].status:'')+(c[1][1]&&c[1][1].basisPesewas?':'+c[1][1].basisPesewas:''));
for(const need of ['portal.updateStatus:CONTACTED','portal.ticketPhotos','portal.adjustCommission:4000000','portal.setCommission'])assert(ops.includes(need),need+' in '+ops);
// supervisor: no commission controls
const p2=await b.newPage();await p2.exposeFunction('logCall',()=>{});await p2.setContent(html);await p2.fill('#email','sup@x.com');await p2.fill('#key','k');await p2.click('#login');await p2.click('[data-nav=portal]');await p2.waitForSelector('.prow');await p2.click('[data-t=Referral_Commissions]');await p2.waitForTimeout(100);
assert.equal(await p2.locator('.prow select').count(),0);assert(await p2.isHidden('#pcommission'));
assert.deepEqual(errs,[]);console.log('PASS: staff console portal panel');await b.close()})().catch(e=>{console.error(e);process.exit(1)});
