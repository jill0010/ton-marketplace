import test from "node:test";
import assert from "node:assert/strict";
import {firstRefundScope} from "./nft-auction-refund-once.mjs";
import {selectScopedRefund} from "./nft-auction-executor.mjs";
const p={networkGlobalId:-3,fixtureOnly:true,walletMode:"four-wallet-zero-fee",executionApproved:false,approvalExpiresAt:0,feeBps:0,costsNano:"0",reserveNano:"200000000",openingNano:"500000000",maxPrincipalNano:"1000000000",auction:"auction",buyerA:"a",buyerB:"b"};
const s={state:2,paused:false,quarantined:false,leading:"2",nftOwner:"auction",lockedNano:"1500000000",bids:[{id:"1",payer:"a",status:1,principalNano:"500000000",reserveNano:"200000000"},{id:"2",payer:"b",status:0,principalNano:"600000000",reserveNano:"200000000"}]};
test("only bid 1 exact refund may be selected by the one-shot scope",()=>{
 const scope=firstRefundScope(p),task={kind:"refund",bidId:"1"},others=[{kind:"finalize",bidId:"2"},{kind:"refund",bidId:"2"}];
 assert.equal(selectScopedRefund(p,s,[...others,task],scope),task);
 assert.throws(()=>selectScopedRefund(p,s,others,scope));
 assert.throws(()=>selectScopedRefund(p,{...s,leading:"3"},[task],scope));
 assert.throws(()=>selectScopedRefund(p,{...s,bids:[{...s.bids[0],status:2},s.bids[1]]},[task],scope));
 assert.throws(()=>selectScopedRefund(p,s,[task],{...scope,recipient:"b"}));
 assert.throws(()=>firstRefundScope({...p,networkGlobalId:-239}));
 assert.throws(()=>firstRefundScope({...p,executionApproved:true}));
});
