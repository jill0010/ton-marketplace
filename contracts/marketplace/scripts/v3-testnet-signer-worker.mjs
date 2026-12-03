// Single-VPS testnet worker. Only explicitly pinned orders are eligible.
// No claim of independent device custody. No mainnet or transaction submission.
import {readFileSync} from "node:fs";
import {setTimeout as sleep} from "node:timers/promises";
import {inspectTestnetStatementBoc} from "./v3-testnet-statement-inspect.mjs";
import {verifyLocalAutomaticReview} from "./v3-testnet-auto-approval-policy.mjs";
import {verifyNativeVaultContinuity} from "./v3-testnet-native-vault-continuity.mjs";
import {signApprovedStatement} from "./v3-independent-signing.mjs";
import {corroborateSignerStatement} from "./v3-testnet-signer-evidence.mjs";
const arg=process.argv[2];
if(!/^[012]$/.test(arg??"")||process.platform!=="linux"||process.arch!=="x64")throw Error("Linux x64 testnet signer index required");
const index=Number(arg),dir="/etc/ton-v3-testnet-signer-"+index;
const token=process.env.V3_SIGNER_RELAY_TOKEN;
if(!token||token.length<32)throw Error("Missing signer token");
const config=JSON.parse(readFileSync(dir+"/worker.json","utf8"));
if(config.networkGlobalId!==-3||config.signerIndex!==index||!["single-vps-testnet-review","single-vps-testnet-signing"].includes(config.mode))throw Error("Invalid local worker configuration");
const base="http://127.0.0.1:8787";
async function call(path,method="GET",body){
 const res=await fetch(base+path,{method,headers:{authorization:"Bearer "+token,"content-type":"application/json"},body:body?JSON.stringify(body):undefined,redirect:"error",signal:AbortSignal.timeout(10000)});
 if(!res.ok)throw Error("Relay HTTP "+res.status);
 return res.json();
}
async function review(task){
 const s=inspectTestnetStatementBoc(task.statementBoc);
 if(s.schemaVersion!==2||task.id!==s.statementHash||task.statementHash!==s.statementHash)throw Error("Invalid task identity");
 const bundle=JSON.parse(readFileSync(dir+"/orders/"+s.orderId+".json","utf8"));
 const result=verifyLocalAutomaticReview({statementBoc:task.statementBoc,policy:bundle.policy,signerIndex:index,evidence:bundle.evidence,localProof:bundle.localProof});
 if(result.statementHash!==s.statementHash||result.cryptographicEvidenceVerified!==true||result.policyIdentityMatched!==true)throw Error("Incomplete cryptographic review");
 // Vault state must be tied to an authenticated account root, not a relay
 // boolean, a getter result, or a locally fabricated code/data pair.
 if(!bundle.vaultProof||typeof bundle.vaultProof!=="object")
  throw Error("Signed settlement requires authenticated Vault Account evidence");
 const vaultReview=verifyNativeVaultContinuity({
  statementBoc:task.statementBoc,policy:bundle.vaultProof.policy,
  expectedCodeHash:bundle.vaultProof.expectedCodeHash,
  proof:bundle.vaultProof.proof,local:bundle.vaultProof.local
 });
 if(vaultReview.statementHash!==s.statementHash||
    vaultReview.authenticatedVaultStateAtTransaction!==true||
    vaultReview.nativeAccountTranscriptContinuityMatched!==true||
    vaultReview.latestVaultStateVerified!==true||
    vaultReview.authenticatedCurrentShardAccount!==true||
    vaultReview.unchangedThroughAuthenticatedHead!==true||
    vaultReview.maySign!==false)
  throw Error("Unexpected Vault state proof result");
 const preflight=await corroborateSignerStatement(task.statementBoc);
 if(!preflight.corroborated)throw Error("Live transfer corroboration failed");
 inspectTestnetStatementBoc(task.statementBoc);
 // Only an operator-configured signing worker can use the independently
 // verified per-order receipts and native-current-state continuity. The
 // review-only configuration cannot access the signing branch.
 if(config.mode==="single-vps-testnet-review"){
  console.log(JSON.stringify({index,statementHash:s.statementHash,reviewed:true,signed:false,reason:"REVIEW_ONLY_CONFIGURATION"}));
  return;
 }
 if(result.cryptographicEvidenceVerified!==true||
    result.policyIdentityMatched!==true||result.maySign!==false||
    vaultReview.authenticatedCurrentShardAccount!==true||
    vaultReview.latestMasterchainProofVerified!==true||
    vaultReview.unchangedThroughAuthenticatedHead!==true||
    vaultReview.latestVaultStateVerified!==true||
    vaultReview.maySign!==false||
    preflight.corroborated!==true)
  throw Error("Testnet signing proof gate not satisfied");
 const seed=readFileSync(dir+"/seed.hex","utf8").trim();
 const packet=signApprovedStatement(s.cell,s.statementHash,index,seed);
 await call("/packets","POST",{id:s.statementHash,packet});
}
for(;;){
 try{
  const {tasks}=await call("/tasks");
  if(!Array.isArray(tasks))throw Error("Invalid task list");
  for(const task of tasks){
   try{await review(task);}catch(e){console.error("Task rejected:",e.message);}
  }
 }catch(e){console.error("Polling failed:",e.message);}
 await sleep(15000);
}
