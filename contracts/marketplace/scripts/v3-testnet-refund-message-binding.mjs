// Offline read-only binding of an actual TON testnet refund to its two
// transactions. Inputs are transaction Cells from an already authenticated
// shard block; this function does NOT authenticate the shard by itself.
import {Dictionary,loadMessage,loadTransaction} from "@ton/core";
import {getExactTransactionCellFromBlock} from "./v3-testnet-block-inclusion.mjs";

const HASH=/^[0-9a-f]{64}$/i;
const address=v=>v?.toRawString()?.toLowerCase();
function rawMessages(cell) {
 const s=cell.beginParse();
 if(s.loadUint(4)!==7)throw Error("Invalid transaction type");
 s.skip(256+64+256+64+32);
 const count=s.loadUint(15);
 s.skip(4); // orig_status and end_status, 2 bits each
 const m=s.loadRef().beginParse();
 const inbound=m.loadBit()?m.loadRef():null;
 // Preserve the original Message Cells. Re-serialization might change
 // inline/ref layout and therefore change the actual on-chain Cell hash.
 const outs=m.loadDict(Dictionary.Keys.Uint(15),{
  parse: v=>v.loadRef(),
  serialize:()=>{throw Error("Read-only raw dictionary");}
 });
 m.endParse();
 if(outs.size!==count)throw Error("Transaction outbound count mismatch");
 return {inbound,outbound:[...outs.values()]};
}
export function assertExactRefundMessageCells(dispatchCell,receiptCell,{source,recipient,amountNano,messageHash,receiptBodyHash}){
 if(!/^0:[0-9a-f]{64}$/i.test(source)||!/^0:[0-9a-f]{64}$/i.test(recipient)||source.toLowerCase()===recipient.toLowerCase()||
  !/^[1-9][0-9]*$/.test(String(amountNano))||typeof messageHash!=="string"||!HASH.test(messageHash))
  throw Error("Invalid expected refund message identity");
 if(receiptBodyHash!==undefined&&(typeof receiptBodyHash!=="string"||!HASH.test(receiptBodyHash)))
  throw Error("Invalid expected receipt body hash");
 const dispatch=loadTransaction(dispatchCell.beginParse());
 const receipt=loadTransaction(receiptCell.beginParse());
 const sd=dispatch.description,rd=receipt.description;
 if(sd.type!=="generic"||sd.aborted!==false||sd.actionPhase?.success!==true)
  throw Error("Vault dispatch action not successful");
 // ActionPhase commits to an action-list hash in the authenticated transaction.
 // It does NOT contain the action-list Cell preimage, so this is evidence of
 // its on-chain commitment but NOT proof of the original send-msg template.
 const actionListHash=sd.actionPhase.actionListHash;
 if(typeof actionListHash!=="bigint"||actionListHash<=0n||actionListHash>=(1n<<256n))
  throw Error("Missing valid historical dispatch action-list commitment");
 const actionListHashHex=actionListHash.toString(16).padStart(64,"0");
 if(sd.actionPhase.messagesCreated<1||sd.actionPhase.totalActions<1)
  throw Error("Historical dispatch action phase recorded no message action");
 if(rd.type!=="generic"||rd.aborted!==false||
  (rd.computePhase.type!=="skipped"&&!(rd.computePhase.type==="vm"&&rd.computePhase.success===true))||
  rd.actionPhase?.success===false)
  throw Error("Recipient transaction not successful");
 const out=rawMessages(dispatchCell).outbound;
 const input=rawMessages(receiptCell).inbound;
 const matches=out.filter(c=>c.hash().toString("hex")===messageHash.toLowerCase());
 if(matches.length!==1||!input||input.hash().toString("hex")!==messageHash.toLowerCase())
  throw Error("Unique outbound/inbound message Cell hash mismatch");
 const sent=loadMessage(matches[0].beginParse());
 const received=loadMessage(input.beginParse());
 for(const msg of [sent,received]) {
  const info=msg.info;
  if(info.type!=="internal"||info.bounced!==false||
   address(info.src)!==source.toLowerCase()||address(info.dest)!==recipient.toLowerCase()||
   info.value.coins!==BigInt(amountNano))
   throw Error("Refund sender/receiver/amount/bounced mismatch");
 }
 const outboundBodyHash=sent.body.hash().toString("hex");
 const inboundBodyHash=received.body.hash().toString("hex");
 if(outboundBodyHash!==inboundBodyHash||
   (receiptBodyHash!==undefined&&receiptBodyHash.toLowerCase()!==inboundBodyHash))
  throw Error("Refund message body digest mismatch");
 return {networkGlobalId:-3,source:source.toLowerCase(),recipient:recipient.toLowerCase(),
  amountNano:String(amountNano),messageHash:messageHash.toLowerCase(),
  recipientMessageBodyHash:inboundBodyHash,dispatchTransactionHash:dispatchCell.hash().toString("hex"),
  receiptTransactionHash:receiptCell.hash().toString("hex"),
  exactMessageAndAmountVerified:true,authenticatedShardRequired:true,
  dispatchActionListHash:actionListHashHex,
  dispatchActionCount:sd.actionPhase.totalActions,
  dispatchMessagesCreated:sd.actionPhase.messagesCreated,
  dispatchActionResultCode:sd.actionPhase.resultCode,
  actionListHashCommittedInTransaction:true,
  actionListPreimageVerified:false,
  independentSignerApproved:false,maySign:false};
}
export function verifyExactRefundInBlock(blockBytes,{shardBlock,dispatch,receipt,amountNano,messageHash,receiptBodyHash}){
 if(!dispatch||!receipt||dispatch.account.toLowerCase()===receipt.account.toLowerCase())
  throw Error("Separate Vault and buyer transactions required");
 const d=getExactTransactionCellFromBlock(blockBytes,{...dispatch,shardBlock});
 const r=getExactTransactionCellFromBlock(blockBytes,{...receipt,shardBlock});
 return {...assertExactRefundMessageCells(d.transactionCell,r.transactionCell,{
  source:dispatch.account,recipient:receipt.account,amountNano,messageHash,receiptBodyHash
 }),shardBlock,transactionIncludedInExactBlock:true,cryptographicTransactionInclusionVerified:false,maySign:false};
}


