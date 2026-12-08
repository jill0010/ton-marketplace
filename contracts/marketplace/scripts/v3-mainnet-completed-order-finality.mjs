// S09 continuation of the existing read-only native Mainnet payment verifier.
// A third-party trace, status flag, getter or signed statement alone cannot
// complete an order. Every relevant original transaction and connecting
// message Cell is independently authenticated against the pinned MC chain.
import {loadMessage} from "@ton/core";
import {V4_DEPLOYMENT,V4_MARKETPLACE} from "./v4-mainnet-runtime.mjs";
import {messages,inspectMainnetBuyerPaymentTraceCells} from "./v3-mainnet-buyer-payment-proof.mjs";
import {createMainnetFinalityTraceReader} from "./v3-mainnet-payment-proof-acquire.mjs";
import {inspectNetworkStatementBoc} from "./v3-testnet-statement-inspect.mjs";

const RAW=/^0:[0-9a-f]{64}$/,HASH=/^[0-9a-f]{64}$/,DEC=/^[1-9][0-9]{0,19}$/;
const address=x=>x?.toRawString()?.toLowerCase();
const hash=c=>c.hash().toString("hex");
function assert(ok,why){if(!ok)throw Error("Mainnet completed order: "+why);}
function success(t){
 const p=t.transaction.description;
 assert(p?.type==="generic"&&p.aborted===false&&p.computePhase?.type==="vm"&&
  p.computePhase.success===true&&p.actionPhase?.success===true&&p.actionPhase.resultCode===0,
  "unsuccessful authenticated transaction");
}
function message(cell,source,dest,opcode){
 assert(!!cell,"missing original message Cell");
 const m=loadMessage(cell.beginParse());
 assert(m.info.type==="internal"&&m.info.bounced===false&&
  address(m.info.src)===source&&address(m.info.dest)===dest,"message sender/recipient/bounce mismatch");
 const s=m.body.beginParse();
 assert(s.remainingBits>=32&&s.loadUint(32)===opcode,"message opcode mismatch");
 return {cell,m,s};
}
function inbound(t,source,opcode){
 success(t);
 return message(messages(t.transactionCell).inbound,source,t.account,opcode);
}
function outbound(t,dest,opcode){
 success(t);
 const selected=messages(t.transactionCell).outbound.filter(c=>{
  try{message(c,t.account,dest,opcode);return true;}catch{return false;}
 });
 assert(selected.length===1,"missing or ambiguous original outbound message");
 return message(selected[0],t.account,dest,opcode);
}
function noTail(s){assert(s.remainingBits===0&&s.remainingRefs===0,"unexpected message body tail");}
function positive(s){const n=s.loadUintBig(64);assert(n>0n,"zero operation/query identity");return n.toString();}
function eq64(s,value,label){assert(s.loadUintBig(64).toString()===value,label);}
function eqAddr(s,value,label){assert(address(s.loadAddress())===value,label);}
function msgHash(t){const c=messages(t.transactionCell).inbound;assert(!!c,"missing receipt inbound Cell");return hash(c);}
function receipt(kind,t,query,amount){
 return Object.freeze({evidence_kind:kind,account_raw:t.account,tx_hash:t.transactionHash,
  message_hash:msgHash(t),lt:t.transactionLt,query_id:query,amount_nano:amount,
  block_seqno:t.masterchainSeqno});
}
export function inspectMainnetPayoutBody(body,{opcode,orderId,amount,value}){
 assert(value===BigInt(amount),"payout amount mismatch");
 const s=body.beginParse();
 assert(s.loadUint(32)===opcode,"payout opcode mismatch");
 eq64(s,orderId,"payout order mismatch");
 const operation=positive(s),query=positive(s);noTail(s);
 return {operation,query};
}

