import test from "node:test";
import assert from "node:assert/strict";
import {verifyLocallyAnchoredTestnetVaultShard}
 from "./v3-testnet-authenticated-shard-vault.mjs";

const account="0:"+"22".repeat(32);
const masterchainSeqno=58834989;
const masterchainRootHash="aa".repeat(32);
const masterchainFileHash="bb".repeat(32);
const shardBlock="(0,8000000000000000,101):"+
 "cc".repeat(32)+":"+"dd".repeat(32);
const args={
 binary:"/nonexistent/ton-testnet-lite-client",
 config:"/nonexistent/testnet-global-config.json",
 masterchainSeqno,masterchainRootHash,masterchainFileHash,
 shardBlock,account,
 expectedAccountHash:"ee".repeat(32),
 expectedCodeHash:"ff".repeat(32),
 expectedLastTransactionHash:"11".repeat(32),
 expectedLastTransactionLt:"42",
 blockProofBoc:"AA==",shardStateProofBoc:"AA=="
};
test("rejects incomplete and forged proof pins before any external proof client runs",()=>{
 for(const [key,value] of [
  ["account","-1:"+"22".repeat(32)],
  ["account","0:"+"22".repeat(31)],
  ["masterchainSeqno",0],
  ["masterchainSeqno",4294967296],
  ["masterchainRootHash","ff"],
  ["masterchainFileHash","00"],
  ["expectedAccountHash","0"],
  ["expectedCodeHash",false],
  ["expectedLastTransactionHash","bad"],
  ["expectedLastTransactionLt","0"],
  ["expectedLastTransactionLt","18446744073709551616"],
  ["shardBlock","(0,8000000000000000,0):"+"cc".repeat(32)+":"+"dd".repeat(32)]
 ]){
  assert.throws(()=>verifyLocallyAnchoredTestnetVaultShard({...args,[key]:value}),
   undefined,"Must reject invalid "+key);
 }
});
test("never accepts relay-supplied authentication booleans instead of a local client",()=>{
 assert.throws(()=>verifyLocallyAnchoredTestnetVaultShard({
  ...args,masterchainProofVerified:true,shardDescriptorChecked:true,
  authenticatedShardBlockStateRoot:true,maySign:true,
  latestVaultStateVerified:true
 }),/ENOENT|no such file|Linux x64|Untrusted/i);
});
test("rejects missing locally pinned client/config with otherwise well-formed shard identity",()=>{
 assert.throws(()=>verifyLocallyAnchoredTestnetVaultShard(args));
});
