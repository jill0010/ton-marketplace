import test from "node:test";
import assert from "node:assert/strict";
import {createPrivateKey,createPublicKey} from "node:crypto";
import {beginCell,Cell,Address,internal,storeMessage} from "@ton/core";
import {channelV2AgreementCommitment,inspectChannelV2SplitPayout,verifyHistoricalChannelV2Split,bindHistoricalV2Payment,v2ExpectedPayouts,prepareV2ReviewedDecision} from "./channel-escrow-v2-receipts.mjs";
import {inspectChannelPaymentCells} from "./channel-escrow-candidate.mjs";
import {verifyHistoricalChannelV2Payment} from "./channel-payment-proof.mjs";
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

test("V2 commitment binds distinct consents, exact wallet, terms and time; no permission granted",()=>{
 const id=n=>"10000000-0000-4000-8000-00000000000"+n;
 const a={orderId:c.orderId,vault:c.vault,codeHash:c.codeHash,buyerWallet:c.buyer,sellerWallet:c.seller,kind:"split",agreementId:id(1),buyerVoteId:id(2),sellerVoteId:id(3),adminDecisionId:id(4),buyerAccepted:true,sellerAccepted:true,adminAccepted:true,buyerPrincipalNano:"400000000",sellerPrincipalNano:"600000000",createdAt:now-100,buyerVotedAt:now-90,sellerVotedAt:now-80,approvedAt:now-70,expiresAt:now+600};
 const h=channelV2AgreementCommitment(c,a,now);
 assert.match(h,/^[a-f0-9]{64}$/);
 assert.notEqual(channelV2AgreementCommitment(c,{...a,buyerPrincipalNano:"400000001",sellerPrincipalNano:"599999999"},now),h);
 for(const patch of [{buyerAccepted:false},{sellerAccepted:false},{adminAccepted:false},{sellerVoteId:a.buyerVoteId},{buyerWallet:raw("d")},{sellerPrincipalNano:"600000001"},{approvedAt:now+1},{expiresAt:now}])assert.throws(()=>channelV2AgreementCommitment(c,{...a,...patch},now));
});
test("V2 payout checks exact new opcode, statement, destination and amount",()=>{
 const p=prepareChannelV2Decision(c,f,now),make=(kind,dest,value,opcode=0x43480203,statement=p.statementHash)=>{
  const msg=internal({to:Address.parseRaw(dest),value,body:beginCell().storeUint(opcode,32).storeUint(BigInt("0x"+c.orderId.replaceAll("-","")),128).storeBuffer(Buffer.from(statement,"hex")).storeUint(kind,8).endCell()});
  msg.info.src=Address.parseRaw(c.vault);return beginCell().store(storeMessage(msg)).endCell();
 };
 assert.equal(inspectChannelV2SplitPayout(make(5,c.buyer,600000000n),c,f,p.statementHash).amountNano,"600000000");
 assert.equal(inspectChannelV2SplitPayout(make(6,c.seller,600000000n),c,f,p.statementHash).destination,c.seller);
 for(const m of [make(5,c.seller,600000000n),make(5,c.buyer,599999999n),make(5,c.buyer,600000000n,0x43480103),make(5,c.buyer,600000000n,0x43480203,"7".repeat(64)),make(4,c.buyer,600000000n)])assert.throws(()=>inspectChannelV2SplitPayout(m,c,f,p.statementHash));
});
test("V2 historical verification cannot trust caller flags or invoke legacy payment inspector",()=>{
 assert.throws(()=>inspectChannelPaymentCells(c,null,null),/Legacy payment ABI/);
 const args={order:{...order,quoteCreatedAt:now},config,proof:{networkGlobalId:-3,vault:c.vault,historicalPaymentAuthenticated:true},local:{}};
 assert.throws(()=>verifyHistoricalChannelV2Payment(args));
 assert.throws(()=>verifyHistoricalChannelV2Split({...args,paymentProof:args.proof}));
 assert.throws(()=>verifyHistoricalChannelV2Payment({...args,order:{...args.order,networkGlobalId:-239}}));
});

test("V2 historical proof binds original admitted report rather than a different digest",()=>{
 const a={escrowVersion:2,orderId:c.orderId,networkGlobalId:-3,vault:c.vault,amountNano:c.totalNano,codeHash:c.codeHash,dataHash:c.dataHash,bodyHash:c.bodyHash,buyerTransactionHash:"1".repeat(64),vaultTransactionHash:"2".repeat(64),messageHash:"3".repeat(64),postStateHash:"4".repeat(64),fundedAt:now,buyerMasterchainBlock:"buyer anchor",vaultMasterchainBlock:"vault anchor",paymentAuthenticated:true,unchangedFundedState:true,syntheticFixtureOnly:false,mayBroadcast:false,evidenceHash:"5".repeat(64)};
 assert.equal(bindHistoricalV2Payment(c,{...a,evidenceHash:"6".repeat(64)},a),a.evidenceHash);
 assert.throws(()=>bindHistoricalV2Payment(c,{...a,bodyHash:"7".repeat(64)},a));
 const ctx={outcome:1,payment:a,review:{observation:"recipient_owner",revision:order.id,observedAt:now+1}};
 const p=prepareV2ReviewedDecision(c,ctx,now+2,now+300);
 assert.deepEqual(v2ExpectedPayouts(c,p.fields),[{kind:1,destination:c.seller,amountNano:"1000000000"},{kind:3,destination:c.buyer,amountNano:"200000000"}]);
 assert.deepEqual(v2ExpectedPayouts(c,{...p.fields,outcome:2}),[{kind:4,destination:c.buyer,amountNano:"1200000000"}]);
 assert.throws(()=>prepareV2ReviewedDecision(c,{...ctx,outcome:2},now+2,now+300));
 assert.throws(()=>prepareV2ReviewedDecision(c,ctx,now+200,now+300));
});
