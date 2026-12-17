import test from "node:test";
import assert from "node:assert/strict";
import {reviewAdmissionFundsRecovery as review,bindExhaustedRecoveryReview as bind} from "./channel-admission-funds-recovery.mjs";
const h=n=>n.toString(16).padStart(64,"0"),admission="0:"+h(101),payer="0:"+h(102),winner="0:"+h(103);
const inbound=(n,sender,amountNano)=>({messageHash:h(n),transactionHash:h(n+1000),sender,destination:admission,amountNano});
const a=inbound(1,winner,"1200000000"),b=inbound(2,payer,"1200000000"),c=inbound(3,payer,"1200000000"),u=inbound(4,payer,"300000000");
const base={networkGlobalId:-3,admission,assetCommitment:h(201),stateHash:h(202),head:"(-1,8000000000000000,100):"+"A".repeat(64)+":"+"B".repeat(64),acceptedPrincipal:a.amountNano,rejectedPrincipal:"2400000000",rejectedCount:"2",balanceNano:"3900000000",accounting:{held:"2300000000",inFlight:"0",paid:"0",deficit:"100000000"},receipts:[{index:"1",payer,receiptHash:h(301),messageHash:b.messageHash,transactionHash:b.transactionHash,amountNano:b.amountNano,reason:1,progress:{status:3,attempt:3,returnedNano:"1100000000",dispatchHash:h(401)}},{index:"2",payer,receiptHash:h(301),messageHash:c.messageHash,transactionHash:c.transactionHash,amountNano:c.amountNano,reason:1}],inbounds:[a,b,c,u],records:[{...a,kind:"accepted"},{...b,kind:"rejected"},{...c,kind:"rejected"}]};
const deny=r=>{for(const k of ["refundAuthorized","mayBroadcast","maySign","paymentConfirmed","realOrderCreated","mayMigrate","independentProofVerified"])assert.equal(r[k],false,k)};
test("exhausted liability remains bound to original payer; unknown gross never becomes surplus",()=>{
 const r=review(base);deny(r);assert.equal(r.classification,"unclassified_funds_review_only");assert.equal(r.protectedPrincipalNano,"3500000000");assert.equal(r.unknownGrossNano,"300000000");assert.equal(r.exhausted.length,1);assert.equal(r.exhausted[0].deficitNano,"100000000");
 const args={snapshot:base,expectedSnapshotHash:r.snapshotHash,receiptIndex:"1",receiptHash:h(301),payer,dispatchHash:h(401)};
 const v=bind(args);assert.equal(v.classification,"migration_review_only");deny(v);
 assert.equal(bind({...args,payer:winner}).classification,"quarantined_invalid_snapshot");
 assert.equal(bind({...args,snapshot:{...base,stateHash:h(203)}}).classification,"quarantined_invalid_snapshot");
 assert.equal(review({...base,receipts:[...base.receipts].reverse(),inbounds:[...base.inbounds].reverse(),records:[...base.records].reverse()}).snapshotHash,r.snapshotHash);
});
test("shortage, stale/duplicate receipt, cross-kind replay, and partial inventory fail closed",()=>{
 const r=review({...base,balanceNano:"3400000000"});assert.equal(r.classification,"quarantined_custody_shortfall");assert.equal(r.conservativeCoverageShortfallNano,"400000000");deny(r);
 const cases=[{networkGlobalId:-239},{rejectedCount:"3"},{accounting:{...base.accounting,deficit:"0"}},{inbounds:[...base.inbounds,u]},{inbounds:[a,b,c,{...u,transactionHash:b.messageHash}]},{records:base.records.slice(0,2)},{records:[...base.records,{...b,kind:"operational"}]},{inbounds:[b,c,u]},{receipts:[base.receipts[0],{...base.receipts[1],index:"1"}]},{receipts:[{...base.receipts[0],progress:{...base.receipts[0].progress,attempt:4}},base.receipts[1]]},{receipts:[{...base.receipts[0],progress:{...base.receipts[0].progress,returnedNano:"1200000001"}},base.receipts[1]]}];
 for(const patch of cases){const v=review({...base,...patch});assert.equal(v.classification,"quarantined_invalid_snapshot",JSON.stringify(patch));deny(v)}
});
test("held, in-flight unknown and paid amounts conserve rejected principal without retry authority",()=>{
 for(const status of [1,2]){
  const r=review({...base,receipts:[base.receipts[0],{...base.receipts[1],progress:{status,attempt:1,returnedNano:"0",dispatchHash:h(402)}}],accounting:{held:"1100000000",inFlight:status===1?"1200000000":"0",paid:status===2?"1200000000":"0",deficit:"100000000"}});
  assert.equal(r.classification,"unclassified_funds_review_only");deny(r);assert.equal(r.exhausted.length,1);
 }
});
