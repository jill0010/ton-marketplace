// F03-01: offline signer evidence gate. This deliberately DOES NOT sign,
// authorize unattended signing or assert independent operator custody.
// It checks the exact locally archived read-only evidence against the
// immutable statement, instead of accepting only an operator's boolean.
import {readFileSync,statSync} from "node:fs";
import {isAbsolute} from "node:path";
import {verifyTestnetShardAccount} from "./v3-testnet-shard-proof.mjs";
import {getExactTransactionCellFromBlock} from "./v3-testnet-block-inclusion.mjs";
import {assertExactRefundMessageCells} from "./v3-testnet-refund-message-binding.mjs";
import {verifyRefundActionToChainBinding} from "./v3-testnet-action-preimage-proof.mjs";
import {inspectTestnetStatementBoc,assertApprovedStatement} from "./v3-testnet-statement-inspect.mjs";

// Historic fixture anchors are evidence-specific and must never be treated
// as identities for an independently deployed 3/3 Vault.
const HISTORICAL_ANCHORS=[
 "(-1,8000000000000000,98361604):4DCC0D669EF17C327BB5DBE7D135E6328F7E2CAAEED3698023DAEEB767BBCB1F:82FDD12F7FF18638E65B850AEF898AD25D2A5F60720B9FD153CB9192DB94B85E",
 "(-1,8000000000000000,98360221):908E908A0218998E8DDD01611983A72F83AB8992D365B38EA59166BD24206E6A:CA3B556E163355DCE7BD3B2C58631F6704BF3BCBC01798E77692C8487062AF5B"
];
const HISTORICAL_SHARD="(0,8000000000000000,103540951):8518903CE71FC1D29911485EC95B30F54FEB3BDB4CA6B85BE7FB69CAB76E7EB3:A2E82E6710997614C94BED5B62AC3ECDFE1D4799561C5D1C517340799110416E";
function same(actual,expected,label){
 if(actual!==expected)throw Error("Evidence mismatch: "+label);
}
export function inspectHistoricalRefundEvidence(statementBoc,approval,evidence,signerIndex,now=Math.floor(Date.now()/1000)){
 const s=inspectTestnetStatementBoc(statementBoc,now);
 // Compatibility with the archived historical refund is for evidence review
 // only; do not repurpose this fixture to accept any independent 3/3 order.
 if(s.schemaVersion!==1) throw Error("Historical fixture is schema 1 only; fresh schema-2 settlement requires independent chain-proof review");
 assertApprovedStatement(s,approval,signerIndex,now);
 if(!evidence||typeof evidence!=="object"||evidence.networkGlobalId!==-3||evidence.testnetOnly!==true)
  throw Error("Missing local testnet evidence");
 // Merkle root provenance is not inferred from JSON alone. These values
 // describe a separately checked historical workflow and are not a
 // cryptographic substitute for independently validating its artifacts.
 if(evidence.proofChain?.checkpointToSourceRun!==46556234701||
    evidence.proofChain?.historicalRun!==46648443334||
    evidence.proofChain?.authenticatedSourceBlock!==HISTORICAL_ANCHORS[0]||
    evidence.proofChain?.authenticatedMasterchainBlock!==HISTORICAL_ANCHORS[1]||
    evidence.proofChain?.authenticatedShardBlock!==HISTORICAL_SHARD)
   throw Error("Missing exact historical proof provenance");
 const r=evidence.historicalRefund;
 if(!r||r.exactMessageAndAmountVerified!==true||
    r.transactionIncludedInExactBlock!==true||
    r.networkGlobalId!==-3||r.maySign!==false||
    r.shardBlock!==HISTORICAL_SHARD)
  throw Error("Historical refund proof not matched");
 same(s.vault,r.source,"vault");
 same(s.buyer,r.recipient,"buyer");
 same(s.principal,r.amountNano,"principal");
 same(s.settledAmount,r.amountNano,"settledAmount");
 same(s.dispatchTransactionHash,r.dispatchTransactionHash,"dispatch transaction");
 same(s.receiptTransactionHash,r.receiptTransactionHash,"receipt transaction");
 same(s.dispatchMessageHash,r.messageHash,"full message");
 same(s.receiptMessageHash,r.recipientMessageBodyHash,"body message");
 // An old proof cannot authorize a new order or a new epoch. This is a
 // historical evidence inspection only: do not expose maySign=true.
 return {networkGlobalId:-3,statementHash:s.statementHash,signerIndex,
  historicalEvidenceFieldsMatched:true,cryptographicProofRevalidatedLocally:false,
  independentCustodyVerified:false,maySign:false};
}

