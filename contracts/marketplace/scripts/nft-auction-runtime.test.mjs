import test from "node:test";import assert from "node:assert/strict";import {runPilotCycle} from "./nft-auction-runtime.mjs";
const p={networkGlobalId:-3,fixtureOnly:true,executionApproved:false,approvalExpiresAt:0,auctionId:"1"};
test("one snapshot drives candidate, private sync and review",async()=>{
 let reads=0,writes=0;
 const s={networkGlobalId:-3,chainTime:Math.floor(Date.now()/1000)},r={snapshot:s,mayBroadcast:false,plan:{mayBroadcast:false,tasks:[{mayBroadcast:false}]}};
 const deps={observe:async(_p,_l,cb)=>{reads++;return cb({},r)},persist:()=>{writes++;return true},sync:async(_p,v)=>{assert.equal(v,s);return {enabled:false,row:{state:"active",observed_at:1,bids:[]}}},review:async(_p,_e,obs)=>{await obs(null,null,(_proof,v)=>assert.equal(v,r));return {enabled:false}}};
 const result=await runPilotCycle(p,{},deps);assert.equal(reads,1);assert.equal(writes,1);assert.equal(result.mayBroadcast,false);assert.equal(result.publicVisible,false);
 await assert.rejects(runPilotCycle({...p,executionApproved:true},{},deps));
 await assert.rejects(runPilotCycle(p,{V4_AUCTION_PILOT_REVIEW_ENABLED:"true"},deps));
 await assert.rejects(runPilotCycle(p,{V4_AUCTION_TESTNET_PROJECTION_ENABLED:"true",SUPABASE_URL:"https://qmvvlkierfiogituccbo.supabase.co",V4_AUCTION_ISOLATED_SUPABASE_URL:"https://qmvvlkierfiogituccbo.supabase.co"},deps));
});
