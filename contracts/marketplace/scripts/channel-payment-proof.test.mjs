import test from "node:test";
import assert from "node:assert/strict";
import {Address,beginCell,storeAccount} from "@ton/core";
import {buildChannelCandidate} from "./channel-escrow-candidate.mjs";
import {expectedFundedChannelData,inspectChannelFundedPostState,verifyHistoricalChannelPayment} from "./channel-payment-proof.mjs";
const raw=x=>"0:"+x.repeat(64);
const code=beginCell().storeUint(17,8).endCell();
const order={id:"12345678-1234-1234-1234-123456789abc",state:"reserved",networkGlobalId:-3,buyerWallet:raw("a"),sellerWallet:raw("b"),chatId:"-100123",recipientTelegramId:"111",buyerTelegramId:"111",sellerTelegramId:"222",priceNano:"10000000",feeBps:0,payUntil:1700000300,quoteCreatedAt:1700000000};
const config={code,reviewedCodeHash:code.hash().toString("hex"),treasury:raw("c"),validatorKeys:["1".repeat(64),"2".repeat(64),"3".repeat(64)],recipientBindingKey:Buffer.alloc(32,7),now:order.quoteCreatedAt};
const c=buildChannelCandidate(order,config),fundedAt=1700000100;
function fixture(data=expectedFundedChannelData(c,fundedAt),balance=260000000n,accountCode=code,addr=c.vault){
 const a={addr:Address.parseRaw(addr),storageStats:{used:{cells:0n,bits:0n},storageExtra:null,lastPaid:0,duePayment:null},storage:{lastTransLt:42n,balance:{coins:balance},state:{type:"active",state:{code:accountCode,data}}}};
 const cell=beginCell().storeBit(true).store(storeAccount(a)).endCell();
 return {bytes:cell.toBoc(),tx:{now:fundedAt,stateUpdate:{newHash:cell.hash()}}};
}
test("funded post-state checks actual code, exact immutable data and balance, not caller flags",()=>{
 const f=fixture();const r=inspectChannelFundedPostState(c,f.tx,f.bytes);
 assert.equal(r.storageMatched,true);assert.equal(r.mayMarkPaid,false);
 for(const bad of [fixture(c.stateInit.data),fixture(expectedFundedChannelData(c,fundedAt-1)),fixture(undefined,1n),fixture(undefined,260000000n,beginCell().endCell()),fixture(undefined,260000000n,code,raw("d"))])assert.throws(()=>inspectChannelFundedPostState(c,bad.tx,bad.bytes));
 assert.throws(()=>inspectChannelFundedPostState(c,{...f.tx,stateUpdate:{newHash:Buffer.alloc(32)}},f.bytes));
});
test("no caller proof booleans or mainnet can bypass native verification",()=>{
 assert.throws(()=>verifyHistoricalChannelPayment({order:{...order,networkGlobalId:-239},config,proof:{networkGlobalId:-3},local:{}}));
 assert.throws(()=>verifyHistoricalChannelPayment({order,config,proof:{networkGlobalId:-3,vault:c.vault,historicalPaymentAuthenticated:true,buyer:{account:c.buyer,hash:"1".repeat(64)}},local:{binary:"fake",config:"fake"}}));
});
