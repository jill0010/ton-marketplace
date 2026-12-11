import test from "node:test";
import assert from "node:assert/strict";
import {beginCell} from "@ton/core";
import {preparedV2Intent,assertNewV2Order,draftV2Policy} from "./channel-testnet-v2-payment.mjs";
const t=1797000000,raw=x=>"0:"+x.repeat(64),code=beginCell().storeUint(17,8).endCell();
const o={id:"12345678-1234-1234-1234-123456789abc",state:"pilot_locked",networkGlobalId:-3,escrowVersion:2,reviewedCodeHash:code.hash().toString("hex"),buyerWallet:raw("a"),sellerWallet:raw("b"),chatId:"-100123",recipientTelegramId:"111",buyerTelegramId:"111",sellerTelegramId:"222",priceNano:"10000000",feeBps:0};
test("V2 local payment preparation derives exact dedicated funding body and preserves a saved quote",()=>{
 const {candidate:c,intent:i}=preparedV2Intent(o,code,Buffer.alloc(32,7),t);
 assert.equal(i.amountNano,"210000000");assert.equal(i.payUntil,t+300);
 assert.equal(c.body.beginParse().loadUint(32),0x43480201);
 const intent={state:"prepared",network_global_id:-3,vault:c.vault,code_hash:c.codeHash,data_hash:c.dataHash,body_hash:c.bodyHash,recipient_commitment:c.recipientCommitment,amount_nano:c.totalNano,quote_created_at:t,pay_until:t+300};
 const replay=preparedV2Intent({...o,intent},code,Buffer.alloc(32,7),t+30);
 assert.deepEqual(replay.intent,i);
 assert.throws(()=>preparedV2Intent({...o,intent:{...intent,body_hash:"a".repeat(64)}},code,Buffer.alloc(32,7),t));
});
test("old pilots and mainnet are never accepted; draft is not approval",()=>{
 for(const id of ["3910f03d-511c-48f5-bfb4-ba430ab3c760","c6748931-ec33-4cfc-b3f3-d7f402fe973b","06058983-0d06-4c8a-ae44-3544d24748fd"])assert.throws(()=>assertNewV2Order(id));
 assert.throws(()=>preparedV2Intent({...o,networkGlobalId:-239},code,Buffer.alloc(32,7),t));
 assert.throws(()=>draftV2Policy(o,raw("f"),3,t+3600,t));
 const {candidate:c,intent:i}=preparedV2Intent(o,code,Buffer.alloc(32,7),t);
 const funded={...o,intent:{state:"funded",network_global_id:-3,vault:c.vault,code_hash:c.codeHash,data_hash:c.dataHash,body_hash:c.bodyHash,recipient_commitment:c.recipientCommitment,amount_nano:c.totalNano,quote_created_at:t,pay_until:t+300,evidence:{...i,paymentAuthenticated:true,unchangedFundedState:true,syntheticFixtureOnly:false,mayBroadcast:false,fundedAt:t+1,evidenceHash:"1".repeat(64),vaultTransactionHash:"2".repeat(64)}}};
 assert.equal(draftV2Policy(funded,raw("f"),1,t+3600,t+2).approved,false);
});
