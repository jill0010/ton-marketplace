import test from "node:test";
import assert from "node:assert/strict";
import {beginCell,Dictionary,storeTransaction,storeMessage,loadMessage,Address} from "@ton/core";
import {createHash} from "node:crypto";
import {verifyExactTransferInAuthenticatedBlock} from "./v3-testnet-block-transfer.mjs";
const source="0:"+"11".repeat(32),recipient="0:"+"22".repeat(32);
const principal="100000000",body=beginCell().storeUint(0xcafe,16).endCell();
const msg={info:{type:"internal",ihrDisabled:true,bounce:false,bounced:false,
 src:Address.parse(source),dest:Address.parse(recipient),value:{coins:BigInt(principal)},
 ihrFee:0n,forwardFee:0n,createdLt:1n,createdAt:1796100000},body};
function tx(account,lt,received,sent){
 const outs=Dictionary.empty(Dictionary.Keys.Uint(15),{serialize(src,b){b.storeRef(beginCell().store(storeMessage(src)))},parse(slice){return loadMessage(slice.loadRef().beginParse())}});
 if(sent)outs.set(0,sent);
 return {address:BigInt("0x"+account.slice(2)),lt:BigInt(lt),
 prevTransactionHash:0n,prevTransactionLt:0n,now:1796100000,
 outMessagesCount:sent?1:0,oldStatus:"active",endStatus:"active",
 inMessage:received,outMessages:outs,totalFees:{coins:0n},
 stateUpdate:{oldHash:Buffer.alloc(32),newHash:Buffer.alloc(32)},
 description:{type:"storage",storagePhase:{storageFeesCollected:0n,storageFeesDue:null,statusChange:"unchanged"}}};
}
function label(bits){
 return beginCell().storeBit(1).storeBit(0).storeUint(bits.length,Math.ceil(Math.log2(bits.length+1)))
  .storeUint(BigInt("0b"+bits),bits.length);
}
function leaf(bits,value){
 return label(bits).storeCoins(0n).storeBit(0).storeBuilder(value).endCell();
}
function accountTree(account,lt,transaction){
 const cell=beginCell().store(storeTransaction(transaction)).endCell();
 const tree=leaf(BigInt(lt).toString(2).padStart(64,"0"),beginCell().storeRef(cell));
 const val=beginCell().storeUint(5,4).storeUint(BigInt("0x"+account.slice(2)),256)
  .storeSlice(tree.beginParse()).storeRef(beginCell().storeUint(0x72,8).storeBuffer(Buffer.alloc(64)).endCell());
 return {cell,leaf:leaf(BigInt("0x"+account.slice(2)).toString(2).padStart(256,"0"),val)};
}
function fixture(value=msg){
 const s=accountTree(source,"123",tx(source,"123",undefined,value));
 const r=accountTree(recipient,"124",tx(recipient,"124",value,undefined));
 const bitsA=BigInt("0x"+source.slice(2)).toString(2).padStart(256,"0");
 const bitsB=BigInt("0x"+recipient.slice(2)).toString(2).padStart(256,"0");
 let common=0;while(bitsA[common]===bitsB[common])common++;
 // Construct HashmapAug fork: common short label, two child refs, augmented collection.
 const fork=common===0?beginCell().storeBit(0).storeBit(0):beginCell().storeBit(1).storeBit(0).storeUint(common,9).storeUint(BigInt("0b"+bitsA.slice(0,common)),common);
 // Remove the prefixed label: rebuild leaf using just remaining bits.
 const rebuild=(account,lt,entry)=>{
  const tree=leaf(BigInt(lt).toString(2).padStart(64,"0"),beginCell().storeRef(entry.cell));
  const val=beginCell().storeUint(5,4).storeUint(BigInt("0x"+account.slice(2)),256)
   .storeSlice(tree.beginParse()).storeRef(beginCell().storeUint(0x72,8).storeBuffer(Buffer.alloc(64)).endCell());
  return leaf(BigInt("0x"+account.slice(2)).toString(2).padStart(256,"0").slice(common+1),val);
 };
 const left=bitsA[common]==="0"?rebuild(source,"123",s):rebuild(recipient,"124",r);
 const right=bitsA[common]==="1"?rebuild(source,"123",s):rebuild(recipient,"124",r);
 fork.storeRef(left).storeRef(right).storeCoins(0n).storeBit(0);
 const accounts=beginCell().storeBit(1).storeRef(fork.endCell()).endCell();
 const extra=beginCell().storeRef(beginCell()).storeRef(beginCell()).storeRef(accounts).storeBuffer(Buffer.alloc(64)).storeBit(0).endCell();
 const root=beginCell().storeUint(0x11ef55aa,32).storeInt(-3,32).storeRef(beginCell()).storeRef(beginCell()).storeRef(beginCell()).storeRef(extra).endCell();
 const bytes=root.toBoc();
 const shardBlock=`(0,8000000000000000,103540951):${root.hash().toString("hex")}:${createHash("sha256").update(bytes).digest("hex")}`;
 const options={source,recipient,amountNano:principal,messageHash:"cc".repeat(32),
  bodyHash:body.hash().toString("hex"),
  sourceTransaction:{account:source,lt:"123",hash:s.cell.hash().toString("hex"),shardBlock},
  recipientTransaction:{account:recipient,lt:"124",hash:r.cell.hash().toString("hex"),shardBlock}};
 return {bytes,options};
}
test("exact source and recipient TL-B transfer amount, address and body match but signing remains disabled",()=>{
 const {bytes,options}=fixture();
 const result=verifyExactTransferInAuthenticatedBlock(bytes,options);
 assert.equal(result.internalTransferFieldsMatch,true);
 assert.equal(result.fullMessageHashIndependentlyVerified,false);
 assert.equal(result.maySign,false);
});
test("reject mismatched amount, destination, message body and transaction hash",()=>{
 const {bytes,options}=fixture();
 for(const delta of [{amountNano:"200000000"},{bodyHash:"ab".repeat(32)},
  {sourceTransaction:{...options.sourceTransaction,hash:"aa".repeat(32)}},
  {recipientTransaction:{...options.recipientTransaction,hash:"aa".repeat(32)}}]){
  assert.throws(()=>verifyExactTransferInAuthenticatedBlock(bytes,{...options,...delta}));
 }
});
