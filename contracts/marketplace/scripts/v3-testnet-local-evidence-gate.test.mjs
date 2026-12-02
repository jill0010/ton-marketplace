import test from "node:test";
import assert from "node:assert/strict";
import {buildV3SettlementStatement} from "./v3-settlement-statement.mjs";
import {inspectHistoricalRefundEvidence,inspectIndependent3of3SettlementEvidence,verifyIndependentRefundChain} from "./v3-testnet-local-evidence-gate.mjs";

const now=1796100000;
const vault="0:853eb6d980aa0f8199410a6583c568327c725d4b5f3eaef904f8f92bce509c19";
const buyer="0:12441e171ad37cd4fc1a79fe9f5a7489c91c30244bdb6cf9fe92ccf429023e6c";
const hash="d428e0e1373b2e7094bb61d5cc749fc7a47ce4dc80bbb52b756b9f81722f96a3";
const body="d6d7f40763d381bb3aaf550bcec00dd42bbd3baed8aed47f893f4059b7085413";
const dispatch="acefdcb075e04a86677b9dd009fa43aacb75e48a93ca87b21f4ffe6b69080ddd";
const receipt="5850ad2c59934cf8ceeafabab11f93d755667af4c32c73b1a9ec0aa62de9b81c";
const block="(0,8000000000000000,103540951):8518903CE71FC1D29911485EC95B30F54FEB3BDB4CA6B85BE7FB69CAB76E7EB3:A2E82E6710997614C94BED5B62AC3ECDFE1D4799561C5D1C517340799110416E";
const fields={marketplace:"0:"+"33".repeat(32),vault,buyer,orderId:1,principal:"200000000",
 operationId:1,queryId:1,dispatchTransactionHash:dispatch,dispatchMessageHash:hash,
 receiptTransactionHash:receipt,receiptMessageHash:body,masterchainSeqno:98360221,
 expiresAt:now+300,epoch:1};
const statement=buildV3SettlementStatement(fields);
const approval={signerIndex:0,networkGlobalId:-3,independentlyVerified:true,
 evidenceReference:"local-evidence-file-001",statementHash:statement.hash().toString("hex"),
 ...Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,String(v)])),
 settledAmount:"200000000"};
const evidence={networkGlobalId:-3,testnetOnly:true,proofChain:{
 checkpointToSourceRun:46556234701,historicalRun:46648443334,
 authenticatedSourceBlock:"(-1,8000000000000000,98361604):4DCC0D669EF17C327BB5DBE7D135E6328F7E2CAAEED3698023DAEEB767BBCB1F:82FDD12F7FF18638E65B850AEF898AD25D2A5F60720B9FD153CB9192DB94B85E",
 authenticatedMasterchainBlock:"(-1,8000000000000000,98360221):908E908A0218998E8DDD01611983A72F83AB8992D365B38EA59166BD24206E6A:CA3B556E163355DCE7BD3B2C58631F6704BF3BCBC01798E77692C8487062AF5B",
 authenticatedShardBlock:block
 },historicalRefund:{networkGlobalId:-3,source:vault,recipient:buyer,amountNano:"200000000",
 messageHash:hash,recipientMessageBodyHash:body,dispatchTransactionHash:dispatch,
 receiptTransactionHash:receipt,shardBlock:block,exactMessageAndAmountVerified:true,
 transactionIncludedInExactBlock:true,maySign:false}};
test("compare historical evidence and statement byte-exactly without granting signing",()=>{
 const result=inspectHistoricalRefundEvidence(statement.toBoc().toString("base64"),approval,evidence,0,now);
 assert.equal(result.historicalEvidenceFieldsMatched,true);
 assert.equal(result.cryptographicProofRevalidatedLocally,false);
 assert.equal(result.independentCustodyVerified,false);
 assert.equal(result.maySign,false);
});
test("all refund identities and evidence provenance fail closed on mismatch",()=>{
 const boc=statement.toBoc().toString("base64");
 for(const field of ["source","recipient","amountNano","messageHash",
  "recipientMessageBodyHash","dispatchTransactionHash","receiptTransactionHash"]){
  const mutated={...evidence,historicalRefund:{...evidence.historicalRefund,[field]:field==="amountNano"?"1":field==="recipient"||field==="source"?"0:"+"99".repeat(32):"99".repeat(32)}};
  assert.throws(()=>inspectHistoricalRefundEvidence(boc,approval,mutated,0,now));
 }
 for(const field of ["checkpointToSourceRun","historicalRun","authenticatedMasterchainBlock","authenticatedShardBlock"]){
  const mutated={...evidence,proofChain:{...evidence.proofChain,[field]:"wrong"}};
  assert.throws(()=>inspectHistoricalRefundEvidence(boc,approval,mutated,0,now));
 }
 assert.throws(()=>inspectHistoricalRefundEvidence(boc,{...approval,signerIndex:1},evidence,0,now));
 assert.throws(()=>inspectHistoricalRefundEvidence(boc,approval,evidence,0,now+301));
});


