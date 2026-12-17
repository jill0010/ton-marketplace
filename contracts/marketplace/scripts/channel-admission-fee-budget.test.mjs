import test from "node:test";
import assert from "node:assert/strict";
import {reviewAdmissionFeeBudget as audit} from "./channel-admission-fee-budget.mjs";
const h=n=>n.toString(16).padStart(64,"0"),admission="0:"+h(100),payer="0:"+h(101),winner="0:"+h(102),zero="0".repeat(64);
const m=(n,sender,amountNano)=>({messageHash:h(n),transactionHash:h(n+1000),sender,destination:admission,amountNano});
const a=m(1,winner,"1200000000"),b=m(2,payer,"1200000000"),c=m(3,payer,"1200000000");
const snapshot={networkGlobalId:-3,admission,assetCommitment:h(201),stateHash:h(202),head:"(-1,8000000000000000,100):"+"A".repeat(64)+":"+"B".repeat(64),acceptedPrincipal:"1200000000",rejectedPrincipal:"2400000000",rejectedCount:"2",balanceNano:"3800000000",accounting:{held:"2300000000",inFlight:"0",paid:"0",deficit:"100000000"},receipts:[{index:"1",payer,receiptHash:h(301),messageHash:b.messageHash,transactionHash:b.transactionHash,amountNano:b.amountNano,reason:1,progress:{status:3,attempt:3,returnedNano:"1100000000",dispatchHash:h(401)}},{index:"2",payer,receiptHash:h(302),messageHash:c.messageHash,transactionHash:c.transactionHash,amountNano:c.amountNano,reason:1}],inbounds:[a,b,c],records:[{...a,kind:"accepted"},{...b,kind:"rejected"},{...c,kind:"rejected"}]};
const base={snapshot,openingOperatingNano:"200000000"};
const fees={storage:"1000000",gas:"2000000",forward:"1000000",other:"0"};
function trace(specs,start=snapshot.balanceNano){let balance=BigInt(start);return specs.map((s,i)=>{const f=s.fees??fees,incoming=s.inNano??"0",outgoing=s.outNano??"0",before=balance;balance+=BigInt(incoming)-BigInt(outgoing)-Object.values(f).reduce((x,y)=>x+BigInt(y),0n);return {at:1700000000+i,transactionHash:h(2000+i),messageHash:s.kind==="storage_tick"?null:h(3000+i),beforeNano:String(before),afterNano:String(balance),inNano:incoming,outNano:outgoing,fees:f,...s}})}
const deny=r=>{for(const k of ["refundAuthorized","mayBroadcast","maySign","paymentConfirmed","realOrderCreated","mayMigrate","independentProofVerified","liveFeeBoundsVerified"])assert.equal(r[k],false,k)};
const dispatch={kind:"refund_dispatch",receiptIndex:"2",receiptHash:h(302),payer,attempt:1,previousDispatchHash:zero,dispatchHash:h(500),inNano:"100000000",outNano:"1200000000"};
const returned={kind:"refund_return",receiptIndex:"2",receiptHash:h(302),payer,attempt:1,dispatchHash:h(500),inNano:"1190000000"};
const retry={...dispatch,attempt:2,previousDispatchHash:h(500),dispatchHash:h(501),inNano:"110000000"};
const credit={kind:"refund_credit",receiptIndex:"2",receiptHash:h(302),payer,attempt:2,dispatchHash:h(501),creditEvidenceHash:h(600),inNano:"100000000"};
test("refund costs and exact return deficit stay isolated from winner and exhausted liability",()=>{
 const events=trace([{kind:"unknown_inbound",inNano:"1000000"},dispatch,returned,retry,credit,{kind:"storage_tick"}]);
 const r=audit({...base,events});assert.equal(r.classification,"fee_budget_review_only");deny(r);
 assert.deepEqual(r.accounting,{held:"1100000000",inFlight:"0",paid:"1200000000",deficit:"100000000"});
 assert.equal(r.protectedPrincipalNano,"2300000000");assert.equal(r.unknownGrossNano,"1000000");assert.equal(r.unallocatedNano,"100000000");assert.equal(r.totalFeesNano,"24000000");assert.equal(r.operatingRemainingNano,"476000000");
 assert.equal(r.closingBalanceNano,"2877000000");
 for(const patch of [{...dispatch,payer:winner},{...dispatch,inNano:"99999999"},{...dispatch,outNano:"1199999999"},{...dispatch,receiptIndex:"1",receiptHash:h(301),attempt:4,previousDispatchHash:h(401)},{...dispatch,fees:{...fees,forward:"20000001"}}]){
  const v=audit({...base,events:trace([patch])});assert.equal(v.classification,"quarantined_fee_review");deny(v);
 }
 assert.equal(audit({...base,events:trace([dispatch,returned,{...retry,inNano:"100000000"}])}).reason,"refund_funding_isolation");
});
test("micro-flood detection is global to this asset, unknown deposits cannot pay fees",()=>{
 const events=trace(Array.from({length:17},()=>({kind:"unknown_inbound",inNano:"1000",fees:{storage:"0",gas:"1000",forward:"0",other:"0"}})));
 const r=audit({...base,events:events.slice(0,16)});assert.equal(r.classification,"fee_budget_review_only");assert.equal(r.peakMicroCount,16);assert.equal(r.unknownGrossNano,"16000");assert.equal(r.operatingRemainingNano,"199984000");deny(r);
 const flood=audit({...base,events});assert.equal(flood.reason,"micro_inbound_pressure");assert.equal(flood.eventIndex,16);deny(flood);
 const poor=audit({...base,openingOperatingNano:"50000000",events:trace([{kind:"unknown_inbound",inNano:"1000000000"}])});assert.equal(poor.reason,"operating_reserve_shortfall");deny(poor);
});
test("storage, gas, cumulative reserve and rolling fee limits reject excess",()=>{
 const storage={kind:"storage_tick",fees:{storage:"20000000",gas:"0",forward:"0",other:"0"}};
 const r=audit({...base,events:trace(Array.from({length:7},()=>storage))});assert.equal(r.classification,"fee_budget_review_only");assert.equal(r.operatingRemainingNano,"60000000");
 assert.equal(audit({...base,events:trace(Array.from({length:8},()=>storage))}).reason,"operating_reserve_shortfall");
 const rich={...snapshot,balanceNano:"4600000000"};
 const rolling=audit({snapshot:rich,openingOperatingNano:"1000000000",events:trace(Array.from({length:11},()=>storage),rich.balanceNano)});assert.equal(rolling.reason,"rolling_fee_limit");
 const cases=[{...storage,fees:{...storage.fees,storage:"20000001"}},{...storage,fees:{...storage.fees,gas:"30000001"}},{...storage,fees:{storage:"20000000",gas:"30000000",forward:"1",other:"0"}},{...storage,fees:{...storage.fees,other:"1"}}];
 for(const e of cases)assert.equal(audit({...base,events:trace([e])}).classification,"quarantined_fee_review");
});
test("balance tampering, cross-kind replay and false operating topup fail closed",()=>{
 const e=trace([{kind:"unknown_inbound",inNano:"1000"},{kind:"storage_tick"}]);
 for(const events of [[{...e[0],afterNano:"0"}],[e[0],{...e[1],transactionHash:e[0].messageHash}],[{...e[0],messageHash:a.transactionHash}],trace([{kind:"operating_topup",inNano:"1000000000"}]),trace([{kind:"unknown_inbound",inNano:"100000000",outNano:"100000000"}])]){
  const r=audit({...base,events});assert.equal(r.classification,"quarantined_fee_review");deny(r);
 }
 assert.equal(audit({...base,openingOperatingNano:"300000001",events:[]}).reason,"opening_operating_reserve");
});
