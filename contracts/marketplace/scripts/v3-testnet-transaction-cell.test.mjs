import test from "node:test";
import assert from "node:assert/strict";
import {beginCell,Dictionary,storeTransaction} from "@ton/core";
import {assertExactTestnetTransactionCell} from "./v3-testnet-transaction-cell.mjs";
const account="0:"+"11".repeat(32),lt="123";
const tx={
 address:BigInt("0x"+account.slice(2)),lt:BigInt(lt),
 prevTransactionHash:0n,prevTransactionLt:0n,now:1796100000,
 outMessagesCount:0,oldStatus:"uninitialized",endStatus:"uninitialized",
 inMessage:undefined,outMessages:Dictionary.empty(),
 totalFees:{coins:0n},stateUpdate:{oldHash:Buffer.alloc(32),newHash:Buffer.alloc(32)},
 description:{type:"storage",storagePhase:{storageFeesCollected:0n,storageFeesDue:null,statusChange:"unchanged"}}
};
test("locally decodes complete TON transaction cell and pins account LT and Cell hash, no inclusion authority",()=>{
 const cell=beginCell().store(storeTransaction(tx)).endCell();
 const result=assertExactTestnetTransactionCell(cell.toBoc().toString("base64"),{account,lt,hash:cell.hash().toString("hex")});
 assert.equal(result.transactionCellIdentityMatches,true);
 assert.equal(result.cryptographicTransactionInclusionVerified,false);
 assert.equal(result.maySign,false);
});
test("correct self-hashed but malformed transaction header cannot masquerade as complete transaction",()=>{
 const cell=beginCell().storeUint(7,4).storeUint(BigInt("0x"+account.slice(2)),256).storeUint(BigInt(lt),64).endCell();
 assert.throws(()=>assertExactTestnetTransactionCell(cell.toBoc().toString("base64"),{account,lt,hash:cell.hash().toString("hex")}));
});
test("reject altered transaction digest/account/LT and malformed BOC",()=>{
 const cell=beginCell().store(storeTransaction(tx)).endCell();
 const boc=cell.toBoc().toString("base64"),hash=cell.hash().toString("hex");
 for(const expected of [
  {account,lt,hash:"ff".repeat(32)},
  {account:"0:"+"22".repeat(32),lt,hash},
  {account,lt:"124",hash},
  {account,lt:"18446744073709551616",hash},
  {account:"-1:"+account.slice(2),lt,hash},
 ]){
   assert.throws(()=>assertExactTestnetTransactionCell(boc,expected));
 }
 for(const malformed of ["", " ", "AAAA",boc.slice(0,-1),boc+"AAA"])
   assert.throws(()=>assertExactTestnetTransactionCell(malformed,{account,lt,hash}));
});
