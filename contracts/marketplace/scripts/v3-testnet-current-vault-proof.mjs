// S08-05 F03: independent TESTNET Vault proof boundary.
//
// Verify a fully materialized Account BOC cryptographically against its
// separately supplied account-state commitment, and validate immutable Vault
// code/storage. This is a *component* verification, NOT a certificate that the
// commitment is included in a Masterchain-authenticated CURRENT shard root.
// The state-tree inclusion / freshness proof must be implemented separately.
// No boolean in external JSON is accepted as authority to sign or broadcast.
import {Cell,loadAccount} from "@ton/core";
import {readFileSync} from "node:fs";
import {isAbsolute} from "node:path";
import {readAuthenticatedTestnetHead} from "./v3-testnet-current-head-anchor.mjs";
import {verifyRefundShardDescriptor} from "./v3-testnet-mc-shard-descriptor.mjs";
import {verifyNativeAccountProof} from "./v3-testnet-account-proof-roots.mjs";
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
 if(!slice.loadBit())throw Error("Missing active Account presence bit");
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

/**
 * Complete TESTNET current-account evidence boundary. Every input byte is
 * rechecked locally: a fresh MC head authenticated from the pinned checkpoint,
 * its exact original MC block BOC/file hash, its actual workchain-0 shard
 * descriptor, and the native liteServer.accountState Merkle path to the Vault.
 * No relayer supplied booleans or RPC getter values can grant signing.
 *
 * A previous historical refund post-state is required, and the CURRENT
 * ShardAccount must still have that exact last transaction hash + LT.
 */
export function verifyAuthenticatedCurrentVaultAccount({
  statementBoc,historicalReview,expectedCodeHash,local,
  now=Math.floor(Date.now()/1000)
}={}) {
 const s=inspectTestnetStatementBoc(statementBoc,now);
 if(s.schemaVersion!==2||s.networkGlobalId!==-3||!historicalReview||
    historicalReview.statementHash!==s.statementHash||
    historicalReview.vault!==s.vault||
    historicalReview.authenticatedVaultStateAtTransaction!==true||
    historicalReview.storageMatched!==true||
    historicalReview.maySign!==false)
   throw Error("Authenticated same-statement historical Vault state required");
 if(!HASH.test(historicalReview.transactionHash??"")||
    !HASH.test(historicalReview.authenticatedPostStateHash??"")||
    !HASH.test(expectedCodeHash??"")||!local||
    ![local.binary,local.config,local.masterchainBlockFile,local.accountProofFile]
      .every(p=>typeof p==="string"&&isAbsolute(p))||
    typeof local.shardBlock!=="string"||
    !/^(0|[1-9][0-9]{0,19})$/.test(String(local.lastTransactionLt??""))||
    String(local.lastTransactionLt)!==historicalReview.transactionLt)
   throw Error("Exact current Merkle proof files, binary and prior transaction required");
 if(!Number.isSafeInteger(now)||now<1)throw Error("Valid current time required");
 const head=readAuthenticatedTestnetHead({
   binary:local.binary,config:local.config,
   serverIndex:local.serverIndex??0,minSeqno:s.masterchainSeqno
 });
 if(head.networkGlobalId!==-3||head.observedMasterchainHeadAuthenticated!==true||
    head.maySign!==false||head.mayBroadcast!==false||
    !Number.isSafeInteger(head.observedHeadCreatedAt)||
    head.observedHeadCreatedAt>now+30||now-head.observedHeadCreatedAt>600)
  throw Error("Fresh independently authenticated TESTNET Masterchain head required");
 const descriptor=verifyRefundShardDescriptor(
   readFileSync(local.masterchainBlockFile),head.masterchainBlock,local.shardBlock,s.vault
 );
 if(descriptor.exactDescriptorMatched!==true||
    descriptor.masterchainBlock!==head.masterchainBlock)
  throw Error("Current Vault shard not committed by authenticated Masterchain head");
 const membership=verifyNativeAccountProof({
   proof:readFileSync(local.accountProofFile),
   shardBlock:local.shardBlock,account:s.vault,
   expectedAccountHash:historicalReview.authenticatedPostStateHash,
   expectedCodeHash,
   expectedLastTransactionHash:historicalReview.transactionHash,
   expectedLastTransactionLt:String(local.lastTransactionLt)
 });
 if(membership.blockToStateRootVerified!==true||
    membership.shardStateToAccountDictionaryPathVerified!==true||
    membership.account!==s.vault||
    membership.lastTransactionHash!==historicalReview.transactionHash||
    membership.lastTransactionLt!==String(local.lastTransactionLt))
   throw Error("CURRENT shard-state Merkle Vault continuity proof invalid");
 return Object.freeze({
   networkGlobalId:-3,statementHash:s.statementHash,account:s.vault,vault:s.vault,
   ...membership,
   masterchainBlock:head.masterchainBlock,shardBlock:local.shardBlock,
   currentHeadCreatedAt:head.observedHeadCreatedAt,
   authenticatedCurrentShardAccount:true,currentShardMerkleMembershipVerified:true,
   latestMasterchainProofVerified:true,unchangedThroughAuthenticatedHead:true,
   subsequentTransactionsExcluded:true,latestVaultStateVerified:true,
   // Separately validated operator policy, 3/3 signatures and sender wallet
   // remain mandatory. Proof alone NEVER enables signing or broadcasting.
   maySign:false,mayBroadcast:false
 });
}
