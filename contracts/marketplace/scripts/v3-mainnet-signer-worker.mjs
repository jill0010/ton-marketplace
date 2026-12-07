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
import {createMainnetFilesystemEvidenceVerifier} from "./v3-mainnet-masterchain-proof.mjs";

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
 // Each signer independently opts into proof-backed discovery in its OWN
 // private policy. The producer's discovery flag never authorizes signing.
 // This path is signing-only and still requires authenticated historical,
 // current Vault and action-preimage proofs before any seed is accessed.
 const explicit=Object.hasOwn(policy.orders,s.orderId)?policy.orders[s.orderId]:null;
 const automatic=explicit===null&&config.mode==="mainnet-signing"&&
  policy.autoProofBackedOrders===true;
 const pinned=automatic&&
  Number.isSafeInteger(policy.minMasterchainSeqno)&&
  policy.minMasterchainSeqno>0&&s.masterchainSeqno>=policy.minMasterchainSeqno?
  {...Object.fromEntries(KEYS.map(key=>[key,s[key]])),
   networkGlobalId:-239,schemaVersion:2,
   minMasterchainSeqno:policy.minMasterchainSeqno}:explicit;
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
 verifyMainnetEvidence,loadSeed,fetcher=fetch,restrictedOrderId=null,
 now=Math.floor(Date.now()/1000),currentTime=()=>Math.floor(Date.now()/1000)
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
 if(restrictedOrderId!==null && (restrictedOrderId!=="1"||review.orderId!==restrictedOrderId))
  throw Error("S09 signer cannot sign an order outside single-order acceptance");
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
 // Proof acquisition may consume minutes. Never reuse the polling timestamp
 // for the key-access decision after independent chain verification.
 const keyAccessTime=currentTime();
 if(!Number.isSafeInteger(keyAccessTime)||keyAccessTime<now-30)
  throw Error("Invalid Mainnet signer key-access clock");
 const fresh=inspectNetworkStatementBoc(task.statementBoc,-239,keyAccessTime);
 if(fresh.statementHash!==review.statementHash||
    BigInt(fresh.expiresAt)<=BigInt(keyAccessTime+30))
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
 fetcher=fetch,now=Math.floor(Date.now()/1000),
 currentTime=()=>Math.floor(Date.now()/1000),restrictedOrderId=null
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
     verifyMainnetEvidence,loadSeed,fetcher,now,currentTime,restrictedOrderId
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
export function assertMainnetSignerRuntimeReady(config,{
 verifierReady=false,privateKeyReady=false,releaseApproved=false
}={}){
 if(config?.networkGlobalId!==-239||
    !["mainnet-review-only","mainnet-signing"].includes(config?.mode))
  throw Error("Invalid Mainnet signer runtime identity");
 const signing=config.mode==="mainnet-signing";
 if(signing&&(verifierReady!==true||privateKeyReady!==true||
              releaseApproved!==true))
  throw Error("MAINNET_SIGNER_NATIVE_PROOF_VERIFIER_NOT_CONFIGURED");
 return Object.freeze({networkGlobalId:-239,mode:config.mode,
  signingEnabled:signing,maySign:false,mayBroadcast:false});
}

