// S08-F03-01: Verify candidate pre-transaction Account BOC against the
// HASH_UPDATE Account commitment inside the authenticated dispatch transaction.
// NOTE: Block.state_update is MERKLE_UPDATE ShardState, but
// Transaction.state_update is HASH_UPDATE Account. Never conflate them.
// A matching Account root proves identity only; deterministic TVM replay
// still needs the exact inbound message, configuration and execution context.
import {Cell} from "@ton/core";
import {createHash} from "node:crypto";
import {getExactTransactionCellFromBlock} from "./v3-testnet-block-inclusion.mjs";

export function verifyExactPrestateBoc(blockBytes,locator,accountBoc) {
 if(!Buffer.isBuffer(accountBoc)||accountBoc.length<1||accountBoc.length>8*1024*1024)
  throw Error("Missing bounded historical Account BOC");
 const roots=Cell.fromBoc(accountBoc);
 if(roots.length!==1)throw Error("Historical Account BOC requires one root");
 const {transaction,transactionCell}=getExactTransactionCellFromBlock(blockBytes,locator);
 const committedOldAccountHash=transaction.stateUpdate?.oldHash;
 const committedNewAccountHash=transaction.stateUpdate?.newHash;
 if(!Buffer.isBuffer(committedOldAccountHash)||committedOldAccountHash.length!==32||
    !Buffer.isBuffer(committedNewAccountHash)||committedNewAccountHash.length!==32)
  throw Error("Missing authenticated Account HASH_UPDATE commitments");
 const actual=roots[0].hash().toString("hex");
 const expected=committedOldAccountHash.toString("hex");
 if(actual!==expected)throw Error("Candidate Account BOC root differs from authenticated transaction old Account hash");
 return {
  networkGlobalId:-3,account:locator.account.toLowerCase(),
  dispatchTransactionHash:transactionCell.hash().toString("hex"),
  preTransactionAccountHash:expected,
  postTransactionAccountHash:committedNewAccountHash.toString("hex"),
  preTransactionAccountBocFileSha256:createHash("sha256").update(accountBoc).digest("hex"),
  exactPreTransactionAccountStateBocVerified:true,
  replayExecutionContextVerified:false,historicalC5PreimageRecovered:false,
  templateActionBindingVerified:false,independentSignerApproved:false,
  maySign:false,mayBroadcast:false
 };
}