test("schema-2 independent 3/3 statement rejects historical fixture and forged proof booleans",()=>{
 const schema2=buildV3SettlementStatement({...fields,schemaVersion:2,dispatchTemplateHash:"11".repeat(32)});
 const boc=schema2.toBoc().toString("base64");
 const localApproval={...approval,statementHash:schema2.hash().toString("hex"),dispatchTemplateHash:"11".repeat(32)};
 assert.throws(()=>inspectHistoricalRefundEvidence(boc,localApproval,evidence,0,now),/schema 1 only/);
 assert.throws(()=>inspectIndependent3of3SettlementEvidence(boc,localApproval,{...evidence,proofVerified:true,templateActionBindingVerified:true,maySign:true},0,now),/INDEPENDENT_3OF3_CRYPTOGRAPHIC_PROOF_AND_TEMPLATE_ACTION_BINDING_NOT_VERIFIED/);
 assert.throws(()=>inspectIndependent3of3SettlementEvidence(boc,localApproval,{...evidence,networkGlobalId:-239},0,now),/Missing testnet evidence identity/);
 assert.throws(()=>inspectIndependent3of3SettlementEvidence(boc,{...localApproval,dispatchTemplateHash:"22".repeat(32)},evidence,0,now),/Missing template hash approval/);
});

test("independent refund chain validation requires both sides on same Masterchain anchor before proof IO",()=>{
 const schema2=buildV3SettlementStatement({...fields,schemaVersion:2,dispatchTemplateHash:"11".repeat(32)});
 const boc=schema2.toBoc().toString("base64");
 const approval2={...approval,statementHash:schema2.hash().toString("hex"),dispatchTemplateHash:"11".repeat(32)};
 const proof={networkGlobalId:-3,testnetOnly:true,
  dispatch:{masterchainSeqno:98360221,masterchainRootHash:"aa".repeat(32),masterchainFileHash:"bb".repeat(32)},
  receipt:{masterchainSeqno:98360221,masterchainRootHash:"cc".repeat(32),masterchainFileHash:"bb".repeat(32)}};
 const local={binary:"/missing/lite-client",config:"/missing/config",dispatchBlockFile:"/missing/dispatch.boc",receiptBlockFile:"/missing/receipt.boc"};
 assert.throws(()=>verifyIndependentRefundChain(boc,approval2,proof,0,local,now),/share the exact authenticated Masterchain anchor/);
 assert.throws(()=>verifyIndependentRefundChain(boc,approval2,{...proof,receipt:null},0,local,now),/Both refund transaction evidence sides required/);
 assert.throws(()=>verifyIndependentRefundChain(boc,{...approval2,statementHash:"22".repeat(32)},proof,0,local,now),/Missing independent signer approval/);
});

test("schema-2 c5 artifact must be a local absolute path before proof network IO",()=>{
 const schema2=buildV3SettlementStatement({...fields,schemaVersion:2,dispatchTemplateHash:"11".repeat(32)});
 const boc=schema2.toBoc().toString("base64");
 const approval2={...approval,statementHash:schema2.hash().toString("hex"),dispatchTemplateHash:"11".repeat(32)};
 const proof={networkGlobalId:-3,testnetOnly:true};
 const base={binary:"/missing/lite-client",config:"/missing/config",
  dispatchBlockFile:"/missing/dispatch.boc",receiptBlockFile:"/missing/receipt.boc"};
 for(const actionListFile of ["c5.boc","https://relay/c5",42,null]){
  assert.throws(()=>verifyIndependentRefundChain(boc,approval2,proof,0,
   {...base,actionListFile},now),/Absolute historical c5 proof path required/);
 }
});
