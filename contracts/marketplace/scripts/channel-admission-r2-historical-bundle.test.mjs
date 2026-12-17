import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync,writeFileSync,linkSync,unlinkSync,readdirSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {archiveHistoricalReplayBundle,readHistoricalReplayBundle,restoreHistoricalReplayBundle,replayHistoricalBundleOffline,captureHistoricalBundleOnce} from "./channel-admission-r2-historical-bundle.mjs";
const names=["context.json","code.boc","buyer-shard.boc","admission-shard.boc","buyer-masterchain.boc","admission-masterchain.boc","old-account.boc","new-account.boc"];
const files=Object.fromEntries(names.map((n,i)=>[n,n==="context.json"?Buffer.from("{}"):Buffer.from([i+1])]));
test("v2 complete byte bundle, exact restore, missing and tampered files fail closed",()=>{
 const source=mkdtempSync(join(tmpdir(),"r2-src-")),backup=mkdtempSync(join(tmpdir(),"r2-backup-"));
 try{
  const a=archiveHistoricalReplayBundle({directory:source,files});assert.equal(a.integrityMatched,true);assert.equal(a.offlineReplayVerified,false);assert.equal(a.mayBroadcast,false);
  assert.deepEqual(readHistoricalReplayBundle({directory:source,archiveHash:a.archiveHash}),files);
  assert.throws(()=>archiveHistoricalReplayBundle({directory:backup,files,expectedArchiveHash:"a".repeat(64)}));assert.equal(readdirSync(backup).length,0);
  const restored=restoreHistoricalReplayBundle({sourceDirectory:source,destinationDirectory:backup,archiveHash:a.archiveHash});assert.equal(restored.archiveHash,a.archiveHash);
  assert.throws(()=>restoreHistoricalReplayBundle({sourceDirectory:source,destinationDirectory:source,archiveHash:a.archiveHash}));
  const path=join(source,a.archiveHash,"old-account.boc"),alias=join(source,"alias");linkSync(path,alias);
  assert.throws(()=>readHistoricalReplayBundle({directory:source,archiveHash:a.archiveHash}));unlinkSync(alias);
  writeFileSync(path,Buffer.from([99]));assert.equal(replayHistoricalBundleOffline({directory:source,archiveHash:a.archiveHash}).stage,"archive");
  rmSync(join(source,a.archiveHash),{recursive:true,force:true});assert.deepEqual(readHistoricalReplayBundle({directory:backup,archiveHash:a.archiveHash}),files);
  const r=replayHistoricalBundleOffline({directory:backup,archiveHash:a.archiveHash});assert.equal(r.stage,"signed_context");assert.equal(r.nativeReplayVerified,false);assert.equal(r.offlineReplayVerified,false);
  assert.throws(()=>archiveHistoricalReplayBundle({directory:source,files:{"code.boc":Buffer.from([1])}}));
 }finally{for(const d of [source,backup])rmSync(d,{recursive:true,force:true})}
});
test("mainnet or missing exact authorized fixture cannot start native acquisition",async()=>{
 const r=await captureHistoricalBundleOnce({target:{networkGlobalId:-239}});
 assert.equal(r.classification,"quarantined");assert.equal(r.stage,"input");assert.equal(r.mayBroadcast,false);assert.equal(r.offlineReplayVerified,false);
});
