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


// Production TON ShardAccounts is HashmapAugE 256 ShardAccount DepthBalanceInfo, not Hashmap 256
// ^Cell. Each ShardAccount leaf encodes account:^Account,
// last_trans_hash:bits256 and last_trans_lt:uint64. Reconstruct the raw
// Account Cell after consuming its enclosing account$1 tag so its digest can
// be compared with a separately authenticated Account BOC.
import {beginCell,loadAccount,storeAccount,loadDepthBalanceInfo} from "@ton/core";

export function verifyShardAccountMerkleEntry({
 proofBoc,expectedDictionaryRootHash,account,
 expectedAccountHash,expectedLastTransactionHash,expectedLastTransactionLt
}={}){
 if(!RAW.test(account??"")||
    !HASH.test(expectedAccountHash??"")||
    !HASH.test(expectedLastTransactionHash??"")||
    typeof expectedLastTransactionLt!=="string"||
    !/^(0|[1-9][0-9]{0,19})$/.test(expectedLastTransactionLt))
  throw Error("Exact Vault identity, Account hash and transaction pin required");
 const lt=BigInt(expectedLastTransactionLt);
 if(lt<1n||lt>=(1n<<64n))throw Error("Invalid pinned transaction LT");
 const commitment=verifyMerkleRootCommitment({
  proofBoc,expectedRootHash:expectedDictionaryRootHash
 });
 const proof=Cell.fromBoc(Buffer.from(proofBoc,"base64"))[0];
 const key=BigInt("0x"+Address.parseRaw(account).hash.toString("hex"));
 const shardAccountCodec={
  parse(slice){
   const depthBalance=loadDepthBalanceInfo(slice);
   if(depthBalance.splitDepth>30)throw Error("Invalid augmented account split depth");
   const ref=slice.loadRef();
   const transactionHash=slice.loadUintBig(256);
   const transactionLt=slice.loadUintBig(64);
   slice.endParse();
   if(ref.isExotic)throw Error("Pruned requested Account reference");
   const content=ref.beginParse();
   if(!content.loadBit())throw Error("Requested ShardAccount has no Account data");
   const decoded=loadAccount(content);
   content.endParse();
   return {decoded,transactionHash,transactionLt};
  },
  serialize(){throw Error("Read-only ShardAccount codec");}
 };
 let dict;
 try{
  dict=Dictionary.loadDirect(Dictionary.Keys.BigUint(256),shardAccountCodec,proof.refs[0]);
 }catch(error){
  throw Error("Cannot decode authenticated-format ShardAccount Merkle path: "+error.message);
 }
 const leaf=dict.get(key);
 if(!leaf||leaf.decoded.addr.toRawString()!==account||
    leaf.decoded.storage.state.type!=="active")
  throw Error("Requested active Vault Account missing from ShardAccounts proof");
 const actualAccountHash=beginCell().store(storeAccount(leaf.decoded))
   .endCell().hash().toString("hex");
 if(actualAccountHash!==expectedAccountHash)
  throw Error("ShardAccount leaf Account hash differs from pinned Account BOC");
 if(leaf.transactionHash.toString(16).padStart(64,"0")!==expectedLastTransactionHash||
    leaf.transactionLt!==lt)
  throw Error("ShardAccount last transaction identity mismatch");
 return Object.freeze({
  account,accountKeyHex:key.toString(16).padStart(64,"0"),
  accountHash:actualAccountHash,
  lastTransactionHash:expectedLastTransactionHash,
  lastTransactionLt:expectedLastTransactionLt,
  dictionaryRootCommitmentMatched:commitment.merkleRootCommitmentMatched,
  shardAccountLeafMatched:true,
  chainRootAuthenticated:false,
  shardStateToDictionaryPathVerified:false,
  latestVaultStateVerified:false,maySign:false,mayBroadcast:false
 });
}
