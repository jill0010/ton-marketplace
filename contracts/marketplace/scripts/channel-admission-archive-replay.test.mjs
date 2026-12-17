import test from "node:test";
import assert from "node:assert/strict";
import {beginCell} from "@ton/core";
import {createHash} from "node:crypto";
import {mkdtempSync,rmSync,writeFileSync,linkSync,unlinkSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {archiveAdmissionEvidence,verifyAdmissionArchive,restoreAdmissionArchive} from "./channel-admission-evidence-archive.mjs";
import {verifyReplayBlockBytes,replayAdmissionArchive} from "./channel-admission-archive-replay.mjs";
const id={networkGlobalId:-3,reviewId:"12345678-1234-1234-1234-123456789abc",historicalEvidenceHash:"a".repeat(64),head:"(-1,8000000000000000,100):"+"A".repeat(64)+":"+"B".repeat(64)};
const blobs=Object.fromEntries(["buyer-shard","admission-shard","buyer-masterchain","admission-masterchain","old-account","new-account","current-masterchain","current-account-proof","current-account"].map((n,i)=>[n+".boc",Buffer.from([i+1])]));
test("copy, loss, restore and corruption detection; no claim of external WORM",()=>{
 const root=mkdtempSync(join(tmpdir(),"replay-source-")),backup=mkdtempSync(join(tmpdir(),"replay-backup-")),restored=mkdtempSync(join(tmpdir(),"replay-restore-"));
 try{
  const a=archiveAdmissionEvidence({directory:root,identity:id,files:blobs});
  const args={sourceDirectory:root,destinationDirectory:backup,archiveHash:a.archiveHash,expected:id};
  assert.equal(restoreAdmissionArchive(args).externalImmutableBackupVerified,false);
  assert.throws(()=>restoreAdmissionArchive({...args,destinationDirectory:root}));
  rmSync(join(root,a.archiveHash),{recursive:true,force:true});
  const r=restoreAdmissionArchive({...args,sourceDirectory:backup,destinationDirectory:restored});
  assert.equal(r.archiveHash,a.archiveHash);assert.equal(r.mayMarkPaid,false);
  const path=join(backup,a.archiveHash,"old-account.boc"),alias=join(backup,"alias");
  linkSync(path,alias);assert.throws(()=>restoreAdmissionArchive({...args,sourceDirectory:backup,destinationDirectory:root}),/Unsafe archive file/);unlinkSync(alias);
  writeFileSync(path,Buffer.from([99]));assert.throws(()=>restoreAdmissionArchive({...args,sourceDirectory:backup,destinationDirectory:root}),/content mismatch/);
  assert.equal(verifyAdmissionArchive({directory:restored,archiveHash:a.archiveHash,expected:id}).integrityMatched,true);
 }finally{for(const d of [root,backup,restored])rmSync(d,{recursive:true,force:true})}
});
test("exact root/file hash and network checks precede native proof",()=>{
 const c=beginCell().storeUint(42,8).endCell(),bytes=c.toBoc(),h=createHash("sha256").update(bytes).digest("hex");
 const bid="(-1,8000000000000000,100):"+c.hash().toString("hex").toUpperCase()+":"+h.toUpperCase();
 assert.equal(verifyReplayBlockBytes(bytes,bid,-1).seqno,100);
 assert.throws(()=>verifyReplayBlockBytes(bytes,bid,0));
 assert.throws(()=>verifyReplayBlockBytes(bytes,bid.slice(0,-64)+"A".repeat(64),-1),/hash mismatch/);
 const root=mkdtempSync(join(tmpdir(),"replay-negative-"));
 try{
  const a=archiveAdmissionEvidence({directory:root,identity:id,files:blobs}),expected={...id,archiveHash:a.archiveHash,classification:"authenticated_historical_review_only",paymentConfirmed:false,mayMarkPaid:false,mayBroadcast:false,independentLiveSignerEvidenceVerified:false};
  const r=replayAdmissionArchive({archiveDirectory:root,expected,request:{networkGlobalId:-3,reviewId:id.reviewId},local:{binary:"/missing",config:"/missing"}});
  assert.equal(r.classification,"quarantined");assert.equal(r.stage,"block_binding");assert.equal(r.nativeReplayVerified,false);assert.equal(r.mayMarkPaid,false);
 }finally{rmSync(root,{recursive:true,force:true})}
});
