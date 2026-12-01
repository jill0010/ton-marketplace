// Testnet full-block inclusion: authenticate bytes against BOTH block hashes,
// then follow the TL-B account and transaction augmented dictionary keys.
// Caller must independently authenticate the exact shard descriptor first.
import {Cell,loadCurrencyCollection} from "@ton/core";
import {createHash} from "node:crypto";
import {validateTransactionLocator} from "./v3-testnet-transaction-path.mjs";
import {assertExactTestnetTransactionCell} from "./v3-testnet-transaction-cell.mjs";
function lookup(slice,key,n){
 let offset=0;
 for(;;){
  let len, repeated=null;
  if(!slice.loadBit()){
   len=0;while(slice.loadBit()){if(++len>n)throw Error("Invalid short label");}
  }else{
   const same=slice.loadBit();if(same)repeated=slice.loadBit();
   len=slice.loadUint(Math.ceil(Math.log2(n+1)));
  }
  if(len>n)throw Error("Invalid dictionary label");
  for(let i=0;i<len;i++)if((repeated===null?slice.loadBit():repeated)!==(key[offset++]==="1"))throw Error("Dictionary key absent");
  n-=len;
  if(n===0){loadCurrencyCollection(slice);return slice;}
  const left=slice.loadRef(),right=slice.loadRef();
  slice=(key[offset++]==="1"?right:left).beginParse();n--;
 }
}
export function verifyExactTransactionInBlock(blockBytes,options){
 const loc=validateTransactionLocator(options);
 const [,rootHash,fileHash]=loc.shardBlock.split(":");
 if(!Buffer.isBuffer(blockBytes)||blockBytes.length>32*1024*1024)throw Error("Invalid block bytes");
 if(createHash("sha256").update(blockBytes).digest("hex")!==fileHash.toLowerCase())throw Error("Block file hash mismatch");
 const roots=Cell.fromBoc(blockBytes);
 if(roots.length!==1||roots[0].hash().toString("hex")!==rootHash.toLowerCase())throw Error("Block root hash mismatch");
 const b=roots[0].beginParse();
 if(b.loadUint(32)!==0x11ef55aa||b.loadInt(32)!==-3)throw Error("Not a testnet block");
 b.loadRef();b.loadRef();b.loadRef();
 const extra=b.loadRef().beginParse();
 extra.loadRef();extra.loadRef();
 const accounts=extra.loadRef().beginParse();
 if(!accounts.loadBit())throw Error("Empty account blocks");
 const key=BigInt("0x"+loc.account.slice(2)).toString(2).padStart(256,"0");
 const a=lookup(accounts.loadRef().beginParse(),key,256);
 if(a.loadUint(4)!==5||a.loadUintBig(256)!==BigInt("0x"+loc.account.slice(2)))throw Error("Account block mismatch");
 const tx=lookup(a,BigInt(loc.lt).toString(2).padStart(64,"0"),64).loadRef();
 const result=assertExactTestnetTransactionCell(tx.toBoc().toString("base64"),loc);
 return {...result,shardBlock:loc.shardBlock,transactionIncludedInExactBlock:true,cryptographicTransactionInclusionVerified:false,maySign:false};
}
