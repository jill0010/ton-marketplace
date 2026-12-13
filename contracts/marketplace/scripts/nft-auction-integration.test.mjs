import test from "node:test";
import assert from "node:assert/strict";
import {Cell} from "@ton/core";
import {verifyAuctionNftIdentity,planAuctionActions,prepareAuctionSettlementStatement} from "./nft-auction-integration.mjs";
const raw=c=>"0:"+c.repeat(64), hash=c=>c.repeat(64), now=1700000000;
const code=Cell.fromBoc(Buffer.from("b5ee9c72010101010023000842022498bd63f3e9cc2c20c79abe58899a4816ea156855b8d4fcd47cda4bae9e911a","hex"))[0];
const gift={kind:"gift",collection:"0:4c71f300665314af55b75fc91d130ddf24c5006961f8f9772613947945f14863",index:"58002808596293429813852445390486946707098687748635984871519305117335532662285",address:"0:ca0cfd519f763102b5bec9d9e3af43592ea362fb773fa319ea09c4f162c171e0",owner:raw("a"),initialized:true,itemCode:code,observedCodeHash:code.hash().toString("hex")};
test("official gift vector and reviewed collection policy; reject substitutions",()=>{
 const p={giftCollections:[{collection:gift.collection,codeHash:gift.observedCodeHash}]};
 assert.equal(verifyAuctionNftIdentity(gift,p,gift.owner).nft,gift.address);
 for(const patch of [{kind:"channel"},{owner:raw("b")},{address:raw("b")},{index:"1"},{observedCodeHash:hash("b")},{collection:raw("c")},{kind:"username"}])assert.throws(()=>verifyAuctionNftIdentity({...gift,...patch},p,gift.owner));
 assert.throws(()=>verifyAuctionNftIdentity(gift,{},gift.owner));
});
const policy={networkGlobalId:-3,auction:raw("c"),nft:raw("d"),seller:raw("a"),auctionId:"123",codeHash:hash("e")};
const s={...policy,anchor:hash("f"),chainTime:now,state:2,paused:false,quarantined:false,leading:"2",endsAt:String(now),nftOwner:policy.auction,lockedNano:"2450000000",bids:[{id:"1",payer:raw("1"),principalNano:"1000000000",reserveNano:"200000000",status:1},{id:"2",payer:raw("2"),principalNano:"1050000000",reserveNano:"200000000",status:0}]};
test("expired auction produces refund and finalization; prior attempts never prepare a second send",()=>{
 const p=planAuctionActions(s,policy,{},now);assert.deepEqual(p.tasks.map(t=>t.kind),["refund","finalize"]);
 assert.equal(Cell.fromBase64(p.tasks[0].bodyBoc).beginParse().loadUint(32),0x41554305);
 assert.equal(p.tasks[0].mayBroadcast,false);
 assert.equal(planAuctionActions(s,policy,{[p.tasks[0].key]:null},now).tasks[0].action,"reconcile");
 assert.deepEqual(planAuctionActions({...s,endsAt:String(now+1)},policy,{},now).tasks.map(t=>t.kind),["refund"]);
 assert.deepEqual(planAuctionActions({...s,paused:true},policy,{},now).tasks.map(t=>t.kind),["refund"]);
});
test("reject stale, inconsistent or unpinned snapshots; quarantine bounces",()=>{
 for(const patch of [{networkGlobalId:-239},{auction:raw("b")},{codeHash:hash("a")},{chainTime:now-121},{lockedNano:"1"},{bids:[s.bids[1]]},{nftOwner:raw("b")}])assert.throws(()=>planAuctionActions({...s,...patch},policy,{},now));
 assert.deepEqual(planAuctionActions({...s,quarantined:true},policy,{},now).tasks,[]);
});
test("settlement candidate requires delivery state, exact winner, and bounded costs; no signer",()=>{
 const d={...s,state:5,nftOwner:raw("2")},decision={anchor:s.anchor,evidenceHash:hash("3"),expiresAt:now+300,costsNano:"10000000"};
 const result=prepareAuctionSettlementStatement(d,policy,decision,now);
 assert.equal(result.maySign,false);assert.equal(result.mayBroadcast,false);
 const b=Cell.fromBase64(result.statementBoc).beginParse();assert.equal(b.loadUint(32),0x41555331);assert.equal(b.loadInt(32),-3);assert.equal(b.loadAddress().toRawString(),s.auction);assert.equal(b.loadUintBig(64),123n);assert.equal(b.loadUintBig(64),2n);b.loadUintBig(256);assert.equal(b.loadCoins(),10000000n);assert.equal(b.loadUint(64),now+300);b.endParse();
 for(const patch of [{costsNano:"200000001"},{expiresAt:now-1},{anchor:hash("4")}])assert.throws(()=>prepareAuctionSettlementStatement(d,policy,{...decision,...patch},now));
 assert.throws(()=>prepareAuctionSettlementStatement(s,policy,decision,now));
});
