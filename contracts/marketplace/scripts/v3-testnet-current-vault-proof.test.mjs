import test from "node:test";
import assert from "node:assert/strict";
import {buildV3SettlementStatement} from "./v3-settlement-statement.mjs";
import {inspectCurrentVaultProofRequirement,verifyCandidateVaultAccountCell} from "./v3-testnet-current-vault-proof.mjs";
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
const historicalReview={statementHash,vault,authenticatedVaultStateAtTransaction:true,maySign:false};
test("historical post-state is not automatically the current Vault state",()=>{
 assert.throws(()=>inspectCurrentVaultProofRequirement({statementBoc,now,historicalReview}),/Missing correct-network current Vault proof/);
});
test("RPC latest flags and forged Merkle booleans cannot authorize signing",()=>{
 const currentProof={networkGlobalId:-3,account:vault,authenticatedCurrentShardAccount:true,
   latestMasterchainProofVerified:true,subsequentTransactionsExcluded:true,maySign:true};
 assert.throws(()=>inspectCurrentVaultProofRequirement({statementBoc,now,historicalReview,currentProof}),
 /CURRENT_SHARD_STATE_ACCOUNT_MERKLE_PROOF_NOT_IMPLEMENTED/);
});
test("wrong network/account, unbound historical snapshot rejected",()=>{
 assert.throws(()=>inspectCurrentVaultProofRequirement({statementBoc,now,historicalReview,
  currentProof:{networkGlobalId:-239,account:vault}}),/Missing correct-network/);
 assert.throws(()=>inspectCurrentVaultProofRequirement({statementBoc,now,historicalReview,
  currentProof:{networkGlobalId:-3,account:"0:"+"bb".repeat(32)}}),/Missing correct-network/);
 assert.throws(()=>inspectCurrentVaultProofRequirement({statementBoc,now,
  historicalReview:{...historicalReview,statementHash:"aa".repeat(32)},
  currentProof:{networkGlobalId:-3,account:vault}}),/Authenticated historical/);
});

test("candidate Account cell has strict BOC/hash preflight and cannot claim current-chain authority",()=>{
 assert.throws(()=>verifyCandidateVaultAccountCell({
  statementBoc,accountBoc:Buffer.alloc(0),expectedAccountHash:"00".repeat(32),
  expectedCodeHash:"11".repeat(32),policy:{},now
 }),/Bounded Account BOC/);
 assert.throws(()=>verifyCandidateVaultAccountCell({
  statementBoc,accountBoc:Buffer.from([1,2,3]),expectedAccountHash:"00".repeat(32),
  expectedCodeHash:"11".repeat(32),policy:{},now
 }));
});
