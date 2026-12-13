function runAcceptanceTests_(){const result=runSystemDiagnostics_();if(Object.values(result.checks).some(c=>!c.pass))throw Error('Core diagnostics failed');return result;}
