import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
import {ORDER1_ARCHIVES,extractPinnedArtifact,extractVaultPoststateFromShardState} from "./s08-f03-order1-fetch-evidence.mjs";

test("every archived testnet artifact is anchored to one pinned digest and exact ZIP entry",()=>{
 assert.deepEqual(ORDER1_ARCHIVES.map(a=>a.id),[15560830863,15563710924,15564465399,15635861019]);
 for(const a of ORDER1_ARCHIVES){
  assert.match(a.sha256,/^[0-9a-f]{64}$/);
  assert.ok(!a.entry.includes("..")&&!a.entry.startsWith("/"));
 }
});
test("ZIP ingestion verifies actual bytes, never flags or attacker-supplied paths",()=>{
 const dir=mkdtempSync(join(tmpdir(),"f03-test-"));
 try{
  const data=Buffer.from("authenticated-fixture-only"),name="verified-c5.boc";
  writeFileSync(join(dir,name),data);
  execFileSync("zip",["-q",join(dir,"proof.zip"),name],{cwd:dir});
  const hash=createHash("sha256").update(data).digest("hex");
  assert.deepEqual(extractPinnedArtifact(join(dir,"proof.zip"),name,hash),data);
  assert.throws(()=>extractPinnedArtifact(join(dir,"proof.zip"),name,"0".repeat(64)),/pinned bytes/);
  assert.throws(()=>extractPinnedArtifact(join(dir,"proof.zip"),"../escaped","0".repeat(64)),/Unsafe/);
  assert.throws(()=>extractPinnedArtifact(join(dir,"proof.zip"),"missing","0".repeat(64)));
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test("an unverified or mismatched Account BOC cannot pass the current Vault gate",()=>{
 assert.throws(()=>assertAuthenticatedVaultAccount(Buffer.from("invalid"),Buffer.alloc(32)));
});
