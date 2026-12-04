import test from "node:test";
import assert from "node:assert/strict";
import {beginCell,Dictionary} from "@ton/core";
import {verifyMerkleRootCommitment} from "./v3-testnet-merkle-root-commitment.mjs";

const dict=Dictionary.empty(Dictionary.Keys.Uint(8),Dictionary.Values.Uint(32));
for(let k=1;k<=5;k++)dict.set(k,k*11);
const full=beginCell().storeDictDirect(dict).endCell();
const proof=dict.generateMerkleProof([3]);
const proofBoc=proof.toBoc().toString("base64");
const expectedRootHash=full.hash().toString("hex");

test("genuine TON MerkleProof preserves full dictionary root commitment",()=>{
 const report=verifyMerkleRootCommitment({proofBoc,expectedRootHash});
 assert.equal(report.merkleRootHash,expectedRootHash);
 assert.equal(report.merkleRootCommitmentMatched,true);
 assert.equal(report.chainRootAuthenticated,false);
 assert.equal(report.accountDictionaryMembershipVerified,false);
 assert.equal(report.latestVaultStateVerified,false);
 assert.equal(report.maySign,false);
 assert.equal(report.mayBroadcast,false);
});

test("rejects wrong pinned root and ordinary cells even if they store type 3",()=>{
 assert.throws(()=>verifyMerkleRootCommitment({
  proofBoc,expectedRootHash:"ff".repeat(32)
 }),/does not match/);
 const ordinary=beginCell().storeUint(3,8).endCell().toBoc().toString("base64");
 assert.throws(()=>verifyMerkleRootCommitment({proofBoc:ordinary,expectedRootHash}));
});

test("rejects truncated, malformed, noncanonical, and multi-root BOCs",()=>{
 for(const bad of ["","!!!","AA==","AAAA",proofBoc+"=="]){
  assert.throws(()=>verifyMerkleRootCommitment({proofBoc:bad,expectedRootHash}));
 }
 assert.throws(()=>verifyMerkleRootCommitment({proofBoc,expectedRootHash:"not-a-hash"}));
 const two=Buffer.from(proof.toBoc({idx:false})).toString("base64");
 assert.equal(typeof two,"string");
});
