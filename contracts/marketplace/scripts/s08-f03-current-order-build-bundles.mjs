// S08 F03: prepare the CURRENT existing testnet Order 1 for the four
// enrolled local worker roles, reusing the successful read-only Actions data.
// Never use the archived deployment's Vault, account preimage or signatures.
// No signing, transaction submission, secrets or network state mutation.
import {readFileSync,writeFileSync,realpathSync} from "node:fs";
import {resolve} from "node:path";
import {createHash} from "node:crypto";
import {Cell} from "@ton/core";
import {verifyVaultPostStateAtAuthenticatedTransaction} from "./v3-testnet-vault-account-proof.mjs";
import {verifyLocalAutomaticReview} from "./v3-testnet-auto-approval-policy.mjs";
import {deriveTestnetReviewCandidate,prepareTestnetReviewTask} from "./v3-testnet-settlement-task-generator.mjs";

export const CURRENT_ORDER=Object.freeze({
 schemaVersion:2,networkGlobalId:-3,
 marketplace:"0:29483b2bd26e796936c64d1583acdc91a36f308095c8474ceb7f0b4cdfb6693e",
 vault:"0:8f84f1bd8bb6479017d1fd8a759124424d14612e3cb0daacbc1ec82909d9f2be",
 buyer:"0:12441e171ad37cd4fc1a79fe9f5a7489c91c30244bdb6cf9fe92ccf429023e6c",
 orderId:"1",principal:"200000000",operationId:"1",queryId:"1",epoch:1,
 minMasterchainSeqno:102017550,
 dispatchTemplateHash:"d0cf369476130c1ea50fff228fc5d201520ce7fcf9a77cbab1a699fc38e8b744",
 dispatchTransactionHash:"b8438374a84d1255ded6d288bae75b48800b32244bbe5af7ee15407e33ce69de",
 dispatchMessageHash:"8795b23889afe7071ac4b17c36b464f19e0ff1dec923c08e452ed38d00562b6a",
 receiptTransactionHash:"ed9fdadca0c38aad16788b60b81121c44774e9210aaef7db29263584e6055f9b",
 receiptMessageHash:"d6d7f40763d381bb3aaf550bcec00dd42bbd3baed8aed47f893f4059b7085413"
});
const MC=Object.freeze({
 masterchainSeqno:102017550,
 masterchainRootHash:"c612624862893f068c88ce4d4ce360df8416f3299f7acb58c0d1edcc568b7d61",
 masterchainFileHash:"bfaffbd09029e06496486c34809fa8b40c9d1b8e9b82b20604a7ca911817885d",
 shardBlock:"(0,8000000000000000,107226336):6123CCD1D4085DEF36D9317DCD715D60EAAB476E2E1A3C288FB749A47406D1BB:D82ECC6F2B72ABAC174A0D4123317855B22A4E88A97707E25A1804E217408661"
});
const C5_SHA256="c6aedaa88e4017bd0ac112806b8ef59d42876405eee56cf3675730fd7e875d80";
const digest=v=>createHash("sha256").update(v).digest("hex");
const v4=JSON.parse(readFileSync(new URL("../experiments/single-approval/testnet-order-1-observation.json",import.meta.url),"utf8"));
const v4mc=v4.masterchainCandidates.find(a=>a.seqno===102772769);
if(!v4mc||v4.networkGlobalId!==-3||v4.orderId!=="1"||v4.maySign!==false||v4.mayBroadcast!==false)throw Error("Invalid pinned V4 observation");
export const V4_ORDER=Object.freeze({
 schemaVersion:2,networkGlobalId:-3,marketplace:v4.marketplace,vault:v4.vault,buyer:v4.buyer,
 orderId:v4.orderId,principal:v4.principal,operationId:v4.operationId,queryId:v4.queryId,epoch:v4.epoch,
 minMasterchainSeqno:v4mc.seqno,dispatchTemplateHash:v4.dispatchTemplateHash,
 dispatchTransactionHash:v4.dispatch.hash,dispatchMessageHash:v4.messageHash,receiptTransactionHash:v4.receipt.hash,
 receiptMessageHash:Cell.fromBoc(Buffer.from(v4.receiptBodyBocHex,"hex"))[0].hash().toString("hex")
});
export const V4_ORDER_PINS=Object.freeze({
 order:V4_ORDER,mc:Object.freeze({masterchainSeqno:v4mc.seqno,masterchainRootHash:v4mc.rootHash,masterchainFileHash:v4mc.fileHash,shardBlock:v4.shardBlock}),
 dispatchLt:v4.dispatch.lt,receiptLt:v4.receipt.lt,
 c5Sha:"0dfba313c245b22bef31d6ea6da16589b22db6c46521732ea9860feca73ddee7",
 owner:v4.buyer,verifier:"0:391cc11b587004e69f010ddbbc7118e03b4758b6a88838852d397a45ee92c715",fundingSource:v4.coordinator,
 publicKeys:Object.freeze([91583129736447748137358088811709055138823580345195037503481727538127505440433n,86538561694385596698203718321630176019928528025319316782943817652228733931955n,21426681939528249340441595822601297168026381293261918731440585434661929731111n].map(n=>n.toString(16).padStart(64,"0")))
});
// The unified V4 deployment is a THIRD instance, not the legacy V4 order.
const unified=JSON.parse(readFileSync(new URL("../experiments/single-approval/unified-testnet-order-1-refund-observation.json",import.meta.url),"utf8"));
const uMc=unified.masterchainCandidates[0],uC5=Buffer.from(unified.c5Base64,"base64");
if(unified.networkGlobalId!==-3||unified.orderId!=="1"||unified.maySign!==false||unified.mayBroadcast!==false||
 unified.masterchainFinalityVerified!==false||unified.currentVaultProofVerified!==false||
 unified.dispatch.account!==unified.vault||unified.receipt.account!==unified.buyer||
 digest(uC5)!==unified.c5Sha256||
 Cell.fromBoc(Buffer.from(unified.receiptBodyBocHex,"hex"))[0].hash().toString("hex")!==unified.receiptBodyHash)
 throw Error("Invalid unified V4 refund observation");
