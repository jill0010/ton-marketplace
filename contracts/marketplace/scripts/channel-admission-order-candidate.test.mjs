import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {archiveAdmissionEvidence} from "./channel-admission-evidence-archive.mjs";
import {createIsolatedAdmissionOrder,simulateAdmissionDelivery} from "./channel-admission-order-candidate.mjs";
const attemptId="12345678-1234-1234-1234-123456789abc",candidateId="abcdefab-1234-1234-1234-123456789abc";
const id={networkGlobalId:-3,reviewId:attemptId,historicalEvidenceHash:"a".repeat(64),head:"(-1,8000000000000000,100):"+"A".repeat(64)+":"+"B".repeat(64)};
const blobs=Object.fromEntries(["buyer-shard","admission-shard","buyer-masterchain","admission-masterchain","old-account","new-account","current-masterchain","current-account-proof","current-account"].map((n,i)=>[n+".boc",Buffer.from([i+1])]));
const flags={fixtureOnly:true,networkGlobalId:-3,paymentConfirmed:false,realOrderCreated:false,mayMarkPaid:false,mayBroadcast:false,mayNotifyDelivery:false,refundAuthorized:false};
test("candidate requires exact verified archive and only calls the isolated RPC",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"candidate-test-"));
 try{
  const archived=archiveAdmissionEvidence({directory:dir,identity:id,files:blobs}),e={...id,archiveHash:archived.archiveHash,classification:"authenticated_historical_review_only",historicalPaymentAuthenticated:true,latestAdmissionStateVerified:true,reviewDepthSatisfied:true,independentLiveSignerEvidenceVerified:false};
  const d={eventId:"1",status:"review_only",evidence:e,paymentConfirmed:false,mayMarkPaid:false,mayBroadcast:false};
  const o={candidateId,attemptId,eventId:"2",chainEventId:"1",state:"awaiting_delivery_simulation",...flags},calls=[];
  const rpc=async(name,args)=>{calls.push([name,args]);return {data:name==="v4_offchain_read_chain_review"?d:o,error:null}};
  const r=await createIsolatedAdmissionOrder({attemptId,archiveDirectory:dir,rpc});
  assert.equal(r.candidateRecorded,true);assert.equal(r.realOrderCreated,false);assert.deepEqual(calls[1],["v4_offchain_create_order_candidate",{p_attempt:attemptId,p_chain_event:"1",p_archive:archived.archiveHash}]);
  calls.length=0;const bad=await createIsolatedAdmissionOrder({attemptId,archiveDirectory:join(dir,"missing"),rpc});
  assert.equal(bad.candidateRecorded,false);assert.equal(calls.length,1);
  const rejected=await createIsolatedAdmissionOrder({attemptId,archiveDirectory:dir,rpc:async n=>({data:n==="v4_offchain_read_chain_review"?d:{...o,realOrderCreated:true}})});
  assert.equal(rejected.candidateRecorded,false);
  calls.length=0;
  const denied=await simulateAdmissionDelivery({attemptId,candidateId,previousEventId:"2",requestId:attemptId,action:"delivered",observationHash:"a".repeat(64),archiveDirectory:dir,rpc});
  assert.equal(denied.candidateRecorded,false);assert.equal(calls.length,0);
  const sim=await simulateAdmissionDelivery({attemptId,candidateId,previousEventId:"2",requestId:attemptId,action:"simulate_recipient_owner",observationHash:"a".repeat(64),archiveDirectory:dir,rpc});
  assert.equal(sim.candidateRecorded,true);assert.equal(calls[2][0],"v4_offchain_advance_order_candidate");assert.equal(sim.mayNotifyDelivery,false);
 }finally{rmSync(dir,{recursive:true,force:true})}
});
