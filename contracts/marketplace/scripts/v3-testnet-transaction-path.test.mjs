import test from "node:test";
import assert from "node:assert/strict";
import {beginCell} from "@ton/core";
import {validateTransactionLocator,verifyTestnetTransactionCellAndPath} from "./v3-testnet-transaction-path.mjs";
const account="0:"+"11".repeat(32),lt="123",hash="22".repeat(32);
const shardBlock="(0,8000000000000000,103540951):"+"33".repeat(32)+":"+"44".repeat(32);
test("validates exact shard block/account/LT/transaction hash before any query",()=>{
 const found=validateTransactionLocator({account,lt,hash,shardBlock});
 assert.deepEqual(found,{account,lt,hash,shardBlock});
 for(const bad of [
  {hash:"0".repeat(64)}, {lt:"0"},{lt:"00123"},{lt:"18446744073709551616"},
  {account:"-1:"+account.slice(2)}, {shardBlock:shardBlock.replace("103540951","103540952")+":extra"}
 ])assert.throws(()=>validateTransactionLocator({account,lt,hash,shardBlock,...bad}));
});
test("path+Cell binding fails closed on synthetically forged transaction and never launches Lite Client",()=>{
 const fake=beginCell().storeUint(7,4).storeUint(BigInt("0x"+account.slice(2)),256).storeUint(BigInt(lt),64).endCell();
 assert.throws(()=>verifyTestnetTransactionCellAndPath({
    account,lt,hash:fake.hash().toString("hex"),shardBlock,
    transactionBoc:fake.toBoc().toString("base64"),
    binary:"/path/that/must/not/be/used",config:"/not/read",masterchainSeqno:1,
 }),/Invalid data|Out of bounds|Not enough|Invalid/);
});
