import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync,chmodSync,readdirSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {Address,beginCell,Dictionary} from "@ton/core";
import {decodeAuctionStorage,inspectNftTransferBody,persistAuctionCandidate,verifyNftTransferExecution,failedNftHistoryHop,bindNftHistoryTransaction} from "./nft-auction-observer.mjs";
const addr=c=>Address.parseRaw("0:"+c.repeat(64));
test("decode actual auction storage layout and immutable bid ledger",()=>{
 const parties=beginCell().storeAddress(addr("a")).storeAddress(addr("b")).storeAddress(addr("c")).endCell();
 const terms=beginCell().storeUint(123,64).storeCoins(1000000000n).storeCoins(5000000000n).storeCoins(10000000n).storeCoins(200000000n).storeUint(500,16).storeUint(0,16).storeUint(604800,32).storeUint(3600,32).endCell();
 const keys=Dictionary.empty(Dictionary.Keys.Uint(8),Dictionary.Values.BigUint(256));[1n,2n,3n].forEach((v,i)=>keys.set(i,v));
 const cfg=beginCell().storeAddress(addr("d")).storeInt(-3,32).storeDict(keys).endCell(),progress=beginCell().storeUint(0,256).storeCoins(0).storeCoins(0).storeCoins(0).storeUint(0,8).endCell();
 const st=beginCell().storeRef(cfg).storeRef(progress).endCell();
 const bids=Dictionary.empty(Dictionary.Keys.BigUint(64),Dictionary.Values.Cell());bids.set(1n,beginCell().storeAddress(addr("e")).storeCoins(1000000000n).storeCoins(200000000n).storeUint(0,8).endCell());
 const data=beginCell().storeRef(parties).storeRef(terms).storeDict(bids).storeRef(st).storeUint(2,8).storeBit(false).storeBit(false).storeUint(1700000000,64).storeUint(1700604800,64).storeUint(1,64).storeCoins(1200000000n).endCell();
 const r=decodeAuctionStorage(data);assert.equal(r.networkGlobalId,-3);assert.equal(r.auctionId,"123");assert.equal(r.lockedNano,"1200000000");assert.equal(r.bids[0].payer,addr("e").toRawString());assert.equal(r.duration,604800);
});
test("NFT transfer query and recipient are bound",()=>{
 const body=beginCell().storeUint(0x5fcc3d14,32).storeUint(124,64).storeAddress(addr("e")).endCell();
 inspectNftTransferBody(body,"124",addr("e").toRawString());
 assert.throws(()=>inspectNftTransferBody(body,"123",addr("e").toRawString()));
 assert.throws(()=>inspectNftTransferBody(body,"124",addr("a").toRawString()));
});
test("durable candidate journal is idempotent and never admits sending",()=>{
 const dir=mkdtempSync(join(tmpdir(),"auction-candidate-"));chmodSync(dir,0o700);
 try{const t={key:"-3/auction/123/refund/1",bodyHash:"a".repeat(64),maySign:false,mayBroadcast:false};assert.equal(persistAuctionCandidate(dir,t),true);assert.equal(persistAuctionCandidate(dir,t),false);assert.equal(readdirSync(dir).length,1);assert.throws(()=>persistAuctionCandidate(dir,{...t,bodyHash:"b".repeat(64)}));assert.throws(()=>persistAuctionCandidate(dir,{...t,mayBroadcast:true}));}finally{rmSync(dir,{recursive:true,force:true})}
});

test("NFT execution gate reports individual failures without relaxing validation",()=>{
 const d={type:"generic",aborted:false,destroyed:false,computePhase:{type:"vm",success:true,exitCode:0},actionPhase:{success:true,resultCode:0,messagesCreated:2}};
 const tx={lt:1n,description:d};assert.equal(verifyNftTransferExecution(tx,"a".repeat(64)).actionResultCode,0);
 for(const [patch,reason] of [[{aborted:true},"aborted"],[{destroyed:true},"destroyed"],[{computePhase:{type:"vm",success:false,exitCode:9}},"compute-failed"],[{actionPhase:undefined},"action-failed"],[{actionPhase:{success:false,resultCode:37}},"action-failed"]])assert.throws(()=>verifyNftTransferExecution({...tx,description:{...d,...patch}},"a".repeat(64)),new RegExp(reason));
});

test("aborted NFT history must follow exact previous transaction and state hash",()=>{
 const cell=beginCell().storeUint(42,8).endCell(),pin={lastTransactionHash:cell.hash().toString("hex"),lastTransactionLt:"10",postStateHash:"b".repeat(64)};
 const tx={lt:10n,prevTransactionHash:123n,prevTransactionLt:9n,stateUpdate:{oldHash:Buffer.from("a".repeat(64),"hex"),newHash:Buffer.from(pin.postStateHash,"hex")},description:{type:"generic",aborted:true,destroyed:false,computePhase:{type:"vm",success:false,exitCode:65535},bouncePhase:{type:"ok"}}};
 assert.deepEqual(failedNftHistoryHop(bindNftHistoryTransaction({transaction:tx,transactionCell:cell},pin),pin),{lastTransactionHash:"7b".padStart(64,"0"),lastTransactionLt:"9",postStateHash:"a".repeat(64)});
 assert.throws(()=>bindNftHistoryTransaction({transaction:tx,transactionCell:cell},{...pin,postStateHash:"c".repeat(64)}));
 assert.throws(()=>bindNftHistoryTransaction({transaction:tx,transactionCell:cell},{...pin,lastTransactionLt:"11"}));
 assert.throws(()=>failedNftHistoryHop({...tx,prevTransactionLt:10n},pin));
 assert.throws(()=>failedNftHistoryHop({...tx,description:{...tx.description,aborted:false}},pin));
 assert.throws(()=>failedNftHistoryHop({...tx,description:{...tx.description,actionPhase:{success:true}}},pin));
});
