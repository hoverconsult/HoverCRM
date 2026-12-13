// doPost: customer channel goes to the portal allowlist; everything else still needs a signed envelope.
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
let portal=0,verified=0;
const ctx={JSON,String,fail_:x=>{throw Error(x)},portalHandle_:r=>{portal++;return {success:true,data:{op:r.operation}}},verifyEnvelope_:()=>{verified++;throw Error('UNAUTHORIZED')},
ContentService:{createTextOutput:s=>({setMimeType:()=>JSON.parse(s)}),MimeType:{JSON:'json'}}};
vm.createContext(ctx);vm.runInContext(fs.readFileSync(path.join(__dirname,'..','apps-script','Router.gs'),'utf8'),ctx);
const post=o=>ctx.doPost({postData:{contents:JSON.stringify(o)}});
assert.equal(post({channel:'customer',operation:'portal.config'}).data.op,'portal.config');assert.equal(portal,1);assert.equal(verified,0);
const r=post({operation:'workspace.list',payload:{}});assert.equal(r.success,false);assert.equal(r.error.code,'UNAUTHORIZED');assert.equal(verified,1);assert.equal(portal,1);
assert.equal(ctx.doPost({postData:{contents:'not json'}}).success,false);
console.log('PASS: doPost routes customer channel to portal and keeps signed envelope for all other operations');
