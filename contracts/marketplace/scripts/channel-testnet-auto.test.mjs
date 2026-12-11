import test from "node:test";
import assert from "node:assert/strict";
import {Address,beginCell,internal,storeMessage} from "@ton/core";
import {OLD,CODE,validatePolicy,reviewDelivery,digest,executionGate} from "./channel-testnet-auto-policy.mjs";
import {channelFundingBody} from "./channel-escrow-funding.mjs";
import {makeAutoFields,validateAutoFields} from "./channel-testnet-auto-quorum.mjs";
import {inspectSignedAuto} from "./channel-testnet-auto-submit.mjs";
import {inspectPayoutMessage} from "./channel-testnet-auto-receipts.mjs";
import {nextAction} from "./channel-testnet-auto-worker.mjs";
const t=1797000000,raw=c=>"0:"+c.repeat(64),id="12345678-1234-1234-1234-123456789abc";
const p={version:1,networkGlobalId:-3,orderId:id,vault:raw("c"),codeHash:CODE,dataHash:"d".repeat(64),bodyHash:channelFundingBody(id).hash().toString("hex"),recipientCommitment:"e".repeat(64),paymentTxHash:"1".repeat(64),paymentEvidenceHash:"2".repeat(64),quoteCreatedAt:t-1000,payUntil:t-700,fundedAt:t-900,chatId:"-1001234567",username:"newchannel",sellerId:"222",buyerId:"333",recipientId:"444",recipientUsername:"recipient",buyerWallet:raw("b"),sellerWallet:raw("a"),sponsorWallet:raw("f"),priceNano:"12000000",reserveNano:"200000000",feeBps:0,attachmentNano:"120000000",approvalExpiresAt:t+3600,approved:true};
const row={order_id:id,chat_id:p.chatId,network_global_id:-3,vault:p.vault,payment_tx_hash:p.paymentTxHash,payment_evidence_hash:p.paymentEvidenceHash,username:p.username,seller_id:p.sellerId,buyer_id:p.buyerId,recipient_id:p.recipientId,recipient_username:p.recipientUsername,payment_state:"funded",order_state:"pilot_locked",state:"delivery_review",observation:"recipient_owner",observed_at:new Date(t*1000).toISOString(),revision:"12345678-1234-1234-1234-123456789abd"};
test("new orders require explicit bounded Testnet authorization",()=>{
 assert.equal(validatePolicy(p,t),p);
 for(const patch of [{orderId:OLD},{approved:false},{networkGlobalId:-239},{approvalExpiresAt:t-1},{attachmentNano:"120000001"},{priceNano:"1000000001"},{recipientId:p.sellerId}])assert.throws(()=>validatePolicy({...p,...patch},t));
});
test("fresh recipient evidence binds the generic decision to exact order",()=>{
 const f=makeAutoFields(p,row,t);assert.equal(f.evidenceHash,digest(reviewDelivery(p,row,t)));validateAutoFields(p,row,f,t);
 for(const patch of [{outcome:2},{costsNano:"1"},{vault:raw("9")},{orderId:OLD}])assert.throws(()=>validateAutoFields(p,row,{...f,...patch},t));
 for(const patch of [{observation:"seller_owner"},{recipient_id:"555"},{order_state:"settled"},{observed_at:new Date((t-121)*1000).toISOString()}])assert.throws(()=>reviewDelivery(p,{...row,...patch},t));
 assert.throws(()=>inspectSignedAuto(p,{},t));
});
test("terminal and uncertain submission paths never create another send",()=>{
 assert.equal(nextAction(row,false),"review");assert.equal(nextAction(row,true),"reconcile");assert.equal(nextAction({...row,state:"disputed"},true),"reconcile");assert.equal(nextAction({...row,state:"settled",order_state:"settled"},false),"terminal");assert.equal(nextAction({...row,state:"awaiting_delivery"},false),"observe");
});
test("generic payout amount and destination follow the approved order, not old fixture",()=>{
 const P={...p,statementHash:"7".repeat(64)};
 const make=(amount,oid,dest)=>{const m=internal({to:Address.parseRaw(dest),value:amount,body:beginCell().storeUint(0x43480103,32).storeUint(BigInt("0x"+oid.replaceAll("-","")),128).storeBuffer(Buffer.from(P.statementHash,"hex")).storeUint(1,8).endCell()});m.info.src=Address.parseRaw(P.vault);return beginCell().store(storeMessage(m)).endCell()};
 assert.equal(inspectPayoutMessage(make(12000000n,id,p.sellerWallet),1,P).amountNano,"12000000");assert.throws(()=>inspectPayoutMessage(make(10000000n,id,p.sellerWallet),1,P));assert.throws(()=>inspectPayoutMessage(make(12000000n,OLD,p.sellerWallet),1,P));
});

test("refund only with explicit distinct approval, 24h + notified 1h and fresh seller observation",()=>{
 const rp={...p,resolution:"refund",quoteCreatedAt:t-94000,payUntil:t-93700,fundedAt:t-93900};
 const iso=n=>new Date(n*1000).toISOString();
 const rr={...row,state:"refund_review",observation:"seller_owner",funded_at:iso(rp.fundedAt),cancellation_requested_at:iso(t-7300),cancel_notice_sent_at:iso(t-7200),cancellation_notice_at:iso(t-7199),recipient_seen_at:null};
 assert.equal(makeAutoFields(rp,rr,t).outcome,2);
 assert.equal(nextAction(rr,false,rp),"review");
 assert.equal(nextAction(rr,false,p),"observe");
 assert.equal(nextAction({...rr,state:"refunded",order_state:"refunded"},true,rp),"terminal");
 for(const patch of [{recipient_seen_at:iso(t-4000)},{cancel_notice_sent_at:null},{cancellation_notice_at:iso(t-3500)},{cancellation_requested_at:iso(rp.fundedAt+86399)},{observation:"recipient_owner"},{observed_at:iso(t-121)}])assert.throws(()=>makeAutoFields(rp,{...rr,...patch},t));
 const P={...rp,statementHash:"7".repeat(64)};
 const make=(kind,amount,dest)=>{const m=internal({to:Address.parseRaw(dest),value:amount,body:beginCell().storeUint(0x43480103,32).storeUint(BigInt("0x"+id.replaceAll("-","")),128).storeBuffer(Buffer.from(P.statementHash,"hex")).storeUint(kind,8).endCell()});m.info.src=Address.parseRaw(P.vault);return beginCell().store(storeMessage(m)).endCell()};
 assert.equal(inspectPayoutMessage(make(4,212000000n,p.buyerWallet),4,P).amountNano,"212000000");
 for(const [k,a,d] of [[4,200000000n,p.buyerWallet],[4,212000000n,p.sellerWallet],[1,12000000n,p.sellerWallet]])assert.throws(()=>inspectPayoutMessage(make(k,a,d),k,P));
});

test("execution gate fails closed, separates outcome and admits exact statement only",()=>{
 let sql="";const allow=q=>{sql=q;return "t";};
 executionGate(p,null,allow);assert.match(sql,/v4_channel_execution_clear.*settlement/);
 executionGate({...p,resolution:"refund"},"a".repeat(64),allow);assert.match(sql,/v4_channel_admit_dispatch.*refund.*a{64}/);
 for(const x of ["f",null,"true",true])assert.throws(()=>executionGate(p,null,()=>x));
 assert.throws(()=>executionGate(p,null,()=>{throw Error("Database unavailable")}));
 assert.throws(()=>executionGate(p,"bad",allow));
 assert.throws(()=>executionGate({...p,networkGlobalId:-239},null,allow));
});
