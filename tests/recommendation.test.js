// Route 3 recommendation engine (Apps Script) must match the Python v2 package engine for all 168 configs,
// stay free of costs/margins, and validate input.
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const dir=path.join(__dirname,'..','apps-script');
const ctx={Math,Number,String,Object,Array,JSON,fail_:x=>{throw Error(x);}};
vm.createContext(ctx);
for(const f of ['RecommendationConfig.gs','Recommendation.gs'])vm.runInContext(fs.readFileSync(path.join(dir,f),'utf8'),ctx);
const csv=fs.readFileSync(path.join(__dirname,'..','engineering','out','packages_v2.csv'),'utf8').trim().split('\n');
function parse(line){const out=[];let cur='',q=false;for(const ch of line){if(ch==='"'){q=!q;continue;}if(ch===','&&!q){out.push(cur);cur='';}else cur+=ch;}out.push(cur);return out;}
const head=parse(csv[0]),rows=csv.slice(1).map(l=>Object.fromEntries(parse(l).map((v,i)=>[head[i],v])));
assert.equal(rows.length,168);
const fmt=(n,sku)=>`${n}× ${sku}`;
let mism=[];
for(const r of rows){
  const d=ctx.recommendDesign_(Number(r.load_w),Number(r.backup_h),r.type,null);
  const got={inv:fmt(1,d.inverter.sku),bat:fmt(d.battery.qty,d.battery.sku),pv:d.solar?fmt(d.solar.qty,d.solar.sku):'',status:d.status};
  const want={inv:r.inverter,bat:r.battery,pv:r.pv,status:r.engineering_status};
  if(JSON.stringify(got)!==JSON.stringify(want))mism.push([r.package_id,got,want]);
  assert.equal(ctx.recNearestPackageId_(Number(r.load_w),Number(r.backup_h),r.type),r.package_id);
}
if(mism.length)console.error(mism.slice(0,5));
assert.equal(mism.length,0,`${mism.length} configs differ from engineering/out/packages_v2.csv`);
// Customer-safe output
const out=JSON.stringify(ctx.portalRecommend_({loadW:3200,hours:7,type:'BS'}))+JSON.stringify(ctx.REC_CONFIG_||vm.runInContext('REC_CONFIG_',ctx));
assert.doesNotMatch(out,/cost|margin|supplier|markup|procure/i);
const r=ctx.portalRecommend_({loadW:3200,hours:7,type:'BS'});
assert.equal(r.packageId,'HC-3500-8H-BS');assert.equal(r.customerPrice,null);assert.ok(r.inverter.kw>=5);
// Validation
for(const bad of [{loadW:50,hours:4,type:'B'},{loadW:1000,hours:0,type:'B'},{loadW:1000,hours:4,type:'X'},{loadW:'abc',hours:4,type:'B'},{loadW:1000,hours:4,type:'BS',daytimeLoadKwh:-1}])
  assert.throws(()=>ctx.portalRecommend_(bad),/INVALID_INPUT/);
console.log('recommendation: 168/168 parity, customer-safe, validation OK');
