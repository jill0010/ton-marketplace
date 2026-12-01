import test from "node:test";
import assert from "node:assert/strict";
import {assertCompleteProof} from "./v3-testnet-masterchain-proof.mjs";

const target="(-1,8000000000000000,98360221):"+"90".repeat(32)+":"+"ca".repeat(32);
const ok="valid complete proof chain: last block is "+target;
test("accepts only the one exact fully verified Masterchain target, never transaction inclusion",()=>{
 assert.doesNotThrow(()=>assertCompleteProof(ok,target));
 assert.doesNotThrow(()=>assertCompleteProof("\u001b[32m"+ok+"\u001b[0m",target));
});
test("rejects missing, incorrect, ambiguous or invalid Masterchain proofs",()=>{
 for(const log of [
  "valid incomplete proof chain: last block is "+target,
  "valid complete proof chain: last block is "+target.replace("98360221","98360222"),
  ok+"\n"+ok,
  ok+"\nblock proof chain is invalid",
  ok+"\nfailed query: timeout",
  ok+"\nfatal error executing",
  ok+"\ncannot deserialize liteServer.partialBlockProof",
  ok.replace("valid complete","valid incomplete")
 ]) assert.throws(()=>assertCompleteProof(log,target));
});
