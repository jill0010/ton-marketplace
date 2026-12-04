// Offline exact wire-message binding. Block identities must separately be
// authenticated by trusted Masterchain proofs; this module never authorizes signing.
import {Address,Dictionary,loadMessage} from "@ton/core";
import {getExactTransactionCellFromBlock} from "./v3-testnet-block-inclusion.mjs";
function hexHash(value){
 if(typeof value!=="string"||!/^[0-9a-f]{64}$/i.test(value)||/^0+$/.test(value))throw Error("Invalid 256-bit digest");
 return value.toLowerCase();
}
function sameAddress(addr,expected){return addr?.toRawString()===Address.parse(expected).toRawString();}
function wireMessages(cell){
 const s=cell.beginParse();
 if(s.loadUint(4)!==7)throw Error("Invalid transaction tag");
 s.skip(256+64+256+64+32+15+2+2);
 const io=s.loadRef().beginParse();
 const inbound=io.loadBit()?io.loadRef():null;
 const outbound=io.loadDict(Dictionary.Keys.Uint(15),Dictionary.Values.Cell());
 io.endParse();
 return {inbound,outbound:[...outbound.values()]};
}
export function verifyExactTransferAcrossBlocks(sourceBytes,recipientBytes,options){
 const {source,recipient,amountNano,messageHash,bodyHash,sourceTransaction,recipientTransaction}=options;
 if(typeof amountNano!=="string"||!/^[1-9][0-9]*$/.test(amountNano))throw Error("Invalid transfer amount");
 const message=hexHash(messageHash),body=hexHash(bodyHash);
 if(!sourceTransaction||!recipientTransaction||sourceTransaction.account!==source||recipientTransaction.account!==recipient)
   throw Error("Transfer transaction accounts are not pinned");
 if(Address.parse(source).equals(Address.parse(recipient)))throw Error("Self-transfer cannot prove recipient credit");
 const dispatch=getExactTransactionCellFromBlock(sourceBytes,sourceTransaction);
 const receipt=getExactTransactionCellFromBlock(recipientBytes,recipientTransaction);
 const out=wireMessages(dispatch.transactionCell).outbound.filter(c=>c.hash().toString("hex")===message);
 const inbound=wireMessages(receipt.transactionCell).inbound;
 if(out.length!==1||!inbound||inbound.hash().toString("hex")!==message)throw Error("Exact wire message hash mismatch");
 for(const cell of [out[0],inbound]){
   const m=loadMessage(cell.beginParse());
   if(m.info.type!=="internal"||m.info.bounced||!sameAddress(m.info.src,source)||!sameAddress(m.info.dest,recipient)||
      m.info.value.coins!==BigInt(amountNano)||m.body.hash().toString("hex")!==body)
     throw Error("Transfer fields mismatch");
 }
 return {networkGlobalId:-3,source,recipient,amountNano,
   sourceTransactionHash:dispatch.locator.hash,recipientTransactionHash:receipt.locator.hash,
   sourceTransactionIncluded:true,recipientTransactionIncluded:true,
   internalTransferFieldsMatch:true,bodyHashMatches:true,
   fullMessageHashIndependentlyVerified:true,expectedFullMessageHash:message,
   distinctBlocks:sourceTransaction.shardBlock!==recipientTransaction.shardBlock,
   cryptographicTransactionInclusionVerified:false,payoutFinal:false,maySign:false};
}
export function verifyExactTransferInAuthenticatedBlock(blockBytes,options){
 if(options.sourceTransaction?.shardBlock!==options.recipientTransaction?.shardBlock)
   throw Error("Distinct shard blocks require separate block bytes");
 return verifyExactTransferAcrossBlocks(blockBytes,blockBytes,options);
}
