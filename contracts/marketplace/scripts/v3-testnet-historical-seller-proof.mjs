// Read-only F05-02: find a historical Marketplace dispatch from exact shard BOC.
// Block authenticity and BOTH account anchors are independently verified by CI;
// these byte-level primitives do not independently authorize settlement signing.
import {Address, Cell, Dictionary, loadTransaction, loadMessage} from "@ton/core";
import {getExactTransactionCellFromBlock} from "./v3-testnet-block-inclusion.mjs";
import {verifyExactTransferInAuthenticatedBlock} from "./v3-testnet-block-transfer.mjs";

function originalOutboundCells(transactionCell) {
  const slice=transactionCell.beginParse();
  if(slice.loadUint(4)!==7)throw Error("Not a transaction");
  slice.skip(256+64+256+64+32);
  const count=slice.loadUint(15);
  slice.skip(4);
  const io=slice.loadRef().beginParse();
  if(io.loadBit())io.loadRef();
  const dictionary=io.loadDict(Dictionary.Keys.Uint(15),Dictionary.Values.Cell());
  io.endParse();
  if(dictionary.size!==count)throw Error("Outbound count inconsistent");
  return [...dictionary.values()];
}

export function verifyHistoricalSellerPayoutInBlock(bytes, {
  shardBlock, marketplace, seller, sellerTransaction, amountNano,
  messageHash, bodyHash, expectedCreatedLt
}) {
  if(!/^[1-9][0-9]*$/.test(String(amountNano))||
     !/^[0-9a-f]{64}$/i.test(messageHash)||!/^[0-9a-f]{64}$/i.test(bodyHash)||
     !/^[1-9][0-9]*$/.test(String(expectedCreatedLt)))throw Error("Unpinned historical transfer parameters");
  const source=Address.parse(marketplace),recipient=Address.parse(seller);
  if(source.equals(recipient))throw Error("Source equals recipient");
  const receipt=getExactTransactionCellFromBlock(bytes,{
    ...sellerTransaction,account:recipient.toRawString(),shardBlock
  });
  const receiptTx=loadTransaction(receipt.transactionCell.beginParse());
  const rd=receiptTx.description;
  if(rd.type!=="generic"||rd.aborted!==false||
    (rd.computePhase.type!=="skipped"&&!(rd.computePhase.type==="vm"&&rd.computePhase.success===true))||
    rd.actionPhase?.success===false||
    rd.creditPhase?.credit?.coins!==BigInt(amountNano))throw Error("Seller execution/credit not verified");
  if(receiptTx.inMessage?.info.type!=="internal"||
    receiptTx.inMessage.info.bounced!==false||
    receiptTx.inMessage.info.value.coins!==BigInt(amountNano)||
    receiptTx.inMessage.info.createdLt!==BigInt(expectedCreatedLt))throw Error("Seller inbound metadata mismatch");

  // Walk actual block BOC, not an RPC response. Each candidate will then be
  // authenticated through the exact HashmapAug account+LT path.
  const roots=Cell.fromBoc(bytes);
  if(roots.length!==1)throw Error("Not a single-root block");
  const pending=[roots[0]],seen=new Set(),candidates=[];
  while(pending.length){
    const cell=pending.pop();
    if(seen.has(cell))continue;
    seen.add(cell);
    if(seen.size>500000)throw Error("Block scan exceeded limit");
    pending.push(...cell.refs);
    if(cell.isExotic||cell.bits.length<4+256+64)continue;
    const s=cell.beginParse();
    if(s.loadUint(4)!==7||s.loadUintBig(256)!==BigInt("0x"+source.toRawString().split(":")[1]))continue;
    const lt=s.loadUintBig(64);
    let matches;
    try{
      matches=originalOutboundCells(cell).filter(c=>c.hash().toString("hex")===messageHash.toLowerCase());
    }catch{continue;}
    if(matches.length){
      if(matches.length!==1)throw Error("Duplicate outbound message within sender transaction");
      candidates.push({lt:lt.toString(),hash:cell.hash().toString("hex")});
    }
  }
  if(candidates.length!==1)throw Error("Unique Marketplace sender transaction not found in historical block");
  const sourceTransaction={
    account:source.toRawString(),lt:candidates[0].lt,hash:candidates[0].hash,shardBlock
  };
  const dispatch=getExactTransactionCellFromBlock(bytes,sourceTransaction);
  const sd=loadTransaction(dispatch.transactionCell.beginParse()).description;
  if(sd.type!=="generic"||sd.aborted!==false||sd.actionPhase?.success!==true)
    throw Error("Marketplace dispatch action failed");
  const exact=verifyExactTransferInAuthenticatedBlock(bytes,{
    source:source.toRawString(),recipient:recipient.toRawString(),amountNano:String(amountNano),
    messageHash,bodyHash,sourceTransaction,
    recipientTransaction:{...sellerTransaction,account:recipient.toRawString(),shardBlock}
  });
  if(!exact.fullMessageHashIndependentlyVerified||!exact.sourceTransactionIncluded||!exact.recipientTransactionIncluded)
    throw Error("Seller exact message transfer unverified");
  return {
    scope:"exact historical testnet same-shard seller payout only",
    networkGlobalId:-3,shardBlock,marketplace:source.toRawString(),seller:recipient.toRawString(),
    amountNano:String(amountNano),sellerCreditNano:String(rd.creditPhase.credit.coins),
    messageHash:messageHash.toLowerCase(),bodyHash:bodyHash.toLowerCase(),
    senderTransaction:sourceTransaction,recipientTransaction:{...sellerTransaction,account:recipient.toRawString(),shardBlock},
    senderActionSuccess:true,recipientExecutionSuccess:true,recipientCreditVerified:true,
    exactFullWireMessageVerified:true,sourceAndRecipientTransactionIncludedInBlock:true,
    shardAndAccountsMustBeAuthenticatedSeparately:true,
    payoutFinal:false,maySign:false
  };
}
