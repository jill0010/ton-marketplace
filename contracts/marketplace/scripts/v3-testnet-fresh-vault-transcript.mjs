// S08 F03: perform fresh read-only getaccount at a locally authenticated
// Masterchain head. This is a diagnostic: a verified block-to-shard transcript
// does not constitute an independently verified Account Merkle inclusion path.
// Never authorize signing or settlement from this result.
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {isRetryableLiteServerProofFailure} from "./v3-testnet-masterchain-proof.mjs";
import {runLiteAccountTranscript} from "./v3-testnet-shard-proof.mjs";
import {isAbsolute} from "node:path";
import {parseLiteBlockId,assertShardAccountProof} from "./v3-testnet-shard-proof.mjs";
import {readAuthenticatedTestnetHead} from "./v3-testnet-current-head-anchor.mjs";

const PIN="adebf64969273862d88d7bc538fcce3ca045da2b64c1c192da4c41afca0643bb";
const RAW=/^0:[0-9a-f]{64}$/;

export function inspectFreshTestnetVaultTranscript({
 account,head,shardBlock,transcript,
 expectedLastTransactionHash,expectedLastTransactionLt
}){
 if(!RAW.test(account??"")||!head||
    head.networkGlobalId!==-3||head.observedMasterchainHeadAuthenticated!==true||
    head.maySign!==false||head.mayBroadcast!==false||
    !Number.isSafeInteger(head.seqno)||head.seqno<1)
  throw Error("Locally authenticated testnet head and Vault identity required");
 const shard=parseLiteBlockId(shardBlock,0);
 const report=assertShardAccountProof(transcript,{
  account,masterchainBlock:head.masterchainBlock,shardBlock:shard
 });
 if(report.account!==account||report.masterchainBlock!==head.masterchainBlock)
  throw Error("Account transcript mismatched authenticated head");
 if(!/account state is \(account\b/i.test(transcript))
  throw Error("Vault is not an active account in the anchored transcript");
 const tx=[...transcript.matchAll(/(?:^|\n)last transaction lt = ([1-9][0-9]{0,19}) hash = ([0-9a-f]{64})(?=\r?\n|$)/gim)];
 if(tx.length!==1||BigInt(tx[0][1])>=(1n<<64n))
  throw Error("Exactly one valid Vault last transaction required");
 const lastTransactionLt=tx[0][1];
 const lastTransactionHash=tx[0][2].toLowerCase();
 if((expectedLastTransactionHash!==undefined&&
     lastTransactionHash!==expectedLastTransactionHash)||
    (expectedLastTransactionLt!==undefined&&
     lastTransactionLt!==expectedLastTransactionLt))
  throw Error("Vault last transaction differs from pinned historical receipt");
 return Object.freeze({
  networkGlobalId:-3,account,masterchainBlock:head.masterchainBlock,
  shardBlock:shard,lastTransactionHash,lastTransactionLt,
  observedHeadCreatedAt:head.observedHeadCreatedAt??null,
  observedMasterchainHeadAuthenticated:true,
  accountTranscriptBoundToHead:true,
  currentShardMerkleMembershipVerified:false,latestVaultStateVerified:false,
  subsequentTransactionsExcluded:false,maySign:false,mayBroadcast:false
 });
}

export function fetchFreshTestnetVaultTranscript({
 binary,config,account,serverIndex=0,minMasterchainSeqno=1,
 expectedLastTransactionHash,expectedLastTransactionLt,
 headReader=readAuthenticatedTestnetHead,getAccount=runLiteAccountTranscript
}={}){
 if(process.platform!=="linux"||process.arch!=="x64"||
    !RAW.test(account??"")||typeof binary!=="string"||!isAbsolute(binary)||
    typeof config!=="string"||!isAbsolute(config)||
    !Number.isSafeInteger(serverIndex)||serverIndex<0)
  throw Error("Pinned Linux x64 TESTNET Vault inputs required");
 if(createHash("sha256").update(readFileSync(binary)).digest("hex")!==PIN)
  throw Error("Untrusted Lite Client binary");
 const servers=JSON.parse(readFileSync(config,"utf8")).liteservers;
 if(!Array.isArray(servers)||serverIndex>=servers.length)throw Error("Invalid testnet server list");
 for(let offset=0;offset<servers.length;offset++){
 const index=(serverIndex+offset)%servers.length;
 try{
 const head=headReader({binary,config,serverIndex:index,minSeqno:minMasterchainSeqno});
 if(head?.networkGlobalId!==-3||head.observedMasterchainHeadAuthenticated!==true||
    head.maySign!==false||head.mayBroadcast!==false)
  throw Error("Unauthenticated observed Masterchain head");
 const transcript=getAccount(binary,[
  "-C",config,"-i",String(index),"-t","43",
  "-c",`getaccount ${account} ${head.masterchainBlock}`
 ],{encoding:"utf8",timeout:55000,maxBuffer:8*1024*1024,
    stdio:["ignore","pipe","pipe"]});
 // The shard block must be learned from the exact authenticated transcript.
 // Do not let a caller pick a different shard identity or forge a "fresh" flag.
 const pattern=/with respect to blocks (\(-1,[0-9a-f]{16},\d+\):[0-9a-f]{64}:[0-9a-f]{64}) and (\(0,[0-9a-f]{16},\d+\):[0-9a-f]{64}:[0-9a-f]{64})(?![0-9a-f])/gi;
 const found=[...transcript.matchAll(pattern)];
 if(found.length!==1)throw Error("Exactly one anchored Vault shard reference required");
 return inspectFreshTestnetVaultTranscript({
  account,head,shardBlock:found[0][2],transcript,
  expectedLastTransactionHash,expectedLastTransactionLt
 });
 }catch(error){
  if(!isRetryableLiteServerProofFailure(error))throw error;
  console.error("TESTNET current account unavailable on server "+index+"; trying next configured server");
 }
 }
 throw Error("No configured TESTNET server supplied authenticated current Vault state");
}
