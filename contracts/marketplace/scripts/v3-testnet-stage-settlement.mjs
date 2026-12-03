// Stage an evidence-ready testnet order into the existing single-host workers.
// No secrets, signing, wallet calls or broadcast. Verify all inputs first.
import {readFileSync,writeFileSync,mkdirSync,renameSync,existsSync,copyFileSync,constants} from "node:fs";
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
// Produce one coherent immutable statement for all four proof reviews.
const fields=deriveTestnetReviewCandidate({expected,signerBundles:bundles});
const task=prepareTestnetReviewTask({fields,expected});
const id=task.orderId;
if(!/^[1-9][0-9]{0,19}$/.test(id))throw Error("Invalid order");
for(let i=0;i<3;i++){
 const b=bundles[i];
 if(b.policy.signerIndex!==i)throw Error("Signer policy index mismatch");
 const report=verifyLocalAutomaticReview({statementBoc:task.statementBoc,
   policy:b.policy,signerIndex:i,evidence:b.evidence,localProof:b.localProof});
 if(report.cryptographicEvidenceVerified!==true||
    report.policyIdentityMatched!==true||report.statementHash!==task.statementHash)
  throw Error("Signer evidence verification failed: "+i);
 const live=verifyNativeVaultContinuity({statementBoc:task.statementBoc,...b.vaultProof});
 if(live.latestVaultStateVerified!==true||live.statementHash!==task.statementHash||
    live.unchangedThroughAuthenticatedHead!==true)
  throw Error("Signer Vault verification failed: "+i);
}
if(settlementBundle.policy.signerIndex!==0)throw Error("Settlement policy must pin signer 0");
const reviewed=verifyLocalAutomaticReview({statementBoc:task.statementBoc,
 policy:settlementBundle.policy,signerIndex:0,
 evidence:settlementBundle.evidence,localProof:settlementBundle.localProof});
if(reviewed.cryptographicEvidenceVerified!==true||reviewed.statementHash!==task.statementHash)
 throw Error("Settlement proof bundle verification failed");
const live=verifyNativeVaultContinuity({statementBoc:task.statementBoc,...settlementBundle.vaultProof});
if(live.latestVaultStateVerified!==true||live.statementHash!==task.statementHash||live.unchangedThroughAuthenticatedHead!==true)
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
// Migration is explicit and must not race active workers.
const workerPath=base+"/worker.json";
const worker=JSON.parse(readFileSync(workerPath,"utf8"));
const previous=policy.orders?.[id];
const migration=worker.marketplace!==expected.marketplace||
 (previous&&previous.vault!==expected.vault);
if(migration){
 if(process.argv[3]!=="--migrate-current-testnet")throw Error("Explicit TESTNET instance migration required");
 if(worker.networkGlobalId!==-3||expected.networkGlobalId!==-3||
    expected.marketplace!=="0:29083b2bd26e796936c64d1583acdc91a36f308095c8474ceb7f0b4cdfb6693e"||
    expected.vault!=="0:8f84f1bd8bb6479017d1fd8a759124424d14612e3cb0daacbc1ec82909d9f2be"||
    worker.owner!==settlementBundle.vaultProof.policy.owner||
    worker.authorizedSender!==worker.owner)
  throw Error("Current TESTNET deployment or sender enrollment mismatch");
 // All historical/c5/current-Merkle reviews passed above. Now stop only
 // the affected testnet services, never the relay or any unrelated workload.
 // Do not restart signing or broadcasting until a separate operator action.
 for(const r of [role,...[0,1,2].map(i=>"ton-v3-testnet-signer-"+i)]){
  const state=execFileSync("systemctl",["show",r,"--property=ActiveState","--value"],{encoding:"utf8"}).trim();
  if(state!=="active"&&state!=="inactive")throw Error("Unexpected service state: "+r);
  if(state==="active")execFileSync("systemctl",["stop",r],{timeout:30000});
  const stopped=execFileSync("systemctl",["show",r,"--property=ActiveState","--value"],{encoding:"utf8"}).trim();
  if(stopped!=="inactive")throw Error("Service did not stop before migration: "+r);
 }
 const backup=base+"/migration-backup-"+Date.now();
 mkdirSync(backup,{mode:0o700});
 for(const [label,path] of [["worker",workerPath],["producer",policyPath],
  ["candidate",inbox+"/"+id+".json"],["settlement",base+"/orders/"+id+".json"],
  ...[0,1,2].map(i=>["signer-"+i,"/etc/ton-v3-testnet-signer-"+i+"/orders/"+id+".json"])]){
  if(existsSync(path))copyFileSync(path,backup+"/"+label+".json",constants.COPYFILE_EXCL);
 }
 // Leave broadcasting disabled until operator verifies the new deployment.
 put(workerPath,{...worker,marketplace:expected.marketplace,epoch:expected.epoch,mode:"assemble-only"},role);
}
for(let i=0;i<3;i++){
 const r="ton-v3-testnet-signer-"+i;
 put("/etc/"+r+"/orders/"+id+".json",bundles[i],r);
}
put(base+"/orders/"+id+".json",settlementBundle,role);
put(policyPath,{...policy,orders:{...policy.orders,[id]:expected}},role);
// Only enqueue a newly issued unsigned statement after all proof checks.
put(inbox+"/"+id+".json",{kind:"testnet-settlement-candidate/v1",fields},role);
console.log(JSON.stringify({orderId:id,statementHash:task.statementHash,staged:true,migrated:Boolean(migration),networkGlobalId:-3,signerServicesRestarted:false,broadcastEnabled:false}));
