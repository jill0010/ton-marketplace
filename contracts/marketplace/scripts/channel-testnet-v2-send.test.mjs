import test from "node:test";
import assert from "node:assert/strict";
import {beginCell} from "@ton/core";
import {preparedV2Intent} from "./channel-testnet-v2-payment.mjs";
import {validateV2SendOrder,fundingRecord,validateFundingApproval,validateDeployLock} from "./channel-testnet-v2-send.mjs";
import {digest} from "./channel-testnet-auto-policy.mjs";
const t=1797000000,raw=x=>"0:"+x.repeat(64),code=beginCell().storeUint(17,8).endCell();
const o={id:"12345678-1234-1234-1234-123456789abc",state:"pilot_locked",networkGlobalId:-3,escrowVersion:2,reviewedCodeHash:code.hash().toString("hex"),buyerWallet:raw("a"),sellerWallet:raw("b"),chatId:"-100123",recipientTelegramId:"111",buyerTelegramId:"111",sellerTelegramId:"222",priceNano:"10000000",feeBps:0};
const {candidate:c,intent:i}=preparedV2Intent(o,code,Buffer.alloc(32,7),t);
const order={...o,intent:{state:"prepared",network_global_id:-3,vault:c.vault,code_hash:c.codeHash,data_hash:c.dataHash,body_hash:c.bodyHash,recipient_commitment:c.recipientCommitment,amount_nano:c.totalNano,pay_until:i.payUntil}};
test("V2 send requires bound prepared order, version and original parties",()=>{
 assert.equal(validateV2SendOrder(order),order);
 const r=fundingRecord(order,c);assert.equal(r.amountNano,"210000000");assert.equal(r.operatorDepositNano,"200000000");
 for(const patch of [{id:"06058983-0d06-4c8a-ae44-3544d24748fd"},{id:"c6748931-ec33-4cfc-b3f3-d7f402fe973b"},{networkGlobalId:-239},{escrowVersion:1},{buyerWallet:order.sellerWallet},{priceNano:"1000000001"}])assert.throws(()=>validateV2SendOrder({...order,...patch}));
 assert.throws(()=>fundingRecord(order,{...c,bodyHash:"a".repeat(64)}));
 assert.throws(()=>validateV2SendOrder({...order,intent:{...order.intent,state:"funded"}}));
});
test("Separate approvals and immutable lock bind each exact V2 send",()=>{
 const r=fundingRecord(order,c),a={step:"deploy",approved:true,recordHash:digest(r),expiresAt:t+100};
 assert.equal(validateFundingApproval("deploy",r,a,t),true);
 for(const patch of [{approved:false},{recordHash:"0".repeat(64)},{expiresAt:t-1},{expiresAt:t+301},{step:"fund"}])assert.throws(()=>validateFundingApproval("deploy",r,{...a,...patch},t));
 assert.throws(()=>validateFundingApproval("fund",r,a,t));
 validateDeployLock(r,{step:"deploy",recordHash:digest(r),submittedOrUnknown:true});
 assert.throws(()=>validateDeployLock({...r,amountNano:"220000000"},{step:"deploy",recordHash:digest(r),submittedOrUnknown:true}));
});
