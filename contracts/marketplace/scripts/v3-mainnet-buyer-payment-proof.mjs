import {V4_MARKETPLACE} from "./v4-mainnet-runtime.mjs";
// S09: independently authenticated buyer-wallet -> Marketplace payment trace.
// Two distinct transactions must be anchored through official Mainnet Lite
// Client Masterchain proofs. A TON Center trace alone is NOT finality.
// This module never writes a database, signs, releases a wallet, or implies
// NFT delivery, seller payout, or reserve refund.
import {Address,Dictionary,loadMessage,loadTransaction} from "@ton/core";
import {verifyMainnetAnchoredTransaction} from "./v3-mainnet-masterchain-proof.mjs";
import {getExactTransactionCellFromBlock} from "./v3-testnet-block-inclusion.mjs";

const RAW=/^0:[0-9a-f]{64}$/;
const HASH=/^[0-9a-f]{64}$/;
const UINT64_MAX=(1n<<64n)-1n;
const RESERVE=200000000n;
const BUY_OPCODE=0x71b00100;
const eqAddress=(a,b)=>a?.toRawString()?.toLowerCase()===b;
function uint64(value){
 if(typeof value!=="string"||!/^[1-9][0-9]{0,19}$/.test(value)||
    BigInt(value)>UINT64_MAX)throw Error("Invalid Mainnet order uint64");
 return BigInt(value);
}
export function messages(cell){
 const s=cell.beginParse();
 if(s.loadUint(4)!==7)throw Error("Invalid authenticated transaction TL-B");
 s.skip(256+64+256+64+32);
 const outboundCount=s.loadUint(15);
 s.skip(4);
 const m=s.loadRef().beginParse();
 const inbound=m.loadBit()?m.loadRef():null;
 // Read ORIGINAL message Cells from the authenticated transaction. A
 // re-serialized message may have different inline/ref layout and hash.
 const outbound=m.loadDict(Dictionary.Keys.Uint(15),{
  parse:reader=>reader.loadRef(),
  serialize:()=>{throw Error("Read-only transaction message dictionary");}
 });
 if(outbound.size!==outboundCount)throw Error("Authenticated outbound count mismatch");
 m.endParse();
 return {inbound,outbound:[...outbound.values()]};
}
function successfullyExecuted(tx,{contract=false}={}){
 const phase=tx.description;
 if(phase?.type!=="generic"||phase.aborted!==false||
    phase.computePhase?.type!=="vm"||phase.computePhase.success!==true||
    phase.actionPhase?.success!==true||phase.actionPhase.resultCode!==0)
  throw Error(contract?"Marketplace buy did not execute":"Buyer wallet send did not execute");
}
/** Structural binding of authenticated transaction Cells.
 * Caller must separately verify both complete MC/shard inclusion paths.
 * Returns NO finalized flag by itself.
 */
