// Read-only signer-side corroboration; never authorizes a signature.
import {inspectTestnetStatementBoc} from "./v3-testnet-statement-inspect.mjs";
import {verifyTransferFinality} from "./verify-v3-transfer-finality.mjs";
function digest(value){
 if(typeof value!=="string")return "";
 if(/^[a-fA-F0-9]{64}$/.test(value))return value.toLowerCase();
 if(/^[A-Za-z0-9+/]{43}=$/.test(value)){const b=Buffer.from(value,"base64");if(b.length===32&&b.toString("base64")===value)return b.toString("hex");}
 return "";
}
export async function corroborateSignerStatement(boc,{now=Math.floor(Date.now()/1000),verifyTransfer=verifyTransferFinality}={}){
 const s=inspectTestnetStatementBoc(boc,now);
 const evidence=await verifyTransfer({source:s.vault,recipient:s.buyer,messageHash:s.dispatchMessageHash,amountNano:s.principal,sourceTransactionHash:s.dispatchTransactionHash,recipientTransactionHash:s.receiptTransactionHash});
 const a=evidence.assessment;
 // The statement dispatchMessageHash is the finalized wire message hash;
 // in schema 2 its separate dispatchTemplateHash is a pre-send Cell hash.
 // RPC corroboration cannot authenticate the template-to-action relationship.
 // receiptMessageHash is the separate BODY cell hash recovered from buyer in_msg.
 const matches=a?.verified===true&&a.network==="testnet"&&a.source===s.vault&&a.recipient===s.buyer&&String(a.amountNano)===s.principal&&digest(a.messageHash)===s.dispatchMessageHash&&digest(a.recipientMessageBodyHash)===s.receiptMessageHash&&digest(a.sourceTransactionHash)===s.dispatchTransactionHash&&digest(a.recipientTransactionHash)===s.receiptTransactionHash;
 return {statementHash:s.statementHash,networkGlobalId:-3,schemaVersion:s.schemaVersion,
  dispatchTemplateHash:s.dispatchTemplateHash,corroborated:matches,
  ...(!matches?{diagnostics:{outbound:evidence.outbound?.reason??null,inbound:evidence.inbound?.reason??null,assessment:a?.reason??null,bodyHashMatched:digest(a?.recipientMessageBodyHash)===s.receiptMessageHash,dispatchHashMatched:digest(a?.sourceTransactionHash)===s.dispatchTransactionHash,receiptHashMatched:digest(a?.recipientTransactionHash)===s.receiptTransactionHash}}:{}),
  cryptographicFinality:false,templateActionBindingVerified:false,maySign:false,
  reason:matches?(s.schemaVersion===2?"INDEPENDENT_FINALITY_AND_TEMPLATE_ACTION_PROOF_REQUIRED":"INDEPENDENT_FINALITY_PROOF_REQUIRED"):"TRANSFER_EVIDENCE_MISMATCH"};
}
