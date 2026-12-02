// S08 F03: authenticate a Vault Account BOC against the post-state HASH_UPDATE
// of a transaction found in a Lite Client-authenticated TESTNET shard block.
// A transaction post-state is historical until a separately verified latest
// account-state proof excludes subsequent mutations. NEVER authorize signing here.
import {readFileSync} from "node:fs";
import {isAbsolute} from "node:path";
import {Cell,loadAccount} from "@ton/core";
import {inspectTestnetStatementBoc} from "./v3-testnet-statement-inspect.mjs";
import {verifyTestnetShardAccount} from "./v3-testnet-shard-proof.mjs";
import {getExactTransactionCellFromBlock} from "./v3-testnet-block-inclusion.mjs";
import {inspectVaultStorage} from "./v3-testnet-vault-state.mjs";

export function verifyVaultPostStateAtAuthenticatedTransaction({
 statementBoc,policy,expectedCodeHash,proof,local,
 now=Math.floor(Date.now()/1000)
}){
 const s=inspectTestnetStatementBoc(statementBoc,now);
 if(s.schemaVersion!==2||s.networkGlobalId!==-3||
    !Number.isSafeInteger(proof?.masterchainSeqno)||
    proof.masterchainSeqno<s.masterchainSeqno||
    proof.transactionLt===undefined||
    typeof proof.transactionHash!=="string"||
    !/^[0-9a-f]{64}$/.test(proof.transactionHash)||
    !local||![local.binary,local.config,local.blockFile,local.accountBocFile]
      .every(p=>typeof p==="string"&&isAbsolute(p)))
  throw Error("Pinned testnet account proof and absolute local files required");
 // A historical transaction can prove its post-state hash, but does not
 // independently authenticate the current shard-state root. Require an
 // explicit local Merkle account-state proof artifact before interpreting
 // the BOC as a live state snapshot. This remains a review-only adapter.
 if(typeof local.accountStateProofFile!=="string"||
    !isAbsolute(local.accountStateProofFile))
  throw Error("Authenticated shard-state Account Merkle proof artifact required");
 const anchor=verifyTestnetShardAccount({
  binary:local.binary,config:local.config,serverIndex:local.serverIndex??0,
  masterchainSeqno:proof.masterchainSeqno,
  masterchainRootHash:proof.masterchainRootHash,
  masterchainFileHash:proof.masterchainFileHash,
  shardBlock:proof.shardBlock,account:s.vault
 });
 if(anchor.masterchainProofVerified!==true||anchor.shardDescriptorChecked!==true||
    anchor.networkGlobalId!==-3)throw Error("Vault block not authenticated");
 const {transaction,transactionCell}=getExactTransactionCellFromBlock(
  readFileSync(local.blockFile),{
   account:s.vault,hash:proof.transactionHash,lt:proof.transactionLt,
   shardBlock:anchor.shardBlock
  }
 );
 const bytes=readFileSync(local.accountBocFile);
 if(bytes.length<1||bytes.length>8*1024*1024)
  throw Error("Vault account BOC size out of bounds");
 const roots=Cell.fromBoc(bytes);
 if(roots.length!==1||roots[0].isExotic)
  throw Error("One ordinary Vault Account root required");
 const committed=transaction.stateUpdate?.newHash;
 if(!Buffer.isBuffer(committed)||committed.length!==32||
    !roots[0].hash().equals(committed))
  throw Error("Vault Account BOC differs from authenticated transaction post-state");
 const accountSlice=roots[0].beginParse();
 const account=loadAccount(accountSlice);
 accountSlice.endParse();
 if(account.addr.toRawString()!==s.vault||
    account.storage.state.type!=="active"||
    !account.storage.state.state?.code||
    !account.storage.state.state?.data)
  throw Error("Vault account not active or address mismatch");
 const report=inspectVaultStorage({
  code:account.storage.state.state.code,
  data:account.storage.state.state.data,
  expectedCodeHash,statement:s,policy
 });
 if(report.storageMatched!==true||report.maySign!==false)
  throw Error("Vault storage mismatched authenticated transaction state");
 // Neither a transcript nor this historical transaction proves account
 // membership in the currently authenticated shard-state root.
 // Until an independent Merkle Account proof verifier is implemented,
 // do not promote the decoded snapshot to live signing authority.
 throw Error("CURRENT_SHARD_STATE_ACCOUNT_MERKLE_PROOF_NOT_IMPLEMENTED");
 // An authenticated transaction post-state does not prove that the same
 // account state is the latest state. A caller-supplied "latest" JSON
 // assertion cannot upgrade this historical proof into signing authority.
 if(proof.latestVaultStateVerified===true||
    proof.subsequentTransactionsExcluded===true||
    local.latestVaultStateVerified===true)
  throw Error("Untrusted latest-state assertion: authenticated current account proof required");

 return Object.freeze({
  statementHash:s.statementHash,vault:s.vault,
  transactionHash:transactionCell.hash().toString("hex"),
  authenticatedPostStateHash:committed.toString("hex"),
  masterchainBlock:anchor.masterchainBlock,
  authenticatedVaultStateAtTransaction:true,
  latestVaultStateVerified:false,
  subsequentTransactionsExcluded:false,
  ...report,
  authenticatedAccountState:true,
  maySign:false,mayBroadcast:false
 });
}
