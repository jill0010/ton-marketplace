import test from "node:test";
import assert from "node:assert/strict";
import {buildV3SettlementStatement} from "./v3-settlement-statement.mjs";
const addr=n=>"0:"+n.repeat(64);
const base={marketplace:addr("1"),vault:addr("2"),buyer:addr("3"),orderId:1,
 principal:200000000,operationId:1,queryId:1,
 dispatchTransactionHash:"11".repeat(32),
 dispatchMessageHash:"33".repeat(32),
 receiptTransactionHash:"44".repeat(32),
 receiptMessageHash:"55".repeat(32),
 masterchainSeqno:100,expiresAt:1900000000,epoch:1};
test("digit-only 64-hex message hashes are hex, never decimal",()=>{
 const a=buildV3SettlementStatement(base);
 const b=buildV3SettlementStatement({...base,
  dispatchMessageHash:BigInt("0x"+base.dispatchMessageHash),
  receiptMessageHash:BigInt("0x"+base.receiptMessageHash)});
 assert.equal(a.hash().toString("hex"),b.hash().toString("hex"));
 const result=a.beginParse();result.loadUint(32);result.loadUint(16);result.loadInt(32);result.loadRef();result.loadRef();
 const dispatch=result.loadRef().beginParse();result.loadRef();result.endParse();
 dispatch.loadUintBig(256);
 assert.equal(dispatch.loadUintBig(256),BigInt("0x"+base.dispatchMessageHash));dispatch.endParse();
});
test("rejects ambiguous decimal text, malformed, oversized, and negative message hashes",()=>{
 for(const bad of ["4","0x4","0004","z".repeat(64),-1n,1n<<256n]){
  assert.throws(()=>buildV3SettlementStatement({...base,dispatchMessageHash:bad}));
  assert.throws(()=>buildV3SettlementStatement({...base,receiptMessageHash:bad}));
 }
});
