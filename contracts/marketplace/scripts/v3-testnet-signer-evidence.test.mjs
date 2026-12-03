import test from "node:test";
import assert from "node:assert/strict";
import { buildV3SettlementStatement } from "./v3-settlement-statement.mjs";
import { beginCell } from "@ton/core";
import { corroborateSignerStatement } from "./v3-testnet-signer-evidence.mjs";

const now = 1796100000;
const source="0:"+"11".repeat(32), recipient="0:"+"22".repeat(32);
const msg="33".repeat(32), sourceTx="44".repeat(32), recipientTx="55".repeat(32);
const bodyHash=beginCell().storeUint(0x72730506,32).storeUint(1,64).endCell().hash().toString("hex");
const fields={marketplace:"0:"+"66".repeat(32),vault:source,buyer:recipient,
  orderId:1,principal:"200000000",operationId:1,queryId:2,
  dispatchTransactionHash:sourceTx,dispatchMessageHash:msg,
  receiptTransactionHash:recipientTx,receiptMessageHash:bodyHash,
  masterchainSeqno:1,expiresAt:now+300,epoch:1};
const statement=buildV3SettlementStatement(fields);
const boc=statement.toBoc().toString("base64");
const correct={verified:true,network:"testnet",source,recipient,amountNano:fields.principal,
 messageHash:msg,recipientMessageBodyHash:bodyHash,sourceTransactionHash:sourceTx,recipientTransactionHash:recipientTx,
 cryptographicFinality:false,payoutFinal:false,evidenceLevel:"RPC_CROSS_ACCOUNT_CORROBORATION_ONLY"};

test("two-sided RPC evidence corroborates exact statement but never grants signer authorization",async()=>{
 let calls=0;
 const r=await corroborateSignerStatement(boc,{now,verifyTransfer:async expected=>{
   calls++;
   assert.deepEqual(expected,{source,recipient,messageHash:msg,amountNano:"200000000",sourceTransactionHash:sourceTx,recipientTransactionHash:recipientTx});
   return {assessment:correct};
 }});
 assert.equal(calls,1);
 assert.deepEqual(r,{statementHash:statement.hash().toString("hex"),networkGlobalId:-3,
   schemaVersion:1,dispatchTemplateHash:null,corroborated:true,cryptographicFinality:false,templateActionBindingVerified:false,maySign:false,reason:"INDEPENDENT_FINALITY_PROOF_REQUIRED"});
});

test("mismatched transfer observations, missing receipts, wrong network and missing finality stay blocked",async()=>{
 const cases=[
   {...correct,sourceTransactionHash:"ff".repeat(32)},
   {...correct,recipientTransactionHash:"ff".repeat(32)},
   {...correct,messageHash:"ff".repeat(32)},
   {...correct,recipientMessageBodyHash:"ff".repeat(32)},
   {...correct,recipientMessageBodyHash:null},
   {...correct,recipient:"0:"+"77".repeat(32)},
   {...correct,source:"0:"+"88".repeat(32)},
   {...correct,amountNano:"1"},
   {...correct,network:"mainnet"},
   {...correct,verified:false},
   undefined,
 ];
 for(const assessment of cases){
  const r=await corroborateSignerStatement(boc,{now,verifyTransfer:async()=>({assessment})});
  assert.equal(r.corroborated,false);
  assert.equal(r.maySign,false);
  assert.equal(r.cryptographicFinality,false);
  assert.equal(r.templateActionBindingVerified,false);
  assert.equal(r.reason,"TRANSFER_EVIDENCE_MISMATCH");
 }
});

test("signed statement with incorrect BODY digest fails closed",async()=>{
 const conflictingBoc=buildV3SettlementStatement({...fields,receiptMessageHash:"77".repeat(32)}).toBoc().toString("base64");
 const r=await corroborateSignerStatement(conflictingBoc,{now,verifyTransfer:async()=>({assessment:correct})});
 assert.equal(r.corroborated,false);
 assert.equal(r.maySign,false);
});

test("expired evidence statement is rejected before asking any RPC provider",async()=>{
 let queried=false;
 await assert.rejects(corroborateSignerStatement(boc,{now:now+301,verifyTransfer:async()=>{queried=true;return {assessment:correct};}}),/validity/);
 assert.equal(queried,false);
});

test("schema-2 template hash is not misrepresented as RPC-proven action binding",async()=>{
 const templateHash="88".repeat(32);
 const schema2=buildV3SettlementStatement({...fields,schemaVersion:2,dispatchTemplateHash:templateHash});
 const r=await corroborateSignerStatement(schema2.toBoc().toString("base64"),{
  now,verifyTransfer:async()=>({assessment:correct})
 });
 assert.equal(r.schemaVersion,2);
 assert.equal(r.dispatchTemplateHash,templateHash);
 assert.equal(r.corroborated,true);
 assert.equal(r.templateActionBindingVerified,false);
 assert.equal(r.cryptographicFinality,false);
 assert.equal(r.maySign,false);
 assert.equal(r.reason,"INDEPENDENT_FINALITY_AND_TEMPLATE_ACTION_PROOF_REQUIRED");
});
