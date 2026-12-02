import test from "node:test";
import assert from "node:assert/strict";
import {beginCell} from "@ton/core";
import {verifyExactPrestateBoc} from "./v3-testnet-exact-prestate-boc.mjs";
test("missing or malformed historical account proof fails closed",()=>{
 for(const candidate of [null,Buffer.alloc(0),Buffer.from("not-boc")])
  assert.throws(()=>verifyExactPrestateBoc(Buffer.alloc(0),{},candidate));
});
test("a candidate account root cannot be accepted from its declared SHA or a JSON flag",()=>{
 const candidate=beginCell().storeUint(0x72656675,32).endCell().toBoc();
 assert.throws(()=>verifyExactPrestateBoc(Buffer.alloc(0),{
  account:"0:"+"11".repeat(32),lt:"1",hash:"aa".repeat(32),shardBlock:"(0,8000000000000000,1):"+"bb".repeat(32)+":"+"cc".repeat(32)
 },candidate),/Invalid block bytes|Block file hash mismatch/);
});

test("account BOC can never be authenticated by a supplied matching hash alone",()=>{
 const candidate=beginCell().storeUint(0x72656675,32).endCell().toBoc();
 assert.throws(()=>verifyExactPrestateBoc(Buffer.alloc(0),{
  account:"0:"+"11".repeat(32),lt:"1",hash:"aa".repeat(32),
  shardBlock:"(0,8000000000000000,1):"+"bb".repeat(32)+":"+"cc".repeat(32),
  accountMerkleInOldShardStateVerified:true,
  exactPreTransactionAccountStateBocVerified:true
 },candidate),/Invalid block bytes|Block file hash mismatch/);
});
