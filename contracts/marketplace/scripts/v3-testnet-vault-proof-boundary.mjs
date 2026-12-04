// S08 F03: correlate the authenticated observed Masterchain head with a
// historical Vault post-state and a candidate Account cell. Review-only.
// An observed head, even with a complete blkproofchain, DOES NOT establish
// current shard-state Account Merkle inclusion or absence of later changes.
import {inspectTestnetStatementBoc} from "./v3-testnet-statement-inspect.mjs";

const HEX=/^[0-9a-f]{64}$/;
const RAW=/^0:[0-9a-f]{64}$/;

export function inspectVaultCurrentProofBoundary({
 statementBoc,head,historicalReview,candidateAccountReview,
 now=Math.floor(Date.now()/1000)
}={}){
 const s=inspectTestnetStatementBoc(statementBoc,now);
 if(s.networkGlobalId!==-3||s.schemaVersion!==2)
  throw Error("Schema-2 testnet Vault proof required");
 if(!head||head.networkGlobalId!==-3||
    head.observedMasterchainHeadAuthenticated!==true||
    !Number.isSafeInteger(head.seqno)||head.seqno<s.masterchainSeqno||
    head.maySign!==false||head.mayBroadcast!==false)
  throw Error("Locally authenticated Masterchain head required");
 if(!historicalReview||historicalReview.statementHash!==s.statementHash||
    historicalReview.vault!==s.vault||
    historicalReview.authenticatedVaultStateAtTransaction!==true||
    historicalReview.maySign!==false||historicalReview.mayBroadcast!==false||
    typeof historicalReview.authenticatedPostStateHash!=="string"||
    !HEX.test(historicalReview.authenticatedPostStateHash))
  throw Error("Authenticated historical Vault transaction post-state required");
 if(!candidateAccountReview||candidateAccountReview.networkGlobalId!==-3||
    candidateAccountReview.statementHash!==s.statementHash||
    candidateAccountReview.account!==s.vault||
    candidateAccountReview.candidateAccountCellMatched!==true||
    candidateAccountReview.candidateAccountHash!==historicalReview.authenticatedPostStateHash||
    candidateAccountReview.maySign!==false||candidateAccountReview.mayBroadcast!==false)
  throw Error("Candidate Vault Account cell differs from authenticated history");
 if(!RAW.test(s.vault))throw Error("Invalid Vault account identity");
 // Deliberate hard boundary. No externally supplied state-proof boolean may
 // change this result; full shard-state Merkle inclusion is still missing.
 return Object.freeze({
  networkGlobalId:-3,statementHash:s.statementHash,vault:s.vault,
  observedMasterchainHeadAuthenticated:true,
  headSeqno:head.seqno,
  historicalVaultPostStateAuthenticated:true,
  candidateAccountCellMatched:true,
  authenticatedPostStateHash:historicalReview.authenticatedPostStateHash,
  currentShardMerkleMembershipVerified:false,
  latestVaultStateVerified:false,subsequentTransactionsExcluded:false,
  readyForIndependentCurrentStateProof:true,
  reason:"CURRENT_SHARD_STATE_ACCOUNT_MERKLE_PROOF_NOT_IMPLEMENTED",
  maySign:false,mayBroadcast:false
 });
}
