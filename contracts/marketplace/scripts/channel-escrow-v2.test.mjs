import test from "node:test";
import assert from "node:assert/strict";
import {createPrivateKey,createPublicKey} from "node:crypto";
import {beginCell,Cell} from "@ton/core";
import {channelV2FundingBody,buildChannelV2Candidate,prepareChannelV2Decision,assembleChannelV2Decision,channelV2SplitAmounts} from "./channel-escrow-v2.mjs";
import {buildChannelCandidate} from "./channel-escrow-candidate.mjs";
import {prepareChannelDecision} from "./channel-settlement-assembly.mjs";
import {signApprovedStatement} from "./v3-independent-signing.mjs";
const seeds=["1".repeat(64),"2".repeat(64),"3".repeat(64)];
const keys=seeds.map(s=>createPublicKey(createPrivateKey({key:Buffer.from("302e020100300506032b657004220420"+s,"hex"),type:"pkcs8",format:"der"})).export({type:"spki",format:"der"}).subarray(-32).toString("hex"));
const now=1700000000,raw=x=>"0:"+x.repeat(64),code=beginCell().storeUint(18,8).endCell();
const order={id:"12345678-1234-1234-1234-123456789abc",state:"reserved",networkGlobalId:-3,buyerWallet:raw("a"),sellerWallet:raw("b"),chatId:"-100123",recipientTelegramId:"111",buyerTelegramId:"111",sellerTelegramId:"222",priceNano:"1000000000",feeBps:0,payUntil:now+300};
const config={code,reviewedCodeHash:code.hash().toString("hex"),treasury:raw("c"),validatorKeys:keys,recipientBindingKey:Buffer.alloc(32,7),now};
const c=buildChannelV2Candidate(order,config);
const f={orderId:c.orderId,vault:c.vault,networkGlobalId:-3,evidenceHash:"9".repeat(64),outcome:3,costsNano:"0",buyerPrincipalNano:"400000000",agreementHash:"8".repeat(64),expiresAt:now+300};
test("V2 split exact principal and reserve, only original parties; signed allocation cannot be modified",()=>{
 assert.deepEqual(channelV2SplitAmounts(c,f),{buyer:c.buyer,buyerNano:"600000000",seller:c.seller,sellerNano:"600000000",totalNano:"1200000000"});
 for(const b of ["0","1000000000"]){const a=channelV2SplitAmounts(c,{...f,buyerPrincipalNano:b});assert.equal(BigInt(a.buyerNano)+BigInt(a.sellerNano),1200000000n);}
 const p=prepareChannelV2Decision(c,f,now),s=Cell.fromBoc(Buffer.from(p.statementBoc,"base64"))[0];
 const packets=seeds.map((k,i)=>signApprovedStatement(s,p.statementHash,i,k));
 const r=assembleChannelV2Decision(c,f,p,packets,now),body=Cell.fromBoc(Buffer.from(r.bodyBoc,"base64"))[0].beginParse();
 assert.equal(body.loadUint(32),0x43480202);assert.equal(body.loadRef().hash().toString("hex"),p.statementHash);body.loadRef();body.endParse();assert.equal(r.mayBroadcast,false);
 assert.throws(()=>assembleChannelV2Decision(c,{...f,buyerPrincipalNano:"400000001"},p,packets,now));
 assert.throws(()=>assembleChannelV2Decision(c,f,p,packets.slice(0,2),now));
 assert.throws(()=>assembleChannelV2Decision(c,{...f,agreementHash:"7".repeat(64)},p,packets,now));
});
test("V2 only new testnet candidates, no over-allocation, fees, costs or unsigned agreement; V1 ABI isolated",()=>{
 for(const patch of [{buyerPrincipalNano:"1000000001"},{buyerPrincipalNano:"-1"},{agreementHash:"0".repeat(64)},{costsNano:"1"},{outcome:1},{networkGlobalId:-239},{expiresAt:now}])assert.throws(()=>prepareChannelV2Decision(c,{...f,...patch},now));
 const fee=buildChannelV2Candidate({...order,feeBps:100},config);
 assert.throws(()=>prepareChannelV2Decision(fee,{...f,vault:fee.vault},now));
 assert.throws(()=>buildChannelV2Candidate({...order,state:"pilot_locked"},config));
 assert.throws(()=>prepareChannelV2Decision({...c,buyer:raw("d")},f,now));
 const legacy=buildChannelCandidate(order,config);assert.throws(()=>prepareChannelV2Decision(legacy,f,now));assert.throws(()=>prepareChannelDecision(legacy,f,now));
 const normal={...f,outcome:1,buyerPrincipalNano:"0",agreementHash:"0".repeat(64)};
 const p=prepareChannelV2Decision(c,normal,now),old=prepareChannelDecision(legacy,normal,now);
 assert.notEqual(p.statementHash,old.statementHash);
});

test("V2 funding uses dedicated opcode and exact order UUID; V1 remains unchanged",()=>{
 const old=buildChannelCandidate(order,config);
 const legacy=old.body.beginParse(),current=c.body.beginParse();
 assert.equal(legacy.loadUint(32),0x43480101);
 assert.equal(current.loadUint(32),0x43480201);
 assert.equal(current.loadUintBig(128),BigInt("0x"+order.id.replaceAll("-","")));current.endParse();
 assert.equal(c.bodyHash,c.body.hash().toString("hex"));
 assert.notEqual(c.bodyHash,old.bodyHash);
 assert.throws(()=>channelV2FundingBody("00000000-0000-0000-0000-000000000000"));
 assert.throws(()=>channelV2FundingBody("invalid"));
});
