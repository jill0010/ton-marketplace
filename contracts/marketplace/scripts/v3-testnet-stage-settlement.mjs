// Stage an evidence-ready testnet order into the existing single-host workers.
// No secrets, signing, wallet calls or broadcast. Verify all inputs first.
import {readFileSync,writeFileSync,mkdirSync,renameSync,existsSync} from "node:fs";
import {execFileSync} from "node:child_process";
import {prepareTestnetReviewTask} from "./v3-testnet-settlement-task-generator.mjs";
import {verifyLocalAutomaticReview} from "./v3-testnet-auto-approval-policy.mjs";
import {verifyNativeVaultContinuity} from "./v3-testnet-native-vault-continuity.mjs";
const input=JSON.parse(readFileSync(process.argv[2],"utf8"));
const {fields,expected,bundle}=input;
const task=prepareTestnetReviewTask({fields,expected});
if(!bundle?.policy||!bundle.vaultProof)throw Error("Complete local proof bundle required");
const id=task.orderId;
if(!/^[1-9][0-9]{0,19}$/.test(id))throw Error("Invalid order");
for(let i=0;i<3;i++){
 const report=verifyLocalAutomaticReview({statementBoc:task.statementBoc,policy:{...bundle.policy,signerIndex:i},signerIndex:i,evidence:bundle.evidence,localProof:bundle.localProof});
 if(report.cryptographicEvidenceVerified!==true||report.statementHash!==task.statementHash)throw Error("Evidence verification failed");
}
const live=verifyNativeVaultContinuity({statementBoc:task.statementBoc,...bundle.vaultProof});
if(live.latestVaultStateVerified!==true||live.statementHash!==task.statementHash)throw Error("Current Vault verification failed");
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
 put("/etc/"+r+"/orders/"+id+".json",{...bundle,policy:{...bundle.policy,signerIndex:i}},r);
}
put(base+"/orders/"+id+".json",{...bundle,policy:{...bundle.policy,signerIndex:0}},role);
put(policyPath,{...policy,orders:{...policy.orders,[id]:expected}},role);
put(inbox+"/"+id+".json",{kind:"testnet-settlement-candidate/v1",fields},role);
console.log(JSON.stringify({orderId:id,statementHash:task.statementHash,staged:true,networkGlobalId:-3,broadcastEnabled:false}));
