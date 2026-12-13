import test from "node:test";import assert from "node:assert/strict";import {Address,Cell} from "@ton/core";import {auctionBidBody,auctionCustodyBody,FIXTURE,testnetBuyNowRequest,validateTestnetBuyNowRequest} from "../../../src/lib/nftAuctionWallet.ts";
test("exact bid and TEP62 custody body layout",()=>{
 const b=auctionBidBody("3","1000000000",true).beginParse();assert.equal(b.loadUint(32),0x41554302);assert.equal(b.loadUintBig(64),3n);assert.equal(b.loadCoins(),1000000000n);assert.equal(b.loadBit(),true);b.endParse();
 const c=auctionCustodyBody(FIXTURE.auctionId,FIXTURE.buyer,FIXTURE.auction).beginParse();assert.equal(c.loadUint(32),0x5fcc3d14);assert.equal(c.loadUintBig(64),BigInt(FIXTURE.auctionId));assert.equal(c.loadAddress().toRawString(),FIXTURE.auction);assert.equal(c.loadAddress().toRawString(),FIXTURE.buyer);assert.equal(c.loadBit(),false);assert.equal(c.loadCoins(),10000000n);assert.equal(c.loadBit(),false);c.endParse();
 assert.throws(()=>auctionBidBody("0","1",false));
});
test("testnet browser request rejects wrong network, sender, expiry, address or payload",()=>{
 const now=1700000000,r=testnetBuyNowRequest(now);assert.deepEqual(validateTestnetBuyNowRequest(r,now),r);assert.throws(()=>validateTestnetBuyNowRequest({...r,network:"-239"},now));assert.throws(()=>validateTestnetBuyNowRequest({...r,from:FIXTURE.auction},now));assert.throws(()=>validateTestnetBuyNowRequest(r,now+181));assert.throws(()=>validateTestnetBuyNowRequest({...r,messages:[{...r.messages[0],amount:"1300000000"}]},now));assert.throws(()=>validateTestnetBuyNowRequest({...r,messages:[{...r.messages[0],address:Address.parseRaw(FIXTURE.auction).toString()}]},now));assert.throws(()=>validateTestnetBuyNowRequest({...r,messages:[{...r.messages[0],payload:auctionBidBody("4","1000000000",true).toBoc().toString("base64")}]},now));assert.equal(Cell.fromBase64(r.messages[0].payload).hash().toString("hex"),auctionBidBody("3","1000000000",true).hash().toString("hex"));
});

import {pilotBrowserBuyNowRequest} from "./nft-auction-manual-bid.mjs";
test("isolated VPS request is byte-identical to browser validator without frontend imports",()=>{
 const now=1700000000,p={networkGlobalId:-3,fixtureOnly:true,executionApproved:false,auctionId:FIXTURE.auctionId,auction:FIXTURE.auction,buyerA:FIXTURE.buyer};
 const request=pilotBrowserBuyNowRequest(p,now);assert.deepEqual(request,testnetBuyNowRequest(now));assert.deepEqual(validateTestnetBuyNowRequest(request,now),request);
 for(const patch of [{networkGlobalId:-239},{fixtureOnly:false},{executionApproved:true},{buyerA:FIXTURE.auction},{auctionId:"1"}])assert.throws(()=>pilotBrowserBuyNowRequest({...p,...patch},now));
});
