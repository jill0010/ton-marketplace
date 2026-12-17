import test from "node:test";
import assert from "node:assert/strict";
import {buildV3SettlementStatementCell} from "../../contracts/marketplace/experiments/v3-settlement-attestation.mjs";
// Pure reference cell construction with synthetic inputs; no signatures, wallet or network.
const s={networkGlobalId:-3,schemaVersion:1,outcome:1,expiresAt:2000000000,epoch:1,masterchainSeqno:1,orderId:1n,operationId:1n,queryId:1n,principalNano:200000000n,settledNano:200000000n,marketplace:"0:"+"1".repeat(64),vault:"0:"+"2".repeat(64),buyer:"0:"+"3".repeat(64),resultTransactionHash:"4".repeat(64),resultMessageHash:"5".repeat(64),dispatchTransactionHash:"6".repeat(64),dispatchMessageHash:"7".repeat(64)};
test("reference cell rejects unsafe numeric expiry and over-width integer IDs",()=>{
 assert.throws(()=>buildV3SettlementStatementCell({...s,expiresAt:Number.MAX_SAFE_INTEGER+1}),/Invalid expiry/);
 assert.throws(()=>buildV3SettlementStatementCell({...s,orderId:1n<<64n}),/ABI width/);
 const a=buildV3SettlementStatementCell({...s,orderId:9007199254740992n});
 const b=buildV3SettlementStatementCell({...s,orderId:9007199254740993n});
 assert.notEqual(a.hash().toString("hex"),b.hash().toString("hex"));
});
