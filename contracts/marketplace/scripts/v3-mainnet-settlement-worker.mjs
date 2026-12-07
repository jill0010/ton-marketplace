// S09 Mainnet quorum assembly. No signer seeds, wallet, or transaction broadcasting.
import {readFileSync,writeFileSync,mkdirSync,lstatSync,openSync,closeSync,existsSync,readdirSync,renameSync,unlinkSync} from "node:fs";
import {execFileSync} from "node:child_process";
import {createHash,randomUUID} from "node:crypto";
import {isAbsolute,join,resolve,dirname} from "node:path";
import {pathToFileURL,fileURLToPath} from "node:url";
import {setTimeout as sleep} from "node:timers/promises";
import {Cell} from "@ton/core";
import {assembleValidatedMainnetSettlement} from "./v3-testnet-settlement-assembly.mjs";
import {processMainnetSettlementInbox,enqueueIndexedMainnetOrders} from "./v3-mainnet-settlement-task-generator.mjs";
import {acquireMainnetIndexedRefundEvidence} from "./v3-mainnet-payment-proof-acquire.mjs";
import {inspectNetworkStatementBoc} from "./v3-testnet-statement-inspect.mjs";
import {createS09SupabaseSettlementTransport} from "./v3-mainnet-supabase-settlement-transport.mjs";
import {createMainnetFilesystemEvidenceVerifier,fetchCurrentMainnetEvidenceSnapshot,fetchMainnetHistoricalTransactionSnapshot} from "./v3-mainnet-masterchain-proof.mjs";

const hex=/^[0-9a-f]{64}$/;
export async function assembleMainnetReadyOnce({config,relayCall,saveRecord,prepareRecord,now=Math.floor(Date.now()/1000)}){
 if(config?.networkGlobalId!==-239||config?.mode!=="assemble-only")throw Error("Mainnet assembly-only configuration required");
 if(typeof relayCall!=="function"||typeof saveRecord!=="function")throw Error("Missing authenticated relay or durable store");
 const response=await relayCall("/ready");
 if(!Array.isArray(response?.tasks)||response.tasks.length>100)throw Error("Invalid ready task list");
 const seen=new Set();
 const result={ready:response.tasks.length,prepared:0,alreadyPrepared:0,rejected:0,mayBroadcast:false};
 for(const task of response.tasks){
  try{
   const id=task?.id;
   if(typeof id!=="string"||!hex.test(id)||seen.has(id))throw Error("Invalid or duplicate task ID");
   seen.add(id);
   const signed=await relayCall("/assemble",{id});
   const record=assembleValidatedMainnetSettlement(signed,config,now);
   if(record.statementHash!==id||record.networkGlobalId!==-239||record.quorumVerified!==true||record.mayBroadcast!==false)
    throw Error("Invalid Mainnet quorum identity");
   // An already-expired statement must never enter a queue that could later
   // be consumed for settlement submission. No transaction is sent here.
   if(BigInt(record.expiresAt)<=BigInt(now+120))throw Error("Insufficient Mainnet settlement validity");
   // Preserve the statement BOC alongside the independently verified quorum.
  // A later production submission adapter must re-check both originals
  // against the pinned epoch, on-chain Vault state and authenticated chain
  // receipts; it cannot use this record as a broadcast permission.
  const stored=await saveRecord({
    ...record,
    statementBoc:signed.statementBoc,
    signatureBundleBoc:signed.signatureBundleBoc,
  });
   if(stored!=="existing"&&stored!=="created")throw Error("Unknown durable store result");
   // Persist the verified quorum first. Revalidate from the saved bytes
   // before creating a durable order-level preparation lock.
   if(prepareRecord){
    if(typeof prepareRecord!=="function")throw Error("Invalid Mainnet preparation adapter");
    const prepared=await prepareRecord(id);
    if(prepared.statementHash!==id||prepared.networkGlobalId!==-239||
       prepared.mayBroadcast!==false||(!prepared.lockCreated&&!prepared.blocked))
     throw Error("Invalid Mainnet prepared order result");
   }
   if(stored==="existing")result.alreadyPrepared++;
   else result.prepared++;
  }catch(error){
   result.rejected++;
   // Never write a partially verified settlement BOC.
   console.error("Mainnet assembly rejected:",error.message);
  }
 }
 return Object.freeze(result);
}

