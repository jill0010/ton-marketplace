// Testnet-only read-only shard-descriptor/account-state proof adapter.
// It verifies the official Lite Client's Masterchain -> shard-head proof.
// It does NOT verify that a particular historical refund TX is in that shard.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { isAbsolute } from "node:path";
import { verifyTestnetMasterchainAnchor, isRetryableLiteServerProofFailure, runPinnedLiteClient } from "./v3-testnet-masterchain-proof.mjs";

const PIN="adebf64969273862d88d7bc538fcce3ca045da2b64c1c192da4c41afca0643bb";
const RAW_ACCOUNT=/^(?:0|-1):[a-fA-F0-9]{64}$/;
const BLOCK=/^\((-1|0),([0-9a-f]{16}),(\d{1,10})\):([0-9a-f]{64}):([0-9a-f]{64})$/i;
const BAD=/failed query:|fatal error|invalid proof|proof[^\r\n]*(?:invalid|error)|error checking|cannot deserialize|shard configuration mismatch|error in shard configuration|mismatch|block handle not in db/i;

export function parseLiteBlockId(input,workchain){
 if(typeof input!=="string"||input.length>260)throw Error("Invalid block ID");
 const m=BLOCK.exec(input);
 if(!m||Number(m[1])!==workchain||Number(m[3])>4294967295||Number(m[3])<1)
   throw Error("Invalid block identity");
 if(workchain===-1&&m[2].toLowerCase()!=="8000000000000000")throw Error("Unexpected Masterchain shard ID");
 return `(${m[1]},${m[2].toUpperCase()},${Number(m[3])}):${m[4].toUpperCase()}:${m[5].toUpperCase()}`;
}

export function assertShardAccountProof(log,{account,masterchainBlock,shardBlock}){
 if(typeof log!=="string"||log.length>8*1024*1024)throw Error("Invalid Lite Client proof transcript");
 if(!RAW_ACCOUNT.test(account))throw Error("Invalid account address");
 const mc=parseLiteBlockId(masterchainBlock,-1),shard=parseLiteBlockId(shardBlock,0);
 const clean=log.replace(/\x1b\[[0-9;]*m/g,"");
 if(BAD.test(clean))throw Error("Lite Client rejected shard proof");
 // Require exact, unambiguous MC/shard identities emitted by official
 // getaccount after validating the account-state and shard Merkle proof.
 const refs=[...clean.matchAll(/with respect to blocks (\(-1,[0-9a-f]{16},\d+\):[0-9a-f]{64}:[0-9a-f]{64}) and (\(0,[0-9a-f]{16},\d+\):[0-9a-f]{64}:[0-9a-f]{64})(?![0-9a-f])/gi)];
 if(refs.length!==1||parseLiteBlockId(refs[0][1],-1)!==mc||parseLiteBlockId(refs[0][2],0)!==shard)
   throw Error("Exact authenticated Masterchain/shard descriptor required");
 // The transcript must explicitly name the exact Vault requested. A valid
 // shard identity alone cannot bind a different account to this proof.
 const accountLines=[...clean.matchAll(/got account state for ((?:0|-1):[0-9a-f]{64})(?![0-9a-f])/gi)];
 if(accountLines.length!==1||accountLines[0][1].toLowerCase()!==account.toLowerCase())
   throw Error("Lite Client transcript account identity mismatch");
 if(!/account state is (?:empty|[\s\S]{1,100})/i.test(clean))
   throw Error("Lite Client did not confirm account state");
 // Never interpret a getaccount transcript as a current-state Merkle proof.
 // It cannot bind a supplied Account BOC to the most recent shard-state root.

 return {masterchainBlock:mc,shardBlock:shard,account:account.toLowerCase(),
   shardDescriptorChecked:true,transactionInclusionVerified:false,maySign:false};
}

// Official client emits account identity on stderr and state on stdout.
export function runLiteAccountTranscript(binary,args,options){
 const result=runPinnedLiteClient(binary,args,options,spawnSync);
 if(result.error)throw result.error;
 if(result.status!==0||result.signal){
  const error=Error("Lite Client account query failed (status "+result.status+", signal "+result.signal+")");
  error.stdout=result.stdout; error.stderr=result.stderr;
  throw error;
 }
 return String(result.stderr??"")+"\n"+String(result.stdout??"");
}

export function verifyTestnetShardAccount({
 binary,config,masterchainSeqno,masterchainRootHash,masterchainFileHash,
 shardBlock,account,serverIndex=0
}){
 // Recompute the trusted MC proof locally. No JSON supplied by a relay
 // can claim it has already been verified.
 const masterchain=verifyTestnetMasterchainAnchor({
   binary,config,seqno:masterchainSeqno,rootHash:masterchainRootHash,
   fileHash:masterchainFileHash,serverIndex
 });
 if(!masterchain.masterchainProofVerified||masterchain.networkGlobalId!==-3)
   throw Error("No authenticated Masterchain anchor");
 if(!RAW_ACCOUNT.test(account)||!isAbsolute(binary)||!isAbsolute(config))
   throw Error("Invalid signer proof paths or account");
 if(createHash("sha256").update(readFileSync(binary)).digest("hex")!==PIN)
   throw Error("Untrusted official Lite Client");
 const expectedShard=parseLiteBlockId(shardBlock,0);
 const servers=JSON.parse(readFileSync(config,"utf8")).liteservers;
 const preferred=masterchain.verifiedServerIndex;
 if(!Number.isInteger(preferred)||preferred<0||preferred>=servers.length)throw Error("Missing verified server identity");
 for(let offset=0;offset<servers.length;offset++){
  const index=(preferred+offset)%servers.length;
  try{
   const output=runLiteAccountTranscript(binary,[
    "-C",config,"-i",String(index),"-t","43",
    "-c",`getaccount ${account.toLowerCase()} ${masterchain.masterchainBlock}`
   ],{encoding:"utf8",timeout:55000,maxBuffer:8*1024*1024,stdio:["ignore","pipe","pipe"]});
   const proof=assertShardAccountProof(output,{account,masterchainBlock:masterchain.masterchainBlock,shardBlock:expectedShard});
   return {networkGlobalId:-3,masterchainProofVerified:true,...proof,
    cryptographicTransactionInclusionVerified:false,maySign:false};
  }catch(error){
   if(!isRetryableLiteServerProofFailure(error))throw error;
   process.stderr.write("TESTNET historical account unavailable on server "+index+"; trying next configured server\n");
  }
 }
 throw Error("No configured TESTNET Lite Server supplied the exact authenticated historical account");
}