export const UNIFIED_V4_ORDER=Object.freeze({
 schemaVersion:2,networkGlobalId:-3,marketplace:unified.marketplace,vault:unified.vault,buyer:unified.buyer,
 orderId:unified.orderId,principal:unified.principal,operationId:unified.operationId,queryId:unified.queryId,epoch:unified.epoch,
 minMasterchainSeqno:uMc.seqno,dispatchTemplateHash:unified.dispatchTemplateHash,dispatchTransactionHash:unified.dispatch.hash,
 dispatchMessageHash:unified.messageHash,receiptTransactionHash:unified.receipt.hash,receiptMessageHash:unified.receiptBodyHash
});
export const UNIFIED_V4_ORDER_PINS=Object.freeze({
 order:UNIFIED_V4_ORDER,mc:Object.freeze({masterchainSeqno:uMc.seqno,masterchainRootHash:uMc.rootHash,masterchainFileHash:uMc.fileHash,shardBlock:unified.shardBlock}),
 dispatchLt:unified.dispatch.lt,receiptLt:unified.receipt.lt,c5Sha:unified.c5Sha256,c5Base64:unified.c5Base64,
 owner:unified.owner,verifier:unified.verifier,fundingSource:unified.fundingSource,publicKeys:V4_ORDER_PINS.publicKeys
});
function orderPins(version){
 if(version==="v3")return {order:CURRENT_ORDER,mc:MC,dispatchLt:"113852492000025",receiptLt:"113852492000027",c5Sha:C5_SHA256};
 if(version==="v4")return V4_ORDER_PINS;
 if(version==="unified-v4")return UNIFIED_V4_ORDER_PINS;
 throw Error("Unsupported TESTNET order version");
}
const allowed=/^0:[0-9a-f]{64}$/;
export function readCurrentOrderEnrollment(manifest,{version="v3"}={}) {
 const pins=orderPins(version),CURRENT_ORDER=pins.order,MC=pins.mc;
 if(manifest?.networkGlobalId!==-3||!Array.isArray(manifest.roles)||manifest.roles.length!==4)
  throw Error("Four enrolled TESTNET worker roles required");
 return manifest.roles.map((r,i)=>{
  const index=i===3?0:i;
  if(r?.policy?.networkGlobalId!==-3||r.policy.signerIndex!==index||
     r.policy.marketplace!==CURRENT_ORDER.marketplace||
     r.policy.vault!==CURRENT_ORDER.vault||
     !allowed.test(r.policy.owner??"")||!allowed.test(r.policy.verifier??"")||
     !allowed.test(r.policy.fundingSource??"")||
     !/^[0-9a-f]{64}$/.test(r.expectedCodeHash??"")||
     (version!=="v3"&&[ "owner","verifier","fundingSource"].some(k=>r.policy[k]!==pins[k])))
   throw Error("Current deployment role pins mismatch: "+i);
  const file=k=>{
   if(typeof r[k]!=="string"||!r[k].startsWith("/"))
    throw Error("Absolute proof path required: "+k);
   return realpathSync(resolve(r[k]));
  };
  const binary=file("binary"),config=file("config"),blockFile=file("blockFile");
  const actionListFile=file("actionListFile"),accountBocFile=file("accountBocFile");
  if(digest(readFileSync(actionListFile))!==pins.c5Sha)
   throw Error("Current Order 1 c5 does not match authenticated Actions preimage");
  // CURRENT account Merkle evidence is downloaded fresh by the running
  // signer and settlement workers, never pinned to a stale local file.
  const policy={...r.policy,...CURRENT_ORDER,version:1,
   mode:"testnet-proof-review-only",signerIndex:index,principalNano:CURRENT_ORDER.principal};
  const local={binary,config,serverIndex:r.serverIndex??0};
  const evidence={networkGlobalId:-3,testnetOnly:true,
   dispatch:{...MC,lt:pins.dispatchLt},
   receipt:{...MC,lt:pins.receiptLt}};
  return {policy,evidence,
   localProof:{...local,dispatchBlockFile:blockFile,receiptBlockFile:blockFile,
    actionListFile},
   vaultProof:{policy,expectedCodeHash:r.expectedCodeHash,
    proof:{...MC,transactionHash:CURRENT_ORDER.dispatchTransactionHash,
      transactionLt:pins.dispatchLt},
    local:{...local,blockFile,accountBocFile}}
  };
 });
}
export function writeCurrentOrderBundles({enrollment,output,skipVerification=false,version="v3"}){
 const CURRENT_ORDER=orderPins(version).order;
 if(skipVerification)throw Error("Cannot bypass independent evidence verification");
 const bundles=readCurrentOrderEnrollment(enrollment,{version});
 const signers=bundles.slice(0,3),settlement=bundles[3];
 const fields=deriveTestnetReviewCandidate({expected:CURRENT_ORDER,signerBundles:signers});
 const statement=prepareTestnetReviewTask({fields,expected:CURRENT_ORDER}).statementBoc;
 for(const [index,b] of bundles.entries()){
  const report=verifyLocalAutomaticReview({
   statementBoc:statement,policy:b.policy,signerIndex:b.policy.signerIndex,
   evidence:b.evidence,localProof:b.localProof
  });
  const vault=verifyVaultPostStateAtAuthenticatedTransaction({
   statementBoc:statement,...b.vaultProof
  });
  if(report.cryptographicEvidenceVerified!==true||report.policyIdentityMatched!==true||
     vault.authenticatedVaultStateAtTransaction!==true||vault.storageMatched!==true)
   throw Error("Current Order 1 evidence failed for enrolled role "+index);
 }
 writeFileSync(output,JSON.stringify({
  expected:CURRENT_ORDER,signerBundles:signers,settlementBundle:settlement
 },null,2)+"\n",{flag:"wx",mode:0o600});
 return {networkGlobalId:-3,orderId:"1",vault:CURRENT_ORDER.vault,
  roleBundlesVerified:4,requiresLiveCurrentProof:true,maySign:false,mayBroadcast:false};
}
if(process.argv[1]&&resolve(process.argv[1])===new URL(import.meta.url).pathname){
 const [manifest,output]=process.argv.slice(2);
 if(!manifest||!output)throw Error("Usage: node s08-f03-current-order-build-bundles.mjs <current-enrollment.json> <output.json>");
 const result=writeCurrentOrderBundles({enrollment:JSON.parse(readFileSync(manifest,"utf8")),output});
 console.log(JSON.stringify(result));
}
