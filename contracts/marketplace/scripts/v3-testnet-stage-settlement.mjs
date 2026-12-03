// Stage an evidence-ready testnet order into the existing single-host workers.
// No secrets, signing, wallet calls or broadcast. Verify all inputs first.
import {readFileSync,writeFileSync,mkdirSync,renameSync,existsSync} from "node:fs";
import {execFileSync} from "node:child_process";
import {prepareTestnetReviewTask,deriveTestnetReviewCandidate} from "./v3-testnet-settlement-task-generator.mjs";
import {verifyLocalAutomaticReview} from "./v3-testnet-auto-approval-policy.mjs";
import {verifyNativeVaultContinuity} from "./v3-testnet-native-vault-continuity.mjs";
const input=JSON.parse(readFileSync(process.argv[2],"utf8"));
const {expected}=input;
// Every signer must hold its own operator-enrolled, locally accessible proof
// bundle. Never fabricate three "independent" proofs from a single object.
const bundles=input.signerBundles;
const settlementBundle=input.settlementBundle;
if(!Array.isArray(bundles)||bundles.length!==3||
   !bundles.every(b=>b?.policy&&b?.vaultProof&&b?.evidence&&b?.localProof)||
   !settlementBundle?.policy||!settlementBundle?.vaultProof||
   !settlementBundle?.evidence||!settlementBundle?.localProof)
 throw Error("Three signer-specific bundles and one settlement proof bundle required");
// Statement expiry and Masterchain height are derived at staging time.
// Disallow an externally authored short-lived body/expiry.
if(input.fields!==undefined)throw Error("Untrusted caller-supplied statement fields prohibited");
function freshReview(){
 const fields=deriveTestnetReviewCandidate({expected,signerBundles:bundles});
 return {fields,task:prepareTestnetReviewTask({fields,expected})};
}
const id=freshReview().task.orderId;
if(!/^[1-9][0-9]{0,19}$/.test(id))throw Error("Invalid order");
for(let i=0;i<3;i++){
 const b=bundles[i];
 if(b.policy.signerIndex!==i)throw Error("Signer policy index mismatch");
 const {task}=freshReview();
 const report=verifyLocalAutomaticReview({statementBoc:task.statementBoc,
   policy:b.policy,signerIndex:i,evidence:b.evidence,localProof:b.localProof});
 if(report.cryptographicEvidenceVerified!==true||
    report.policyIdentityMatched!==true||report.statementHash!==task.statementHash)
  throw Error("Signer evidence verification failed: "+i);
 const continuityTask=freshReview().task;
 const live=verifyNativeVaultContinuity({statementBoc:continuityTask.statementBoc,...b.vaultProof});
 if(live.latestVaultStateVerified!==true||live.statementHash!==continuityTask.statementHash||
    live.unchangedThroughAuthenticatedHead!==true)
  throw Error("Signer Vault verification failed: "+i);
}
if(settlementBundle.policy.signerIndex!==0)throw Error("Settlement policy must pin signer 0");
const settlementReview=freshReview().task;
const reviewed=verifyLocalAutomaticReview({statementBoc:settlementReview.statementBoc,
 policy:settlementBundle.policy,signerIndex:0,
 evidence:settlementBundle.evidence,localProof:settlementBundle.localProof});
if(reviewed.cryptographicEvidenceVerified!==true||reviewed.statementHash!==settlementReview.statementHash)
 throw Error("Settlement proof bundle verification failed");
const settlementContinuity=freshReview().task;
const live=verifyNativeVaultContinuity({statementBoc:settlementContinuity.statementBoc,...settlementBundle.vaultProof});
if(live.latestVaultStateVerified!==true||live.statementHash!==settlementContinuity.statementHash||live.unchangedThroughAuthenticatedHead!==true)
 throw Error("Current Vault verification failed");
const base="/etc/ton-v3-testnet-settlement",inbox="/var/lib/ton-v3-testnet-settlement/inbox";
function put(path,value,role){
 const gid=Number(execFileSync("id",["-g",role],{encoding:"utf8"}).trim());
 const temp=path+".stage-"+process.pid;
 writeFileSync(temp,JSON.stringify(value)+"\n",{flag:"wx",mode:0o640});
 execFileSync("chown",["0:"+gid,temp]);renameSync(temp,path);
}
const role="ton-v3-testnet-settlement";
const policyPath=base+"/producer.json";
const policy=existsSync(policyPath)?JSON.parse(readFileSync(policyPath,"utf8")):{networkGlobalId:-3,mode:"review-task-producer",orders:{}};
if(policy.networkGlobalId!==-3||policy.mode!=="review-task-producer")throw Error("Invalid producer policy");
for(let i=0;i<3;i++){
 const r="ton-v3-testnet-signer-"+i;
 put("/etc/"+r+"/orders/"+id+".json",bundles[i],r);
}
put(base+"/orders/"+id+".json",settlementBundle,role);
put(policyPath,{...policy,orders:{...policy.orders,[id]:expected}},role);
// Only enqueue a newly issued unsigned statement after all proof checks.
const {fields,task}=freshReview();
put(inbox+"/"+id+".json",{kind:"testnet-settlement-candidate/v1",fields},role);
console.log(JSON.stringify({orderId:id,statementHash:task.statementHash,staged:true,networkGlobalId:-3,broadcastEnabled:false}));
