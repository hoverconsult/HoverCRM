// quotePdf_: invoice-layout HTML, property address lookup, download payload, Drive fallback folder.
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const T={Quote_Revisions:[{revision_id:'fd178151-aaaa',quote_id:'b7345cba',revision_no:1,materials:7045000,installation:650000,discount_total:545000,tax:0,total:7150000,expires_at:'2026-12-31T00:00:00Z',status:'DRAFT'}],
 Quotations:[{quote_id:'b7345cba',customer_id:'c1',property_id:'p1',status:'DRAFT'}],Customers:[{customer_id:'c1',name:'Ransford Mensah',phone_e164:'+233244000000',email:''}],
 Properties:[{property_id:'p1',customer_id:'c1',address:'P.O Box AF1828 Adenta Flats, Accra',ghana_post_gps:'GM-064-7076'}],
 Quote_Items:[{revision_id:'fd178151-aaaa',sku:'INV-10K',description:'Hybrid inverter 10kW',category:'Inverter',quantity:1,unit_price:1200000,net_amount:1200000},{revision_id:'fd178151-aaaa',sku:'PV-630',description:'Solar Panels <630W>',category:'PV Array',quantity:10,unit_price:140000,net_amount:1400000}],Documents:[]};
let html='',folders=[],props={};
const ctx={JSON,Date,Math,String,Number,console,fail_:x=>{throw Error(x)},prop_:k=>props[k]||'',records_:t=>T[t],one_:(t,k,v)=>{const r=T[t].find(x=>x[k]===v);if(!r)throw Error('NOT_FOUND');return r},add_:(t,o)=>(T[t].push(o),o),id_:()=>'doc1',brandLogo_:()=>'data:image/png;base64,AAAA',
 Utilities:{newBlob:(s)=>{html=s;const b={getAs:()=>b,setName:n=>(b.name=n,b),getBytes:()=>[37,80,68,70]};return b},base64Encode:b=>Buffer.from(b).toString('base64')},
 DriveApp:{getFolderById:id=>{if(id!=='root-ok')throw Error('bad id');return folder('root')},getFoldersByName:()=>({hasNext:()=>false}),createFolder:n=>folder(n)}};
function folder(n){folders.push(n);return {createFile:b=>({getId:()=>'file1',getUrl:()=>'https://drive.google.com/file/d/file1/view'})}}
vm.createContext(ctx);vm.runInContext(fs.readFileSync('apps-script/Communications.gs','utf8'),ctx);
const d=ctx.quotePdf_({revisionId:'fd178151-aaaa'},{user_id:'u1'});
assert.equal(d.url,'https://drive.google.com/file/d/file1/view');assert.equal(d.pdfBase64,'JVBERg==');assert.match(d.fileName,/^Quotation-HC-Q-FD178151-R1-Ransford-Mensah\.pdf$/);
assert.deepEqual(folders,['Hover Consult Quotations'],'missing DRIVE_ROOT_ID falls back to a My Drive folder');
for(const s of ['QUOTATION','BILL TO','Ransford Mensah','P.O Box AF1828 Adenta Flats, Accra','+233244000000','GH\u00a271,500.00','GH\u00a212,000.00','GH\u00a214,000.00','Installation Services','(GH\u00a25,450.00)','Subtotal:','Ecobank Ghana LTD: 1441002086386','Stanbic Bank PLC: 9040006391669','GCB Bank PLC: 1471180000012','GM-064-7076','+233244358113','Solarmallgh.com','Engineering approval required.','December 31, 2026','Solar Panels &lt;630W&gt;'])assert.ok(html.includes(s),'missing '+s);
assert.ok(!html.includes('Tax:'),'zero tax hidden');assert.ok(!/display:\s*flex/.test(html),'converter-safe CSS only');
// accepted revision becomes an INVOICE; DRIVE_ROOT_ID used when valid
T.Quotations[0].status='ACCEPTED';T.Quotations[0].accepted_revision_id='fd178151-aaaa';props.DRIVE_ROOT_ID='root-ok';folders=[];
const inv=ctx.quotePdf_({revisionId:'fd178151-aaaa'},{});assert.match(inv.fileName,/^Invoice-HC-INV-/);assert.ok(html.includes('>INVOICE<')&&html.includes('Payment Due:'));assert.deepEqual(folders,['root']);
T.Quote_Revisions[0].status='BUILDING';assert.throws(()=>ctx.quotePdf_({revisionId:'fd178151-aaaa'},{}),/CONFLICT/);
assert.equal(ctx.quoteMoney_(7045000),'GH\u00a270,450.00');assert.equal(ctx.quoteMoney_(5),'GH\u00a20.05');
if(process.env.QUOTE_HTML_OUT)fs.writeFileSync(process.env.QUOTE_HTML_OUT,html);
console.log('quote-pdf tests passed');
