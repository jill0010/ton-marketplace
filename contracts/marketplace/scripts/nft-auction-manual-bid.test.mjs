import test from "node:test";import assert from "node:assert/strict";
import {manualBiddingStep} from "./nft-auction-manual-bid.mjs";
const p={networkGlobalId:-3,fixtureOnly:true,executionApproved:false,feeBps:0,auction:"auction",manager:"manager",buyerA:"a",buyerB:"b"};
const s={auction:"auction",nftOwner:"auction",quarantined:false,state:1,paused:true,leading:"0",lockedNano:"0",startedAt:"0",endsAt:"0",bids:[]};
test("only exact ordered Testnet manual steps",()=>{
 assert.equal(manualBiddingStep(p,s,"unpause").actor,"manager");
 assert.throws(()=>manualBiddingStep(p,s,"bid-a"));
 assert.equal(manualBiddingStep(p,{...s,paused:false},"bid-a").amountNano,"700000000");
 const a={...s,state:2,paused:false,leading:"1",lockedNano:"700000000",startedAt:"100",endsAt:"1000",bids:[{id:"1",payer:"a",status:0,principalNano:"500000000",reserveNano:"200000000"}]};
 assert.equal(manualBiddingStep(p,a,"bid-b",200).amountNano,"800000000");
 assert.throws(()=>manualBiddingStep(p,a,"bid-b",900));
 assert.throws(()=>manualBiddingStep({...p,networkGlobalId:-239},s,"unpause"));
 assert.throws(()=>manualBiddingStep(p,{...s,nftOwner:"wrong"},"unpause"));
});

test("buy-now is limited to buyer A after bid 1 refund dispatch",()=>{
 const x={...s,state:2,paused:false,leading:"2",lockedNano:"800000000",endsAt:"1000",bids:[{id:"1",payer:"a",status:2,principalNano:"500000000",reserveNano:"200000000"},{id:"2",payer:"b",status:0,principalNano:"600000000",reserveNano:"200000000"}]};
 assert.equal(manualBiddingStep(p,x,"buy-now",200).amountNano,"1200000000");assert.throws(()=>manualBiddingStep(p,{...x,bids:[{...x.bids[0],status:1},x.bids[1]]},"buy-now",200));assert.throws(()=>manualBiddingStep(p,x,"buy-now",900));
});
