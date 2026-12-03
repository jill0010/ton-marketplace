import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
import {ORDER1_ARCHIVES,extractPinnedArtifact,extractVaultPoststateFromShardState,requestPinnedArtifact,readVendoredOrder1Artifact} from "./s08-f03-order1-fetch-evidence.mjs";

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
 assert.throws(()=>extractVaultPoststateFromShardState({shardStateBytes:Buffer.from("invalid"),shardBlockBytes:Buffer.from("invalid"),expectedHash:Buffer.alloc(32)}));
});

test("published TESTNET evidence is byte-verified, not trusted by location",()=>{
 const dir=mkdtempSync(join(tmpdir(),"f03-vendor-"));
 try{
  const data=Buffer.from("fixture is not historical evidence");
  const item={file:"proof.boc",sha256:createHash("sha256").update(data).digest("hex")};
  assert.equal(readVendoredOrder1Artifact(item,{root:dir}),null);
  writeFileSync(join(dir,item.file),data);
  assert.deepEqual(readVendoredOrder1Artifact(item,{root:dir}),data);
  assert.throws(()=>readVendoredOrder1Artifact({...item,sha256:"0".repeat(64)},{root:dir}),/SHA-256 mismatch/);
  assert.throws(()=>readVendoredOrder1Artifact({...item,file:"..\\/escape"},{root:dir}),/Invalid pinned/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test("expired GitHub bearer token retries archive once anonymously, without broadening other errors",async()=>{
 const urls=[],calls=[];
 const fetchImpl=async (url,options)=>{
  urls.push(url);
  calls.push(options.headers.Authorization??null);
  return {status:calls.length===1?401:200,ok:calls.length!==1};
 };
 const url="https://api.github.com/repos/jill0010/ton-marketplace/actions/artifacts/15560830863/zip";
 const res=await requestPinnedArtifact(url,"x".repeat(40),fetchImpl);
 assert.equal(res.status,200);
 assert.deepEqual(calls,["Bearer "+"x".repeat(40),null]);
 assert.deepEqual(urls,[url,url]);
});
test("authenticated artifact 403 does not trigger an anonymous retry",async()=>{
 let calls=0;
 const res=await requestPinnedArtifact("https://api.github.com/test","x".repeat(40),async()=>{
  calls++;return {status:403,ok:false};
 });
 assert.equal(res.status,403);
 assert.equal(calls,1);
});