// Signer-only private seed file; it is never read during startup and is
// accessed only after local cryptographic evidence is recomputed and accepted.
export function readPrivateMainnetSignerSeed(path){
 if(typeof path!=="string"||!isAbsolute(path)||/testnet/i.test(path))
  throw Error("Mainnet signer key path must be absolute and isolated");
 const st=lstatSync(path);
 if(!st.isFile()||st.isSymbolicLink()||(st.mode&0o077)!==0||
    st.size<64||st.size>65||
    (typeof process.getuid==="function"&&st.uid!==process.getuid()))
  throw Error("Mainnet signer key file has unsafe permissions");
 const seed=readFileSync(path,"utf8").trim();
 if(!/^[a-f0-9]{64}$/.test(seed))throw Error("Invalid isolated Mainnet signer seed");
 return seed;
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
 const legacy="0:6de97f05e5fe954504066d512295ccc35db0edb91c6ab2d3f0bdd898791b14a5";
 const v4=process.env.V4_MAINNET_SETTLEMENT_MODE==="true";
 if(v4?(!RAW.test(process.env.V4_MAINNET_MARKETPLACE_RAW??"")||config.marketplace!==process.env.V4_MAINNET_MARKETPLACE_RAW||config.marketplace===legacy||config.marketplace==="0:99c65062b622c4f9eba9524732cf76ff22a1481f009c64ffa76acbe9e8e9f43f"):config.marketplace!==legacy)throw Error("Signer deployment mismatch");
 // The installed service remains review-only by default. Signing mode
 // requires explicit operator release plus a locally pinned proof verifier.
 let verifyMainnetEvidence=null,loadSeed=null;
 if(config.mode==="mainnet-signing"){
  const env=process.env;
  const globallyApproved=v4?(env.V4_SETTLEMENT_RELEASE_APPROVED==="true"&&env.V4_REMOTE_BROADCAST_APPROVED==="true"):(env.V3_MAINNET_S09_ACCEPTANCE_PASSED==="true"&&
    env.V3_MAINNET_RELEASE_APPROVED==="true");
  const singleOrderApproved=!v4&&env.V3_MAINNET_S09_SINGLE_ORDER_SIGNING_APPROVED==="true"&&
    env.V3_MAINNET_S09_SINGLE_ORDER_SETTLEMENT_ENABLED==="true"&&
    env.V3_MAINNET_S09_SINGLE_ORDER_SETTLEMENT_READY==="true";
  if(env.V3_MAINNET_SIGNER_SIGNING_APPROVED!=="true"||
     (!globallyApproved&&!singleOrderApproved)||
     env.V3_MAINNET_NATIVE_EVIDENCE_ENABLED!=="true")
   throw Error("Mainnet signer production release not approved");
  const seedFile=directory+"/seed.hex";
  const seedStat=lstatSync(seedFile);
  if(!seedStat.isFile()||seedStat.isSymbolicLink()||
     (seedStat.mode&0o077)!==0||seedStat.size<64||seedStat.size>65||
     (typeof process.getuid==="function"&&seedStat.uid!==process.getuid()))
   throw Error("Mainnet signer private seed is not staged securely");
  // Signer reads only its own group-readable proof handoff. It still
  // independently authenticates the bytes before private-key access.
  verifyMainnetEvidence=createMainnetFilesystemEvidenceVerifier({
   directory:"/var/lib/ton-v3-mainnet-settlement/evidence/signer-"+index,
   binary:env.V3_MAINNET_LITE_CLIENT_BINARY,
   config:env.V3_MAINNET_LITE_CLIENT_CONFIG,
   policy:{
    owner:env.V3_MAINNET_VAULT_OWNER,
    fundingSource:env.V3_MAINNET_VAULT_FUNDING_SOURCE,
    verifier:env.V3_MAINNET_VAULT_VERIFIER,
    marketplace:config.marketplace
   },
   expectedCodeHash:env.V3_MAINNET_VAULT_CODE_HASH
  });
  loadSeed=async actualIndex=>{
   if(actualIndex!==index)throw Error("Mainnet signer key index mismatch");
   return readPrivateMainnetSignerSeed(seedFile);
  };
 }
 assertMainnetSignerRuntimeReady(config,{
  verifierReady:verifyMainnetEvidence!==null,
  privateKeyReady:loadSeed!==null,
  releaseApproved:config.mode==="mainnet-signing"
 });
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
   const globallyApproved=v4?(process.env.V4_SETTLEMENT_RELEASE_APPROVED==="true"&&process.env.V4_REMOTE_BROADCAST_APPROVED==="true"):(process.env.V3_MAINNET_S09_ACCEPTANCE_PASSED==="true"&&
     process.env.V3_MAINNET_RELEASE_APPROVED==="true");
   const restrictedOrderId=config.mode==="mainnet-signing"&&!globallyApproved?"1":null;
   const result=await pollMainnetSignerOnce({
    index,config,policy,token,resolveOrderVault,
    verifyMainnetEvidence,loadSeed,restrictedOrderId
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
