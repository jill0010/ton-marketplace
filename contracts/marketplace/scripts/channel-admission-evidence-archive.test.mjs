import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync,writeFileSync,chmodSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {archiveAdmissionEvidence,verifyAdmissionArchive} from "./channel-admission-evidence-archive.mjs";
import {reviewAndJournalAdmission} from "./channel-admission-chain-journal.mjs";
const id={networkGlobalId:-3,reviewId:"12345678-1234-1234-1234-123456789abc",historicalEvidenceHash:"a".repeat(64),head:"(-1,8000000000000000,100):"+"A".repeat(64)+":"+"B".repeat(64)};
const files=Object.fromEntries(["buyer-shard","admission-shard","buyer-masterchain","admission-masterchain","old-account","new-account","current-masterchain","current-account-proof","current-account"].map((n,i)=>[n+".boc",Buffer.from([i+1])]));
test("complete byte archive is content-addressed, repeatable, private and tamper evident",()=>{
 const root=mkdtempSync(join(tmpdir(),"admission-archive-test-"));
 try{
  const args={directory:root,identity:id,files},r=archiveAdmissionEvidence(args);
  assert.equal(r.mayMarkPaid,false);assert.equal(archiveAdmissionEvidence(args).archiveHash,r.archiveHash);
  assert.throws(()=>archiveAdmissionEvidence({...args,files:{"old-account.boc":Buffer.from([1])}}));
  assert.throws(()=>verifyAdmissionArchive({directory:root,archiveHash:r.archiveHash,expected:{...id,networkGlobalId:-239}}));
  const p=join(root,r.archiveHash,"old-account.boc");writeFileSync(p,Buffer.from([99]));
  assert.throws(()=>verifyAdmissionArchive({directory:root,archiveHash:r.archiveHash,expected:id}),/content mismatch/);
  chmodSync(root,0o755);assert.throws(()=>archiveAdmissionEvidence(args),/Private/);
 }finally{rmSync(root,{recursive:true,force:true})}
});
test("missing previous archive is durably quarantined before network verification",async()=>{
 const calls=[];const r=await reviewAndJournalAdmission({attemptId:id.reviewId,reviewArgs:{archiveDirectory:"/missing-admission-archive"},rpc:async(name,args)=>{
  calls.push([name,args]);
  return {error:null,data:calls.length===1?{eventId:"1",status:"review_only",evidence:{...id,archiveHash:"b".repeat(64)}}:{status:"quarantined"}};
 }});
 assert.equal(calls.length,2);assert.equal(calls[1][1].p_reason,"archive");assert.equal(r.journalRecorded,true);assert.equal(r.mayMarkPaid,false);
});
