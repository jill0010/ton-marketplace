import test from "node:test";
import assert from "node:assert/strict";
import {generateKeyPairSync,sign} from "node:crypto";
import {mkdtempSync,rmSync,mkdirSync,readdirSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {reviewAdmissionFundsRecovery} from "./channel-admission-funds-recovery.mjs";
import {collectFundsObservation,fundsObservationBytes,verifyFundsObservationPair} from "./channel-admission-funds-evidence.mjs";
import {persistFundsRecoveryReview,readFundsRecoveryReview} from "./channel-admission-funds-journal.mjs";
const h=n=>n.toString(16).padStart(64,"0"),uid=n=>"12345678-1234-1234-1234-"+String(n).padStart(12,"0"),payer="0:"+h(99),now=1700000000;
const keys=[generateKeyPairSync("ed25519"),generateKeyPairSync("ed25519")];
const config={fixtureOnly:true,networkGlobalId:-3,sources:keys.map((k,i)=>({sourceId:"source_"+i,publicKey:k.publicKey.export({format:"der",type:"spki"}).subarray(-32).toString("hex")}))};
function snapshot(n,m=n+10,t=n+100){
 const admission="0:"+h(n+200),inbound={messageHash:h(m),transactionHash:h(t),sender:payer,destination:admission,amountNano:"1200000000"};
 return {networkGlobalId:-3,admission,assetCommitment:h(n+300),stateHash:h(n+400),head:"(-1,8000000000000000,100):"+"A".repeat(64)+":"+"B".repeat(64),acceptedPrincipal:"0",rejectedPrincipal:"1200000000",rejectedCount:"1",balanceNano:"1200000000",accounting:{held:"1100000000",inFlight:"0",paid:"0",deficit:"100000000"},receipts:[{index:"1",payer,receiptHash:h(500),messageHash:inbound.messageHash,transactionHash:inbound.transactionHash,amountNano:inbound.amountNano,reason:2,progress:{status:3,attempt:3,returnedNano:"1100000000",dispatchHash:h(600)}}],inbounds:[inbound],records:[{...inbound,kind:"rejected"}]};
}
async function fixture(n,s=snapshot(n)){
 const pin={networkGlobalId:-3,reviewId:uid(n),admission:s.admission,assetCommitment:s.assetCommitment,stateHash:s.stateHash,head:s.head,snapshotHash:reviewAdmissionFundsRecovery(s).snapshotHash};
 const packets=await Promise.all(keys.map(async(k,i)=>{
  const p=await collectFundsObservation({config,pin,index:i,observationId:uid(n*100+i),clock:()=>now,read:async lookup=>{assert.equal(lookup.admission,s.admission);assert.equal(lookup.snapshotHash,undefined);return structuredClone(s)}});
  return {...p,signature:sign(null,fundsObservationBytes(p.statement),k.privateKey).toString("hex")};
 }));
 return {config,pin,packets,now};
}
const nonpay=r=>{for(const k of ["refundAuthorized","mayBroadcast","maySign","paymentConfirmed","realOrderCreated","mayMigrate","independentProofVerified"])assert.equal(r[k],false,k)};
test("two independently signed fixture snapshots bind original exhausted liability",async()=>{
 const f=await fixture(1),r=verifyFundsObservationPair(f);assert.equal(r.classification,"fixture_evidence_review_only");nonpay(r);
 assert.equal(r.evidence.migrations[0].payer,payer);assert.equal(r.evidence.migrations[0].deficitNano,"100000000");assert.equal(r.evidence.claims.length,2);
 const [a,b]=f.packets;
 for(const patch of [{now:now+31},{pin:{...f.pin,admission:"0:"+h(888)}},{packets:[a,a]},{packets:[a,{...b,signature:"0".repeat(128)}]},{packets:[a,{...b,snapshot:{...b.snapshot,balanceNano:"1200000001"}}]},{config:{...config,sources:[config.sources[0],config.sources[0]]}}]){
  const v=verifyFundsObservationPair({...f,...patch});assert.equal(v.classification,"quarantined_evidence");nonpay(v);
 }
});
test("durable review, exact retry, cross-asset cross-kind replay and sticky quarantine",async()=>{
 const d=mkdtempSync(join(tmpdir(),"funds-journal-"));
 try{
  const a=await fixture(1),b=await fixture(2,snapshot(2,12,11)),c=await fixture(3);
  const r=persistFundsRecoveryReview({directory:d,...a});assert.equal(r.classification,"persisted_review_only");nonpay(r);
  assert.equal(readFundsRecoveryReview({directory:d,assetCommitment:a.pin.assetCommitment}).entryHash,r.entryHash);
  assert.equal(persistFundsRecoveryReview({directory:d,...a}).entryHash,r.entryHash);assert.equal(readdirSync(d).length,1);
  // B's transaction hash equals A's message hash.
  const conflict=persistFundsRecoveryReview({directory:d,...b});assert.equal(conflict.classification,"quarantined_conflict");nonpay(conflict);
  assert.equal(readFundsRecoveryReview({directory:d,assetCommitment:a.pin.assetCommitment}).classification,"quarantined_conflict");
  assert.equal(persistFundsRecoveryReview({directory:d,...a}).classification,"quarantined_conflict");assert.equal(readdirSync(d).length,2);
  assert.equal(persistFundsRecoveryReview({directory:d,...c}).classification,"persisted_review_only");assert.equal(readdirSync(d).length,3);
  mkdirSync(join(d,".lock"),{mode:0o700});assert.equal(readFundsRecoveryReview({directory:d,assetCommitment:c.pin.assetCommitment}).classification,"journal_blocked");
 }finally{rmSync(d,{recursive:true,force:true})}
});
test("corrupted or incomplete journal stays blocked, never repairs itself",async()=>{
 const d=mkdtempSync(join(tmpdir(),"funds-corruption-"));
 try{
  const f=await fixture(1);assert.equal(persistFundsRecoveryReview({directory:d,...f}).classification,"persisted_review_only");
  writeFileSync(join(d,"00000001.json"),"broken");
  assert.equal(readFundsRecoveryReview({directory:d,assetCommitment:f.pin.assetCommitment}).classification,"journal_blocked");
  assert.equal(persistFundsRecoveryReview({directory:d,...f}).classification,"journal_blocked");
  assert.ok(readdirSync(d).includes(".lock"));
 }finally{rmSync(d,{recursive:true,force:true})}
});