export function inspectMainnetBuyerPaymentTraceCells({
 buyerTransactionCell,marketplaceTransactionCell,buyer,marketplace,
 productId,queryId,priceNano,messageHash
}={}){
 if(!RAW.test(buyer??"")||!RAW.test(marketplace??"")||buyer===marketplace||
    !HASH.test(messageHash??"")||
    typeof priceNano!=="string"||!/^[1-9][0-9]{0,35}$/.test(priceNano))
  throw Error("Unpinned Mainnet buyer purchase identity");
 const product=uint64(productId),query=uint64(queryId);
 if(!buyerTransactionCell||!marketplaceTransactionCell||
    typeof buyerTransactionCell.beginParse!=="function"||
    typeof marketplaceTransactionCell.beginParse!=="function")
  throw Error("Both actual buyer and Marketplace transaction Cells required");
 const buyerTx=loadTransaction(buyerTransactionCell.beginParse());
 const marketplaceTx=loadTransaction(marketplaceTransactionCell.beginParse());
 if(buyerTx.address!==BigInt("0x"+buyer.slice(2))||
    marketplaceTx.address!==BigInt("0x"+marketplace.slice(2))||
    buyerTransactionCell.hash().toString("hex")===
      marketplaceTransactionCell.hash().toString("hex"))
  throw Error("Buyer and Marketplace transaction account identities differ");
 successfullyExecuted(buyerTx);
 successfullyExecuted(marketplaceTx,{contract:true});
 const sent=messages(buyerTransactionCell);
 const received=messages(marketplaceTransactionCell);
 const matching=sent.outbound.filter(c=>c.hash().toString("hex")===messageHash);
 if(matching.length!==1||!received.inbound||
    received.inbound.hash().toString("hex")!==messageHash)
  throw Error("Exact buyer outbound and Marketplace inbound message hash mismatch");
 const buy=loadMessage(received.inbound.beginParse());
 const outbound=loadMessage(matching[0].beginParse());
 const expectedAmount=BigInt(priceNano)+RESERVE;
 for(const msg of [buy,outbound]){
  if(msg.info.type!=="internal"||
     !eqAddress(msg.info.src,buyer)||!eqAddress(msg.info.dest,marketplace)||
     msg.info.value.coins!==expectedAmount||msg.info.bounced!==false)
   throw Error("Mainnet buyer payment sender, recipient, reserve or amount mismatch");
 }
 if(buy.body.hash().toString("hex")!==outbound.body.hash().toString("hex"))
  throw Error("Mainnet buy message body mismatch");
 const body=buy.body.beginParse();
 if(body.remainingBits<32)throw Error("Missing buy opcode");
 const opcode=body.loadUint(32),signed=opcode===0x71b0020D&&marketplace===V4_MARKETPLACE;
 if((opcode!==BUY_OPCODE&&!signed)||body.loadUintBig(64)!==product||body.loadCoins()!==BigInt(priceNano)||body.loadUintBig(64)!==query)throw Error("Authenticated Mainnet buy differs from indexed order");
 const deadline=body.loadUint(32);
 if(deadline<=0)throw Error("Invalid buy deadline");
 if(signed){
  const q=body.loadRef().beginParse(),sig=body.loadRef().beginParse();
  if(q.loadUint(32)!==0x56345131||q.loadInt(32)!==-239||!eqAddress(q.loadAddress(),marketplace)||!eqAddress(q.loadAddress(),buyer)||q.loadUintBig(64)!==product)throw Error("Authenticated signed identity differs");
  const anchor=q.loadUintBig(64),expiry=q.loadUint(32);
  if(q.loadUintBig(64)!==query||q.loadUint(32)!==deadline)throw Error("Authenticated signed query differs");
  const rate=q.loadUintBig(64),observed=q.loadUint(32),fee=q.loadUint(16);q.endParse();
  if(anchor<=0n||anchor>1000000000000000n||rate<=0n||rate>1000000000n||(anchor*1000000000n+rate-1n)/rate!==BigInt(priceNano)||observed<=0||deadline<observed||deadline>observed+90||marketplaceTx.now<observed||marketplaceTx.now>deadline||(expiry!==0&&expiry<=marketplaceTx.now)||fee>500||sig.remainingBits!==512||sig.remainingRefs!==0)throw Error("Authenticated signed price or validity mismatch");
 }
 if(body.remainingBits!==0||body.remainingRefs!==0)throw Error("Authenticated buy contains trailing data");
 return Object.freeze({
  networkGlobalId:-239,buyer,marketplace,
  productId,queryId,priceNano,reserveNano:RESERVE.toString(),
  buyerTransactionHash:buyerTransactionCell.hash().toString("hex"),
  marketplaceTransactionHash:marketplaceTransactionCell.hash().toString("hex"),
  inboundMessageHash:messageHash,
  exactWalletToMarketplaceMessageVerified:true,
  bothTransactionsStructurallyValid:true,
  masterchainProofVerified:false,
  recipientFinalized:false,orderCompleted:false,
  maySign:false,mayBroadcast:false
 });
}
/** Read-only cryptographic Mainnet payment acceptance gate.
 * Inputs are immutable facts retrieved from a separately indexed order;
 * proof packages are only evidence sources, never trusted boolean claims.
 */
