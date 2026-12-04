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
import {verifyTestnetMasterchainAnchor} from "./v3-testnet-masterchain-proof.mjs";
import {parseLiteBlockId} from "./v3-testnet-shard-proof.mjs";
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

// Read the Masterchain block's actual consensus block creation time.
// This is called only AFTER the exact original block bytes are tied to
// both the root hash and the file hash of an authenticated MC block.
export function authenticatedBlockGenUtime(bytes,block) {
 const canonical=parseLiteBlockId(block,-1);
 const m=/^\(-1,8000000000000000,(\d+)\):[0-9A-F]{64}:[0-9A-F]{64}$/.exec(canonical);
 if(!m)throw Error("Invalid authenticated Masterchain block");
 const roots=Cell.fromBoc(bytes);
 if(roots.length!==1)throw Error("One authenticated MC block required");
 const b=roots[0].beginParse();
 if(b.loadUint(32)!==0x11ef55aa||b.loadInt(32)!==-3)
  throw Error("Wrong network in MC block");
 const info=b.loadRef().beginParse();
 if(info.loadUint(32)!==0x9bc7a987)throw Error("Invalid Masterchain BlockInfo");
 info.loadUint(32); // version
 if(info.loadBit())throw Error("Expected Masterchain, not shardchain");
 info.skip(7);
 const flags=info.loadUint(8),seqno=info.loadUint(32);
 if(flags>1||seqno!==Number(m[1]))throw Error("Masterchain header seqno mismatch");
 info.loadUint(32); // vertical seqno
 if(info.loadUint(2)!==0)throw Error("Invalid ShardIdent tag");
 const bits=info.loadUint(6),wc=info.loadInt(32),prefix=info.loadUintBig(64);
 // TL-B ShardIdent stores the raw prefix without the shard-ID terminator bit.
 // Masterchain has zero prefix bits and raw prefix zero; BlockIdExt uses 0x8000... .
 if(bits!==0||wc!==-1||prefix!==0n)
  throw Error("Unexpected Masterchain ShardIdent");
 return info.loadUint(32); // gen_utime from authenticated BlockInfo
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
 // Acquired account proof and original block bytes must refer to the EXACT
 // same anchored Masterchain block. Do not re-query a different moving head.
 const pinnedHead=local.masterchainBlock;
 const head=pinnedHead
  ? (() => {
      const block=parseLiteBlockId(pinnedHead,-1);
      const m=/^\(-1,8000000000000000,(\d+)\):([A-F0-9]{64}):([A-F0-9]{64})$/.exec(block);
      if(!m||Number(m[1])<s.masterchainSeqno)
       throw Error("Current proof below historical MC anchor");
      const anchor=verifyTestnetMasterchainAnchor({
       binary:local.binary,config:local.config,serverIndex:local.serverIndex??0,
       seqno:Number(m[1]),rootHash:m[2],fileHash:m[3]
      });
      if(anchor.masterchainProofVerified!==true||anchor.masterchainBlock!==block)
       throw Error("Current MC block not authenticated from checkpoint");
      const timestamp=authenticatedBlockGenUtime(readFileSync(local.masterchainBlockFile),block);
      return {networkGlobalId:-3,masterchainBlock:block,
       observedHeadCreatedAt:timestamp,observedMasterchainHeadAuthenticated:true,
       maySign:false,mayBroadcast:false};
    })()
  : readAuthenticatedTestnetHead({
     binary:local.binary,config:local.config,
     serverIndex:local.serverIndex??0,minSeqno:s.masterchainSeqno
    });
 if(head.networkGlobalId!==-3||head.observedMasterchainHeadAuthenticated!==true||
    head.maySign!==false||head.mayBroadcast!==false||
    !Number.isSafeInteger(head.observedHeadCreatedAt)||
    head.observedHeadCreatedAt>now+30||
    (pinnedHead
      ? Math.floor(Date.now()/1000)-head.observedHeadCreatedAt>600
      : now-head.observedHeadCreatedAt>600))
  throw Error("Fresh independently authenticated TESTNET Masterchain block required");
 const descriptor=verifyRefundShardDescriptor(
   readFileSync(local.masterchainBlockFile),head.masterchainBlock,local.shardBlock,s.vault
 );
 if(descriptor.exactDescriptorMatched!==true||
    descriptor.masterchainBlock!==head.masterchainBlock)
  throw Error("Current Vault shard not committed by authenticated Masterchain head");
 const membership=verifyNativeAccountProof({
   proof:readFileSync(local.accountProofFile),
   accountBoc:local.accountBocFile?readFileSync(local.accountBocFile):undefined,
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
