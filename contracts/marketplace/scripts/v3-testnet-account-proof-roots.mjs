// Read-only adapter for native liteServer.accountState proof bytes.
// Splitting roots does not authenticate them or authorize signing.
import {Cell} from "@ton/core";
import {verifyShardBlockVaultBinding} from "./v3-testnet-shard-block-vault-binding.mjs";

export function splitAccountProofRoots(proof){
 if(!Buffer.isBuffer(proof)||proof.length===0||proof.length>8*1024*1024)
  throw Error("Bounded native account proof bytes required");
 const roots=Cell.fromBoc(proof);
 if(roots.length!==2||roots.some(c=>!c.isExotic||c.type!==3||c.refs.length!==1))
  throw Error("Exactly two native MerkleProof roots required");
 return {
  blockProofBoc:roots[0].toBoc().toString("base64"),
  shardStateProofBoc:roots[1].toBoc().toString("base64")
 };
}
export function verifyNativeAccountProof({proof,...pins}){
 const roots=splitAccountProofRoots(proof);
 return verifyShardBlockVaultBinding({...pins,...roots});
}
