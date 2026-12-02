import test from "node:test";
import assert from "node:assert/strict";
import {Address,beginCell,Dictionary} from "@ton/core";
import {verifyMerkleDictionaryAccountKey}
 from "./v3-testnet-merkle-account-key.mjs";

const account="0:"+"22".repeat(32);
const other="0:"+"33".repeat(32);
const aKey=BigInt("0x"+Address.parseRaw(account).hash.toString("hex"));
const bKey=BigInt("0x"+Address.parseRaw(other).hash.toString("hex"));
const d=Dictionary.empty(Dictionary.Keys.BigUint(256),Dictionary.Values.Cell());
const value=beginCell().storeUint(0xcafe,16).endCell();
const another=beginCell().storeUint(0xbeef,16).endCell();
d.set(aKey,value);d.set(bKey,another);
const rootHash=beginCell().storeDictDirect(d).endCell().hash().toString("hex");
const proofBoc=d.generateMerkleProof([aKey]).toBoc().toString("base64");
const params={proofBoc,expectedRootHash:rootHash,account,
 expectedValueHash:value.hash().toString("hex")};

test("actual account key and value match the Merkle dictionary proof",()=>{
 const result=verifyMerkleDictionaryAccountKey(params);
 assert.equal(result.requestedAccountKeyMatched,true);
 assert.equal(result.requestedAccountValueMatched,true);
 assert.equal(result.merkleRootHash,rootHash);
 assert.equal(result.trustedShardRootAuthenticated,false);
 assert.equal(result.currentShardMerkleMembershipVerified,false);
 assert.equal(result.maySign,false);
 assert.equal(result.mayBroadcast,false);
});
test("rejects altered account, value, root and non-account key length",()=>{
 const reject=overrides=>assert.throws(()=>verifyMerkleDictionaryAccountKey({...params,...overrides}));
 reject({account:"0:"+"44".repeat(32)});
 reject({expectedValueHash:another.hash().toString("hex")});
 reject({expectedRootHash:"ff".repeat(32)});
 reject({account:other});
 reject({keyBits:32});
 reject({account:"-1:"+"22".repeat(32)});
});
test("rejects missing key even if proof hashes to a real dictionary root",()=>{
 const missing=Dictionary.empty(Dictionary.Keys.BigUint(256),Dictionary.Values.Cell());
 missing.set(bKey,another);
 const absentProof=missing.generateMerkleProof([bKey]).toBoc().toString("base64");
 const absentRoot=beginCell().storeDictDirect(missing).endCell().hash().toString("hex");
 assert.throws(()=>verifyMerkleDictionaryAccountKey({...params,
  proofBoc:absentProof,expectedRootHash:absentRoot
 }));
});
