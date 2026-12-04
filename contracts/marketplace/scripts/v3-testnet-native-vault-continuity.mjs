// S08 F03 TESTNET settlement: bind immutable refund history to a fresh
// locally authenticated Masterchain head and exact Vault Account Merkle path.
// A Lite Client text transcript by itself is NEVER signing authority.
import {verifyVaultPostStateAtAuthenticatedTransaction} from "./v3-testnet-vault-account-proof.mjs";
import {verifyAuthenticatedCurrentVaultAccount} from "./v3-testnet-current-vault-proof.mjs";

export function verifyNativeVaultContinuity({statementBoc,policy,expectedCodeHash,proof,local}){
 const historical=verifyVaultPostStateAtAuthenticatedTransaction({
  statementBoc,policy,expectedCodeHash,proof,local
 });
 if(historical.authenticatedVaultStateAtTransaction!==true||
    historical.storageMatched!==true||
    historical.transactionHash!==proof.transactionHash||
    historical.transactionLt!==String(proof.transactionLt))
  throw Error("Authenticated historical Vault post-state required");
 if(!local?.currentProof||
    typeof local.currentProof!=="object"||
    !local.currentProof.masterchainBlockFile||
    !local.currentProof.accountProofFile||
    !local.currentProof.shardBlock)
  throw Error("Locally acquired CURRENT Vault Account Merkle proof required");
 // Each verifier independently fetches and authenticates a fresh head, then
 // binds MC Block BOC -> exact shard descriptor -> shard MerkleUpdate ->
 // Account dictionary path -> exact unchanged historical transaction.
 const current=verifyAuthenticatedCurrentVaultAccount({
  statementBoc,historicalReview:historical,expectedCodeHash,
  local:{
   binary:local.binary,config:local.config,
   serverIndex:local.serverIndex??0,
   masterchainBlockFile:local.currentProof.masterchainBlockFile,
   accountProofFile:local.currentProof.accountProofFile,
   accountBocFile:local.accountBocFile,
   masterchainBlock:local.currentProof.masterchainBlock,
   shardBlock:local.currentProof.shardBlock,
   lastTransactionLt:String(proof.transactionLt)
  }
 });
 if(current.account!==historical.vault||
    current.statementHash!==historical.statementHash||
    current.authenticatedCurrentShardAccount!==true||
    current.currentShardMerkleMembershipVerified!==true||
    current.latestMasterchainProofVerified!==true||
    current.unchangedThroughAuthenticatedHead!==true||
    current.subsequentTransactionsExcluded!==true||
    current.latestVaultStateVerified!==true||
    current.maySign!==false||current.mayBroadcast!==false)
  throw Error("Current Vault Merkle continuity and freshness not authenticated");
 return Object.freeze({
  ...historical,...current,
  // 3 independent local reviews, explicit operator signing policy and
  // 3/3 cryptographic signature verification are additional requirements.
  maySign:false,mayBroadcast:false
 });
}
