import test from "node:test";
import assert from "node:assert/strict";
import {inspectTestnetVaultEvidenceFile} from "./v3-testnet-live-shard-review.mjs";
const valid={
 binary:"/opt/pinned/ton-lite-client",config:"/etc/ton/testnet.json",
 masterchainSeqno:58834989,masterchainRootHash:"aa".repeat(32),
 masterchainFileHash:"bb".repeat(32),
 shardBlock:"(0,8000000000000000,101):"+"cc".repeat(32)+":"+"dd".repeat(32),
 account:"0:"+"22".repeat(32),expectedAccountHash:"ee".repeat(32),
 expectedCodeHash:"ff".repeat(32),
 expectedLastTransactionHash:"11".repeat(32),
 expectedLastTransactionLt:"42",blockProofBoc:"Zm9v",
 shardStateProofBoc:"YmFy"
};
const file=body=>()=>Buffer.from(JSON.stringify(body));
const authenticated=e=>({
 networkGlobalId:-3,
 account:e.account,masterchainBlock:"(-1,8000000000000000,58834989):"+
 "aa".repeat(32)+":"+"bb".repeat(32),
 shardBlock:e.shardBlock,accountHash:e.expectedAccountHash,
 authenticatedShardBlockIdentity:true,
 locallyVerifiedMasterchainToShardDescriptor:true,
 locallyVerifiedBlockToVaultAccountPath:true,
 observedMasterchainHeadAuthenticated:true,
 proofBoundToObservedMasterchainHead:true,
 maySign:false,mayBroadcast:false
});
test("returns non-authoritative review result from exact locally verified proof",()=>{
 let called=0;
 const result=inspectTestnetVaultEvidenceFile("/tmp/vault-review.json",{
  read:file({...valid,maySign:true,mayBroadcast:true,latestVaultStateVerified:true}),
  verify:e=>{called++;assert.equal(Object.hasOwn(e,"maySign"),false);
   assert.equal(Object.hasOwn(e,"latestVaultStateVerified"),false);
   return authenticated(e);}
 });
 assert.equal(called,1);
 assert.equal(result.locallyVerifiedBlockToVaultAccountPath,true);
 assert.equal(result.proofBoundToObservedMasterchainHead,true);
 assert.equal(result.currentVaultStateVerified,false);
 assert.equal(result.maySign,false);
 assert.equal(result.mayBroadcast,false);
});
test("rejects incomplete, malformed, oversized, and relative evidence paths",()=>{
 assert.throws(()=>inspectTestnetVaultEvidenceFile("relative",{
  read:file(valid),verify:authenticated
 }));
 assert.throws(()=>inspectTestnetVaultEvidenceFile("/tmp/vault.json",{
  read:file({...valid,account:undefined}),verify:authenticated
 }),/Missing evidence field/);
 assert.throws(()=>inspectTestnetVaultEvidenceFile("/tmp/vault.json",{
  read:()=>Buffer.alloc(24*1024*1024+1),verify:authenticated
 }),/bounded/);
 assert.throws(()=>inspectTestnetVaultEvidenceFile("/tmp/vault.json",{
  read:()=>Buffer.from("not json"),verify:authenticated
 }));
});
test("refuses forged verifier booleans and mismatched Vault identity",()=>{
 const reject=report=>assert.throws(()=>inspectTestnetVaultEvidenceFile(
  "/tmp/vault.json",{read:file(valid),verify:()=>report}));
 const ok=authenticated(valid);
 reject({...ok,maySign:true});
 reject({...ok,mayBroadcast:true});
 reject({...ok,account:"0:"+"33".repeat(32)});
 reject({...ok,locallyVerifiedBlockToVaultAccountPath:false});
 reject({...ok,authenticatedShardBlockIdentity:false});
 reject({...ok,observedMasterchainHeadAuthenticated:false});
 reject({...ok,proofBoundToObservedMasterchainHead:false});
 reject({...ok,networkGlobalId:-239});
});
