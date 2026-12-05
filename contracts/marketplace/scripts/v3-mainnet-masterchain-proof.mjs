// S09 Mainnet native Lite Client checkpoint -> target MC authentication.
// A self-consistent block BOC or public RPC result is NOT a trusted chain anchor.
// Only the pinned official lite-client verifying blkproofchain against the
// immutable TON mainnet checkpoint may authenticate the target Masterchain.
// This by itself never authorizes signatures, payment, or state finalization.
import {createHash} from "node:crypto";
import {execFileSync} from "node:child_process";
import {readFileSync} from "node:fs";
import {isAbsolute} from "node:path";
import {Cell} from "@ton/core";
import {parseLiteBlockId} from "./v3-testnet-shard-proof.mjs";
import {assertCompleteProof} from "./v3-testnet-masterchain-proof.mjs";
import {verifyNetworkShardDescriptor} from "./v3-testnet-mc-shard-descriptor.mjs";
import {verifyExactTransactionInBlock} from "./v3-testnet-block-inclusion.mjs";

// Binary SHA-256 already pinned and exercised in S08 on Debian Linux x64.
const LITE_CLIENT_SHA256="adebf64969273862d88d7bc538fcce3ca045da2b64c1c192da4c41afca0643bb";
// Immutable TON official Mainnet global-config.json validator.init_block,
// checked 2026-12-05 at https://ton.org/global-config.json.
// Updating this requires an explicit code review, not an environment override.
export const MAINNET_CHECKPOINT=Object.freeze({
 seqno:46894135,
 root_hash:"MEjmmhLPlG68mbTPnKYcP/Sz/MiMQBV2OsASBOzBv58=",
 file_hash:"u9rAtFQ+kUFEnOs3w8Y7punMTiyQTXf1bRfkSs8dG+0=",
 zero_state_root_hash:"F6OpKZKqvqeFp6CQmFomXNMfMj2EnaUSOXN+Mh+wVWk=",
 zero_state_file_hash:"XplPz01CXAps5qeSWUtxcyBfdAo5zVb1N979KLSKD24="
});
const HASH=/^[0-9a-f]{64}$/;
const dec=value=>Buffer.from(value,"base64").toString("hex");
export function inspectPinnedMainnetLiteConfig(configBytes,serverIndex=0){
 if(!Buffer.isBuffer(configBytes)||configBytes.length<100||
    configBytes.length>1024*1024||!Number.isSafeInteger(serverIndex)||serverIndex<0)
  throw Error("Bounded pinned Mainnet Lite Client config required");
 const config=JSON.parse(configBytes.toString("utf8"));
 const init=config?.validator?.init_block,zero=config?.validator?.zero_state;
 const cp=MAINNET_CHECKPOINT;
 if(init?.workchain!==-1||init.seqno!==cp.seqno||
    init.root_hash!==cp.root_hash||init.file_hash!==cp.file_hash||
    zero?.workchain!==-1||zero.seqno!==0||
    zero.root_hash!==cp.zero_state_root_hash||
    zero.file_hash!==cp.zero_state_file_hash)
  throw Error("Mainnet genesis/checkpoint differs from pinned official TON config");
 if(!Array.isArray(config.liteservers)||config.liteservers.length<1||
    config.liteservers.length>64||serverIndex>=config.liteservers.length)
  throw Error("Mainnet Lite Server index unavailable");
 return Object.freeze({
  networkGlobalId:-239,checkpointSeqno:cp.seqno,
  checkpointBlock:`(-1,8000000000000000,${cp.seqno}):${dec(cp.root_hash).toUpperCase()}:${dec(cp.file_hash).toUpperCase()}`,
  verified:false,maySign:false,mayBroadcast:false
 });
}
function inspectBlockIdentity(bytes,target){
 if(!Buffer.isBuffer(bytes)||bytes.length<20||bytes.length>32*1024*1024)
  throw Error("Exact Mainnet Masterchain BOC bytes required");
 const block=parseLiteBlockId(target,-1);
 const match=/^\(-1,8000000000000000,(\d+)\):([A-F0-9]{64}):([A-F0-9]{64})$/.exec(block);
 if(!match)throw Error("Invalid Mainnet Masterchain block");
 if(createHash("sha256").update(bytes).digest("hex")!==match[3].toLowerCase())
  throw Error("Mainnet Masterchain file hash mismatch");
 const cells=Cell.fromBoc(bytes);
 if(cells.length!==1||cells[0].isExotic||
    cells[0].hash().toString("hex")!==match[2].toLowerCase())
  throw Error("Mainnet Masterchain root hash mismatch");
 const b=cells[0].beginParse();
 if(b.loadUint(32)!==0x11ef55aa||b.loadInt(32)!==-239)
  throw Error("Mainnet Masterchain block network mismatch");
 const info=b.loadRef().beginParse();
 if(info.loadUint(32)!==0x9bc7a987)throw Error("Invalid Mainnet Masterchain BlockInfo");
 info.loadUint(32);
 if(info.loadBit())throw Error("Expected Mainnet Masterchain, not shardchain");
 info.skip(7);
 const flags=info.loadUint(8),seqno=info.loadUint(32);
 if(flags>1||seqno!==Number(match[1]))
  throw Error("Mainnet Masterchain seqno mismatch");
 return Object.freeze({networkGlobalId:-239,masterchainBlock:block,
  seqno,blockBytesMatched:true,maySign:false,mayBroadcast:false});
}
export function verifyMainnetMasterchainAnchor({
 binary,config,masterchainBlock,masterchainBytes,serverIndex=0
}={}){
 if(process.platform!=="linux"||process.arch!=="x64"||
    typeof binary!=="string"||!isAbsolute(binary)||
    typeof config!=="string"||!isAbsolute(config)||binary===config)
  throw Error("Pinned Linux x64 Mainnet Lite Client paths required");
 if(createHash("sha256").update(readFileSync(binary)).digest("hex")!==LITE_CLIENT_SHA256)
  throw Error("Untrusted Mainnet Lite Client executable");
 const policy=inspectPinnedMainnetLiteConfig(readFileSync(config),serverIndex);
 const target=inspectBlockIdentity(masterchainBytes,masterchainBlock);
 if(target.seqno<policy.checkpointSeqno)
  throw Error("Target Mainnet MC block predates pinned checkpoint");
 const stdout=execFileSync(binary,[
  "-C",config,"-i",String(serverIndex),"-t","210",
  "-c","blkproofchain "+policy.checkpointBlock+" "+target.masterchainBlock
 ],{encoding:"utf8",timeout:230000,maxBuffer:8*1024*1024,
  stdio:["ignore","pipe","pipe"]});
 assertCompleteProof(stdout,target.masterchainBlock);
 return Object.freeze({
  ...target,checkpointBlock:policy.checkpointBlock,
  masterchainProofVerified:true,
  shardDescriptorVerified:false,transactionInclusionVerified:false,
  currentVaultStateAuthenticated:false,statementReceiptsBound:false,
  maySign:false,mayBroadcast:false
 });
}

