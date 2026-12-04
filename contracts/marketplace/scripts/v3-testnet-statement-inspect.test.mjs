import test from "node:test";
import assert from "node:assert/strict";
import {buildV3SettlementStatement} from "./v3-settlement-statement.mjs";
import {inspectTestnetStatementBoc,assertApprovedStatement} from "./v3-testnet-statement-inspect.mjs";
const now=1796100000;
const boc=buildV3SettlementStatement({marketplace:"0:"+"11".repeat(32),vault:"0:"+"22".repeat(32),buyer:"0:"+"33".repeat(32),orderId:1,principal:"200000000",operationId:2,queryId:3,dispatchTransactionHash:"44".repeat(32),dispatchMessageHash:"55".repeat(32),receiptTransactionHash:"66".repeat(32),receiptMessageHash:"77".repeat(32),masterchainSeqno:20,expiresAt:now+120,epoch:1}).toBoc().toString("base64");
test("signer must pin every settlement identity and result field",()=>{
 const s=inspectTestnetStatementBoc(boc,now);
 const {cell,...fields}=s;
 const approval={...fields,signerIndex:0,independentlyVerified:true,evidenceReference:"independent-proof-report-001"};
 assert.equal(assertApprovedStatement(s,approval,0,now),true);
 for(const [key,value] of [["vault","0:"+"44".repeat(32)],["buyer","0:"+"55".repeat(32)],["principal","1"],["receiptMessageHash","66".repeat(32)],["masterchainSeqno",21],["epoch",2],["operationId","4"],["queryId","5"],["dispatchMessageHash","aa".repeat(32)],["receiptTransactionHash","aa".repeat(32)],["settledAmount","1"],["expiresAt",String(now+121)]])
  assert.throws(()=>assertApprovedStatement(s,{...approval,[key]:value},0,now),/does not match/);
 assert.throws(()=>assertApprovedStatement(s,{...approval,statementHash:"00".repeat(32)},0,now));
 assert.throws(()=>assertApprovedStatement(s,approval,1,now));
 assert.throws(()=>assertApprovedStatement(s,{...approval,evidenceReference:123456789},0,now));
 assert.throws(()=>inspectTestnetStatementBoc(boc,now+200),/validity/);
});
