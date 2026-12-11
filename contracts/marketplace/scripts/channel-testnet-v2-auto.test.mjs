import test from "node:test";
import assert from "node:assert/strict";
import {channelV2FundingBody} from "./channel-escrow-v2.mjs";
import {validateV2Policy,bindV2Context,admitV2} from "./channel-testnet-v2-policy.mjs";
import {nextV2Action} from "./channel-testnet-v2-worker.mjs";
const t=1797000000,raw=x=>"0:"+x.repeat(64),id="12345678-1234-1234-1234-123456789abc";
const p={version:2,approved:true,networkGlobalId:-3,orderId:id,outcome:3,vault:raw("c"),buyerWallet:raw("b"),sellerWallet:raw("a"),sponsorWallet:raw("f"),codeHash:"a".repeat(64),dataHash:"d".repeat(64),bodyHash:channelV2FundingBody(id).hash().toString("hex"),recipientCommitment:"e".repeat(64),paymentTxHash:"1".repeat(64),paymentEvidenceHash:"2".repeat(64),quoteCreatedAt:t-100000,payUntil:t-99700,fundedAt:t-99900,approvalExpiresAt:t+3600,priceNano:"10000000",reserveNano:"200000000",feeBps:0,attachmentNano:"120000000"};
test("V2 requires separate explicit capped testnet approval and never accepts third refund pilot",()=>{
 assert.equal(validateV2Policy(p,t),p);
 for(const patch of [{version:1},{networkGlobalId:-239},{approved:false},{orderId:"06058983-0d06-4c8a-ae44-3544d24748fd"},{outcome:4},{priceNano:"1000000001"},{approvalExpiresAt:t-1},{bodyHash:"b".repeat(64)}])assert.throws(()=>validateV2Policy({...p,...patch},t));
});
test("V2 dispatch state never creates another send after any durable admission",()=>{
 assert.equal(nextV2Action({},false,true),"review");
 assert.equal(nextV2Action({},false,false),"observe");
 assert.equal(nextV2Action({},true,true),"reconcile");
 assert.equal(nextV2Action({order_id:id},false,true),"quarantine");
 assert.equal(nextV2Action({order_id:id,closed:true},true,true),"terminal");
});
test("V2 context cannot change approved outcome or funded wallet binding",()=>{
 const ctx={outcome:3,payment:{evidenceHash:p.paymentEvidenceHash,vaultTransactionHash:p.paymentTxHash,fundedAt:p.fundedAt,orderId:id,vault:p.vault,codeHash:p.codeHash,dataHash:p.dataHash,bodyHash:p.bodyHash}};
 assert.equal(bindV2Context(p,ctx),ctx);
 assert.throws(()=>bindV2Context(p,{...ctx,outcome:2}));
 assert.throws(()=>bindV2Context(p,{...ctx,payment:{...ctx.payment,vault:raw("e")}}));
});
