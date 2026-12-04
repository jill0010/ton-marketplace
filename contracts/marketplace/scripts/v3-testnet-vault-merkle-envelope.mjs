// S08 F03: validate the actual TON LiteServer account-state proof envelope.
// This is NOT a complete Merkle path verifier: a Merkle proof must be checked
// against an authenticated shard state root and the exact account dictionary key.
// Never accept relay-provided "verified" booleans as proof.
import {Cell} from "@ton/core";
import {inspectTestnetStatementBoc} from "./v3-testnet-statement-inspect.mjs";
import {verifyMerkleRootCommitment} from "./v3-testnet-merkle-root-commitment.mjs";

const HEX=/^[0-9a-f]{64}$/;
const MAX_BOC_BYTES=8*1024*1024;
function boundedBoc(value,label){
 if(typeof value!=="string"||value.length<8||value.length>MAX_BOC_BYTES*2||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(value))
  throw Error("Missing bounded "+label+" BOC");
 const bytes=Buffer.from(value,"base64");
 if(bytes.length<4||bytes.length>MAX_BOC_BYTES||bytes.toString("base64")!==value)
  throw Error("Noncanonical or oversized "+label+" BOC");
 const roots=Cell.fromBoc(bytes);
 if(roots.length!==1)throw Error("Exactly one "+label+" root required");
 return roots[0];
}

export function inspectVaultMerkleProofEnvelope({
 statementBoc,accountProofBoc,shardProofBoc,
 expectedAccountRootHash,expectedShardRootHash,
 masterchainBlock,shardBlock,
 now=Math.floor(Date.now()/1000)
}={}){
 const s=inspectTestnetStatementBoc(statementBoc,now);
 if(s.schemaVersion!==2||s.networkGlobalId!==-3)
  throw Error("Schema-2 TON testnet required");
 if(!/^\(-1,8000000000000000,\d+\):[0-9a-f]{64}:[0-9a-f]{64}$/i.test(masterchainBlock??"")||
    !/^\(0,[0-9a-f]{16},\d+\):[0-9a-f]{64}:[0-9a-f]{64}$/i.test(shardBlock??""))
  throw Error("Exact Masterchain and shard block identities required");
 const accountRoot=boundedBoc(accountProofBoc,"account proof");
 const shardRoot=boundedBoc(shardProofBoc,"shard proof");
 // A TON Merkle proof is an exotic root (tag 3). Hash equality to a
 // separately obtained root is insufficient without a trusted chain anchor.
 if(!accountRoot.isExotic||accountRoot.bits.length!==280||
    accountRoot.refs.length!==1||accountRoot.beginParse(true).loadUint(8)!==3)
  throw Error("TON exotic account Merkle proof required");
 if(!shardRoot.isExotic||shardRoot.bits.length!==280||
    shardRoot.refs.length!==1||shardRoot.beginParse(true).loadUint(8)!==3)
  throw Error("TON exotic shard Merkle proof required");
 const accountCommitment=verifyMerkleRootCommitment({
  proofBoc:accountProofBoc,expectedRootHash:expectedAccountRootHash
 });
 const shardCommitment=verifyMerkleRootCommitment({
  proofBoc:shardProofBoc,expectedRootHash:expectedShardRootHash
 });
 const includedAccountRootHash=accountCommitment.merkleRootHash;
 const includedShardRootHash=shardCommitment.merkleRootHash;
 if(!HEX.test(includedAccountRootHash)||!HEX.test(includedShardRootHash))
  throw Error("Malformed proof root");
 return Object.freeze({
  networkGlobalId:-3,statementHash:s.statementHash,account:s.vault,
  masterchainBlock,shardBlock,
  accountProofRootHash:includedAccountRootHash,
  shardProofRootHash:includedShardRootHash,
  proofBytesWellFormed:true,
  suppliedRootCommitmentsMatched:true,
  independentlyAuthenticatedRootHashes:false,
  verifiedMasterchainToShardRoot:false,
  verifiedAccountDictionaryMembership:false,
  currentShardMerkleMembershipVerified:false,
  latestVaultStateVerified:false,subsequentTransactionsExcluded:false,
  maySign:false,mayBroadcast:false
 });
}
