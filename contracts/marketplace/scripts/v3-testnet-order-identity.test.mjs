import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,writeFileSync,rmSync,readFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {Cell,beginCell} from "@ton/core";
import {orderIdentity,hasOrderLock,orderLockPath,inspectLegacyOrderLock} from "./v3-testnet-order-identity.mjs";
import {prepareIndependentSettlement} from "./v3-independent-settlement.mjs";
const A="0:"+"11".repeat(32),B="0:"+"22".repeat(32),C="0:"+"33".repeat(32);
const old={networkGlobalId:-3,marketplace:A,vault:B,orderId:"1"};
const current={networkGlobalId:-3,marketplace:A,vault:C,orderId:"1"};
test("same order number uses different instance-scoped lock filenames",()=>{
 assert.notEqual(orderIdentity(old),orderIdentity(current));
 assert.notEqual(orderLockPath("/tmp",old),orderLockPath("/tmp",current));
 assert.throws(()=>orderIdentity({...current,networkGlobalId:-239}),/testnet/);
});
test("existing instance-specific lock does not block a different Vault",()=>{
 const dir=mkdtempSync(join(tmpdir(),"v3-order-id-"));
 try{
  writeFileSync(orderLockPath(dir,old),"{}",{mode:0o600});
  assert.equal(hasOrderLock(dir,old),true);
  assert.equal(hasOrderLock(dir,current),false);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test("legacy settlement body pins the old Vault; never trust record.vault alone",()=>{
 const dir=mkdtempSync(join(tmpdir(),"v3-order-legacy-"));
 try{
  const now=1796300000;
  const fields={schemaVersion:2,networkGlobalId:-3,marketplace:A,vault:B,buyer:C,
    orderId:"1",principal:"200000000",operationId:"1",queryId:"1",epoch:1,
    dispatchTemplateHash:"44".repeat(32),dispatchTransactionHash:"55".repeat(32),
    dispatchMessageHash:"66".repeat(32),receiptTransactionHash:"77".repeat(32),
    receiptMessageHash:"88".repeat(32),masterchainSeqno:100,expiresAt:now+420};
  const {statementBoc,statementHash}=prepareIndependentSettlement(fields);
  const statement=Cell.fromBoc(Buffer.from(statementBoc,"base64"))[0];
  const body=beginCell().storeUint(0x72730503,32).storeRef(statement).storeRef(beginCell().endCell()).endCell();
  const lock={statementHash,orderId:"1",networkGlobalId:-3,createdAt:(now+60)*1000};
  writeFileSync(join(dir,"order-1.submitting"),JSON.stringify(lock));
  writeFileSync(join(dir,statementHash+".json"),JSON.stringify({
    statementHash,orderId:"1",vault:B,marketplace:A,bodyBoc:body.toBoc().toString("base64")
  }));
  assert.equal(inspectLegacyOrderLock(dir,"1").vault,B);
  assert.equal(hasOrderLock(dir,old),true);
  assert.equal(hasOrderLock(dir,current),false);
  const record=JSON.parse(readFileSync(join(dir,statementHash+".json"),"utf8"));
  record.vault=C;
  writeFileSync(join(dir,statementHash+".json"),JSON.stringify(record));
  assert.throws(()=>hasOrderLock(dir,current),/mismatch/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
