import test from "node:test";import assert from "node:assert/strict";import {selectClosingTask} from "./nft-auction-executor.mjs";
const p={fixtureOnly:true,walletMode:"four-wallet-zero-fee",auction:"auction",buyerA:"a",buyerB:"b"};
const s={state:3,leading:"3",paused:false,quarantined:false,nftOwner:"auction",lockedNano:"2000000000",bids:[{id:"1",payer:"a",status:2,principalNano:"500000000",reserveNano:"200000000"},{id:"2",payer:"b",status:1,principalNano:"600000000",reserveNano:"200000000"},{id:"3",payer:"a",status:0,principalNano:"1000000000",reserveNano:"200000000"}]};
const r={kind:"refund",bidId:"2"},f={kind:"finalize",bidId:"3"},q={kind:"settlement-review",bidId:"3"};
test("closing order is exact and never jumps over refund or delivery",()=>{
 assert.equal(selectClosingTask(p,s,[f,r],"refund-2"),r);
 assert.throws(()=>selectClosingTask(p,s,[f],"finalize"));
 const x={...s,lockedNano:"1200000000",bids:[s.bids[0],{...s.bids[1],status:2},s.bids[2]]};
 assert.equal(selectClosingTask(p,x,[f],"finalize"),f);
 assert.throws(()=>selectClosingTask(p,x,[q],"settle"));
 assert.equal(selectClosingTask(p,{...x,state:5,nftOwner:"a"},[q],"settle"),q);
 assert.throws(()=>selectClosingTask(p,{...x,state:5,nftOwner:"b"},[q],"settle"));
});
