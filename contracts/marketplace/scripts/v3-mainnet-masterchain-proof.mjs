// S09 Mainnet native Lite Client checkpoint -> target MC authentication.
// A self-consistent block BOC or public RPC result is NOT a trusted chain anchor.
// Only the pinned official lite-client verifying blkproofchain against the
// immutable TON mainnet checkpoint may authenticate the target Masterchain.
// This by itself never authorizes signatures, payment, or state finalization.
import {createHash} from "node:crypto";
import {execFileSync} from "node:child_process";
import {readFileSync,lstatSync} from "node:fs";
import {isAbsolute,join} from "node:path";
import {Cell,loadAccount} from "@ton/core";
import {parseLiteBlockId} from "./v3-testnet-shard-proof.mjs";
import {assertCompleteProof,isRetryableLiteServerProofFailure,runPinnedLiteClient} from "./v3-testnet-masterchain-proof.mjs";
import {verifyNetworkShardDescriptor} from "./v3-testnet-mc-shard-descriptor.mjs";
import {verifyExactTransactionInBlock,getExactTransactionCellFromBlock} from "./v3-testnet-block-inclusion.mjs";
import {verifyNativeAccountProof} from "./v3-testnet-account-proof-roots.mjs";
import {inspectNetworkStatementBoc} from "./v3-testnet-statement-inspect.mjs";
import {inspectNetworkVaultStorage} from "./v3-testnet-vault-state.mjs";
import {verifyRefundActionToChainBinding} from "./v3-testnet-action-preimage-proof.mjs";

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
// Each isolated process maintains its own bounded memory-only trust chain.
// Entries are inserted only after the pinned executable verifies a complete
// chain from the immutable checkpoint or an already authenticated ancestor.
// No RPC, relay, file, or caller can populate this cache.
const verifiedMainnetAnchors=new Map();
export function selectMainnetProofSource(checkpoint,targetSeqno,verified){
 let source=checkpoint;
 let seqno=Number(/^\(-1,8000000000000000,(\d+)\)/.exec(checkpoint)?.[1]);
 for(const candidate of verified){
  if(candidate.seqno>seqno&&candidate.seqno<targetSeqno){
   seqno=candidate.seqno;source=candidate.masterchainBlock;
  }
 }
 return source;
}
// Each attempt must independently prove the same exact block. Only known
// transport/history availability failures can move to another configured server.
export function runBoundedMainnetProof({serverIndex,serverCount,maxServerAttempts=1,target,prove}){
 if(!Number.isSafeInteger(serverCount)||serverCount<1||serverCount>64||
    !Number.isSafeInteger(serverIndex)||serverIndex<0||serverIndex>=serverCount||
    !Number.isSafeInteger(maxServerAttempts)||maxServerAttempts<1||maxServerAttempts>4)
  throw Error("Invalid bounded Mainnet proof server policy");
 let last;
 for(let offset=0;offset<Math.min(serverCount,maxServerAttempts);offset++){
  const index=(serverIndex+offset)%serverCount;
  try{assertCompleteProof(prove(index),target);return index;}
  catch(e){last=e;if(!isRetryableLiteServerProofFailure(e))throw e;}
 }
 throw last;
}
export function verifyMainnetMasterchainAnchor({
 binary,config,masterchainBlock,masterchainBytes,serverIndex=0,
 maxServerAttempts=1,privateExtraction=false
}={}){
 if(process.platform!=="linux"||process.arch!=="x64"||
    typeof binary!=="string"||!isAbsolute(binary)||
    typeof config!=="string"||!isAbsolute(config)||binary===config)
  throw Error("Pinned Linux x64 Mainnet Lite Client paths required");
 if(createHash("sha256").update(readFileSync(binary)).digest("hex")!==LITE_CLIENT_SHA256)
  throw Error("Untrusted Mainnet Lite Client executable");
 const configBytes=readFileSync(config);
 const policy=inspectPinnedMainnetLiteConfig(configBytes,serverIndex);
 const serverCount=JSON.parse(configBytes.toString("utf8")).liteservers.length;
 if(!Number.isSafeInteger(maxServerAttempts)||maxServerAttempts<1||maxServerAttempts>4||typeof privateExtraction!=="boolean")throw Error("Invalid bounded Mainnet proof server policy");
 const target=inspectBlockIdentity(masterchainBytes,masterchainBlock);
 if(target.seqno<policy.checkpointSeqno)
  throw Error("Target Mainnet MC block predates pinned checkpoint");
 const scope=JSON.stringify([LITE_CLIENT_SHA256,binary,config,
  createHash("sha256").update(configBytes).digest("hex"),policy.checkpointBlock]);
 const key=JSON.stringify([scope,target.masterchainBlock]);
 if(!verifiedMainnetAnchors.has(key)){
  const source=selectMainnetProofSource(policy.checkpointBlock,target.seqno,
   [...verifiedMainnetAnchors.values()].filter(x=>x.scope===scope));
  runBoundedMainnetProof({serverIndex,serverCount,maxServerAttempts,target:target.masterchainBlock,
   prove:index=>runPinnedLiteClient(binary,[
    "-C",config,"-i",String(index),"-t","210",
    "-c","blkproofchain "+source+" "+target.masterchainBlock
   ],{encoding:"utf8",timeout:230000,maxBuffer:8*1024*1024,
    stdio:["ignore","pipe","pipe"]},execFileSync,privateExtraction)
  });
  if(verifiedMainnetAnchors.size>=64)
   verifiedMainnetAnchors.delete(verifiedMainnetAnchors.keys().next().value);
  verifiedMainnetAnchors.set(key,Object.freeze({scope,seqno:target.seqno,
   masterchainBlock:target.masterchainBlock}));
 }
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
 shardBlock,shardBytes,account,transactionLt,transactionHash,serverIndex=0,
 maxServerAttempts=1,privateExtraction=false
}={}){
 if(typeof account!=="string"||!/^0:[a-f0-9]{64}$/.test(account)||
    typeof transactionLt!=="string"||
    typeof transactionHash!=="string"||
    !Buffer.isBuffer(shardBytes))
  throw Error("Exact pinned Mainnet transaction BOC identity required");
 const masterchain=verifyMainnetMasterchainAnchor({
  binary,config,masterchainBlock,masterchainBytes,serverIndex,maxServerAttempts,privateExtraction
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

// Verify the Vault's *historical* post-state using the same authenticated
// Mainnet shard block that contains its exact transaction. This authenticates
// code/storage and the Account dictionary path, but is NOT a fresh-head
// continuity proof. It intentionally never satisfies the signing/release gate.
export function verifyMainnetAnchoredVaultPostState({
 binary,config,masterchainBlock,masterchainBytes,
 shardBlock,shardBytes,accountProofBytes,accountBoc,
 statementBoc,policy,expectedCodeHash,
 transactionLt,transactionHash,serverIndex=0,
 now=Math.floor(Date.now()/1000)
}={}){
 const statement=inspectNetworkStatementBoc(statementBoc,-239,now);
 if(statement.schemaVersion!==2||
    typeof expectedCodeHash!=="string"||
    !HASH.test(expectedCodeHash)||
    typeof transactionHash!=="string"||!HASH.test(transactionHash)||
    transactionHash!==statement.dispatchTransactionHash||
    !Buffer.isBuffer(accountBoc)||accountBoc.length<1||
    accountBoc.length>8*1024*1024||
    !Buffer.isBuffer(accountProofBytes)||
    !policy||typeof policy!=="object")
  throw Error("Exact Mainnet Vault statement, account proof and dispatch identity required");
 const anchored=verifyMainnetAnchoredTransaction({
  binary,config,masterchainBlock,masterchainBytes,
  shardBlock,shardBytes,account:statement.vault,
  transactionLt,transactionHash,serverIndex
 });
 const seqno=Number(/^\(-1,8000000000000000,(\d+)\)/.exec(anchored.masterchainBlock)?.[1]);
 if(!Number.isSafeInteger(seqno)||seqno<statement.masterchainSeqno)
  throw Error("Mainnet Vault state predates settlement statement");
 const transaction=getExactTransactionCellFromBlock(shardBytes,{
  networkGlobalId:-239,shardBlock,account:statement.vault,
  lt:transactionLt,hash:transactionHash
 });
 const cells=Cell.fromBoc(accountBoc);
 if(cells.length!==1||cells[0].isExotic)
  throw Error("Exactly one ordinary Mainnet Vault Account BOC required");
 const accountHash=cells[0].hash(0);
 if(!Buffer.isBuffer(transaction.transaction?.stateUpdate?.newHash)||
    !accountHash.equals(transaction.transaction.stateUpdate.newHash))
  throw Error("Mainnet Vault Account does not match authenticated transaction post-state");
 const merkle=verifyNativeAccountProof({
  proof:accountProofBytes,accountBoc,networkGlobalId:-239,
  shardBlock,account:statement.vault,expectedAccountHash:accountHash.toString("hex"),
  expectedCodeHash,expectedLastTransactionHash:transactionHash,
  expectedLastTransactionLt:transactionLt
 });
 if(merkle.networkGlobalId!==-239||
    merkle.blockToStateRootVerified!==true||
    merkle.shardStateToAccountDictionaryPathVerified!==true||
    merkle.account!==statement.vault||
    merkle.accountHash!==accountHash.toString("hex"))
  throw Error("Mainnet Vault Account not included in exact authenticated shard state");
 const slice=cells[0].beginParse();
 if(!slice.loadBit())throw Error("Missing Mainnet Vault Account");
 const account=loadAccount(slice);slice.endParse();
 if(account.addr.toRawString()!==statement.vault||
    account.storage.state.type!=="active"||
    !account.storage.state.state?.code||!account.storage.state.state?.data)
  throw Error("Mainnet Vault Account identity or active state mismatch");
 const storage=inspectNetworkVaultStorage({
  code:account.storage.state.state.code,
  data:account.storage.state.state.data,
  expectedCodeHash,statement,policy,networkGlobalId:-239
 });
 if(storage.networkGlobalId!==-239||storage.storageMatched!==true||
    storage.authenticatedAccountState!==false||storage.maySign!==false)
  throw Error("Mainnet Vault storage policy mismatch");
 return Object.freeze({
  networkGlobalId:-239,statementHash:statement.statementHash,
  marketplace:statement.marketplace,vault:statement.vault,orderId:statement.orderId,
  transactionHash,transactionLt,masterchainBlock:anchored.masterchainBlock,
  shardBlock,masterchainProofVerified:true,shardTransactionIncluded:true,
  vaultHistoricalStateAuthenticated:true,accountMerklePathVerified:true,
  authenticatedPostStateHash:accountHash.toString("hex"),
  vaultStorageMatched:true,latestVaultStateVerified:false,
  currentVaultStateAuthenticated:false,subsequentTransactionsExcluded:false,
  statementReceiptsBound:false,actionPreimageVerified:false,
  maySign:false,mayBroadcast:false
 });
}

// This timestamp is read from the original, authenticated MC BlockInfo,
// NOT from RPC metadata or an untrusted "current" flag.
export function mainnetMasterchainBlockTime(masterchainBytes,masterchainBlock){
 const expected=parseLiteBlockId(masterchainBlock,-1);
 if(!Buffer.isBuffer(masterchainBytes)||masterchainBytes.length<20||
    masterchainBytes.length>32*1024*1024)
  throw Error("Mainnet Masterchain bytes required for timestamp");
 const roots=Cell.fromBoc(masterchainBytes);
 if(roots.length!==1||roots[0].isExotic)
  throw Error("One ordinary Mainnet Masterchain block required");
 const b=roots[0].beginParse();
 if(b.loadUint(32)!==0x11ef55aa||b.loadInt(32)!==-239)
  throw Error("Wrong Mainnet Masterchain block network");
 const info=b.loadRef().beginParse();
 if(info.loadUint(32)!==0x9bc7a987)
  throw Error("Invalid Mainnet Masterchain BlockInfo");
 info.loadUint(32); // version
 if(info.loadBit())throw Error("Shardchain BlockInfo cannot anchor current Vault");
 info.skip(7);
 const flags=info.loadUint(8),height=info.loadUint(32);
 const blockSeqno=Number(/^\(-1,8000000000000000,(\d+)\)/.exec(expected)?.[1]);
 if(flags>1||height!==blockSeqno)
  throw Error("Mainnet Masterchain BlockInfo height mismatch");
 info.loadUint(32); // vertical seqno
 if(info.loadUint(2)!==0)throw Error("Invalid MC ShardIdent tag");
 const bits=info.loadUint(6),wc=info.loadInt(32),prefix=info.loadUintBig(64);
 if(bits!==0||wc!==-1||prefix!==0n)
  throw Error("Unexpected Mainnet Masterchain ShardIdent");
 return info.loadUint(32);
}

// A historical Account post-state is only usable if a newly authenticated,
// sufficiently recent Mainnet MC shard-state proof shows the *same* account
// Cell and last transaction hash/LT. This rules out later state mutations.
// This still does not validate the outbound message/action preimage or permit
// signing, and it must be rechecked for every attempted submission.
export function verifyMainnetCurrentVaultContinuity({
 binary,config,serverIndex=0,statementBoc,historical,
 masterchainBlock,masterchainBytes,shardBlock,accountProofBytes,accountBoc,
 expectedCodeHash,now=Math.floor(Date.now()/1000)
}={}){
 const statement=inspectNetworkStatementBoc(statementBoc,-239,now);
 if(statement.schemaVersion!==2||
    !historical||historical.networkGlobalId!==-239||
    historical.statementHash!==statement.statementHash||
    historical.vault!==statement.vault||
    historical.marketplace!==statement.marketplace||
    historical.orderId!==statement.orderId||
    historical.masterchainProofVerified!==true||
    historical.vaultHistoricalStateAuthenticated!==true||
    historical.accountMerklePathVerified!==true||
    historical.vaultStorageMatched!==true||
    historical.maySign!==false||historical.mayBroadcast!==false||
    !HASH.test(historical.authenticatedPostStateHash??"")||
    !HASH.test(historical.transactionHash??"")||
    !/^[1-9][0-9]{0,19}$/.test(historical.transactionLt??"")||
    typeof expectedCodeHash!=="string"||!HASH.test(expectedCodeHash)||
    !Buffer.isBuffer(accountProofBytes)||
    !Buffer.isBuffer(accountBoc)||accountBoc.length<1||
    accountBoc.length>8*1024*1024||
    !Number.isSafeInteger(now)||now<1)
  throw Error("Same-order authenticated Mainnet historical Vault state and exact current proof required");
 const anchor=verifyMainnetMasterchainAnchor({
  binary,config,serverIndex,masterchainBlock,masterchainBytes
 });
 const historicalSeqno=Number(/^\(-1,8000000000000000,(\d+)\)/.exec(
  parseLiteBlockId(historical.masterchainBlock,-1))?.[1]);
 if(!Number.isSafeInteger(historicalSeqno)||
    anchor.seqno<historicalSeqno||anchor.seqno<statement.masterchainSeqno)
  throw Error("Current Mainnet MC proof predates authenticated Vault history");
 const genUtime=mainnetMasterchainBlockTime(masterchainBytes,anchor.masterchainBlock);
 // A proven historical block alone cannot establish current Vault state.
 if(genUtime>now+30||now-genUtime>120)
  throw Error("Fresh authenticated Mainnet Masterchain state required");
 const shard=verifyNetworkShardDescriptor(
  masterchainBytes,anchor.masterchainBlock,shardBlock,statement.vault,-239
 );
 if(shard.exactDescriptorMatched!==true||shard.matchedAccount!==statement.vault)
  throw Error("Mainnet current Vault shard is not selected by authenticated Masterchain");
 const proof=verifyNativeAccountProof({
  proof:accountProofBytes,accountBoc,networkGlobalId:-239,
  shardBlock,account:statement.vault,
  expectedAccountHash:historical.authenticatedPostStateHash,
  expectedCodeHash,
  expectedLastTransactionHash:historical.transactionHash,
  expectedLastTransactionLt:historical.transactionLt
 });
 if(proof.networkGlobalId!==-239||
    proof.blockToStateRootVerified!==true||
    proof.shardStateToAccountDictionaryPathVerified!==true||
    proof.account!==statement.vault||
    proof.accountHash!==historical.authenticatedPostStateHash||
    proof.lastTransactionHash!==historical.transactionHash||
    proof.lastTransactionLt!==historical.transactionLt)
  throw Error("Mainnet current Vault Merkle state changed after authenticated dispatch");
 return Object.freeze({
  networkGlobalId:-239,statementHash:statement.statementHash,
  marketplace:statement.marketplace,vault:statement.vault,orderId:statement.orderId,
  historicalTransactionHash:historical.transactionHash,
  historicalTransactionLt:historical.transactionLt,
  authenticatedPostStateHash:historical.authenticatedPostStateHash,
  masterchainBlock:anchor.masterchainBlock,shardBlock,
  currentHeadCreatedAt:genUtime,
  masterchainProofVerified:true,exactShardDescriptorVerified:true,
  currentVaultStateAuthenticated:true,latestVaultStateVerified:true,
  subsequentTransactionsExcluded:true,
  // Separate cryptographic wire-message/c5 and receipt verification is still
  // compulsory before any private key access or wallet transaction.
  statementReceiptsBound:false,actionPreimageVerified:false,
  maySign:false,mayBroadcast:false
 });
}

// One locally recomputed result for BOTH Mainnet validator signing and the
// settlement submitter. All transaction/block/Account/OutList bytes are
// authenticated afresh. Do not accept JSON proof booleans from the relay,
// task producer, RPC, or an operator as signing authority.
export function verifyMainnetSettlementChainEvidence({
 statementBoc,dispatch,receipt,current,policy,expectedCodeHash,
 actionListBoc,receiptBodyHash,now=Math.floor(Date.now()/1000)
}={}){
 const statement=inspectNetworkStatementBoc(statementBoc,-239,now);
 if(statement.schemaVersion!==2||
    !dispatch||!receipt||!current||!policy||
    !Buffer.isBuffer(actionListBoc)||actionListBoc.length<1||
    actionListBoc.length>131072||
    typeof receiptBodyHash!=="string"||!HASH.test(receiptBodyHash))
  throw Error("Complete Mainnet dispatch/receipt/current Account evidence and action preimage required");
 if(statement.receiptMessageHash!==statement.dispatchMessageHash)
  throw Error("Mainnet settlement statement outbound and inbound message identities disagree");
 const historical=verifyMainnetAnchoredVaultPostState({
  ...dispatch,statementBoc,policy,expectedCodeHash,
  transactionHash:statement.dispatchTransactionHash,now
 });
 const head=verifyMainnetCurrentVaultContinuity({
  ...current,statementBoc,historical,expectedCodeHash,now
 });
 // Verify the buyer receipt separately against its OWN MC-committed shard;
 // a valid Vault dispatch cannot prove a recipient received funds.
 const receiptAnchor=verifyMainnetAnchoredTransaction({
  ...receipt,account:statement.buyer,
  transactionHash:statement.receiptTransactionHash
 });
 if(receiptAnchor.networkGlobalId!==-239||
    receiptAnchor.masterchainProofVerified!==true||
    receiptAnchor.exactTransactionIncluded!==true||
    head.currentVaultStateAuthenticated!==true)
  throw Error("Mainnet settlement receipt/fresh Vault account not authenticated");
 const d=getExactTransactionCellFromBlock(dispatch.shardBytes,{
  networkGlobalId:-239,shardBlock:dispatch.shardBlock,
  account:statement.vault,lt:dispatch.transactionLt,
  hash:statement.dispatchTransactionHash
 });
 const r=getExactTransactionCellFromBlock(receipt.shardBytes,{
  networkGlobalId:-239,shardBlock:receipt.shardBlock,
  account:statement.buyer,lt:receipt.transactionLt,
  hash:statement.receiptTransactionHash
 });
 const wire=verifyRefundActionToChainBinding({
  dispatchTransactionCell:d.transactionCell,
  receiptTransactionCell:r.transactionCell,
  actionListBoc,storedTemplateHash:statement.dispatchTemplateHash,
  source:statement.vault,buyer:statement.buyer,
  amountNano:statement.principal,receiptBodyHash,
  actualMessageHash:statement.dispatchMessageHash
 });
 if(wire.actionListPreimageVerified!==true||
    wire.templateToExactMessageBindingVerified!==true||
    wire.exactMessageAndAmountVerified!==true||
    wire.dispatchTransactionHash!==statement.dispatchTransactionHash||
    wire.receiptTransactionHash!==statement.receiptTransactionHash||
    wire.refundBodyHash!==receiptBodyHash||
    wire.maySign!==false||wire.mayBroadcast!==false)
  throw Error("Mainnet receipt, actual c5 action and statement commitments do not match");
 return Object.freeze({
  networkGlobalId:-239,statementHash:statement.statementHash,
  marketplace:statement.marketplace,vault:statement.vault,
  buyer:statement.buyer,orderId:statement.orderId,
  principal:statement.principal,epoch:statement.epoch,
  operationId:statement.operationId,queryId:statement.queryId,
  masterchainSeqno:statement.masterchainSeqno,
  dispatchTransactionHash:statement.dispatchTransactionHash,
  receiptTransactionHash:statement.receiptTransactionHash,
  dispatchMessageHash:statement.dispatchMessageHash,
  receiptMessageHash:statement.receiptMessageHash,
  dispatchTemplateHash:statement.dispatchTemplateHash,
  currentMasterchainBlock:head.masterchainBlock,
  currentHeadCreatedAt:head.currentHeadCreatedAt,
  masterchainProofVerified:true,shardTransactionIncluded:true,
  exactShardDescriptorVerified:true,accountMerklePathVerified:true,
  currentVaultStateAuthenticated:true,latestVaultStateVerified:true,
  subsequentTransactionsExcluded:true,statementReceiptsBound:true,
  actionPreimageVerified:true,
  // Neither a proof report nor a 3/3 signature alone broadcasts funds.
  maySign:false,mayBroadcast:false
 });
}

// Read-only Mainnet LiteServer transport for the current Vault Account proof.
// The HTTP service is UNTRUSTED: the independent native proof verifier below
// still authenticates the Mainnet MC head, Merkle paths, state and receipts.
// Historical dispatch and buyer receipt BOCs remain required separately.
function mainnetLiteHash(value){
 if(typeof value!=="string")throw Error("Missing Mainnet LiteServer hash");
 if(HASH.test(value))return value;
 if(!/^[A-Za-z0-9+/]{43}=$/.test(value))
  throw Error("Invalid Mainnet LiteServer hash");
 const decoded=Buffer.from(value,"base64");
 if(decoded.length!==32||decoded.toString("base64")!==value)
  throw Error("Invalid Mainnet LiteServer hash");
 return decoded.toString("hex");
}
function mainnetLiteBlock(value,workchain){
 if(value?.workchain!==workchain||
    !Number.isSafeInteger(value.seqno)||value.seqno<1||
    typeof value.shard!=="string")
  throw Error("Invalid Mainnet LiteServer block reference");
 // LiteServer block IDs use fixed-width hexadecimal, including digit-only
 // IDs such as 8000000000000000. Decimal encodings are handled separately.
 const shardValue=/^[A-Fa-f0-9]{16}$/.test(value.shard)
  ?BigInt("0x"+value.shard):/^-?[0-9]{1,20}$/.test(value.shard)
  ?BigInt(value.shard):null;
 if(shardValue===null||shardValue<-(1n<<63n)||
    shardValue>(1n<<64n)-1n)
  throw Error("Invalid Mainnet LiteServer shard");
 const shard=BigInt.asUintN(64,shardValue).toString(16).toUpperCase().padStart(16,"0");
 return parseLiteBlockId(`(${workchain},${shard},${value.seqno}):`+
  mainnetLiteHash(value.root_hash).toUpperCase()+":"+
  mainnetLiteHash(value.file_hash).toUpperCase(),workchain);
}
// Retry only temporary HTTP availability failures, never malformed proofs.
// Keep the existing host, bounded request time and all native proof checks.
export async function fetchMainnetLiteJson(path,fetcher=fetch,
 sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))){
 if(typeof path!=="string"||!path.startsWith("/v2/liteserver/"))
  throw Error("Invalid Mainnet LiteServer route");
 for(let attempt=0;attempt<3;attempt++){
  const response=await fetcher("https://tonapi.io"+path,{
   method:"GET",headers:{accept:"application/json"},
   redirect:"error",signal:AbortSignal.timeout(20000)
  });
  if(response?.ok){
   const data=await response.json();
   if(!data||typeof data!=="object"||Array.isArray(data))
    throw Error("Invalid Mainnet LiteServer response");
   return data;
  }
  if(![429,500,502,503,504].includes(response?.status)||attempt===2)
   throw Error("Mainnet LiteServer transport unavailable (HTTP "+(response?.status??"unknown")+")");
  await sleep(2000*(attempt+1));
 }
}
export async function fetchCurrentMainnetEvidenceSnapshot({
 account,minMasterchainSeqno,fetcher=fetch,
 now=()=>Math.floor(Date.now()/1000)
}={}){
 if(typeof account!=="string"||!/^0:[a-f0-9]{64}$/.test(account)||
    !Number.isSafeInteger(minMasterchainSeqno)||minMasterchainSeqno<1||
    typeof fetcher!=="function"||typeof now!=="function")
  throw Error("Pinned Mainnet Vault account and Masterchain minimum required");
 const get=path=>fetchMainnetLiteJson(path,fetcher);
 const info=await get("/v2/liteserver/get_masterchain_info_ext?mode=0");
 const masterchainBlock=mainnetLiteBlock(info.last,-1);
 const currentTime=now();
 if(info.last.seqno<minMasterchainSeqno||
    !Number.isSafeInteger(info.last_utime)||
    !Number.isSafeInteger(currentTime)||
    info.last_utime>currentTime+30||
    currentTime-info.last_utime>180)
  throw Error("Mainnet Masterchain account evidence head is stale");
 const blockRef="(-1,8000000000000000,"+info.last.seqno+","+
  mainnetLiteHash(info.last.root_hash).toUpperCase()+","+
  mainnetLiteHash(info.last.file_hash).toUpperCase()+")";
 const [state,block]=await Promise.all([
  get("/v2/liteserver/get_account_state/"+encodeURIComponent(account)+
   "?target_block="+encodeURIComponent(blockRef)),
  get("/v2/liteserver/get_block/"+encodeURIComponent(blockRef))
 ]);
 if(mainnetLiteBlock(state.id,-1)!==masterchainBlock||
    mainnetLiteBlock(block.id,-1)!==masterchainBlock)
  throw Error("Mainnet account and Masterchain snapshot head mismatch");
 const masterchainBytes=readMainnetTransportBoc(block.data,"current masterchain");
 const accountProofBytes=readMainnetTransportBoc(state.proof,"current account proof",8*1024*1024);
 const accountBytes=readMainnetTransportBoc(state.state,"current account state",8*1024*1024);
 const cells=Cell.fromBoc(masterchainBytes);
 const match=/:([A-F0-9]{64}):([A-F0-9]{64})$/.exec(masterchainBlock);
 if(cells.length!==1||cells[0].isExotic||
    cells[0].hash().toString("hex")!==match?.[1].toLowerCase()||
    createHash("sha256").update(masterchainBytes).digest("hex")!==match?.[2].toLowerCase())
  throw Error("Mainnet Masterchain snapshot block hashes mismatch");
 if(Cell.fromBoc(accountBytes).length!==1)
  throw Error("Invalid Mainnet current Account state BOC");
 return Object.freeze({networkGlobalId:-239,account,
  current:Object.freeze({
   masterchainBlock,masterchainBoc:masterchainBytes.toString("base64"),
   shardBlock:mainnetLiteBlock(state.shardblk,0),
   accountProofBoc:accountProofBytes.toString("base64"),
   accountBoc:accountBytes.toString("base64")
  }),maySign:false,mayBroadcast:false});
}

// Collect historical dispatch/receipt BOCs for an EXACT pinned Mainnet
// transaction. Block locators are untrusted discovery hints; the signer and
// submitter authenticate both blocks against the official Mainnet checkpoint.
export async function fetchMainnetHistoricalTransactionSnapshot({
 account,masterchainBlock,shardBlock,transactionLt,withAccount=false,
 fetcher=fetch
}={}){
 if(typeof account!=="string"||!/^0:[a-f0-9]{64}$/.test(account)||
    typeof transactionLt!=="string"||!/^[1-9][0-9]{0,19}$/.test(transactionLt)||
    typeof fetcher!=="function"||typeof withAccount!=="boolean")
  throw Error("Pinned Mainnet account and transaction locator required");
 const mc=parseLiteBlockId(masterchainBlock,-1);
 const shard=parseLiteBlockId(shardBlock,0);
 const queryBlock=block=>{
  const match=/^\((-?\d+),([0-9A-F]{16}),(\d+)\):([0-9A-F]{64}):([0-9A-F]{64})$/.exec(block);
  if(!match)throw Error("Invalid Mainnet historical block reference");
  return `(${match[1]},${match[2]},${match[3]},${match[4]},${match[5]})`;
 };
 const get=path=>fetchMainnetLiteJson(path,fetcher);
 const blockAt=async (reference)=>{
  const item=await get("/v2/liteserver/get_block/"+
   encodeURIComponent(queryBlock(reference)));
  const workchain=reference===mc?-1:0;
  if(mainnetLiteBlock(item.id,workchain)!==reference)
   throw Error("Mainnet historical LiteServer block identity mismatch");
  const bytes=readMainnetTransportBoc(item.data,"historical block");
  const parts=/^.+:([A-F0-9]{64}):([A-F0-9]{64})$/.exec(reference);
  const roots=Cell.fromBoc(bytes);
  if(roots.length!==1||roots[0].isExotic||
     roots[0].hash().toString("hex")!==parts[1].toLowerCase()||
     createHash("sha256").update(bytes).digest("hex")!==parts[2].toLowerCase())
   throw Error("Mainnet historical block BOC hashes mismatch");
  return bytes.toString("base64");
 };
 const requests=[blockAt(mc),blockAt(shard)];
 if(withAccount){
  requests.push(get("/v2/liteserver/get_account_state/"+
   encodeURIComponent(account)+"?target_block="+
   encodeURIComponent(queryBlock(mc))));
 }
 const [masterchainBoc,shardBoc,state]=await Promise.all(requests);
 const result={networkGlobalId:-239,account,transactionLt,
  masterchainBlock:mc,masterchainBoc,shardBlock:shard,shardBoc,
  maySign:false,mayBroadcast:false};
 if(withAccount){
  if(mainnetLiteBlock(state.id,-1)!==mc||
     mainnetLiteBlock(state.shardblk,0)!==shard)
   throw Error("Mainnet historical Account state anchor differs from transaction");
  result.accountProofBoc=readMainnetTransportBoc(state.proof,
   "historical account proof",8*1024*1024).toString("base64");
  result.accountBoc=readMainnetTransportBoc(state.state,
   "historical account state",8*1024*1024).toString("base64");
 }
 return Object.freeze(result);
}

// Resident signer/submitter bridge: one strictly private, immutable evidence
// JSON per statementHash. The verifier's policy and code hash are supplied by
// its own local configuration, never by the task/relay evidence JSON.
// No network or file write occurs here. All proof flags are computed locally.
// TonAPI LiteServer byte fields can arrive as hex or unpadded standard
// base64. Normalize only at the transport boundary; stored proof JSON
// continues to require canonical padded base64. Do not change BOC bytes,
// Merkle roots, block hashes, proof limits or the native verification path.
export function readMainnetTransportBoc(value,label,maxBytes=32*1024*1024){
 if(typeof value!=="string"||value.length<4||value.length>maxBytes*2+8)
  throw Error("Invalid or oversized Mainnet "+label+" transport BOC");
 let canonical=value;
 if(/^(?:b5ee9c72|68ff65f3|acc3a728)(?:[0-9a-f]{2})*$/i.test(value)){
  canonical=Buffer.from(value,"hex").toString("base64");
 }else if(/^[A-Za-z0-9+/]+$/.test(value)&&value.length%4!==1){
  const padded=value+"=".repeat((4-value.length%4)%4);
  if(Buffer.from(padded,"base64").toString("base64")===padded)canonical=padded;
 }
 const bytes=readMainnetProofBytes(canonical,label,maxBytes);
 if(bytes.length<4||!["b5ee9c72","68ff65f3","acc3a728"].includes(bytes.subarray(0,4).toString("hex")))
  throw Error("Invalid Mainnet "+label+" BOC magic");
 // A proof can contain multiple roots; native verification authenticates
 // their exact required structure. Parsing here only checks serialization.
 try{if(Cell.fromBoc(bytes).length<1)throw Error("empty BOC");}
 catch{throw Error("Malformed Mainnet "+label+" transport BOC");}
 return bytes;
}
function readMainnetProofBytes(value,label,maxBytes=32*1024*1024){
 if(typeof value!=="string"||value.length<4||
    value.length>Math.ceil(maxBytes*4/3)+8||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(value))
  throw Error("Invalid Mainnet "+label+" BOC");
 const buf=Buffer.from(value,"base64");
 if(buf.length<1||buf.length>maxBytes||buf.toString("base64")!==value)
  throw Error("Noncanonical or unbounded Mainnet "+label+" BOC");
 return buf;
}
export function createMainnetFilesystemEvidenceVerifier({
 directory,binary,config,policy,expectedCodeHash,serverIndex=0,
 now=()=>Math.floor(Date.now()/1000)
}={}){
 if(typeof directory!=="string"||!isAbsolute(directory)||
    /testnet/i.test(directory)||
    typeof binary!=="string"||!isAbsolute(binary)||
    typeof config!=="string"||!isAbsolute(config)||
    !policy||typeof policy!=="object"||
    ![policy.owner,policy.fundingSource,policy.verifier,policy.marketplace]
      .every(x=>typeof x==="string"&&/^0:[a-f0-9]{64}$/.test(x))||
    typeof expectedCodeHash!=="string"||!HASH.test(expectedCodeHash)||
    !Number.isInteger(serverIndex)||serverIndex<0||serverIndex>63||
    typeof now!=="function")
  throw Error("Independent pinned Mainnet filesystem verifier configuration required");
 const dirStat=lstatSync(directory);
 // Private signer-owned 0700 and shared settlement-owned 0750
 // evidence directories are both supported; group access is read-only and
 // never grants proof authenticity or access to signer private keys.
 const privateDir=(dirStat.mode&0o077)===0;
 const sharedDir=(dirStat.mode&0o077)===0o050&&
   process.getgroups?.().includes(dirStat.gid)===true;
 if(!dirStat.isDirectory()||dirStat.isSymbolicLink()||
    (!privateDir&&!sharedDir))
  throw Error("Mainnet evidence directory must be private or read-only to the isolated settlement group");
 const from=(record,field)=>readMainnetProofBytes(record?.[field],field);
 const transaction=(source,{withAccount=false,withTransaction=true}={})=>{
  if(!source||typeof source!=="object")
   throw Error("Missing Mainnet transaction evidence");
  const result={
   binary,config,serverIndex,masterchainBlock:source.masterchainBlock,
   masterchainBytes:from(source,"masterchainBoc"),
   shardBlock:source.shardBlock
  };
  if(withTransaction){
   result.shardBytes=from(source,"shardBoc");
   result.transactionLt=source.transactionLt;
  }
  if(withAccount){
   result.accountProofBytes=from(source,"accountProofBoc",8*1024*1024);
   result.accountBoc=from(source,"accountBoc",8*1024*1024);
  }
  return result;
 };
 return async expected=>{
  const hash=expected?.statementHash;
  if(expected?.networkGlobalId!==-239||
     typeof hash!=="string"||!HASH.test(hash)||
     ![expected.marketplace,expected.vault,expected.orderId]
       .every(x=>typeof x==="string"))
   throw Error("Pinned Mainnet order identity required before reading proof");
  const file=join(directory,hash+".json");
  const stat=lstatSync(file);
  if(!stat.isFile()||stat.isSymbolicLink()||
     (stat.mode&0o007)!==0||(stat.mode&0o030)!==0||
     (stat.mode&0o040)!==0&&
      (!sharedDir||stat.gid!==dirStat.gid)||
     stat.size<50||stat.size>128*1024*1024)
   throw Error("Private bounded Mainnet evidence JSON required");
  const record=JSON.parse(readFileSync(file,"utf8"));
  if(record?.schemaVersion!==1||record.networkGlobalId!==-239||
     record.statementHash!==hash||
     typeof record.statementBoc!=="string"||
     (expected.statementBoc!==undefined&&
      expected.statementBoc!==record.statementBoc))
   throw Error("Mainnet proof file not bound to exact statement");
  const statement=inspectNetworkStatementBoc(record.statementBoc,-239,now());
  if(statement.statementHash!==hash||statement.marketplace!==expected.marketplace||
     statement.vault!==expected.vault||statement.orderId!==expected.orderId)
   throw Error("Mainnet local evidence identity mismatch");
  const dispatch=transaction(record.dispatch,{withAccount:true});
  const receipt=transaction(record.receipt);
  // Warm historical anchors first. They are immutable, but never substitute
  // for a current authenticated account or the receipt inclusion checks.
  // Even an expired task may leave valid anchors in this process's cache.
  for(const part of [dispatch,receipt])verifyMainnetMasterchainAnchor(part);
  inspectNetworkStatementBoc(record.statementBoc,-239,now());
  // Fetch a genuinely fresh head AFTER slow historical authentication.
  // The transport is untrusted; the full native chain and Merkle checks
  // below remain mandatory for each signer and the submitter.
  // The producer already hands off an untrusted fresh head to every
  // isolated verifier. Prefer that exact snapshot if still recent; avoid
  // four competing HTTP requests per order. Never trust its timestamp or
  // proof flags: derive age from the block and authenticate it below.
  let current=record.current;
  let recent=false;
  if(current){
   const bytes=from(current,"masterchainBoc");
   const time=mainnetMasterchainBlockTime(bytes,current.masterchainBlock);
   recent=time<=now()+30&&now()-time<=45;
  }
  if(!recent){
   const snapshot=await fetchCurrentMainnetEvidenceSnapshot({
    account:statement.vault,minMasterchainSeqno:statement.masterchainSeqno,now
   });
   current=snapshot.current;
  }
  const report=verifyMainnetSettlementChainEvidence({
   statementBoc:record.statementBoc,policy,expectedCodeHash,now:now(),
   dispatch,receipt,
   current:transaction(current,{withAccount:true,withTransaction:false}),
   actionListBoc:from(record,"actionListBoc",131072),
   receiptBodyHash:record.receiptBodyHash
  });
  // Proof work may require several Lite Client round-trips. Re-check
  // validity at completion using the local wall clock, never a task timestamp.
  const finishedAt=Math.floor(Date.now()/1000);
  inspectNetworkStatementBoc(record.statementBoc,-239,finishedAt);
  if(!Number.isSafeInteger(report.currentHeadCreatedAt)||
     report.currentHeadCreatedAt>finishedAt+30||
     finishedAt-report.currentHeadCreatedAt>120)
   throw Error("Mainnet Vault evidence expired during cryptographic verification");
  // Both the signer and submitter supply independently parsed order pins.
  // Do not merge expected metadata into the returned cryptographic report.
  for(const [key,value] of Object.entries(expected)){
   if(key==="statementBoc")continue;
   if(!Object.hasOwn(report,key)||report[key]!==value)
    throw Error("Local Mainnet evidence differs from signed order: "+key);
  }
  if(report.statementHash!==hash||
     report.masterchainProofVerified!==true||
     report.currentVaultStateAuthenticated!==true||
     report.statementReceiptsBound!==true||
     report.actionPreimageVerified!==true)
   throw Error("Mainnet local independent chain evidence incomplete");
  return report;
 };
}
