// S08 F03: enqueue an unsigned TESTNET settlement candidate for independent
// review by three isolated signer workers. No signer evidence or keys are read.
// A relay task is NOT a valid signature, live Vault proof, or broadcast approval.
import {inspectTestnetStatementBoc} from "./v3-testnet-statement-inspect.mjs";
import {prepareIndependentSettlement} from "./v3-independent-settlement.mjs";

const RAW=/^0:[0-9a-f]{64}$/;
const HEX=/^[0-9a-f]{64}$/;
const ID=/^(0|[1-9][0-9]*)$/;
const REQUIRED=["marketplace","vault","buyer","orderId","principal","operationId",
  "queryId","epoch","dispatchTemplateHash","dispatchTransactionHash",
  "dispatchMessageHash","receiptTransactionHash","receiptMessageHash"];

export function prepareTestnetReviewTask({fields,expected,now=Math.floor(Date.now()/1000)}) {
  if(fields?.networkGlobalId!==-3||fields?.schemaVersion!==2)
    throw Error("Only explicit schema-2 TON testnet candidates are accepted");
  if(!expected||expected.networkGlobalId!==-3||expected.schemaVersion!==2||
     !RAW.test(expected.marketplace??"")||!RAW.test(expected.vault??"")||
     !RAW.test(expected.buyer??"")||!ID.test(expected.orderId??"")||
     expected.principal!=="200000000"||
     !Number.isSafeInteger(expected.minMasterchainSeqno)||expected.minMasterchainSeqno<1)
    throw Error("A separately pinned per-order testnet policy is required");
  for(const key of ["dispatchTemplateHash","dispatchTransactionHash","dispatchMessageHash",
                    "receiptTransactionHash","receiptMessageHash"])
    if(!HEX.test(expected[key]??"")||/^0+$/.test(expected[key]))
      throw Error("Missing pinned settlement commitment: "+key);
  const prepared=prepareIndependentSettlement(fields);
  const s=inspectTestnetStatementBoc(prepared.statementBoc,now);
  for(const key of REQUIRED)
    if(String(expected[key])!==String(s[key]))
      throw Error("Candidate differs from pinned order: "+key);
  if(s.masterchainSeqno<expected.minMasterchainSeqno)
    throw Error("Candidate below pinned Masterchain minimum");
  return Object.freeze({statementBoc:prepared.statementBoc,statementHash:s.statementHash,
    orderId:s.orderId,expiresAt:s.expiresAt,networkGlobalId:-3,maySign:false,mayBroadcast:false});
}

export async function generateReviewTask({fields,expected,token,now=Math.floor(Date.now()/1000),fetchImpl=fetch}) {
  if(typeof token!=="string"||token.length<32)throw Error("Relay admin token required");
  const task=prepareTestnetReviewTask({fields,expected,now});
  const response=await fetchImpl("http://127.0.0.1:8787/tasks",{
    method:"POST",headers:{authorization:"Bearer "+token,"content-type":"application/json"},
    body:JSON.stringify({statementBoc:task.statementBoc,statementHash:task.statementHash}),
    redirect:"error",signal:AbortSignal.timeout(10000)
  });
  if(!response||typeof response.status!=="number")throw Error("Invalid relay response");
  let result;
  try{result=await response.json();}catch{throw Error("Relay did not return JSON");}
  if(response.status===400&&result?.error==="duplicate task")
    return {id:task.statementHash,orderId:task.orderId,duplicate:true,maySign:false,mayBroadcast:false};
  if(response.status!==201||result?.id!==task.statementHash)
    throw Error("Relay rejected or mismatched review task");
  return {id:task.statementHash,orderId:task.orderId,duplicate:false,maySign:false,mayBroadcast:false};
}

// Refresh a short-lived unsigned statement directly from independently pinned
// order facts and authenticated receipt anchor metadata. No c5, Vault, or
// transfer evidence is fabricated; downstream workers verify source blocks.
export function deriveTestnetReviewCandidate({expected,signerBundles,now=Math.floor(Date.now()/1000)}){
 if(!Number.isSafeInteger(now)||now<1||expected?.networkGlobalId!==-3||
    expected?.schemaVersion!==2||!Array.isArray(signerBundles)||signerBundles.length!==3)
  throw Error("Pinned schema-2 TESTNET order and three signer anchors required");
 const heights=signerBundles.map((b,i)=>{
  if(b?.policy?.signerIndex!==i||b.evidence?.networkGlobalId!==-3||
     b.evidence?.testnetOnly!==true)
   throw Error("Signer-specific testnet proof metadata missing");
  const dispatch=b.evidence.dispatch,receipt=b.evidence.receipt;
  if(!Number.isSafeInteger(dispatch?.masterchainSeqno)||
     dispatch.masterchainSeqno<1||receipt?.masterchainSeqno!==dispatch.masterchainSeqno||
     dispatch.masterchainRootHash!==receipt.masterchainRootHash||
     dispatch.masterchainFileHash!==receipt.masterchainFileHash)
   throw Error("Exact dispatch/receipt Masterchain anchor required for signer "+i);
  return dispatch.masterchainSeqno;
 });
 if(new Set(heights).size!==1||heights[0]<expected.minMasterchainSeqno)
  throw Error("Three signer anchors differ from pinned Masterchain minimum");
 const fields={schemaVersion:2,networkGlobalId:-3,
   marketplace:expected.marketplace,vault:expected.vault,buyer:expected.buyer,
   orderId:expected.orderId,principal:expected.principal,operationId:expected.operationId,
   queryId:expected.queryId,epoch:expected.epoch,
   dispatchTemplateHash:expected.dispatchTemplateHash,
   dispatchTransactionHash:expected.dispatchTransactionHash,
   dispatchMessageHash:expected.dispatchMessageHash,
   receiptTransactionHash:expected.receiptTransactionHash,
   receiptMessageHash:expected.receiptMessageHash,
   masterchainSeqno:heights[0],expiresAt:now+600};
 prepareTestnetReviewTask({fields,expected,now});
 return Object.freeze(fields);
}
