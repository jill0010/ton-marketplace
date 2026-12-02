// S08-F03-01 read-only extraction of authenticated historical refund dispatch
// transaction predecessor and account state-update identity.
// A previous Masterchain-height account snapshot is NOT automatically the
// pre-transaction state. These hashes are evidence locators, not replay inputs.
import {readFileSync} from "node:fs";
import {getExactTransactionCellFromBlock} from "./v3-testnet-block-inclusion.mjs";
const SHA=/^[0-9a-f]{64}$/i;
const MAX_UINT64=(1n<<64n)-1n;
function hex256(n,label) {
 if(typeof n!=="bigint"||n<0n||n>=(1n<<256n))throw Error("Invalid "+label);
 return n.toString(16).padStart(64,"0");
}
export function inspectRefundDispatchPrestate(blockBytes,{account,lt,hash,shardBlock}) {
 const {transactionCell,transaction}=getExactTransactionCellFromBlock(blockBytes,{account,lt,hash,shardBlock});
 if(transaction.lt!==BigInt(lt)||transactionCell.hash().toString("hex")!==hash.toLowerCase())
  throw Error("Dispatch transaction locator mismatch");
 if(transaction.description?.type!=="generic"||transaction.description.aborted!==false||
    transaction.description.actionPhase?.success!==true)
  throw Error("Historical dispatch action was not successful");
 const prevLt=transaction.prevTransactionLt;
 const prevHash=hex256(transaction.prevTransactionHash,"previous transaction hash");
 if(typeof prevLt!=="bigint"||prevLt<0n||prevLt>MAX_UINT64||prevLt>=transaction.lt)
  throw Error("Invalid predecessor LT");
 if((prevLt===0n)!==(/^0{64}$/.test(prevHash)))
  throw Error("Previous transaction hash/LT presence mismatch");
 const oldHash=transaction.stateUpdate?.oldHash;
 const newHash=transaction.stateUpdate?.newHash;
 if(!Buffer.isBuffer(oldHash)||oldHash.length!==32||
    !Buffer.isBuffer(newHash)||newHash.length!==32)throw Error("Missing state-update commitments");
 const actionHash=transaction.description.actionPhase.actionListHash;
 if(typeof actionHash!=="bigint"||actionHash<=0n||actionHash>=(1n<<256n))
  throw Error("Missing action-list hash commitment");
 const result={
  networkGlobalId:-3,shardBlock,
  account:account.toLowerCase(),dispatchTransactionLt:transaction.lt.toString(),
  dispatchTransactionHash:transactionCell.hash().toString("hex"),
  previousTransactionLt:prevLt.toString(),previousTransactionHash:prevHash,
  previousTransactionPresent:prevLt!==0n,
  preTransactionAccountStateHash:oldHash.toString("hex"),
  postTransactionAccountStateHash:newHash.toString("hex"),
  committedActionListHash:hex256(actionHash,"action list hash"),
  exactTransactionLocatedInPinnedBlock:true,
  exactPreTransactionAccountStateBocVerified:false,
  historicalC5PreimageRecovered:false,templateActionBindingVerified:false,
  maySign:false,mayBroadcast:false
 };
 if(result.preTransactionAccountStateHash===result.postTransactionAccountStateHash)
  throw Error("No observed account state transition; manual archival review required");
 return result;
}
export function inspectRefundDispatchPrestateFile(filePath,locator) {
 if(typeof filePath!=="string"||!filePath.startsWith("/"))throw Error("Absolute archival shard block path required");
 if(!SHA.test(locator?.hash??""))throw Error("Invalid dispatch transaction digest");
 return inspectRefundDispatchPrestate(readFileSync(filePath),locator);
}
