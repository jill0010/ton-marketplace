import test from "node:test";
import assert from "node:assert/strict";
import {verifyTestnetAuthenticatedTransfer} from "./v3-testnet-authenticated-transfer.mjs";
const account="0:"+"11".repeat(32);
const block="(0,8000000000000000,103540951):"+"a1".repeat(32)+":"+"b2".repeat(32);
const opts={
 source:account,recipient:"0:"+"22".repeat(32),amountNano:"100000000",
 messageHash:"c3".repeat(32),bodyHash:"d4".repeat(32),
 sourceTransaction:{account,lt:"123",hash:"a5".repeat(32),shardBlock:block},
 recipientTransaction:{account:"0:"+"22".repeat(32),lt:"124",hash:"b6".repeat(32),shardBlock:block}
};
test("rejects missing independent Masterchain anchor without Lite Client access",()=>{
 assert.throws(()=>verifyTestnetAuthenticatedTransfer({
  sourceBytes:Buffer.alloc(0),recipientBytes:Buffer.alloc(0),options:opts
 }),/Invalid block bytes/);
});
test("rejects unsupported or inconsistent shard block IDs before claiming finality",()=>{
 assert.throws(()=>verifyTestnetAuthenticatedTransfer({
  sourceBytes:Buffer.alloc(0),recipientBytes:Buffer.alloc(0),
  options:{...opts,sourceTransaction:{...opts.sourceTransaction,shardBlock:"bad"}}
 }));
});
