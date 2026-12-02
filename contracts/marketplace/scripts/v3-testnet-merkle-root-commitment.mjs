// TON exotic MerkleProof (type 3) root-hash commitment verifier.
// The supplied expectedRootHash MUST be independently authenticated by the
// calling chain verifier. Matching a relay-provided hash alone is NOT chain
// inclusion, account-key membership, freshness, or signing authorization.
import {Cell} from "@ton/core";

const HASH=/^[0-9a-f]{64}$/;
const LIMIT=8*1024*1024;

export function verifyMerkleRootCommitment({proofBoc,expectedRootHash}={}){
 if(!HASH.test(expectedRootHash??""))
  throw Error("A pinned 32-byte expected Merkle root hash is required");
 if(typeof proofBoc!=="string"||proofBoc.length<8||
    proofBoc.length>Math.ceil(LIMIT/3)*4+4||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(proofBoc))
  throw Error("Missing bounded Merkle proof BOC");
 const bytes=Buffer.from(proofBoc,"base64");
 if(bytes.length<4||bytes.length>LIMIT||bytes.toString("base64")!==proofBoc)
  throw Error("Noncanonical Merkle proof BOC");
 const roots=Cell.fromBoc(bytes);
 if(roots.length!==1)throw Error("Exactly one Merkle proof root required");
 const root=roots[0];
 if(!root.isExotic||root.bits.length!==280||root.refs.length!==1)
  throw Error("TON exotic MerkleProof type 3 with one reference required");
 // beginParse(true) permits reading the outer exotic cell. TON core validates
 // its self-committed reference hash/depth during Cell.fromBoc.
 const slice=root.beginParse(true);
 const tag=slice.loadUint(8),committed=slice.loadBuffer(32);
 const depth=slice.loadUint(16);
 const referencedRoot=slice.loadRef();
 slice.endParse();
 if(!referencedRoot.hash(0).equals(root.refs[0].hash(0)))
  throw Error("MerkleProof reference identity changed");
 if(tag!==3||depth!==root.refs[0].depth(0)||
    !committed.equals(root.refs[0].hash(0)))
  throw Error("Malformed TON MerkleProof hash or depth");
 const actual=committed.toString("hex");
 if(actual!==expectedRootHash)
  throw Error("MerkleProof does not match expected root hash");
 return Object.freeze({
  merkleRootHash:actual,proofCellHash:root.hash().toString("hex"),
  proofDepth:depth,merkleRootCommitmentMatched:true,
  chainRootAuthenticated:false,accountDictionaryMembershipVerified:false,
  latestVaultStateVerified:false,maySign:false,mayBroadcast:false
 });
}
