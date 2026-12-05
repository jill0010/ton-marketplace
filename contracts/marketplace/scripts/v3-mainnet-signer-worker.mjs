// S09 Mainnet validator-facing loopback relay client.
// This is the production network/identity review path. Signing is deliberately
// closed until independently authenticated MAINNET Masterchain/shard/transaction
// and current Vault proofs are integrated; testnet-only proof routines cannot
// be reused as Mainnet signing authority. No seeds, signatures or broadcasts.
import {readFileSync,lstatSync} from "node:fs";
import {isAbsolute,resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {setTimeout as sleep} from "node:timers/promises";
import {inspectNetworkStatementBoc} from "./v3-testnet-statement-inspect.mjs";
import {createMainnetOrderVaultResolver} from "./v3-mainnet-settlement-worker.mjs";
import {signApprovedStatement} from "./v3-independent-signing.mjs";

const RAW=/^0:[0-9a-f]{64}$/;
const HEX=/^[0-9a-f]{64}$/;
const UINT64=0xffff_ffff_ffff_ffffn;
const KEYS=["marketplace","vault","buyer","orderId","principal","operationId",
 "queryId","epoch","dispatchTemplateHash","dispatchTransactionHash",
 "dispatchMessageHash","receiptTransactionHash","receiptMessageHash"];
const HASHES=["dispatchTemplateHash","dispatchTransactionHash",
 "dispatchMessageHash","receiptTransactionHash","receiptMessageHash"];

export function inspectMainnetSignerTask({task,config,policy,index,now=Math.floor(Date.now()/1000)}={}){
 if(!Number.isInteger(index)||index<0||index>2||
    config?.networkGlobalId!==-239||config?.signerIndex!==index||
    !["mainnet-review-only","mainnet-signing"].includes(config?.mode)||
    !RAW.test(config?.marketplace??"")||
    !Number.isSafeInteger(config?.epoch)||config.epoch<1||
    !Array.isArray(config?.trustedKeys)||config.trustedKeys.length!==3||
    new Set(config.trustedKeys).size!==3||
    config.trustedKeys.some(key=>!HEX.test(key)))
  throw Error("Signer must use isolated Mainnet review-only configuration and three verifier keys");
 if(policy?.networkGlobalId!==-239||policy?.signerIndex!==index||
    policy?.mode!==(config.mode==="mainnet-signing"?"mainnet-order-signing":"mainnet-order-review-only")||
    policy?.marketplace!==config.marketplace||policy?.epoch!==config.epoch||
    !policy.orders||typeof policy.orders!=="object"||Array.isArray(policy.orders))
  throw Error("Independent local Mainnet order review policy required");
 const s=inspectNetworkStatementBoc(task?.statementBoc,-239,now);
 if(s.schemaVersion!==2||!HEX.test(task?.id??"")||
    task.id!==s.statementHash||task.statementHash!==s.statementHash||
    s.marketplace!==config.marketplace||s.epoch!==config.epoch||
    s.principal!=="200000000"||s.settledAmount!==s.principal)
  throw Error("Mainnet signer received a mismatched settlement task");
 const pinned=policy.orders[s.orderId];
 if(!pinned||typeof pinned!=="object"||pinned.networkGlobalId!==-239||
    pinned.schemaVersion!==2||!RAW.test(pinned.vault??"")||
    !RAW.test(pinned.buyer??"")||pinned.principal!=="200000000"||
    !Number.isSafeInteger(pinned.minMasterchainSeqno)||
    pinned.minMasterchainSeqno<1||s.masterchainSeqno<pinned.minMasterchainSeqno||
    BigInt(s.orderId)>UINT64)
  throw Error("Mainnet order lacks an independently pinned signer identity");
 for(const field of HASHES)
  if(!HEX.test(pinned[field]??"")||/^0+$/.test(pinned[field]))
   throw Error("Missing pinned signer receipt commitment: "+field);
 for(const field of KEYS)
  if(String(pinned[field])!==String(s[field]))
   throw Error("Mainnet signer order policy disagrees with statement: "+field);
 // The relay is not evidence, and a locally pinned policy is not finality.
 return Object.freeze({networkGlobalId:-239,signerIndex:index,
  statementHash:s.statementHash,marketplace:s.marketplace,vault:s.vault,
  orderId:s.orderId,epoch:s.epoch,reviewed:true,
  cryptographicMainnetFinalityVerified:false,maySign:false,
  mayBroadcast:false,signed:false});
}

export async function reviewMainnetSignerTask({
 task,config,policy,index,resolveOrderVault,now=Math.floor(Date.now()/1000)
}={}){
 if(typeof resolveOrderVault!=="function")
  throw Error("Mainnet signer requires independent Marketplace order lookup");
 const review=inspectMainnetSignerTask({task,config,policy,index,now});
 const resolved=await resolveOrderVault(Object.freeze({
  networkGlobalId:-239,marketplace:review.marketplace,
  vault:review.vault,orderId:review.orderId
 }));
 if(resolved?.matched!==true||resolved.networkGlobalId!==-239||
    resolved.marketplace!==review.marketplace||
    resolved.vault!==review.vault||resolved.orderId!==review.orderId)
  throw Error("Mainnet signer Vault is not bound to the Marketplace order");
 return review;
}

// Production signer integration. Only locally authenticated chain evidence
// may cross this boundary. Neither a relay message, a policy JSON boolean nor
// TONCenter getter is an acceptable substitute for an independent verifier.
// The release is incomplete until the native Mainnet verifier is wired.
export async function submitVerifiedMainnetSignerPacket({
 task,config,policy,index,token,resolveOrderVault,
 verifyMainnetEvidence,loadSeed,fetcher=fetch,
 now=Math.floor(Date.now()/1000)
}={}){
 if(config?.mode!=="mainnet-signing"||
    policy?.mode!=="mainnet-order-signing"||
    typeof verifyMainnetEvidence!=="function"||
    typeof loadSeed!=="function"||
    typeof fetcher!=="function"||
    typeof token!=="string"||token.length<32||token.length>256||
    token.startsWith("REPLACE_"))
  throw Error("Mainnet signing requires independent authenticated proof and signer-only key provider");
 const review=await reviewMainnetSignerTask({
  task,config,policy,index,resolveOrderVault,now
 });
 const statement=inspectNetworkStatementBoc(task.statementBoc,-239,now);
 const expected=Object.freeze({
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
  dispatchTemplateHash:statement.dispatchTemplateHash
 });
 const verified=await verifyMainnetEvidence(expected);
 for(const key of Object.keys(expected)){
  if(verified?.[key]!==expected[key])
   throw Error("Mainnet authenticated evidence mismatch: "+key);
 }
 if(verified.masterchainProofVerified!==true||
    verified.shardTransactionIncluded!==true||
    verified.currentVaultStateAuthenticated!==true||
    verified.statementReceiptsBound!==true||
    verified.actionPreimageVerified!==true||
    verified.maySign!==false||verified.mayBroadcast!==false)
  throw Error("Mainnet cryptographic transaction proof incomplete: no signing");
 // Recheck expiry immediately before accessing signer-only key material.
 const fresh=inspectNetworkStatementBoc(task.statementBoc,-239,now);
 if(fresh.statementHash!==review.statementHash||
    BigInt(fresh.expiresAt)<=BigInt(now+30))
  throw Error("Mainnet signing candidate expired before key access");
 const seed=await loadSeed(index);
 if(typeof seed!=="string"||!/^[0-9a-f]{64}$/.test(seed))
  throw Error("Invalid isolated Mainnet signing key");
 const packet=signApprovedStatement(fresh.cell,review.statementHash,index,seed);
 if(packet.publicKey!==config.trustedKeys[index]||
    packet.statementHash!==review.statementHash)
  throw Error("Mainnet signer key does not match pinned verifier public key");
 const response=await fetcher("http://127.0.0.1:8788/packets",{
  method:"POST",headers:{authorization:"Bearer "+token,
   "content-type":"application/json"},
  body:JSON.stringify({id:review.statementHash,packet}),
  redirect:"error",signal:AbortSignal.timeout(10000)
 });
 if(!response?.ok)throw Error("Mainnet signer packet relay rejected: "+response?.status);
 const accepted=await response.json();
 if(accepted?.accepted!==true||!Number.isInteger(accepted.collected)||
    accepted.collected<1||accepted.collected>3)
  throw Error("Mainnet relay did not acknowledge exact signer packet");
 return Object.freeze({networkGlobalId:-239,statementHash:review.statementHash,
  orderId:review.orderId,index,signed:true,relayed:true,
  mayBroadcast:false,masterchainFinalized:false});
}

export async function pollMainnetSignerOnce({
 index,config,policy,token,resolveOrderVault,
 verifyMainnetEvidence=null,loadSeed=null,
 fetcher=fetch,now=Math.floor(Date.now()/1000)
}={}){
 if(!Number.isInteger(index)||index<0||index>2||
    typeof token!=="string"||token.length<32||token.length>256||
    token.startsWith("REPLACE_")||typeof fetcher!=="function")
  throw Error("Mainnet signer index and independent relay token required");
 // Validate the local identity before contacting the relay.
 if(!["mainnet-review-only","mainnet-signing"].includes(config?.mode)||
    config.networkGlobalId!==-239||config.signerIndex!==index||
    policy?.networkGlobalId!==-239||policy.signerIndex!==index||
    policy.mode!==(config.mode==="mainnet-signing"?"mainnet-order-signing":"mainnet-order-review-only"))
  throw Error("Mainnet signer mode and independent policy mismatch");
 if(config.mode==="mainnet-signing"&&
    (typeof verifyMainnetEvidence!=="function"||typeof loadSeed!=="function"))
  throw Error("Mainnet signing cannot poll without independently authenticated proof and private key provider");
 const res=await fetcher("http://127.0.0.1:8788/tasks",{
  method:"GET",headers:{authorization:"Bearer "+token,
   accept:"application/json"},redirect:"error",
  signal:AbortSignal.timeout(10000)
 });
 if(!res?.ok)throw Error("Mainnet signer relay HTTP "+res?.status);
 const payload=await res.json();
 if(!Array.isArray(payload?.tasks)||payload.tasks.length>100)
  throw Error("Invalid Mainnet signer task list");
 const seen=new Set(),results=[];
 for(const task of payload.tasks){
  try{
   if(!HEX.test(task?.id??"")||seen.has(task.id))
    throw Error("Invalid or duplicate Mainnet signer task");
   seen.add(task.id);
   if(config.mode==="mainnet-signing"){
    const signed=await submitVerifiedMainnetSignerPacket({
     task,config,policy,index,token,resolveOrderVault,
     verifyMainnetEvidence,loadSeed,fetcher,now
    });
    results.push({orderId:signed.orderId,statementHash:signed.statementHash,
     reviewed:true,signed:true,maySign:false,mayBroadcast:false});
   }else{
    const reviewed=await reviewMainnetSignerTask({
     task,config,policy,index,resolveOrderVault,now
    });
    results.push({orderId:reviewed.orderId,statementHash:reviewed.statementHash,
     reviewed:true,signed:false,maySign:false,mayBroadcast:false});
   }
  }catch(error){
   results.push({id:typeof task?.id==="string"?task.id:null,
    reviewed:false,signed:false,error:error.message});
  }
 }
 return Object.freeze({networkGlobalId:-239,index,checked:results.length,
  reviewed:results.filter(r=>r.reviewed).length,
  signed:results.filter(r=>r.signed===true).length,
  results,maySign:false,mayBroadcast:false});
}
// This preflight is shared by CLI startup and regression checks. It prevents
// an unconnected native verifier from being mistaken for a working Mainnet
// signing daemon. No private key or relay task may be read before it passes.
export function assertMainnetSignerRuntimeReady(config){
 if(config?.networkGlobalId!==-239||
    !["mainnet-review-only","mainnet-signing"].includes(config?.mode))
  throw Error("Invalid Mainnet signer runtime identity");
 assertMainnetSignerRuntimeReady(config);
 return Object.freeze({networkGlobalId:-239,mode:config.mode,
  signingEnabled:false,maySign:false,mayBroadcast:false});
}

export function readPrivateMainnetSignerConfig(path){
 if(typeof path!=="string"||!isAbsolute(path)||/testnet/i.test(path))
  throw Error("Isolated Mainnet signer configuration path required");
 const st=lstatSync(path);
 if(!st.isFile()||st.isSymbolicLink()||(st.mode&0o077)!==0||
    st.size<2||st.size>1048576)
  throw Error("Unsafe Mainnet signer configuration");
 return JSON.parse(readFileSync(path,"utf8"));
}
async function main(){
 const arg=process.argv[2];
 if(!/^[012]$/.test(arg??"")||process.platform!=="linux")
  throw Error("Linux Mainnet signer index required");
 const index=Number(arg);
 const directory="/etc/ton-v3-mainnet-signer-"+index;
 const config=readPrivateMainnetSignerConfig(directory+"/worker.json");
 // The native Mainnet chain verifier is not yet deployed. A signing-mode
 // configuration cannot silently run as read-only or accept relay booleans.
 // Reject before polling or accessing any signing key material.
 if(config.mode!=="mainnet-review-only")
  throw Error("MAINNET_SIGNER_NATIVE_PROOF_VERIFIER_NOT_CONFIGURED");
 const policyPath=directory+"/orders.json";
 const token=process.env.V3_MAINNET_SIGNER_RELAY_TOKEN;
 const apiKey=process.env.TONCENTER_MAINNET_API_KEY;
 if(typeof apiKey!=="string"||apiKey.length<8)
  throw Error("Mainnet signer read-only TONCenter key required");
 const resolveOrderVault=createMainnetOrderVaultResolver({apiKey});
 if(!process.argv.includes("--once")&&!process.argv.includes("--poll"))
  throw Error("Use --once or --poll");
 do{
  try{
   // Refresh the independent order allowlist every poll. The operator can
   // add a newly verified order without restarting all three validators;
   // an unsafe or malformed update fails closed for this poll.
   const policy=readPrivateMainnetSignerConfig(policyPath);
   const result=await pollMainnetSignerOnce({
    index,config,policy,token,resolveOrderVault
   });
   console.log(JSON.stringify({networkGlobalId:-239,index,
    mode:config.mode,checked:result.checked,reviewed:result.reviewed,
    signed:result.signed,maySign:false,mayBroadcast:false}));
   for(const failed of result.results.filter(x=>!x.reviewed))
    console.error("Mainnet signer task rejected:",failed.error);
   if(process.argv.includes("--once")&&result.results.some(x=>!x.reviewed))
    process.exitCode=1;
  }catch(error){
   console.error("Mainnet signer review failed:",error.message);
   if(process.argv.includes("--once"))process.exitCode=1;
  }
  if(process.argv.includes("--once"))break;
  await sleep(15000);
 }while(true);
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))
 await main();
