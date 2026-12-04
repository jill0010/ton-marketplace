import test from "node:test";
import assert from "node:assert/strict";
import {buildV3SettlementStatement} from "./v3-settlement-statement.mjs";
import {inspectLocalAutoApprovalPolicy,verifyLocalAutomaticReview} from "./v3-testnet-auto-approval-policy.mjs";

const now=1796100000;
const fields={schemaVersion:2,marketplace:"0:"+"33".repeat(32),
 vault:"0:"+"44".repeat(32),buyer:"0:"+"55".repeat(32),
 orderId:1,principal:"200000000",operationId:2,queryId:3,
 dispatchTransactionHash:"11".repeat(32),dispatchMessageHash:"22".repeat(32),
 dispatchTemplateHash:"66".repeat(32),receiptTransactionHash:"44".repeat(32),
 receiptMessageHash:"77".repeat(32),settledAmount:"200000000",
 masterchainSeqno:123456,expiresAt:now+300,epoch:7};
const boc=buildV3SettlementStatement(fields).toBoc().toString("base64");
const policy={version:1,mode:"testnet-proof-review-only",signerIndex:0,
 networkGlobalId:-3,marketplace:fields.marketplace,vault:fields.vault,
 buyer:fields.buyer,epoch:7,minMasterchainSeqno:123456,
 principalNano:"200000000",orderId:"1",operationId:"2",queryId:"3",
 dispatchTemplateHash:fields.dispatchTemplateHash};

test("strict per-device automatic review accepts identities but never authorizes a signature",()=>{
 const review=inspectLocalAutoApprovalPolicy(boc,policy,0,now);
 assert.equal(review.policyIdentityMatched,true);
 assert.equal(review.cryptographicEvidenceVerified,false);
 assert.equal(review.independentCustodyVerified,false);
 assert.equal(review.maySign,false);
 assert.equal(review.mayBroadcast,false);
 assert.equal(review.vault,fields.vault);
});

test("policy is fail-closed for unpinned identity, network, signer, epoch and amount",()=>{
 for(const [key,value] of Object.entries({
  mode:"testnet-auto-sign",version:2,signerIndex:1,networkGlobalId:-239,
  marketplace:"0:"+"99".repeat(32),vault:"0:"+"99".repeat(32),
  buyer:"0:"+"99".repeat(32),epoch:8,minMasterchainSeqno:123457,
  principalNano:"1",orderId:"9",operationId:"9",queryId:"9",
  dispatchTemplateHash:"99".repeat(32)
 })){
  assert.throws(()=>inspectLocalAutoApprovalPolicy(boc,{...policy,[key]:value},0,now),key);
 }
 assert.throws(()=>inspectLocalAutoApprovalPolicy(boc,policy,1,now),/Unapproved/);
 assert.throws(()=>inspectLocalAutoApprovalPolicy(boc,policy,0,now+301),/validity window/);
});

test("schema-1 cannot be promoted to unattended approval",()=>{
 const {dispatchTemplateHash, ...legacyFields}=fields;
 const legacy=buildV3SettlementStatement({...legacyFields,schemaVersion:1});
 assert.throws(()=>inspectLocalAutoApprovalPolicy(legacy.toBoc().toString("base64"),policy,0,now),/schema-2/);
});

test("automatic proof review refuses missing c5 and cannot rely on JSON proof flags",()=>{
 assert.throws(()=>verifyLocalAutomaticReview({
  statementBoc:boc,policy,signerIndex:0,evidence:{networkGlobalId:-3,testnetOnly:true,
  masterchainProofVerified:true,templateToExactMessageBindingVerified:true,maySign:true},
  localProof:{},now
 }),/authenticated c5 preimage/);
 assert.throws(()=>verifyLocalAutomaticReview({
  statementBoc:boc,policy,signerIndex:0,evidence:{networkGlobalId:-3,testnetOnly:true,
  masterchainProofVerified:true,templateToExactMessageBindingVerified:true,maySign:true},
  localProof:{actionListFile:"/nonexistent/c5.boc",binary:"/nonexistent/lite-client",
   config:"/nonexistent/config",dispatchBlockFile:"/nonexistent/dispatch.boc",
   receiptBlockFile:"/nonexistent/receipt.boc"},now
 }),/Both refund transaction evidence sides required/);
});
