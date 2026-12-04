import test from "node:test";
import assert from "node:assert/strict";
import {Address,beginCell,Dictionary,storeAccount,storeDepthBalanceInfo} from "@ton/core";
import {verifyMerkleDictionaryAccountKey,verifyShardAccountMerkleEntry}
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

test("authentic ShardAccount TL-B leaf binds Vault Account cell and last transaction",()=>{
 const addr=Address.parseRaw(account);
 const liveAccount={
  addr,
  storageStats:{used:{cells:0n,bits:0n},storageExtra:null,lastPaid:0,duePayment:null},
  storage:{lastTransLt:42n,balance:{coins:200000000n},
   state:{type:"active",state:{code:beginCell().storeUint(0xcafe,16).endCell(),
    data:beginCell().storeUint(0xfade,16).endCell()}}}
 };
 const txHash="bb".repeat(32),txLt="42";
 const shardValue={
  serialize(v,builder){
   builder.store(storeDepthBalanceInfo({splitDepth:0,balance:{coins:200000000n}}));
   builder.storeRef(beginCell().storeBit(true).store(storeAccount(v.account)).endCell());
   builder.storeUint(v.lastHash,256);
   builder.storeUint(v.lastLt,64);
  },
  parse(){throw Error("test codec should not parse");}
 };
 const entries=Dictionary.empty(Dictionary.Keys.BigUint(256),shardValue);
 entries.set(aKey,{account:liveAccount,lastHash:BigInt("0x"+txHash),lastLt:42n});
 const dictHash=beginCell().storeDictDirect(entries).endCell().hash().toString("hex");
 const shardProof=entries.generateMerkleProof([aKey]).toBoc().toString("base64");
 const accountHash=beginCell().store(storeAccount(liveAccount)).endCell().hash().toString("hex");
 const valid={proofBoc:shardProof,expectedDictionaryRootHash:dictHash,
  account,expectedAccountHash:accountHash,
  expectedLastTransactionHash:txHash,expectedLastTransactionLt:txLt};
 const report=verifyShardAccountMerkleEntry(valid);
 assert.equal(report.shardAccountLeafMatched,true);
 assert.equal(report.accountHash,accountHash);
 assert.equal(report.lastTransactionLt,"42");
 assert.equal(report.chainRootAuthenticated,false);
 assert.equal(report.shardStateToDictionaryPathVerified,false);
 assert.equal(report.maySign,false);
 assert.equal(report.mayBroadcast,false);
 const rejects=overrides=>assert.throws(()=>verifyShardAccountMerkleEntry({...valid,...overrides}));
 rejects({expectedDictionaryRootHash:"ff".repeat(32)});
 rejects({expectedAccountHash:"ee".repeat(32)});
 rejects({expectedLastTransactionHash:"00".repeat(32)});
 rejects({expectedLastTransactionLt:"43"});
 rejects({account:other});
 rejects({account:"-1:"+"22".repeat(32)});
});

test("ShardAccount proof rejects missing Account and malformed value encoding",()=>{
 const codec={
  serialize(v,builder){
   builder.store(storeDepthBalanceInfo({splitDepth:0,balance:{coins:0n}}));
   builder.storeRef(beginCell().storeBit(false).endCell());
   builder.storeUint(1n,256);builder.storeUint(7n,64);
  },
  parse(){throw Error("read-only");}
 };
 const entries=Dictionary.empty(Dictionary.Keys.BigUint(256),codec);
 entries.set(aKey,{});
 const proofBoc=entries.generateMerkleProof([aKey]).toBoc().toString("base64");
 const expectedDictionaryRootHash=beginCell().storeDictDirect(entries).endCell().hash().toString("hex");
 assert.throws(()=>verifyShardAccountMerkleEntry({
  proofBoc,expectedDictionaryRootHash,account,
  expectedAccountHash:"aa".repeat(32),expectedLastTransactionHash:"bb".repeat(32),
  expectedLastTransactionLt:"7"
 }),/no Account data/);
});