// Durable per-order settlement preparation, never a broadcast authorization.
// A refreshed statement hash cannot hide a previous attempt for the same
// (network, Marketplace, Vault, order) identity.
export function mainnetSettlementOrderKey(record) {
 if(record?.networkGlobalId!==-239||
    typeof record.marketplace!=="string"||!/^0:[0-9a-f]{64}$/.test(record.marketplace)||
    typeof record.vault!=="string"||!/^0:[0-9a-f]{64}$/.test(record.vault)||
    typeof record.orderId!=="string"||!/^[1-9][0-9]{0,19}$/.test(record.orderId)||
    BigInt(record.orderId)>0xffff_ffff_ffff_ffffn)
  throw Error("Invalid Mainnet settlement order identity");
 return createHash("sha256").update(JSON.stringify([
  -239,record.marketplace,record.vault,record.orderId
 ])).digest("hex");
}
function privateMainnetStoreDirectory(out) {
 if(typeof out!=="string"||!isAbsolute(out)||/testnet/i.test(out))
  throw Error("Isolated absolute Mainnet store required");
 if(!existsSync(out))mkdirSync(out,{recursive:true,mode:0o700});
 const stat=lstatSync(out);
 if(!stat.isDirectory()||stat.isSymbolicLink()||(stat.mode&0o022)!==0)
  throw Error("Mainnet store must be a private real directory");
 return out;
}
export function inspectMainnetPreparedRecord(record,config,now=Math.floor(Date.now()/1000)) {
 if(record?.networkGlobalId!==-239||record.quorumVerified!==true||
    record.mayBroadcast!==false||typeof record.statementHash!=="string"||
    !hex.test(record.statementHash)||typeof record.statementBoc!=="string"||
    typeof record.signatureBundleBoc!=="string"||
    typeof record.bodyBoc!=="string")
  throw Error("Invalid Mainnet settlement record");
 const regenerated=assembleValidatedMainnetSettlement({
  statementBoc:record.statementBoc,statementHash:record.statementHash,
  signatureBundleBoc:record.signatureBundleBoc
 },config,now);
 for(const field of ["statementHash","bodyBoc","marketplace","vault","orderId",
                      "epoch","expiresAt","networkGlobalId","quorumVerified","mayBroadcast"])
  if(record[field]!==regenerated[field])
   throw Error("Mainnet prepared settlement record changed: "+field);
 if(BigInt(regenerated.expiresAt)<=BigInt(now+120))
  throw Error("Mainnet settlement record expires too soon");
 return Object.freeze({
  statementHash:regenerated.statementHash,networkGlobalId:-239,
  marketplace:regenerated.marketplace,vault:regenerated.vault,
  orderId:regenerated.orderId,epoch:regenerated.epoch,expiresAt:regenerated.expiresAt,
  orderKey:mainnetSettlementOrderKey(regenerated),mayBroadcast:false
 });
}
export function createMainnetSubmissionQueue(out,{config,now=()=>Math.floor(Date.now()/1000)}={}) {
 privateMainnetStoreDirectory(out);
 if(config?.networkGlobalId!==-239||config?.mode!=="assemble-only")
  throw Error("Pinned Mainnet assembly configuration required");
 const recordsDir=out;
 return {
  prepare(statementHash) {
   if(typeof statementHash!=="string"||!hex.test(statementHash))
    throw Error("Invalid Mainnet statement hash");
   const path=join(recordsDir,statementHash+".json");
   const stat=lstatSync(path);
   if(!stat.isFile()||stat.isSymbolicLink()||(stat.mode&0o022)!==0||stat.size>65536)
    throw Error("Unsafe Mainnet settlement record");
   const record=JSON.parse(readFileSync(path,"utf8"));
   const checked=inspectMainnetPreparedRecord(record,config,now());
   if(checked.statementHash!==statementHash)throw Error("Prepared record filename conflict");
   const lock=join(recordsDir,"order-"+checked.orderKey+".preparing");
   // The lock is not automatically deleted on error or expiry. An operator must
   // reconcile an uncertain attempt rather than permitting a new signature.
   let fd;
   try{
    fd=openSync(lock,"wx",0o600);
    writeFileSync(fd,JSON.stringify({
     networkGlobalId:-239,marketplace:checked.marketplace,
     vault:checked.vault,orderId:checked.orderId,
     statementHash:checked.statementHash,createdAt:Date.now(),
     stage:"prepared-only",mayBroadcast:false
    }));
    return Object.freeze({...checked,lockCreated:true});
   }catch(error){
    if(error.code==="EEXIST")
     return Object.freeze({...checked,lockCreated:false,blocked:true,mayBroadcast:false});
    throw error;
   }finally{if(fd!==undefined)closeSync(fd);}
  }
 };
}
// Produce an immutable, read-only order lifecycle snapshot from local
// authenticated 3/3 assembly data. This is operational progress only, never
// a claim that a chain settlement was submitted or finalized.
export function createMainnetSettlementStatusSnapshot(out,{config,now=()=>Math.floor(Date.now()/1000)}={}) {
 privateMainnetStoreDirectory(out);
 if(config?.networkGlobalId!==-239||config?.mode!=="assemble-only")
  throw Error("Pinned Mainnet assembly configuration required");
 return statementHash=>{
  if(typeof statementHash!=="string"||!hex.test(statementHash))
   throw Error("Invalid Mainnet statement hash");
  const path=join(out,statementHash+".json");
  const stat=lstatSync(path);
  if(!stat.isFile()||stat.isSymbolicLink()||(stat.mode&0o022)!==0||stat.size>65536)
   throw Error("Unsafe Mainnet settlement record");
  const record=JSON.parse(readFileSync(path,"utf8"));
  // Revalidate historical signatures inside the original short window.
  // This read-only snapshot never renews submission eligibility.
  const observedNow=now();
  // Stored expiry is serialized as a decimal string, not a JS number.
  // Bound the historical replay to the original signed interval.
  if(!Number.isSafeInteger(observedNow)||
     typeof record.expiresAt!=="string"||
     !/^[1-9][0-9]{0,19}$/.test(record.expiresAt)||
     BigInt(record.expiresAt)>BigInt(Number.MAX_SAFE_INTEGER)||
     Number(record.expiresAt)<=121)
   throw Error("Invalid Mainnet historical validity");
  const historicalTime=Math.min(observedNow,Number(record.expiresAt)-121);
  const checked=inspectMainnetPreparedRecord(record,config,historicalTime);
  if(checked.statementHash!==statementHash)throw Error("Mainnet statement file identity conflict");
  const lockPath=join(out,"order-"+checked.orderKey+".preparing");
  let stage="quorum_assembled";
  if(existsSync(lockPath)){
   const lockInfo=lstatSync(lockPath);
   if(!lockInfo.isFile()||lockInfo.isSymbolicLink()||(lockInfo.mode&0o022)!==0||lockInfo.size>8192)
    throw Error("Unsafe Mainnet settlement order lock");
   const lock=JSON.parse(readFileSync(lockPath,"utf8"));
   if(lock.networkGlobalId!==-239||lock.marketplace!==checked.marketplace||
      lock.vault!==checked.vault||lock.orderId!==checked.orderId||
      lock.statementHash!==statementHash||lock.stage!=="prepared-only"||
      lock.mayBroadcast!==false)
    throw Error("Mainnet settlement order lock conflicts with quorum");
   stage="prepared_only";
  }
  let submitted=false;
  // Report a wallet submission as unfinalized, never as settled funds.
  // Persisted attempts remain visible when a process restarts; do not
  // overwrite the order's on-chain status with a local success message.
 const sending=join(out,"order-"+checked.orderKey+".submitting");
  const observed=join(out,"order-"+checked.orderKey+".vault-observed.json");
  for(const [file,type] of [[sending,"uncertain"],[observed,"observed"]]){
   if(!existsSync(file))continue;
   const info=lstatSync(file);
   if(!info.isFile()||info.isSymbolicLink()||(info.mode&0o022)!==0||info.size>8192)
    throw Error("Unsafe Mainnet submission status file");
   const entry=JSON.parse(readFileSync(file,"utf8"));
   if(entry.networkGlobalId!==-239||entry.marketplace!==checked.marketplace||
      entry.vault!==checked.vault||entry.orderId!==checked.orderId||
      entry.statementHash!==statementHash)
    throw Error("Mainnet submission status identity conflict");
   if(type==="uncertain"){
    if(entry.stage!=="uncertain-submission"||entry.mayBroadcast!==false)
     throw Error("Unsafe Mainnet uncertain submission state");
    stage="submission_uncertain";
   }else{
    if(entry.stage!=="vault-observed-unfinalized"||
       entry.masterchainFinalized!==false||!existsSync(sending))
     throw Error("Mainnet Vault observation is not a settlement proof");
    stage="vault_observed_unfinalized";
    submitted=true;
   }
  }
  return Object.freeze({
   networkGlobalId:-239,marketplace:checked.marketplace,
   vault:checked.vault,orderId:checked.orderId,
   statementHash,stage,quorumVerified:true,maySign:false,
   mayBroadcast:false,submitted,finalized:false
  });
 };
}
// Resolve the actual Vault bound to this order by the deployed Marketplace.
// RPC agreement is a preflight identity check, not authenticated finality;
// the Acton submission script re-checks the same binding before sending.
export function createMainnetOrderVaultResolver({apiKey,fetcher=fetch}={}){
 if(typeof apiKey!=="string"||apiKey.length<8||apiKey.length>256||
    typeof fetcher!=="function")throw Error("Mainnet Marketplace read-only RPC credentials required");
 return async identity=>{
  if(identity?.networkGlobalId!==-239||
     typeof identity.marketplace!=="string"||!/^0:[0-9a-f]{64}$/.test(identity.marketplace)||
     typeof identity.vault!=="string"||!/^0:[0-9a-f]{64}$/.test(identity.vault)||
     typeof identity.orderId!=="string"||!/^[1-9][0-9]{0,19}$/.test(identity.orderId)||
     BigInt(identity.orderId)>0xffff_ffff_ffff_ffffn)
   throw Error("Unpinned Mainnet order Vault lookup");
  const res=await fetcher("https://toncenter.com/api/v3/runGetMethod",{
   method:"POST",headers:{"content-type":"application/json","X-API-Key":apiKey},
   body:JSON.stringify({address:identity.marketplace,method:"marketplaceReserveVaultV3",
    stack:[{type:"num",value:identity.orderId}]}),
   redirect:"error",signal:AbortSignal.timeout(10000)
  });
  if(!res?.ok)throw Error("Mainnet order Vault getter unavailable");
  const payload=await res.json();
  const data=payload?.result&&typeof payload.result==="object"?payload.result:payload;
  const entry=data?.stack?.[0];
  // TONCenter v3 returns a stack object; v2-compatible gateways return
  // [type,{bytes}] tuples. Read-only getter validation remains fail-closed.
  const entryType=Array.isArray(entry)?entry[0]:entry?.type;
  const entryValue=Array.isArray(entry)?entry[1]:entry?.value;
  const boc=typeof entryValue==="string"?entryValue:entryValue?.bytes;
  if(payload?.ok===false||payload?.success===false||data?.exit_code!==0||
     !Array.isArray(data.stack)||data.stack.length!==1||
     !["slice","cell","tvm.Slice","tvm.Cell"].includes(entryType)||typeof boc!=="string"||
     boc.length<16||boc.length>4096||!/^[A-Za-z0-9+/]+={0,2}$/.test(boc))
   throw Error("Invalid Mainnet Marketplace Vault getter response");
  const cells=Cell.fromBoc(Buffer.from(boc,"base64"));
  if(cells.length!==1)throw Error("Invalid Mainnet order Vault BOC");
  const slice=cells[0].beginParse();
  const address=slice.loadAddress();
  if(!address||slice.remainingBits!==0||slice.remainingRefs!==0)
   throw Error("Invalid Mainnet order Vault address");
  const boundVault=address.toRawString();
  if(boundVault!==identity.vault)
   throw Error("Mainnet order Vault differs from signed settlement");
  return Object.freeze({networkGlobalId:-239,marketplace:identity.marketplace,
   orderId:identity.orderId,vault:boundVault,matched:true});
 };
}
// Production submission adapter for S09. Current installed systemd service
// intentionally runs with mode=assemble-only, so this path cannot execute.
// The broadcaster is separately gated and never called by the resident
// assembly process. Every uncertain send is locked across process restarts.
export function createMainnetSettlementSubmitter(out,{
 config,actonBinary,authorizedSender,releaseApproved=false,
 executor=execFileSync,remoteSubmit=null,observeVault=null,resolveOrderVault=null,
 verifyMainnetEvidence=null,restrictedOrderId=null,now=()=>Math.floor(Date.now()/1000),
 currentTime=()=>Math.floor(Date.now()/1000)
}={}){
 privateMainnetStoreDirectory(out);
 if(releaseApproved!==true||config?.mode!=="mainnet-submit"||
    config?.networkGlobalId!==-239)
  throw Error("S09 Mainnet transaction submission not released");
 if((remoteSubmit!==null && typeof remoteSubmit!=="function")||
    (remoteSubmit===null && (typeof actonBinary!=="string"||!isAbsolute(actonBinary)||
      /testnet/i.test(actonBinary)||!existsSync(actonBinary)))||
    !/^0:[0-9a-f]{64}$/.test(authorizedSender??"")||
    typeof config.owner!=="string"||!/^0:[0-9a-f]{64}$/.test(config.owner)||
    ![config.marketplace,config.owner].includes(authorizedSender))
  throw Error("S09 Mainnet contract and wallet identity not pinned");
 // A production send must have the independent read-only Vault observer
 // configured BEFORE wallet execution. Never broadcast a Mainnet settlement
 // that the resident worker cannot reconcile after a process restart.
 if(typeof observeVault!=="function")
  throw Error("Mainnet settlement requires configured Vault observer");
 if(typeof resolveOrderVault!=="function")
  throw Error("Mainnet settlement requires live per-order Marketplace Vault resolver");
 if(typeof verifyMainnetEvidence!=="function")
  throw Error("Mainnet settlement requires independently authenticated transaction finality");
 return async statementHash=>{
  if(typeof statementHash!=="string"||!hex.test(statementHash))
   throw Error("Invalid Mainnet settlement statement ID");
  const recordPath=join(out,statementHash+".json");
  const stat=lstatSync(recordPath);
  if(!stat.isFile()||stat.isSymbolicLink()||(stat.mode&0o022)!==0||stat.size>65536)
   throw Error("Unsafe Mainnet submission record");
  const record=JSON.parse(readFileSync(recordPath,"utf8"));
  const checked=inspectMainnetPreparedRecord(record,{...config,mode:"assemble-only"},now());
  if(checked.statementHash!==statementHash||checked.marketplace!==config.marketplace)
   throw Error("S09 Mainnet submission identity mismatch");
  // S09 acceptance broadcasts only the first verified on-chain order.
  if(restrictedOrderId!==null &&
     (restrictedOrderId!=="1"||checked.orderId!==restrictedOrderId))
   throw Error("S09 single-order settlement cannot submit another order");
  const lockPath=join(out,"order-"+checked.orderKey+".preparing");
  const lockStat=lstatSync(lockPath);
  if(!lockStat.isFile()||lockStat.isSymbolicLink()||(lockStat.mode&0o022)!==0||lockStat.size>8192)
   throw Error("Unsafe Mainnet order lock");
  const lock=JSON.parse(readFileSync(lockPath,"utf8"));
  if(lock.networkGlobalId!==-239||lock.marketplace!==checked.marketplace||
     lock.vault!==checked.vault||lock.orderId!==checked.orderId||
     lock.statementHash!==statementHash||lock.stage!=="prepared-only"||
     lock.mayBroadcast!==false)
   throw Error("Mainnet order not safely prepared for submission");
  // Resolve before creating the irreversible submission lock. This is an
  // independent read-only check of the on-chain order-to-Vault binding.
  const bound=await resolveOrderVault(Object.freeze({networkGlobalId:-239,
   marketplace:checked.marketplace,orderId:checked.orderId,vault:checked.vault}));
  if(bound?.matched!==true||bound.networkGlobalId!==-239||
     bound.marketplace!==checked.marketplace||bound.orderId!==checked.orderId||
     bound.vault!==checked.vault)
   throw Error("Mainnet Marketplace order Vault binding not verified");
  // A 3/3 quorum and RPC getter do not establish transaction finality.
  // Verify authenticated Masterchain inclusion and current Vault state
  // independently before creating an irreversible per-order send lock.
  const statement=inspectNetworkStatementBoc(record.statementBoc,-239,now());
  const verified=await verifyMainnetEvidence(Object.freeze({
   networkGlobalId:-239,statementHash,statementBoc:record.statementBoc,
   marketplace:checked.marketplace,vault:checked.vault,orderId:checked.orderId,
   buyer:statement.buyer,principal:statement.principal,epoch:checked.epoch,
   masterchainSeqno:statement.masterchainSeqno,
   dispatchTransactionHash:statement.dispatchTransactionHash,
   dispatchMessageHash:statement.dispatchMessageHash,
   receiptTransactionHash:statement.receiptTransactionHash,
   receiptMessageHash:statement.receiptMessageHash
  }));
  if(verified?.networkGlobalId!==-239||verified.statementHash!==statementHash||
     verified.marketplace!==checked.marketplace||verified.vault!==checked.vault||
     verified.orderId!==checked.orderId||
     verified.masterchainProofVerified!==true||
     verified.shardTransactionIncluded!==true||
     verified.currentVaultStateAuthenticated!==true||
     verified.statementReceiptsBound!==true||
     verified.maySign!==false||verified.mayBroadcast!==false)
   throw Error("Mainnet settlement lacks authenticated finality and current Vault evidence");
  // Verify the exact c5 action was authenticated, not merely a Vault getter.
 if(verified.actionPreimageVerified!==true)
  throw Error("Mainnet settlement requires authenticated c5 action preimage");
 // The proof may take minutes. Re-evaluate statement expiry just before the
 // durable submission lock and wallet invocation using the real wall clock.
 const sendTime=currentTime();
 if(!Number.isSafeInteger(sendTime))
  throw Error("Invalid Mainnet settlement send clock");
 const fresh=inspectNetworkStatementBoc(record.statementBoc,-239,sendTime);
 if(fresh.statementHash!==statementHash||
    BigInt(fresh.expiresAt)<=BigInt(sendTime+30))
  throw Error("Mainnet settlement candidate expired before wallet execution");
 // Wallet busy is a queue deferral, never a wallet attempt. Do not create
 // an irreversible local order lock while the wallet lane is occupied.
 if(remoteSubmit!==null){
  if(typeof remoteSubmit.preflight!=="function")
   throw Error("S09 remote wallet lane preflight is required");
  if(await remoteSubmit.preflight()!==true)
   throw Error("Mainnet V5R1 wallet lane busy; no local submission attempted");
 }
 const sending=join(out,"order-"+checked.orderKey+".submitting");
  const fd=openSync(sending,"wx",0o600);
  try{writeFileSync(fd,JSON.stringify({
   networkGlobalId:-239,marketplace:checked.marketplace,vault:checked.vault,
   orderId:checked.orderId,statementHash,startedAt:Date.now(),
   stage:"uncertain-submission",mayBroadcast:false
  }));}finally{closeSync(fd);}
  // No automatic retries: a crash, timeout or wallet rejection leaves this
  // per-order lock in place until independently reconciled against the chain.
  const output=remoteSubmit!==null ? await remoteSubmit(Object.freeze({
   networkGlobalId:-239,orderId:checked.orderId,
   marketplace:checked.marketplace,vault:checked.vault,
   authorizedSender,statementHash,
   statementBoc:record.statementBoc,
   signatureBundleBoc:record.signatureBundleBoc,
   bodyBoc:record.bodyBoc
  })) : executor(actonBinary,[
   "script","scripts/s09-submit-settlement-mainnet.tolk","--net","mainnet"
  ],{cwd:resolve(dirname(fileURLToPath(import.meta.url)),".."),
   encoding:"utf8",timeout:210000,maxBuffer:1024*1024,
   stdio:["ignore","pipe","pipe"],
   env:{...process.env,
    V3_S09_MAINNET_SETTLEMENT_BROADCAST_APPROVED:"true",
    V3_S09_MAINNET_RELEASE_APPROVED:"true",
    V3_S09_NETWORK_GLOBAL_ID:"-239",
    V3_S09_AUTHORIZED_SENDER:authorizedSender,
    V3_S09_MARKETPLACE_ADDRESS:checked.marketplace,
    V3_S09_VAULT_ADDRESS:checked.vault,
    V3_S09_ORDER_ID:checked.orderId,
    V3_S09_STATEMENT_HASH:BigInt("0x"+statementHash).toString(),
    V3_S09_SETTLEMENT_BODY_BOC:record.bodyBoc}
  });
  // The Acton process output is only an attempt receipt. It may finish
  // before the API has indexed the transaction, or report an observation
  // which is not stable. Only the separately reconciled Vault status below
  // can create the durable observed marker.
  if(remoteSubmit!==null ? output?.submissionAccepted!==true :
     typeof output!=="string"||!output.includes("S09_MAINNET_VAULT_SETTLEMENT_OBSERVED"))
   throw Error("Mainnet Vault submission is unconfirmed; read-only recovery required");
  const recovery=await recoverMainnetUncertainSettlement(out,{
   config:{...config,mode:"assemble-only"},statementHash,observeVault,now
  });
  if(recovery.stage!=="vault_observed_unfinalized"||recovery.finalized!==false)
   throw Error("Mainnet Vault settlement needs read-only recovery");
  return Object.freeze({networkGlobalId:-239,orderId:checked.orderId,
   statementHash,submitted:true,masterchainFinalized:false});
 };
}
// Recover a previously attempted Mainnet submission without ever resending.
// An authenticated on-chain observer must corroborate exact order identity
// and Vault settled state; this only restores an unfinalized progress marker.
export async function recoverMainnetUncertainSettlement(out,{
 config,statementHash,observeVault,now=()=>Math.floor(Date.now()/1000)
}={}){
 privateMainnetStoreDirectory(out);
 if(config?.networkGlobalId!==-239||config?.mode!=="assemble-only"||
    typeof statementHash!=="string"||!hex.test(statementHash)||
    typeof observeVault!=="function")
  throw Error("Invalid Mainnet settlement recovery configuration");
 const recordPath=join(out,statementHash+".json");
 const stat=lstatSync(recordPath);
 if(!stat.isFile()||stat.isSymbolicLink()||(stat.mode&0o022)!==0||stat.size>65536)
  throw Error("Unsafe Mainnet recovery record");
 const record=JSON.parse(readFileSync(recordPath,"utf8"));
 const observedNow=now();
 if(!Number.isSafeInteger(observedNow)||
    typeof record.expiresAt!=="string"||
    !/^[1-9][0-9]{0,19}$/.test(record.expiresAt)||
    BigInt(record.expiresAt)>BigInt(Number.MAX_SAFE_INTEGER)||
    Number(record.expiresAt)<=121)
  throw Error("Invalid Mainnet recovery validity");
 const replayTime=Math.min(observedNow,Number(record.expiresAt)-121);
 const checked=inspectMainnetPreparedRecord(record,config,replayTime);
 const statement=inspectNetworkStatementBoc(record.statementBoc,-239,replayTime);
 if(checked.statementHash!==statementHash||checked.marketplace!==config.marketplace)
  throw Error("Mainnet recovery identity mismatch");
 const prefix=join(out,"order-"+checked.orderKey);
 const sending=prefix+".submitting";
 const status=lstatSync(sending);
 if(!status.isFile()||status.isSymbolicLink()||(status.mode&0o022)!==0||
    status.size>8192)
  throw Error("Unsafe Mainnet uncertain submission lock");
 const lock=JSON.parse(readFileSync(sending,"utf8"));
 if(lock.networkGlobalId!==-239||lock.marketplace!==checked.marketplace||
    lock.vault!==checked.vault||lock.orderId!==checked.orderId||
    lock.statementHash!==statementHash||lock.stage!=="uncertain-submission"||
    lock.mayBroadcast!==false)
  throw Error("Mainnet recovery submission lock conflict");
 const received=prefix+".vault-observed.json";
 if(existsSync(received)){
  const snapshot=createMainnetSettlementStatusSnapshot(out,{config,now})(statementHash);
  if(snapshot.stage!=="vault_observed_unfinalized")
   throw Error("Mainnet recovery receipt identity conflict");
  return Object.freeze({statementHash,stage:snapshot.stage,recovered:false,
   finalized:false,mayBroadcast:false});
 }
 const observation=await observeVault(Object.freeze({
  networkGlobalId:-239,marketplace:checked.marketplace,vault:checked.vault,
  orderId:checked.orderId,statementHash,principal:statement.principal,
  operationId:statement.operationId,queryId:statement.queryId,
  dispatchMessageHash:statement.dispatchMessageHash,
  dispatchTemplateHash:statement.dispatchTemplateHash
 }));
 if(observation?.networkGlobalId!==-239||
    observation?.marketplace!==checked.marketplace||
    observation?.vault!==checked.vault||
    observation?.orderId!==checked.orderId||
    observation?.statementHash!==statementHash||
    observation?.vaultStatus!==3||
    observation?.vaultInFlight!=="0"||
    observation?.vaultPaid!==statement.principal||
    observation?.vaultPrincipal!==statement.principal||
    observation?.vaultOperationId!==statement.operationId||
    observation?.vaultQueryId!==statement.queryId||
    // Despite its legacy getter name, the Vault stores the pre-send template
    // commitment, not the actual outbound message hash (schema 2).
    observation?.vaultDispatchMessageHash!==statement.dispatchTemplateHash||
    observation?.masterchainFinalized!==false)
  throw Error("Mainnet Vault recovery observation is not bound to this settlement");
 // Exclusive creation ensures an uncertain submission is never authorized
 // for a second send, even if multiple observer loops run concurrently.
 try{
  writeFileSync(received,JSON.stringify({
   networkGlobalId:-239,marketplace:checked.marketplace,
   vault:checked.vault,orderId:checked.orderId,statementHash,
   stage:"vault-observed-unfinalized",masterchainFinalized:false,
   observedAt:Date.now()
  }),{flag:"wx",mode:0o600});
 }catch(error){
  if(error.code!=="EEXIST")throw error;
  const snapshot=createMainnetSettlementStatusSnapshot(out,{config,now})(statementHash);
  if(snapshot.stage!=="vault_observed_unfinalized")
   throw Error("Mainnet recovery receipt conflict");
 }
 return Object.freeze({statementHash,stage:"vault_observed_unfinalized",
  recovered:true,finalized:false,mayBroadcast:false});
}
// Read-only Mainnet Vault RPC corroboration. Getter agreement is NOT
// authenticated Masterchain finality and never authorizes a wallet send.
export function createMainnetVaultSettlementObserver({
 apiKey,fetcher=fetch
}={}){
 if(typeof apiKey!=="string"||apiKey.length<8||apiKey.length>256||
    typeof fetcher!=="function")
  throw Error("Pinned Mainnet getter credentials required");
 return async identity=>{
  if(identity?.networkGlobalId!==-239||
     typeof identity.vault!=="string"||!/^0:[0-9a-f]{64}$/.test(identity.vault)||
     typeof identity.marketplace!=="string"||!/^0:[0-9a-f]{64}$/.test(identity.marketplace)||
     typeof identity.orderId!=="string"||!/^[1-9][0-9]{0,19}$/.test(identity.orderId)||
     typeof identity.principal!=="string"||!/^[1-9][0-9]*$/.test(identity.principal)||
     typeof identity.operationId!=="string"||!/^[1-9][0-9]*$/.test(identity.operationId)||
     typeof identity.queryId!=="string"||!/^[1-9][0-9]*$/.test(identity.queryId)||
     typeof identity.dispatchMessageHash!=="string"||!hex.test(identity.dispatchMessageHash)||
     typeof identity.dispatchTemplateHash!=="string"||!hex.test(identity.dispatchTemplateHash)||
     typeof identity.statementHash!=="string"||!hex.test(identity.statementHash))
   throw Error("Unpinned Mainnet Vault recovery identity");
  const endpoint="https://toncenter.com/api/v3/runGetMethod";
  const methods={
   vaultStatus:"reserveVaultStatusV3",vaultPrincipal:"reserveVaultPrincipalV3",
   vaultInFlight:"reserveVaultInFlightV3",vaultPaid:"reserveVaultPaidV3",
   vaultOperationId:"reserveVaultOperationV3",vaultQueryId:"reserveVaultQueryV3",
   vaultDispatchMessageHash:"reserveVaultDispatchMessageHashV3"
  };
  // Fetch a complete snapshot twice. Ordinary RPC getters have no pinned
  // block identifier here: disagreement means the Vault changed while
  // querying, so the recovery must remain uncertain.
  const readSnapshot=async()=>{
   const values={};
   for(const [field,method] of Object.entries(methods)){
    const res=await fetcher(endpoint,{
     method:"POST",headers:{"content-type":"application/json","X-API-Key":apiKey},
     body:JSON.stringify({address:identity.vault,method,stack:[]}),
     redirect:"error",signal:AbortSignal.timeout(10000)
    });
    if(!res?.ok)throw Error("Mainnet Vault getter unavailable: "+method);
    const payload=await res.json();
    const data=payload?.result&&typeof payload.result==="object"?payload.result:payload;
    if(payload?.ok===false||payload?.success===false||
       data?.exit_code!==0||!Array.isArray(data.stack)||data.stack.length!==1||
       data.stack[0]?.type!=="num"||
       typeof data.stack[0]?.value!=="string"||
       !/^(?:0|[1-9][0-9]*|0x[0-9a-fA-F]+)$/.test(data.stack[0].value))
     throw Error("Invalid Mainnet Vault getter: "+method);
    const value=BigInt(data.stack[0].value);
    if(value<0n||value>=(1n<<256n))throw Error("Mainnet Vault getter overflow");
    values[field]=field==="vaultDispatchMessageHash"?
     value.toString(16).padStart(64,"0"):field==="vaultStatus"?
     Number(value):value.toString(10);
   }
   return values;
  };
  const first=await readSnapshot();
  const second=await readSnapshot();
  if(Object.keys(methods).some(field=>first[field]!==second[field]))
   throw Error("Mainnet Vault state changed during read-only recovery");
  return Object.freeze({...identity,...second,masterchainFinalized:false});
 };
}
// Validate worker-origin settlement progress before publishing a DB mirror.
// Local quorum/Acton observations are not wallet ownership or chain finality.

