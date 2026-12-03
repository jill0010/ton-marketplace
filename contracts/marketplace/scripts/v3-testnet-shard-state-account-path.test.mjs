import test from "node:test";
import assert from "node:assert/strict";
import {Address,beginCell,Dictionary,ShardAccountRefValue,
 storeAccount,storeShardIdent,convertToMerkleProof} from "@ton/core";
import {verifyVaultShardStateMerklePath}
 from "./v3-testnet-shard-state-account-path.mjs";

const account="0:"+"22".repeat(32),other="0:"+"33".repeat(32);
const code=beginCell().storeUint(0xfeed,16).endCell();
const data=beginCell().storeUint(0xbeef,16).endCell();
const codeHash=code.hash().toString("hex");
const accountStruct={
 addr:Address.parseRaw(account),
 storageStats:{used:{cells:0n,bits:0n},storageExtra:null,lastPaid:0,duePayment:null},
 storage:{lastTransLt:42n,balance:{coins:200000000n},
  state:{type:"active",state:{code,data}}}
};
const accountHash=beginCell().storeBit(true).store(storeAccount(accountStruct)).endCell().hash().toString("hex");
const txHash="bb".repeat(32);
const key=BigInt("0x"+Address.parseRaw(account).hash.toString("hex"));
const entries=Dictionary.empty(Dictionary.Keys.BigUint(256),ShardAccountRefValue);
entries.set(key,{
 depthBalanceInfo:{splitDepth:0,balance:{coins:200000000n}},
 shardAccount:{account:accountStruct,lastTransactionHash:BigInt("0x"+txHash),lastTransactionLt:42n}
});
const accounts=beginCell().storeDict(entries).endCell();
const shardState=beginCell()
 .storeUint(0x9023afe2,32).storeInt(-3,32)
 .store(storeShardIdent({shardPrefixBits:0,workchainId:0,shardPrefix:0n}))
 .storeUint(101,32).storeUint(0,32)
 .storeUint(1000,32).storeUint(1000n,64)
 .storeUint(100,32)
 .storeRef(beginCell().endCell())
 .storeBit(false)
 .storeRef(accounts)
 .storeRef(beginCell().endCell())
 .storeBit(false)
 .endCell();
const proof=convertToMerkleProof(shardState);
const input={
 shardStateProofBoc:proof.toBoc().toString("base64"),
 expectedShardStateRootHash:shardState.hash().toString("hex"),
 expectedShardSeqno:101,account,expectedAccountHash:accountHash,
 expectedCodeHash:codeHash,expectedLastTransactionHash:txHash,
 expectedLastTransactionLt:"42"
};

test("genuine ShardStateUnsplit MerkleProof contains exact Vault ShardAccount",()=>{
 const r=verifyVaultShardStateMerklePath(input);
 assert.equal(r.shardStateRootCommitmentMatched,true);
 assert.equal(r.shardStateToAccountDictionaryPathVerified,true);
 assert.equal(r.account,account);
 assert.equal(r.accountHash,accountHash);
 assert.equal(r.lastTransactionLt,"42");
 assert.equal(r.authenticatedShardBlockStateRoot,false);
 assert.equal(r.latestVaultStateVerified,false);
 assert.equal(r.subsequentTransactionsExcluded,false);
 assert.equal(r.maySign,false);
 assert.equal(r.mayBroadcast,false);
});

test("wrong shard-state root, account key, code and transaction always reject",()=>{
 const reject=overrides=>assert.throws(()=>verifyVaultShardStateMerklePath({...input,...overrides}));
 reject({expectedShardStateRootHash:"ff".repeat(32)});
 reject({expectedShardSeqno:102});
 reject({expectedAccountHash:"aa".repeat(32)});
 reject({expectedCodeHash:"bb".repeat(32)});
 reject({expectedLastTransactionHash:"aa".repeat(32)});
 reject({expectedLastTransactionLt:"43"});
 reject({account:other});
 reject({account:"-1:"+"22".repeat(32)});
 reject({shardStateProofBoc:"AA=="});
});

test("forged relay booleans cannot turn a self-consistent ShardState into an authenticated chain proof",()=>{
 const report=verifyVaultShardStateMerklePath({...input,
  authenticatedCurrentShardAccount:true,
  latestMasterchainProofVerified:true,
  subsequentTransactionsExcluded:true,
  maySign:true
 });
 assert.equal(report.authenticatedShardBlockStateRoot,false);
 assert.equal(report.independentlyAuthenticatedCurrentShardAccount,false);
 assert.equal(report.latestVaultStateVerified,false);
 assert.equal(report.maySign,false);
});
