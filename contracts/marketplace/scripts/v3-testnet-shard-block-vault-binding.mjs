// Bind a TON Block's MerkleUpdate new state to a Vault account proof.
// The block ID must be authenticated separately by the local chain verifier.
import {Cell} from "@ton/core";
import {parseLiteBlockId} from "./v3-testnet-shard-proof.mjs";
import {verifyMerkleRootCommitment} from "./v3-testnet-merkle-root-commitment.mjs";
import {verifyVaultShardStateMerklePath} from "./v3-testnet-shard-state-account-path.mjs";

export function verifyShardBlockVaultBinding({shardBlock,blockProofBoc,shardStateProofBoc,networkGlobalId=-3,...pins}={}){
 if(![-3,-239].includes(networkGlobalId))throw Error("Unsupported Vault shard proof network");
 const id=parseLiteBlockId(shardBlock,0);
 const match=/^\(0,([0-9A-F]{16}),(\d+)\):([0-9A-F]{64}):[0-9A-F]{64}$/.exec(id);
 verifyMerkleRootCommitment({proofBoc:blockProofBoc,expectedRootHash:match[3].toLowerCase()});
 const block=Cell.fromBoc(Buffer.from(blockProofBoc,"base64"))[0].refs[0];
 if(block.isExotic)throw Error("Pruned Block");
 const s=block.beginParse();
 if(s.loadUint(32)!==0x11ef55aa||s.loadInt(32)!==networkGlobalId)throw Error("Not a testnet Block");
 const info=s.loadRef();
 s.loadRef();
 const update=s.loadRef();
 s.loadRef();
 s.endParse();
 if(info.isExotic)throw Error("Pruned BlockInfo");
 const i=info.beginParse();
 if(i.loadUint(32)!==0x9bc7a987)throw Error("Invalid BlockInfo");
 i.loadUint(32);
 if(!i.loadBit())throw Error("Masterchain BlockInfo not allowed");
 i.skip(7);
 const flags=i.loadUint(8);
 if(flags>1||i.loadUint(32)!==Number(match[2]))throw Error("BlockInfo height mismatch");
 i.loadUint(32);
 if(i.loadUint(2)!==0)throw Error("Invalid ShardIdent");
 const prefixBits=i.loadUint(6),wc=i.loadInt(32),prefix=i.loadUintBig(64);
 if(prefixBits>60||wc!==0)throw Error("Invalid shard identity");
 const marker=1n<<BigInt(63-prefixBits);
 if((prefix & ((marker<<1n)-1n))!==0n||(prefix|marker)!==BigInt("0x"+match[1]))throw Error("Shard prefix mismatch");
 if(!update.isExotic||update.bits.length!==552||update.refs.length!==2)throw Error("Missing MerkleUpdate");
 const u=update.beginParse(true);
 if(u.loadUint(8)!==4)throw Error("Wrong MerkleUpdate type");
 const oldHash=u.loadBuffer(32),newHash=u.loadBuffer(32);
 const oldDepth=u.loadUint(16),newDepth=u.loadUint(16);
 const oldState=u.loadRef(),newState=u.loadRef();u.endParse();
 if(!oldHash.equals(oldState.hash(0))||!newHash.equals(newState.hash(0))||oldDepth!==oldState.depth(0)||newDepth!==newState.depth(0))throw Error("Invalid state update commitment");
 const account=verifyVaultShardStateMerklePath({...pins,networkGlobalId,shardStateProofBoc,expectedShardSeqno:Number(match[2]),expectedShardStateRootHash:newHash.toString("hex")});
 return Object.freeze({...account,networkGlobalId,shardBlock:id,blockToStateRootVerified:true,authenticatedShardBlockStateRoot:false,maySign:false,mayBroadcast:false});
}
