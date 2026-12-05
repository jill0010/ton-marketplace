// Testnet full-block inclusion: authenticate bytes against BOTH block hashes,
// then follow the TL-B account and transaction augmented dictionary keys.
// The exact shard ID must independently be authenticated by an MC proof.
import {Cell,loadCurrencyCollection,loadTransaction} from "@ton/core";
import {createHash} from "node:crypto";
import {validateTransactionLocator} from "./v3-testnet-transaction-path.mjs";
import {assertExactNetworkTransactionCell} from "./v3-testnet-transaction-cell.mjs";

// HashmapAug leaf stores augmentation first and the value second; fork
// stores both children followed by their augmented CurrencyCollection.
// Reject nonexistent keys and reject leftover malformed bit paths.
function augmentedLeaf(slice,key,bits,readValue) {
 let offset=0;
 for(;;) {
  let len,repeated=null;
  if(!slice.loadBit()){
   len=0;while(slice.loadBit()){if(++len>bits)throw Error("Invalid short dictionary label");}
  } else {
   const same=slice.loadBit();
   if(same)repeated=slice.loadBit();
   len=slice.loadUint(Math.ceil(Math.log2(bits+1)));
  }
  if(len>bits)throw Error("Invalid augmented dictionary label");
  for(let i=0;i<len;i++) {
   const value=repeated===null?slice.loadBit():repeated;
   if(value!==(key[offset++]==="1"))throw Error("Dictionary key absent");
  }
  bits-=len;
  if(bits===0) {
   loadCurrencyCollection(slice); // augmentation is before the leaf value
   return readValue(slice);
  }
  const left=slice.loadRef(),right=slice.loadRef();
  loadCurrencyCollection(slice); // internal fork augmentation
  slice=(key[offset++]==="1"?right:left).beginParse();
  bits--;
 }
}

export function getExactTransactionCellFromBlock(blockBytes,options){
 const networkGlobalId=options?.networkGlobalId??-3;
 if(![-3,-239].includes(networkGlobalId))throw Error("Unsupported block network");
 const loc=validateTransactionLocator(options);
 const [,rootHash,fileHash]=loc.shardBlock.split(":");
 if(!Buffer.isBuffer(blockBytes)||blockBytes.length===0||blockBytes.length>32*1024*1024)throw Error("Invalid block bytes");
 if(createHash("sha256").update(blockBytes).digest("hex")!==fileHash.toLowerCase())throw Error("Block file hash mismatch");
 const roots=Cell.fromBoc(blockBytes);
 if(roots.length!==1||roots[0].hash().toString("hex")!==rootHash.toLowerCase())throw Error("Block root hash mismatch");
 const b=roots[0].beginParse();
 // block#11ef55aa global_id:int32 info:^BlockInfo
 // value_flow:^ValueFlow state_update:^(MERKLE_UPDATE ShardState) extra:^BlockExtra
 if(b.loadUint(32)!==0x11ef55aa||b.loadInt(32)!==networkGlobalId)throw Error("Block network mismatch");
 b.loadRef();b.loadRef();b.loadRef();
 const extra=b.loadRef().beginParse();
 // block_extra: in_msg_descr:^... out_msg_descr:^... account_blocks:^...
 extra.loadRef();extra.loadRef();
 const accounts=extra.loadRef().beginParse();
 if(!accounts.loadBit())throw Error("Empty account blocks");
 const key=BigInt("0x"+loc.account.slice(2)).toString(2).padStart(256,"0");
 const tx=augmentedLeaf(accounts.loadRef().beginParse(),key,256,a=>{
   // acc_trans#5 account_addr:bits256 transactions:(HashmapAug 64 ...)
   if(a.loadUint(4)!==5||a.loadUintBig(256)!==BigInt("0x"+loc.account.slice(2)))
     throw Error("Account block mismatch");
   return augmentedLeaf(a,BigInt(loc.lt).toString(2).padStart(64,"0"),64,t=>t.loadRef());
 });
 const result=assertExactNetworkTransactionCell(tx.toBoc().toString("base64"),loc,networkGlobalId);
 if(result.networkGlobalId!==networkGlobalId||result.transactionCellIdentityMatches!==true)
  throw Error("Block transaction identity mismatch");
 return {networkGlobalId,transactionCell:tx,locator:loc,transaction:loadTransaction(tx.beginParse())};
}

export function verifyExactTransactionInBlock(blockBytes,options){
 const {transactionCell,locator:loc}=getExactTransactionCellFromBlock(blockBytes,options);
 const networkGlobalId=options?.networkGlobalId??-3;
 const result=assertExactNetworkTransactionCell(transactionCell.toBoc().toString("base64"),loc,networkGlobalId);
 return {...result,shardBlock:loc.shardBlock,transactionIncludedInExactBlock:true,
  cryptographicTransactionInclusionVerified:false,maySign:false};
}
