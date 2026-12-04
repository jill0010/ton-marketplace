import test from "node:test";
import assert from "node:assert/strict";
import {
 Address,beginCell,Dictionary,ShardAccountRefValue,storeAccount,
 storeShardIdent,convertToMerkleProof
} from "@ton/core";
import {verifyShardBlockVaultBinding} from "./v3-testnet-shard-block-vault-binding.mjs";

const account="0:"+"22".repeat(32);
const code=beginCell().storeUint(0xfeed,16).endCell();
const data=beginCell().storeUint(0xbeef,16).endCell();
const a={
 addr:Address.parseRaw(account),
 storageStats:{used:{cells:0n,bits:0n},storageExtra:null,lastPaid:0,duePayment:null},
 storage:{lastTransLt:42n,balance:{coins:200000000n},
  state:{type:"active",state:{code,data}}}
};
const txHash="bb".repeat(32);
const entries=Dictionary.empty(Dictionary.Keys.BigUint(256),ShardAccountRefValue);
entries.set(BigInt("0x"+Address.parseRaw(account).hash.toString("hex")),{
 depthBalanceInfo:{splitDepth:0,balance:{coins:200000000n}},
 shardAccount:{account:a,lastTransactionHash:BigInt("0x"+txHash),lastTransactionLt:42n}
});
const state=beginCell()
 .storeUint(0x9023afe2,32).storeInt(-3,32)
 .store(storeShardIdent({shardPrefixBits:0,workchainId:0,shardPrefix:0n}))
 .storeUint(101,32).storeUint(0,32).storeUint(1000,32)
 .storeUint(1000n,64).storeUint(100,32)
 .storeRef(beginCell().endCell()).storeBit(false)
 .storeRef(beginCell().storeDict(entries).endCell())
 .storeRef(beginCell().endCell()).storeBit(false).endCell();
const oldState=beginCell().storeUint(1,1).endCell();
const merkleUpdate=beginCell().storeUint(4,8)
 .storeBuffer(oldState.hash()).storeBuffer(state.hash())
 .storeUint(oldState.depth(0),16).storeUint(state.depth(0),16)
 .storeRef(oldState).storeRef(state).endCell({exotic:true});
const blockInfo=beginCell()
 .storeUint(0x9bc7a987,32).storeUint(0,32)
 .storeBit(true)
 .storeUint(0,7).storeUint(0,8)
 .storeUint(101,32).storeUint(0,32)
 .store(storeShardIdent({shardPrefixBits:0,workchainId:0,shardPrefix:0n}))
 .endCell();
const block=beginCell().storeUint(0x11ef55aa,32).storeInt(-3,32)
 .storeRef(blockInfo).storeRef(beginCell().endCell())
 .storeRef(merkleUpdate).storeRef(beginCell().endCell())
 .endCell();
const shardBlock="(0,8000000000000000,101):"+
 block.hash().toString("hex")+":"+"cc".repeat(32);
const input={
 shardBlock,blockProofBoc:convertToMerkleProof(block).toBoc().toString("base64"),
 shardStateProofBoc:convertToMerkleProof(state).toBoc().toString("base64"),
 account,expectedAccountHash:beginCell().storeBit(true).store(storeAccount(a)).endCell().hash().toString("hex"),
 expectedCodeHash:code.hash().toString("hex"),expectedLastTransactionHash:txHash,
 expectedLastTransactionLt:"42"
};

test("binds Block MerkleUpdate new state root to exact Vault path",()=>{
 const r=verifyShardBlockVaultBinding(input);
 assert.equal(r.blockToStateRootVerified,true);
 assert.equal(r.shardStateToAccountDictionaryPathVerified,true);
 assert.equal(r.shardBlock.toLowerCase(),shardBlock.toLowerCase());
 assert.equal(r.authenticatedShardBlockStateRoot,false);
 assert.equal(r.latestVaultStateVerified,false);
 assert.equal(r.maySign,false);
 assert.equal(r.mayBroadcast,false);
});
test("rejects incorrect Block ID and foreign account state proof",()=>{
 for(const changes of [
  {shardBlock:shardBlock.replace(/:[a-f0-9]{64}:/,":"+"ff".repeat(32)+":")},
  {expectedAccountHash:"ff".repeat(32)},
  {expectedLastTransactionHash:"ff".repeat(32)},
  {shardStateProofBoc:convertToMerkleProof(oldState).toBoc().toString("base64")},
  {blockProofBoc:"AA=="}
 ])assert.throws(()=>verifyShardBlockVaultBinding({...input,...changes}));
});
test("untrusted proof booleans never grant signing",()=>{
 const r=verifyShardBlockVaultBinding({...input,
  authenticatedShardBlockStateRoot:true,maySign:true,mayBroadcast:true});
 assert.equal(r.authenticatedShardBlockStateRoot,false);
 assert.equal(r.maySign,false);
 assert.equal(r.mayBroadcast,false);
});
