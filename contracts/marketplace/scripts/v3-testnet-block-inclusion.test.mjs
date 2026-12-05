import test from "node:test";
import assert from "node:assert/strict";
import {beginCell,Cell,Dictionary,storeTransaction} from "@ton/core";
import {createHash} from "node:crypto";
import {verifyExactTransactionInBlock} from "./v3-testnet-block-inclusion.mjs";

// Synthetic TL-B structural fixture, NOT a real authenticated block.
const account="0:"+"11".repeat(32),lt="123";
const transaction={
 address:BigInt("0x"+account.slice(2)),lt:BigInt(lt),
 prevTransactionHash:0n,prevTransactionLt:0n,now:1796100000,
 outMessagesCount:0,oldStatus:"uninitialized",endStatus:"uninitialized",
 inMessage:undefined,outMessages:Dictionary.empty(),
 totalFees:{coins:0n},stateUpdate:{oldHash:Buffer.alloc(32),newHash:Buffer.alloc(32)},
 description:{type:"storage",storagePhase:{storageFeesCollected:0n,storageFeesDue:null,statusChange:"unchanged"}}
};
function longLabel(key){
 return beginCell().storeBit(1).storeBit(0).storeUint(key.length,Math.ceil(Math.log2(key.length+1)))
   .storeUint(BigInt("0b"+key),key.length);
}
function leaf(key,value){
 const b=longLabel(key);
 b.storeCoins(0n).storeBit(0); // HashmapAug leaf CurrencyCollection augmentation
 b.storeBuilder(value);
 return b.endCell();
}
function fixture(networkGlobalId=-3){
 const cell=beginCell().store(storeTransaction(transaction)).endCell();
 const txLeaf=leaf(BigInt(lt).toString(2).padStart(64,"0"),beginCell().storeRef(cell));
 const accountValue=beginCell().storeUint(5,4)
   .storeUint(BigInt("0x"+account.slice(2)),256)
   .storeSlice(txLeaf.beginParse())
   .storeRef(beginCell().storeUint(0x72,8).storeBuffer(Buffer.alloc(64)).endCell());
 const accountLeaf=leaf(BigInt("0x"+account.slice(2)).toString(2).padStart(256,"0"),accountValue);
 const accounts=beginCell().storeBit(1).storeRef(accountLeaf).endCell();
 const extra=beginCell().storeRef(beginCell()).storeRef(beginCell()).storeRef(accounts)
   .storeBuffer(Buffer.alloc(64)).storeBit(0).endCell();
 const blockCell=beginCell().storeUint(0x11ef55aa,32).storeInt(networkGlobalId,32)
   .storeRef(beginCell()).storeRef(beginCell()).storeRef(beginCell()).storeRef(extra).endCell();
 const bytes=blockCell.toBoc();
 const shardBlock=`(0,8000000000000000,103540951):${blockCell.hash().toString("hex")}:${createHash("sha256").update(bytes).digest("hex")}`;
 return {bytes,options:{networkGlobalId,account,lt,hash:cell.hash().toString("hex"),shardBlock}};
}
test("structural fixture binds exact two dictionary keys to transaction hash but grants no signing",()=>{
 const {bytes,options}=fixture();
 const result=verifyExactTransactionInBlock(bytes,options);
 assert.equal(result.transactionIncludedInExactBlock,true);
 assert.equal(result.cryptographicTransactionInclusionVerified,false);
 assert.equal(result.maySign,false);
});
test("rejects file hash, root hash, account, LT and cell hash mismatches",()=>{
 const {bytes,options}=fixture();
 const wrong=[
  {shardBlock:options.shardBlock.slice(0,-1)+(options.shardBlock.endsWith("0")?"1":"0")},
  {shardBlock:options.shardBlock.replace(/\):[0-9a-f]{64}:/,"):"+"f".repeat(64)+":")},
  {account:"0:"+"22".repeat(32)},
  {lt:"124"}, {hash:"aa".repeat(32)}
 ];
 for(const delta of wrong)assert.throws(()=>verifyExactTransactionInBlock(bytes,{...options,...delta}));
 const mutated=Buffer.from(bytes);mutated[mutated.length-1]^=1;
 assert.throws(()=>verifyExactTransactionInBlock(mutated,options),/Block file hash mismatch/);
});

test("S09 Mainnet authentic shard BOC membership checks exact transaction but does not claim finality",()=>{
 const {bytes,options}=fixture(-239);
 const result=verifyExactTransactionInBlock(bytes,options);
 assert.equal(result.networkGlobalId,-239);
 assert.equal(result.transactionIncludedInExactBlock,true);
 assert.equal(result.transactionCellIdentityMatches,true);
 assert.equal(result.cryptographicTransactionInclusionVerified,false);
 assert.equal(result.maySign,false);
 assert.throws(()=>verifyExactTransactionInBlock(bytes,{...options,networkGlobalId:-3}),/Block network mismatch/);
 assert.throws(()=>verifyExactTransactionInBlock(bytes,{...options,networkGlobalId:0}),/Unsupported block network/);
 assert.throws(()=>verifyExactTransactionInBlock(bytes,{...options,hash:"ff".repeat(32)}),/Transaction cell hash does not match/);
 const testnet=fixture(-3);
 assert.throws(()=>verifyExactTransactionInBlock(testnet.bytes,{...testnet.options,networkGlobalId:-239}),/Block network mismatch/);
});
