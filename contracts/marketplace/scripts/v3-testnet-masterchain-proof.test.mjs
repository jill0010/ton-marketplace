import test from "node:test";
import assert from "node:assert/strict";
import {assertCompleteProof,isRetryableLiteServerProofFailure,selectTestnetProofSource} from "./v3-testnet-masterchain-proof.mjs";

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

test("actual 602 history-pruned Lite Client failure retries despite fatal CLI footer",()=>{
 const e=new Error("Command failed");
 e.status=1;
 e.stdout=[
  "[ 1][lite-client.cpp:140] liteserver error: [Error : 602 : cannot load state: state already gc'd]",
  "[ 1][lite-client.cpp:3614] cannot obtain block proof",
  "[ 1][lite-client.cpp:152] fatal error executing command-line queries, skipping the rest"
 ].join("\n");
 assert.equal(isRetryableLiteServerProofFailure(e),true);
});
test("network unavailability can retry but cryptographic rejection cannot",()=>{
 for(const x of ["ETIMEDOUT","connection refused","Error : 602 : state already gc'd"]){
  assert.equal(isRetryableLiteServerProofFailure({stderr:x}),true,x);
 }
 for(const x of ["fatal error executing command-line queries",
  "invalid proof", "cannot deserialize liteServer.partialBlockProof",
  "Error : 602 : state already gc'd\ninvalid proof",
  "Error : 602 : state already gc'd\nroot hash mismatch",
  "Exact complete proof required"]){
  assert.equal(isRetryableLiteServerProofFailure({stderr:x}),false,x);
 }
});

test("explicit process deadline is retryable but never overrides a cryptographic rejection",()=>{
 assert.equal(isRetryableLiteServerProofFailure({code:"ETIMEDOUT"}),true);
 assert.equal(isRetryableLiteServerProofFailure({code:"ETIMEDOUT",stderr:"invalid proof"}),false);
 assert.equal(isRetryableLiteServerProofFailure({code:"ENOBUFS"}),false);
});

test("advance only from the nearest strictly earlier locally authenticated anchor",()=>{
 const checkpoint="(-1,8000000000000000,58834988):"+"aa".repeat(32)+":"+"bb".repeat(32);
 const row=n=>({seqno:n,masterchainBlock:"(-1,8000000000000000,"+n+"):"+"ab".repeat(32)+":"+"cd".repeat(32)});
 const prior=row(102772769),newer=row(102772800),equal=row(102772801),future=row(102772802);
 assert.equal(selectTestnetProofSource(checkpoint,102772801,[future,equal,prior,newer]),newer.masterchainBlock);
 assert.equal(selectTestnetProofSource(checkpoint,102772769,[future,equal,prior]),checkpoint);
 assert.equal(selectTestnetProofSource(checkpoint,102772801,[]),checkpoint);
});
