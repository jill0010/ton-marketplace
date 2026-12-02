// S08-F03-01: fail-closed comparison of candidate historical Account BOC
// against the pre-transaction account hash committed in the authenticated
// dispatch transaction. No replay, custody verification or signing.
import {Cell} from "@ton/core";
import {createHash} from "node:crypto";
import {getExactTransactionCellFromBlock} from "./v3-testnet-block-inclusion.mjs";
const HASH=/^[0-9a-f]{64}$/i;
export function verifyExactPrestateBoc(blockBytes,locator,accountBoc) {
 if(!Buffer.isBuffer(accountBoc)||accountBoc.length<1||accountBoc.length>8*1024*1024)
  throw Error("Missing bounded historical account BOC");
 const accountRoots=Cell.fromBoc(accountBoc);
 if(accountRoots.length!==1)throw Error("Historical account BOC requires one root");
 const {transaction,transactionCell}=getExactTransactionCellFromBlock(blockBytes,locator);
 const committed=transaction.stateUpdate?.oldHash;
 if(!Buffer.isBuffer(committed)||committed.length!==32)throw Error("Missing committed old account state hash");
 const actual=accountRoots[0].hash().toString("hex");
 const expected=committed.toString("hex");
 if(!HASH.test(actual)||actual!==expected)throw Error("Candidate account BOC does not match authenticated pre-transaction state hash");
 const newHash=transaction.stateUpdate?.newHash;
 const fingerprint=createHash("sha256").update(accountBoc).digest("hex");
 return {networkGlobalId:-3,account:locator.account.toLowerCase(),
  dispatchTransactionHash:transactionCell.hash().toString("hex"),preTransactionAccountStateHash:expected,
  preTransactionAccountBocFileSha256:fingerprint,
  postTransactionAccountStateHash:newHash.toString("hex"),
  exactPreTransactionAccountStateBocVerified:true,
  historicalC5PreimageRecovered:false,templateActionBindingVerified:false,
  independentSignerApproved:false,maySign:false,mayBroadcast:false};
}
