import test from "node:test";
import assert from "node:assert/strict";
import {Address,beginCell,Dictionary,storeAccount} from "@ton/core";
import {inspectAdmissionAcceptedTransition,verifyHistoricalAdmissionPayment,inspectAdmissionPaymentCells} from "./channel-admission-chain-proof.mjs";
const raw=x=>"0:"+x.repeat(64),hash=c=>c.hash().toString("hex"),num=x=>BigInt("0x"+x);
const code=beginCell().storeUint(17,8).endCell(),terms=beginCell().storeUint(19,8).endCell(),empty=beginCell().endCell(),refunds=beginCell().storeUint(0,8).endCell(),now=1700000010;
const c={networkGlobalId:-3,mayBroadcast:false,reviewId:"12345678-1234-1234-1234-123456789abc",admission:raw("a"),buyer:raw("b"),codeHash:hash(code),assetCommitment:"c".repeat(64),quoteHash:"d".repeat(64),termsHash:hash(terms),epoch:"7",validators:["1","2","3"].map(x=>x.repeat(64)),amountNano:"20200000000",createdAt:now-5,payUntil:now+10};
const amount=BigInt(c.amountNano),keys=Dictionary.empty(Dictionary.Keys.Uint(8),Dictionary.Values.BigUint(256));c.validators.forEach((k,i)=>keys.set(i,num(k)));
const receipt=(reason=0,payer=c.buyer)=>beginCell().storeAddress(Address.parseRaw(payer)).storeUint(num(c.reviewId.replaceAll("-","")),128).storeUint(num(c.quoteHash),256).storeCoins(amount).storeUint(reason,8).endCell();
function state(paid,patch={}){
 const d={listed:!paid,winner:paid?receipt():empty,accepted:paid?amount:0n,fundedAt:paid?now:0,rejected:0n,count:0n,refunds,terms,...patch};
 return beginCell().storeUint(num(c.assetCommitment),256).storeInt(-3,32).storeDict(keys).storeUint(7,64).storeBit(d.listed).storeRef(d.terms).storeRef(d.winner).storeUint(d.fundedAt,64).storeCoins(d.accepted).storeCoins(d.rejected).storeUint(d.count,64).storeRef(d.refunds).endCell();
}
function account(data,balance=amount+50000000n){
 const a={addr:Address.parseRaw(c.admission),storageStats:{used:{cells:0n,bits:0n},storageExtra:null,lastPaid:0,duePayment:null},storage:{lastTransLt:42n,balance:{coins:balance},state:{type:"active",state:{code,data}}}};
 return beginCell().storeBit(true).store(storeAccount(a)).endCell();
}
function inspect(before,after,patch={}){return inspectAdmissionAcceptedTransition(c,{now,stateUpdate:{oldHash:before.hash(),newHash:after.hash()},...patch},before.toBoc(),after.toBoc())}
test("exact first winner, amount, immutable terms and state hashes: review only",()=>{
 const a=account(state(false)),b=account(state(true)),r=inspect(a,b);
 assert.equal(r.acceptedTransitionMatched,true);assert.equal(r.mayMarkPaid,false);assert.equal(r.mayNotifyDelivery,false);
 for(const x of [account(state(false)),account(state(true,{winner:receipt(1)})),account(state(true,{winner:receipt(0,raw("e"))})),account(state(true,{rejected:1n})),account(state(true,{terms:empty})),account(state(true),1n)])assert.throws(()=>inspect(a,x));
 assert.throws(()=>inspect(b,b));assert.throws(()=>inspect(a,b,{now:now+11}));assert.throws(()=>inspect(a,b,{stateUpdate:{oldHash:Buffer.alloc(32),newHash:b.hash()}}));
});
test("mainnet, missing authentic proof and fabricated proof flags cannot pass",()=>{
 assert.throws(()=>verifyHistoricalAdmissionPayment({request:{networkGlobalId:-239},proof:{networkGlobalId:-3}}));
 assert.throws(()=>verifyHistoricalAdmissionPayment({request:{networkGlobalId:-3},proof:{networkGlobalId:-3,historicalPaymentAuthenticated:true}}));
 assert.throws(()=>inspectAdmissionPaymentCells(c,empty,empty));
});
