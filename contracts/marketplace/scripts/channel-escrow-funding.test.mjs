import test from "node:test";
import assert from "node:assert/strict";
import {beginCell,contractAddress} from "@ton/core";
import {channelFundingBody,reviewChannelFunding} from "./channel-escrow-funding.mjs";
const orderId="12345678-1234-1234-1234-123456789abc";
const stateInit={code:beginCell().storeUint(1,8).endCell(),data:beginCell().storeUint(2,8).endCell()};
const fixture={orderId,priceNano:"1000000000",recipientTelegramId:"12345",stateInit,expectedVault:contractAddress(0,stateInit).toRawString(),networkGlobalId:-3};
test("exact one-message price plus reserve and full UUID",()=>{
 const s=channelFundingBody(orderId).beginParse();
 assert.equal(s.loadUint(32),0x43480101);assert.equal(s.loadUintBig(128),BigInt("0x"+orderId.replaceAll("-","")));
 assert.equal(s.remainingBits,0);
 const r=reviewChannelFunding(fixture);assert.equal(r.totalNano,"1200000000");assert.equal(r.mayBroadcast,false);
});
test("reject unverified recipient, mainnet, mismatched vault and malformed prices",()=>{
 for(const patch of [{recipientTelegramId:null},{networkGlobalId:-239},{expectedVault:"0:"+"a".repeat(64)},{priceNano:"1.2"},{priceNano:"0"},{orderId:"bad"}])assert.throws(()=>reviewChannelFunding({...fixture,...patch}));
});
