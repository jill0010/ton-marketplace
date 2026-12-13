import test from "node:test";import assert from "node:assert/strict";import {pilotReviewReport,runPilotReview} from "./nft-auction-review.mjs";
const p={networkGlobalId:-3,fixtureOnly:true,executionApproved:false,approvalExpiresAt:0,auction:"a",nft:"b",auctionId:"1",codeHash:"c"},t=1700000000;
const s={...p,chainTime:t,anchor:"f".repeat(64),state:2,paused:false,leading:"2",endsAt:"1700000100",lockedNano:"1500000000",nftOwner:"a",bids:[{id:"1",status:1},{id:"2",status:0}]};
const task={auction:"a",anchor:s.anchor,kind:"refund",bidId:"1",key:"-3/a/1/refund/1"},r={snapshot:s,plan:{tasks:[task]},mayBroadcast:false};
test("reviews distinguish candidates from already admitted transfers",()=>{
 assert.equal(pilotReviewReport(p,r,()=>false,t).report.tasks[0].action,"candidate_only");
 assert.equal(pilotReviewReport(p,r,()=>true,t).status,"needs_review");
 assert.equal(pilotReviewReport(p,{...r,snapshot:{...s,state:9}},()=>false,t).status,"needs_review");
 assert.throws(()=>pilotReviewReport(p,r,()=>false,t+121));assert.throws(()=>pilotReviewReport({...p,networkGlobalId:-239},r,()=>false,t));
});
test("disabled review worker never accesses database or chain",async()=>assert.equal((await runPilotReview(p,{},()=>{throw Error("observe")},()=>{throw Error("fetch")})).enabled,false));
