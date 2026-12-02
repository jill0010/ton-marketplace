// S08 F03 read-only, pinned-Lite-Client snapshot consistency gate.
// Query the same Vault at two independently authenticated Masterchain heads.
// This detects immediately observable state changes but is NOT a Merkle
// inclusion proof, cannot guarantee freshness, and never releases signing.
import {fetchFreshTestnetVaultTranscript} from "./v3-testnet-fresh-vault-transcript.mjs";
import {inspectTestnetStatementBoc} from "./v3-testnet-statement-inspect.mjs";

const HEX=/^[0-9a-f]{64}$/;
const BLOCK=/^\(-1,8000000000000000,(\d+)\):[0-9a-f]{64}:[0-9a-f]{64}$/i;

export function compareVaultObservedHeads({
 statementBoc,first,second,requiredAdvance=1,
 now=Math.floor(Date.now()/1000)
}={}){
 const statement=inspectTestnetStatementBoc(statementBoc,now);
 if(statement.schemaVersion!==2||statement.networkGlobalId!==-3)
  throw Error("Testnet schema-2 settlement statement required");
 if(!Number.isSafeInteger(requiredAdvance)||requiredAdvance<1||requiredAdvance>100)
  throw Error("A positive bounded head advance is required");
 for(const [name,report] of [["first",first],["second",second]]){
  if(!report||report.account!==statement.vault||report.networkGlobalId!==-3||
     report.observedMasterchainHeadAuthenticated!==true||
     report.accountTranscriptBoundToHead!==true||
     report.currentShardMerkleMembershipVerified!==false||
     report.latestVaultStateVerified!==false||
     report.maySign!==false||report.mayBroadcast!==false||
     typeof report.masterchainBlock!=="string"||
     !BLOCK.test(report.masterchainBlock)||
     typeof report.shardBlock!=="string")
   throw Error("Untrusted "+name+" Vault observation");
 }
 const a=Number(BLOCK.exec(first.masterchainBlock)[1]);
 const b=Number(BLOCK.exec(second.masterchainBlock)[1]);
 if(!Number.isSafeInteger(a)||!Number.isSafeInteger(b)||
    a<statement.masterchainSeqno||b-a<requiredAdvance)
  throw Error("Masterchain observations are stale or non-monotonic");
 if(a===b||first.masterchainBlock===second.masterchainBlock)
  throw Error("Distinct authenticated heads required");
 return Object.freeze({
  networkGlobalId:-3,statementHash:statement.statementHash,
  vault:statement.vault,firstMasterchainSeqno:a,secondMasterchainSeqno:b,
  observedHeadAdvanced:true,
  accountProofBytesVerified:false,
  currentShardMerkleMembershipVerified:false,
  subsequentTransactionsExcluded:false,
  latestVaultStateVerified:false,
  maySign:false,mayBroadcast:false
 });
}

export function observeVaultHeadProgression({
 statementBoc,binary,config,serverIndex=0,requiredAdvance=1,
 fetchVault=fetchFreshTestnetVaultTranscript,
 now=Math.floor(Date.now()/1000)
}={}){
 const s=inspectTestnetStatementBoc(statementBoc,now);
 const first=fetchVault({binary,config,account:s.vault,serverIndex,
  minMasterchainSeqno:s.masterchainSeqno});
 if(!first||typeof first.masterchainBlock!=="string")throw Error("Missing first Vault observation");
 const match=BLOCK.exec(first.masterchainBlock);
 if(!match)throw Error("Invalid first authenticated head");
 const second=fetchVault({binary,config,account:s.vault,serverIndex,
  minMasterchainSeqno:Number(match[1])+requiredAdvance});
 return compareVaultObservedHeads({statementBoc,first,second,requiredAdvance,now});
}
