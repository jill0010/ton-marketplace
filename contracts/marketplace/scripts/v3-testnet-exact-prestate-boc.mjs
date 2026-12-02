// S08-F03-01: Offline structural inspection of an archived TON account BOC.
// IMPORTANT: Transaction.stateUpdate.oldHash commits to the OLD SHARD STATE,
// not directly to the account root Cell. Comparing these digests cannot
// authenticate an account BOC or establish an exact TVM replay prestate.
// Authentication requires a verified Merkle account-state path from the
// old shard state (plus the exact account identity and transaction boundary).
import {Cell} from "@ton/core";
import {createHash} from "node:crypto";
import {getExactTransactionCellFromBlock} from "./v3-testnet-block-inclusion.mjs";

export function verifyExactPrestateBoc(blockBytes,locator,accountBoc) {
 if(!Buffer.isBuffer(accountBoc)||accountBoc.length<1||accountBoc.length>8*1024*1024)
  throw Error("Missing bounded historical account BOC");
 const roots=Cell.fromBoc(accountBoc);
 if(roots.length!==1)throw Error("Historical account BOC requires one root");
 const {transaction,transactionCell}=getExactTransactionCellFromBlock(blockBytes,locator);
 const committedOldShardStateHash=transaction.stateUpdate?.oldHash;
 const committedNewShardStateHash=transaction.stateUpdate?.newHash;
 if(!Buffer.isBuffer(committedOldShardStateHash)||committedOldShardStateHash.length!==32||
    !Buffer.isBuffer(committedNewShardStateHash)||committedNewShardStateHash.length!==32)
  throw Error("Missing authenticated shard-state update commitments");
 return {
  networkGlobalId:-3,account:locator.account.toLowerCase(),
  dispatchTransactionHash:transactionCell.hash().toString("hex"),
  candidateAccountBocRootHash:roots[0].hash().toString("hex"),
  candidateAccountBocFileSha256:createHash("sha256").update(accountBoc).digest("hex"),
  committedOldShardStateHash:committedOldShardStateHash.toString("hex"),
  committedNewShardStateHash:committedNewShardStateHash.toString("hex"),
  // These are independent structures. Neither equality nor mismatch of
  // their hashes validates or rejects a historical account state.
  accountMerkleInOldShardStateVerified:false,
  exactPreTransactionAccountStateBocVerified:false,
  historicalC5PreimageRecovered:false,templateActionBindingVerified:false,
  independentSignerApproved:false,maySign:false,mayBroadcast:false
 };
}