/**
 * Read-only audit of the two distinct dispatch commitments.
 * A reconstructed pre-send template plus an exact outbound/inbound message
 * match does not by itself authenticate the transaction's action list or
 * prove a Masterchain-finalized shard ancestry. Never unlock signing here.
 */
export function auditRefundTemplateAndChainMessage({
  storedTemplateHash, reconstructedTemplateCell, actualMessageHash,
  verifiedMessageBinding, authenticatedActionList = false,
  masterchainFinalityVerified = false,
}) {
  for (const [name, hash] of Object.entries({storedTemplateHash, actualMessageHash})) {
    if (typeof hash !== "string" || !HASH.test(hash) || /^0{64}$/i.test(hash))
      throw Error("Invalid " + name);
  }
  if (!reconstructedTemplateCell || typeof reconstructedTemplateCell.hash !== "function")
    throw Error("Reconstructed template Cell required");
  const calculatedTemplateHash = reconstructedTemplateCell.hash().toString("hex");
  if (calculatedTemplateHash !== storedTemplateHash.toLowerCase())
    throw Error("Vault template hash does not match reconstructed Cell");
  if (verifiedMessageBinding?.exactMessageAndAmountVerified !== true ||
      verifiedMessageBinding.messageHash !== actualMessageHash.toLowerCase())
    throw Error("Actual refund message binding not established");
  // These inputs are metadata only. Neither is accepted as an authorization
  // to release or sign; independently verified action-list and finality
  // evidence must be handled by a separate security gate.
  return {
    storedTemplateHash: storedTemplateHash.toLowerCase(),
    reconstructedTemplateHash: calculatedTemplateHash,
    actualMessageHash: actualMessageHash.toLowerCase(),
    templateReconstructionMatched: true,
    exactOutboundInboundMessageMatched: true,
    authenticatedActionListEvidencePresent: authenticatedActionList === true,
    masterchainFinalityEvidencePresent: masterchainFinalityVerified === true,
    cryptographicTemplateToChainBindingProven: false,
    signingBlocked: true,
    maySign: false,
    mayBroadcast: false,
    reason: "UNPROVEN_PRE_SEND_TO_ONCHAIN_MESSAGE_HASH_BINDING",
  };
}
