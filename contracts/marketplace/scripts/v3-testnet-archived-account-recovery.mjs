// S08-F03: Inspect the authenticated historical shard block DAG for a full
// pre-dispatch Account Cell. This only uses already archived TESTNET BOC bytes.
// Finding a hash in a pruned/exotic cell is NOT recovering the full Account.
import {Cell} from "@ton/core";
import {getExactTransactionCellFromBlock} from "./v3-testnet-block-inclusion.mjs";
import {verifyExactPrestateBoc} from "./v3-testnet-exact-prestate-boc.mjs";

export function recoverPreDispatchAccountFromBlock(blockBytes,locator,{maxCells=200000}={}){
 if(!Number.isSafeInteger(maxCells)||maxCells<1||maxCells>200000)throw Error("Invalid bounded inspection limit");
 const {transaction}=getExactTransactionCellFromBlock(blockBytes,locator);
 const target=transaction.stateUpdate.oldHash.toString("hex");
 const roots=Cell.fromBoc(blockBytes);
 if(roots.length!==1)throw Error("Expected exactly one authenticated block root");
 const stack=[roots[0]],seen=new Set();
 let ordinaryMatches=0,exoticMatches=0,accountBoc=null,proof=null;
 while(stack.length){
  const cell=stack.pop();
  if(seen.has(cell))continue;
  seen.add(cell);
  if(seen.size>maxCells)throw Error("Block cell traversal exceeds bound");
  if(cell.hash().toString("hex")===target){
   if(cell.isExotic)exoticMatches++;
   else {
    ordinaryMatches++;
    if(!accountBoc){
     const candidate=cell.toBoc();
     const result=verifyExactPrestateBoc(blockBytes,locator,candidate);
     if(result.exactPreTransactionAccountStateBocVerified!==true||result.maySign!==false)
      throw Error("Unsafe recovered account proof result");
     accountBoc=candidate;proof=result;
    }
   }
  }
  for(const ref of cell.refs)stack.push(ref);
 }
 return {report:{
  networkGlobalId:-3,dispatchOldAccountHash:target,visitedBlockCells:seen.size,
  ordinaryMatchingAccountRootCount:ordinaryMatches,exoticMatchingHashCount:exoticMatches,
  fullAccountBocFoundInArchivedBlock:accountBoc!==null,
  exactPreTransactionAccountStateBocVerified:proof?.exactPreTransactionAccountStateBocVerified===true,
  replayExecutionContextVerified:false,historicalC5PreimageRecovered:false,
  templateActionBindingVerified:false,maySign:false,mayBroadcast:false
 },accountBoc};
}
