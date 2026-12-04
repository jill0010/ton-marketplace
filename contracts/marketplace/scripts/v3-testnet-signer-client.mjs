// One-shot Windows 10/11 or Debian 12 testnet signer agent.
// Signing is deliberately gated by a LOCAL, independently reviewed approval file.
// Neither the relay's digest nor its receipt data is independent finality evidence.
import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import {inspectTestnetStatementBoc,assertApprovedStatement} from "./v3-testnet-statement-inspect.mjs";
import {signApprovedStatement} from "./v3-independent-signing.mjs";
import {corroborateSignerStatement} from "./v3-testnet-signer-evidence.mjs";
import {inspectHistoricalRefundEvidence,inspectIndependent3of3SettlementEvidence,verifyIndependentRefundChain,readHistoricalRefundEvidenceFile} from "./v3-testnet-local-evidence-gate.mjs";
const [indexArg,serverUrl,privateSeedPath,approvalPath,evidencePath,localProofPath]=process.argv.slice(2);
const index=Number(indexArg);
if(!/^[012]$/.test(indexArg??"")||!serverUrl||!privateSeedPath||!approvalPath||!evidencePath||(process.argv.length!==7&&process.argv.length!==8)) {
  throw Error("Usage: node v3-testnet-signer-client.mjs <0|1|2> <https-relay-url> <private-seed-file> <independently-reviewed-approval-json> <local-refund-evidence-json> [local-proof-paths-json]");
}
const base=new URL(serverUrl);
if(base.protocol!=="https:"&&!(base.protocol==="http:"&&["localhost","127.0.0.1"].includes(base.hostname))) throw Error("HTTPS required for remote relay");
const token=process.env.V3_SIGNER_RELAY_TOKEN;
if(!token||token.length<32) throw Error("Signer-specific relay token required");
const headers={authorization:"Bearer "+token,"content-type":"application/json"};
async function call(path,method="GET",body) {
  const response=await fetch(new URL(path,base),{method,headers,body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(10000),redirect:"error"});
  const json=await response.json();
  if(!response.ok) throw Error(json.error??"relay request failed");
  return json;
}
const approval=JSON.parse(readFileSync(resolve(approvalPath),"utf8"));
if(approval.signerIndex!==index||approval.networkGlobalId!==-3||approval.independentlyVerified!==true||! /^[0-9a-f]{64}$/.test(approval.statementHash??"")||typeof approval.evidenceReference!=="string"||approval.evidenceReference.length<8) {
  throw Error("Missing local independent evidence approval");
}
const tasks=(await call("/tasks")).tasks;
const target=tasks.find(t=>t.statementHash===approval.statementHash);
if(!target) throw Error("No matching open task for locally approved statement");
const inspected=inspectTestnetStatementBoc(target.statementBoc);
assertApprovedStatement(inspected,approval,index);
// The local, immutable historical evidence must exactly bind to the
// coordinator's BOC. This remains a read-only comparison, NOT a substitute
// for independent proof verification, key custody or human review.
const localEvidence=readHistoricalRefundEvidenceFile(resolve(evidencePath));
// On schema 2, verify authenticated Masterchain, shard and exact transaction
// blocks from local proof data before reaching the policy gate. The verified
// transfer is necessary but NOT sufficient: action-list causality remains unproven.
if(inspected.schemaVersion===2){
 if(!localProofPath)throw Error("Schema-2 local proof path manifest required");
 const localProof=JSON.parse(readFileSync(resolve(localProofPath),"utf8"));
 const proof=verifyIndependentRefundChain(target.statementBoc,approval,localEvidence,index,localProof);
 if(proof.statementHash!==inspected.statementHash||proof.maySign!==false||
    proof.masterchainProofVerified!==true||!proof.exactTransactionBlocksVerified||
    proof.independentCustodyVerified!==false||
    proof.templateActionBindingVerified!==(localProof.actionListFile!==undefined)||
    proof.actionListPreimageVerified!==(localProof.actionListFile!==undefined))
   throw Error("Untrusted local chain/action proof result");
}
// A schema-2 independent deployment may never fall back to a historical
// schema-1 fixture, even when its transaction fields happen to match.
// The schema-2 gate fails closed until independent finality/action proof is
// implemented and approved. This decision happens before private-key access.
const checked=inspected.schemaVersion===2
  ?inspectIndependent3of3SettlementEvidence(target.statementBoc,approval,localEvidence,index)
  :inspectHistoricalRefundEvidence(target.statementBoc,approval,localEvidence,index);
if(!checked.historicalEvidenceFieldsMatched||checked.maySign!==false||
   checked.cryptographicProofRevalidatedLocally!==false||checked.independentCustodyVerified!==false)
  throw Error("Local testnet evidence gate not satisfied");
// A fresh, direct read-only testnet query is required. It is an additional
// consistency check, NOT a replacement for locally reviewed chain finality.
const preflight=await corroborateSignerStatement(target.statementBoc);
if(!preflight.corroborated) throw Error("Independent transfer corroboration failed: "+preflight.reason);
if(preflight.cryptographicFinality!==false||preflight.maySign!==false) {
  throw Error("Unreviewed finality claim from preflight verifier");
}
// No private-key material is read until the signer has checked its local
// approval and independently queried the public testnet transaction history.
const seed=readFileSync(resolve(privateSeedPath),"utf8").trim();
if(! /^[0-9a-f]{64}$/.test(seed)) throw Error("Invalid private seed file");
const packet=signApprovedStatement(inspected.cell,approval.statementHash,index,seed);
const result=await call("/packets","POST",{id:approval.statementHash,packet});
console.log(JSON.stringify({networkGlobalId:-3,index,statementHash:approval.statementHash,collected:result.collected,accepted:result.accepted}));
