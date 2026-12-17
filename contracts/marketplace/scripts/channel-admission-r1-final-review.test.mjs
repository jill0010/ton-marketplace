import test from "node:test";
import assert from "node:assert/strict";
import {generateKeyPairSync,sign} from "node:crypto";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fixture} from "./channel-admission-winner-fixture.mjs";
import {reviewAdmissionFundsRecovery} from "./channel-admission-funds-recovery.mjs";
import {collectFundsObservation,fundsObservationBytes} from "./channel-admission-funds-evidence.mjs";
import {persistFundsRecoveryReview,readFundsRecoveryReview} from "./channel-admission-funds-journal.mjs";
import {reviewFinalAdmissionFunds as review} from "./channel-admission-r1-final-review.mjs";
import {reviewWinnerBatch} from "./channel-admission-winner-review.mjs";
const h=n=>n.toString(16).padStart(64,"0"),uid=n=>"12345678-1234-1234-1234-"+String(n).padStart(12,"0");
const keys=[generateKeyPairSync("ed25519"),generateKeyPairSync("ed25519")];
const config={fixtureOnly:true,networkGlobalId:-3,sources:keys.map((k,i)=>({sourceId:"source_"+i,publicKey:k.publicKey.export({format:"der",type:"spki"}).subarray(-32).toString("hex")}))};
async function prepare(directory,id,f=fixture(id)){
 const snapshot=f.snapshot,pin={...f.pin,head:snapshot.head,reviewId:uid(id),snapshotHash:reviewAdmissionFundsRecovery(snapshot).snapshotHash};
 const packets=await Promise.all(keys.map(async(k,i)=>{
  const p=await collectFundsObservation({config,pin,index:i,observationId:uid(id*100+i),clock:()=>f.now,read:async()=>structuredClone(snapshot)});
  return {...p,signature:sign(null,fundsObservationBytes(p.statement),k.privateKey).toString("hex")};
 }));
 return {...f,directory,config,pin,accountPin:f.pin,packets,events:[],nextEpoch:"2",finalCreditEvidenceHash:h(id+9000)};
}
const deny=r=>{for(const k of ["maySettle","mayReopen","mayBroadcast","maySign","paymentConfirmed","realOrderCreated","refundAuthorized","mayMigrate","independentProofVerified","productionReady","liveFeeBoundsVerified"])assert.equal(r[k],false,k)};
function ticks(f,count){
 let balance=BigInt(f.snapshot.balanceNano);
 return Array.from({length:count},(_,i)=>{const before=balance;balance-=20000000n;return {kind:"storage_tick",at:f.now+i,transactionHash:h(12000+i),messageHash:null,inNano:"0",outNano:"0",beforeNano:String(before),afterNano:String(balance),fees:{storage:"20000000",gas:"0",forward:"0",other:"0"}}});
}
test("signed inventory, persistent review, fee and winner review bind same account; reopening denied",async()=>{
 const d=mkdtempSync(join(tmpdir(),"r1-final-"));
 try{
  const f=await prepare(d,1);
  assert.equal(review(f).reason,"journal_evidence");
  assert.equal(persistFundsRecoveryReview(f).classification,"persisted_review_only");
  const r=review(f);assert.equal(r.classification,"final_fixture_review_only");deny(r);
  assert.equal(r.record.reopening,"reopening_blocked_pending_finality");
  assert.equal(review(f).reviewHash,r.reviewHash);
  const seven=review({...f,events:ticks(f,7)});assert.equal(seven.classification,"final_review_blocked");assert.ok(seven.record.blockers.includes("fresh_closing_account_required"));deny(seven);
  const eight=review({...f,events:ticks(f,8)});assert.equal(eight.reason,"fee_budget");deny(eight);
  for(const patch of [{decision:{...f.decision,evidenceHash:f.packets[0].statement.snapshotHash}},{finalCreditEvidenceHash:r.record.evidenceHash},{decision:{...f.decision,evidenceHash:h(12000)},events:ticks(f,1)},{snapshot:{...f.snapshot,balanceNano:"0"}},{accountPin:{...f.accountPin,stateHash:h(9)}},{now:f.now+31}]){
   const v=review({...f,...patch});assert.equal(v.classification,"quarantined_final_review");deny(v);
  }
 }finally{rmSync(d,{recursive:true,force:true})}
});
test("exhausted receipt and unknown gross remain protected through whole review",async()=>{
 const d=mkdtempSync(join(tmpdir(),"r1-final-exhausted-"));
 try{
  const f=await prepare(d,2,fixture(2,{exhausted:true,unknown:true}));
  assert.equal(persistFundsRecoveryReview(f).classification,"persisted_review_only");
  const r=review(f);assert.equal(r.classification,"final_review_blocked");deny(r);
  assert.deepEqual(r.record.blockers,["rejected_liabilities","unclassified_funds"]);
  assert.deepEqual(r.accounting,{held:"1100000000",inFlight:"0",paid:"0",deficit:"100000000"});
  assert.equal(r.exhausted[0].payer,f.snapshot.receipts[0].payer);assert.equal(r.exhausted[0].principalNano,"1200000000");assert.equal(r.record.reopening,"not_reviewable");
  const replay=fixture(3);const old=f.snapshot.inbounds[0];
  replay.snapshot.inbounds[0].transactionHash=old.messageHash;
  replay.snapshot.records[0].transactionHash=old.messageHash;
  replay.decision.snapshotHash=reviewAdmissionFundsRecovery(replay.snapshot).snapshotHash;
  const conflict=await prepare(d,3,replay);
  assert.equal(persistFundsRecoveryReview(conflict).classification,"quarantined_conflict");
  assert.equal(readFundsRecoveryReview({directory:d,assetCommitment:f.pin.assetCommitment}).classification,"quarantined_conflict");
  assert.equal(review(f).reason,"journal_evidence");
 }finally{rmSync(d,{recursive:true,force:true})}
});
test("128-order boundary and deterministic fee rounding conservation",()=>{
 const inputs=Array.from({length:128},(_,i)=>fixture(i+1,{feeBps:i%501}));
 const results=reviewWinnerBatch(inputs);
 assert.equal(results.length,128);
 for(const r of results){assert.equal(r.classification,"settlement_review_only");deny(r);assert.equal(["buyerNano","sellerNano","platformFeeNano","reserveCostNano"].reduce((v,k)=>v+BigInt(r.plan[k]),0n),BigInt(r.plan.principalNano))}
 assert.deepEqual(reviewWinnerBatch([...inputs,fixture(129)]),[]);
 const conflicted=reviewWinnerBatch([inputs[0],{...inputs[1],decision:{...inputs[1].decision,evidenceHash:inputs[0].decision.evidenceHash}}]);
 assert.ok(conflicted.every(r=>r.classification==="quarantined_cross_order_conflict"));
});
