// S08 F03: verify an exact TON Hashmap (MerkleProof) dictionary key/value.
// The expected root hash MUST originate from a separately authenticated shard
// state tree; a caller-supplied root is only a commitment, not chain finality.
// This module never releases signing or broadcasting.
import {Cell,Dictionary,Address} from "@ton/core";
import {verifyMerkleRootCommitment} from "./v3-testnet-merkle-root-commitment.mjs";

const HASH=/^[0-9a-f]{64}$/;
const RAW=/^0:[0-9a-f]{64}$/;

export function verifyMerkleDictionaryAccountKey({
 proofBoc,expectedRootHash,account,expectedValueHash,
 keyBits=256
}={}){
 if(!RAW.test(account??"")||!HASH.test(expectedValueHash??"")||
    keyBits!==256)
  throw Error("Exact 256-bit workchain-0 account and expected value hash required");
 const commitment=verifyMerkleRootCommitment({proofBoc,expectedRootHash});
 const roots=Cell.fromBoc(Buffer.from(proofBoc,"base64"));
 if(roots.length!==1||!roots[0].isExotic||roots[0].refs.length!==1)
  throw Error("Invalid MerkleProof dictionary root");
 // TON account dictionaries are keyed by the 256-bit address hash within
 // their shard. Dictionary.loadDirect rejects invalid/truncated Hashmap cells.
 // Exotic pruned branches unrelated to the requested key may remain opaque.
 const key=BigInt("0x"+Address.parseRaw(account).hash.toString("hex"));
 let dict;
 try{
  dict=Dictionary.loadDirect(Dictionary.Keys.BigUint(256),
    Dictionary.Values.Cell(),roots[0].refs[0]);
 }catch{
  throw Error("Account dictionary Merkle path cannot be decoded for the requested key");
 }
 const value=dict.get(key);
 if(!value||value.hash().toString("hex")!==expectedValueHash)
  throw Error("Requested account key or value hash is not contained in Merkle path");
 return Object.freeze({
  account,accountKeyHex:key.toString(16).padStart(64,"0"),
  accountValueHash:expectedValueHash,
  merkleRootHash:commitment.merkleRootHash,
  requestedAccountKeyMatched:true,
  requestedAccountValueMatched:true,
  trustedShardRootAuthenticated:false,
  currentShardMerkleMembershipVerified:false,
  latestVaultStateVerified:false,maySign:false,mayBroadcast:false
 });
}
