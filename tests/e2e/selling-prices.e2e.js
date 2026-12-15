// Staff console: Packages & pricing > Selling prices (owner edits markups/fixed prices; supervisor read-only; others hidden).
const {chromium}=require('playwright'),fs=require('fs'),assert=require('assert');
(async()=>{const b=await chromium.launch();const errs=[],calls=[];
const table={version:'1.0.0',computedAt:'2026-12-15T23:00:00Z',settings:{standardMarkup:0.25,minMarkup:0.15,skuMarkup:{},fixedPrices:{'HC-INV-12K48':15000},costBasis:'LATEST',showPackagePrices:false},rates:{installation:0.1},
 rows:[{sku:'HC-INV-5K48',item:'5kW 48V hybrid inverter',unit:'Unit',sellingGhs:7250,source:'SUPPLIER_COST',alerts:[],costPesewas:580000,supplier:'Menshark <b>',supplierOffers:2,costUpdatedAt:'2026-12-15T10:00:00Z',markup:0.25,markupSource:'STANDARD',formulaGhs:7250,minimumGhs:6670,fixedGhs:null,actualMarkup:0.25},
  {sku:'HC-INV-12K48',item:'12kW inverter',unit:'Unit',sellingGhs:15000,source:'OWNER_FIXED',alerts:['FIXED_BELOW_MINIMUM_MARKUP'],costPesewas:1400000,supplier:'Menshark',supplierOffers:1,costUpdatedAt:'2026-12-15T10:00:00Z',markup:0.25,markupSource:'STANDARD',formulaGhs:17500,minimumGhs:16100,fixedGhs:15000,actualMarkup:0.0714},
  {sku:'HC-PV-600',item:'600W panel',unit:'Unit',sellingGhs:1300,source:'CATALOGUE',alerts:[],costPesewas:null,supplier:'',supplierOffers:0,costUpdatedAt:'',markup:0.25,markupSource:'STANDARD',formulaGhs:null,minimumGhs:null,fixedGhs:null,actualMarkup:null}],
 packages:{total:168,priced:0,list:[]}};
async function open(role){const p=await b.newPage({viewport:{width:1300,height:1000},deviceScaleFactor:2});p.on('pageerror',e=>errs.push(e.message));await p.exposeFunction('logCall',x=>calls.push(JSON.parse(x)));
 const mock=`<script>const ROLE=${JSON.stringify(role)},TABLE=${JSON.stringify(table)};
 window.google={script:{run:new Proxy({},{get(t,k){if(k==='withSuccessHandler')return s=>({withFailureHandler:f=>new Proxy({},{get(_,name){return (...a)=>{setTimeout(()=>{if(name==='nativeLogin')s({session:'x'.repeat(43),role:ROLE});else if(name==='nativeCall'){const [op,pl]=a;logCall(JSON.stringify([op,pl]));const d=op==='price.table'?TABLE:op==='price.export'?{filename:'selling_prices_2026-12-15.csv',csv:'sku\\n'}:op==='price.publish'?{sellingPrices:3,packagePrices:168}:op==='catalog.list'?[]:{};s({success:true,data:d})}else s({})},5)}}})})}})}};</script>`;
 await p.setContent(fs.readFileSync('apps-script/Index.html','utf8').replace('<head>','<head>'+mock));await p.fill('#email','x@x.com');await p.fill('#key','k');await p.click('#login');await p.click('[data-nav=packages]');return p}
// owner
let p=await open('OWNER');await p.waitForSelector('#prcard:not([hidden]) #prtable tbody tr');
assert.equal(await p.inputValue('#prstd'),'25');assert.equal(await p.inputValue('#prmin'),'15');
const txt=await p.textContent('#prtable');assert(txt.includes('GHS 7,250')&&txt.includes('GHS 5,800')&&txt.includes('Fixed by owner')&&txt.includes('below the minimum markup'));
assert((await p.innerHTML('#prtable')).includes('Menshark &lt;b&gt;'),'escaped');
assert((await p.textContent('#prsum')).includes('1 items priced from supplier costs, 1 fixed by you, 1 from the current price list'));
await p.fill('#prstd','30');await p.fill('[aria-label="Markup for HC-PV-600"]','20');await p.fill('[aria-label="Fixed price for HC-INV-12K48"]','');await p.check('#prshow');
await p.screenshot({path:process.env.SHOT||'/tmp/selling-prices.png',fullPage:false});
await p.click('#prsave');await p.waitForFunction(()=>document.getElementById('prmsg').textContent.startsWith('Saved'));
const save=calls.find(c=>c[0]==='price.settings.save')[1];
assert.deepEqual(save,{standardMarkupPct:30,minMarkupPct:15,costBasis:'LATEST',showPackagePrices:true,skuMarkupPct:{'HC-PV-600':20},fixedPricesGhs:{'HC-INV-12K48':null}});
await p.click('#prpublish');await p.waitForFunction(()=>document.getElementById('prmsg').textContent.includes('168 packages'));
await p.fill('#prq','panel');assert.equal(await p.locator('#prtable tbody tr').count(),1);
// supervisor: sees, cannot edit
p=await open('SUPERVISOR');await p.waitForSelector('#prcard:not([hidden]) #prtable tbody tr');
assert(await p.isDisabled('#prsave')&&await p.isDisabled('#prstd')&&await p.isDisabled('[aria-label="Markup for HC-PV-600"]'));
// technician: no costs at all
const before=calls.length;p=await open('TECHNICIAN');await p.waitForTimeout(300);assert(await p.isHidden('#prcard'));
assert(!calls.slice(before).some(c=>c[0]==='price.table'),'technician never requests costs');
assert.deepEqual(errs,[]);await b.close();console.log('PASS: selling prices panel (owner edits and saves markups/fixed prices, workbook update, search, supervisor read-only, technician hidden)');})().catch(e=>{console.error(e);process.exit(1)});
