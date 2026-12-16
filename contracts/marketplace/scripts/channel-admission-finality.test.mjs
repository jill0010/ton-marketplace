import test from "node:test";
import assert from "node:assert/strict";
import {inspectAdmissionDiscovery,acquireAdmissionPaymentEvidence} from "./channel-admission-evidence-acquire.mjs";
import {inspectAdmissionHeadPolicy,reviewAdmissionFinalityOnce,ADMISSION_MIN_MC_DEPTH} from "./channel-admission-finality.mjs";
const raw=x=>"0:"+x.repeat(64),h=x=>x.repeat(64),buyer=raw("a"),admission=raw("b");
const target={networkGlobalId:-3,buyer,admission,transactionHash:h("1"),messageHash:h("2")};
const row=(account,hash,mc)=>({account,hash,lt:"42",mc_block_seqno:mc,block_ref:{workchain:0,shard:"8000000000000000",seqno:10}});
const inbound={...row(admission,h("1"),100),in_msg:{hash:h("2"),source:buyer,destination:admission}},source=row(buyer,h("3"),99);
const input={...target,recipientTransactions:[inbound],sourceTransactions:[source]};
test("exact unique locator path is only advisory; all conflicting or ambiguous paths reject",()=>{
 const r=inspectAdmissionDiscovery(input);assert.equal(r.buyer.hash,h("3"));assert.equal(r.independentlyAuthenticated,false);assert.equal(r.mayBroadcast,false);
 for(const patch of [{networkGlobalId:-239},{sourceTransactions:[]},{sourceTransactions:[source,source]},{recipientTransactions:[inbound,inbound]},{sourceTransactions:[{...source,account:admission}]},{sourceTransactions:[{...source,mc_block_seqno:101}]},{recipientTransactions:[{...inbound,in_msg:{...inbound.in_msg,hash:h("4")}}]}])assert.throws(()=>inspectAdmissionDiscovery({...input,...patch}));
});
test("discovery fails before raw block reads on conflicting indexer data",async()=>{
 const calls=[];const reader={get:async(p,args)=>{calls.push([p,args]);return {transactions:p.endsWith("ByMessage")?[source,source]:[inbound]}}};
 await assert.rejects(acquireAdmissionPaymentEvidence({target,locatorReader:reader,rawFetcher:async()=>{throw Error("Unexpected raw read")}}),/ambiguous/);
 assert.equal(calls.length,2);assert.equal(calls[1][1].direction,"out");
 await assert.rejects(acquireAdmissionPaymentEvidence({target:{...target,networkGlobalId:-239},locatorReader:reader}));
});
const id=(n,x="a")=>"(-1,8000000000000000,"+n+"):"+h(x)+":"+h("b");
const policy={buyerAnchor:id(99),admissionAnchor:id(100),head:id(112),headTime:1700000050,now:1700000060,fundedAt:1700000000};
test("review depth, same-height conflicts and authenticated header time policy fail closed",()=>{
 const r=inspectAdmissionHeadPolicy(policy);assert.equal(r.depth,ADMISSION_MIN_MC_DEPTH);assert.equal(r.mayMarkPaid,false);
 for(const patch of [{head:id(111)},{headTime:1699999900},{headTime:1700000070},{headTime:1699999999},{buyerAnchor:id(100,"c")},{buyerAnchor:id(101)}])assert.throws(()=>inspectAdmissionHeadPolicy({...policy,...patch}));
});
test("untrusted success flags, missing preimages and wrong network quarantine without payment authority",async()=>{
 for(const input of [{},{target:{...target,networkGlobalId:-239}},{target,request:{networkGlobalId:-3},job:{snapshot:{buyer_wallet:buyer,admission_address:admission}},local:{binary:"/missing",config:"/missing"},historicalPaymentAuthenticated:true}]){
  const r=await reviewAdmissionFinalityOnce(input);assert.equal(r.classification,"quarantined");assert.equal(r.paymentConfirmed,false);assert.equal(r.mayMarkPaid,false);assert.equal(r.refundAuthorized,false);assert.equal(r.mayBroadcast,false);
 }
});