// New isolated 3/3 orders have distinct Vault, proof-chain and on-chain
// identities; there is intentionally no fallback to the historical fixture.
// Until a locally verified proof bundle and the explicit schema-2 action
// binding gate exist, this path must fail closed before any key is read.
export function inspectIndependent3of3SettlementEvidence(statementBoc,approval,evidence,signerIndex,now=Math.floor(Date.now()/1000)) {
 const s=inspectTestnetStatementBoc(statementBoc,now);
 assertApprovedStatement(s,approval,signerIndex,now);
 if(s.schemaVersion!==2) throw Error("Independent 3/3 settlement requires schema 2");
 if(evidence?.networkGlobalId!==-3||evidence?.testnetOnly!==true)
   throw Error("Missing testnet evidence identity");
 throw Error("INDEPENDENT_3OF3_CRYPTOGRAPHIC_PROOF_AND_TEMPLATE_ACTION_BINDING_NOT_VERIFIED");
}
// Revalidate actual block bytes and both transaction identities locally.
// This read-only entry point deliberately does not authorize signing.
export function verifyIndependentRefundChain(statementBoc,approval,evidence,signerIndex,local,now=Math.floor(Date.now()/1000)){
 const s=inspectTestnetStatementBoc(statementBoc,now);
 assertApprovedStatement(s,approval,signerIndex,now);
 if(s.schemaVersion!==2||evidence?.networkGlobalId!==-3||evidence?.testnetOnly!==true)
  throw Error("Independent schema-2 testnet evidence required");
 if(!local||![local.binary,local.config,local.dispatchBlockFile,local.receiptBlockFile].every(p=>typeof p==="string"&&isAbsolute(p)))
  throw Error("Absolute local proof paths required");
 if(local.actionListFile!==undefined&&
   (typeof local.actionListFile!=="string"||!isAbsolute(local.actionListFile)))
  throw Error("Absolute historical c5 proof path required");
 function verifySide(side,account,hash,file){
  if(!side||side.masterchainSeqno!==s.masterchainSeqno)throw Error("Statement Masterchain anchor mismatch");
  const anchor=verifyTestnetShardAccount({binary:local.binary,config:local.config,serverIndex:local.serverIndex??0,
   masterchainSeqno:side.masterchainSeqno,masterchainRootHash:side.masterchainRootHash,
   masterchainFileHash:side.masterchainFileHash,shardBlock:side.shardBlock,account});
  if(anchor.networkGlobalId!==-3||!anchor.masterchainProofVerified||!anchor.shardDescriptorChecked)
   throw Error("Missing authenticated shard");
  return getExactTransactionCellFromBlock(readFileSync(file),{account,hash,lt:side.lt,shardBlock:anchor.shardBlock});
 }
 if(!evidence.dispatch||!evidence.receipt)throw Error("Both refund transaction evidence sides required");
 if(evidence.dispatch.masterchainSeqno!==evidence.receipt.masterchainSeqno||
    evidence.dispatch.masterchainRootHash!==evidence.receipt.masterchainRootHash||
    evidence.dispatch.masterchainFileHash!==evidence.receipt.masterchainFileHash)
   throw Error("Dispatch and receipt must share the exact authenticated Masterchain anchor");
 const d=verifySide(evidence.dispatch,s.vault,s.dispatchTransactionHash,local.dispatchBlockFile);
 const r=verifySide(evidence.receipt,s.buyer,s.receiptTransactionHash,local.receiptBlockFile);
 const matched=assertExactRefundMessageCells(d.transactionCell,r.transactionCell,{source:s.vault,recipient:s.buyer,
  amountNano:s.principal,messageHash:s.dispatchMessageHash,receiptBodyHash:s.receiptMessageHash});
 // c5 is a *binary preimage*, never a JSON boolean. Only an authenticated
 // dispatch transaction can supply the action_list_hash commitment. We read
 // c5 after both transaction proofs, and never grant signing in this adapter.
 let action=null;
 if(local.actionListFile!==undefined){
  const size=statSync(local.actionListFile).size;
  if(size<1||size>131072)throw Error("Historical c5 BOC size out of bounds");
  action=verifyRefundActionToChainBinding({
   dispatchTransactionCell:d.transactionCell,receiptTransactionCell:r.transactionCell,source:s.vault,actualMessageHash:s.dispatchMessageHash,actionListBoc:readFileSync(local.actionListFile),
   storedTemplateHash:s.dispatchTemplateHash,buyer:s.buyer,
   amountNano:s.principal,receiptBodyHash:s.receiptMessageHash
  });
  if(action.dispatchTransactionHash!==s.dispatchTransactionHash||
     action.templateActionBindingVerified!==true||action.templateToExactMessageBindingVerified!==true||action.maySign!==false)
   throw Error("Historical c5 not bound to independently authenticated refund");
 }
 return {...matched,statementHash:s.statementHash,masterchainProofVerified:true,
  exactTransactionBlocksVerified:true,
  actionListPreimageVerified:action?.actionListPreimageVerified===true,
  templateActionBindingVerified:action?.templateActionBindingVerified===true,
  templateToExactMessageBindingVerified:action?.templateToExactMessageBindingVerified===true,
  independentCustodyVerified:false,maySign:false,mayBroadcast:false};
}
export function readHistoricalRefundEvidenceFile(filePath){
 if(typeof filePath!=="string"||!isAbsolute(filePath)||filePath.length>1024)throw Error("Absolute local evidence path required");
 const data=readFileSync(filePath);
 if(data.length>131072)throw Error("Evidence file too large");
 return JSON.parse(data.toString("utf8"));
}