function readPrivateMainnetOperatorToken(path){
 if(typeof path!=="string"||!isAbsolute(path)||/testnet/i.test(path))throw Error("Private Mainnet progress token path required");
 const stat=lstatSync(path);
 if(!stat.isFile()||stat.isSymbolicLink()||(stat.mode&0o077)!==0||stat.size>1024)
  throw Error("Mainnet progress token file must be private");
 const token=readFileSync(path,"utf8").trim();
 if(token.length<32||token.length>256||token.startsWith("REPLACE_"))
  throw Error("Invalid Mainnet progress token");
 return token;
}
export function createMainnetProgressPublisher({
 endpoint,anonKey,token,fetcher=fetch,out=null,v4Marketplace=null
}={}){
 const url=new URL(endpoint);
 if(url.protocol!=="https:"||!/^[a-z0-9-]+\.supabase\.co$/.test(url.hostname)||
    url.pathname!=="/functions/v1/admin-reconcile-v3-mainnet-orders"||
    url.search||url.hash||url.username||url.password||url.port)
  throw Error("Unexpected Mainnet settlement progress endpoint");
 if(typeof anonKey!=="string"||anonKey.length<20||
    typeof token!=="string"||token.length<32||token.length>256)
  throw Error("Scoped Mainnet settlement progress token required");
 return async record=>{
  if(record?.networkGlobalId!==-239||
     typeof record.marketplace!=="string"||!/^0:[0-9a-f]{64}$/.test(record.marketplace)||
     (v4Marketplace!==null&&record.marketplace!==v4Marketplace)||
     typeof record.vault!=="string"||!/^0:[0-9a-f]{64}$/.test(record.vault)||
     typeof record.orderId!=="string"||!/^[1-9][0-9]{0,19}$/.test(record.orderId)||
     BigInt(record.orderId)>0xffff_ffff_ffff_ffffn||
     typeof record.statementHash!=="string"||!hex.test(record.statementHash)||
     !["quorum_assembled","prepared_only","submission_uncertain","vault_observed_unfinalized"].includes(record.stage)||
     record.quorumVerified!==true||record.maySign!==false||
     record.mayBroadcast!==false||record.finalized!==false)
   throw Error("Unsafe Mainnet progress publication");
  const expiredBocs=retiredMainnetStatementBocs(out,record);
  const res=await fetcher(url.toString(),{
   method:"POST",headers:{"content-type":"application/json",
    apikey:anonKey,authorization:"Bearer "+anonKey,
    "x-v3-reconcile-token":token,...(v4Marketplace!==null?{"x-marketplace-version":"v4"}:{})},
   body:JSON.stringify({mode:"settlement_progress",
    network_global_id:-239,marketplace_raw:record.marketplace,
    chain_order_id:record.orderId,vault_raw:record.vault,
    statement_hash:record.statementHash,stage:record.stage,
    ...(expiredBocs.length?{expired_statement_bocs:expiredBocs}:{})}),
   redirect:"error",signal:AbortSignal.timeout(15000)
  });
  if(!res.ok)throw Error("Mainnet progress mirror HTTP "+res.status);
  const reply=await res.json();
  const stageOrder=["quorum_assembled","prepared_only","submission_uncertain","vault_observed_unfinalized"];
  if(reply?.success!==true||reply?.maySign!==false||
     reply?.mayBroadcast!==false||reply?.finalized!==false||
     typeof reply.stage!=="string"||
     !stageOrder.includes(reply.stage)||
     stageOrder.indexOf(reply.stage)<stageOrder.indexOf(record.stage)||
     reply?.order_id!==record.orderId)
   throw Error("Mainnet progress mirror rejected worker state");
  return reply;
 };
}
// On every worker cycle, recover already assembled and prepared orders.
// This prevents a crash, restart or transient Supabase outage from stranding
// valid local progress after a task leaves the relay's ready endpoint.
// Single S09 production-integration loop: assemble and mirror all pending
// Mainnet orders in the same polling cycle. Submission remains gated and is
// intentionally NOT invoked here; an assembled 3/3 quorum is not payment.
export async function synchronizeMainnetSettlementCycle({
 config,relayCall,saveRecord,prepareRecord,
 listProgress,publishProgress,submitPrepared=null,recoverUncertain=null,
 releaseApproved=false,restrictedOrderId=null,now=Math.floor(Date.now()/1000)
}={}){
 if(restrictedOrderId!==null&&restrictedOrderId!=="1")
  throw Error("Invalid S09 acceptance settlement order restriction");
 if(typeof listProgress!=="function")throw Error("Mainnet progress snapshot required");
 if(publishProgress!==null&&publishProgress!==undefined&&typeof publishProgress!=="function")
  throw Error("Invalid Mainnet progress publisher");
 if(submitPrepared!==null&&typeof submitPrepared!=="function")
  throw Error("Invalid Mainnet settlement submission adapter");
 if(recoverUncertain!==null&&typeof recoverUncertain!=="function")
  throw Error("Invalid Mainnet settlement recovery adapter");
 // Production submission is a separately approved action: the ordinary
 // assembly service never sends a transaction, even if a caller accidentally
 // passes a submission function without the explicit release flag.
 if(submitPrepared!==null&&releaseApproved!==true)
  throw Error("Mainnet settlement submission requires explicit release");
 // Failure of the relay or new quorum assembly must not strand an
 // uncertain already-submitted Mainnet order. Recovery never re-sends.
 let assembly;
 try{
  assembly=await assembleMainnetReadyOnce({
   config,relayCall,saveRecord,prepareRecord,now
  });
 }catch(error){
  console.error("Mainnet assembly unavailable; running locked-order read-only recovery:",error.message);
  assembly={ready:0,prepared:0,alreadyPrepared:0,rejected:1,mayBroadcast:false};
 }
 const pending=listProgress();
 if(!Array.isArray(pending))throw Error("Invalid Mainnet order progress batch");
 let submitted=0,submissionUncertain=0,expiredPrepared=0,submissionBlockedBySync=0;
 let submissionDeferredWalletBusy=0;
 if(submitPrepared!==null){
  // Before ANY wallet execution, confirm that the buyer-facing Supabase
  // order exists and accepts the exact prepared snapshot. A configured URL
  // alone is not readiness: order indexing or scoped authentication may lag.
  // This publishes preparation only; it never asserts payment or finality.
  // A read-only retry on the next cycle is safe if the mirror is unavailable.
  // Order-level durable locks inside the submitter prevent repeats across
  // restarts; only a previously prepared quorum is eligible for submission.
  for(const progress of pending){
   if(restrictedOrderId!==null && progress?.orderId!==restrictedOrderId)continue;
   if(progress?.stage!=="prepared_only")continue;
   // Historical snapshots remain visible, but expired statements cannot be sent.
   // Actual submission independently re-checks the same expiry and order lock.
   // Never broadcast unless the current indexed order has accepted this
   // exact 3/3 preparation. A publish failure blocks submission, not merely
   // a post-submit status update.
   if(typeof publishProgress!=="function"){
    submissionBlockedBySync++;
    console.error("Mainnet settlement submission blocked: Supabase progress mirror unavailable");
    continue;
   }
   try{
    const acknowledged=await publishProgress(progress);
    // A previous poll (or another worker) may already have persisted the
    // same statement at a later phase. Such a response is not permission to
    // broadcast again: only a current, exact prepared-only acknowledgement
    // may enter the wallet submitter. Later phases stay locked and follow
    // the existing recovery path rather than being counted as sync errors.
    if(acknowledged?.success!==true||
       acknowledged?.order_id!==progress.orderId||
       acknowledged?.finalized!==false||
       acknowledged?.mayBroadcast!==false||
       acknowledged?.maySign!==false||
       !["prepared_only","submission_uncertain","vault_observed_unfinalized"].includes(acknowledged?.stage))
     throw Error("Mainnet prepared order not acknowledged by buyer index");
    if(acknowledged.stage!=="prepared_only"){
     submissionBlockedBySync++;
     console.error("Mainnet order already progressed in Supabase; wallet submission remains locked");
     continue;
    }
   }catch(error){
    submissionBlockedBySync++;
    console.error("Mainnet settlement submission blocked by order synchronization:",error.message);
    continue;
   }
   try{
    const receipt=await submitPrepared(progress.statementHash);
    // Do not count a returned process or an uncertain attempt as a confirmed submission.
    // Do not trust an adapter receipt alone. A persisted, order-bound Vault
    // observation is mandatory before this cycle reports a submission.
    // This is operational progress, not authenticated Masterchain finality.
    const latest=listProgress();
    if(!Array.isArray(latest))throw Error("Invalid Mainnet submission state batch");
    const observed=latest.find(entry=>
     entry?.statementHash===progress.statementHash &&
     entry?.marketplace===progress.marketplace &&
     entry?.vault===progress.vault &&
     entry?.orderId===progress.orderId);
    if(receipt?.submitted===true&&receipt?.masterchainFinalized===false&&
       receipt?.statementHash===progress.statementHash&&
       receipt?.networkGlobalId===-239&&
       observed?.stage==="vault_observed_unfinalized"&&
       observed?.submitted===true&&observed?.finalized===false){
     submitted++;
    }else{
     submissionUncertain++;
     console.error("Mainnet settlement submission requires reconciliation: no persisted Vault observation");
    }
   }catch(error){
    // The wallet lane probe happens before the irreversible .submitting lock.
    // A busy lane is NOT a broadcast attempt; preserve the prepared order
    // unchanged for the next cycle instead of declaring an uncertain send.
    if(error?.message==="Mainnet V5R1 wallet lane busy; no local submission attempted"){
     submissionDeferredWalletBusy++;
     console.error("Mainnet wallet lane occupied; prepared order safely deferred");
    }else if(/expires too soon|expired|validity/i.test(String(error?.message))){
     // An expired, never-sent statement is not a broadcast attempt.
     expiredPrepared++;
     console.error("Mainnet prepared order expired without submission:",error.message);
    }else{
     submissionUncertain++;
     console.error("Mainnet settlement submission needs reconciliation:",error.message);
    }
   }
  }
 }
 // Read-only recovery of previously attempted, still-locked Mainnet orders.
 // This never retries a wallet transaction or declares chain finality.
 let recovered=0,recoveryUncertain=0;
 if(recoverUncertain){
  const unresolved=listProgress();
  if(!Array.isArray(unresolved))throw Error("Invalid Mainnet recovery batch");
  for(const progress of unresolved){
   if(progress?.stage!=="submission_uncertain")continue;
   try{
    const result=await recoverUncertain(progress.statementHash);
    if(result?.stage==="vault_observed_unfinalized"&&
       result?.finalized===false&&result?.mayBroadcast===false)
     recovered++;
    else recoveryUncertain++;
   }catch(error){
    recoveryUncertain++;
    console.error("Mainnet uncertain order remains locked:",error.message);
   }
  }
 }
 const snapshots=listProgress();
 if(!Array.isArray(snapshots))throw Error("Invalid Mainnet order progress batch");
 let published=0,delayed=0;
 if(publishProgress){
  for(const snapshot of snapshots){
   try{await publishProgress(snapshot);published++;}
   catch(error){
    delayed++;
    console.error("Mainnet progress mirror delayed:",error.message);
   }
  }
 }
 return Object.freeze({...assembly,submitted,submissionUncertain,expiredPrepared,submissionBlockedBySync,
  submissionDeferredWalletBusy,recovered,recoveryUncertain,progressPublished:published,progressDelayed:delayed,
  orderProgress:snapshots,mayBroadcast:false});
}
export function listMainnetSettlementProgress(out,{config,now=()=>Math.floor(Date.now()/1000)}={}){
 privateMainnetStoreDirectory(out);
 if(config?.networkGlobalId!==-239||config.mode!=="assemble-only")
  throw Error("Mainnet settlement progress requires assembly-only configuration");
 const snapshot=createMainnetSettlementStatusSnapshot(out,{config,now});
 const statuses=[];
 for(const filename of readdirSync(out)){
  if(!hex.test(filename.slice(0,64))||filename!==filename.slice(0,64)+".json")continue;
  try{
   statuses.push(snapshot(filename.slice(0,64)));
  }catch(error){
   // A stale/expired signed statement is not proof of current eligibility.
   // It must not block fresh purchases, but must never be published as new.
   console.error("Mainnet historic progress unavailable:",error.message);
  }
 }
 return statuses;
}
// A preparation is not an attempted wallet transaction. Only a fully expired
// 3/3 preparation can be replaced, and only inside the single resident worker.
// The original signed record and preparation lock remain available for audit.
function mainnetPathPresent(path){
 try{lstatSync(path);return true;}catch(error){if(error.code==="ENOENT")return false;throw error;}
}
function readMainnetPrivateRecord(path,maxBytes){
 const stat=lstatSync(path);
 if(!stat.isFile()||stat.isSymbolicLink()||(stat.mode&0o022)!==0||
    stat.size<2||stat.size>maxBytes)throw Error("Unsafe Mainnet settlement record");
 return JSON.parse(readFileSync(path,"utf8"));
}
function assertNoMainnetAttempt(prefix){
 for(const suffix of [".submitting",".vault-observed.json"])
  if(mainnetPathPresent(prefix+suffix))throw Error("Mainnet order has a durable submission attempt; never rotate");
}
export function createMainnetRecordStore(out,{config=null,now=()=>Math.floor(Date.now()/1000)}={}){
 privateMainnetStoreDirectory(out);
 return record=>{
  if(record?.networkGlobalId!==-239||record?.quorumVerified!==true||record?.mayBroadcast!==false||
     typeof record.statementHash!=="string"||!hex.test(record.statementHash)||
     typeof record.statementBoc!=="string"||record.statementBoc.length>8192||
     typeof record.signatureBundleBoc!=="string"||record.signatureBundleBoc.length>4096)
    throw Error("Invalid stored Mainnet quorum artifacts");
  const orderKey=mainnetSettlementOrderKey(record),prefix=join(out,"order-"+orderKey);
  let retired=null;
  for(const [suffix,stage] of [
   [".preparing","prepared-only"],[".submitting","uncertain-submission"]
  ]){
   const lockPath=prefix+suffix;
   if(!mainnetPathPresent(lockPath))continue;
   const lock=readMainnetPrivateRecord(lockPath,8192);
   if(lock.networkGlobalId!==-239||lock.marketplace!==record.marketplace||
      lock.vault!==record.vault||lock.orderId!==record.orderId||
      lock.stage!==stage||lock.mayBroadcast!==false||
      typeof lock.statementHash!=="string"||!hex.test(lock.statementHash))
    throw Error("Invalid existing Mainnet order lock");
   if(lock.statementHash===record.statementHash)continue;
   if(suffix!==".preparing"||config===null)
    throw Error("Mainnet order already locked to a different statement");
   assertNoMainnetAttempt(prefix);
   const previous=readMainnetPrivateRecord(join(out,lock.statementHash+".json"),65536);
   const time=now(),expiry=Number(previous.expiresAt);
   if(!Number.isSafeInteger(time)||!Number.isSafeInteger(expiry)||expiry<=121||
      expiry>time)throw Error("Mainnet order already locked to a different statement");
   const old=inspectMainnetPreparedRecord(previous,config,expiry-121);
   const fresh=inspectMainnetPreparedRecord(record,config,time);
   if(old.statementHash!==lock.statementHash||old.orderKey!==orderKey||
      fresh.orderKey!==orderKey||fresh.statementHash!==record.statementHash)
    throw Error("Mainnet expired preparation identity mismatch");
   const before=inspectNetworkStatementBoc(previous.statementBoc,-239,expiry-121);
   const after=inspectNetworkStatementBoc(record.statementBoc,-239,time);
   for(const key of ["networkGlobalId","schemaVersion","marketplace","vault","buyer",
    "orderId","principal","operationId","queryId","dispatchTransactionHash",
    "dispatchMessageHash","dispatchTemplateHash","receiptTransactionHash",
    "receiptMessageHash","settledAmount","masterchainSeqno","epoch"])
    if(before[key]!==after[key])throw Error("Mainnet refreshed statement changes committed refund: "+key);
   retired=lock;
  }
  const path=join(out,record.statementHash+".json");
  let result="created";
  try{writeFileSync(path,JSON.stringify(record),{flag:"wx",mode:0o600,flush:true});}
  catch(error){
   if(error.code!=="EEXIST")throw error;
   const existing=readMainnetPrivateRecord(path,65536);
   for(const field of ["statementHash","bodyBoc","marketplace","vault","orderId","epoch","expiresAt","networkGlobalId","quorumVerified","mayBroadcast","statementBoc","signatureBundleBoc"]){
    if(existing[field]!==record[field])throw Error("Conflicting stored Mainnet quorum");
   }
   result="existing";
  }
  if(retired){
   // Write the historical lock first. The atomic rename is the only point
   // where the current preparation changes; a crash before it is retryable.
   const archive=prefix+".retired-"+retired.statementHash+".json";
   try{writeFileSync(archive,JSON.stringify(retired),{flag:"wx",mode:0o600,flush:true});}
   catch(error){
    if(error.code!=="EEXIST"||
       JSON.stringify(readMainnetPrivateRecord(archive,8192))!==JSON.stringify(retired))throw error;
   }
   const temp=prefix+".rotate-"+randomUUID();
   try{
    writeFileSync(temp,JSON.stringify({...retired,statementHash:record.statementHash,
     createdAt:Date.now()}),{flag:"wx",mode:0o600,flush:true});
    assertNoMainnetAttempt(prefix);
    if(JSON.stringify(readMainnetPrivateRecord(prefix+".preparing",8192))!==JSON.stringify(retired))
     throw Error("Mainnet preparation changed during expiry recovery");
    renameSync(temp,prefix+".preparing");
   }finally{if(mainnetPathPresent(temp))unlinkSync(temp);}
   console.log("Mainnet expired never-submitted preparation replaced: "+retired.statementHash);
  }
  return result;
 };
}