// End-to-end structural path for ONE exact Mainnet transaction:
// trusted checkpoint --Lite Client blkproofchain--> authenticated MC BOC
// --ShardHashes descriptor--> shard BOC --HashmapAug--> transaction Cell.
// Independent current Vault state and statement message bindings are still
// required before either signer or settlement submitter can approve funds.
export function verifyMainnetAnchoredTransaction({
 binary,config,masterchainBlock,masterchainBytes,
 shardBlock,shardBytes,account,transactionLt,transactionHash,serverIndex=0
}={}){
 if(typeof account!=="string"||!/^0:[a-f0-9]{64}$/.test(account)||
    typeof transactionLt!=="string"||
    typeof transactionHash!=="string"||
    !Buffer.isBuffer(shardBytes))
  throw Error("Exact pinned Mainnet transaction BOC identity required");
 const masterchain=verifyMainnetMasterchainAnchor({
  binary,config,masterchainBlock,masterchainBytes,serverIndex
 });
 const descriptor=verifyNetworkShardDescriptor(
  masterchainBytes,masterchain.masterchainBlock,shardBlock,account,-239
 );
 if(descriptor.exactDescriptorMatched!==true||
    descriptor.matchedAccount!==account)
  throw Error("Mainnet shard block not bound to authenticated Masterchain");
 const transaction=verifyExactTransactionInBlock(shardBytes,{
  networkGlobalId:-239,shardBlock,account,lt:transactionLt,hash:transactionHash
 });
 if(transaction.networkGlobalId!==-239||
    transaction.transactionIncludedInExactBlock!==true||
    transaction.transactionCellIdentityMatches!==true)
  throw Error("Mainnet transaction not present in anchored shard block");
 return Object.freeze({
  networkGlobalId:-239,masterchainBlock:masterchain.masterchainBlock,
  shardBlock,account,transactionLt,transactionHash,
  masterchainProofVerified:true,exactShardDescriptorVerified:true,
  exactTransactionIncluded:true,
  currentVaultStateAuthenticated:false,statementReceiptsBound:false,
  maySign:false,mayBroadcast:false
 });
}
