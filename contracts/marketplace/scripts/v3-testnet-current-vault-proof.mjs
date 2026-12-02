// S08-05 F03: independent TESTNET Vault proof boundary.
//
// Verify a fully materialized Account BOC cryptographically against its
// separately supplied account-state commitment, and validate immutable Vault
// code/storage. This is a *component* verification, NOT a certificate that the
// commitment is included in a Masterchain-authenticated CURRENT shard root.
// The state-tree inclusion / freshness proof must be implemented separately.
// No boolean in external JSON is accepted as authority to sign or broadcast.
import {Cell,loadAccount} from "@ton/core";
import {inspectTestnetStatementBoc} from "./v3-testnet-statement-inspect.mjs";
import {inspectVaultStorage} from "./v3-testnet-vault-state.mjs";

const HASH=/^[0-9a-f]{64}$/;
export function verifyCandidateVaultAccountCell({statementBoc,accountBoc,expectedAccountHash,expectedCodeHash,policy,now=Math.floor(Date.now()/1000)}){
 const s=inspectTestnetStatementBoc(statementBoc,now);
 if(s.schemaVersion!==2||s.networkGlobalId!==-3)throw Error("Testnet schema-2 settlement required");
 if(!Buffer.isBuffer(accountBoc)||accountBoc.length<1||accountBoc.length>8*1024*1024||
    !HASH.test(expectedAccountHash??"")||!HASH.test(expectedCodeHash??""))
  throw Error("Bounded Account BOC and pinned hashes required");
 const roots=Cell.fromBoc(accountBoc);
 if(roots.length!==1||roots[0].isExotic)throw Error("Exactly one ordinary Account cell required");
 const accountHash=roots[0].hash().toString("hex");
 if(accountHash!==expectedAccountHash)
  throw Error("Account BOC hash differs from supplied state commitment");
 const slice=roots[0].beginParse();
 const account=loadAccount(slice);slice.endParse();
 if(account.addr.toRawString()!==s.vault||
    account.storage.state.type!=="active"||
    !account.storage.state.state?.code||
    !account.storage.state.state?.data)
  throw Error("Wrong Vault account identity or inactive code/data");
 const report=inspectVaultStorage({
  code:account.storage.state.state.code,data:account.storage.state.state.data,
  expectedCodeHash,statement:s,policy
 });
 if(!report.storageMatched||report.maySign!==false)
  throw Error("Vault storage failed identity and state checks");
 return Object.freeze({
  networkGlobalId:-3,statementHash:s.statementHash,account:s.vault,
  candidateAccountHash:accountHash,candidateAccountCellMatched:true,
  currentShardMerkleMembershipVerified:false,
  latestMasterchainHeadVerified:false,
  subsequentTransactionsExcluded:false,maySign:false,mayBroadcast:false
 });
}

export function inspectCurrentVaultProofRequirement({
 statementBoc,currentProof,historicalReview,now=Math.floor(Date.now()/1000)
}){
 const statement=inspectTestnetStatementBoc(statementBoc,now);
 if(statement.schemaVersion!==2||statement.networkGlobalId!==-3)
  throw Error("Current Vault proof requires schema-2 TON testnet");
 if(!historicalReview||
    historicalReview.statementHash!==statement.statementHash||
    historicalReview.vault!==statement.vault||
    historicalReview.authenticatedVaultStateAtTransaction!==true||
    historicalReview.maySign!==false)
  throw Error("Authenticated historical Vault post-state review required");
 // A validated candidate account cell cannot establish a recent state-tree
 // Merkle inclusion path, even if a relayer marks itself as "latest".
 if(!currentProof||typeof currentProof!=="object"||
    currentProof.networkGlobalId!==-3||
    currentProof.account!==statement.vault)
  throw Error("Missing correct-network current Vault proof");
 throw Error("CURRENT_SHARD_STATE_ACCOUNT_MERKLE_PROOF_NOT_IMPLEMENTED");
}