function verifiedMasterchainHeight(block) {
 const match=typeof block==="string"?
  block.match(/^\(-1,[0-9a-fA-F]{16},([0-9]+)\):/):null;
 if(!match||!Number.isSafeInteger(Number(match[1]))||Number(match[1])<=0)
  throw Error("Authenticated Mainnet masterchain block height missing");
 return Number(match[1]);
}

export function verifyMainnetBuyerPaymentProof({
 buyer,marketplace,productId,queryId,priceNano,
 buyerTransactionHash,marketplaceTransactionHash,messageHash,
 buyerProof,marketplaceProof
}={}){
 if(!RAW.test(buyer??"")||!RAW.test(marketplace??"")||
    !HASH.test(buyerTransactionHash??"")||
    !HASH.test(marketplaceTransactionHash??"")||
    !HASH.test(messageHash??"")||!buyerProof||!marketplaceProof)
  throw Error("Pinned Mainnet buyer payment receipts required");
 for(const [proof,account,hash] of [
  [buyerProof,buyer,buyerTransactionHash],
  [marketplaceProof,marketplace,marketplaceTransactionHash]
 ]){
  if(proof.account!==account||proof.transactionHash!==hash||
     typeof proof.transactionLt!=="string"||
     !/^[1-9][0-9]{0,19}$/.test(proof.transactionLt)||
     BigInt(proof.transactionLt)>UINT64_MAX)
   throw Error("Mainnet payment proof account/hash/LT mismatch");
 }
 // verifyMainnetAnchoredTransaction recomputes both official MC checkpoint
 // chains, shard descriptors and exact transaction inclusion. Do not accept
 // operator/relay-supplied proof flags or precomputed reports.
 const buyerVerified=verifyMainnetAnchoredTransaction(buyerProof);
 const marketplaceVerified=verifyMainnetAnchoredTransaction(marketplaceProof);
 if([buyerVerified,marketplaceVerified].some(r=>
    r.networkGlobalId!==-239||r.masterchainProofVerified!==true||
    r.exactShardDescriptorVerified!==true||r.exactTransactionIncluded!==true||
    r.maySign!==false||r.mayBroadcast!==false))
  throw Error("Independent Mainnet transaction inclusion not verified");
 const buyerCell=getExactTransactionCellFromBlock(buyerProof.shardBytes,{
  networkGlobalId:-239,shardBlock:buyerProof.shardBlock,
  account:buyer,lt:buyerProof.transactionLt,hash:buyerTransactionHash
 }).transactionCell;
 const marketplaceCell=getExactTransactionCellFromBlock(marketplaceProof.shardBytes,{
  networkGlobalId:-239,shardBlock:marketplaceProof.shardBlock,
  account:marketplace,lt:marketplaceProof.transactionLt,hash:marketplaceTransactionHash
 }).transactionCell;
 const trace=inspectMainnetBuyerPaymentTraceCells({
  buyerTransactionCell:buyerCell,marketplaceTransactionCell:marketplaceCell,
  buyer,marketplace,productId,queryId,priceNano,messageHash
 });
 return Object.freeze({
  ...trace,buyerWalletRootVerified:true,marketplaceReceiptVerified:true,
  masterchainProofVerified:true,recipientFinalized:true,
  // Retain exact independently authenticated Marketplace receipt location.
  paymentTransactionLt:marketplaceVerified.transactionLt,
  paymentMasterchainSeqno:verifiedMasterchainHeight(marketplaceVerified.masterchainBlock),
  buyerTransactionLt:buyerVerified.transactionLt,
  // Payment only. Delivery, payout and refund still require separate proofs.
  nftDeliveryFinalized:false,reserveRefundFinalized:false,
  sellerPayoutFinalized:false,platformPayoutFinalized:false,
  orderCompleted:false,maySign:false,mayBroadcast:false
 });
}