// The remote mirror may still contain any earlier prepared hash after a
// network outage. Supply its original bounded BOC, never an asserted expiry.
function retiredMainnetStatementBocs(out,record){
 if(out===null||record.stage!=="prepared_only")return [];
 const prefix="order-"+mainnetSettlementOrderKey(record)+".retired-";
 const entries=readdirSync(out).filter(name=>name.startsWith(prefix)&&
  /^[0-9a-f]{64}\.json$/.test(name.slice(prefix.length)));
 if(entries.length>32)throw Error("Too many retired Mainnet preparations");
 return entries.map(name=>{
  const lock=readMainnetPrivateRecord(join(out,name),8192);
  const hash=name.slice(prefix.length,-5);
  if(lock.statementHash!==hash||lock.stage!=="prepared-only"||
     lock.mayBroadcast!==false||mainnetSettlementOrderKey(lock)!==mainnetSettlementOrderKey(record))
   throw Error("Invalid retired Mainnet preparation");
  const previous=readMainnetPrivateRecord(join(out,hash+".json"),65536);
  if(previous.statementHash!==hash||typeof previous.statementBoc!=="string"||
     previous.statementBoc.length>8192)
   throw Error("Missing retired Mainnet statement");
  return previous.statementBoc;
 });
}

// The S09 Supabase signer can validate uint64 orders, but the deployed
// function and database must both be upgraded before ordinary orders may
// reach it. Retain the single-order gate until a fully approved release;
// configuring a remote endpoint by itself never grants signing authority.
export function mainnetS09SubmissionOrderRestriction({
 remoteConfigured=false,globallyApproved=false,scopedApproved=false
}={}){
 if(typeof remoteConfigured!=="boolean"||typeof globallyApproved!=="boolean"||
    typeof scopedApproved!=="boolean")
  throw Error("Invalid Mainnet settlement sender capability");
 return !globallyApproved&&scopedApproved?"1":null;
}

