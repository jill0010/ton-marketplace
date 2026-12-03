// Testnet only. Native proof validation plus exact historical transaction
// continuity; does not authorize a signature or broadcast.
import {fetchFreshTestnetVaultTranscript} from "./v3-testnet-fresh-vault-transcript.mjs";
import {verifyVaultPostStateAtAuthenticatedTransaction} from "./v3-testnet-vault-account-proof.mjs";

export function verifyNativeVaultContinuity({statementBoc,policy,expectedCodeHash,proof,local}){
 const historical=verifyVaultPostStateAtAuthenticatedTransaction({
  statementBoc,policy,expectedCodeHash,proof,local
 });
 if(historical.authenticatedVaultStateAtTransaction!==true||
    historical.storageMatched!==true||
    historical.transactionHash!==proof.transactionHash)
  throw Error("Authenticated historical Vault state required");
 const current=fetchFreshTestnetVaultTranscript({
  binary:local.binary,config:local.config,serverIndex:local.serverIndex??0,
  account:historical.vault,minMasterchainSeqno:proof.masterchainSeqno,
  expectedLastTransactionHash:historical.transactionHash,
  expectedLastTransactionLt:String(proof.transactionLt)
 });
 if(current.account!==historical.vault||
    current.lastTransactionHash!==historical.transactionHash||
    current.lastTransactionLt!==String(proof.transactionLt))
  throw Error("Vault transaction continuity mismatch");
 return Object.freeze({
  ...historical,observedMasterchainBlock:current.masterchainBlock,
  observedShardBlock:current.shardBlock,
  nativeAccountTranscriptContinuityMatched:true,
  // Native binary provenance and live integration acceptance remain required.
  latestVaultStateVerified:false,subsequentTransactionsExcluded:false,
  maySign:false,mayBroadcast:false
 });
}
