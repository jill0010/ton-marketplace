// S08-05 F03. TESTNET ONLY. Offline evidence input, locally verified chain proof.
// No transaction submission, no keys, no authorization of automated settlement.
// Usage: node contracts/marketplace/scripts/v3-testnet-live-shard-review.mjs /absolute/evidence.json
import {readFileSync} from "node:fs";
import {isAbsolute} from "node:path";
import {verifyLocallyAnchoredTestnetVaultShard}
 from "./v3-testnet-authenticated-shard-vault.mjs";

const KEYS=[
 "binary","config","masterchainSeqno","masterchainRootHash",
 "masterchainFileHash","shardBlock","blockProofBoc",
 "shardStateProofBoc","account","expectedAccountHash",
 "expectedCodeHash","expectedLastTransactionHash",
 "expectedLastTransactionLt"
];
const MAX=24*1024*1024;

export function inspectTestnetVaultEvidenceFile(filename,{
 read=readFileSync,verify=verifyLocallyAnchoredTestnetVaultShard
}={}){
 if(!isAbsolute(filename??""))
  throw Error("Absolute evidence JSON file path required");
 const bytes=read(filename);
 if(!Buffer.isBuffer(bytes)||bytes.length===0||bytes.length>MAX)
  throw Error("Evidence file must be bounded");
 const evidence=JSON.parse(bytes.toString("utf8"));
 if(!evidence||typeof evidence!=="object"||Array.isArray(evidence))
  throw Error("Evidence must be an object");
 for(const k of KEYS)
  if(evidence[k]===undefined||evidence[k]===null)
   throw Error("Missing evidence field "+k);
 if(!isAbsolute(evidence.binary)||!isAbsolute(evidence.config))
  throw Error("Absolute pinned Lite Client paths required");
 const selected=Object.fromEntries(KEYS.map(k=>[k,evidence[k]]));
 if(typeof selected.blockProofBoc!=="string"||
    typeof selected.shardStateProofBoc!=="string"||
    selected.blockProofBoc.length>12*1024*1024||
    selected.shardStateProofBoc.length>12*1024*1024)
  throw Error("Bounded proof BOCs required");
 // Caller data cannot inject verification functions, override a policy, or
 // introduce privileged signing flags. The real verifier is invoked locally.
 const result=verify(selected);
 if(result?.networkGlobalId!==-3||
    result?.authenticatedShardBlockIdentity!==true||
    result?.locallyVerifiedMasterchainToShardDescriptor!==true||
    result?.locallyVerifiedBlockToVaultAccountPath!==true||
    result?.observedMasterchainHeadAuthenticated!==true||
    result?.proofBoundToObservedMasterchainHead!==true||
    result?.account!==selected.account||
    result?.maySign!==false||result?.mayBroadcast!==false)
  throw Error("Local testnet Vault proof did not meet the review gate");
 return Object.freeze({
  networkGlobalId:-3,account:result.account,
  masterchainBlock:result.masterchainBlock,shardBlock:result.shardBlock,
  accountHash:result.accountHash,
  locallyVerifiedMasterchainToShardDescriptor:true,
  locallyVerifiedBlockToVaultAccountPath:true,
  observedMasterchainHeadAuthenticated:true,
  proofBoundToObservedMasterchainHead:true,
  currentVaultStateVerified:false,maySign:false,mayBroadcast:false
 });
}

if(process.argv[1]&&
 new URL("file://"+process.argv[1]).href===import.meta.url){
 try{
  if(process.argv.length!==3)throw Error("One evidence file argument required");
  console.log(JSON.stringify(inspectTestnetVaultEvidenceFile(process.argv[2])));
 }catch(e){
  console.error("TESTNET_VAULT_PROOF_REJECTED:",e.message);
  process.exitCode=1;
 }
}