// These deployment addresses are the existing S09 Mainnet deployment, not
// caller-selected arbitrary contracts. The indexed seller/NFT/buyer are
// matched to original authenticated purchase and delivery messages.
const DEPLOYMENT=Object.freeze({
 marketplace:"0:6de97f05e5fe954504066d512295ccc35db0edb91c6ab2d3f0bdd898791b14a5",
 escrow:"0:99c65062b622c4f9eba9524732cf76ff22a1481f009c64ffa76acbe9e8e9f43f",
 coordinator:"0:1b3ed8a010be93fd5c918c239b73af10c484156e24a27cb73318308bacdec61f",
 verifier:"0:c83becb433f5880bc9214a36b31bfebe1779e5f1fac8752c9dbb3719b5793a47",
 treasury:"0:132954d3ce0d2195c01dd6005096f07a26b4cc46281f27077686cca4692503d7"
});
// V4 uses the purchase-time fee, never the current mutable fee getter.
// For fixed TON orders, the exact authenticated delivery transaction's
// outgoing seller amount determines the fee; the approved contract code
// enforces the basis points at purchase. For anchored orders, additionally
// compare against the fee committed in the authenticated signed quote.
export function verifyCompletedPayoutAmounts({gross,sellerAmount,platformAmount,v4=false,signedFeeBps=null}){
 assert(typeof gross==="bigint"&&gross>0n&&typeof sellerAmount==="bigint"&&sellerAmount>0n&&typeof platformAmount==="bigint"&&platformAmount>=0n,"invalid payout amounts");
 assert(sellerAmount+platformAmount===gross,"payout conservation");
 if(!v4){assert(platformAmount===gross*3n/100n&&platformAmount>0n,"V3 fixed fee mismatch");}
 else {
  assert(platformAmount<=gross*500n/10000n,"V4 fee exceeds five percent");
  // Reject amounts that cannot be produced by any allowed integer bps.
  const minBps=(platformAmount*10000n+gross-1n)/gross;
  assert(minBps<=500n&&gross*minBps/10000n===platformAmount,"V4 fee is not a valid basis-point amount");
  if(signedFeeBps!==null)assert(Number.isInteger(signedFeeBps)&&signedFeeBps>=0&&signedFeeBps<=500&&platformAmount===gross*BigInt(signedFeeBps)/10000n,"signed purchase fee mismatch");
 }
 return {sellerAmount,fee:platformAmount};
}
export async function verifyMainnetCompletedOrder({order,binary,config}={}){
 const d=order?.marketplace===V4_MARKETPLACE?V4_DEPLOYMENT:DEPLOYMENT;
 assert(order?.networkGlobalId===-239&&order.marketplace===d.marketplace&&order.escrow===d.escrow&&
  [order.buyer,order.seller,order.nft,order.vault].every(x=>RAW.test(x??""))&&
  [order.paymentTxHash,order.inboundMessageHash,order.statementHash].every(x=>HASH.test(x??""))&&
  [order.orderId,order.productId,order.queryId].every(x=>DEC.test(x??""))&&
  order.reserveNano==="200000000"&&/^[1-9][0-9]{0,35}$/.test(order.priceNano??""),
  "invalid indexed order identity");
 const reader=createMainnetFinalityTraceReader({binary,config});
 async function follow(parent,dest,opcode){
  const sent=outbound(parent,dest,opcode);
  const child=await reader.byMessage(dest,hash(sent.cell),"in");
  const got=inbound(child,parent.account,opcode);
  assert(hash(got.cell)===hash(sent.cell),"original outbound/inbound message hash mismatch");
  return child;
 }
 async function parent(child,source,opcode){
  const got=inbound(child,source,opcode);
  const prev=await reader.byMessage(source,hash(got.cell),"out");
  const sent=outbound(prev,child.account,opcode);
  assert(hash(got.cell)===hash(sent.cell),"original parent message hash mismatch");
  return prev;
 }
 const pay=await reader.byHash(order.marketplace,order.paymentTxHash);
 const payCell=messages(pay.transactionCell).inbound;
 assert(!!payCell,"missing purchase message");
 const buyOpcode=loadMessage(payCell.beginParse()).body.beginParse().loadUint(32);
 assert(buyOpcode===0x71b00100||(order.marketplace===V4_MARKETPLACE&&buyOpcode===0x71b0020D),"unexpected purchase opcode");
 const buyerTx=await parent(pay,order.buyer,buyOpcode);
 inspectMainnetBuyerPaymentTraceCells({
  buyerTransactionCell:buyerTx.transactionCell,marketplaceTransactionCell:pay.transactionCell,
  buyer:order.buyer,marketplace:order.marketplace,productId:order.productId,
  queryId:order.queryId,priceNano:order.priceNano,messageHash:order.inboundMessageHash
 });
 const alloc=await follow(pay,d.coordinator,0x72730601);
 const allocBody=inbound(alloc,order.marketplace,0x72730601).s;
 eq64(allocBody,order.orderId,"allocation order");eqAddr(allocBody,order.buyer,"allocation buyer");
 assert(allocBody.loadUintBig(256).toString(16).padStart(64,"0")===
  hash(inbound(pay,order.buyer,buyOpcode).m.body),"allocation payment body commitment");
 noTail(allocBody);
 const fund=await follow(alloc,order.vault,0x72730501);
 const funded=await follow(fund,d.coordinator,0x72730505);
 const bound=await follow(funded,order.marketplace,0x72730602);
 const release=await follow(bound,order.escrow,0x71b00002);
 const releaseBody=inbound(release,order.marketplace,0x71b00002).s;
 eq64(releaseBody,order.orderId,"release order");eq64(releaseBody,order.productId,"release product");
 const escrowId=positive(releaseBody),releaseQuery=positive(releaseBody);
 eqAddr(releaseBody,order.buyer,"release buyer");noTail(releaseBody);
 const nft=await follow(release,order.nft,0x5fcc3d14);
 const transfer=inbound(nft,order.escrow,0x5fcc3d14).s;
 eq64(transfer,releaseQuery,"NFT transfer query");eqAddr(transfer,order.buyer,"NFT new owner");
 eqAddr(transfer,order.escrow,"NFT response destination");
 // The authenticated NFT's ownership notification and excesses both bind
 // the same transfer query. This checks historical delivery, not current
 // ownership, so a later legitimate resale does not invalidate the order.
 const ownership=await follow(nft,order.buyer,0x05138d91);
 const assigned=inbound(ownership,order.nft,0x05138d91).s;
 eq64(assigned,releaseQuery,"NFT assigned query");eqAddr(assigned,order.escrow,"NFT previous owner");
 const excess=await follow(nft,order.escrow,0xd53276db);
 const excessBody=inbound(excess,order.nft,0xd53276db).s;
 eq64(excessBody,releaseQuery,"NFT excesses query");noTail(excessBody);
 const delivered=await follow(excess,order.marketplace,0x71b00003);
 const delivery=inbound(delivered,order.escrow,0x71b00003).s;
 eq64(delivery,order.orderId,"delivery order");eq64(delivery,order.productId,"delivery product");
 eq64(delivery,escrowId,"delivery escrow");eq64(delivery,releaseQuery,"delivery query");
 eqAddr(delivery,order.nft,"delivery NFT");eqAddr(delivery,order.buyer,"delivery buyer");noTail(delivery);
 const v4=order.marketplace===V4_MARKETPLACE,gross=BigInt(order.priceNano);
 const sellerOut=outbound(delivered,order.seller,0x71b00101);
 // Count the platform opcode across all authenticated outbound messages;
 // no synthetic receipt for a zero fee and no silently ignored wrong recipient.
 const platformCells=messages(delivered.transactionCell).outbound.filter(c=>{
  const m=loadMessage(c.beginParse()),s=m.body.beginParse();return s.remainingBits>=32&&s.loadUint(32)===0x71b00102;
 });
 assert(platformCells.length<=1,"ambiguous platform payout");
 const platformOut=platformCells.length?message(platformCells[0],order.marketplace,d.treasury,0x71b00102):null;
 let signedFeeBps=null;
 if(buyOpcode===0x71b0020D){
  const b=inbound(pay,order.buyer,buyOpcode).s;
  b.loadUintBig(64);b.loadCoins();b.loadUintBig(64);b.loadUint(32);
  const q=b.loadRef().beginParse();
  q.loadUint(32);q.loadInt(32);q.loadAddress();q.loadAddress();q.loadUintBig(64);q.loadUintBig(64);q.loadUint(32);q.loadUintBig(64);q.loadUint(32);q.loadUintBig(64);q.loadUint(32);
  signedFeeBps=q.loadUint(16);noTail(q);
 }
 const {sellerAmount,fee}=verifyCompletedPayoutAmounts({gross,sellerAmount:sellerOut.m.info.value.coins,platformAmount:platformOut?.m.info.value.coins??0n,v4,signedFeeBps});
 assert((fee>0n)===!!platformOut,"zero fee payout mismatch");
 const seller=await follow(delivered,order.seller,0x71b00101);
 const sellerMsg=inbound(seller,order.marketplace,0x71b00101).m;
 const sellerId=inspectMainnetPayoutBody(sellerMsg.body,{opcode:0x71b00101,orderId:order.orderId,
  amount:sellerAmount.toString(),value:sellerMsg.info.value.coins});
 let platformReceipt=null;
 if(fee>0n){
  const platform=await follow(delivered,d.treasury,0x71b00102);
  const platformMsg=inbound(platform,order.marketplace,0x71b00102).m;
  const feeId=inspectMainnetPayoutBody(platformMsg.body,{opcode:0x71b00102,orderId:order.orderId,
   amount:fee.toString(),value:platformMsg.info.value.coins});
  assert(sellerId.operation!==feeId.operation&&sellerId.query!==feeId.query,"reused payout identity");
  platformReceipt=receipt("platform_payout",platform,feeId.query,fee.toString());
 }
 const dispatch=await follow(delivered,order.vault,0x72730502);
 const dispatchBody=inbound(dispatch,order.marketplace,0x72730502).s;
 eq64(dispatchBody,order.orderId,"refund dispatch order");noTail(dispatchBody);
 const refund=await follow(dispatch,order.buyer,0x72730506);
 const refundMsg=inbound(refund,order.vault,0x72730506);
 eq64(refundMsg.s,order.orderId,"refund order");
 const operation=positive(refundMsg.s),query=positive(refundMsg.s);
 assert(refundMsg.s.loadCoins()===200000000n&&refundMsg.m.info.value.coins===200000000n,
  "refund principal mismatch");noTail(refundMsg.s);
 // The later Vault callback is a separate authenticated transaction chain.
 // Locate it by the exact submitted statement hash, not by a fresh getter.
 const callback=await reader.attestation(order.vault,d.verifier,order.statementHash);
 const verified=await parent(callback,d.verifier,0x72730402);
 const verifyBody=inbound(verified,order.vault,0x72730401).s;
 const statementCell=verifyBody.loadRef();verifyBody.loadRef();noTail(verifyBody);
 const statement=inspectNetworkStatementBoc(statementCell.toBoc().toString("base64"),-239,
  verified.transaction.now);
 assert(statement.schemaVersion===2&&statement.statementHash===order.statementHash&&
  statement.marketplace===order.marketplace&&statement.vault===order.vault&&
  statement.buyer===order.buyer&&statement.orderId===order.orderId&&
  statement.principal==="200000000"&&statement.operationId===operation&&statement.queryId===query&&
  statement.dispatchTransactionHash===dispatch.transactionHash&&statement.dispatchMessageHash===msgHash(refund)&&
  statement.receiptTransactionHash===refund.transactionHash&&statement.receiptMessageHash===msgHash(refund)&&
  statement.masterchainSeqno<=refund.masterchainSeqno,"attestation and exact refund receipt mismatch");
 const submit=await parent(verified,order.vault,0x72730401);
 const submission=inbound(submit,"0:b9d578b2fa89205b5ef4a34c2563e6246f5661e0791740895c22d4052129d503",0x72730503).s;
 assert(hash(submission.loadRef())===statement.statementHash,"submitted statement differs from verified statement");
 submission.loadRef();noTail(submission);
 const ack=inbound(callback,d.verifier,0x72730402).s;
 assert(ack.loadUintBig(256).toString(16).padStart(64,"0")===statement.statementHash,"callback statement hash");
 eq64(ack,order.orderId,"callback order");eq64(ack,operation,"callback operation");eq64(ack,query,"callback query");
 assert(ack.loadUint(8)===1&&ack.loadCoins()===200000000n,"callback outcome");noTail(ack);
 const receipts=[
  receipt("nft_delivery",nft,releaseQuery,null),
  receipt("seller_payout",seller,sellerId.query,sellerAmount.toString()),
  ...(platformReceipt?[platformReceipt]:[]),
  receipt("reserve_refund_receipt",refund,query,"200000000"),
  receipt("reserve_attestation",callback,query,"200000000")
 ];
 assert(new Set(receipts.map(x=>x.tx_hash)).size===receipts.length,"duplicated phase transaction");
 return Object.freeze({statementHash:order.statementHash,receipts,maySign:false,mayBroadcast:false});
}
