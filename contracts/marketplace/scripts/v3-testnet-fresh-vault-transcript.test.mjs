import test from "node:test";
import assert from "node:assert/strict";
import {inspectFreshTestnetVaultTranscript,fetchFreshTestnetVaultTranscript}
 from "./v3-testnet-fresh-vault-transcript.mjs";

const account="0:"+"22".repeat(32);
const mc="(-1,8000000000000000,58834999):"+"AA".repeat(32)+":"+"BB".repeat(32);
const shard="(0,8000000000000000,888):"+"CC".repeat(32)+":"+"DD".repeat(32);
const head={networkGlobalId:-3,observedMasterchainHeadAuthenticated:true,
 seqno:58834999,masterchainBlock:mc,maySign:false,mayBroadcast:false};
const hash="ab".repeat(32),lt="113481270000025";
const transcript="got account state for "+account+"\naccount state is (account\nwith respect to blocks "+mc+" and "+shard+"\nlast transaction lt = "+lt+" hash = "+hash.toUpperCase()+"\n";

test("fresh Vault transcript binds exact account and certified head but never grants signing",()=>{
 const r=inspectFreshTestnetVaultTranscript({account,head,shardBlock:shard,transcript});
 assert.equal(r.accountTranscriptBoundToHead,true);
 assert.equal(r.lastTransactionHash,hash);
 assert.equal(r.lastTransactionLt,lt);
 assert.equal(r.currentShardMerkleMembershipVerified,false);
 assert.equal(r.latestVaultStateVerified,false);
 assert.equal(r.subsequentTransactionsExcluded,false);
 assert.equal(r.maySign,false);
 assert.equal(r.mayBroadcast,false);
});
test("rejects spoofed account, unanchored head, stale/wrong shard or ambiguous transcript",()=>{
 const inspect=x=>inspectFreshTestnetVaultTranscript({account,head,shardBlock:shard,transcript,...x});
 assert.throws(()=>inspect({account:"0:"+"11".repeat(32)}));
 assert.throws(()=>inspect({head:{...head,observedMasterchainHeadAuthenticated:false}}));
 assert.throws(()=>inspect({head:{...head,maySign:true}}));
 assert.throws(()=>inspect({shardBlock:"(0,8000000000000000,999):"+"CC".repeat(32)+":"+"DD".repeat(32)}));
 assert.throws(()=>inspect({transcript:transcript+transcript}));
 assert.throws(()=>inspect({transcript:"failed query: "+transcript}));
 assert.throws(()=>inspect({expectedLastTransactionHash:"cd".repeat(32)}));
 assert.throws(()=>inspect({expectedLastTransactionLt:"999"}));
 assert.throws(()=>inspect({transcript:transcript.replace("account state is (account","account state is empty")}));
 assert.throws(()=>inspect({transcript:transcript.replace("last transaction lt = "+lt+" hash = "+hash.toUpperCase(),"")}));
 assert.throws(()=>inspect({transcript:transcript+"last transaction lt = "+lt+" hash = "+hash.toUpperCase()+"\\n"}));
});
test("live fetch refuses unpinned Lite Client executables before any command",()=>{
 assert.throws(()=>fetchFreshTestnetVaultTranscript({
  binary:"/definitely/missing/lite-client",config:"/etc/ton-testnet.json",
  account,getAccount:()=>{throw Error("must not run")}
 }),/ENOENT|Untrusted/);
 assert.throws(()=>fetchFreshTestnetVaultTranscript({
  binary:"relative",config:"relative",account
 }),/Pinned Linux/);
});