// One production-release boundary for the existing S09 Mainnet worker.
// A broadcast-capable worker must also be able to mirror each order to the
// buyer-facing projection, and both explicit release approvals must be set.
// Assembly-only and read-only recovery remain usable without release.
export function assertMainnetSettlementProductionRelease({
 settlementSubmitApproved=false,s09AcceptancePassed=false,
 mainnetReleaseApproved=false,progressPublisherReady=false,
 vaultObserverReady=false,s09SingleOrderSettlementApproved=false,
 restrictedOrderId=null
}={}){
 if(settlementSubmitApproved!==true)return false;
 const globallyApproved=s09AcceptancePassed===true&&mainnetReleaseApproved===true;
 const singleOrderApproved=s09SingleOrderSettlementApproved===true&&
   restrictedOrderId==="1"&&s09AcceptancePassed!==true;
 if(!globallyApproved&&!singleOrderApproved)
  throw Error("Mainnet settlement submission requires S09 acceptance or restricted one-order approval");
 if(progressPublisherReady!==true)
  throw Error("Mainnet settlement submission requires Supabase order progress synchronization");
 if(vaultObserverReady!==true)
  throw Error("Mainnet settlement submission requires Vault observation");
 return true;
}

async function main(){
 const env=process.env;
 if(env.V3_MAINNET_ASSEMBLY_ENABLED!=="true")throw Error("Mainnet assembly disabled");
 const configPath=env.V3_MAINNET_ASSEMBLY_CONFIG;
 const out=env.V3_MAINNET_ASSEMBLY_DIR;
 const token=env.V3_MAINNET_RELAY_ADMIN_TOKEN;
 if(!configPath||!out||!isAbsolute(configPath)||!isAbsolute(out)||
    /testnet/i.test(configPath+" "+out)||!token||token.length<32)throw Error("Isolated Mainnet configuration required");
 const configStat=lstatSync(configPath);
 if(!configStat.isFile()||configStat.isSymbolicLink()||(configStat.mode&0o007)!==0)
  throw Error("Mainnet assembly configuration must be a private regular file");
 const config=JSON.parse(readFileSync(configPath,"utf8"));
 const legacy="0:6de97f05e5fe954504066d512295ccc35db0edb91c6ab2d3f0bdd898791b14a5";
 const v4=env.V4_MAINNET_SETTLEMENT_MODE==="true";
 if(v4?(!/^0:[0-9a-f]{64}$/.test(env.V4_MAINNET_MARKETPLACE_RAW??"")||config.marketplace!==env.V4_MAINNET_MARKETPLACE_RAW||config.marketplace===legacy||config.marketplace==="0:99c65062b622c4f9eba9524732cf76ff22a1481f009c64ffa76acbe9e8e9f43f"):config.marketplace!==legacy)throw Error("Settlement runtime deployment mismatch");
 if(config.networkGlobalId!==-239||config.mode!=="assemble-only")throw Error("Mainnet assembly-only configuration required");
 if(token.startsWith("REPLACE_")||token.length>256)throw Error("Unconfigured Mainnet relay token");
 const store=createMainnetRecordStore(out,{config});
 // One resident service now assembles and prepares verified orders with
 // durable per-order locks. No separate service and no wallet broadcasts.
 const queue=createMainnetSubmissionQueue(out,{config});
 // Production settlement requires a separate explicit operator release,
 // a pinned sender, and the existing immutable per-order submission locks.
 // A partially configured release always fails closed before polling.
 const settlementRelease=env.V3_MAINNET_SETTLEMENT_SUBMIT_APPROVED==="true";
 const globallyApproved=v4?(env.V4_SETTLEMENT_RELEASE_APPROVED==="true"&&env.V4_REMOTE_BROADCAST_APPROVED==="true"):(env.V3_MAINNET_S09_ACCEPTANCE_PASSED==="true" &&
   env.V3_MAINNET_RELEASE_APPROVED==="true");
 if(v4&&settlementRelease&&!globallyApproved)throw Error("V4 settlement release closed");
 const scopedApproved=!v4&&env.V3_MAINNET_S09_SINGLE_ORDER_SETTLEMENT_ENABLED==="true" &&
   env.V3_MAINNET_S09_SINGLE_ORDER_SETTLEMENT_READY==="true";
 if(!settlementRelease&&env.V3_MAINNET_SETTLEMENT_SUBMIT_APPROVED!==undefined&&
    env.V3_MAINNET_SETTLEMENT_SUBMIT_APPROVED!=="false")
  throw Error("Invalid Mainnet settlement release flag");
 const remoteEndpoint=env.V3_MAINNET_SUPABASE_SETTLEMENT_ENDPOINT;
 const remoteTokenFile=v4?env.V4_MAINNET_SUPABASE_SETTLEMENT_TOKEN_FILE:env.V3_MAINNET_SUPABASE_SETTLEMENT_TOKEN_FILE;
 if(v4&&settlementRelease&&(!remoteTokenFile||remoteTokenFile===env.V3_MAINNET_SUPABASE_SETTLEMENT_TOKEN_FILE))throw Error("Distinct V4 remote credential required");
 const remoteConfigured=Boolean(remoteEndpoint||remoteTokenFile);
 const restrictedOrderId=mainnetS09SubmissionOrderRestriction({
  remoteConfigured,globallyApproved,scopedApproved
 });
 if(remoteConfigured && (!remoteEndpoint||!remoteTokenFile||env.V3_MAINNET_SETTLEMENT_ACTON_BINARY))
  throw Error("S09 settlement transport must select exactly one sender");
 if(settlementRelease&&globallyApproved&&!remoteConfigured)
  throw Error("Mainnet multi-order settlement requires the serialized Supabase wallet sender");
 const submissionSettings=remoteConfigured?[
  remoteEndpoint,remoteTokenFile,env.V3_MAINNET_SETTLEMENT_AUTHORIZED_SENDER
 ]:[
  env.V3_MAINNET_SETTLEMENT_ACTON_BINARY,env.V3_MAINNET_SETTLEMENT_AUTHORIZED_SENDER
 ];
 // Allow staged remote credentials in assembly-only mode so the resident
 // Worker can restart following successful authentication preflight. The
 // adapter remains absent until every explicit release gate is satisfied.
 if(settlementRelease&&submissionSettings.some(value=>!value))
  throw Error("Incomplete Mainnet settlement submitter configuration");
 const mainnetVaultObserver=env.TONCENTER_MAINNET_API_KEY?
  createMainnetVaultSettlementObserver({apiKey:env.TONCENTER_MAINNET_API_KEY}):null;
 const mainnetOrderVaultResolver=env.TONCENTER_MAINNET_API_KEY?
  createMainnetOrderVaultResolver({apiKey:env.TONCENTER_MAINNET_API_KEY}):null;
 // Operator-configured read-only progress publishing uses its own token.
 // A released production worker must have this publisher connected so a
 // successful chain settlement cannot remain invisible to the buyer.
 const hasProgressConfig=Boolean(env.V3_MAINNET_RECONCILE_URL ||
   env.V3_MAINNET_SUPABASE_ANON_KEY || env.V3_MAINNET_RECONCILE_TOKEN_FILE);
 if(hasProgressConfig &&
    (!env.V3_MAINNET_RECONCILE_URL || !env.V3_MAINNET_SUPABASE_ANON_KEY ||
     !env.V3_MAINNET_RECONCILE_TOKEN_FILE))
  throw Error("Incomplete Mainnet settlement progress publisher configuration");
 const publishProgress=hasProgressConfig ? createMainnetProgressPublisher({
   endpoint:env.V3_MAINNET_RECONCILE_URL,
   anonKey:env.V3_MAINNET_SUPABASE_ANON_KEY,
   token:readPrivateMainnetOperatorToken(env.V3_MAINNET_RECONCILE_TOKEN_FILE),out,v4Marketplace:v4?config.marketplace:null
 }) : null;
 assertMainnetSettlementProductionRelease({
  settlementSubmitApproved:settlementRelease,
  s09AcceptancePassed:v4?globallyApproved:env.V3_MAINNET_S09_ACCEPTANCE_PASSED==="true",
  mainnetReleaseApproved:v4?globallyApproved:env.V3_MAINNET_RELEASE_APPROVED==="true",
  progressPublisherReady:publishProgress!==null,
  vaultObserverReady:mainnetVaultObserver!==null,
  s09SingleOrderSettlementApproved:scopedApproved,
  restrictedOrderId
 });
 // The same locally authenticated evidence path is recomputed by the
 // three signers and again by the submitter before creating a wallet lock.
 // Missing proof files or incomplete policy prevent Mainnet release.
 const verifyMainnetEvidence=settlementRelease?
  createMainnetFilesystemEvidenceVerifier({
   directory:env.V3_MAINNET_EVIDENCE_DIR,
   binary:env.V3_MAINNET_LITE_CLIENT_BINARY,
   config:env.V3_MAINNET_LITE_CLIENT_CONFIG,
   policy:{
    owner:env.V3_MAINNET_VAULT_OWNER,
    fundingSource:env.V3_MAINNET_VAULT_FUNDING_SOURCE,
    verifier:env.V3_MAINNET_VAULT_VERIFIER,
    marketplace:config.marketplace
   },
   expectedCodeHash:env.V3_MAINNET_VAULT_CODE_HASH
  }):null;
 const submitPrepared=settlementRelease?createMainnetSettlementSubmitter(out,{
  config:{...config,mode:"mainnet-submit"},
  actonBinary:env.V3_MAINNET_SETTLEMENT_ACTON_BINARY,
  authorizedSender:env.V3_MAINNET_SETTLEMENT_AUTHORIZED_SENDER,
  remoteSubmit:remoteConfigured?createS09SupabaseSettlementTransport({
   endpoint:remoteEndpoint,tokenFile:remoteTokenFile,
   authorizedSender:env.V3_MAINNET_SETTLEMENT_AUTHORIZED_SENDER,v4Marketplace:v4?config.marketplace:null
  }):null,
  observeVault:mainnetVaultObserver,resolveOrderVault:mainnetOrderVaultResolver,
  verifyMainnetEvidence,releaseApproved:true,restrictedOrderId
 }):null;
 const recoverUncertain=mainnetVaultObserver?
  (hash=>recoverMainnetUncertainSettlement(out,{
   config,statementHash:hash,observeVault:mainnetVaultObserver
  })):null;
 const relayCall=async(path,body)=>{
  const res=await fetch("http://127.0.0.1:8788"+path,{
   method:body?"POST":"GET",
   headers:{authorization:"Bearer "+token,"content-type":"application/json"},
   body:body?JSON.stringify(body):undefined,
   redirect:"error",signal:AbortSignal.timeout(10000)
  });
  if(!res.ok)throw Error("Mainnet relay HTTP "+res.status);
  return res.json();
 };
 // The existing resident worker also delivers explicitly pinned new order
 // candidates to the relay. The producer is opt-in, and cannot sign or send.
 const producerPolicyPath=env.V3_MAINNET_PRODUCER_POLICY_FILE;
 const producerInboxPath=env.V3_MAINNET_PRODUCER_INBOX_DIR;
 // Optional Mainnet evidence fanout. Proof sources remain untrusted until
 // each isolated signer and the submitter independently authenticate them.
 const evidenceSource=env.V3_MAINNET_PRODUCER_EVIDENCE_DIR??null;
 const evidenceBase="/var/lib/ton-v3-mainnet-settlement/evidence";
 const evidenceTargets=evidenceSource===null?null:[
  evidenceBase+"/signer-0",
  evidenceBase+"/signer-1",
  evidenceBase+"/signer-2",
  evidenceBase+"/submitter"
 ];
 if(evidenceSource!==null&&
    (!isAbsolute(evidenceSource)||/testnet/i.test(evidenceSource)||
     (settlementRelease&&env.V3_MAINNET_EVIDENCE_DIR!==evidenceTargets[3])))
  throw Error("Incomplete isolated Mainnet evidence distribution configuration");
 const producerEnabled=Boolean(producerPolicyPath||producerInboxPath);
 const indexedProducerEnabled=env.V3_MAINNET_INDEXED_PRODUCER_ENABLED==="true";
 // The packaged producer policy is initially empty. It is safe to stage
 // read-only assembly now, but no one can infer production order approval
 // from the mere presence of its paths or from indexed DB rows.
 if(env.V3_MAINNET_INDEXED_PRODUCER_ENABLED!==undefined&&
    !["true","false"].includes(env.V3_MAINNET_INDEXED_PRODUCER_ENABLED))
  throw Error("Invalid Mainnet indexed producer flag");
 if(indexedProducerEnabled&&(!producerEnabled||evidenceSource===null||
    !hasProgressConfig))
  throw Error("Indexed Mainnet producer requires existing policy, proof source and scoped Supabase authentication");
 if(producerEnabled&&(!producerPolicyPath||!producerInboxPath||
    !isAbsolute(producerPolicyPath)||!isAbsolute(producerInboxPath)||
    /testnet/i.test(producerPolicyPath+" "+producerInboxPath)||
    !mainnetOrderVaultResolver))
  throw Error("Incomplete isolated Mainnet order producer configuration");
 const once=process.argv.includes("--once");
 if(!once&&!process.argv.includes("--poll"))throw Error("Use --once or --poll");
 do{
  try{
   let taskProducer=null;
   if(producerEnabled){
    try{
     const stat=lstatSync(producerPolicyPath);
     if(!stat.isFile()||stat.isSymbolicLink()||(stat.mode&0o007)!==0||
        stat.size<2||stat.size>1048576)
      throw Error("Unsafe Mainnet order producer policy file");
     const policy=JSON.parse(readFileSync(producerPolicyPath,"utf8"));
     taskProducer=await processMainnetSettlementInbox({
      inbox:producerInboxPath,policy,config,token,
      resolveOrderVault:mainnetOrderVaultResolver,
      evidenceDirectory:evidenceSource,
      evidenceDestinations:evidenceTargets,
      acquireCurrentEvidence:evidenceSource===null?null:fetchCurrentMainnetEvidenceSnapshot,
      acquireHistoricalEvidence:evidenceSource===null?null:fetchMainnetHistoricalTransactionSnapshot
     });
     if(indexedProducerEnabled){
      // Exact indexed payments trigger review only when the separately pinned
      // local order policy and full proof file are already available.
      const indexed=await enqueueIndexedMainnetOrders({
       endpoint:env.V3_MAINNET_RECONCILE_URL,
       anonKey:env.V3_MAINNET_SUPABASE_ANON_KEY,
       operatorToken:readPrivateMainnetOperatorToken(env.V3_MAINNET_RECONCILE_TOKEN_FILE),
       policy,config,token,v4,resolveOrderVault:mainnetOrderVaultResolver,
       evidenceDirectory:evidenceSource,evidenceDestinations:evidenceTargets,
       acquireCurrentEvidence:fetchCurrentMainnetEvidenceSnapshot,
       acquireIndexedEvidence:async args=>{
        if(!globallyApproved&&args.order.chainOrderId!=="1")throw Error("S09 refund evidence outside scoped order");
        return acquireMainnetIndexedRefundEvidence({...args,apiKey:env.TONCENTER_MAINNET_API_KEY});
       },
       acquireHistoricalEvidence:fetchMainnetHistoricalTransactionSnapshot
      });
      taskProducer.push(...indexed);
     }
     const rejected=taskProducer.filter(item=>item.queued!==true).length;
     if(rejected){
      console.error("Mainnet producer rejected "+rejected+" order candidates");
      if(once)process.exitCode=1;
     }
    }catch(error){
     // A damaged candidate inbox must never prevent the resident worker
     // from assembling or recovering an already verified 3/3 settlement.
     console.error("Mainnet order producer failed:",error.message);
     taskProducer=[{queued:false,error:error.message}];
     if(once)process.exitCode=1;
    }
   }
   const result=await synchronizeMainnetSettlementCycle({
    config,relayCall,saveRecord:store,prepareRecord:id=>queue.prepare(id),
    listProgress:()=>listMainnetSettlementProgress(out,{config}),
    publishProgress,submitPrepared,recoverUncertain,
    releaseApproved:settlementRelease,restrictedOrderId
   });
   console.log(JSON.stringify({networkGlobalId:-239,...result,
    orders:result.orderProgress,taskProducer}));
   if(once&&result.rejected>0)process.exitCode=1;
  }catch(error){
   console.error("Mainnet assembly poll failed:",error.message);
   if(once)process.exitCode=1;
  }
  if(once)break;
  await sleep(15000);
 }while(true);
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)await main();
