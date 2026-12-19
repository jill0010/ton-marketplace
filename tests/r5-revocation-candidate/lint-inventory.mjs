// Preserve every rule and report count. No source snippets or raw diagnostics printed.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const raw=JSON.parse(readFileSync(process.argv[2],"utf8"));
const diagnostics=Array.isArray(raw)?raw:raw.diagnostics;
assert.ok(Array.isArray(diagnostics),"Unexpected Oxlint JSON format");
const byRule={},byFile={};const priority=[];
let warnings=0,errors=0;
for(const d of diagnostics){
 const severity=String(d.severity??d.level??"unknown").toLowerCase();
 if(severity==="warning"||severity==="warn")warnings++;
 else if(severity==="error")errors++;
 const code=String(d.code??d.ruleId??"unknown"),file=String(d.filename??d.filePath??"unknown");
 byRule[code]=(byRule[code]??0)+1;byFile[file]=(byFile[file]??0)+1;
 if(/wallet|auth|session|admin|offchain|payment/i.test(file)&&!/no-unused-vars|only-export-components/.test(code)){
  priority.push({code,file,line:d.labels?.[0]?.span?.line??d.line??null});
 }
}
console.log(JSON.stringify({diagnostics:diagnostics.length,warnings,errors,byRule,byFile,securityReview:priority},null,2));
assert.equal(errors,0);
