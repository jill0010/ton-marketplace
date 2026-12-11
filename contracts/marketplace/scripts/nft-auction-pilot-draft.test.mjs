import test from "node:test";import assert from "node:assert/strict";
import {beginCell} from "@ton/core";
import {draftAuctionPolicy} from "./nft-auction-pilot-draft.mjs";
import {buildAuctionPilot,pilotDeploymentRequests} from "./nft-auction-pilot.mjs";
const raw=c=>"0:"+c.repeat(64),hex=c=>c.repeat(64),now=1700000000;
const input={seller:raw("1"),manager:raw("2"),treasury:raw("3"),sponsor:raw("4"),buyerA:raw("5"),buyerB:raw("6"),auctionId:"123",validators:[hex("a"),hex("b"),hex("c")]};
const ac=beginCell().storeUint(1,8).endCell(),nc=beginCell().storeUint(2,8).endCell(),reviewed={auction:ac.hash().toString("hex"),nft:nc.hash().toString("hex")};
test("deterministic addresses can be reviewed before approval",()=>{
 const p=draftAuctionPolicy(input,ac,nc,reviewed);assert.equal(p.executionApproved,false);assert.equal(p.approvalExpiresAt,0);
 assert.deepEqual(p,draftAuctionPolicy(input,ac,nc,reviewed));
 assert.notEqual(p.auction,p.nft);assert.throws(()=>buildAuctionPilot(p,ac,nc,now));
 const a={...p,executionApproved:true,approvalExpiresAt:now+600},c=buildAuctionPilot(a,ac,nc,now);
 assert.equal(c.auction,p.auction);assert.equal(pilotDeploymentRequests(a,c,now).auction.network,"-3");
 assert.throws(()=>buildAuctionPilot({...a,auction:raw("f")},ac,nc,now));
 assert.throws(()=>draftAuctionPolicy({...input,buyerA:input.seller},ac,nc,reviewed));
 assert.throws(()=>draftAuctionPolicy(input,ac,nc,{...reviewed,nft:hex("a")}));
});

test("only explicit zero-fee four-wallet mode can share operational roles",()=>{
 const four={...input,walletMode:"four-wallet-zero-fee",treasury:input.manager,sponsor:input.manager};
 const p=draftAuctionPolicy(four,ac,nc,reviewed);
 assert.equal(p.executionApproved,false);assert.equal(p.walletMode,four.walletMode);
 assert.equal(buildAuctionPilot({...p,executionApproved:true,approvalExpiresAt:now+600},ac,nc,now).auction,p.auction);
 assert.throws(()=>draftAuctionPolicy({...four,walletMode:undefined},ac,nc,reviewed));
 assert.throws(()=>draftAuctionPolicy({...four,buyerB:four.manager},ac,nc,reviewed));
 assert.throws(()=>draftAuctionPolicy({...four,treasury:input.treasury},ac,nc,reviewed));
 assert.throws(()=>buildAuctionPilot({...p,executionApproved:true,approvalExpiresAt:now+600,networkGlobalId:-239},ac,nc,now));
 assert.throws(()=>buildAuctionPilot({...p,executionApproved:true,approvalExpiresAt:now+600,feeBps:1},ac,nc,now));
});
