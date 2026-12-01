// F03-01: offline signer evidence gate. This deliberately DOES NOT sign,
// authorize unattended signing or assert independent operator custody.
// It checks the exact locally archived read-only evidence against the
// immutable statement, instead of accepting only an operator's boolean.
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {inspectTestnetStatementBoc,assertApprovedStatement} from "./v3-testnet-statement-inspect.mjs";

const HASH=/^[0-9a-f]{64}$/;
const BLOCK=/^\(0,[0-9a-f]{16},\d+\):[0-9a-f]{64}:[0-9a-f]{64}$/i;
const anchorValues=[
 "(-1,8000000000000000,98361604):4DCC0D669EF17C327BB5DBE7D135E6328F7E2CAAEED3698023DAEEB767BBCB1F:82FDD12F7FF18638E65B850AEF898AD25D2A5F60720B9FD153CB9192DB94B85E",
 "(-1,8000000000000000,98360221):908E908A0218998E8DDD01611983A72F83AB8992D365B38EA59166BD24206E6A:CA3B556E163355DCE7BD3B2C58631F6704BF3BCBC01798E77692C8487062AF5B"
];
const SHARD="(0,8000000000000000,103540951):8518903CE71FC1D29911485EC95B30F54FEB3BDB4CA6B85BE7FB69CAB76E7EB3:A2E82E6710997614C94BED5B62AC3ECDFE1D4799561C5D1C517340799110416E";
function requiredHex(value,label){
 if(typeof value!=="string"||!HASH.test(value)||/^0+$/.test(value))throw Error("Invalid "+label);
 return value;
}
function same(actual,expected,label){
 if(actual!==expected)throw Error("Evidence mismatch: "+label);
}
export function inspectHistoricalRefundEvidence(statementBoc,approval,evidence,signerIndex,now=Math.floor(Date.now()/1000)){
 const s=inspectTestnetStatementBoc(statementBoc,now);
 assertApprovedStatement(s,approval,signerIndex,now);
 if(!evidence||typeof evidence!=="object"||evidence.networkGlobalId!==-3||evidence.testnetOnly!==true)
  throw Error("Missing local testnet evidence");
 // Merkle root provenance is not inferred from JSON alone. These values
 // describe a separately checked historical workflow and are not a
 // cryptographic substitute for independently validating its artifacts.
 if(evidence.proofChain?.checkpointToSourceRun!==46556234701||
    evidence.proofChain?.historicalRun!==46648443334||
    evidence.proofChain?.authenticatedSourceBlock!==anchorValues[0]||
    evidence.proofChain?.authenticatedMasterchainBlock!==anchorValues[1]||
    evidence.proofChain?.authenticatedShardBlock!==SHARD)
   throw Error("Missing exact historical proof provenance");
 const r=evidence.historicalRefund;
 if(!r||r.exactMessageAndAmountVerified!==true||
    r.transactionIncludedInExactBlock!==true||
    r.networkGlobalId!==-3||r.maySign!==false||
    r.shardBlock!==SHARD)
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
export function readHistoricalRefundEvidenceFile(filePath){
 if(typeof filePath!=="string"||!filePath.startsWith("/")||filePath.length>1024)throw Error("Absolute local evidence path required");
 const data=readFileSync(filePath);
 if(data.length>131072)throw Error("Evidence file too large");
 return JSON.parse(data.toString("utf8"));
}
