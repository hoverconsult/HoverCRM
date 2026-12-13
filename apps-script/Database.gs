function db_(){return SpreadsheetApp.openById(prop_('SHEET_ID'));}
function pricingDb_(){return SpreadsheetApp.openById(prop_('PRICING_SHEET_ID'));}
function sheet_(name){if(!Object.prototype.hasOwnProperty.call(SCHEMA,name))fail_('INVALID_INPUT');const s=db_().getSheetByName(name);if(!s)fail_('SCHEMA_MISMATCH');return s;}
function headers_(s,expected){const actual=s.getRange(1,1,1,Math.max(s.getLastColumn(),expected.length)).getValues()[0];if(JSON.stringify(actual)!==JSON.stringify(expected))fail_('SCHEMA_MISMATCH');}
function records_(name){const s=sheet_(name);headers_(s,SCHEMA[name]);return s.getDataRange().getValues().slice(1).filter(r=>r.some(v=>v!=='' )).map(r=>Object.fromEntries(SCHEMA[name].map((k,i)=>[k,r[i]]))).filter(r=>r.company_id===company_());}
function safeCell_(v){if(typeof v==='string'&&/^[\s]*[=+@-]/.test(v))return "'"+v;return v;}
function append_(name,row){const keys=SCHEMA[name];if(!keys||row.company_id!==company_()||Object.keys(row).some(k=>!keys.includes(k)))fail_('INVALID_INPUT');const s=sheet_(name);headers_(s,keys);s.appendRow(keys.map(k=>safeCell_(row[k]===undefined?'':row[k])));}
function lock_(fn){const l=LockService.getScriptLock();if(!l.tryLock(15000))fail_('RETRYABLE');try{return fn();}finally{l.releaseLock();}}
