// Reuse the existing authenticated Masterchain/shard reader. Indexed
// locators are untrusted until original transaction cells are verified.
import {beginCell,loadMessage} from "@ton/core";
import {messages} from "./v3-mainnet-buyer-payment-proof.mjs";
import {createMainnetFinalityTraceReader} from "./v3-mainnet-payment-proof-acquire.mjs";
const RAW=/^0:[0-9a-f]{64}$/,HASH=/^[0-9a-f]{64}$/,UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const hash=c=>c.hash().toString("hex");
export function negotiationMessageMatches(cell,order){
 try{
  if(!RAW.test(order.buyer_raw)||!RAW.test(order.treasury_raw)||order.buyer_raw===order.treasury_raw||!UUID.test(order.payment_ref)||String(order.amount_nano)!=="1000000000")return false;
  const m=loadMessage(cell.beginParse());
  return m.info.type==="internal"&&m.info.bounced===false&&m.info.src.toRawString()===order.buyer_raw&&m.info.dest.toRawString()===order.treasury_raw&&m.info.value.coins===1000000000n&&
   hash(m.body)===hash(beginCell().storeUint(0,32).storeStringTail("v4-negotiation:"+order.payment_ref).endCell());
 }catch{return false;}
}
function success(t,requireAction){
 const p=t.transaction.description;
 return p?.type==="generic"&&p.aborted===false&&p.computePhase?.type==="vm"&&p.computePhase.success===true&&
  (p.actionPhase? p.actionPhase.success===true&&p.actionPhase.resultCode===0:!requireAction);
}
export async function verifyNegotiationReceipt({order,transactionHash,binary,config}){
 if(!HASH.test(transactionHash)||!RAW.test(order.treasury_raw)||!RAW.test(order.buyer_raw))throw Error("Invalid locator");
 const reader=createMainnetFinalityTraceReader({binary,config});
 const received=await reader.byHash(order.treasury_raw,transactionHash);
 const inbound=messages(received.transactionCell).inbound;
 if(!success(received,false)||!inbound||!negotiationMessageMatches(inbound,order))throw Error("Wrong authenticated treasury receipt");
 const buyer=await reader.byMessage(order.buyer_raw,hash(inbound),"out");
 if(!success(buyer,true)||buyer.transactionHash===received.transactionHash||messages(buyer.transactionCell).outbound.filter(c=>hash(c)===hash(inbound)&&negotiationMessageMatches(c,order)).length!==1)throw Error("Wrong authenticated buyer receipt");
 const created=Math.floor(Date.parse(order.created_at)/1000),expires=Math.floor(Date.parse(order.expires_at)/1000),paid=received.transaction.now;
 if(!Number.isSafeInteger(created)||!Number.isSafeInteger(expires)||!Number.isSafeInteger(paid)||paid<created||paid>expires)throw Error("Payment outside intent window");
 return {action:"finalize",id:order.id,buyer_raw:order.buyer_raw,treasury_raw:order.treasury_raw,payment_ref:order.payment_ref,tx_hash:received.transactionHash,message_hash:hash(inbound),buyer_tx_hash:buyer.transactionHash,masterchain_seqno:received.masterchainSeqno,paid_at:paid};
}
