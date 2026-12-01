// Offline, testnet-only exact transfer binding from a block-anchored
// transaction pair. This does NOT authenticate the shard descriptor;
// the caller must separately verify its Masterchain proof.
import {Address,Cell} from "@ton/core";
import {getExactTransactionCellFromBlock} from "./v3-testnet-block-inclusion.mjs";
function hexHash(value){
 if(typeof value!=="string"||!/^[0-9a-f]{64}$/i.test(value)||/^0+$/.test(value))throw Error("Invalid 256-bit digest");
 return value.toLowerCase();
}
function sameAddress(addr,expected){
 return addr?.toRawString()===Address.parse(expected).toRawString();
}
function internalMessages(tx){
 return [...tx.outMessages.values()].filter(msg=>msg.info.type==="internal");
}
export function verifyExactTransferInAuthenticatedBlock(blockBytes,options){
 const {source,recipient,amountNano,messageHash,bodyHash,sourceTransaction,recipientTransaction}=options;
 if(typeof amountNano!=="string"||!/^[1-9][0-9]*$/.test(amountNano))throw Error("Invalid transfer amount");
 const message=hexHash(messageHash),body=hexHash(bodyHash);
 if(!sourceTransaction||!recipientTransaction||
    sourceTransaction.account!==source||recipientTransaction.account!==recipient)
   throw Error("Transfer transaction accounts are not pinned");
 if(source===recipient)throw Error("Self-transfer cannot prove recipient credit");
 if(sourceTransaction.shardBlock!==recipientTransaction.shardBlock)
   throw Error("Distinct shard blocks require independently authenticated proofs");
 const dispatch=getExactTransactionCellFromBlock(blockBytes,sourceTransaction);
 const receipt=getExactTransactionCellFromBlock(blockBytes,recipientTransaction);
 const sent=internalMessages(dispatch.transaction).filter(m=>
   sameAddress(m.info.src,source)&&sameAddress(m.info.dest,recipient)&&
   m.info.value.coins===BigInt(amountNano)&&m.body.hash().toString("hex")===body
 );
 const inbound=receipt.transaction.inMessage;
 if(sent.length!==1||!inbound||inbound.info.type!=="internal"||
   !sameAddress(inbound.info.src,source)||!sameAddress(inbound.info.dest,recipient)||
   inbound.info.value.coins!==BigInt(amountNano)||inbound.body.hash().toString("hex")!==body)
   throw Error("Source outbound and recipient inbound transfer mismatch");
 // @ton/core loadMessage reconstructs message fields, not the original
 // wire Cell shape. Compare the full canonical wire message identity via
 // original in/out message Cell refs when available; do not claim a full
 // hash match solely from the re-encoded semantic Message object.
 // The full hash remains a separate mandatory signing release gate.
 return {networkGlobalId:-3,source,recipient,amountNano,
   sourceTransactionHash:dispatch.locator.hash,recipientTransactionHash:receipt.locator.hash,
   sourceTransactionIncluded:true,recipientTransactionIncluded:true,
   internalTransferFieldsMatch:true,bodyHashMatches:true,
   fullMessageHashIndependentlyVerified:false,
   expectedFullMessageHash:message,
   cryptographicTransactionInclusionVerified:false,maySign:false};
}
