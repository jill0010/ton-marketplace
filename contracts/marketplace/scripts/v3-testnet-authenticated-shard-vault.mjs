// S08-05 F03: bind a TON shard-block / Vault Account proof to a locally
// verified TESTNET Masterchain -> shard descriptor, using the SHA256-pinned
// official Lite Client and the hard-pinned Masterchain checkpoint.
//
// Untrusted JSON booleans, transcripts and BOCs cannot bypass the local
// verifier. This is not a freshness proof and NEVER authorizes a signature.
import {parseLiteBlockId,verifyTestnetShardAccount}
 from "./v3-testnet-shard-proof.mjs";
import {verifyShardBlockVaultBinding}
 from "./v3-testnet-shard-block-vault-binding.mjs";
import {readAuthenticatedTestnetHead}
 from "./v3-testnet-current-head-anchor.mjs";

const HASH=/^[0-9a-f]{64}$/;
const VAULT=/^0:[0-9a-f]{64}$/;
export function verifyLocallyAnchoredTestnetVaultShard({
 binary,config,serverIndex=0,
 masterchainSeqno,masterchainRootHash,masterchainFileHash,
 shardBlock,blockProofBoc,shardStateProofBoc,
 account,expectedAccountHash,expectedCodeHash,
 expectedLastTransactionHash,expectedLastTransactionLt
}={}){
 if(!VAULT.test(account??"")||
    !Number.isInteger(masterchainSeqno)||masterchainSeqno<1||
    masterchainSeqno>4294967295||
    !HASH.test(masterchainRootHash??"")||
    !HASH.test(masterchainFileHash??"")||
    !HASH.test(expectedAccountHash??"")||
    !HASH.test(expectedCodeHash??"")||
    !HASH.test(expectedLastTransactionHash??"")||
    !/^[1-9][0-9]{0,19}$/.test(expectedLastTransactionLt??""))
  throw Error("Exact testnet Vault and Masterchain/transaction pins required");
 const expectedShardBlock=parseLiteBlockId(shardBlock,0);
 const expectedMc="(-1,8000000000000000,"+masterchainSeqno+"):"+
  masterchainRootHash.toUpperCase()+":"+masterchainFileHash.toUpperCase();
 // Verify that the local freshly observed, checkpoint-authenticated Masterchain
 // head is EXACTLY the height/hash/file referenced by this Vault proof.
 // A historical valid MC proof by itself cannot establish a fresh state.
 const observed=readAuthenticatedTestnetHead({
  binary,config,serverIndex,minSeqno:masterchainSeqno
 });
 if(observed.networkGlobalId!==-3||
    observed.observedMasterchainHeadAuthenticated!==true||
    observed.masterchainBlock!==expectedMc||
    observed.maySign!==false||observed.mayBroadcast!==false)
  throw Error("Vault proof does not match freshly authenticated testnet MC head");

 // This invokes the local official Lite Client. It checks the binary hash,
 // proves the Masterchain block from the fixed checkpoint and checks the
 // exact getaccount account / shard descriptor against that block.
 const anchored=verifyTestnetShardAccount({
  binary,config,serverIndex,masterchainSeqno,masterchainRootHash,
  masterchainFileHash,shardBlock:expectedShardBlock,account
 });
 const mc=parseLiteBlockId(anchored.masterchainBlock,-1);
 if(anchored.networkGlobalId!==-3||
    anchored.masterchainProofVerified!==true||
    anchored.shardDescriptorChecked!==true||
    anchored.shardBlock!==expectedShardBlock||
    anchored.account!==account||
    anchored.maySign!==false||mc!==expectedMc)
  throw Error("Local Lite Client did not authenticate exact shard descriptor");
 const path=verifyShardBlockVaultBinding({
  shardBlock:expectedShardBlock,blockProofBoc,shardStateProofBoc,
  account,expectedAccountHash,expectedCodeHash,
  expectedLastTransactionHash,expectedLastTransactionLt
 });
 if(path.shardBlock!==expectedShardBlock||
    path.networkGlobalId!==-3||
    path.blockToStateRootVerified!==true||
    path.shardStateToAccountDictionaryPathVerified!==true||
    path.account!==account||path.accountHash!==expectedAccountHash||
    path.codeHash!==expectedCodeHash||
    path.maySign!==false||path.mayBroadcast!==false)
  throw Error("Vault Merkle path does not match authenticated shard block");
 return Object.freeze({
  ...path,masterchainBlock:mc,
  authenticatedShardBlockIdentity:true,
  locallyVerifiedMasterchainToShardDescriptor:true,
  locallyVerifiedBlockToVaultAccountPath:true,
  observedMasterchainHeadAuthenticated:true,
  proofBoundToObservedMasterchainHead:true,
  authenticatedShardBlockStateRoot:true,
  proofIsCurrent:false,
  independentlyAuthenticatedCurrentShardAccount:false,
  latestVaultStateVerified:false,subsequentTransactionsExcluded:false,
  maySign:false,mayBroadcast:false
 });
}
