import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,writeFileSync,rmSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {
 MAINNET_CHECKPOINT,inspectPinnedMainnetLiteConfig,
 verifyMainnetMasterchainAnchor,verifyMainnetAnchoredTransaction
} from "./v3-mainnet-masterchain-proof.mjs";

function config(){
 return {validator:{
  init_block:{workchain:-1,seqno:MAINNET_CHECKPOINT.seqno,
   root_hash:MAINNET_CHECKPOINT.root_hash,
   file_hash:MAINNET_CHECKPOINT.file_hash},
  zero_state:{workchain:-1,seqno:0,
   root_hash:MAINNET_CHECKPOINT.zero_state_root_hash,
   file_hash:MAINNET_CHECKPOINT.zero_state_file_hash}
 },liteservers:[{ip:1,port:1}]};
}
const inspect=source=>inspectPinnedMainnetLiteConfig(Buffer.from(JSON.stringify(source)));
test("S09 official TON Mainnet checkpoint is exact and never trusts a relay-provided checkpoint",()=>{
 const expected=inspect(config());
 assert.equal(expected.networkGlobalId,-239);
 assert.equal(expected.checkpointSeqno,46894135);
 assert.match(expected.checkpointBlock,/^\(-1,8000000000000000,46894135\):[A-F0-9]{64}:[A-F0-9]{64}$/);
 assert.equal(expected.verified,false);
 assert.equal(expected.maySign,false);
 assert.equal(expected.mayBroadcast,false);
 for(const modify of [
  c=>c.validator.init_block.seqno++,
  c=>c.validator.init_block.root_hash="A".repeat(44),
  c=>c.validator.init_block.file_hash="B".repeat(44),
  c=>c.validator.zero_state.root_hash="C".repeat(44),
  c=>c.validator.zero_state.file_hash="D".repeat(44),
  c=>c.validator.init_block.workchain=0
 ]){
  const c=config();modify(c);
  assert.throws(()=>inspect(c),/differs from pinned/);
 }
 assert.throws(()=>inspectPinnedMainnetLiteConfig(Buffer.from(JSON.stringify(config())),1),
  /Lite Server index unavailable/);
 assert.throws(()=>inspect({...config(),liteservers:[]}),/Lite Server index unavailable/);
});
test("S09 mainnet proof reader rejects fake/unpinned Lite Client before evidence is accepted",()=>{
 const dir=mkdtempSync(join(tmpdir(),"mainnet-mc-pin-"));
 try{
  const binary=join(dir,"lite-client"),file=join(dir,"mainnet-global.json");
  writeFileSync(binary,"NOT AN OFFICIAL LITE CLIENT",{mode:0o700});
  writeFileSync(file,JSON.stringify(config()),{mode:0o600});
  assert.throws(()=>verifyMainnetMasterchainAnchor({
   binary,config:file,masterchainBlock:"invalid",
   masterchainBytes:Buffer.from("fake")
  }),/Untrusted Mainnet Lite Client executable/);
  assert.throws(()=>verifyMainnetMasterchainAnchor({
   binary:"./lite-client",config:file
  }),/Pinned Linux x64 Mainnet Lite Client paths required/);
  assert.throws(()=>verifyMainnetAnchoredTransaction({
   binary,config:file,masterchainBlock:"invalid",account:"0:"+"11".repeat(32),
   transactionLt:"2",transactionHash:"33".repeat(32),
   shardBlock:"invalid",shardBytes:Buffer.from("fake")
  }),/Untrusted Mainnet Lite Client executable/);
  assert.throws(()=>verifyMainnetAnchoredTransaction({
   binary,config:file,masterchainBlock:"invalid",account:"-1:"+"11".repeat(32),
   transactionLt:"2",transactionHash:"33".repeat(32),
   shardBlock:"invalid",shardBytes:Buffer.from("fake")
  }),/Exact pinned Mainnet transaction BOC identity required/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
