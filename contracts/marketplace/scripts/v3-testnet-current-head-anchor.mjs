// S08-05 F03: observe and cryptographically anchor a LIVE testnet Masterchain
// head using the pinned official Lite Client and trusted checkpoint.
// This is prerequisite evidence, NOT a current Vault account Merkle proof.
// A latest-head response by itself is not proof that no newer head exists.
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {execFileSync} from "node:child_process";
import {isAbsolute} from "node:path";
import {parseLiteBlockId} from "./v3-testnet-shard-proof.mjs";
import {verifyTestnetMasterchainAnchor} from "./v3-testnet-masterchain-proof.mjs";

const LITE_HASH="adebf64969273862d88d7bc538fcce3ca045da2b64c1c192da4c41afca0643bb";
const LAST=/latest masterchain block known to server is (\(-1,[0-9a-f]{16},\d{1,10}\):[0-9a-f]{64}:[0-9a-f]{64})(?![0-9a-f])/gi;
const BAD=/failed query:|fatal error|invalid proof|proof[^\r\n]*(?:invalid|error)|error checking|cannot deserialize|block handle not in db/i;
const BLOCK=/^\(-1,8000000000000000,(\d+)\):([0-9a-f]{64}):([0-9a-f]{64})$/i;

export function parseTestnetLastMasterchainHead(transcript,{minSeqno=1}={}) {
  if(typeof transcript!=="string"||transcript.length>262144||BAD.test(transcript))
    throw Error("Lite Client last output rejected");
  if(!Number.isSafeInteger(minSeqno)||minSeqno<1)throw Error("Minimum Masterchain height required");
  const matches=[...transcript.matchAll(LAST)];
  if(matches.length<1)throw Error("Lite Client stdout Masterchain head required");
  let block, previousHeight=0;
  for(const match of matches){
    const candidate=parseLiteBlockId(match[1],-1);
    const height=Number(BLOCK.exec(candidate)?.[1]);
    if(!Number.isSafeInteger(height)||height<previousHeight||
       (height===previousHeight&&candidate!==block))
      throw Error("Conflicting or regressing Masterchain heads");
    block=candidate;previousHeight=height;
  }
  // The official client prints the chain time on its selected last head.
  // An absent timestamp is permitted for existing read-only consumers, but
  // signing must fail closed when the timestamp cannot be established.
  const lastMatch=matches[matches.length-1];
  const after=transcript.slice(lastMatch.index+lastMatch[0].length,lastMatch.index+lastMatch[0].length+80);
  const clock=/^ created at (\d{10,11})\b/.exec(after);
  const observedHeadCreatedAt=clock?Number(clock[1]):null;
  const parts=BLOCK.exec(block);
  if(!parts||Number(parts[1])<minSeqno)
    throw Error("Last Masterchain head is below the required height");
  return Object.freeze({
    networkGlobalId:-3,seqno:Number(parts[1]),
    rootHash:parts[2].toLowerCase(),fileHash:parts[3].toLowerCase(),
    masterchainBlock:block,observedHeadCreatedAt,maySign:false,mayBroadcast:false
  });
}

export function readAuthenticatedTestnetHead({
  binary,config,serverIndex=0,minSeqno=1,
  readLast=execFileSync,verifyAnchor=verifyTestnetMasterchainAnchor
}={}) {
  if(process.platform!=="linux"||process.arch!=="x64"||
     typeof binary!=="string"||!isAbsolute(binary)||
     typeof config!=="string"||!isAbsolute(config)||
     !Number.isSafeInteger(serverIndex)||serverIndex<0)
    throw Error("Pinned Linux x64 Lite Client inputs required");
  if(createHash("sha256").update(readFileSync(binary)).digest("hex")!==LITE_HASH)
    throw Error("Untrusted Lite Client executable");
  const transcript=readLast(binary,[
    "-C",config,"-i",String(serverIndex),"-t","43","-c","last"
  ],{encoding:"utf8",timeout:55000,maxBuffer:262144,
     stdio:["ignore","pipe","pipe"]});
  const head=parseTestnetLastMasterchainHead(transcript,{minSeqno});
  // Cryptographic checkpoint -> target chain proof is independently checked.
  // No untrusted relay boolean can replace this local verification.
  const anchor=verifyAnchor({binary,config,serverIndex,seqno:head.seqno,
    rootHash:head.rootHash,fileHash:head.fileHash});
  if(anchor?.networkGlobalId!==-3||
     anchor?.masterchainProofVerified!==true||
     anchor?.masterchainBlock!==head.masterchainBlock)
    throw Error("Observed head not authenticated against the pinned checkpoint");
  return Object.freeze({...head,observedMasterchainHeadAuthenticated:true,
    currentShardMerkleMembershipVerified:false,
    latestVaultStateVerified:false,subsequentTransactionsExcluded:false,
    maySign:false,mayBroadcast:false});
}
