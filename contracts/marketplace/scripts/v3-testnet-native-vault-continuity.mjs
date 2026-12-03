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
    current.accountTranscriptBoundToHead!==true||
    current.observedMasterchainHeadAuthenticated!==true||
    current.lastTransactionHash!==historical.transactionHash||
    current.lastTransactionLt!==String(proof.transactionLt))
  throw Error("Vault transaction continuity mismatch");
 // The transcript reader is explicitly diagnostic and cannot establish a
 // shard-state Account Merkle inclusion proof or exclude newer mutations.
 // A consumer must not infer authority from a matching last-tx text line.
 if(current.currentShardMerkleMembershipVerified!==true||
    current.latestVaultStateVerified!==true||
    current.subsequentTransactionsExcluded!==true)
  throw Error("Authenticated CURRENT Vault Account Merkle inclusion proof required");
 const observedAt=current.observedHeadCreatedAt;
 const now=Math.floor(Date.now()/1000);
 // A LiteServer that withholds recent heads cannot authorize spending.
 // The 600-second bound also covers the real checkpoint-to-head proof time.
 if(!Number.isSafeInteger(observedAt)||observedAt>now+30||now-observedAt>600)
  throw Error("Vault Masterchain head timestamp missing or stale");
 // The pinned native Lite Client verifies BOTH shard and account proofs
 // before printing "account state is" and last transaction data. Equal
 // authenticated last tx hash+LT means historical state has not changed
 // through this observed head. It does NOT guarantee future immutability.
 return Object.freeze({
  ...historical,observedMasterchainBlock:current.masterchainBlock,
  observedShardBlock:current.shardBlock,observedHeadCreatedAt:observedAt,
  nativeAccountTranscriptContinuityMatched:true,
  authenticatedCurrentShardAccount:true,
  latestMasterchainProofVerified:true,
  unchangedThroughAuthenticatedHead:true,
  subsequentTransactionsExcluded:true,latestVaultStateVerified:true,
  // Signing requires the independent per-order review and explicit local
  // testnet signing mode; a proof report NEVER grants authority by itself.
  maySign:false,mayBroadcast:false
 });
}
