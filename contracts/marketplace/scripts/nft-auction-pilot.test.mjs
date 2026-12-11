import test from "node:test";import assert from "node:assert/strict";
import {Address,beginCell,Cell} from "@ton/core";
import {pilotWalletRequest,pilotProjection,syncPilotProjection} from "./nft-auction-pilot.mjs";
const raw=c=>"0:"+c.repeat(64),hex=c=>c.repeat(64),t=1700000000;
const p={networkGlobalId:-3,fixtureOnly:true,kind:"test_fixture",executionApproved:true,approvalVersion:1,auction:raw("a"),nft:raw("b"),seller:raw("c"),manager:raw("d"),sponsor:raw("e"),buyerA:raw("1"),buyerB:raw("2"),treasury:raw("3"),auctionId:"123",codeHash:hex("a"),nftCodeHash:hex("b"),approvalExpiresAt:t+3600,feeBps:0,reserveNano:"200000000",costsNano:"0",maxPrincipalNano:"1000000000",validators:[hex("1"),hex("2"),hex("3")]};
const s={...p,chainTime:t,anchor:hex("f"),state:1,paused:false,quarantined:false,nftOwner:p.auction,leading:"0",endsAt:"0",lockedNano:"0",openingNano:"500000000",buyNowNano:"1000000000",minStepNano:"10000000",stepBps:500,bids:[]};
test("Testnet exact full bid and buy-now with reserve",()=>{
 const b=pilotWalletRequest(p,s,"bid",p.buyerA,"500000000",t);assert.equal(b.request.network,"-3");assert.equal(b.request.messages[0].amount,"700000000");assert.equal(Address.parse(b.request.messages[0].address).toRawString(),p.auction);
 const d=Cell.fromBase64(b.request.messages[0].payload).beginParse();assert.equal(d.loadUint(32),0x41554302);assert.equal(d.loadUintBig(64),1n);assert.equal(d.loadCoins(),500000000n);assert.equal(d.loadBit(),false);d.endParse();
 assert.equal(pilotWalletRequest(p,s,"buy-now",p.buyerB,"1000000000",t).request.messages[0].amount,"1200000000");
 for(const [snap,who,n] of [[{...s,paused:true},p.buyerA,"500000000"],[s,p.seller,"500000000"],[s,p.buyerA,"499999999"],[s,p.buyerA,"1000000000"]])assert.throws(()=>pilotWalletRequest(p,snap,"bid",who,n,t));
});
test("custody and seller cancellation restricted to verified correct state",()=>{
 const q=pilotWalletRequest(p,{...s,state:0,paused:true,nftOwner:p.seller},"custody",p.seller,undefined,t);assert.equal(Address.parse(q.request.messages[0].address).toRawString(),p.nft);
 const d=Cell.fromBase64(q.request.messages[0].payload).beginParse();assert.equal(d.loadUint(32),0x5fcc3d14);assert.equal(d.loadUintBig(64),123n);assert.equal(d.loadAddress().toRawString(),p.auction);
 assert.throws(()=>pilotWalletRequest(p,s,"custody",p.seller,undefined,t));
 assert.throws(()=>pilotWalletRequest(p,{...s,state:2,leading:"1"},"cancel",p.seller,undefined,t));
});
test("private projection never claims dispatch is receipt or public",async()=>{
 const q=pilotProjection(p,{...s,state:9,leading:"2",bids:[{id:"1",status:2},{id:"2",status:4}]});assert.equal(q.state,"settlement_dispatched");assert.equal(q.bids[0].state,"refund_dispatched");assert.equal(q.public_visible,false);
 assert.equal((await syncPilotProjection(p,s,{},()=>{throw Error("network")})).enabled,false);
});
