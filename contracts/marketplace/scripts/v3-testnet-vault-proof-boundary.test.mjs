import test from "node:test";
import assert from "node:assert/strict";
import {buildV3SettlementStatement} from "./v3-settlement-statement.mjs";
import {inspectVaultCurrentProofBoundary} from "./v3-testnet-vault-proof-boundary.mjs";

const now=1796100000;
const vault="0:"+"22".repeat(32);
const cell=buildV3SettlementStatement({
 schemaVersion:2,networkGlobalId:-3,marketplace:"0:"+"11".repeat(32),
 vault,buyer:"0:"+"33".repeat(32),orderId:1,principal:"200000000",
 operationId:1,queryId:1,dispatchTransactionHash:"44".repeat(32),
 dispatchMessageHash:"55".repeat(32),dispatchTemplateHash:"88".repeat(32),
 receiptTransactionHash:"66".repeat(32),receiptMessageHash:"77".repeat(32),
 masterchainSeqno:100,expiresAt:now+300,epoch:1
});
const statementBoc=cell.toBoc().toString("base64");
const statementHash=cell.hash().toString("hex");
const postState="ab".repeat(32);
const head={networkGlobalId:-3,observedMasterchainHeadAuthenticated:true,
 seqno:120,maySign:false,mayBroadcast:false};
const historicalReview={statementHash,vault,authenticatedVaultStateAtTransaction:true,
 authenticatedPostStateHash:postState,maySign:false,mayBroadcast:false};
const candidateAccountReview={networkGlobalId:-3,statementHash,account:vault,
 candidateAccountCellMatched:true,candidateAccountHash:postState,
 maySign:false,mayBroadcast:false};
const params={statementBoc,head,historicalReview,candidateAccountReview,now};

test("authenticated head + historical Vault post-state stay review-only",()=>{
 const r=inspectVaultCurrentProofBoundary(params);
 assert.equal(r.headSeqno,120);
 assert.equal(r.historicalVaultPostStateAuthenticated,true);
 assert.equal(r.candidateAccountCellMatched,true);
 assert.equal(r.latestVaultStateVerified,false);
 assert.equal(r.currentShardMerkleMembershipVerified,false);
 assert.equal(r.subsequentTransactionsExcluded,false);
 assert.equal(r.readyForIndependentCurrentStateProof,true);
 assert.equal(r.maySign,false);
 assert.equal(r.mayBroadcast,false);
});
test("rejects wrong chain, stale heads, false anchoring and mismatched history",()=>{
 const reject=x=>assert.throws(()=>inspectVaultCurrentProofBoundary({...params,...x}));
 reject({head:{...head,networkGlobalId:-239}});
 reject({head:{...head,seqno:99}});
 reject({head:{...head,observedMasterchainHeadAuthenticated:false}});
 reject({head:{...head,maySign:true}});
 reject({historicalReview:{...historicalReview,vault:"0:"+"ee".repeat(32)}});
 reject({historicalReview:{...historicalReview,statementHash:"aa".repeat(32)}});
 reject({candidateAccountReview:{...candidateAccountReview,candidateAccountHash:"cc".repeat(32)}});
 reject({candidateAccountReview:{...candidateAccountReview,mayBroadcast:true}});
});
test("untrusted assertions of latest or current inclusion do not become authorization",()=>{
 const r=inspectVaultCurrentProofBoundary({...params,head:{...head,
  latestVaultStateVerified:true,currentShardMerkleMembershipVerified:true,
  subsequentTransactionsExcluded:true}});
 assert.equal(r.latestVaultStateVerified,false);
 assert.equal(r.currentShardMerkleMembershipVerified,false);
 assert.equal(r.maySign,false);
});
