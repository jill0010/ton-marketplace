import test from "node:test";
import assert from "node:assert/strict";
import {beginCell,Dictionary,contractAddress} from "@ton/core";
import {buildChannelCandidate,inspectChannelPaymentCells} from "./channel-escrow-candidate.mjs";
const code=beginCell().storeUint(17,8).endCell();
const raw=x=>"0:"+x.repeat(64);
const order={id:"12345678-1234-1234-1234-123456789abc",state:"reserved",networkGlobalId:-3,buyerWallet:raw("a"),sellerWallet:raw("b"),chatId:"-100123",recipientTelegramId:"111",buyerTelegramId:"111",sellerTelegramId:"222",priceNano:"1000000000",feeBps:0,payUntil:1700000300};
const cfg={code,reviewedCodeHash:code.hash().toString("hex"),treasury:raw("c"),validatorKeys:["1".repeat(64),"2".repeat(64),"3".repeat(64)],recipientBindingKey:Buffer.alloc(32,7),now:1700000000};
test("deterministic exact StateInit, full UUID, payout terms and separate reserve",()=>{
 const x=buildChannelCandidate(order,cfg),y=buildChannelCandidate(order,cfg);
 assert.equal(x.vault,y.vault);assert.equal(x.vault,contractAddress(0,x.stateInit).toRawString());assert.equal(x.totalNano,"1200000000");assert.equal(x.mayBroadcast,false);
 const s=x.stateInit.data.beginParse(),p=s.loadRef().beginParse(),t=s.loadRef().beginParse();
 assert.equal(p.loadAddress().toRawString(),order.buyerWallet);assert.equal(p.loadAddress().toRawString(),order.sellerWallet);assert.equal(p.loadAddress().toRawString(),cfg.treasury);p.endParse();
 assert.equal(t.loadUintBig(128),BigInt("0x"+order.id.replaceAll("-","")));assert.equal(t.loadUintBig(256),BigInt("0x"+x.recipientCommitment));assert.equal(t.loadCoins(),1000000000n);assert.equal(t.loadCoins(),200000000n);assert.equal(t.loadUint(16),0);assert.equal(t.loadUintBig(64),1700000300n);assert.equal(t.loadInt(32),-3);t.endParse();
 const keys=s.loadDict(Dictionary.Keys.Uint(8),Dictionary.Values.BigUint(256));assert.equal(keys.size,3);assert.equal(s.loadUint(8),0);assert.equal(s.loadUintBig(64),0n);assert.equal(s.loadUintBig(256),0n);s.endParse();
 for(const patch of [{recipientTelegramId:"333"},{priceNano:"1000000001"},{feeBps:1},{payUntil:1700000299},{chatId:"-100124"}])assert.notEqual(buildChannelCandidate({...order,...patch},cfg).vault,x.vault);
});
test("reject mainnet, missing recipient, wrong code, duplicate signers and expired quotes",()=>{
 for(const patch of [{networkGlobalId:-239},{recipientTelegramId:null},{recipientTelegramId:"222"},{state:"expired"},{payUntil:1700000000},{feeBps:501},{priceNano:"0"},{sellerWallet:order.buyerWallet}])assert.throws(()=>buildChannelCandidate({...order,...patch},cfg));
 for(const patch of [{reviewedCodeHash:"0".repeat(64)},{validatorKeys:[cfg.validatorKeys[0],cfg.validatorKeys[0],cfg.validatorKeys[2]]},{recipientBindingKey:Buffer.alloc(2)}])assert.throws(()=>buildChannelCandidate(order,{...cfg,...patch}));
 assert.throws(()=>inspectChannelPaymentCells(buildChannelCandidate(order,cfg),null,null));
});
