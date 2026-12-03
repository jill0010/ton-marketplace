// S08 F03: verify the Vault ShardAccount through a MerkleProof of a
// ShardStateUnsplit root. This binds an actual account dictionary entry to
// a specified shard-state root commitment. The expected shard-state root MUST
// still be authenticated by an independent, trusted TESTNET shard-block proof.
// A caller-provided hash alone never grants signing or broadcasting authority.
import {Address,beginCell,Cell,loadShardStateUnsplit,storeAccount}
 from "@ton/core";
import {verifyMerkleRootCommitment} from "./v3-testnet-merkle-root-commitment.mjs";

const RAW=/^0:[0-9a-f]{64}$/;
const HASH=/^[0-9a-f]{64}$/;
const UINT64=/^(0|[1-9][0-9]{0,19})$/;

export function verifyVaultShardStateMerklePath({
 shardStateProofBoc,expectedShardStateRootHash,expectedShardSeqno,
 account,expectedAccountHash,expectedCodeHash,
 expectedLastTransactionHash,expectedLastTransactionLt
}={}){
 if(!RAW.test(account??"")||
    !HASH.test(expectedAccountHash??"")||
    !HASH.test(expectedCodeHash??"")||
    !HASH.test(expectedLastTransactionHash??"")||
    !Number.isSafeInteger(expectedShardSeqno)||expectedShardSeqno<1||
    !UINT64.test(expectedLastTransactionLt??""))
  throw Error("Pinned testnet shard state and Vault account/transaction identities required");
 const lt=BigInt(expectedLastTransactionLt);
 if(lt<1n||lt>=(1n<<64n))
  throw Error("Invalid Vault last transaction LT");
 const commitment=verifyMerkleRootCommitment({
  proofBoc:shardStateProofBoc,expectedRootHash:expectedShardStateRootHash
 });
 const root=Cell.fromBoc(Buffer.from(shardStateProofBoc,"base64"))[0];
 if(!root||root.refs.length!==1||root.refs[0].isExotic)
  throw Error("ShardStateUnsplit root must be available in MerkleProof");
 let state;
 try{
  const slice=root.refs[0].beginParse();
  state=loadShardStateUnsplit(slice);
  slice.endParse();
 }catch(error){
  throw Error("Cannot decode proved ShardStateUnsplit: "+error.message);
 }
 if(state.globalId!==-3||state.shardId?.workchainId!==0||
    state.seqno!==expectedShardSeqno)
  throw Error("ShardStateUnsplit network, workchain or height mismatch");
 if(!state.accounts)
  throw Error("ShardStateUnsplit account dictionary missing or pruned");
 const key=BigInt("0x"+Address.parseRaw(account).hash.toString("hex"));
 const value=state.accounts.get(key)?.shardAccount;
 if(!value?.account||
    value.account.addr.toRawString()!==account||
    value.account.storage?.state?.type!=="active"||
    !value.account.storage.state.state?.code||
    !value.account.storage.state.state?.data)
  throw Error("Active Vault ShardAccount not present at requested dictionary key");
 const reconstructed=beginCell().storeBit(true).store(storeAccount(value.account)).endCell();
 const accountHash=reconstructed.hash().toString("hex");
 if(accountHash!==expectedAccountHash||
    value.account.storage.state.state.code.hash().toString("hex")!==expectedCodeHash)
  throw Error("ShardState Vault Account or code hash differs from pinned identity");
 if(value.lastTransactionHash.toString(16).padStart(64,"0")!==expectedLastTransactionHash||
    value.lastTransactionLt!==lt)
  throw Error("ShardState Vault last transaction does not match authenticated history");
 return Object.freeze({
  networkGlobalId:-3,workchain:0,shardSeqno:state.seqno,
  account,accountKeyHex:key.toString(16).padStart(64,"0"),
  accountHash,codeHash:expectedCodeHash,
  lastTransactionHash:expectedLastTransactionHash,
  lastTransactionLt:expectedLastTransactionLt,
  shardStateRootHash:commitment.merkleRootHash,
  shardStateRootCommitmentMatched:true,
  shardStateToAccountDictionaryPathVerified:true,
  authenticatedShardBlockStateRoot:false,
  independentlyAuthenticatedCurrentShardAccount:false,
  subsequentTransactionsExcluded:false,latestVaultStateVerified:false,
  maySign:false,mayBroadcast:false
 });
}
