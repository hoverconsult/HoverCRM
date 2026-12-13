const VERSION='0.9.1-audited-staging';
function prop_(k){return PropertiesService.getScriptProperties().getProperty(k)||'';}
function company_(){return prop_('COMPANY_ID')||'HC';}
function fail_(code){throw new Error(code);}
function config_(){return {version:VERSION,companyId:company_(),name:prop_('APP_NAME')||'Hover Consult Energy CRM',currency:'GHS',timezone:'Africa/Accra',phone:prop_('BUSINESS_PHONE')||'233244358113'};}
function required_(){return ['SHEET_ID','PRICING_SHEET_ID','DRIVE_ROOT_ID','BACKUP_FOLDER_ID','OWNER_EMAIL','API_SIGNING_SECRET','TOKEN_SIGNING_SECRET','AUTH_CLIENT_ID'];}
function validateConfiguration_(){const missing=required_().filter(k=>!prop_(k));if(missing.length)throw Error('Missing properties: '+missing.join(', '));if(prop_('SHEET_ID')===prop_('PRICING_SHEET_ID'))throw Error('Use separate spreadsheets');if(prop_('DRIVE_ROOT_ID')===prop_('BACKUP_FOLDER_ID'))throw Error('Use separate folders');if(prop_('API_SIGNING_SECRET').length<43||prop_('TOKEN_SIGNING_SECRET').length<43||prop_('API_SIGNING_SECRET')===prop_('TOKEN_SIGNING_SECRET'))throw Error('Use independent random secrets');return true;}
